/**
 * Secret Students on the classroom device (DSH-6, SEC-1..7, LES-3):
 * - dashboard panel: "Choose secret students" → "2 secret students chosen" with the mascot and NO
 *   names. The panel only knows counts from the polled lesson state, so it looks the same after a
 *   refresh or a class switch and never reveals who was chosen (SEC-3);
 * - End Lesson (D-375): a calm reveal (names + avatars) and celebration for the class (the hop
 *   respects the motion settings, THM-5); after the reveal, Goal met / Still practising and an
 *   optional note per student for the teacher's records.
 * - S13b (D-110): the reveal is a short show: 3-2-1 countdown, drum roll, the cards one by one with a
 *   sound each, then a fanfare; "Celebrate" plays the full-screen celebration. Reduced motion keeps
 *   the order without movement and replaces the loud cues with one soft chime at the end; with
 *   animations off the cards appear at once with that soft chime (`revealCue`; the sound switches
 *   still decide whether it plays). Skippable.
 * Every write is an outbox command naming the lesson (UX-11, LES-4).
 */
import { useContext, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { LessonState } from '../../../shared/contracts/lessons.ts';
import * as S from '../../../shared/contracts/secret.ts';
import type { RevealedSelection, SecretCommandPayload, SecretCommandType, SecretReveal, SecretStepAnswer } from '../../../shared/contracts/secret.ts';
import { ApiError, call } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { getOutbox, type CommandInvalidation } from '../../lib/outbox-client.ts';
import { queryClient } from '../../lib/queryClient.ts';
import { commandErrorText, errorText } from '../../lib/errors.ts';
import { BigButton, Button } from '../../ui/Button.tsx';
import { DialogActions, Modal } from '../../ui/Dialog.tsx';
import { PinDialog } from '../../ui/PinDialog.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { TextField, Toggle } from '../../ui/Fields.tsx';
import { IconCheck, IconMask, IconSync, IconUndo } from '../../ui/icons.tsx';
import { motionMode, useThemeSound } from '../../themes/index.tsx';
import { celebrate as startCelebration } from '../../themes/Celebration.tsx';
import { takeBackCelebration } from '../../themes/celebrationQueue.ts';
import { revealCue, type RevealStep } from '../../themes/sequences.ts';
import { useDisplay } from '../../lib/display.ts';
import { PanelHead } from '../../ui/Layout.tsx';
import { Mascot, ThemeIllustration } from '../../ui/Mascot.tsx';
import { Avatar } from '../../ui/Students.tsx';
import { awaitCommand, lessonKey, LessonStateOverride, useLessonState } from '../lessons/lessonClient.ts';
import { endStepUi, type ClassroomContext, type DashboardSlot } from '../types.ts';

export const secretKey = (lessonId: string) => ['classroom', 'secret', lessonId] as const;
/** The reveal of a lesson being filled in late (S42, D-230): teacher area, so a sensitive key (names), never kept for the board. */
export const secretFillInKey = (lessonId: string) => ['sensitive', 'secret', 'fillIn', lessonId] as const;

/** Listed in the Secret Students manifest. */
export const secretInvalidation: CommandInvalidation = {
  prefix: 'secret.',
  // The fill-in keys too (S42, D-230): a late command the server refused must not stay shown. The fill-in
  // key is spelled out here: importing `lessonFillInKey` would make this module depend on the lessons screens.
  keys: (op) => [...(op.contextId ? [lessonKey(op.contextId)] : [['classroom', 'lesson']]), ...(op.lessonId ? [secretKey(op.lessonId), secretFillInKey(op.lessonId), ['sensitive', 'lessonFillIn', op.lessonId]] : [])],
};

/**
 * What a reveal command answered: the names (the first answer) or only an acknowledgement (a replay, or filled in late, D-230). Decoded, never
 * cast: an acknowledgement is not a reveal and has no `selections` to read (S42 third pass).
 */
export function revealFromResult(result: unknown): SecretReveal | null {
  const parsed = S.SecretReveal.safeParse(result);
  return parsed.success ? parsed.data : null;
}

export async function sendSecretCommand<T extends SecretCommandType>(type: T, payload: SecretCommandPayload<T>): Promise<string> {
  const p = payload as { contextId: string; lessonId: string };
  // Queued before anything is awaited, so it counts as pending at once (see sendCounterCommand).
  const queued = getOutbox().enqueue(type, payload, { contextId: p.contextId, lessonId: p.lessonId });
  await queryClient.cancelQueries({ queryKey: lessonKey(p.contextId) });
  return queued;
}

// ---------------------------------------------------------------- dashboard panel (DSH-6)
function SecretSlot({ context, lesson }: { context: ClassroomContext; lesson: LessonState }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const q = useLessonState(context.id);
  const st = q.data?.data.secret ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRedraw, setConfirmRedraw] = useState(false);
  if (!st) return null;

  const run = async (type: 'secret.draw' | 'secret.redraw') => {
    setBusy(true);
    setError(null);
    try {
      const payload = type === 'secret.redraw' ? { contextId: context.id, lessonId: lesson.id, confirm: true as const } : { contextId: context.id, lessonId: lesson.id };
      const opId = await sendSecretCommand(type, payload);
      await awaitCommand(opId);
      await qc.refetchQueries({ queryKey: lessonKey(context.id) });
    } catch (err) {
      setError(commandErrorText(t, { code: 'CONFLICT', reason: err instanceof Error ? err.message : undefined }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="cc-card cc-stack cc-secret" aria-labelledby="cc-secret-title" data-testid="secret-panel">
      <PanelHead id="cc-secret-title" title={t('secret.title')} />
      {!st.roundExists ? (
        <>
          <p className="cc-muted">{t('secret.intro', { count: st.configuredCount })}</p>
          <div>
            <BigButton variant="primary" onPress={() => void run('secret.draw')} isDisabled={busy}>
              <Mascot size={40} />
              {busy ? t('secret.choosing') : t('secret.choose')}
            </BigButton>
          </div>
        </>
      ) : (
        <div className="cc-secret__chosen">
          <Mascot size={72} label={t('secret.mascot')} />
          <div className="cc-stack" style={{ gap: '0.4rem' }}>
            <p className="cc-secret__count" role="status" data-testid="secret-count">
              {st.revealed ? t('secret.revealedCount', { count: st.selectedCount }) : t('secret.chosenCount', { count: st.selectedCount })}
            </p>
            {st.shortfall ? <p className="cc-muted">{st.shortfall === 'NO_ELIGIBLE' ? t('secret.shortfall.none') : t('secret.shortfall.some', { count: st.selectedCount, requested: st.requestedCount })}</p> : null}
            {!st.revealed ? <p className="cc-muted">{t('secret.revealAtEnd')}</p> : null}
          </div>
          {!st.revealed ? (
            <Button className="cc-push-right" onPress={() => setConfirmRedraw(true)} isDisabled={busy}>
              <IconSync />
              {t('secret.redraw')}
            </Button>
          ) : null}
        </div>
      )}
      {error ? <Alert>{error}</Alert> : null}
      <Modal isOpen={confirmRedraw} onOpenChange={setConfirmRedraw} title={t('secret.redrawTitle')} role="alertdialog">
        <p>{t('secret.redrawBody')}</p>
        <DialogActions>
          <Button onPress={() => setConfirmRedraw(false)}>{t('secret.redrawKeep')}</Button>
          <Button
            variant="danger"
            onPress={() => {
              setConfirmRedraw(false);
              void run('secret.redraw');
            }}
          >
            {t('secret.redrawConfirm')}
          </Button>
        </DialogActions>
      </Modal>
    </section>
  );
}

/** Dock badge: how many were chosen (a count only, never who; D-064). */
function useSecretBadge(context: ClassroomContext) {
  const st = useLessonState(context.id).data?.data.secret ?? null;
  return st?.roundExists ? String(st.selectedCount) : null;
}

export const secretDashboardSlot: DashboardSlot = {
  key: 'secret',
  module: 'secretStudents',
  order: 30,
  dock: { Icon: IconMask, label: 'secret.title', useBadge: useSecretBadge },
  Component: SecretSlot,
};

// ---------------------------------------------------------------- End Lesson: reveal + outcomes (SEC-5)
/** The step is the one writer of results and notes, on the display and in late fill-in (D-230, D-356). */
interface SecretStepValue {
  outcomes?: SecretStepAnswer[];
}

/** Celebrate changes only its own flag, never an outcome or note read from another screen. */
function useRecordCelebration(lesson: LessonState, selectionId: string) {
  const qc = useQueryClient();
  return (celebration: boolean) => {
    qc.setQueryData(secretKey(lesson.id), (d: { reveal: SecretReveal | null } | undefined) =>
      d?.reveal ? { ...d, reveal: { ...d.reveal, selections: d.reveal.selections.map((x) => (x.selectionId === selectionId ? { ...x, celebration } : x)) } } : d,
    );
    void sendSecretCommand('secret.recordOutcome', { contextId: lesson.contextId, lessonId: lesson.id, selectionId, celebration });
  };
}

function CardStudent({ sel }: { sel: RevealedSelection }) {
  const { t } = useI18n();
  return (
    <div className="cc-row">
      <Avatar name={sel.student.fullName} id={sel.student.id} hue={sel.student.avatarHue} initials={sel.student.initials} size="lg" />
      <span className="cc-reveal__name">{sel.student.fullName}</span>
      {sel.replacedSelectionId ? <span className="cc-muted">{t('secret.replacement')}</span> : null}
    </div>
  );
}

/** The teacher's half (D-356): the answer goes with End Lesson, never as a separate command. */
function RecordCard({ sel, onRecord, review }: {
  sel: RevealedSelection;
  onRecord: (patch: Pick<SecretStepAnswer, 'outcome' | 'note'>) => void;
  review?: { saved: RevealedSelection; keep: () => void; useSaved: () => void } | undefined;
}) {
  const { t } = useI18n();
  const outcomes = ['goal_met', 'still_practising'] as const;
  const card = useRef<HTMLLIElement>(null);
  const choose = (apply: () => void) => {
    card.current?.focus();
    apply();
  };
  return (
    <li ref={card} tabIndex={-1} className="cc-reveal__card" data-testid="secret-reveal-card">
      <CardStudent sel={sel} />
      <div className="cc-stack cc-reveal__record">
        <span className="cc-reveal__record-label">{t('secret.yourRecord')}</span>
        <div className="cc-row" role="radiogroup" aria-label={t('secret.outcomeFor', { name: sel.student.fullName })}>
          {outcomes.map((o) => (
            <button key={o} type="button" role="radio" aria-checked={sel.outcome === o} className="cc-reveal__outcome" onClick={() => onRecord({ outcome: o })}>
              {sel.outcome === o ? <IconCheck /> : null}
              <span>{t(`secret.outcome.${o}`)}</span>
            </button>
          ))}
        </div>
        <TextField label={t('secret.note')} value={sel.note ?? ''} onChange={(note) => onRecord({ note: note || null })} maxLength={300} />
        {review ? (
          <div className="cc-stack" data-testid="secret-answer-review">
            <p><strong>{t('secret.review.saved')}</strong> {t(`secret.outcome.${review.saved.outcome ?? 'not_assessed'}`)}</p>
            {review.saved.note ? <p>{review.saved.note}</p> : null}
            <div className="cc-row">
              <Button aria-label={t('secret.review.keepMineFor', { name: sel.student.fullName })} onPress={() => choose(review.keep)}>{t('secret.review.keepMine')}</Button>
              <Button aria-label={t('secret.review.useSavedFor', { name: sel.student.fullName })} onPress={() => choose(review.useSaved)}>{t('secret.review.useSaved')}</Button>
            </div>
          </div>
        ) : null}
      </div>
    </li>
  );
}

/** The reveal shown to the class: who it was, and the celebration. Never the result or the note, not even in an accessible name. */
function SelectionCard({ lesson, sel, index }: { lesson: LessonState; sel: RevealedSelection; index: number }) {
  const { t } = useI18n();
  const [celebrate, setCelebrate] = useState(0);
  const recordCelebration = useRecordCelebration(lesson, sel.selectionId);
  return (
    <li className="cc-reveal__card" style={{ animationDelay: `${index * 400}ms` }} data-testid="secret-reveal-card">
      <CardStudent sel={sel} />
      <Toggle
        label={t('secret.celebrate', { name: sel.student.fullName })}
        isSelected={sel.celebration}
        onChange={(v) => {
          recordCelebration(v);
          if (v) {
            setCelebrate((n) => n + 1);
            // Full-screen celebration; sounds only when the class and this device allow them (THM-5).
            startCelebration(t('secret.wellDone', { name: sel.student.fullName }), { cause: sel.selectionId });
          } else takeBackCelebration(sel.selectionId);
        }}
      />
      {sel.celebration ? (
        <div className="cc-reveal__celebration" role="status">
          <ThemeIllustration key={celebrate} name="celebration" width={110} motion={celebrate > 0 ? 'celebrate' : undefined} />
          <span>{t('secret.wellDone', { name: sel.student.fullName })}</span>
        </div>
      ) : null}
    </li>
  );
}

/** The round of this lesson and, once revealed, its names: from the classroom read, or (filled in later) the teacher-area one. */
function useRound(lesson: LessonState) {
  const st = useLessonState(lesson.contextId).data?.data.secret ?? null;
  // Filling in a lesson later (S42, D-230; D-356): the teacher area reads the same way, but there is no class watching, so no
  // show and no celebration; the names come from the teacher endpoint, under a sensitive key.
  const override = useContext(LessonStateOverride);
  const late = override !== null && override.data.lesson?.status !== 'active';
  const dataKey = override ? secretFillInKey(lesson.id) : secretKey(lesson.id);
  const read = () => late
    ? call(S.lessonFillInSecret, { lessonId: lesson.id, ...(override?.closedReview ? { reopen: 'true' as const } : {}) })
    : call(S.lessonSecret, { lessonId: lesson.id });
  const data = useQuery({ queryKey: dataKey, queryFn: read, enabled: Boolean(st?.revealed) });
  return { st, late, dataKey, read, reveal: data.data?.reveal ?? null };
}

/** The reveal. In the late fill-in, it is shown until the teacher has revealed the round for herself. */
function SecretRevealStep({ lesson, onRecordsBlocked }: { lesson: LessonState; onRecordsBlocked?: ((blocked: boolean) => void) | undefined }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { st, late, dataKey, read, reveal } = useRound(lesson);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState<{ phase: 'countdown' | 'drumroll' | 'cards' | 'done'; count: number; shown: number } | null>(null);
  const blockRecords = useRef(onRecordsBlocked);
  blockRecords.current = onRecordsBlocked;
  useEffect(() => {
    if (show?.phase === 'done') blockRecords.current?.(false);
  }, [show?.phase]);
  const display = useDisplay();
  const playSoundNow = useThemeSound();
  const mode = motionMode(display);
  const cue = (step: RevealStep) => {
    const event = revealCue(mode, step);
    if (event) playSoundNow(event);
  };
  const playRef = useRef(cue);
  playRef.current = cue;
  const total = reveal?.selections.length ?? 0;
  // The reveal show (S13b): runs once, right after this screen revealed the round.
  useEffect(() => {
    if (!show || show.phase === 'done') return;
    const step = (next: typeof show, ms: number) => setTimeout(() => setShow(next), ms);
    let h: ReturnType<typeof setTimeout>;
    if (show.phase === 'countdown') {
      playRef.current('countdown');
      h = show.count > 1 ? step({ ...show, count: show.count - 1 }, 650) : step({ ...show, phase: 'drumroll' }, 650);
    } else if (show.phase === 'drumroll') {
      playRef.current('drumroll');
      h = step({ ...show, phase: 'cards', shown: 0 }, 1300);
    } else if (show.shown < total) {
      h = setTimeout(() => {
        playRef.current('card');
        setShow({ ...show, shown: show.shown + 1 });
      }, show.shown === 0 ? 0 : 600);
    } else {
      playRef.current('end');
      h = step({ ...show, phase: 'done' }, 0);
    }
    return () => clearTimeout(h);
  }, [show, total]);

  if (!st || !st.roundExists) return <p className="cc-muted">{t('secret.noneThisLesson')}</p>;
  const doReveal = async () => {
    blockRecords.current?.(true);
    setBusy(true);
    setError(null);
    try {
      const opId = await sendSecretCommand('secret.reveal', { contextId: lesson.contextId, lessonId: lesson.id });
      const result = await awaitCommand(opId);
      // The names come from the command result only when it is the first answer and carries them. Filled in late, or when the answer is
      // an acknowledgement (a replayed command: a lost response, the outbox sent it again), the names are read through the proper GET
      // (the PIN-gated teacher read late, the classroom read live), which applies every rule (D-230, S42 third pass).
      const names = late ? null : revealFromResult(result);
      if (names) qc.setQueryData(dataKey, { state: { ...st, revealed: true }, reveal: names });
      else qc.setQueryData(dataKey, await read());
      if (late) {
        setShow(null);
        void qc.invalidateQueries({ queryKey: ['sensitive', 'lessonFillIn', lesson.id] });
      } else if (!names) {
        setShow(null); // an acknowledgement of a replayed command: the class already saw (or missed) the show, nothing to play
      } else if (motionMode(display) === 'none') {
        setShow(null);
        playRef.current('end');
      } else setShow({ phase: 'countdown', count: 3, shown: 0 });
      if (late || !names || motionMode(display) === 'none') blockRecords.current?.(false);
      void qc.invalidateQueries({ queryKey: lessonKey(lesson.contextId) });
    } catch (err) {
      blockRecords.current?.(false);
      setError(commandErrorText(t, { code: 'CONFLICT', reason: err instanceof Error ? err.message : undefined }));
    } finally {
      setBusy(false);
    }
  };
  if (!reveal) {
    return (
      <div className="cc-stack">
        <div className="cc-row">
          <Mascot size={96} />
          <p className="cc-secret__count">{t('secret.chosenCount', { count: st.selectedCount })}</p>
        </div>
        {late ? (
          <p className="cc-muted" data-testid="secret-late-note">
            {t('secret.lateNote')}
          </p>
        ) : null}
        <div>
          <BigButton variant="primary" onPress={() => void doReveal()} isDisabled={busy || st.revealed}>
            {busy || st.revealed ? t('secret.revealing') : t('secret.reveal')}
          </BigButton>
        </div>
        {error ? <Alert>{error}</Alert> : null}
      </div>
    );
  }
  const inShow = show !== null && show.phase !== 'done';
  if (show && (show.phase === 'countdown' || show.phase === 'drumroll')) {
    return (
      <div className="cc-stack cc-reveal" data-testid="secret-reveal">
        <div className="cc-reveal__show" data-reduced={motionMode(display) === 'reduced' ? '' : undefined}>
          <Mascot size={96} pose={show.phase === 'drumroll' ? 'thinking' : 'idle'} />
          <p className="cc-reveal__countdown" role="status" aria-live="polite" data-testid="secret-countdown">
            {show.phase === 'countdown' ? show.count : t('secret.drumroll')}
          </p>
        </div>
        <div>
          <Button onPress={() => setShow({ phase: 'done', count: 0, shown: total })}>{t('secret.skipShow')}</Button>
        </div>
      </div>
    );
  }
  const visible = inShow ? reveal.selections.slice(0, show.shown) : reveal.selections;
  return (
    <div className="cc-stack cc-reveal" data-testid="secret-reveal">
      {reveal.selections.length === 0 ? <p className="cc-muted">{t('secret.shortfall.none')}</p> : <p className="cc-h2">{t('secret.revealIntro', { count: reveal.selections.length })}</p>}
      <ul className="cc-reveal__list">
        {visible.map((sel, i) => (
          <SelectionCard key={sel.selectionId} lesson={lesson} sel={sel} index={inShow ? 0 : i} />
        ))}
      </ul>
      <AbsentList reveal={reveal} />
    </div>
  );
}

function AbsentList({ reveal }: { reveal: SecretReveal }) {
  const { t } = useI18n();
  if (!reveal.absent.length) return null;
  return (
    <ul className="cc-stack cc-reveal__absent">
      {reveal.absent.map((a) => (
        <li key={a.selectionId} className="cc-row">
          <IconUndo />
          <span>{a.replacedBy ? t('secret.absentReplaced', { name: a.student.fullName }) : t('secret.absentNotReplaced', { name: a.student.fullName })}</span>
        </li>
      ))}
    </ul>
  );
}

/** An ended round's fresh answers are never read through the classroom endpoint. */
async function readAnswerReview(lessonId: string, late: boolean, closedReview?: true) {
  if (!late) {
    try {
      const board = await call(S.lessonSecret, { lessonId });
      if (board.reveal?.selections.every((sel) => sel.answerRevision !== undefined)) return board;
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 404) throw err;
    }
  }
  return call(S.lessonFillInSecret, { lessonId, ...(closedReview || !late ? { reopen: 'true' as const } : {}) });
}

/** The results and notes. Filled in later it also offers the reveal the class never saw (D-230). */
function SecretRecordStep({ lesson, value, onChange, reviewAnswers }: {
  lesson: LessonState; value: SecretStepValue; onChange: (v: SecretStepValue) => void; reviewAnswers?: number | undefined;
}) {
  const { t } = useI18n();
  const round = useRound(lesson);
  const { late } = round;
  const override = useContext(LessonStateOverride);
  const closedReview = override?.closedReview;
  const reviewing = reviewAnswers !== undefined;
  const review = useQuery({
    queryKey: ['sensitive', 'secret', 'review', lesson.id, reviewAnswers],
    queryFn: () => readAnswerReview(lesson.id, late, closedReview),
    enabled: reviewing,
    retry: false,
    refetchOnMount: 'always',
  });
  const [pin, setPin] = useState(false);
  if (reviewing && review.isError) {
    return (
      <div className="cc-stack">
        <Alert>{errorText(t, review.error)}</Alert>
        {review.error instanceof ApiError && review.error.code === 'PIN_REQUIRED' ? (
          <>
            <Button onPress={() => setPin(true)}>{t('pin.unlock')}</Button>
            {pin ? <PinDialog isOpen onOpenChange={setPin} title={t('pin.title')} onUnlocked={() => void review.refetch()} /> : null}
          </>
        ) : <Button onPress={() => void review.refetch()}>{t('attention.retry')}</Button>}
      </div>
    );
  }
  if (reviewing && (!review.isFetchedAfterMount || review.isFetching)) return <p role="status">{t('common.loading')}</p>;
  const { st, reveal } = reviewing ? { st: review.data?.state, reveal: review.data?.reveal } : round;
  if ((!st?.roundExists || !reveal) && value.outcomes?.length) return <p className="cc-muted" role="status">{t('secret.keptForSave')}</p>;
  if (!st || !st.roundExists) return override ? <p className="cc-muted">{t('secret.noneThisLesson')}</p> : null;
  if (!reveal) {
    if (late) return <SecretRevealStep lesson={lesson} />;
    return override ? <p className="cc-muted">{st.revealed ? t('common.loading') : t('secret.notRevealedYet')}</p> : null;
  }
  if (!reveal.selections.length) return override ? <p className="cc-muted">{t('secret.shortfall.none')}</p> : null;
  const answerFor = (id: string) => value.outcomes?.find((o) => o.selectionId === id);
  const answered = (x: RevealedSelection) => {
    const o = answerFor(x.selectionId);
    return o ? { ...x, outcome: o.outcome ?? x.outcome, note: o.note === undefined ? x.note : o.note } : x;
  };
  const keep = (sel: RevealedSelection, patch: Pick<SecretStepAnswer, 'outcome' | 'note'>) => {
    // Retain the revision we saw at the first edit, even after a query refresh or a second edit.
    const previous = answerFor(sel.selectionId) ?? { selectionId: sel.selectionId, expectedRevision: sel.answerRevision };
    onChange({ ...value, outcomes: [...(value.outcomes ?? []).filter((x) => x.selectionId !== sel.selectionId), { ...previous, ...patch }] });
  };
  return (
    <div className="cc-stack cc-reveal" role="group" aria-label={`${t('secret.endTitle')}: ${t('secret.yourRecord')}`} data-testid="secret-records" data-step={override ? undefined : 'secret-records'}>
      <ul className="cc-reveal__list">
        {reveal.selections.map((sel) => {
          const draft = answerFor(sel.selectionId);
          const changed = draft && ((draft.outcome !== undefined && draft.outcome !== sel.outcome) ||
            (draft.note !== undefined && (draft.note?.trim() || null) !== sel.note));
          const conflict = reviewing && changed && sel.answerRevision !== undefined && draft.expectedRevision !== sel.answerRevision;
          return (
            <RecordCard key={sel.selectionId} sel={answered(sel)} onRecord={(patch) => keep(sel, patch)} review={conflict ? {
              saved: sel,
              keep: () => onChange({ ...value, outcomes: value.outcomes?.map((o) => o.selectionId === sel.selectionId ? { ...o, expectedRevision: sel.answerRevision } : o) ?? [] }),
              useSaved: () => onChange({ ...value, outcomes: value.outcomes?.filter((o) => o.selectionId !== sel.selectionId) ?? [] }),
            } : undefined} />
          );
        })}
      </ul>
      {late ? <AbsentList reveal={reveal} /> : null}
    </div>
  );
}

export const secretEndStepUi = endStepUi<SecretStepValue>({ key: 'secretStudents', title: 'secret.endTitle', initial: () => ({}), Component: SecretRevealStep, Records: SecretRecordStep });
