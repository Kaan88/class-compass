/**
 * Simple "New goal" (S47c, D-271): two short steps for younger children. 1 what to get better at (the
 * topic pictures) → 2 a ready goal, or my own words when the teacher allows them ("Also in their own
 * words", D-262), and "This is my goal" / "Hedefim bu". No practice ideas (Full has them). The button
 * never goes dead (D-267): pressed before a goal is chosen it says "Tap a goal first."; own words that
 * are missing or not yet right say so, with the same text check as Full. After the save the well-done
 * card says "Goal added!" and OK shows My goals.
 * A lazy chunk (budget D-151): loaded only for a Simple page, preloaded after the first render.
 */
import { useEffect, useRef, useState } from 'react';
import * as G from '../../../shared/contracts/goals.ts';
import type { StudentGoalsSection } from '../../../shared/contracts/goals.ts';
import { pickText } from '../../../shared/i18n/index.ts';
import { FULL_VIEW } from '../../../shared/studentPage.ts';
import { call } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { Button } from '../../ui/Button.tsx';
import { MissingLine, useMissing } from '../../ui/Feedback.tsx';
import { TextArea } from '../../ui/Fields.tsx';
import { IconCheck, IconPencil } from '../../ui/icons.tsx';
import { TopicPicto } from '../../ui/pictos.tsx';
import { Choice, focusBox, StepCount, startersOf, useLatestSave, useSaveCheck, useStudentRun } from '../common.tsx';
import { SentenceStarters } from '../SentenceStarters.tsx';
import type { ScreenProps } from '../sections.tsx';
import './simple.css';

const OWN = '__own__';

/** A tick on the chosen choice (the frame and the word say it too, never the colour alone). */
const Tick = () => (
  <span className="cc-student-tick" aria-hidden="true">
    <IconCheck />
  </span>
);

export function SimpleNewGoal({ data, subjectId, nav, go, finish, view = FULL_VIEW }: ScreenProps<StudentGoalsSection>) {
  const { t, locale } = useI18n();
  const run = useStudentRun();
  // Try again does the Save of what is on the screen now (the child may have changed the words since).
  const again = useLatestSave();
  const check = useSaveCheck(data);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [hint, setHint] = useState<string>();
  /** What "This is my goal" said when nothing was chosen yet. */
  const [missing, setMissing] = useMissing();
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const own = view.ownGoal;
  // Without own words a topic with no ready goal leads nowhere: it is not offered.
  const categories = own ? data.categories : data.categories.filter((c) => data.presets.some((p) => p.categoryId === c.id));
  const presets = data.presets.filter((p) => p.categoryId === categoryId);
  // Step 2 needs the topic; after a reload it is gone, so start again.
  const step = nav.step >= 2 && !categoryId ? 1 : Math.min(nav.step, 2);
  const toStep = (n: number, replace = false) => go({ screen: 'newGoal', subject: subjectId, step: n }, { replace });
  useEffect(() => {
    if (step !== nav.step) toStep(step, true);
  });

  if (!data.canWrite) return <p className="cc-card cc-muted" data-cc-solid="">{t('student.readOnly')}</p>;
  if (!categories.length) return <p className="cc-card cc-muted" data-cc-solid="">{t('student.newGoal.noCategories')}</p>;

  if (step === 1)
    return (
      <section className="cc-card cc-stack cc-simple" aria-labelledby="new-goal-q" data-step="1" data-cc-solid="">
        <StepCount step={1} total={2} />
        <h2 id="new-goal-q" className="cc-h2">
          {t('student.category')}
        </h2>
        <div className="cc-student-choices">
          {categories.map((c) => (
            <Choice
              key={c.id}
              icon={
                <>
                  {categoryId === c.id ? <Tick /> : null}
                  <TopicPicto icon={c.icon ?? 'book'} size="2.5rem" />
                </>
              }
              label={pickText(c.name, locale)}
              selected={categoryId === c.id}
              onPress={() => {
                if (c.id !== categoryId) {
                  setChoice(null);
                  setMissing(null);
                }
                setCategoryId(c.id);
                toStep(2);
              }}
            />
          ))}
        </div>
      </section>
    );

  // A topic with no ready goal goes straight to my own words.
  const ownChosen = choice === OWN || (own && presets.length === 0);
  const category = data.categories.find((c) => c.id === categoryId);
  const save = async () => {
    if (busy) return;
    if (!choice && !ownChosen) {
      setMissing(t('student.missing.goal'));
      return;
    }
    setMissing(null);
    if (ownChosen) {
      if (!text.trim()) {
        setHint(t('student.missing.words'));
        return focusBox(box.current);
      }
      const r = check(text.trim(), 'goal');
      setHint(r.hint);
      if (!r.send) return focusBox(box.current);
    }
    setBusy(true);
    try {
      const r = await run(() => call(G.studentCreateGoal, { subjectId, ...(ownChosen ? { categoryId: categoryId!, text: text.trim() } : { presetId: choice! }) }), undefined, again.retry);
      if (r) finish({ screen: 'goals', subject: subjectId }, t('student.toast.goalAdded'), { card: true });
    } finally {
      setBusy(false);
    }
  };
  again.keep(save);
  return (
    <section className="cc-card cc-stack cc-simple" aria-labelledby="new-goal-q" data-step="2" data-cc-solid="">
      <StepCount step={2} total={2} />
      {category ? (
        <p className="cc-row cc-simple__topic">
          <TopicPicto icon={category.icon ?? 'book'} size="1.75rem" />
          <span>{pickText(category.name, locale)}</span>
        </p>
      ) : null}
      <h2 id="new-goal-q" className="cc-h2">
        {t('student.newGoal.pick')}
      </h2>
      {presets.length || own ? (
        <div className="cc-student-choices cc-student-choices--list">
          {presets.map((p) => (
            <Choice
              key={p.id}
              icon={choice === p.id ? <Tick /> : undefined}
              label={pickText(p.text, locale)}
              selected={choice === p.id}
              onPress={() => {
                setChoice(p.id);
                setMissing(null);
              }}
            />
          ))}
          {own && presets.length ? (
            <Choice
              icon={
                <>
                  {choice === OWN ? <Tick /> : null}
                  <IconPencil />
                </>
              }
              label={t('student.newGoal.own')}
              selected={choice === OWN}
              onPress={() => {
                setChoice(OWN);
                setMissing(null);
                requestAnimationFrame(() => box.current?.focus());
              }}
            />
          ) : null}
        </div>
      ) : null}
      {ownChosen ? (
        <div className="cc-stack" data-testid="new-goal-own">
          <SentenceStarters starters={startersOf(data, 'goal', locale, categoryId)} value={text} onChange={(v) => (setText(v), setHint(undefined))} target={box} />
          <TextArea label={t('student.myGoalWords')} rows={3} value={text} onChange={(v) => (setText(v), setHint(undefined))} maxLength={500} errorMessage={hint} inputRef={box} />
        </div>
      ) : null}
      <MissingLine missing={missing} />
      <Button variant="primary" size="big" className="cc-student-wide" aria-busy={busy || undefined} onPress={() => void save()}>
        <IconCheck />
        {t('student.simple.thisIsMyGoal')}
      </Button>
    </section>
  );
}
