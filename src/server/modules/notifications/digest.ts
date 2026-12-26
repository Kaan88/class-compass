/**
 * The notifications tick (S14e3, D-155), run every 5 minutes from main.ts (and directly by tests):
 *
 * 1. Purge: notifications and digest records older than NOTIFICATION_RETENTION_DAYS (90) are deleted.
 *    Then the reminders of goals whose "by when" day is near (S48, D-285, `goalsDueSoon.ts`), before the
 *    digests, so a digest counts them.
 * 2. Daily email digest, off by default: once a day per teacher (an active teacher account with an
 *    email address and the digest switched on), after the teacher's chosen hour in the school
 *    timezone, an email in the teacher's language with COUNTS ONLY: how many unread
 *    notifications of each kind arrived since the last digest (at most a week back; the last 24 hours
 *    for the first one), after the same access check as the page. A row that keeps collecting while
 *    unread counts only its new part (`count - digestedCount`); a digest that went out moves
 *    `digestedCount` up to what it mailed. Student names (with a count each) only when the
 *    teacher opted in; never student text, never class lists. Nothing new = no email (`empty`).
 *
 * A digest row (teacher, local day) is inserted BEFORE the mail goes out, so two ticks never send
 * twice; a failed send is recorded as `failed` and not retried that day (no SMTP hammering).
 */
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, sql, type SQL } from 'drizzle-orm';
import { localDate, localHour } from '../../../domain/dates.ts';
import { categoryOn, NOTIFICATION_CATEGORIES, type NotificationCategory } from '../../../shared/notifications.ts';
import { translate, type Locale } from '../../lib/i18n.ts';
import { sortByName } from '../../../shared/text/turkish.ts';
import { notificationDigests, notifications, users } from '../../db/schema.ts';
import type { AppDeps } from '../../lib/context.ts';
import { renderEmail, type EmailBlock } from '../../lib/emailTemplate.ts';
import { digestDetails, mayEmail, type EmailLinks } from '../../lib/emails.ts';
import { getUserSetting } from '../../lib/userSettings.ts';
import { yieldToEventLoop } from '../../lib/yield.ts';
import { purgePhoneSignIns } from '../auth/phoneSignIn.ts';
import { getSchoolSettings } from '../school/policy.ts';
import { visibleRows } from './service.ts';
import { notifyGoalsDueSoon } from './goalsDueSoon.ts';
import { sendLessonAutoEndEmails } from './lessonEmails.ts';
import { mailSignInSummary, runSignInSummary } from './signInSummary.ts';

export const TICK_MS = 5 * 60_000;
const DAY_MS = 24 * 3600_000;

/** Rows deleted per statement by the purge (S15a, D-162). */
export const PURGE_BATCH = 500;

/**
 * Deletes notifications and digest records older than the retention period, at most `batch` rows per
 * statement with a turn of the event loop in between (S15a, D-162): one statement over months of rows
 * held the server for over a second. Returns the number of notifications deleted.
 */
export async function purgeNotifications(deps: Pick<AppDeps, 'db' | 'now' | 'config'>, batch = PURGE_BATCH): Promise<number> {
  const cutoff = deps.now() - deps.config.NOTIFICATION_RETENTION_DAYS * DAY_MS;
  const chunked = async (table: typeof notifications | typeof notificationDigests, older: SQL): Promise<number> => {
    let total = 0;
    for (;;) {
      const old = deps.db.select({ rowid: sql<number>`rowid` }).from(table).where(older).limit(batch).all();
      if (!old.length) return total;
      total += deps.db.delete(table).where(inArray(sql`rowid`, old.map((r) => r.rowid))).run().changes;
      if (old.length < batch) return total;
      await yieldToEventLoop();
    }
  };
  // A grouped notice (a daily row, an unread row about one record) keeps growing: it is kept while its
  // latest event is inside the period, not only its first (second review of S40/S43, 2026-11-30).
  const n = await chunked(notifications, and(lt(notifications.createdAt, cutoff), lt(notifications.updatedAt, cutoff))!);
  await chunked(notificationDigests, lt(notificationDigests.sentAt, cutoff));
  return n;
}

