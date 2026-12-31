/**
 * Theme approvals by email (S56h, D-351; owner 2026-12-03: "admin theme approvals should be emailed").
 *
 * Two helpers, called inside the writing transaction of whatever makes a theme wait or decides it:
 * - `notifyThemeApproval`: a theme waits for an administrator's approval (today a teacher's proposal,
 *   `proposeTheme`; later S59's pending revisions, S61's generated themes and S62b's drafts made by AI
 *   tools). Every active administrator but the actor gets the notice `themeApproval` (about the theme
 *   key), and each one with an email address and "A theme waits for approval" on (the Emails page) gets ONE
 *   email per waiting draft: an administrator whose notice about this key was written since it started
 *   waiting (`waitingSince`; a caller passes the start of the wait, so a later revision of a draft that
 *   still waits passes the same time) gets no second email, even after reading the first notice.
 * - `notifyThemeDecision`: an administrator approved (enabled) or declined (deleted) a teacher's draft.
 *   The teacher who proposed it gets the personal notice `themeDecided` (about the decision's audit
 *   record, which holds the theme's name and the outcome) and, with the category and "Decisions about
 *   themes you proposed" on (the Emails page), an email. Nothing when the administrator decides their own draft.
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
import { and, eq, gte, inArray, isNull, like, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { MessageKey } from '../../../shared/i18n/index.ts';
import type { NotificationEntity } from '../../../shared/notifications.ts';
import { auditEvents, customThemes, notifications, users } from '../../db/schema.ts';
import type { AppDeps } from '../../lib/context.ts';
import type { MailMessage } from '../../lib/mailer.ts';
import { renderEmail } from '../../lib/emailTemplate.ts';
import { mayEmail, type EmailLinks } from '../../lib/emails.ts';
import { pickText, translate, type Locale } from '../../lib/i18n.ts';
import { notify } from '../../lib/notify.ts';
import { adminRecipientsOf } from './writer.ts';

export type ThemeDecision = 'approved' | 'declined' | 'returned';

export interface ThemeApprovalEvent {
  /** The theme that waits (its key). */
  themeKey: string;
  /** When this draft (or revision) started waiting: one email per administrator from then on. */
  waitingSince: number;
  /** Who submitted it: no notice and no email for them. */
  actorUserId: string | null;
  /** Audit event starting this wait; legacy callers can still use the key. */
  proposalId?: string;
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

type Job = { kind: 'approval'; userId: string; themeKey: string; entityId: string; waitingSince: number } | { kind: 'decision'; userId: string; decisionId: string };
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

/** In the write transaction: the notice for every administrator but the actor, and one email per waiting draft. */
export function notifyThemeApproval(deps: Deps, e: ThemeApprovalEvent): void {
  const entityId = e.proposalId ? `${e.themeKey}:${e.proposalId}` : e.themeKey;
  const admins = adminRecipientsOf(deps, e.actorUserId);
  if (!admins.length) return;
  // Administrators who were already told about this draft since it started waiting (read or not). The row's
  // `updatedAt` is the last time it was written: an older unread row the sink reuses for this wait counts
  // from now on, and an event repeated for the same wait finds the row it already wrote.
  const told = new Set(
    deps.db
      .select({ userId: notifications.userId })
      .from(notifications)
      .where(and(eq(notifications.category, 'themeApproval'), e.proposalId
        ? or(eq(notifications.entityId, entityId), and(eq(notifications.entityId, e.themeKey), gte(notifications.updatedAt, e.waitingSince), sql`${notifications.updatedAt} < ${deps.now()}`))
        : and(or(eq(notifications.entityId, e.themeKey), like(notifications.entityId, `${e.themeKey}:%`)), gte(notifications.updatedAt, e.waitingSince))))
      .all()
      .map((r) => r.userId),
  );
  notify(deps, { category: 'themeApproval', studentId: null, subjectId: null, entity: 'custom_theme', entityId, actorUserId: e.actorUserId });
  for (const userId of admins) {
    if (told.has(userId)) continue;
    // An address and "A theme waits for approval" on (the email registry and the Emails page, S56i, D-352).
    if (mayEmail(deps, userId, 'themeApproval')) queue(deps, { kind: 'approval', userId, themeKey: e.themeKey, entityId, waitingSince: e.waitingSince });
  }
}

/** In the write transaction: the draft no longer waits, so the administrators' notices about it are done. */
export function resolveThemeApproval(deps: Pick<AppDeps, 'db' | 'now'>, themeKey: string): void {
  deps.db.update(notifications).set({ readAt: deps.now() }).where(and(
    eq(notifications.category, 'themeApproval'), isNull(notifications.readAt),
    or(eq(notifications.entityId, themeKey), like(notifications.entityId, `${themeKey}:%`)),
  )).run();
}

