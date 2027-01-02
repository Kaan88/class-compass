/**
 * End Lesson (LES-3): the End Lesson steps the server lists for this lesson (module
 * steps first, then the core reflection), then one 'lesson.end' command and a summary. Works with
 * every optional module switched off (only the reflection remains).
 *
 * One page (D-375): the class steps, then the records and the reflection.
 *
 * Save and end leaves full screen
 * when the teacher's "Full screen during lessons" is on (S18, D-167).
 */
import { useEffect, useLayoutEffect, useRef, useState, type DependencyList, type RefObject } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as L from '../../../shared/contracts/lessons.ts';
import type { LessonState, LessonSummary, TeacherLessonSummary } from '../../../shared/contracts/lessons.ts';
import { formatDate, hasMessage, pickText, type Locale, type MessageKey } from '../../../shared/i18n/index.ts';
import { call } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { canOmitEndStep, madeOrder, needsEndReview, type OutboxOp } from '../../lib/outbox.ts';
import { getOutbox, useOutboxStatus } from '../../lib/outbox-client.ts';
import { freshMe } from '../../lib/session.ts';
import { showToast } from '../../lib/toast.ts';
import { Button } from '../../ui/Button.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { IconCheck, IconClock, IconCloudOff, IconFace, IconFlag, IconPrev, IconSync, IconTarget, IconUnlock, IconUp } from '../../ui/icons.tsx';
import { PinDialog } from '../../ui/PinDialog.tsx';
import { MetricCell } from '../../ui/Students.tsx';
import { InlineConfirmButton } from '../../ui/InlineConfirm.tsx';
import { useLayoutFit } from '../../ui/useLayoutFit.ts';
import { usePressGuard } from '../../ui/usePressGuard.ts';
import { CancelLessonRow, CancelledElsewhereCard } from './CancelLesson.tsx';
import { classLabel } from './labels.ts';
import { ThemeIllustration } from '../../ui/Mascot.tsx';
import { playEvent } from '../../themes/index.tsx';
import { awaitCommand, awaitOrQueued, coversEndStep, endStepsOf, sendKeepAlive, sendLessonCommand } from './lessonClient.ts';
import { exitLessonFullscreen, useLessonPrefs } from './fullscreen.tsx';
import { endStepUis, type ClassroomContext } from '../registry.ts';
import type { EndStepUi } from '../types.ts';
import type { ReflectionValue } from './ReflectionStep.tsx';


/** How often an open End Lesson says "Still teaching" (well inside LESSON_IDLE_BEFORE_AUTO_END_MS). */
export const END_LESSON_KEEPALIVE_MS = 10 * 60_000;
/**
 * An End Lesson nobody touches for this long (no pointer, key or step change) stops saying "Still
 * teaching", so a screen left open does not keep a forgotten lesson alive; any input starts it again.
 */
export const END_LESSON_IDLE_MS = 30 * 60_000;
/**
 * The pinned buttons take one row or only the main one stays pinned (`data-pinned="main"`, app.css): two rows of
 * them would cover a third of a small screen. `--cc-end-pinned` is the height of what is pinned: a control that Tab
 * reaches stops above it. Measured, because both depend on the width, the text size and the language.
 */
function fitPinned(section: HTMLElement) {
  // Without transitions: with reduced motion every property has a very short one, and a size read right after a change is still the old one.
  section.setAttribute('data-measuring', '');
  section.removeAttribute('data-pinned');
  const buttons = [...section.querySelectorAll<HTMLElement>(':scope > .cc-end-actions > .cc-btn')];
  const first = buttons[0];
  const wraps = first && first.offsetHeight > 0 && buttons.some((b) => b.offsetTop >= first.offsetTop + first.offsetHeight);
  if (wraps) section.setAttribute('data-pinned', 'main');
  measurePinned(section);
  section.removeAttribute('data-measuring');
}
function measurePinned(section: HTMLElement) {
  const bar = section.querySelector<HTMLElement>(':scope > .cc-end-actions');
  // (A row that gave its box up has no height of its own: then the main button is what is pinned.)
  const pinned = bar?.offsetHeight || (bar?.lastElementChild as HTMLElement | null | undefined)?.offsetHeight;
  if (pinned) section.style.setProperty('--cc-end-pinned', `${pinned}px`);
}
/**
 * `fitPinned` whenever its answer may change. On the classroom screen the root text size follows the window's height
 * too, which `useLayoutFit` (width, fonts, display settings) does not see: the buttons' own size does.
 */
