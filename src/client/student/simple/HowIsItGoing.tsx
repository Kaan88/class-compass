/**
 * Simple "How is it going?" (S47c, D-271; D-263, D-264): for younger children a face is enough.
 * - "Which goal?" only with two or more goals (as in Full); with one the faces come at once.
 * - Three or five faces, the teacher's choice; three are saved as 1, 3 and 5 (one scale for reports).
 *   Each face has its word and the chosen one a tick.
 * - Then two free extras: "Write why" (a few words, the same text check as Full) and "Say why" (a voice
 *   recording saved as work for this goal), the second only while the school allows voice (D-264).
 * - "Done" needs only a face; pressed without one it says "Tap a face first." (D-267). With "Say why"
 *   open, Done stops a recording still running and keeps it (S47 review: a child often taps Done while
 *   still talking); with nothing recorded it says "Record something first."
 * - The face (with any words) is saved first, then the recording. Once the face is saved the faces and
 *   the extras are put away (the saved face shows with "Your face is saved", never faces that do nothing
 *   when tapped) and the recording waiting is kept apart from them, so Try again sends just that recording,
 *   nothing twice and nothing new unseen (S47 review). "Could not be saved" and Try again appear only
 *   when the server could not be reached; a refusal says why in its toast (D-275); a refused recording
 *   is let go, so Done then finishes with the face.
 * - After the save the well-done card says "Saved!" and OK shows the goal.
 * A lazy chunk (budget D-151): loaded only for a Simple page, preloaded after the first render.
 */
import { useEffect, useRef, useState } from 'react';
import * as G from '../../../shared/contracts/goals.ts';
import type { StudentGoalsSection } from '../../../shared/contracts/goals.ts';
import { FACE_VALUES, FULL_VIEW } from '../../../shared/studentPage.ts';
import { call, upload } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { goalText } from '../../modules/goals/shared.tsx';
import { VoiceRecorder, type VoiceControl } from '../../modules/goals/VoiceRecorder.tsx';
import { Button } from '../../ui/Button.tsx';
import { Alert, MissingLine, useMissing } from '../../ui/Feedback.tsx';
import { TextArea } from '../../ui/Fields.tsx';
import { IconCheck, IconMic, IconPencil, IconPlus, IconTarget } from '../../ui/icons.tsx';
import { Choice, focusBox, StepCount, useSaveCheck, useStudentRun } from '../common.tsx';
import { couldNotReach, setSaveFailure } from '../run.ts';
import type { ScreenProps } from '../sections.tsx';
import { faceWord, StudentFace } from '../StudentFace.tsx';
import './simple.css';

type Extra = 'write' | 'say' | null;