/** In the write transaction, after the decision's audit record: tell the teacher who proposed the draft. */
export function notifyThemeDecision(deps: Deps, e: ThemeDecisionEvent): void {
  resolveThemeApproval(deps, e.themeKey);
  const teacher = e.proposerId
    ? deps.db.select({ id: users.id }).from(users).where(and(eq(users.id, e.proposerId), eq(users.role, 'teacher'), isNull(users.disabledAt))).get()
    : undefined;
  if (!teacher || teacher.id === e.actorUserId) return;
  notify(deps, { category: 'themeDecided', studentId: null, subjectId: null, entity: DECISION_ENTITY, entityId: e.decisionId, actorUserId: e.actorUserId, recipientUserId: teacher.id });
  // An address, the email switch and the category on (the email registry, S56i, D-352).
  if (mayEmail(deps, teacher.id, 'themeDecided')) queue(deps, { kind: 'decision', userId: teacher.id, decisionId: e.decisionId });
}

const StoredName = z.object({ en: z.string(), tr: z.string() }).partial();
const AuditName = z.object({ key: z.string().optional(), name: StoredName.optional(), buildId: z.uuid().optional() });

/**
 * The decision an audit record holds (S56h, D-351): `theme.enable` = approved, `theme.delete` = declined,
 * with the theme's key and name as they were then. Null for any other record.
 */
export function readThemeDecision(deps: Pick<AppDeps, 'db'>, decisionId: string): { key: string; decision: ThemeDecision; name: { en: string; tr: string }; buildId?: string } | null {
  const row = deps.db.select().from(auditEvents).where(and(eq(auditEvents.id, decisionId), eq(auditEvents.entity, 'custom_theme'))).get();
  if (!row?.entityId || !['theme.enable', 'theme.delete', 'theme.return'].includes(row.action)) return null;
  const json = row.action === 'theme.delete' ? row.beforeJson : row.afterJson;
  let parsed: z.infer<typeof AuditName> = {};
  try {
    parsed = AuditName.safeParse(JSON.parse(json ?? '{}')).data ?? {};
  } catch {
    // An unreadable record still says what was decided; the name falls back to the key.
  }
  const key = row.entityId;
  return { key, decision: row.action === 'theme.enable' ? 'approved' : row.action === 'theme.return' ? 'returned' : 'declined', name: { en: parsed.name?.en || key, tr: parsed.name?.tr || key }, ...(row.action === 'theme.return' && parsed.buildId ? { buildId: parsed.buildId } : {}) };
}

/** The proposal's name and actor, not whoever owns a later reuse of its key. */
export function readThemeProposal(db: Deps['db'], entityId: string) {
  const [key, id] = entityId.split(':');
  if (!key || !id) return null;
  const row = db.select().from(auditEvents).where(and(eq(auditEvents.id, id), eq(auditEvents.entityId, key), eq(auditEvents.entity, 'custom_theme'))).get();
  if (!row || (row.action !== 'theme.propose' && row.action !== 'theme.bundleDraft')) return null;
  let name: z.infer<typeof StoredName> | null = null;
  try {
    name = AuditName.safeParse(JSON.parse(row.afterJson ?? '{}')).data?.name ?? null;
  } catch {
    // An unreadable old record still identifies this proposal, but cannot supply a name.
  }
  const teacher = row.action === 'theme.propose' && row.actorType === 'user' && row.actorId
    ? db.select({ id: users.id, displayName: users.displayName }).from(users).where(and(eq(users.id, row.actorId), eq(users.role, 'teacher'))).get() ?? null
    : null;
  const decisions = db.select({ action: auditEvents.action }).from(auditEvents).where(and(
    eq(auditEvents.entity, 'custom_theme'), eq(auditEvents.entityId, key),
    inArray(auditEvents.action, ['theme.enable', 'theme.rollback', 'theme.disable', 'theme.delete', 'theme.return']),
    sql`rowid > (select rowid from audit_events where id = ${id})`,
  )).all();
  return { key, name, teacher, decided: decisions.length > 0, removed: decisions.some(({ action }) => action === 'theme.delete') };
}

