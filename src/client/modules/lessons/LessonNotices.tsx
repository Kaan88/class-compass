/**
 * The teacher home's notices about forgotten lessons (S37, D-218), at the top of the page:
 *
 * - a lesson that may be forgotten (old enough and quiet for a while): "Your lesson in 3-A English is
 *   still running since 10:05", when it ends by itself if nothing happens in it, End lesson (opens End
 *   Lesson for that class in the classroom) and Still teaching (`StillTeachingButton`: sent now or not
 *   at all, disabled with a reason offline; on success the banner goes and comes back only after
 *   another quiet spell);
 * - a lesson that ended by itself: "… ended by itself at 11:00 … you can still fill in End Lesson until
 *   the end of Monday, 9 November" with Fill in End Lesson (`?fillIn=<lessonId>`: the End Lesson flow
 *   for that lesson right here, `LateEndLesson`) and Got it, which hides the notice (stored per lesson
 *   on the server, so on every device) but does not close the window: the notification still opens
 *   the flow until the deadline. After the deadline the notice is gone by itself (the server);
 * - lessons already awaiting records from an older version (D-375): one box with a short row per lesson, so several do
 *   not push the menu away. Records wait until the same deadline, with Fill in lesson records
 *   (the same `?fillIn=`) and Leave it empty (asks first: it hides the notice, and nothing opens it again);
 * - an end or fill-in this device could not save (D-356: usually because the screen was locked when it
 *   was sent): the outbox's Needs attention entry, with a Try again that works here, after the PIN.
 *
 * Words and an icon carry the state, never colour alone; buttons are touch targets; nothing moves.
 * Times are shown in the class's timezone.
 */
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import * as L from '../../../shared/contracts/lessons.ts';
import { formatDate } from '../../../shared/i18n/index.ts';
import { call } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { needsEndReview, type OutboxOp } from '../../lib/outbox.ts';
import { getOutbox, useOutboxStatus } from '../../lib/outbox-client.ts';
import { freshMe } from '../../lib/session.ts';
import { showToast } from '../../lib/toast.ts';
import { useRun } from '../../lib/useRun.ts';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { OutboxAttentionTray } from '../../ui/Feedback.tsx';
import { IconClock, IconStop } from '../../ui/icons.tsx';
import { InlineConfirmButton } from '../../ui/InlineConfirm.tsx';
import { PinDialog } from '../../ui/PinDialog.tsx';
import { NOTIFICATIONS_KEY } from '../notifications/Bell.tsx';
import { fillInDay, skippedStepNotes } from './EndLesson.tsx';
import { LateEndLesson } from './LateEndLesson.tsx';
import { StillTeachingButton } from './StillTeachingButton.tsx';
import { classLabel } from './labels.ts';
import { awaitCommand, endRemoveWords, LESSON_NOTICES_KEY } from './lessonClient.ts';

export { LESSON_NOTICES_KEY };