export function SimpleHowIsItGoing({ data, subjectId, media, nav, go, finish, view = FULL_VIEW }: ScreenProps<StudentGoalsSection>) {
  const { t, locale } = useI18n();
  const run = useStudentRun();
  const check = useSaveCheck(data);
  const [face, setFace] = useState<number | null>(null);
  const [extra, setExtra] = useState<Extra>(null);
  const [body, setBody] = useState('');
  const [hint, setHint] = useState<string>();
  const [recording, setRecording] = useState<Blob | null>(null);
  /** What Done said when no face was chosen. */
  const [missing, setMissing] = useMissing();
  /**
   * Null until the face is saved; then the recording still to send (null when none or once it is
   * sent). Kept apart from the extras, which are put away then, so Try again sends exactly this.
   */
  const [saved, setSaved] = useState<{ sound: Blob | null } | null>(null);
  /** The server could not be reached: "could not be saved" with Try again. */
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const recorder = useRef<VoiceControl>(null);
  const live = data.goals.filter((g) => g.status !== 'archived');
  const ask = live.length > 1;
  const only = live.length === 1 ? live[0]! : null;
  const goal = live.find((g) => g.id === nav.goal) ?? (nav.step === 1 ? only : null);
  const step = nav.step >= 2 && !goal ? 1 : nav.step === 1 && !ask && goal ? 2 : Math.min(nav.step, 2);
  const toStep = (n: number, goalId: string | null = goal?.id ?? null, replace = false) => go({ screen: 'howIsItGoing', subject: subjectId, goal: n > 1 ? goalId : null, step: n }, { replace });
  useEffect(() => {
    if (step !== nav.step) toStep(step, goal?.id ?? null, true);
  });
  // "Say why" (D-264): only while the school allows voice; the How is it going? tile is on (this screen).
  const voice = media.audio;
  const values: readonly number[] = FACE_VALUES[view.faces];

  if (!data.canWrite) return <p className="cc-card cc-muted" data-cc-solid="">{t('student.readOnly')}</p>;
  if (!live.length)
    return (
      <div className="cc-card cc-stack cc-student-empty" data-cc-solid="">
        <span className="cc-student-empty__pic">
          <IconTarget />
        </span>
        {/* New goal only while the child may add one (D-262); otherwise the teacher gives the goal (as Full). */}
        <p className="cc-student-empty__words">{t(view.newGoal ? 'student.how.needGoal' : 'student.goals.none')}</p>
        {view.newGoal ? (
          <Button variant="primary" size="big" onPress={() => go({ screen: 'newGoal', subject: subjectId })}>
            <IconPlus />
            {t('student.tile.newGoal')}
          </Button>
        ) : (
          <p className="cc-muted">{t('student.goals.teacherWill')}</p>
        )}
      </div>
    );

  if (step === 1)
    return (
      <section className="cc-card cc-stack cc-simple" aria-labelledby="how-q" data-step="1" data-cc-solid="">
        <StepCount step={1} total={2} />
        <h2 id="how-q" className="cc-h2">
          {t('student.whichGoal')}
        </h2>
        <div className="cc-student-choices cc-student-choices--list">
          {live.map((g) => (
            <Choice key={g.id} icon={<IconTarget />} label={goalText(g, locale)} selected={goal?.id === g.id} onPress={() => toStep(2, g.id)} />
          ))}
        </div>
      </section>
    );

  const toggle = (x: Exclude<Extra, null>) => {
    const next = extra === x ? null : x;
    setExtra(next);
    setHint(undefined);
    setMissing(null);
    if (next === 'write') requestAnimationFrame(() => box.current?.focus());
  };
  /** Run one request; `offline` when the server could not be reached (a refusal is not that, D-275). */
  const send = async (fn: () => Promise<unknown>) => {
    let offline = false;
    const done = await run(async () => {
      try {
        return await fn();
      } catch (err) {
        offline = couldNotReach(err);
        throw err;
      }
    });
    return { ok: Boolean(done), offline };
  };
  const save = async () => {
    if (busy) return;
    if (face === null) {
      setMissing(t('student.missing.face'));
      return;
    }
    setBusy(true);
    try {
      let sound = saved?.sound ?? null;
      if (!saved) {
        const words = extra === 'write' ? body.trim() : '';
        if (words) {
          const r = check(words, 'selfAssessment');
          setHint(r.hint);
          if (!r.send) return focusBox(box.current);
        }
        if (extra === 'say' && voice) {
          // Done while still talking stops the recording and keeps it.
          sound = recorder.current?.isRecording() ? await recorder.current.finish() : recording;
          if (!sound) {
            setMissing(t('student.missing.recording'));
            return;
          }
        }
        setFailed(false);
        const entry = await send(() => call(G.studentAddEntry, { goalId: goal!.id, kind: 'self_assessment', body: words, confidence: face }));
        if (!entry.ok) return fail(entry.offline);
        setSaved({ sound });
      }
      if (sound) {
        setFailed(false);
        const rec = await send(async () => {
          const up = await upload(G.studentUploadFile, { kind: 'audio' }, sound, 'recording.webm');
          return call(G.studentAddEvidence, { subjectId, kind: 'audio', goalId: goal!.id, fileId: up.id });
        });
        // A refused recording is let go (its toast says why): Done then finishes with the face.
        if (!rec.ok) {
          if (!rec.offline) setSaved({ sound: null });
          return fail(rec.offline);
        }
        setSaved({ sound: null });
      }
      finish({ screen: 'goal', subject: subjectId, goal: goal!.id }, t('student.work.saved'), { card: true });
    } finally {
      setBusy(false);
    }
  };
  /** No answer: its own line and Try again replace the shell's (D-275); a refusal keeps its toast only. */
  const fail = (offline: boolean) => {
    if (offline) setSaveFailure(null);
    setFailed(offline);
  };
  return (
    <section className="cc-card cc-stack cc-simple" aria-labelledby="how-q" data-step="2" data-cc-solid="">
      {ask ? <StepCount step={2} total={2} /> : null}
      <p className="cc-row cc-simple__goalline">
        <IconTarget />
        <span>{goalText(goal!, locale)}</span>
      </p>
      <h2 id="how-q" className="cc-h2">
        {t('student.how.what')}
      </h2>
      {saved && face !== null ? (
        // The face is saved (only a recording may still wait): it shows as saved, not as faces that
        // look tappable and do nothing (D-267, S47 review).
        <p className="cc-row cc-simple__savedface" data-testid="how-face-saved">
          <StudentFace value={face} />
          <span className="cc-stack">
            <strong>{t(faceWord(face))}</strong>
            <span>{t(saved.sound ? 'student.simple.faceSavedSound' : 'student.simple.faceSaved')}</span>
          </span>
        </p>
      ) : (
        <div className="cc-student-faces" role="group" aria-label={t('student.how.what')} data-count={values.length}>
          {values.map((n) => (
            <Choice
              key={n}
              icon={
                <>
                  {face === n ? (
                    <span className="cc-student-tick" aria-hidden="true">
                      <IconCheck />
                    </span>
                  ) : null}
                  <StudentFace value={n} />
                </>
              }
              label={t(faceWord(n))}
              selected={face === n}
              onPress={() => {
                setFace(n);
                setMissing(null);
              }}
              testId={`how-face-${n}`}
            />
          ))}
        </div>
      )}
      {face !== null && !saved ? (
        <div className="cc-stack cc-simple__extras">
          <p className="cc-muted">{t('student.simple.tellMore')}</p>
          <div className="cc-simple__extra-row">
            <Button size="big" variant={extra === 'write' ? 'primary' : 'secondary'} aria-pressed={extra === 'write'} onPress={() => toggle('write')}>
              <IconPencil />
              {t('student.simple.writeWhy')}
            </Button>
            {voice ? (
              <Button size="big" variant={extra === 'say' ? 'primary' : 'secondary'} aria-pressed={extra === 'say'} onPress={() => toggle('say')}>
                <IconMic />
                {t('student.simple.sayWhy')}
              </Button>
            ) : null}
          </div>
          {extra === 'write' ? (
            <TextArea label={t('student.reflectionWords')} rows={2} value={body} onChange={(v) => (setBody(v), setHint(undefined))} maxLength={2000} errorMessage={hint} inputRef={box} />
          ) : null}
          {extra === 'say' && voice ? (
            <VoiceRecorder
              control={recorder}
              value={recording}
              onChange={(b) => {
                setRecording(b);
                if (b) setMissing(null);
              }}
            />
          ) : null}
        </div>
      ) : null}
      <MissingLine missing={missing} />
      {failed ? <Alert kind="warning">{t('student.saveFailed')}</Alert> : null}
      <Button variant="primary" size="big" className="cc-student-wide" aria-busy={busy || undefined} onPress={() => void save()} data-testid="simple-how-done">
        <IconCheck />
        {failed ? t('student.retry.button') : t('student.simple.done')}
      </Button>
    </section>
  );
}