export interface DigestContent {
  total: number;
  byCategory: Partial<Record<NotificationCategory, number>>;
  byStudent: Array<{ fullName: string; count: number }>;
  /** The rows counted, with their `count` at that moment (marked as digested once the mail went out). */
  covered: Array<{ id: string; count: number }>;
}

/** What a teacher's digest would say now (unread rows they may see, updated after `since`, of the kinds `keep` accepts). */
export function digestContent(deps: Pick<AppDeps, 'db' | 'now'>, userId: string, since: number, keep: (c: NotificationCategory) => boolean = () => true): DigestContent {
  const rows = deps.db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt), gt(notifications.updatedAt, since)))
    .all();
  const byCategory: Partial<Record<NotificationCategory, number>> = {};
  const students = new Map<string, { fullName: string; count: number }>();
  const covered: DigestContent['covered'] = [];
  let total = 0;
  for (const { row, fullName } of visibleRows(deps, userId, rows)) {
    if (!keep(row.category)) continue;
    // Only what is new since the last digest (or since the teacher read the row).
    const fresh = row.count - row.digestedCount;
    if (fresh <= 0) continue;
    covered.push({ id: row.id, count: row.count });
    byCategory[row.category] = (byCategory[row.category] ?? 0) + fresh;
    // Lesson notices (S37, D-218) count by kind only: they are about no student.
    if (row.studentId !== null && fullName !== null) {
      const s = students.get(row.studentId) ?? { fullName, count: 0 };
      s.count += fresh;
      students.set(row.studentId, s);
    }
    total += fresh;
  }
  return { total, byCategory, byStudent: sortByName([...students.values()], (s) => s.fullName), covered };
}

/** After a digest went out: what it counted is not new any more (never lowers a newer mark). */
function markDigested(deps: Pick<AppDeps, 'db'>, covered: DigestContent['covered']): void {
  for (const { id, count } of covered) {
    deps.db
      .update(notifications)
      .set({ digestedCount: sql`max(${notifications.digestedCount}, ${count})` })
      .where(eq(notifications.id, id))
      .run();
  }
}

/** Counts only by default. Names appear only when the teacher opted in. `links`: from the teacher's `mayEmail` answer (S56i, D-352). */
export function digestMail(locale: Locale, name: string, content: DigestContent, includeNames: boolean, origin: string, links: EmailLinks) {
  const T = (key: string, vars: Record<string, string | number> = {}) => translate(locale, key, vars);
  const link = new URL('/teacher/notifications', origin).href;
  const lines = NOTIFICATION_CATEGORIES.filter((c) => content.byCategory[c]).map((c) => `${T(`notifications.category.${c}`)}: ${content.byCategory[c]}`);
  const blocks: EmailBlock[] = [
    { kind: 'paragraph', text: T('email.greeting', { name }) },
    { kind: 'paragraph', text: T('notifications.digest.intro') },
    { kind: 'list', items: lines },
  ];
  if (includeNames && content.byStudent.length) {
    blocks.push({ kind: 'list', heading: T('notifications.digest.byStudent'), items: content.byStudent.map((s) => `${s.fullName}: ${s.count}`) });
  }
  blocks.push(
    { kind: 'paragraph', text: T('notifications.digest.openHint') },
    { kind: 'button', label: T('email.notifications.action'), url: link },
  );
  const heading = T('notifications.digest.heading');
  return renderEmail(origin, {
    kind: 'digest', links,
    locale,
    subject: T('notifications.digest.subject', { count: content.total }),
    heading, preheader: heading, blocks,
    footer: { reason: T('notifications.digest.reason') },
  });
}