/** `fillIn`: the `?fillIn=<lessonId>` of the teacher home (the flow is shown instead of the notices); `onCloseFillIn` leaves it. */
export function LessonNotices({ fillIn, onCloseFillIn = () => undefined }: { fillIn?: string | undefined; onCloseFillIn?: () => void } = {}) {
  const { t, locale } = useI18n();
  const run = useRun();
  const qc = useQueryClient();
  // A background poll (never keeps an unlock alive): the reminder appears while the page stays open.
  const q = useQuery({ queryKey: LESSON_NOTICES_KEY, queryFn: () => call(L.lessonNotices, {}), refetchInterval: 60_000 });
  const data = q.data;
  const { rejected } = useOutboxStatus();
  const [review, setReview] = useState<{ lessonId: string; opId: string } | null>(null);
  const reopened = fillIn ? null : review;
  const openLesson = fillIn ?? reopened?.lessonId;
  // A lesson end that Try again sent from here (the fill-in page says so itself).
  useEffect(() => {
    if (openLesson) return;
    return getOutbox().onSuccess((op, receipt) => {
      if (op.type !== 'lesson.end') return;
      const summary = receipt.result as L.LessonSummary | null;
      const partial = Boolean(summary?.notApplied?.length);
      const notes = skippedStepNotes(summary, t);
      const message = [notes.other, notes.secret].filter(Boolean).join(' ') || t(partial ? 'summary.partiallySaved' : 'save.saved');
      showToast({ message, kind: partial ? 'info' : 'success', scope: 'sensitive' });
    });
  }, [openLesson, t]);
  /** The entry that waits for the PIN: the screen was locked again when it was sent. */
  const [locked, setLocked] = useState<string | null>(null);
  const sendAgain = async (opId: string) => {
    const sent = await getOutbox().retry(opId);
    if (sent) awaitCommand(sent).catch((err: unknown) => {
      if (err instanceof Error && err.message === 'LESSON_FILL_IN_LOCKED') setLocked(sent);
      else setLocked(null);
    });
  };
  if (openLesson) {
    return (
      <LateEndLesson
        key={openLesson}
        lessonId={openLesson}
        reopenOpId={reopened?.opId}
        onClose={reopened ? () => setReview(null) : onCloseFillIn}
        onSaved={() => {
          void qc.invalidateQueries({ queryKey: LESSON_NOTICES_KEY });
          void qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
        }}
      />
    );
  }
  // A server from before D-356 (a rollback under a newer cached page) sends no `toFinish`.
  const toFinish = data?.toFinish ?? [];
  const known = [...toFinish, ...(data?.autoEnded ?? []), ...(data?.running ?? [])];
  const describe = (op: OutboxOp) => {
    const n = known.find((x) => x.lessonId === op.lessonId);
    return t('command.inClass', { cls: n ? classLabel(n, locale) : t('command.unknownClass'), action: t('command.lesson.end') });
  };
  const refused = q.isPending ? null : (
    <>
      <OutboxAttentionTray
        only={(op) => op.type === 'lesson.end'}
        describe={describe}
        lockedText={t('lessonFillIn.lockedRetry')}
        explain={t('lessonFillIn.refusedExplain')}
        remove={(op) => endRemoveWords(op, t)}
        reviewText={t('lesson.endReviewNeeded')}
        retryLabel={(op) => needsEndReview(op) ? t('lesson.endReview') : undefined}
        onRetry={(id) => {
          const op = rejected.find((r) => r.opId === id);
          if (op && needsEndReview(op)) {
            if (op.lessonId) setReview({ lessonId: op.lessonId, opId: op.opId });
            return;
          }
          void sendAgain(id);
        }}
      />
      {locked ? (
        <PinDialog
          isOpen
          onOpenChange={(open) => (open ? undefined : setLocked(null))}
          title={t('pin.title')}
          onUnlocked={() => {
            void freshMe(qc).catch(() => null);
            void sendAgain(locked);
          }}
        />
      ) : null}
    </>
  );
  if (!data || !known.length) return refused;
  const time = (at: number, tz: string) => formatDate(at, locale, tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const day = (at: number, tz: string) => formatDate(at, locale, tz, { weekday: 'long', day: 'numeric', month: 'long' });
  const dismiss = async (lessonId: string) => {
    const done = await run(() => call(L.dismissLessonNotice, { lessonId }));
    // Gone at once; the next read agrees.
    if (done) qc.setQueryData<L.LessonNotices>(LESSON_NOTICES_KEY, (d) => (d ? { ...d, autoEnded: d.autoEnded.filter((x) => x.lessonId !== lessonId), toFinish: (d.toFinish ?? []).filter((x) => x.lessonId !== lessonId) } : d));
  };
  return (
    <>
    {refused}
    <section className="cc-stack cc-lesson-notices" aria-label={t('lessonNotice.region')} data-testid="lesson-notices">
      {data.running.map((n) => (
        <div key={n.lessonId} className="cc-alert cc-alert--warning cc-lesson-notice" role="status" data-testid="lesson-notice-running">
          <IconClock />
          <div className="cc-stack cc-lesson-notice__body">
            <p className="cc-lesson-notice__text">{t('lessonNotice.running', { cls: classLabel(n, locale), time: time(n.startedAt, n.timezone) })}</p>
            <p className="cc-lesson-notice__sub">{t('lessonNotice.runningAutoEnd', { time: time(n.autoEndAt, n.timezone) })}</p>
            <div className="cc-row">
              <Link to="/classroom" search={{ endLesson: n.contextId }} className={buttonClass('primary')}>
                {t('lessonNotice.endNow')}
              </Link>
              <StillTeachingButton
                contextId={n.contextId}
                lessonId={n.lessonId}
                onDone={() => qc.setQueryData<L.LessonNotices>(LESSON_NOTICES_KEY, (d) => (d ? { ...d, running: d.running.filter((x) => x.lessonId !== n.lessonId) } : d))}
              />
            </div>
          </div>
        </div>
      ))}
      {toFinish.length ? (
        <div className="cc-alert cc-lesson-notice" role="status" data-testid="lesson-notices-to-finish">
          <IconClock />
          <div className="cc-stack cc-lesson-notice__body">
            <p className="cc-lesson-notice__text">{t('lessonNotice.toFinishTitle')}</p>
            <p className="cc-lesson-notice__sub">{t('lessonNotice.toFinishHint')}</p>
            <ul className="cc-lesson-notice__rows">
              {toFinish.map((n) => (
                <li key={n.lessonId} data-testid="lesson-notice-to-finish">
                  <span id={`cc-to-finish-${n.lessonId}`} className="cc-lesson-notice__row-text">
                    {t('lessonNotice.toFinish', { cls: classLabel(n, locale), date: day(n.startedAt, n.timezone), until: fillInDay(n.fillInUntil, locale, n.timezone) })}
                  </span>
                  <Link to="/teacher" search={{ fillIn: n.lessonId }} className={buttonClass('primary')} aria-describedby={`cc-to-finish-${n.lessonId}`}>
                    {t('lessonNotice.finish')}
                  </Link>
                  <InlineConfirmButton
                    message={t('lessonNotice.leaveEmptyConfirm')}
                    confirmLabel={t('lessonNotice.leaveEmpty')}
                    cancelLabel={t('common.cancel')}
                    onConfirm={() => void dismiss(n.lessonId)}
                    aria-describedby={`cc-to-finish-${n.lessonId}`}
                  >
                    {t('lessonNotice.leaveEmpty')}
                  </InlineConfirmButton>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
      {data.autoEnded.map((n) => (
        <div key={n.lessonId} className="cc-alert cc-lesson-notice" role="status" data-testid="lesson-notice-auto-ended">
          <IconStop />
          <div className="cc-stack cc-lesson-notice__body">
            <p className="cc-lesson-notice__text">
              {t('lessonNotice.autoEnded', { cls: classLabel(n, locale), date: day(n.startedAt, n.timezone), time: time(n.endedAt, n.timezone), until: fillInDay(n.fillInUntil, locale, n.timezone) })}
            </p>
            <div className="cc-row">
              <Link to="/teacher" search={{ fillIn: n.lessonId }} className={buttonClass('primary')}>
                {t('lessonNotice.fillIn')}
              </Link>
              <Button onPress={() => dismiss(n.lessonId)}>{t('lessonNotice.gotIt')}</Button>
            </div>
          </div>
        </div>
      ))}
    </section>
    </>
  );
}