function usePinnedFit(section: RefObject<HTMLElement | null>, deps: DependencyList) {
  useLayoutFit(section, fitPinned, deps);
  useLayoutEffect(() => {
    const el = section.current;
    const bar = el?.querySelector(':scope > .cc-end-actions');
    if (!el || !bar || typeof ResizeObserver === 'undefined') return;
    const size = () => `${el.clientWidth}|${getComputedStyle(document.documentElement).fontSize}`;
    let fitted = size();
    const ro = new ResizeObserver(() => {
      // The fit changes the buttons itself: it runs again only for another width or text size, so it cannot loop.
      if (size() === fitted) return measurePinned(el);
      fitted = size();
      fitPinned(el);
    });
    for (const x of [bar, ...bar.children]) ro.observe(x);
    return () => ro.disconnect();
  }, deps);
}

/**
 * The last day End Lesson can be filled in, as a weekday and date (S37, D-218). `until` is the instant
 * that day ends (00:00 of the day after), so the day shown is the one just before it. The server
 * computes `until`; the client only shows it.
 */
export const fillInDay = (until: number, locale: Locale, timezone: string): string => formatDate(until - 1, locale, timezone, { weekday: 'long', day: 'numeric', month: 'long' });

/** Values typed into the End Lesson steps so far; kept by the classroom page per class and lesson (LES-4). */
export type EndDraft = Record<string, unknown>;
/** Decisions belong to the refused saves the teacher reviewed, not to a mounted view. */
export type EndDecisions = Map<string, Map<string, 'edited' | 'omitted'>>;

/** The answers of an end that waits or was refused, as the steps hold them: she goes on from what she typed. */
export function draftOfEnd(payload: unknown): EndDraft {
  const draft: EndDraft = Object.fromEntries(Object.entries((payload as { steps?: EndDraft } | null)?.steps ?? {}).filter(([, v]) => v !== null));
  const r = draft.reflection as { rating?: number | null; note?: string | null } | undefined;
  if (r) draft.reflection = { rating: r.rating ?? null, note: r.note ?? '' } satisfies ReflectionValue;
  return draft;
}

/** Something was filled in: the step's value is no longer the one it starts with. */
const answered = (u: EndStepUi, value: unknown) => value !== undefined && JSON.stringify(value) !== JSON.stringify(u.initial());

/**
 * The answers of several refused ends of one lesson, given oldest first (D-356): each step from the newest one that
 * holds an answer to it, so a legacy end that left the reflection for later never hides what was typed before.
 * Null when none holds an answer.
 */
export function draftOfEnds(payloads: readonly unknown[]): EndDraft | null {
  const draft: EndDraft = {};
  for (const d of payloads.map(draftOfEnd)) for (const u of endStepUis(Object.keys(d))) if (answered(u, d[u.key])) draft[u.key] = d[u.key];
  return Object.keys(draft).length ? draft : null;
}

type DroppedAnswers = 'reflection' | 'secret' | 'both' | 'unknown';

/** Restore only class answers after a reload; say which private answers would be dropped. */
function withoutPrivateAnswers(draft: EndDraft): { draft: EndDraft; dropped: DroppedAnswers | false } {
  const own = endStepUis(Object.keys(draft)).filter((u) => u.privateDraft || u.Records);
  const keys = new Set(own.map((u) => u.key));
  const filled = own.filter((u) => answered(u, draft[u.key])).map((u) => u.key);
  const dropped = filled.some((key) => key !== 'reflection' && key !== 'secretStudents') ? 'unknown'
    : filled.length === 2 ? 'both' : filled[0] === 'reflection' ? 'reflection' : filled[0] === 'secretStudents' ? 'secret' : false;
  return { draft: Object.fromEntries(Object.entries(draft).filter(([k]) => !keys.has(k))), dropped };
}

/**
 * The ends sent since this page was loaded. Only their private answers may come back on the class display: whoever stands
 * there after a reload has not shown to be the teacher who typed it (D-356).
 */
export const endsOfThisVisit = new Set<string>();

export type EndRefusal = { reason: string; opId?: string | undefined; step?: string | undefined };

