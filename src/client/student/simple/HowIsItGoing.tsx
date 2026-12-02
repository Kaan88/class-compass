/**
 * Simple "How is it going?" (S47c, D-271; D-263, D-264): for younger children a face is enough.
 * - "Which goal?" only with two or more goals (as in Full); with one the faces come at once.
 * - Three or five faces, the teacher's choice; three are saved as 1, 3 and 5 (one scale for reports).
 *   Each face has its word and the chosen one a tick.
 * - Then two free extras: "Write why" (a few words, the same text check as Full) and "Say why" (a voice
 *   recording saved as work for this goal), the second only while the school allows voice (D-264).
 * - "Done" needs only a face; pressed without one it says "Tap a face first." (D-267).
 * - The face (with any words) is saved first, then the recording. A recording whose save fails is kept
 *   with "Try again", which sends only what is not saved yet, so nothing is saved twice.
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
import { VoiceRecorder } from '../../modules/goals/VoiceRecorder.tsx';
import { Button } from '../../ui/Button.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { TextArea } from '../../ui/Fields.tsx';
import { IconCheck, IconMic, IconPencil, IconPlus, IconTarget } from '../../ui/icons.tsx';
import { Choice, focusBox, StepCount, useSaveCheck, useStudentRun } from '../common.tsx';
import { setSaveFailure } from '../run.ts';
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
  const [missing, setMissing] = useState<string | null>(null);
  /** What is saved already when a later part failed: Try again sends only the rest. */
  const [saved, setSaved] = useState({ entry: false, recording: false });
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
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

  if (!data.canWrite) return <p className="cc-card cc-muted">{t('student.readOnly')}</p>;
  if (!live.length)
    return (
      <div className="cc-card cc-stack cc-student-empty">
        <span className="cc-student-empty__pic">
          <IconTarget />
        </span>
        <p className="cc-student-empty__words">{t('student.how.needGoal')}</p>
        {view.newGoal ? (
          <Button variant="primary" size="big" onPress={() => go({ screen: 'newGoal', subject: subjectId })}>
            <IconPlus />
            {t('student.tile.newGoal')}
          </Button>
        ) : null}
      </div>
    );

  if (step === 1)
    return (
      <section className="cc-card cc-stack cc-simple" aria-labelledby="how-q" data-step="1">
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
    if (next === 'write') requestAnimationFrame(() => box.current?.focus());
  };
  const save = async () => {
    if (busy) return;
    if (face === null) {
      setMissing(t('student.missing.face'));
      return;
    }
    const words = extra === 'write' ? body.trim() : '';
    if (words && !saved.entry) {
      const r = check(words, 'selfAssessment');
      setHint(r.hint);
      if (!r.send) return focusBox(box.current);
    }
    const sound = extra === 'say' && voice ? recording : null;
    setBusy(true);
    setFailed(false);
    try {
      let entry = saved.entry;
      if (!entry) {
        entry = Boolean(await run(() => call(G.studentAddEntry, { goalId: goal!.id, kind: 'self_assessment', body: words, confidence: face })));
        if (entry) setSaved((s) => ({ ...s, entry: true }));
      }
      let rec = saved.recording || !sound;
      if (entry && !rec) {
        rec = Boolean(
          await run(async () => {
            const up = await upload(G.studentUploadFile, { kind: 'audio' }, sound!, 'recording.webm');
            return call(G.studentAddEvidence, { subjectId, kind: 'audio', goalId: goal!.id, fileId: up.id });
          }),
        );
        if (rec) setSaved((s) => ({ ...s, recording: true }));
      }
      if (entry && rec) finish({ screen: 'goal', subject: subjectId, goal: goal!.id }, t('student.work.saved'), { card: true });
      else {
        // Its own line and Try again (which sends only what is not saved yet) replace the shell's (D-275).
        setSaveFailure(null);
        setFailed(true);
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="cc-card cc-stack cc-simple" aria-labelledby="how-q" data-step="2">
      {ask ? <StepCount step={2} total={2} /> : null}
      <p className="cc-row cc-simple__goalline">
        <IconTarget />
        <span>{goalText(goal!, locale)}</span>
      </p>
      <h2 id="how-q" className="cc-h2">
        {t('student.how.what')}
      </h2>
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
              if (saved.entry) return;
              setFace(n);
              setMissing(null);
            }}
            testId={`how-face-${n}`}
          />
        ))}
      </div>
      {face !== null ? (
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
          {extra === 'say' && voice ? <VoiceRecorder value={recording} onChange={setRecording} /> : null}
        </div>
      ) : null}
      {missing ? <Alert kind="warning">{missing}</Alert> : null}
      {failed ? <Alert kind="warning">{t('student.saveFailed')}</Alert> : null}
      <Button variant="primary" size="big" className="cc-student-wide" aria-busy={busy || undefined} onPress={() => void save()} data-testid="simple-how-done">
        <IconCheck />
        {failed ? t('student.retry.button') : t('student.simple.done')}
      </Button>
    </section>
  );
}
