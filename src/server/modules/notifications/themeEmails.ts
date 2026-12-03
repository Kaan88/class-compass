/**
 * Theme approvals by email (S56h, D-351; owner 2026-12-03: "admin theme approvals should be emailed").
 *
 * Two helpers, called inside the writing transaction of whatever makes a theme wait or decides it:
 * - `notifyThemeApproval`: a theme waits for an administrator's approval (today a teacher's proposal,
 *   `proposeTheme`; later S59's pending revisions, S61's generated themes and S62b's drafts made by AI
 *   tools). Every active administrator but the actor gets the notice `themeApproval` (about the theme
 *   key), and each one with an email address and "Email me when a theme waits for approval" on gets ONE
 *   email per waiting draft: an administrator whose notice about this key was written since it started
 *   waiting (`waitingSince`; a caller passes the start of the wait, so a later revision of a draft that
 *   still waits passes the same time) gets no second email, even after reading the first notice.
 * - `notifyThemeDecision`: an administrator approved (enabled) or declined (deleted) a teacher's draft.
 *   The teacher who proposed it gets the personal notice `themeDecided` (about the decision's audit
 *   record, which holds the theme's name and the outcome) and, with the category and "Email me when my
 *   theme is approved or declined" on, an email. Nothing when the administrator decides their own draft.
 *   The administrators' `themeApproval` notices about the key are marked read (`resolveThemeApproval`).
 *
 * Mail leaves after the commit, as D-315 does: the helpers only queue (in memory); the dispatch runs once
 * the synchronous write stack has finished and re-checks everything first in the database (the notice or
 * the audit record exists, so the write committed; the account is still active with an address and the
 * switch on; the draft still waits). There is no job table: a process that stops between the commit and
 * the send loses that email (the in-app notice stays), and a failed send is not retried (as D-231). One
 * send attempt per queued job, never two. A failed attempt logs the fixed code `theme_email_failed` (never
 * an address or the SMTP error) through the reporter `main.ts` sets, as D-231's summary does.
 *
 * The emails use the shared layout (D-316) in the recipient's language and carry the theme's name and the
 * proposing teacher's name only: never the package, a picture or anything a student made. Their links stay
 * on the main origin; the administrator's opens Admin → Themes with the draft open (`?draft=<key>`; sign-in
 * returns there, D-318).
 */