/** One tick: purge, then the digests that are due. Resolves when every due mail was tried. */
export async function runNotificationTick(deps: AppDeps, log: (code: string) => void = () => {}): Promise<{ purged: number; sent: number; empty: number; failed: number }> {
  const purged = await purgeNotifications(deps);
  try {
    await sendLessonAutoEndEmails(deps);
  } catch {
    log('lesson_auto_end_mail_tick_failed');
  }
  try {
    notifyGoalsDueSoon(deps);
  } catch {
    // A reminder failure must not skip the summaries and digests; log no details.
    log('goal_reminder_tick_failed');
  }
  try {
    // Requests of "Sign in with your phone" live two minutes (D-357); their rows go here.
    purgePhoneSignIns(deps);
  } catch {
    log('phone_sign_in_purge_failed');
  }
  // The admin summary also runs without SMTP; the result below still describes teacher digests.
  try {
    const summary = runSignInSummary(deps, log);
    await mailSignInSummary(deps, summary, log);
  } catch {
    // An admin-summary failure must not skip the teacher digests; log no error details.
    log('signin_summary_tick_failed');
  }
  const result = { purged, sent: 0, empty: 0, failed: 0 };
  const mailer = deps.mailer;
  if (!mailer) return result;
  const now = deps.now();
  const tz = getSchoolSettings(deps.db).timezone;
  const today = localDate(now, tz);
  const hour = localHour(now, tz);
  const teachers = deps.db
    .select()
    .from(users)
    .where(and(eq(users.role, 'teacher'), isNull(users.disabledAt), isNotNull(users.email)))
    .all();
  for (const u of teachers) {
    // One teacher at a time, with requests served in between (S15a, D-162).
    await yieldToEventLoop();
    if (!u.email) continue;
    const settings = getUserSetting(deps.db, u.id, 'notifications.settings');
    // The digest's switch, hour and names switch through the email registry (S56i, D-352).
    const permit = mayEmail(deps, u.id, 'digest');
    const details = digestDetails(deps.db, u.id);
    if (!permit || hour < details.hour) continue;
    if (deps.db.select().from(notificationDigests).where(and(eq(notificationDigests.userId, u.id), eq(notificationDigests.localDate, today))).get()) continue;
    // Since the last digest that went out or found nothing (a failed one is mailed again next time),
    // at most a week back; the last 24 hours for the first one.
    const last = deps.db
      .select()
      .from(notificationDigests)
      .where(and(eq(notificationDigests.userId, u.id), inArray(notificationDigests.status, ['sent', 'empty'])))
      .orderBy(desc(notificationDigests.sentAt))
      .limit(1)
      .get();
    const since = last ? Math.max(last.sentAt, now - 7 * DAY_MS) : now - DAY_MS;
    // Claim the day first: a second tick (or process) finds the row and sends nothing.
    const claimed = deps.db
      .insert(notificationDigests)
      .values({ userId: u.id, localDate: today, sentAt: now, status: 'sending', itemsJson: {} })
      .onConflictDoNothing()
      .run().changes;
    if (!claimed) continue;
    // Only the kinds the teacher still gets (a kind switched off since is not mailed).
    const content = digestContent(deps, u.id, since, (c) => categoryOn(settings, c));
    const counts = { ...content.byCategory } as Record<string, number>;
    const setStatus = (status: 'sent' | 'failed' | 'empty') =>
      deps.db
        .update(notificationDigests)
        .set({ status, itemsJson: counts })
        .where(and(eq(notificationDigests.userId, u.id), eq(notificationDigests.localDate, today)))
        .run();
    if (!content.total) {
      setStatus('empty');
      result.empty += 1;
      continue;
    }
    try {
      await mailer.send({ to: permit.to, ...digestMail(permit.locale, u.displayName, content, details.includeNames, deps.config.origins.main, permit.links) });
      markDigested(deps, content.covered);
      setStatus('sent');
      result.sent += 1;
    } catch {
      // The address and the error stay out of the logs and the database (they may name a person).
      setStatus('failed');
      result.failed += 1;
    }
  }
  return result;
}
