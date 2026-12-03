/**
 * The daily sign-in summary for administrators (S43, D-231).
 *
 * Once a day, from 07:00 in the school timezone, completed hourly counters since the last summary
 * become one counts-only row (`sign_in_summaries`). Even a quiet day anchors the next window.
 * Nonempty summaries use S40's shared notification sink. Recipients with email also get the
 * counts in their own language when SMTP is configured. Claim the day before sending; a restart
 * or send failure must not result in a duplicate email. Failed sends are not retried.
 *
 * On a tick before 07:00, yesterday's missed summary can still be written under yesterday's date.
 * Its window stops at school midnight, leaving today's events for the next summary.
 *
 */
import { and, desc, eq, gte, isNull, lt } from 'drizzle-orm';
import { addDays, endOfLocalDay, localDate, localHour } from '../../../domain/dates.ts';
import { dateTimeFormat } from '../../../shared/intl.ts';
import { categoryOn } from '../../../shared/notifications.ts';
import { hourBucket, SIGN_IN_EVENT_KINDS, SIGN_IN_EVENT_RETENTION_DAYS, SIGN_IN_FIRST_WINDOW_MS, SIGN_IN_MAX_WINDOW_MS, SIGN_IN_SUMMARY_HOUR, SIGN_IN_WINDOW_DATE_OPTIONS, signInTotal, type SignInCounts } from '../../../shared/signInAlerts.ts';
import { flushSignInEvents, hasQueuedBefore } from '../auth/signInAlerts.ts';
import { tx } from '../../db/client.ts';
import { notifications, signInEvents, signInSummaries, users } from '../../db/schema.ts';
import type { AppDeps } from '../../lib/context.ts';
import { renderEmail } from '../../lib/emailTemplate.ts';
import { newId } from '../../lib/crypto.ts';
import { translate, type Locale } from '../../lib/i18n.ts';
import { notify } from '../../lib/notify.ts';
import { getUserSetting } from '../../lib/userSettings.ts';
import { yieldToEventLoop } from '../../lib/yield.ts';
import { getSchoolSettings } from '../school/policy.ts';

const DAY_MS = 24 * 3600_000;

type SummaryContent = { total: number; counts: SignInCounts; window: { from: number; to: number } };
type SignInSummaryResult =
  | { made: false; total: 0; notified: 0 }
  | (SummaryContent & { made: true; notified: number; recipients: string[]; timezone: string });

/** Counters of the buckets in [from, to), added up per kind. */
function countsBetween(deps: Pick<AppDeps, 'db'>, from: number, to: number): SignInCounts {
  const counts: SignInCounts = {};
  const rows = deps.db.select().from(signInEvents).where(and(gte(signInEvents.bucket, from), lt(signInEvents.bucket, to))).all();
  for (const r of rows) counts[r.kind] = (counts[r.kind] ?? 0) + r.count;
  return counts;
}

/**
 * Makes the most recent due summary when there is a window to cover. `log` receives a code (never personal data) when
 * the summary is held back because refused requests of closed hours are still queued after a failed flush; the tick
 * calls this once, so the code appears at most once per tick.
 */
