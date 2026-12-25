/**
 * End Lesson (LES-3): the screens of the End Lesson steps the server lists for this lesson (module
 * steps first, then the core reflection), then one 'lesson.end' command and a summary. Works with
 * every optional module switched off (only the reflection remains).
 *
 * Two parts (D-356), because the screen is a class display: what children should see, a neutral cover
 * (the teacher turns the projector away), then the teacher's own records. Each step says which part it
 * belongs to (`endPieces`); only the shown part is rendered. A part without a step is skipped, and the
 * cover with it. From the cover the teacher continues, or ends the lesson with Finish later.
 *
 * Save and end leaves full screen
 * when the teacher's "Full screen during lessons" is on (S18, D-167).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as L from '../../../shared/contracts/lessons.ts';
import type { LessonState, LessonSummary } from '../../../shared/contracts/lessons.ts';
import { formatDate, hasMessage, pickText, type Locale, type MessageKey } from '../../../shared/i18n/index.ts';
import { call } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { getOutbox, useOutboxStatus } from '../../lib/outbox-client.ts';
import { showToast } from '../../lib/toast.ts';
import { Button } from '../../ui/Button.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { IconCheck, IconClock, IconCloudOff, IconFace, IconFlag, IconLock, IconNext, IconPrev, IconSync, IconTarget, IconUp, IconUsers } from '../../ui/icons.tsx';
import { MetricCell } from '../../ui/Students.tsx';
import { classLabel } from './labels.ts';
import { ThemeIllustration } from '../../ui/Mascot.tsx';
import { playEvent } from '../../themes/index.tsx';
import { awaitCommand, awaitOrQueued, sendKeepAlive, sendLessonCommand } from './lessonClient.ts';
import { exitLessonFullscreen, useLessonPrefs } from './fullscreen.tsx';
import { endPieces, endStepUis, type ClassroomContext } from '../registry.ts';
import type { ReflectionValue } from './ReflectionStep.tsx';


/** How often an open End Lesson says "Still teaching" (well inside LESSON_IDLE_BEFORE_AUTO_END_MS). */
export const END_LESSON_KEEPALIVE_MS = 10 * 60_000;
/**
 * An End Lesson nobody touches for this long (no pointer, key or step change) stops saying "Still
 * teaching", so a screen left open does not keep a forgotten lesson alive; any input starts it again.
 */
export const END_LESSON_IDLE_MS = 30 * 60_000;

/**
 * The last day End Lesson can be filled in, as a weekday and date (S37, D-218). `until` is the instant
 * that day ends (00:00 of the day after), so the day shown is the one just before it. The server
 * computes `until`; the client only shows it.
 */
export const fillInDay = (until: number, locale: Locale, timezone: string): string => formatDate(until - 1, locale, timezone, { weekday: 'long', day: 'numeric', month: 'long' });

/** Values typed into the End Lesson steps so far; kept by the classroom page per class and lesson (LES-4). */
export type EndDraft = Record<string, unknown>;

/** Where End Lesson is (D-356): the class part, the cover between the parts, the teacher part. */
export type EndPart = 'class' | 'cover' | 'teacher';