import { and, eq, gte, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { MessageKey } from '../../../shared/i18n/index.ts';
import { categoryOn, type NotificationEntity } from '../../../shared/notifications.ts';
import { auditEvents, customThemes, notifications, users } from '../../db/schema.ts';
import type { AppDeps } from '../../lib/context.ts';
import { renderEmail } from '../../lib/emailTemplate.ts';
import { pickText, translate, type Locale } from '../../lib/i18n.ts';
import { notify, resolveNotifications } from '../../lib/notify.ts';
import { getUserSetting } from '../../lib/userSettings.ts';
import { adminRecipientsOf } from './writer.ts';

export type ThemeDecision = 'approved' | 'declined';

export interface ThemeApprovalEvent {
  /** The theme that waits (its key). */
  themeKey: string;
  /** When this draft (or revision) started waiting: one email per administrator from then on. */
  waitingSince: number;
  /** Who submitted it: no notice and no email for them. */
  actorUserId: string | null;
}

export interface ThemeDecisionEvent {
  themeKey: string;
  /** The account that made the draft (`custom_themes.created_by`); only a teacher's draft is told. */
  proposerId: string | null;
  /** The administrator who decided. */
  actorUserId: string | null;
  /** The audit record of the decision (`theme.enable` = approved, `theme.delete` = declined). */
  decisionId: string;
}

/** A `themeDecided` notice names an audit record (a notification entity, never an audit record type itself). */
const DECISION_ENTITY: NotificationEntity = 'theme_decision';

type Job = { kind: 'approval'; userId: string; themeKey: string; waitingSince: number } | { kind: 'decision'; userId: string; decisionId: string };
type Deps = Pick<AppDeps, 'db' | 'now' | 'config' | 'mailer'>;

const inFlight = new Set<Promise<void>>();

/** Where a failed send is reported: a fixed code only. `main.ts` points it at the app logger. */
let reportFailure: (code: 'theme_email_failed') => void = (code) => console.warn(`theme email: ${code}`);
export function setThemeEmailReporter(report: (code: 'theme_email_failed') => void): void {
  reportFailure = report;
}

/** Tests: resolves when every queued theme email was tried. */
export async function themeEmailsIdle(): Promise<void> {
  while (inFlight.size) await Promise.allSettled([...inFlight]);
}

function queue(deps: Deps, job: Job): void {
  if (!deps.mailer) return;
  // Wait for the synchronous write stack (and its transaction) to finish, as D-315's dispatch does.
  const done = new Promise<void>((resolve) => {
    setImmediate(() => {
      void send(deps, job)
        .catch(() => {
          // One attempt only (D-351). A fixed code: the address and the error stay out of logs and the database.
          reportFailure('theme_email_failed');
        })
        .finally(resolve);
    });
  });
  inFlight.add(done);
  void done.finally(() => inFlight.delete(done));
}

const settingsOf = (deps: Pick<AppDeps, 'db'>, userId: string) => getUserSetting(deps.db, userId, 'notifications.settings');

/** In the write transaction: the notice for every administrator but the actor, and one email per waiting draft. */
export function notifyThemeApproval(deps: Deps, e: ThemeApprovalEvent): void {
  const admins = adminRecipientsOf(deps, e.actorUserId);
  if (!admins.length) return;
  // Administrators who were already told about this draft since it started waiting (read or not). The row's
  // `updatedAt` is the last time it was written: an older unread row the sink reuses for this wait counts
  // from now on, and an event repeated for the same wait finds the row it already wrote.
  const told = new Set(
    deps.db
      .select({ userId: notifications.userId })
      .from(notifications)
      .where(and(eq(notifications.category, 'themeApproval'), eq(notifications.entityId, e.themeKey), gte(notifications.updatedAt, e.waitingSince)))
      .all()
      .map((r) => r.userId),
  );
  notify(deps, { category: 'themeApproval', studentId: null, subjectId: null, entity: 'custom_theme', entityId: e.themeKey, actorUserId: e.actorUserId });
  for (const userId of admins) {
    if (told.has(userId)) continue;
    const admin = deps.db.select({ email: users.email }).from(users).where(eq(users.id, userId)).get();
    if (admin?.email && settingsOf(deps, userId).themeApprovalEmail) queue(deps, { kind: 'approval', userId, themeKey: e.themeKey, waitingSince: e.waitingSince });
  }
}

/** In the write transaction: the draft no longer waits, so the administrators' notices about it are done. */
export function resolveThemeApproval(deps: Pick<AppDeps, 'db' | 'now'>, themeKey: string): void {
  resolveNotifications(deps, { categories: ['themeApproval'], entityId: themeKey });
}

/** In the write transaction, after the decision's audit record: tell the teacher who proposed the draft. */
export function notifyThemeDecision(deps: Deps, e: ThemeDecisionEvent): void {
  resolveThemeApproval(deps, e.themeKey);
  const teacher = e.proposerId
    ? deps.db.select({ id: users.id, email: users.email }).from(users).where(and(eq(users.id, e.proposerId), eq(users.role, 'teacher'), isNull(users.disabledAt))).get()
    : undefined;
  if (!teacher || teacher.id === e.actorUserId) return;
  notify(deps, { category: 'themeDecided', studentId: null, subjectId: null, entity: DECISION_ENTITY, entityId: e.decisionId, actorUserId: e.actorUserId, recipientUserId: teacher.id });
  const settings = settingsOf(deps, teacher.id);
  if (teacher.email && settings.themeDecidedEmail && categoryOn(settings, 'themeDecided')) queue(deps, { kind: 'decision', userId: teacher.id, decisionId: e.decisionId });
}

const StoredName = z.object({ en: z.string(), tr: z.string() }).partial();
const AuditName = z.object({ key: z.string().optional(), name: StoredName.optional() });

/**
 * The decision an audit record holds (S56h, D-351): `theme.enable` = approved, `theme.delete` = declined,
 * with the theme's key and name as they were then. Null for any other record.
 */
export function readThemeDecision(deps: Pick<AppDeps, 'db'>, decisionId: string): { key: string; decision: ThemeDecision; name: { en: string; tr: string } } | null {
  const row = deps.db.select().from(auditEvents).where(and(eq(auditEvents.id, decisionId), eq(auditEvents.entity, 'custom_theme'))).get();
  if (!row?.entityId || (row.action !== 'theme.enable' && row.action !== 'theme.delete')) return null;
  const json = row.action === 'theme.enable' ? row.afterJson : row.beforeJson;
  let parsed: z.infer<typeof AuditName> = {};
  try {
    parsed = AuditName.safeParse(JSON.parse(json ?? '{}')).data ?? {};
  } catch {
    // An unreadable record still says what was decided; the name falls back to the key.
  }
  const key = row.entityId;
  return { key, decision: row.action === 'theme.enable' ? 'approved' : 'declined', name: { en: parsed.name?.en || key, tr: parsed.name?.tr || key } };
}

/** The email to administrators: the theme's and the teacher's names, one button to the draft. */
export function themeApprovalMail(origin: string, locale: Locale, d: { themeKey: string; themeName: string; teacherName: string | null }) {
  const t = (key: MessageKey, vars?: Record<string, string>) => translate(locale, key, vars);
  const heading = t('email.themeApproval.heading');
  const open = new URL('/admin/themes', origin);
  open.searchParams.set('draft', d.themeKey);
  return renderEmail(origin, {
    locale, subject: t('email.themeApproval.subject'), heading, preheader: heading,
    blocks: [
      { kind: 'paragraph', text: d.teacherName ? t('email.themeApproval.intro', { teacher: d.teacherName, theme: d.themeName }) : t('email.themeApproval.introUnknown', { theme: d.themeName }) },
      { kind: 'facts', rows: [
        { label: t('email.themeApproval.theme'), value: d.themeName },
        ...(d.teacherName ? [{ label: t('email.themeApproval.proposedBy'), value: d.teacherName }] : []),
      ] },
      { kind: 'paragraph', text: t('email.themeApproval.next') },
      { kind: 'button', label: t('email.themeApproval.action'), url: open.href },
    ],
    footer: {
      reason: t('email.themeApproval.reason'),
      settings: { label: t('email.notificationSettings.action'), url: new URL('/admin/notifications', origin).href },
    },
  });
}

/** The email to the teacher who proposed the draft: approved (to the theme picker) or declined (to the Assistant). */
export function themeDecidedMail(origin: string, locale: Locale, d: { decision: ThemeDecision; themeName: string }) {
  const t = (key: MessageKey, vars?: Record<string, string>) => translate(locale, key, vars);
  const approved = d.decision === 'approved';
  const heading = t(approved ? 'email.themeDecided.approvedHeading' : 'email.themeDecided.declinedHeading');
  return renderEmail(origin, {
    locale, subject: t(approved ? 'email.themeDecided.approvedSubject' : 'email.themeDecided.declinedSubject'), heading, preheader: heading,
    blocks: [
      { kind: 'paragraph', text: t(approved ? 'email.themeDecided.approvedBody' : 'email.themeDecided.declinedBody', { theme: d.themeName }) },
      approved
        ? { kind: 'button', label: t('email.themeDecided.choose'), url: new URL('/teacher/classes', origin).href }
        : { kind: 'button', label: t('email.themeDecided.assistant'), url: new URL('/teacher/ai-assistant', origin).href },
    ],
    footer: {
      reason: t('email.themeDecided.reason'),
      settings: { label: t('email.notificationSettings.action'), url: new URL('/teacher/notifications?tab=settings', origin).href },
    },
  });
}

/** Everything is read again now: a write that rolled back, a switch turned off or a draft decided meanwhile sends nothing. */
function mailFor(deps: Deps, job: Job): { to: string; subject: string; html: string; text: string } | null {
  const origin = deps.config.origins.main;
  if (job.kind === 'approval') {
    const admin = deps.db.select({ email: users.email, locale: users.locale }).from(users)
      .where(and(eq(users.id, job.userId), eq(users.role, 'admin'), isNull(users.disabledAt))).get();
    if (!admin?.email || !settingsOf(deps, job.userId).themeApprovalEmail) return null;
    const notice = deps.db.select({ id: notifications.id }).from(notifications)
      .where(and(eq(notifications.userId, job.userId), eq(notifications.category, 'themeApproval'), eq(notifications.entityId, job.themeKey), gte(notifications.updatedAt, job.waitingSince))).get();
    const theme = deps.db.select().from(customThemes).where(eq(customThemes.key, job.themeKey)).get();
    if (!notice || theme?.status !== 'draft') return null;
    const name = StoredName.safeParse((theme.packageJson as { name?: unknown }).name).data;
    const proposer = theme.createdBy ? deps.db.select({ name: users.displayName, role: users.role }).from(users).where(eq(users.id, theme.createdBy)).get() : undefined;
    const mail = themeApprovalMail(origin, admin.locale, {
      themeKey: theme.key,
      themeName: (name && pickText(name, admin.locale)) || theme.key,
      teacherName: proposer?.role === 'teacher' ? proposer.name : null,
    });
    return { to: admin.email, ...mail };
  }
  const teacher = deps.db.select({ email: users.email, locale: users.locale }).from(users)
    .where(and(eq(users.id, job.userId), eq(users.role, 'teacher'), isNull(users.disabledAt))).get();
  const settings = settingsOf(deps, job.userId);
  if (!teacher?.email || !settings.themeDecidedEmail || !categoryOn(settings, 'themeDecided')) return null;
  const decided = readThemeDecision(deps, job.decisionId);
  if (!decided) return null;
  return { to: teacher.email, ...themeDecidedMail(origin, teacher.locale, { decision: decided.decision, themeName: pickText(decided.name, teacher.locale) || decided.key }) };
}

async function send(deps: Deps, job: Job): Promise<void> {
  const mailer = deps.mailer;
  if (!mailer) return;
  const mail = mailFor(deps, job);
  if (mail) await mailer.send(mail);
}