export function runSignInSummary(deps: Pick<AppDeps, 'db' | 'now' | 'config'>, log: (code: string) => void = () => {}): SignInSummaryResult {
  const now = deps.now();
  const tz = getSchoolSettings(deps.db).timezone;
  // Refused requests wait in memory for a minute at most; write them so this summary counts them.
  flushSignInEvents(deps.db);
  const none: SignInSummaryResult = { made: false, total: 0, notified: 0 };
  const today = localDate(now, tz);
  const catchUp = localHour(now, tz) < SIGN_IN_SUMMARY_HOUR;
  const reportDate = catchUp ? addDays(today, -1) : today;
  // Whole UTC hours only. If midnight falls inside a bucket, that bucket belongs to the next window.
  const to = hourBucket(catchUp ? endOfLocalDay(reportDate, tz) : now);
  // A flush that failed leaves refusals of closed hours queued: close no window over them, a later tick
  // writes them first (they would otherwise fall into a window that is already closed and never count).
  if (hasQueuedBefore(deps.db, to)) {
    log('signin_summary_waiting_flush');
    return none;
  }
  return tx(deps.db, () => {
    if (deps.db.select({ id: signInSummaries.id }).from(signInSummaries).where(eq(signInSummaries.localDate, reportDate)).get()) return none;
    const last = deps.db.select().from(signInSummaries).orderBy(desc(signInSummaries.toAt)).limit(1).get();
    const from = last ? Math.max(last.toAt, to - SIGN_IN_MAX_WINDOW_MS) : to - SIGN_IN_FIRST_WINDOW_MS;
    if (from >= to) return none;
    const counts = countsBetween(deps, from, to);
    const total = signInTotal(counts);
    // On a fresh database with no pre-midnight events, wait for the first scheduled morning tick.
    if (catchUp && !last && total === 0) return none;
    const id = newId();
    deps.db.insert(signInSummaries).values({ id, localDate: reportDate, fromAt: from, toAt: to, total, countsJson: counts, createdAt: now }).run();
    let recipients: string[] = [];
    if (total > 0) {
      notify({ db: deps.db, now: () => now }, {
        category: 'signInAlert', studentId: null, subjectId: null, entity: 'sign_in_summary',
        entityId: id, count: total, localDate: reportDate,
      });
      // Use the sink's actual recipients, including its category preference check. createdAt is indexed.
      recipients = deps.db.select({ id: notifications.userId }).from(notifications)
        .where(and(eq(notifications.createdAt, now), eq(notifications.category, 'signInAlert'), eq(notifications.entityId, id)))
        .all().map((r) => r.id);
    }
    // Small, bounded tables; clean up once a day with the summary, not on every tick.
    deps.db.delete(signInEvents).where(lt(signInEvents.bucket, now - SIGN_IN_EVENT_RETENTION_DAYS * DAY_MS)).run();
    deps.db.delete(signInSummaries).where(lt(signInSummaries.createdAt, now - deps.config.NOTIFICATION_RETENTION_DAYS * DAY_MS)).run();
    return { made: true, total, notified: recipients.length, recipients, counts, window: { from, to }, timezone: tz };
  });
}

/** Counts by kind and the window, in the administrator's language. */
export function signInSummaryMail(locale: Locale, s: SummaryContent & { timezone: string }, origin: string) {
  const format = dateTimeFormat(locale === 'tr' ? 'tr-TR' : 'en-GB', { timeZone: s.timezone, ...SIGN_IN_WINDOW_DATE_OPTIONS });
  const lines = SIGN_IN_EVENT_KINDS.filter((k) => s.counts[k]).map((k) => translate(locale, `signInAlert.kind.${k}`, { count: s.counts[k]! }));
  const heading = translate(locale, 'email.signInSummary.heading');
  const link = new URL('/admin/notifications', origin).href;
  return renderEmail(origin, {
    locale,
    subject: translate(locale, 'email.signInSummary.subject'),
    heading, preheader: heading,
    blocks: [
      { kind: 'paragraph', text: translate(locale, 'email.signInSummary.intro', { total: s.total, from: format.format(s.window.from), to: format.format(s.window.to) }) },
      { kind: 'list', items: lines },
      { kind: 'paragraph', text: translate(locale, 'email.signInSummary.countsOnly') },
      { kind: 'button', label: translate(locale, 'email.notifications.action'), url: link },
    ],
    footer: {
      reason: translate(locale, 'email.signInSummary.reason'),
      settings: { label: translate(locale, 'email.profile.action'), url: new URL('/admin/profile', origin).href },
    },
  });
}

/** Email each eligible recipient once. Log codes only, never a recipient address or SMTP error. */
export async function mailSignInSummary(deps: AppDeps, summary: SignInSummaryResult, log: (code: string) => void): Promise<void> {
  if (!summary.made || !summary.recipients.length) return;
  const mailer = deps.mailer;
  if (!mailer || !deps.config.smtpEnabled) {
    log('signin_summary_mail_off');
    return;
  }
  for (const id of summary.recipients) {
    await yieldToEventLoop();
    // An address, role or preference may have changed while a previous send was in flight.
    const admin = deps.db.select({ email: users.email, locale: users.locale, verifiedAt: users.emailVerifiedAt }).from(users)
      .where(and(eq(users.id, id), eq(users.role, 'admin'), isNull(users.disabledAt))).get();
    // Only an address a mail has proven (an administrator's edit leaves it unverified until then): the
    // counts go nowhere else. The in-app notice does not depend on it (second review, 2026-11-30).
    if (!admin?.email || admin.verifiedAt === null || !categoryOn(getUserSetting(deps.db, id, 'notifications.settings'), 'signInAlert')) continue;
    try {
      await mailer.send({ to: admin.email, ...signInSummaryMail(admin.locale, summary, deps.config.origins.main) });
    } catch {
      log('signin_summary_mail_failed');
    }
  }
}
