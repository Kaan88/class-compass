import { and, eq, isNull, sql } from 'drizzle-orm';
import type { MessageKey } from '../../../shared/i18n/index.ts';
import { categoryOn } from '../../../shared/notifications.ts';
import { tx } from '../../db/client.ts';
import { lessonAutoEndEmails, lessons, users } from '../../db/schema.ts';
import type { AppDeps } from '../../lib/context.ts';
import { renderEmail, type EmailBlock } from '../../lib/emailTemplate.ts';
import { formatDate, pickText, translate, type Locale } from '../../lib/i18n.ts';
import { getUserSetting } from '../../lib/userSettings.ts';
import { endStepsFor } from '../lessons/endSteps.ts';
import { lessonFillInUntil } from '../lessons/service.ts';
import { effectiveTimezone, getClass, isClassWritable } from '../school/policy.ts';
import { recipientsOf } from './writer.ts';

interface LessonEmailDetails {
  lessonId: string;
  classLabel: string;
  startedAt: number;
  endedAt: number;
  until: number;
  timezone: string;
  missing: readonly MessageKey[];
}

export function lessonAutoEndedMail(origin: string, locale: Locale, details: LessonEmailDetails) {
  const t = (key: MessageKey, vars?: Record<string, string>) => translate(locale, key, vars);
  const heading = t('email.lesson.heading');
  const day = (at: number) => formatDate(at, locale, details.timezone, { weekday: 'long', day: 'numeric', month: 'long' });
  const fillIn = new URL('/teacher', origin);
  fillIn.searchParams.set('fillIn', details.lessonId);
  const blocks: EmailBlock[] = [
    { kind: 'facts', rows: [
      { label: t('email.lesson.class'), value: details.classLabel },
      { label: t('email.lesson.date'), value: day(details.startedAt) },
      { label: t('email.lesson.endedAt'), value: formatDate(details.endedAt, locale, details.timezone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) },
      { label: t('email.lesson.deadline'), value: t('email.lesson.endOfDay', { date: day(details.until - 1) }) },
    ] },
    { kind: 'paragraph', text: t('email.lesson.window') },
  ];
  if (details.missing.length) {
    blocks.push({ kind: 'list', heading: t('email.lesson.missing'), items: details.missing.map((key) => t(key)) });
  }
  blocks.push({ kind: 'button', label: t('lessonNotice.fillIn'), url: fillIn.href });
  return renderEmail(origin, {
    locale, subject: t('email.lesson.subject'), heading, preheader: heading, blocks,
    footer: {
      reason: t('email.lesson.reason'),
      settings: { label: t('email.notificationSettings.action'), url: new URL('/teacher/notifications?tab=settings', origin).href },
    },
  });
}

type Job = Pick<typeof lessonAutoEndEmails.$inferSelect, 'lessonId' | 'userId'>;
const pending = sql`${lessonAutoEndEmails.status} = 'pending'`;
const jobKey = (job: Job) => and(eq(lessonAutoEndEmails.lessonId, job.lessonId), eq(lessonAutoEndEmails.userId, job.userId));

function mailDetails(deps: AppDeps, job: Job, now: number) {
  const lesson = deps.db.select().from(lessons).where(eq(lessons.id, job.lessonId)).get();
  if (lesson?.status !== 'ended' || lesson.autoEndedAt === null || lesson.endedAt === null) return;
  const recipient = deps.db.select({ email: users.email, locale: users.locale }).from(users)
    .where(and(eq(users.id, job.userId), eq(users.role, 'teacher'), isNull(users.disabledAt))).get();
  if (!recipient?.email) return;
  const settings = getUserSetting(deps.db, job.userId, 'notifications.settings');
  if (!settings.lessonAutoEndedEmail || !categoryOn(settings, 'lessonAutoEnded')) return;
  if (!recipientsOf(deps, { category: 'lessonAutoEnded', studentId: null, subjectId: null, contextId: lesson.contextId }).has(job.userId)) return;
  const cls = getClass(deps.db, lesson.classId);
  const until = lessonFillInUntil(deps.db, lesson);
  if (now >= until || !isClassWritable(deps.db, cls)) return;
  const missing = endStepsFor(deps.db, lesson.contextId, lesson).flatMap((step) => {
    const key = step.missingEmailStep?.(deps.db, lesson);
    return key ? [key] : [];
  });
  return {
    to: recipient.email, locale: recipient.locale,
    details: {
      lessonId: lesson.id, classLabel: `${lesson.classNameSnapshot} · ${pickText(lesson.subjectNameSnapshot, recipient.locale)}`,
      startedAt: lesson.startedAt, endedAt: lesson.endedAt, until, timezone: effectiveTimezone(deps.db, cls), missing,
    },
  };
}

/** The immediate dispatch and the recovery tick share this claim. The email is sent after commit. */
export async function sendLessonAutoEndEmails(deps: AppDeps, lessonId?: string): Promise<void> {
  const mailer = deps.mailer;
  if (!mailer) return;
  const jobs = deps.db.select({ lessonId: lessonAutoEndEmails.lessonId, userId: lessonAutoEndEmails.userId }).from(lessonAutoEndEmails)
    .where(lessonId === undefined ? pending : and(pending, eq(lessonAutoEndEmails.lessonId, lessonId))).all();
  for (const job of jobs) {
    const key = jobKey(job);
    const mail = tx(deps.db, () => {
      if (!deps.db.select({ status: lessonAutoEndEmails.status }).from(lessonAutoEndEmails).where(and(key, pending)).get()) return;
      const now = deps.now();
      const values = mailDetails(deps, job, now);
      deps.db.update(lessonAutoEndEmails).set(values ? { status: 'sending', attemptedAt: now } : { status: 'skipped' }).where(key).run();
      return values;
    });
    if (!mail) continue;
    let status: 'sent' | 'failed';
    try {
      await mailer.send({ to: mail.to, ...lessonAutoEndedMail(deps.config.origins.main, mail.locale, mail.details) });
      status = 'sent';
    } catch {
      status = 'failed';
    }
    deps.db.update(lessonAutoEndEmails).set({ status }).where(key).run();
  }
}

/** Settle can run inside another transaction. Defer until that stack has finished and committed. */
export function dispatchLessonAutoEndEmail(deps: AppDeps, lessonId: string): void {
  if (!deps.mailer) return;
  setImmediate(() => {
    void sendLessonAutoEndEmails(deps, lessonId).catch(() => {
      // A job still pending is picked up on the notification tick. SMTP errors are recorded above.
    });
  });
}