export function EndLessonFlow({
  context,
  lesson,
  draft,
  onDraft,
  onCancel,
  onEnded,
  onQueued,
  live,
  late,
  part: startPart,
  onPart,
}: {
  context: Pick<ClassroomContext, 'id' | 'className' | 'subjectName'>;
  /** The lesson as it was when End Lesson opened (kept on screen if it ends underneath, S37). */
  lesson: LessonState;
  /**
   * The lesson is still running (S37, D-218). While it is, End Lesson open counts as activity: "Still
   * teaching" on opening and every few minutes, so a lesson is never ended by itself under an open
   * End Lesson. Once it is not, the draft stays and a note says Save still keeps it.
   */
  live: boolean;
  /** null = nothing typed yet (each step starts from its initial value). */
  draft: EndDraft | null;
  onDraft: (update: (d: EndDraft | null) => EndDraft) => void;
  onCancel: () => void;
  onEnded: (summary: LessonSummary | null) => void;
  /** The end could not be sent now and waits in the outbox (S26b, D-190). */
  onQueued: () => void;
  /**
   * Filling in a lesson that ended by itself, from the teacher area (S37, D-218): an intro with when it
   * ended and until when it can be filled in, and the steps that can no longer be applied
   * (`canApplyLate` false) shown as not available instead of offered.
   */
  late?: { notAvailable: readonly string[]; endedAt: number; until: number; timezone: string; teacherPartOnly: boolean } | undefined;
  /** The part this class was at (kept by the classroom page like the draft, LES-4); absent = the first one. */
  part?: EndPart | undefined;
  onPart?: ((part: EndPart) => void) | undefined;
}) {
  const { t, locale } = useI18n();
  const uis = endStepUis(lesson.endSteps);
  const initial = (): EndDraft => Object.fromEntries(uis.map((u) => [u.key, u.initial()]));
  const values: EndDraft = { ...initial(), ...draft };
  // Input in the flow (S37, D-218): keeps the keep-alive going; after an idle spell it pings at once.
  const lastInput = useRef(Date.now());
  const onInput = useRef(() => {
    lastInput.current = Date.now();
  });
  const noteInput = () => onInput.current();
  const setValues = (fn: (v: EndDraft) => EndDraft) => {
    noteInput();
    onDraft((d) => fn({ ...initial(), ...d }));
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = classLabel(context, locale);

  // Filling in later is the teacher's alone: one page, the whole End Lesson or only its teacher part.
  const classPieces = late ? [] : endPieces(uis, 'class');
  const teacherPieces = endPieces(uis, late && !late.teacherPartOnly ? 'all' : 'teacher');
  const twoParts = classPieces.length > 0 && teacherPieces.length > 0;
  const [chosen, setChosen] = useState<EndPart>(startPart ?? (classPieces.length ? 'class' : 'teacher'));
  const part: EndPart = twoParts ? chosen : classPieces.length ? 'class' : 'teacher';
  const heading = useRef<HTMLHeadingElement>(null);
  const shownPart = useRef(part);
  // A new part is a new screen: focus (and a screen reader) starts at its heading, in view.
  useLayoutEffect(() => {
    if (shownPart.current === part) return;
    shownPart.current = part;
    heading.current?.focus({ preventScroll: true });
    // The cover whole if it fits, else from its heading, so its two choices are in view on a phone too.
    if (part === 'cover') heading.current?.parentElement?.scrollIntoView?.({ block: 'nearest' });
    heading.current?.scrollIntoView?.({ block: part === 'cover' ? 'nearest' : 'center' });
  }, [part]);
  const go = (next: EndPart) => {
    setError(null);
    setChosen(next);
    onPart?.(next);
  };
  /** The steps that are the teacher's alone: Finish later leaves them (sent as null), unless one was started. */
  const teacherOnly = uis.filter((u) => u.audience === 'teacher');
  const teacherStarted = teacherOnly.some((u) => JSON.stringify(values[u.key]) !== JSON.stringify(u.initial()));

  const prefs = useLessonPrefs();
  useEffect(() => {
    if (!live) return;
    // Best effort, never queued (`sendKeepAlive`): offline the open flow simply does not ping.
    const ping = () => void sendKeepAlive({ contextId: context.id, lessonId: lesson.id });
    let idle = false;
    onInput.current = () => {
      lastInput.current = Date.now();
      if (idle) {
        idle = false;
        ping();
      }
    };
    ping();
    const id = window.setInterval(() => {
      if (Date.now() - lastInput.current >= END_LESSON_IDLE_MS) idle = true;
      else ping();
    }, END_LESSON_KEEPALIVE_MS);
    return () => {
      window.clearInterval(id);
      onInput.current = () => {
        lastInput.current = Date.now();
      };
    };
  }, [live, context.id, lesson.id]);

  const finish = async (later = false) => {
    // S18 (D-167): Save and end leaves full screen (Back to lesson keeps it).
    exitLessonFullscreen(prefs);
    setBusy(true);
    setError(null);
    playEvent('lessonEnd');
    const steps = { ...values };
    const r = steps.reflection as ReflectionValue | undefined;
    if (r) steps.reflection = { rating: r.rating, note: r.note.trim() ? r.note.trim() : null };
    if (later) for (const u of teacherOnly) steps[u.key] = null;
    try {
      const opId = await sendLessonCommand('lesson.end', { contextId: context.id, lessonId: lesson.id, steps });
      // Offline (D-190): the end waits in the outbox and the classroom shows it as saved.
      const outcome = await awaitOrQueued(opId);
      if (outcome.queued) {
        onQueued();
        return;
      }
      // From the teacher area (late) the note is teacher-area only; on the board it is classroom-safe.
      showToast({ message: t('lesson.toast.ended', { cls: label }), kind: 'success', scope: late ? 'sensitive' : 'classroom' });
      onEnded(outcome.result as LessonSummary | null);
    } catch (err) {
      // A refusal with a reason of its own (the fill-in window closed, S37) says so; anything else as before.
      const reason = err instanceof Error ? `error.${err.message}` : '';
      setError(late && hasMessage(reason) ? t(reason as MessageKey) : t('lesson.endFailed'));
      setBusy(false);
    }
  };

  const endedUnderneath =
    live || late ? null : (
      <p className="cc-offline-note" role="status" data-testid="end-lesson-ended-underneath">
        <IconClock />
        <span>{t('lesson.endedUnderneath')}</span>
      </p>
    );
  const progress = (
    <>
      {error ? <Alert>{error}</Alert> : null}
      {busy && !error ? (
        <p role="status" className="cc-muted">
          {t('lesson.ending')}
        </p>
      ) : null}
    </>
  );
  const backToLesson = (
    <Button size="big" onPress={onCancel} isDisabled={busy}>
      <IconPrev />
      {t(late?.teacherPartOnly ? 'lessonFillIn.back' : 'lesson.backToLesson')}
    </Button>
  );
  const toClassPart = (
    <Button size="big" onPress={() => go('class')} isDisabled={busy}>
      <IconUsers />
      {t('lesson.toClassPart')}
    </Button>
  );

  if (part === 'cover') {
    // Neutral on purpose: no name, no step and no answer, so it may stay on the display.
    return (
      <section className="cc-card cc-stack cc-end-cover" aria-labelledby="cc-end-title" data-testid="end-lesson" data-part="cover" onPointerDownCapture={noteInput} onKeyDownCapture={noteInput} data-cc-solid="">
        <ThemeIllustration name="endLesson" width={110} />
        <h2 id="cc-end-title" className="cc-h1" ref={heading} tabIndex={-1}>
          {t('lesson.cover.title')}
        </h2>
        <p className="cc-end-cover__body">{t('lesson.cover.body')}</p>
        <div className="cc-row cc-end-cover__choices">
          <Button size="big" variant="primary" onPress={() => go('teacher')} isDisabled={busy}>
            <IconLock />
            {t('lesson.cover.continue')}
          </Button>
          {teacherStarted ? null : (
            <Button size="big" onPress={() => void finish(true)} isDisabled={busy} aria-describedby="cc-end-later">
              <IconClock />
              {t('lesson.cover.later')}
            </Button>
          )}
        </div>
        <p id="cc-end-later" className="cc-muted">
          {t(teacherStarted ? 'lesson.cover.started' : 'lesson.cover.laterHint')}
        </p>
        {endedUnderneath}
        {progress}
        <div className="cc-row cc-end-actions" data-testid="end-lesson-actions">
          {backToLesson}
          {toClassPart}
        </div>
      </section>
    );
  }

  return (
    <section className="cc-card cc-stack" aria-labelledby="cc-end-title" data-testid="end-lesson" data-part={part} onPointerDownCapture={noteInput} onKeyDownCapture={noteInput} data-cc-solid="">
      <div className="cc-flow-head">
        <ThemeIllustration name="endLesson" width={150} />
        <h2 id="cc-end-title" className="cc-h1" ref={heading} tabIndex={-1}>
          {t(part === 'teacher' && (twoParts || late?.teacherPartOnly) ? 'lesson.teacherPart.title' : 'lesson.endTitle', { cls: label })}
        </h2>
      </div>
      {part === 'teacher' && twoParts ? (
        <p className="cc-row cc-muted">
          <IconLock />
          <span>{t('lesson.teacherPart.note')}</span>
        </p>
      ) : null}
      {late ? (
        <p className="cc-offline-note" role="status" data-testid="end-lesson-fill-in">
          <IconClock />
          <span>
            {t(late.teacherPartOnly ? 'lessonFillIn.laterIntro' : 'lessonFillIn.intro', {
              time: formatDate(late.endedAt, locale, late.timezone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
              until: fillInDay(late.until, locale, late.timezone),
            })}
          </span>
        </p>
      ) : null}
      {(part === 'class' ? classPieces : teacherPieces).map(({ key, title, Component }) => (
        <section key={key} className="cc-stack" aria-label={t(title)} data-step={key}>
          <h3 className="cc-h2">{t(title)}</h3>
          {late?.notAvailable.includes(key) ? (
            <p className="cc-muted" data-testid="end-step-not-available">
              {t('summary.notApplied', { steps: t(title) })}
            </p>
          ) : (
            <Component lesson={lesson} value={values[key]} onChange={(v) => setValues((s) => ({ ...s, [key]: v }))} />
          )}
        </section>
      ))}
      {endedUnderneath}
      {progress}
      {/* Pinned to the bottom of the screen: Save is in reach however long the steps are (D-139). */}
      <div className="cc-row cc-end-actions" data-testid="end-lesson-actions">
        {backToLesson}
        {part === 'teacher' && twoParts ? toClassPart : null}
        {part === 'class' && twoParts ? (
          <Button size="big" variant="primary" className="cc-push-right" onPress={() => go('cover')} isDisabled={busy}>
            {t('lesson.toCover')}
            <IconNext />
          </Button>
        ) : (
          <Button size="big" variant={late?.teacherPartOnly ? 'primary' : 'danger'} className="cc-push-right" onPress={() => void finish()} isDisabled={busy}>
            {late?.teacherPartOnly ? <IconCheck /> : <IconFlag />}
            {t(late?.teacherPartOnly ? 'common.save' : 'lesson.saveAndEnd')}
          </Button>
        )}
      </div>
    </section>
  );
}

/**
 * A lesson end that waits in the outbox (S26b, D-190): this device is offline, so the end is saved
 * here and sent when the connection returns; then the summary appears. Shown instead of the board,
 * also after a reload offline (the device copy still shows the lesson running, and anything done on
 * that board would be refused once the end is sent). While offline the teacher can take it back.
 */
export function QueuedEndCard({ context, opId, onEnded }: { context: ClassroomContext; opId: string; onEnded: (summary: LessonSummary | null) => void }) {
  const { t, locale } = useI18n();
  const label = classLabel(context, locale);
  const status = useOutboxStatus();
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    let live = true;
    awaitCommand(opId).then(
      (summary) => {
        if (!live) return;
        showToast({ message: t('lesson.toast.ended', { cls: label }), kind: 'success', scope: 'classroom' });
        onEnded(summary as LessonSummary | null);
      },
      // A refused end is listed in "Needs attention" (with the class), like any refused command.
      () => undefined,
    );
    return () => {
      live = false;
    };
    // The end is followed once per queued command (the label and handler of the first render).
  }, [opId]);

  const canCancel = !status.online && !status.sending;
  return (
    <section className="cc-card cc-stack cc-queued-start" data-testid="queued-end" aria-labelledby="cc-queued-end-title" data-cc-solid="">
      <h2 id="cc-queued-end-title" className="cc-h2 cc-row">
        {status.online ? <IconSync /> : <IconCloudOff />}
        {t('lesson.queuedEnd.title', { cls: label })}
      </h2>
      <p role="status">{status.online ? t('lesson.queuedEnd.sending') : t('lesson.queuedEnd.offline')}</p>
      {canCancel ? (
        <div>
          <Button
            isDisabled={cancelling}
            onPress={() => {
              setCancelling(true);
              void getOutbox()
                .dismiss(opId)
                .finally(() => setCancelling(false));
            }}
          >
            <IconPrev />
            {t('lesson.queuedEnd.cancel')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/** The class's answer to "Did we reach our goal?" as a word with an icon (never colour alone, D-188). */
const GOAL_OUTCOME_ICON = { reached: IconCheck, partly: IconTarget, notYet: IconUp } as const;

function GoalOutcome({ outcome }: { outcome: keyof typeof GOAL_OUTCOME_ICON | null }) {
  const { t } = useI18n();
  if (!outcome) return <span className="cc-muted">{t('summary.goalNotAnswered')}</span>;
  const Icon = GOAL_OUTCOME_ICON[outcome];
  return (
    <span className="cc-row" data-outcome={outcome}>
      <Icon />
      {t(`lessonGoals.outcome.${outcome}`)}
    </span>
  );
}

/**
 * After End Lesson: what was saved (LES-3), then back to the class picker. With Lesson goals on, today's
 * goal and the class's answer (S28a, D-197): the classroom sees it, so words only about the class, and
 * an unanswered goal reads "Not answered", never as a failure. On the class display the teacher part is
 * only named (saved, or waiting: D-356); its answers are shown in the teacher area alone (`audience`).
 */
export function LessonSummaryView({
  lessonId,
  timezone,
  initial,
  onDone,
  audience = 'class',
}: {
  lessonId: string;
  timezone: string;
  initial: LessonSummary | null;
  onDone: () => void;
  audience?: 'class' | 'teacher';
}) {
  const { t, locale } = useI18n();
  const q = useQuery({ queryKey: ['classroom', 'summary', lessonId], queryFn: () => call(L.lessonSummary, { lessonId }), ...(initial ? { initialData: initial } : {}) });
  const s = q.data;
  return (
    <section className="cc-card cc-stack" aria-labelledby="cc-summary-title" data-testid="lesson-summary" data-cc-solid="">
      <h2 id="cc-summary-title" className="cc-h1">
        {t('summary.title')}
      </h2>
      {s?.autoEnded ? (
        <p className="cc-offline-note" role="status" data-testid="summary-auto-ended">
          <IconClock />
          <span>{t('summary.autoEndedNote')}</span>
        </p>
      ) : null}
      {s?.notApplied?.filter((k) => k !== 'secretStudents').length ? (
        // S37 (D-218): a late End Lesson saved everything it could; these steps could not be saved any more.
        <p className="cc-offline-note" role="status" data-testid="summary-not-applied">
          <IconClock />
          <span>{t('summary.notApplied', { steps: endStepUis(s.notApplied.filter((k) => k !== 'secretStudents')).map((u) => t(u.title)).join(', ') })}</span>
        </p>
      ) : null}
      {s?.notApplied?.includes('secretStudents') ? (
        // S42 second review (D-230): the Secret Student results of a late End Lesson are saved only while this screen is unlocked and the time is open.
        <p className="cc-offline-note" role="status" data-testid="summary-secret-not-saved">
          <IconClock />
          <span>{t('summary.secretNotSaved')}</span>
        </p>
      ) : null}
      {s ? (
        <dl className="cc-summary">
          <dt>{t('summary.class')}</dt>
          <dd>{classLabel({ className: s.className, subjectName: s.subjectName }, locale)}</dd>
          <dt>{t('summary.time')}</dt>
          <dd>
            {formatDate(s.startedAt, locale, timezone, { weekday: 'long', day: 'numeric', month: 'long' })} · {formatDate(s.startedAt, locale, timezone, { hour: '2-digit', minute: '2-digit' })}
            {s.endedAt && s.autoEnded
              ? // S37 (D-218): the last activity, not a length anyone chose: no minutes.
                ` (${t('summary.autoEnded', { time: formatDate(s.endedAt, locale, timezone, { hour: '2-digit', minute: '2-digit' }) })})`
              : s.endedAt
                ? `–${formatDate(s.endedAt, locale, timezone, { hour: '2-digit', minute: '2-digit' })} (${t('summary.minutes', { count: Math.max(1, Math.round((s.endedAt - s.startedAt) / 60_000)) })})`
                : ''}
          </dd>
          {s.stageCount > 0 ? (
            <>
              <dt>{t('summary.routine')}</dt>
              <dd>{t('summary.stages', { name: pickText(s.routineName, locale), reached: s.stageReached, total: s.stageCount })}</dd>
            </>
          ) : null}
          {s.lessonGoal?.text ? (
            <>
              <dt>{t('summary.goal')}</dt>
              <dd className="cc-summary__goal" data-testid="summary-goal">
                <span className="cc-summary__goal-text">{s.lessonGoal.text}</span>
                <GoalOutcome outcome={s.lessonGoal.outcome} />
              </dd>
            </>
          ) : null}
          {s.attendance ? (
            <>
              <dt>{t('summary.attendance')}</dt>
              <dd className="cc-row">
                {(['present', 'late', 'absent', 'excused', 'not_recorded'] as const).map((k) => (
                  <span key={k}>
                    {t(`attendance.status.${k}`)}: <MetricCell value={s.attendance![k]} />
                  </span>
                ))}
              </dd>
            </>
          ) : null}
          <dt>{t(audience === 'class' && !s.autoEnded ? 'summary.teacherPart' : 'reflection.title')}</dt>
          <dd className="cc-row" data-testid="summary-teacher-part">
            {audience === 'class' && !s.autoEnded ? (
              <span className="cc-row">
                {s.reflection ? <IconCheck /> : <IconClock />}
                {t(s.reflection ? 'summary.teacherPart.saved' : 'summary.teacherPart.later')}
              </span>
            ) : s.reflection?.rating ? (
              <span className="cc-row">
                <IconFace level={s.reflection.rating as 1 | 2 | 3 | 4} />
                {t(`reflection.rating.${s.reflection.rating as 1 | 2 | 3 | 4}`)}
              </span>
            ) : (
              <span className="cc-muted">{t('reflection.none')}</span>
            )}
            {audience === 'teacher' && s.reflection?.note ? <span>“{s.reflection.note}”</span> : null}
          </dd>
        </dl>
      ) : (
        <p className="cc-muted">{q.isError ? t('summary.pending') : t('common.loading')}</p>
      )}
      <div>
        <Button size="big" variant="primary" onPress={onDone}>
          {t('summary.backToClasses')}
        </Button>
      </div>
    </section>
  );
}