export function keptEndRefusal(op: OutboxOp | undefined): EndRefusal | null {
  return op && needsEndReview(op) && op.error?.reason
    ? { opId: op.opId, reason: op.error.reason, step: op.error.step }
    : null;
}

/** Warn about an earlier reflection only if the current draft would not save the same answers. */
export function earlierRefusedEnd(rejected: readonly OutboxOp[], contextId: string, lessonId: string, draft: EndDraft | null) {
  const earlier = rejected.filter((op) => op.type === 'lesson.end' && op.contextId === contextId && op.lessonId === lessonId && !endsOfThisVisit.has(op.opId));
  if (!earlier.length) return null;
  const current = draft?.reflection as ReflectionValue | undefined;
  for (const op of earlier) {
    const saved = L.ReflectionStepInput.safeParse(endStepsOf(op.payload)?.reflection);
    if (saved.success && ((saved.data.rating !== null && saved.data.rating !== current?.rating) ||
      (saved.data.note && saved.data.note !== current?.note.trim()))) return 'reflection';
  }
  return 'answers';
}

/** Refused drafts are private to this visit on the display; older entries are recoverable in the teacher menu. */
export function refusedEndsOnDisplay(rejected: readonly OutboxOp[], contextId: string, lessonId: string) {
  const ends = rejected.filter((op) => op.type === 'lesson.end' && op.contextId === contextId && op.lessonId === lessonId);
  const here = ends.filter((op) => endsOfThisVisit.has(op.opId)).sort((a, b) => madeOrder(a) - madeOrder(b));
  return { draft: draftOfEnds(here.map((op) => op.payload)), refusal: keptEndRefusal(here.at(-1)), restored: here.map((o) => o.opId) };
}
export function endRefusal(err: unknown): EndRefusal {
  return err instanceof Error
    ? { reason: err.message, step: 'step' in err && typeof err.step === 'string' ? err.step : undefined }
    : { reason: 'REJECTED' };
}

