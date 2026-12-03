/**
 * "How is it going?" in short steps (S14d, D-151; GOL-3): 1 which goal (cards; the goal goes into the
 * page address) → 2 a face from 1 to 5 (a self-assessment), or "Something I learned" (a reflection) or
 * "Note to myself" (a note), so every kind of entry stays reachable → 3 a few words, with sentence
 * starters, and Save. Text hints show when Save is pressed.
 * S47 (Full layout, D-266 to D-270): "Which goal?" is asked only with two or more goals (with one, the
 * address goes straight to the faces and the steps count "1 of 2"); the student page's own five faces,
 * each with its word and a tick on the chosen one; Save never goes dead, it says what is missing
 * ("Write a few words first."); after Save the child lands on that goal, which shows the new line and
 * a "Saved" line.
 */
import { useEffect, useRef, useState } from 'react';
import * as G from '../../../shared/contracts/goals.ts';
import type { StudentGoalsSection } from '../../../shared/contracts/goals.ts';
import type { MessageKey } from '../../../shared/i18n/index.ts';
import { FULL_VIEW } from '../../../shared/studentPage.ts';
import { call } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { CONFIDENCE_LEVELS, goalText } from '../../modules/goals/shared.tsx';
import { Button } from '../../ui/Button.tsx';
import { TextArea } from '../../ui/Fields.tsx';
import { IconBook, IconCheck, IconNote, IconPlus, IconTarget } from '../../ui/icons.tsx';
import { Choice, focusBox, StepCount, startersOf, useLatestSave, useSaveCheck, useStudentRun } from '../common.tsx';
import { StudentFace } from '../StudentFace.tsx';
import { SentenceStarters } from '../SentenceStarters.tsx';
import type { ScreenProps } from '../sections.tsx';

type Pick = { kind: 'self_assessment'; confidence: number } | { kind: 'reflection' | 'note' };
const STARTER_KIND = { self_assessment: 'selfAssessment', reflection: 'reflection', note: 'note' } as const;
const TEXT_KIND = { self_assessment: 'selfAssessment', reflection: 'reflection', note: 'note' } as const;
export const faceKey = (n: number) => `student.how.face.${n}` as MessageKey;