/** The email to administrators: the theme's and the teacher's names, one button to the draft. */
export function themeApprovalMail(origin: string, locale: Locale, d: { themeKey: string; themeName: string; teacherName: string | null; pending?: boolean }, links: EmailLinks) {
  const t = (key: MessageKey, vars?: Record<string, string>) => translate(locale, key, vars);
  const heading = t('email.themeApproval.heading');
  const open = new URL('/admin/themes', origin);
  open.searchParams.set('draft', d.themeKey);
  return renderEmail(origin, {
    kind: 'themeApproval', links,
    locale, subject: t('email.themeApproval.subject'), heading, preheader: heading,
    blocks: [
      { kind: 'paragraph', text: d.pending ? t('email.themeApproval.introPending', { theme: d.themeName }) : d.teacherName ? t('email.themeApproval.intro', { teacher: d.teacherName, theme: d.themeName }) : t('email.themeApproval.introUnknown', { theme: d.themeName }) },
      { kind: 'facts', rows: [
        { label: t('email.themeApproval.theme'), value: d.themeName },
        ...(d.teacherName ? [{ label: t('email.themeApproval.proposedBy'), value: d.teacherName }] : []),
      ] },
      { kind: 'paragraph', text: t(d.pending ? 'email.themeApproval.nextPending' : d.teacherName ? 'email.themeApproval.next' : 'email.themeApproval.nextDraft') },
      { kind: 'button', label: t(d.pending ? 'email.themeApproval.actionPending' : 'email.themeApproval.action'), url: open.href },
    ],
    footer: { reason: t('email.themeApproval.reason') },
  });
}

/** The email to the teacher who proposed the draft: approved (to the theme picker) or declined (to the Assistant). */
export function themeDecidedMail(origin: string, locale: Locale, d: { decision: ThemeDecision; themeName: string }, links: EmailLinks) {
  const t = (key: MessageKey, vars?: Record<string, string>) => translate(locale, key, vars);
  const approved = d.decision === 'approved';
  const heading = t(`email.themeDecided.${d.decision}Heading`);
  return renderEmail(origin, {
    kind: 'themeDecided', links,
    locale, subject: t(`email.themeDecided.${d.decision}Subject`), heading, preheader: heading,
    blocks: [
      { kind: 'paragraph', text: t(`email.themeDecided.${d.decision}Body`, { theme: d.themeName }) },
      ...(d.decision === 'returned' ? [] : [{
        kind: 'button' as const, label: t(approved ? 'email.themeDecided.choose' : 'email.themeDecided.assistant'),
        url: new URL(approved ? '/teacher/classes' : '/teacher/ai-assistant', origin).href,
      }]),
    ],
    footer: { reason: t('email.themeDecided.reason') },
  });
}

/** Everything is read again now: a write that rolled back, a switch turned off or a draft decided meanwhile sends nothing. */
function mailFor(deps: Deps, job: Job): MailMessage | null {
  const origin = deps.config.origins.main;
  if (job.kind === 'approval') {
    const admin = mayEmail(deps, job.userId, 'themeApproval');
    if (!admin) return null;
    const notice = deps.db.select({ id: notifications.id }).from(notifications)
      .where(and(eq(notifications.userId, job.userId), eq(notifications.category, 'themeApproval'), eq(notifications.entityId, job.entityId), gte(notifications.updatedAt, job.waitingSince))).get();
    const theme = deps.db.select().from(customThemes).where(eq(customThemes.key, job.themeKey)).get();
    if (!notice || !theme || (theme.status !== 'draft' && (theme.formatVersion !== 2 || theme.publishedRevision === theme.revision))) return null;
    const proposal = readThemeProposal(deps.db, job.entityId);
    if (job.entityId !== job.themeKey && (!proposal || proposal.decided)) return null;
    const name = proposal?.name ?? StoredName.safeParse((theme.manifestJson ?? theme.packageJson).name).data;
    const pending = theme.publishedRevision !== null;
    const mail = themeApprovalMail(origin, admin.locale, {
      themeKey: theme.key,
      themeName: (name && pickText(name, admin.locale)) || theme.key,
      teacherName: pending ? null : proposal?.teacher?.displayName ?? null,
      pending,
    }, admin.links);
    return { to: admin.to, ...mail };
  }
  const teacher = mayEmail(deps, job.userId, 'themeDecided');
  if (!teacher) return null;
  const decided = readThemeDecision(deps, job.decisionId);
  if (!decided) return null;
  return { to: teacher.to, ...themeDecidedMail(origin, teacher.locale, { decision: decided.decision, themeName: pickText(decided.name, teacher.locale) || decided.key }, teacher.links) };
}

async function send(deps: Deps, job: Job): Promise<void> {
  const mailer = deps.mailer;
  if (!mailer) return;
  const mail = mailFor(deps, job);
  if (mail) await mailer.send(mail);
}