export function EndLessonFlow({
  context,
  lesson,
  draft,
  onDraft,
  onCancel,
  onEnded,
  onQueued,
  onLessonCancelled,
  onCancelQueued,
  live,
  attendanceOn = false,
  late,
  teacherRecovery = false,
  initialRefusal,
  restoredEnds = [],
  reviewDecisions,
  keptInTeacherMenu = null,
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
  attendanceOn?: boolean;
  /** null = nothing typed yet (each step starts from its initial value). */
  draft: EndDraft | null;
  onDraft: (update: (d: EndDraft | null) => EndDraft) => void;
  onCancel: () => void;
  onEnded: (summary: LessonSummary | null) => void;
  /** The end could not be sent now and waits in the outbox (S26b, D-190). */
  onQueued: (opId: string) => void;
  /** The lesson was cancelled (D-360), here or on another device: End Lesson has nothing left to do. Absent in the teacher area, where it is not offered. */
  onLessonCancelled?: ((restoreFocus: boolean) => void) | undefined;
  /** "Cancel this lesson" could not be sent now and waits in the outbox. */
  onCancelQueued?: ((restoreFocus: boolean) => void) | undefined;
  /**
   * Filling in a lesson that ended by itself, from the teacher area (S37, D-218): an intro with when it
   * ended and until when it can be filled in, and the steps that can no longer be applied
   * (`canApplyLate` false) shown as not available instead of offered.
   */
  late?: { notAvailable: readonly string[]; endedAt: number; until: number; timezone: string; recordsOnly: boolean; closedReview?: true | undefined } | undefined;
  /** A refused end reopened in the teacher menu for a lesson that is still running. */
  teacherRecovery?: boolean;
  initialRefusal?: EndRefusal | null | undefined;
  /** Refused saves used to fill this form, not every save for the lesson. */
  restoredEnds?: readonly string[];
  reviewDecisions?: EndDecisions;
  keptInTeacherMenu?: 'reflection' | 'answers' | null;
}) {
  const { t, locale } = useI18n();
  const uis = endStepUis(late?.closedReview ? lesson.endSteps.filter((k) => k === 'secretStudents') : lesson.endSteps);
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
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  /** Why the last save was refused (the server's reason, or another failure's message). */
  const [refused, setRefused] = useState<EndRefusal | null>(initialRefusal ?? null);
  const [reviewAttempt, setReviewAttempt] = useState(0);
  const localDecisions = useRef<EndDecisions>(new Map());
  const decisions = reviewDecisions ?? localDecisions.current;
  const reviewSources = () => getOutbox().getStatus().rejected.filter((op) =>
    op.type === 'lesson.end' && op.lessonId === lesson.id && op.contextId === context.id &&
    (restoredEnds.includes(op.opId) || op.opId === refused?.opId || decisions.has(op.opId)));
  const rememberDecision = (key: string, decision: 'edited' | 'omitted') => {
    // Use the same source as the merged draft: the newest row that answered this step. Never
    // credit an older row just because a later edit happens to match what it contained.
    const ui = endStepUis([key])[0];
    if (!ui) return;
    const source = reviewSources().sort((a, b) => madeOrder(b) - madeOrder(a)).find((op) =>
      (restoredEnds.includes(op.opId) || op.opId === refused?.opId) && answered(ui, draftOfEnd(op.payload)[key]));
    const compare = (value: unknown) => {
      const note = key === 'reflection' ? (value as ReflectionValue | undefined)?.note : undefined;
      return JSON.stringify(typeof note === 'string' ? { ...(value as ReflectionValue), note: note.trim() } : value);
    };
    if (!source || compare(draftOfEnd(source.payload)[key]) !== compare(values[key])) return;
    const keys = decisions.get(source.opId) ?? new Map<string, 'edited' | 'omitted'>();
    keys.set(key, decision);
    decisions.set(source.opId, keys);
  };
  const [pinOpen, setPinOpen] = useState(false);
  /** "Cancel this lesson" is on its way (D-360). */
  const [cancelling, setCancelling] = useState(false);
  const locked = busy || cancelling;
  // The lesson is gone underneath: ended (what was typed can still be kept) or cancelled on another device (nothing can).
  const gone = useQuery({ queryKey: ['classroom', 'lessonGone', lesson.id], queryFn: () => call(L.lessonSummary, { lessonId: lesson.id }), enabled: !live && !late && !locked && Boolean(onLessonCancelled) });
  const qc = useQueryClient();
  const label = classLabel(context, locale);

  const section = useRef<HTMLElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const saveGuard = usePressGuard(saveButton, true);
  const onSaveButton = (e: { target: EventTarget }) => saveButton.current?.contains(e.target as Node);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus();
  }, []);
  usePinnedFit(section, [locale]);
  const [recordsBlocked, setRecordsBlocked] = useState<Record<string, boolean>>({});
  const recordsOnly = late?.recordsOnly || false;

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

  const finish = async (omit?: string) => {
    if (sending.current || cancelling) return;
    sending.current = true;
    // S18 (D-167): Save and end leaves full screen (Back to lesson keeps it).
    exitLessonFullscreen(prefs);
    setBusy(true);
    setRefused(null);
    playEvent('lessonEnd');
    const steps = { ...values };
    if (omit) {
      rememberDecision(omit, 'omitted');
      delete steps[omit];
    }
    const r = (steps.reflection as ReflectionValue | undefined) ?? (late?.closedReview ? undefined : { rating: null, note: '' });
    if (r) steps.reflection = { rating: r.rating, note: r.note.trim() ? r.note.trim() : null };
    // All other answers in a reviewed row must still be carried. A hidden step is not a decision to discard it, unless the teacher confirmed the omission.
    const reviewedEndIds = reviewSources().filter((op) => {
      const decided = decisions.get(op.opId);
      const before = endStepsOf(op.payload);
      return decided && before && Object.entries(before).every(([key, old]) =>
        coversEndStep(key, old, steps[key]) || decided.get(key) === 'omitted' ||
        (decided.get(key) === 'edited' && steps[key] != null &&
          uis.some((u) => u.key === key) && !late?.notAvailable.includes(key)));
    }).map((op) => op.opId);
    let opId: string | undefined;
    try {
      opId = await sendLessonCommand('lesson.end', { contextId: context.id, lessonId: lesson.id, steps, ...(late || teacherRecovery ? { fillIn: true } : {}) }, reviewedEndIds);
      // Only remove the confirmed omission from the on-page draft after the replacement is durable.
      if (omit) setValues((v) => Object.fromEntries(Object.entries(v).filter(([key]) => key !== omit)));
      endsOfThisVisit.add(opId);
      // Offline (D-190): the end waits in the outbox and the classroom shows it as saved.
      const outcome = await awaitOrQueued(opId);
      if (outcome.queued) {
        onQueued(opId);
        return;
      }
      // From the teacher area (late) the note is teacher-area only; on the board it is classroom-safe.
      const summary = outcome.result as LessonSummary | null;
      const partial = Boolean(summary?.notApplied?.length);
      showToast({ message: partial ? t('summary.partiallySaved') : t('lesson.toast.ended', { cls: label }), kind: partial ? 'info' : 'success', scope: late || teacherRecovery ? 'sensitive' : 'classroom' });
      onEnded(summary);
    } catch (err) {
      const next = endRefusal(err);
      if (next.reason === 'SECRET_ANSWER_CHANGED') setReviewAttempt((n) => n + 1);
      setRefused({ ...next, opId });
      sending.current = false;
      setBusy(false);
    }
  };
  // A refusal with a reason of its own (the fill-in window closed, S37; ended on another device) says so; anything else as before.
  const reason = refused?.reason;
  const unavailable = canOmitEndStep(reason);
  const reviewing = reason === 'SECRET_ANSWER_CHANGED';
  // Older refusals have no step key. Only offer omission if the outdated step can be identified unambiguously.
  const missing = unavailable && !refused?.step ? endStepUis(Object.keys(values)).filter((u) =>
    answered(u, values[u.key]) && (!uis.some((shown) => shown.key === u.key) || late?.notAvailable.includes(u.key))) : [];
  const unavailableKey = refused?.step ?? (missing.length === 1 ? missing[0]?.key : undefined);
  const omittedStep = !late?.closedReview && unavailable && unavailableKey && Object.hasOwn(values, unavailableKey) && values[unavailableKey] != null
    ? endStepUis([unavailableKey])[0] : undefined;
  const refusedText = !reason ? null : (late || !live || teacherRecovery || reviewing || unavailable || reason === 'LESSON_FILL_IN_LOCKED') && hasMessage(`error.${reason}`)
      ? t(`error.${reason}` as MessageKey) : t('lesson.endFailed');
  // The reason and its button whole in view, above the pinned buttons.
  const refusedBox = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (refused !== null) refusedBox.current?.scrollIntoView?.({ block: 'nearest' });
  }, [refused]);
  /** In the teacher area the PIN is asked for right here, so the answers stay on the page (D-356). */
  const unlockHere = Boolean(late || teacherRecovery) && reason === 'LESSON_FILL_IN_LOCKED';

  const endedUnderneath =
    live || late || (onLessonCancelled && (!gone.data || gone.data.status === 'cancelled')) ? null : (
      <p className="cc-offline-note" role="status" data-testid="end-lesson-ended-underneath">
        <IconClock />
        <span>{t('lesson.endedUnderneath')}</span>
      </p>
    );
  const canStillEnd = live || gone.data?.autoEnded === true;
  const progress = (
    <>
      {keptInTeacherMenu ? <p className="cc-offline-note" role="status" data-testid="end-kept-in-teacher-menu">{t(keptInTeacherMenu === 'reflection' && canStillEnd ? 'lessonFillIn.keptReflectionInTeacherMenu' : 'lessonFillIn.keptInTeacherMenu')}</p> : null}
      {refusedText ? (
        <div ref={refusedBox} className="cc-stack" data-testid="end-lesson-refused">
          <Alert>{refusedText}</Alert>
          {omittedStep ? (
            <InlineConfirmButton guarded isDisabled={locked} message={t('lesson.endOmitConfirm', { step: t(omittedStep.title) })} confirmLabel={t('lesson.endOmit')} cancelLabel={t('common.cancel')} onConfirm={() => void finish(omittedStep.key)}>
              {t('lesson.endOmit')}
            </InlineConfirmButton>
          ) : null}
          {unlockHere ? (
            <div>
              <Button variant="primary" onPress={() => setPinOpen(true)}>
                <IconUnlock />
                {t('lessonFillIn.unlockSave')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {pinOpen ? (
        <PinDialog
          isOpen
          onOpenChange={setPinOpen}
          title={t('pin.title')}
          onUnlocked={() => {
            void freshMe(qc).catch(() => null);
            void finish();
          }}
        />
      ) : null}
      {busy && !refusedText ? (
        <p role="status" className="cc-muted">
          {t('lesson.ending')}
        </p>
      ) : null}
    </>
  );
  // Offered on the class display only (D-360).
  const cancelRow =
    late || teacherRecovery || !live || !onLessonCancelled ? null : (
      <CancelLessonRow
        context={context}
        lesson={lesson}
        isDisabled={locked}
        attendanceOn={attendanceOn}
        focusHeading={() => heading.current?.focus()}
        onSending={setCancelling}
        onCancelled={() => {
          if (section.current) exitLessonFullscreen(prefs);
          onLessonCancelled(heading.current !== null && document.activeElement === heading.current);
        }}
        onQueued={() => onCancelQueued?.(heading.current !== null && document.activeElement === heading.current)}
      />
    );
  const backToLesson = (
    <Button size="big" onPress={onCancel} isDisabled={locked}>
      <IconPrev />
      {t(recordsOnly || teacherRecovery ? 'lessonFillIn.back' : 'lesson.backToLesson')}
    </Button>
  );
  if (onLessonCancelled && !live && gone.data?.status === 'cancelled') return <CancelledElsewhereCard onDone={onLessonCancelled} />;

  const inTeacherArea = Boolean(late || teacherRecovery);
  const stepProps = (key: string) => ({
    lesson,
    value: values[key],
    reviewAnswers: reviewing ? reviewAttempt : undefined,
    onChange: (v: unknown) => {
      rememberDecision(key, 'edited');
      setValues((old) => ({ ...old, [key]: v }));
    },
  });
  const renderStep = ({ key, title, Component, Records, privateDraft }: EndStepUi) => {
    const Step = inTeacherArea ? Records ?? Component : Component;
    return (
      <section key={key} className={!inTeacherArea && !privateDraft ? 'cc-stack cc-end-class-step' : 'cc-stack'} aria-label={t(title)} data-step={key}>
        <h3 className="cc-h2">{t(title)}</h3>
        {late?.notAvailable.includes(key) ? (
          <p className="cc-muted" data-testid="end-step-not-available">{t('summary.notApplied', { steps: t(title) })}</p>
        ) : (
          <Step {...stepProps(key)} onRecordsBlocked={!inTeacherArea && Records ? (blocked) => setRecordsBlocked((old) => ({ ...old, [key]: blocked })) : undefined} />
        )}
      </section>
    );
  };

  return (
    <section ref={section} className="cc-card cc-stack" aria-labelledby="cc-end-title" data-testid="end-lesson" onPointerDownCapture={noteInput} onKeyDownCapture={noteInput} data-cc-solid="">
      <div className="cc-flow-head">
        <ThemeIllustration name="endLesson" width={150} />
        <h2 id="cc-end-title" className="cc-h1" ref={heading} tabIndex={-1}>
          {t('lesson.endTitle', { cls: label })}
        </h2>
      </div>
      {late ? (
        <p className="cc-offline-note" role="status" data-testid="end-lesson-fill-in">
          <IconClock />
          <span>
            {t(late.closedReview ? 'lessonFillIn.closedReview' : recordsOnly ? 'lessonFillIn.laterIntro' : 'lessonFillIn.intro', {
              time: formatDate(late.endedAt, locale, late.timezone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
              until: fillInDay(late.until, locale, late.timezone),
            })}
          </span>
        </p>
      ) : null}
      {cancelRow}
      {inTeacherArea ? uis.filter((u) => !recordsOnly || u.privateDraft || u.Records).map(renderStep) : (
        <>
          {uis.filter((u) => !u.privateDraft).map(renderStep)}
          {/* Records own their container: before the reveal there is no empty heading or wrapper. */}
          {uis.map(({ key, Records }) => Records && !recordsBlocked[key] ? <Records key={key} {...stepProps(key)} /> : null)}
          {uis.filter((u) => u.privateDraft).map(renderStep)}
        </>
      )}
      {endedUnderneath}
      {progress}
      {/* Pinned to the bottom of the screen: Save is in reach however long the steps are (D-139). */}
      <div className="cc-row cc-end-actions" data-testid="end-lesson-actions"
        onPointerDownCapture={(e) => { if (onSaveButton(e)) saveGuard.handlers.onPointerDownCapture(e); }}
        onClickCapture={(e) => { if (onSaveButton(e)) saveGuard.handlers.onClickCapture(e); }}
        onKeyDownCapture={(e) => { if (onSaveButton(e)) saveGuard.handlers.onKeyDownCapture(e); }}
      >
        {backToLesson}
        <Button ref={saveButton} data-settling={saveGuard.settling || undefined}
          size="big" variant={recordsOnly ? 'primary' : 'danger'} className="cc-push-right" onPress={() => void finish()}
          isDisabled={locked || (late?.closedReview === true && (!uis.length || late.notAvailable.includes('secretStudents')))}>
          {recordsOnly ? <IconCheck /> : <IconFlag />}
          {t(recordsOnly ? 'common.save' : 'lesson.saveAndEnd')}
        </Button>
      </div>
    </section>
  );
}

/**
 * A lesson end that waits in the outbox (S26b, D-190): this device is offline, so the end is saved
 * here and sent when the connection returns; then the summary appears. Shown instead of the board,
 * also after a reload offline (the device copy still shows the lesson running, and anything done on
 * that board would be refused once the end is sent). While offline the teacher can take it back; what
 * she had typed goes back into End Lesson (`onTakenBack`). After a reload, private answers are not restored on the display;
 * if taking back would discard them, the teacher is asked first (D-356).
 */
export function QueuedEndCard({ context, opId, onEnded, onTakenBack }: { context: ClassroomContext; opId: string; onEnded: (summary: LessonSummary | null) => void; onTakenBack: (draft: EndDraft) => void }) {
  const { t, locale } = useI18n();
  const label = classLabel(context, locale);
  const status = useOutboxStatus();
  const [cancelling, setCancelling] = useState(false);
  /** Taking it back would delete private answers; null until the stored end has been read. */
  const [drops, setDrops] = useState<DroppedAnswers | false | null>(null);
  /** What goes back into End Lesson, and whether something is left out. */
  const back = async () => {
    const op = (await getOutbox().all()).find((o) => o.opId === opId);
    if (!op) return null;
    const draft = draftOfEnd(op.payload);
    return endsOfThisVisit.has(opId) ? { draft, dropped: false as const } : withoutPrivateAnswers(draft);
  };
  useEffect(() => {
    let live = true;
    // (An end that cannot be read is asked about too: nothing is dropped unasked.)
    back().then(
      (b) => live && setDrops(b?.dropped ?? false),
      () => live && setDrops('unknown'),
    );
    return () => {
      live = false;
    };
  }, [opId]);
  const takeBack = () => {
    setCancelling(true);
    void back()
      .then((b) => {
        if (b) onTakenBack(b.draft);
        return getOutbox().dismiss(opId);
      })
      .finally(() => setCancelling(false));
  };

  useEffect(() => {
    let live = true;
    awaitCommand(opId).then(
      (summary) => {
        if (!live) return;
        const receipt = summary as LessonSummary | null;
        const partial = Boolean(receipt?.notApplied?.length);
        showToast({ message: partial ? t('summary.partiallySaved') : t('lesson.toast.ended', { cls: label }), kind: partial ? 'info' : 'success', scope: 'classroom' });
        onEnded(receipt);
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
          {drops ? (
            <InlineConfirmButton isDisabled={cancelling} guarded message={t(`lesson.queuedEnd.dropQuestion.${drops}`)} confirmLabel={t('lesson.queuedEnd.drop')} cancelLabel={t('common.cancel')} onConfirm={takeBack}>
              <IconPrev />
              {t('lesson.queuedEnd.cancel')}
            </InlineConfirmButton>
          ) : (
            <Button isDisabled={cancelling || drops === null} onPress={takeBack}>
              <IconPrev />
              {t('lesson.queuedEnd.cancel')}
            </Button>
          )}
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
 * an unanswered goal reads "Not answered", never as a failure. The board only confirms a saved reflection.
 * Its answers are shown in the teacher area alone, from a sensitive query key so a lock clears them.
 */
export const teacherSummaryKey = (lessonId: string) => ['sensitive', 'lessonSummary', lessonId] as const;

/** Teacher-only receipt text, shared by the summary and the teacher menu's retry notice. */
export function skippedStepNotes(summary: Pick<LessonSummary, 'notApplied' | 'skippedUnversionedResults'> | null | undefined, t: ReturnType<typeof useI18n>['t']) {
  const steps = endStepUis(summary?.notApplied?.filter((k) => k !== 'secretStudents') ?? []).map((u) => t(u.title)).join(', ');
  return {
    other: steps ? t('summary.notApplied', { steps }) : null,
    secret: summary?.notApplied?.includes('secretStudents')
      ? t(summary.skippedUnversionedResults ? 'summary.secretUnversionedNotSaved' : 'summary.secretNotSaved') : null,
  };
}

export function LessonSummaryView({
  lessonId,
  timezone,
  initial,
  onDone,
  audience = 'class',
}: {
  lessonId: string;
  timezone: string;
  initial: LessonSummary | Pick<LessonSummary, 'notApplied'> | null;
  onDone: () => void;
  audience?: 'class' | 'teacher';
}) {
  const { t, locale } = useI18n();
  // Other tabs send only a receipt. Fetch the summary through its authorised read in this tab.
  const board = useQuery({ queryKey: ['classroom', 'summary', lessonId], queryFn: () => call(L.lessonSummary, { lessonId }), ...(initial && 'id' in initial ? { initialData: initial } : {}), enabled: audience === 'class' });
  const own = useQuery({ queryKey: teacherSummaryKey(lessonId), queryFn: () => call(L.teacherLessonSummary, { lessonId }), enabled: audience === 'teacher' });
  const q = audience === 'teacher' ? own : board;
  // What a late End Lesson could not save is known from its answer only.
  const s: LessonSummary | undefined = q.data && { ...q.data, ...(initial?.notApplied ? { notApplied: initial.notApplied } : {}) };
  const reflection: TeacherLessonSummary['reflection'] = (audience === 'teacher' && own.data?.reflection) || null;
  const partial = Boolean(initial?.notApplied?.length || s?.notApplied?.length);
  const notes = audience === 'teacher' && s ? skippedStepNotes({
    notApplied: s.notApplied,
    ...((initial && 'skippedUnversionedResults' in initial && initial.skippedUnversionedResults) ? { skippedUnversionedResults: true as const } : {}),
  }, t) : null;
  const reflectionSaved = audience === 'class' && !partial && !s?.autoEnded && s?.teacherPart === 'saved';
  return (
    <section className="cc-card cc-stack" aria-labelledby="cc-summary-title" data-testid="lesson-summary" data-cc-solid="">
      <h2 id="cc-summary-title" className="cc-h1">
        {t(partial ? 'summary.ended' : 'summary.title')}
      </h2>
      {s?.autoEnded ? (
        <p className="cc-offline-note" role="status" data-testid="summary-auto-ended">
          <IconClock />
          <span>{t('summary.autoEndedNote')}</span>
        </p>
      ) : null}
      {audience === 'class' && partial ? (
        <p className="cc-offline-note" role="status" data-testid="summary-partially-saved">
          <IconClock />
          <span>{t('summary.partiallySaved')}</span>
        </p>
      ) : null}
      {notes?.other ? (
        // S37 (D-218): a late End Lesson saved everything it could; these steps could not be saved any more.
        <p className="cc-offline-note" role="status" data-testid="summary-not-applied">
          <IconClock />
          <span>{notes.other}</span>
        </p>
      ) : null}
      {notes?.secret ? (
        // S42 second review (D-230): the Secret Student results of a late End Lesson are saved only while this screen is unlocked and the time is open (a delayed end of the board, or one that arrived after the deadline).
        <p className="cc-offline-note" role="status" data-testid="summary-secret-not-saved">
          <IconClock />
          <span>{notes.secret}</span>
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
          {audience === 'teacher' || reflectionSaved || s.autoEnded ? (
            <>
              <dt>{t('reflection.title')}</dt>
              <dd className="cc-row" data-testid="summary-reflection">
                {reflectionSaved ? (
                  <span className="cc-row">
                    <IconCheck />
                    {t('save.saved')}
                  </span>
                ) : reflection?.rating ? (
                  <span className="cc-row">
                    <IconFace level={reflection.rating as 1 | 2 | 3 | 4} />
                    {t(`reflection.rating.${reflection.rating as 1 | 2 | 3 | 4}`)}
                  </span>
                ) : (
                  <span className="cc-muted">{t('reflection.none')}</span>
                )}
                {reflection?.note ? <span>“{reflection.note}”</span> : null}
              </dd>
            </>
          ) : null}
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