export function HowIsItGoing({ data, subjectId, nav, go, finish, view = FULL_VIEW }: ScreenProps<StudentGoalsSection>) {
  const { t, locale } = useI18n();
  const run = useStudentRun();
  // Try again does the Save of what is on the screen now (the child may have changed the words since).
  const again = useLatestSave();
  const check = useSaveCheck(data);
  const [pick, setPick] = useState<Pick | null>(null);
  const [body, setBody] = useState('');
  const [hint, setHint] = useState<string>();
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const live = data.goals.filter((g) => g.status !== 'archived');
  // "Which goal?" only when there is a choice (S47): with one goal the steps start at the faces.
  const ask = live.length > 1;
  const only = live.length === 1 ? live[0]! : null;
  const goal = live.find((g) => g.id === nav.goal) ?? (nav.step === 1 ? only : null);
  const step = nav.step >= 2 && !goal ? 1 : nav.step >= 3 && !pick ? 2 : nav.step === 1 && !ask && goal ? 2 : Math.min(nav.step, 3);
  const toStep = (n: number, goalId: string | null = goal?.id ?? null, replace = false) => go({ screen: 'howIsItGoing', subject: subjectId, goal: n > 1 ? goalId : null, step: n }, { replace });
  useEffect(() => {
    if (step !== nav.step) toStep(step, goal?.id ?? null, true);
  });
  /** The step as the child counts it: without "Which goal?" the faces are step 1 of 2. */
  const count = (n: number) => <StepCount step={ask ? n : n - 1} total={ask ? 3 : 2} />;

  if (!data.canWrite) return <p className="cc-card cc-muted" data-cc-solid="">{t('student.readOnly')}</p>;
  if (!live.length)
    return (
      <div className="cc-card cc-stack" data-cc-solid="">
        {/* New goal only while the child may add one (D-262); otherwise the teacher gives the goal. */}
        <p>{t(view.newGoal ? 'student.how.needGoal' : 'student.goals.none')}</p>
        {view.newGoal ? (
          <div>
            <Button variant="primary" size="big" onPress={() => go({ screen: 'newGoal', subject: subjectId })}>
              <IconPlus />
              {t('student.tile.newGoal')}
            </Button>
          </div>
        ) : (
          <p className="cc-muted">{t('student.goals.teacherWill')}</p>
        )}
      </div>
    );

  if (step === 1)
    return (
      <section className="cc-card cc-stack" aria-labelledby="how-q" data-step="1" data-cc-solid="">
        {count(1)}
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

  const choose = (p: Pick) => {
    setPick(p);
    setHint(undefined);
    toStep(3);
  };
  if (step === 2)
    return (
      <section className="cc-card cc-stack" aria-labelledby="how-q" data-step="2" data-cc-solid="">
        {count(2)}
        <p className="cc-goal__text">{goalText(goal!, locale)}</p>
        <h2 id="how-q" className="cc-h2">
          {t('student.how.what')}
        </h2>
        <div className="cc-student-faces" role="group" aria-label={t('student.how.faces')}>
          {CONFIDENCE_LEVELS.map((n) => {
            const chosen = pick?.kind === 'self_assessment' && pick.confidence === n;
            return (
              <Choice
                key={n}
                icon={
                  <>
                    {chosen ? (
                      <span className="cc-student-tick" aria-hidden="true">
                        <IconCheck />
                      </span>
                    ) : null}
                    <StudentFace value={n} />
                  </>
                }
                label={t(faceKey(n))}
                selected={chosen}
                onPress={() => choose({ kind: 'self_assessment', confidence: n })}
                testId={`how-face-${n}`}
              />
            );
          })}
        </div>
        <p className="cc-muted">{t('student.how.or')}</p>
        <div className="cc-student-choices">
          <Choice icon={<IconBook />} label={t('student.how.learned')} selected={pick?.kind === 'reflection'} onPress={() => choose({ kind: 'reflection' })} />
          <Choice icon={<IconNote />} label={t('student.how.note')} selected={pick?.kind === 'note'} onPress={() => choose({ kind: 'note' })} />
        </div>
      </section>
    );

  const p = pick!;
  const save = async () => {
    if (busy) return;
    // Full asks for words (as before S47): an empty box says so instead of a dead button (D-267).
    if (!body.trim()) {
      setHint(t('student.missing.words'));
      return focusBox(box.current);
    }
    const r = check(body.trim(), TEXT_KIND[p.kind]);
    setHint(r.hint);
    if (!r.send) return focusBox(box.current);
    setBusy(true);
    try {
      const ok = await run(() => call(G.studentAddEntry, { goalId: goal!.id, kind: p.kind, body: body.trim(), ...(p.kind === 'self_assessment' ? { confidence: p.confidence } : {}) }), undefined, again.retry);
      // Back on the goal, which shows what was just said, with the "Saved" line (D-270).
      if (ok) finish({ screen: 'goal', subject: subjectId, goal: goal!.id }, t('student.toast.reflectionAdded'));
    } finally {
      setBusy(false);
    }
  };
  again.keep(save);
  return (
    <section className="cc-card cc-stack" aria-labelledby="how-q" data-step="3" data-cc-solid="">
      {count(3)}
      <p className="cc-goal__text">{goalText(goal!, locale)}</p>
      <p className="cc-row cc-student-picked">
        {p.kind === 'self_assessment' ? <StudentFace value={p.confidence} /> : p.kind === 'reflection' ? <IconBook /> : <IconNote />}
        <strong>{p.kind === 'self_assessment' ? t(faceKey(p.confidence)) : p.kind === 'reflection' ? t('student.how.learned') : t('student.how.note')}</strong>
      </p>
      <h2 id="how-q" className="cc-h2">
        {t(p.kind === 'self_assessment' ? 'student.how.why' : p.kind === 'reflection' ? 'student.how.whatLearned' : 'student.how.whatNote')}
      </h2>
      <SentenceStarters starters={startersOf(data, STARTER_KIND[p.kind], locale, goal!.category.id)} value={body} onChange={(v) => (setBody(v), setHint(undefined))} target={box} />
      <TextArea label={t('student.reflectionWords')} rows={3} value={body} onChange={(v) => (setBody(v), setHint(undefined))} maxLength={2000} errorMessage={hint} inputRef={box} />
      <div>
        <Button variant="primary" size="big" aria-busy={busy || undefined} onPress={() => void save()}>
          <IconCheck />
          {t('student.how.save')}
        </Button>
      </div>
    </section>
  );
}
