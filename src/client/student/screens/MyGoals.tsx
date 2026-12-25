/**
 * "My goals" and the one-goal screen (S14d, D-151; GOL-2..5; S47, D-266). Both are on the page's home
 * path, so they stay in the eager chunk (budget D-151, `tests/scripts/student-imports.test.ts`).
 *
 * - My goals: the open goals first (topic picture, who set it, the last face), the New goal button when
 *   the child may add a goal, then "Goals I did" and older goals, then "From my teacher" (feedback not
 *   about one goal). Each card opens the goal. A calm empty state with one next step.
 * - One goal (`screen=goal&goal=…`): the goal's words, practice ideas, review day and outcome; one main
 *   action, "Tell how it is going", then "Add my work" and "I did it!" (own goals); what was written
 *   about it (faces, words, the teacher's feedback, newest first); the work for it; and "Change or
 *   delete" folded away, so a small finger does not delete a goal. Every delete asks in the page first
 *   (`InlineConfirmButton`, never `window.confirm`). Hidden items never arrive here.
 * - S22b (D-176): "Change my words" opens the editor in place (lazy, with the sentence starters); the
 *   focus comes back to the button after.
 * - S27b (D-194): "Add my work" opens the shared `EvidenceAdder` for this goal as steps in the page
 *   address (`goal` + `step` 2 how, 3 the work; Back works). After Save the child is back on the goal:
 *   the focus returns to "Add my work" and a calm note says the work is there.
 * A tile switched off (D-262) takes its action off this screen too (How is it going?, Show my work).
 * S47c (Simple, D-271): "Add my work" offers the teacher's ways as big tiles, and after it and after "I
 * did it!" the well-done card says so; OK shows the goal again. A Simple entry is deleted, not reworded.
 * S48 (D-284, D-285): a goal's "by when" day on its card and on its screen, with a calm "Soon" mark (a
 * clock and the word, never colour alone) from three days before it; the child sets or takes away the
 * day of their own open goal (`ByWhenPicker`, lazy).
 * S47 review: Full's "I did it!" and every delete in the lists leave the "Saved" line here with the focus
 * on the title; "Change my words" follows the switches the server checks (How is it going? for an
 * entry; in Simple "Also in their own words" for the goal).
 */
import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import * as G from '../../../shared/contracts/goals.ts';
import type { Feedback, Goal, GoalEntry, StudentGoalsSection } from '../../../shared/contracts/goals.ts';
import { pickText, type MessageKey } from '../../../shared/i18n/index.ts';
import { byWhenMark, localToday } from '../../../shared/byWhen.ts';
import { FULL_VIEW, mayRewordGoal } from '../../../shared/studentPage.ts';
import { call } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { calendarDateText, EvidenceView, FeedbackLine, goalText, OutcomeChip, whenText } from '../../modules/goals/shared.tsx';
import { Button } from '../../ui/Button.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { IconBell, IconBook, IconCalendar, IconCheck, IconChevronDown, IconChevronUp, IconClock, IconNext, IconNote, IconPencil, IconPlus, IconTarget, IconTrash, IconUpload, IconUser } from '../../ui/icons.tsx';
import { InlineConfirmButton } from '../../ui/InlineConfirm.tsx';
import { TopicPicto } from '../../ui/pictos.tsx';
import type { NavApi } from '../nav.ts';
import { NavLink } from '../NavLink.tsx';
import { preloadable } from '../preloadable.ts';
import { useStudentRun } from '../run.ts';
import type { ScreenProps } from '../sections.tsx';
import { faceWord, StudentFace } from '../StudentFace.tsx';

/** The editor is loaded only when a child opens it (student page size budget, D-151). */
const EditWords = lazy(() => import('./EditWords.tsx'));
/** "By when?" (S48, D-284), loaded only when a child opens it. */
const ByWhenPicker = lazy(() => import('./ByWhenPicker.tsx'));
/**
 * "Add my work" (S27b, D-194) with the text checks and sentence starters is a lazy chunk like the writing
 * screens (S26c, D-191), preloaded with them after the page's first render (`preloadWritingScreens`).
 */
const addWork = preloadable(() => import('./GoalAddWork.tsx').then((m) => m.GoalAddWork));
const GoalAddWork = addWork.Screen;
export const preloadAddWork = addWork.preload;

/** What a student wrote about a goal: its text check and its sentence starters (as when it was written). */
const ENTRY_KINDS = { reflection: 'reflection', note: 'note', self_assessment: 'selfAssessment', progress: 'note' } as const satisfies Record<GoalEntry['kind'], string>;

/** The first step of "Add my work" in the page address (step 1 is the goal screen). */
export const ADD_WORK_FIRST_STEP = 2;

/** The last face the child chose for a goal (S47: "Last time: Good"), or null. */
export function lastFace(goal: Goal): number | null {
  for (let i = goal.entries.length - 1; i >= 0; i--) {
    const e = goal.entries[i]!;
    if (e.kind === 'self_assessment' && e.confidence !== null) return e.confidence;
  }
  return null;
}

/**
 * A goal's "by when" day (S48, D-284): "By when: 12 Dec 2026", and on an open goal from three days
 * before it a calm mark in words with a bell ("Soon", "Today"; D-285), never colour alone.
 */
export function ByWhenLine({ day, open, as: Tag = 'span' }: { day: string; open: boolean; as?: 'span' | 'p' }) {
  const { t, locale } = useI18n();
  const mark = open ? byWhenMark(day, localToday()) : null;
  return (
    <Tag className="cc-student__kicker cc-student-bywhen" data-mark={mark ?? undefined} data-testid="student-bywhen">
      {/* The clock stays beside its words, and the date wraps as a whole ("24 Kas 2026", never "24 Kas / 2026"; S49). */}
      <span className="cc-student-bywhen__day">
        <IconClock />
        <span>{t('goals.reviewOn', { date: calendarDateText(day, locale).replace(/ /gu, '\u00a0') })}</span>
      </span>
      {mark ? (
        <span className="cc-chip cc-student-soon" data-testid="student-soon">
          <IconBell />
          {t(mark === 'today' ? 'student.byWhen.today' : 'student.byWhen.soon')}
        </span>
      ) : null}
    </Tag>
  );
}

/** The topic picture of a goal's category (the category list carries its icon); a tick once it is done. */
function GoalPicture({ goal, data, size = '2rem' }: { goal: Goal; data: StudentGoalsSection; size?: string }) {
  const icon = data.categories.find((c) => c.id === goal.category.id)?.icon ?? 'book';
  return (
    <span className="cc-student-goalcard__pic" data-done={goal.status === 'achieved' || undefined}>
      {goal.status === 'achieved' ? <IconCheck /> : <TopicPicto icon={icon} size={size} />}
    </span>
  );
}

/**
 * A goal as a card that opens the one-goal screen: its topic picture, who set it (or "My goal" on
 * home), its words and the last face (S47, D-266).
 */
export function GoalCard({ goal, data, subjectId, go, hero = false }: { goal: Goal; data: StudentGoalsSection; subjectId: string; go: NavApi['go']; hero?: boolean }) {
  const { t, locale } = useI18n();
  const face = lastFace(goal);
  return (
    <NavLink to={{ screen: 'goal', subject: subjectId, goal: goal.id }} go={go} className={`cc-card cc-student-goalcard${hero ? ' cc-student-goalcard--hero' : ''}`} testId={hero ? 'student-home-goal' : 'student-goal-card'} data-tour={hero ? 'goal' : undefined}>
      <GoalPicture goal={goal} data={data} />
      <span className="cc-stack cc-student-goalcard__text">
        <span className="cc-student__kicker">
          {hero ? <IconTarget /> : goal.authorType === 'teacher' ? <IconUser /> : null}
          {hero ? t('student.goal.title') : goal.authorType === 'teacher' ? t('goals.setByTeacher') : t('student.goals.ownGoal')}
        </span>
        <strong className="cc-student-goalcard__words">{goalText(goal, locale)}</strong>
        {goal.status === 'active' && goal.reviewOn ? <ByWhenLine day={goal.reviewOn} open /> : null}
        {goal.status !== 'active' ? (
          <span className="cc-student__kicker">
            <IconCheck />
            {goal.status === 'achieved' ? t('student.goals.doneTag') : t('goals.status.archived')}
          </span>
        ) : face !== null ? (
          <span className="cc-student__kicker cc-student__kicker--face">
            <StudentFace value={face} className="cc-face--sm" />
            {/* Its own item that may wrap beside the face, so the face never stands alone on a line. */}
            <span>{t('student.goals.lastTime', { face: t(faceWord(face)) })}</span>
          </span>
        ) : null}
      </span>
      <span className="cc-student-goalcard__go">
        <IconNext />
      </span>
    </NavLink>
  );
}

/** No goal yet: one calm next step (S47): choose a first goal, or "Your teacher will give you a goal." */
/**
 * No goal to work on: one next step (S47). A child whose goals are all achieved or archived gets the
 * same card in its own words, so home never ends at a link to older goals (S47 fifth review).
 */
export function NoGoals({ data, subjectId, go, canAdd }: { data: StudentGoalsSection; subjectId: string; go: NavApi['go']; canAdd: boolean }) {
  const { t } = useI18n();
  const later = data.goals.length > 0;
  return (
    <section className="cc-card cc-stack cc-student-empty" data-testid="student-no-goals" data-cc-solid="">
      <span className="cc-student-empty__pic">
        <IconTarget />
      </span>
      <p className="cc-student-empty__words">{t(later ? 'student.goals.noneOpen' : 'student.goals.none')}</p>
      {canAdd ? (
        <Button variant="primary" size="big" onPress={() => go({ screen: 'newGoal', subject: subjectId })} data-tour="new-goal">
          <IconPlus />
          {t(later ? 'student.goals.nextGoal' : 'student.goals.firstGoal')}
        </Button>
      ) : (
        <p className="cc-muted">{t(!data.canWrite ? 'student.readOnly' : later ? 'student.goals.teacherWillNext' : 'student.goals.teacherWill')}</p>
      )}
    </section>
  );
}

export function MyGoals({ data, subjectId, go, view = FULL_VIEW }: ScreenProps<StudentGoalsSection>) {
  const { t } = useI18n();
  const canAdd = data.canWrite && view.newGoal;
  const open = data.goals.filter((g) => g.status === 'active');
  const done = data.goals.filter((g) => g.status === 'achieved');
  const older = data.goals.filter((g) => g.status === 'archived');
  // Feedback about one goal sits with that goal; here only what is about none (or a goal no longer on the page).
  const general = data.feedback.filter((f) => !f.goalId || !data.goals.some((g) => g.id === f.goalId));
  const cards = (list: Goal[]) => (
    <ul className="cc-stack cc-student-goallist">
      {list.map((g) => (
        <li key={g.id}>
          <GoalCard goal={g} data={data} subjectId={subjectId} go={go} />
        </li>
      ))}
    </ul>
  );
  return (
    <div className="cc-stack" data-testid="student-goals">
      {!data.canWrite ? <p className="cc-card cc-muted" data-cc-solid="">{t('student.readOnly')}</p> : null}
      {open.length === 0 ? <NoGoals data={data} subjectId={subjectId} go={go} canAdd={canAdd} /> : null}
      {open.length ? cards(open) : null}
      {canAdd && open.length > 0 ? (
        <Button size="big" className="cc-student-wide" onPress={() => go({ screen: 'newGoal', subject: subjectId })}>
          <IconPlus />
          {t('student.tile.newGoal')}
        </Button>
      ) : null}
      {done.length ? (
        <section className="cc-stack" aria-labelledby={`goals-done-${subjectId}`} data-cc-solid="">
          <h2 id={`goals-done-${subjectId}`} className="cc-h2">
            {t('student.goals.done')}
          </h2>
          {cards(done)}
        </section>
      ) : null}
      {older.length ? (
        <section className="cc-stack" aria-labelledby={`goals-older-${subjectId}`} data-cc-solid="">
          <h2 id={`goals-older-${subjectId}`} className="cc-h2">
            {t('student.goals.older')}
          </h2>
          {cards(older)}
        </section>
      ) : null}
      <section className="cc-stack" aria-labelledby={`feedback-${subjectId}`} data-cc-solid="">
        <h2 id={`feedback-${subjectId}`} className="cc-h2">
          {t('student.goals.fromTeacher')}
        </h2>
        {general.length === 0 ? <p className="cc-muted">{t('student.noFeedback')}</p> : null}
        <ul className="cc-stack" data-testid="student-feedback">
          {general.map((f) => (
            <FeedbackLine key={f.id} item={f} />
          ))}
        </ul>
      </section>
    </div>
  );
}

const ENTRY_LABEL: Record<Exclude<GoalEntry['kind'], 'self_assessment'>, MessageKey> = {
  reflection: 'student.how.learned',
  note: 'student.how.note',
  progress: 'goals.entry.progress',
};

/** One thing written about a goal (S47): the face and its word (or what kind it is), who and when, the words. */
function StudentEntry({ entry, actions }: { entry: GoalEntry; actions?: ReactNode }) {
  const { t, locale } = useI18n();
  const face = entry.kind === 'self_assessment' && entry.confidence !== null ? entry.confidence : null;
  return (
    <li className="cc-entry cc-student-entry" data-author={entry.authorType} data-kind={entry.kind}>
      <div className="cc-row cc-student-entry__head">
        {face !== null ? (
          <StudentFace value={face} className="cc-face--md" />
        ) : (
          <span className="cc-student-entry__icon">{entry.kind === 'reflection' ? <IconBook /> : <IconNote />}</span>
        )}
        <span className="cc-stack cc-student-entry__what">
          <strong>{face !== null ? t(faceWord(face)) : entry.kind === 'self_assessment' ? t('goals.entry.self_assessment') : t(ENTRY_LABEL[entry.kind])}</strong>
          <span className="cc-muted">
            {entry.authorType === 'teacher' ? t('student.goals.byTeacher') : t('student.goals.byMe')} · {whenText(entry.createdAt, locale)}
          </span>
        </span>
      </div>
      {entry.body ? <p className="cc-entry__body">{entry.body}</p> : null}
      {actions}
    </li>
  );
}

type Written = { at: number; entry: GoalEntry; feedback?: undefined } | { at: number; feedback: Feedback; entry?: undefined };

export function GoalScreen({ data, subjectId, media, nav, go, finish, back, showCard, titleId, view = FULL_VIEW }: ScreenProps<StudentGoalsSection>) {
  const { t, locale } = useI18n();
  const run = useStudentRun();
  const goal = data.goals.find((g) => g.id === nav.goal);
  const workOn = view.tiles.includes('showMyWork');
  const simple = view.layout === 'simple' && showCard !== undefined;
  const howOn = view.tiles.includes('howIsItGoing');
  /** The goal the child is adding work to (from the page address), while it can still take work. */
  const addingTo = data.canWrite && workOn && goal && goal.status !== 'archived' && nav.step >= ADD_WORK_FIRST_STEP ? goal : undefined;
  /** The goal that has just been given work (a calm note there until the child leaves the screen). */
  const [justAdded, setJustAdded] = useState<string | null>(null);
  /** "Change or delete" is folded away until the child opens it. */
  const [more, setMore] = useState(false);
  /** "By when?" is open (S48, D-284). */
  const [pickingDay, setPickingDay] = useState(false);
  // A goal that is gone (deleted, a stale bookmark) goes to the list; a step address that cannot take work, to the goal.
  const stale = !goal ? 'goals' : nav.step >= ADD_WORK_FIRST_STEP && !addingTo ? 'goal' : null;
  useEffect(() => {
    if (stale === 'goals') go({ screen: 'goals', subject: subjectId }, { replace: true });
    else if (stale === 'goal') go({ screen: 'goal', subject: subjectId, goal: nav.goal }, { replace: true });
  }, [stale, go, subjectId, nav.goal]);
  const root = useRef<HTMLDivElement>(null);
  // Back on the goal after a save: the focus goes to "Add my work" (after the page has put it on the
  // screen's title), so the child sees the goal with its new work.
  useEffect(() => {
    if (addingTo || !justAdded) return;
    const frame = requestAnimationFrame(() => root.current?.querySelector<HTMLButtonElement>(`[data-add-work-for="${justAdded}"]`)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [addingTo, justAdded]);
  const confirm = { message: t('student.confirm.delete'), confirmLabel: t('student.confirm.yes'), cancelLabel: t('student.confirm.no') };
  /** The goal or entry whose words are being changed. */
  const [editing, setEditing] = useState<string | null>(null);
  /** The goal or entry whose "Change my words" gets the focus back once the editor has gone from the page. */
  const focusAfterEdit = useRef<string | null>(null);
  const stopEditing = (id: string) => {
    focusAfterEdit.current = id;
    setEditing(null);
  };
  // The button is not on the page while its editor is open, so the focus can only go to it after the
  // page has redrawn. An animation frame is not that moment: it can come before the redraw, and the
  // focus was then lost to the page (a keyboard or screen-reader user had to start again from the top).
  useLayoutEffect(() => {
    if (editing !== null || focusAfterEdit.current === null) return;
    const id = focusAfterEdit.current;
    focusAfterEdit.current = null;
    root.current?.querySelector<HTMLButtonElement>(`[data-edit-for="${id}"]`)?.focus();
  }, [editing]);
  if (!goal) return null;
  const editButton = (id: string) => (
    <Button variant="ghost" data-edit-for={id} onPress={() => setEditing(id)}>
      <IconPencil />
      {t('student.edit.change')}
    </Button>
  );
  const saved = async (id: string, send: () => Promise<unknown>, retry: () => void) => {
    const r = await run(send, t('student.toast.changed'), retry);
    if (r) stopEditing(id);
    return Boolean(r);
  };
  if (addingTo)
    return (
      <Suspense fallback={<p className="cc-muted" data-cc-solid="">{t('common.loading')}</p>}>
        <GoalAddWork
          data={data}
          goal={addingTo}
          subjectId={subjectId}
          media={media}
          nav={nav}
          go={go}
          view={view}
          onDone={() => {
            // Simple: the well-done card says it; Full: the calm note on the goal (S27b).
            if (simple) return finish({ screen: 'goal', subject: subjectId, goal: addingTo.id }, t('student.goals.workAdded'), { card: true });
            setJustAdded(addingTo.id);
            finish({ screen: 'goal', subject: subjectId, goal: addingTo.id });
          }}
        />
      </Suspense>
    );

  const mine = data.canWrite && goal.authorType === 'student';
  const live = goal.status !== 'archived';
  /**
   * After "I did it!" (Full) or a delete in the lists, the pressed button leaves the page: the "Saved"
   * line says what happened on this screen (D-270, no toast over the goal's history) and the focus goes
   * to the screen's title, not to the page body (S47 review).
   */
  const doneHere = (line: string) => {
    finish({ screen: 'goal', subject: subjectId, goal: goal.id }, line);
    document.getElementById(titleId)?.focus();
  };
  const runHere = async (send: () => Promise<unknown>, line: string) => {
    if (await run(send)) doneHere(line);
  };
  /** The child's day for their own goal (D-284): Simple ends with the well-done card, Full with the Saved line. */
  const saveDay = async (day: string | null) => {
    const line = t(day ? 'student.byWhen.saved' : 'student.byWhen.removed');
    const ok = Boolean(await run(() => call(G.studentUpdateGoal, { goalId: goal.id, reviewOn: day })));
    if (!ok) return false;
    setPickingDay(false);
    if (simple) showCard?.(line);
    else doneHere(line);
    return true;
  };
  const work = data.evidence.filter((e) => e.goalId === goal.id);
  const latest = goal.assessments[0];
  // What was written about the goal, by the child and by the teacher, newest first.
  const written: Written[] = [
    ...goal.entries.map((entry) => ({ at: entry.createdAt, entry })),
    ...data.feedback.filter((f) => f.goalId === goal.id).map((feedback) => ({ at: feedback.createdAt, feedback })),
  ].sort((a, b) => b.at - a.at);
  const entryActions = (e: GoalEntry) =>
    data.canWrite && e.authorType === 'student' ? (
      editing === e.id ? (
        <Suspense fallback={<p className="cc-muted" data-cc-solid="">{t('common.loading')}</p>}>
          <EditWords
            data={data}
            initial={e.body}
            label={t('student.reflectionWords')}
            textKind={ENTRY_KINDS[e.kind]}
            starterKind={ENTRY_KINDS[e.kind]}
            categoryId={goal.category.id}
            maxLength={2000}
            onSave={(body, retry) => saved(e.id, () => call(G.studentUpdateEntry, { entryId: e.id, body }), retry)}
            onCancel={() => stopEditing(e.id)}
          />
        </Suspense>
      ) : (
        <div className="cc-row">
          {/* A face-only entry has no words to change; Simple deletes, it does not reword (S47); with How is it going? off, nothing is reworded (the server refuses it, D-262). */}
          {e.body && view.layout === 'full' && howOn ? editButton(e.id) : null}
          <InlineConfirmButton size="small" variant="ghost" {...confirm} onConfirm={() => void runHere(() => call(G.studentDeleteEntry, { entryId: e.id }), t('student.toast.deleted'))}>
            <IconTrash />
            {t('student.delete')}
          </InlineConfirmButton>
        </div>
      )
    ) : null;
  const deleteGoal = async () => {
    const ok = await run(() => call(G.studentDeleteGoal, { goalId: goal.id }));
    // Back where the child came from, with the line saying it is gone (D-270).
    if (ok) {
      if (back) back(t('student.toast.deleted'));
      else go({ screen: 'goals', subject: subjectId }, { replace: true });
    }
  };
  return (
    <div className="cc-stack" data-testid="student-goal" ref={root}>
      <section className="cc-card cc-stack cc-goal" aria-labelledby={`goal-words-${goal.id}`} data-cc-solid="">
        <div className="cc-row cc-goal__tags">
          <span className="cc-chip cc-student-topic">
            <GoalPicture goal={goal} data={data} size="1.25rem" />
            {pickText(goal.category.name, locale)}
          </span>
          {goal.authorType === 'teacher' ? <span className="cc-chip">{t('goals.setByTeacher')}</span> : null}
          {goal.status !== 'active' ? (
            <span className="cc-chip" data-status={goal.status}>
              {goal.status === 'achieved' ? <IconCheck /> : null}
              {goal.status === 'achieved' ? t('student.goals.doneTag') : t('goals.status.archived')}
            </span>
          ) : null}
          {latest ? <OutcomeChip outcome={latest.outcome} outcomes={data.outcomes} /> : null}
        </div>
        {editing === goal.id ? (
          <Suspense fallback={<p className="cc-muted" data-cc-solid="">{t('common.loading')}</p>}>
            <EditWords
              data={data}
              initial={goalText(goal, locale)}
              label={t('student.myGoalWords')}
              textKind="goal"
              starterKind="goal"
              categoryId={goal.category.id}
              maxLength={500}
              onSave={(text, retry) => saved(goal.id, () => call(G.studentUpdateGoal, { goalId: goal.id, text }), retry)}
              onCancel={() => stopEditing(goal.id)}
            />
          </Suspense>
        ) : (
          <p className="cc-goal__text" id={`goal-words-${goal.id}`}>
            {goalText(goal, locale)}
          </p>
        )}
        {goal.practiceChoices.length ? (
          <div className="cc-stack cc-student-practice">
            <p className="cc-student__kicker">{t('student.goals.practise')}</p>
            <ul className="cc-student-practice__list">
              {goal.practiceChoices.map((x) => (
                <li key={x}>
                  <IconCheck />
                  <span>{x}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {goal.reviewOn ? <ByWhenLine day={goal.reviewOn} open={goal.status === 'active'} as="p" /> : null}
        {mine && goal.status === 'active' ? (
          pickingDay ? (
            <Suspense fallback={<p className="cc-muted" data-cc-solid="">{t('common.loading')}</p>}>
              <ByWhenPicker current={goal.reviewOn} simple={view.layout === 'simple'} onSave={saveDay} onCancel={() => setPickingDay(false)} />
            </Suspense>
          ) : (
            <Button variant="ghost" className="cc-student-bywhen-btn" onPress={() => setPickingDay(true)}>
              <IconCalendar />
              {goal.reviewOn ? t('student.byWhen.change') : t('student.byWhen.choose')}
            </Button>
          )
        ) : null}
        {justAdded === goal.id ? <Alert kind="success">{t('student.goals.workAdded')}</Alert> : null}
      </section>
      {!data.canWrite ? <p className="cc-card cc-muted" data-cc-solid="">{t('student.readOnly')}</p> : null}
      {data.canWrite && live ? (
        <div className="cc-stack cc-student-goal__actions">
          {howOn ? (
            <Button variant="primary" size="big" className="cc-student-wide" onPress={() => go({ screen: 'howIsItGoing', subject: subjectId, goal: goal.id, step: 2 })}>
              <StudentFace value={4} className="cc-face--sm" />
              {t('student.goals.tell')}
            </Button>
          ) : null}
          {workOn || (mine && goal.status === 'active') ? (
            <div className="cc-student-goal__row">
              {workOn ? (
                <Button
                  size="big"
                  data-add-work-for={goal.id}
                  aria-label={t('student.goals.addWorkFor', { goal: goalText(goal, locale) })}
                  onPress={() => {
                    setJustAdded(null);
                    go({ screen: 'goal', subject: subjectId, goal: goal.id, step: ADD_WORK_FIRST_STEP });
                  }}
                >
                  <IconUpload />
                  {t('student.goals.addWork')}
                </Button>
              ) : null}
              {mine && goal.status === 'active' ? (
                <Button
                  size="big"
                  onPress={() =>
                    void (simple
                      ? run(() => call(G.studentUpdateGoal, { goalId: goal.id, status: 'achieved' })).then((ok) => (ok ? showCard?.(t('student.toast.achieved')) : undefined))
                      : runHere(() => call(G.studentUpdateGoal, { goalId: goal.id, status: 'achieved' }), t('student.toast.achieved')))
                  }
                >
                  <IconCheck />
                  {t('student.markAchieved')}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      <section className="cc-stack" aria-labelledby={`written-${goal.id}`} data-cc-solid="">
        <h2 id={`written-${goal.id}`} className="cc-h2">
          {t('student.goals.written')}
        </h2>
        {written.length ? (
          <ul className="cc-stack cc-student-written">
            {written.map((w) => (w.entry ? <StudentEntry key={w.entry.id} entry={w.entry} actions={entryActions(w.entry)} /> : <FeedbackLine key={w.feedback.id} item={w.feedback} />))}
          </ul>
        ) : (
          <p className="cc-muted">{t('student.goals.nothingWritten')}</p>
        )}
      </section>
      {work.length ? (
        <section className="cc-stack" aria-labelledby={`goal-work-${goal.id}`} data-cc-solid="">
          <h2 id={`goal-work-${goal.id}`} className="cc-h2">
            {t('student.goals.work')}
          </h2>
          <ul className="cc-stack" data-testid="student-goal-work">
            {work.map((e) => (
              <EvidenceView
                key={e.id}
                item={e}
                fileUrl={G.studentFileUrl}
                actions={
                  data.canWrite && e.authorType === 'student' ? (
                    <div>
                      <InlineConfirmButton
                        size="small"
                        variant="ghost"
                        {...confirm}
                        onConfirm={() => {
                          // The "saved with this goal" note would contradict the deleted work.
                          if (justAdded === goal.id) setJustAdded(null);
                          void runHere(() => call(G.studentDeleteEvidence, { evidenceId: e.id }), t('student.toast.deleted'));
                        }}
                      >
                        <IconTrash />
                        {t('student.delete')}
                      </InlineConfirmButton>
                    </div>
                  ) : null
                }
              />
            ))}
          </ul>
        </section>
      ) : null}
      {mine ? (
        <div className="cc-stack cc-student-fold">
          <Button variant="ghost" aria-expanded={more} onPress={() => setMore((m) => !m)} data-testid="student-goal-more">
            {t('student.goals.changeDelete')}
            {more ? <IconChevronUp /> : <IconChevronDown />}
          </Button>
          {more ? (
            <div className="cc-card cc-stack cc-student-fold__body" data-cc-solid="">
              {/* Simple with "Also in their own words" off: a ready goal is not reworded (D-262, the server refuses it too). */}
              {live && editing !== goal.id && mayRewordGoal(view) ? editButton(goal.id) : null}
              <InlineConfirmButton variant="ghost" {...confirm} onConfirm={() => void deleteGoal()}>
                <IconTrash />
                {t('student.deleteGoal')}
              </InlineConfirmButton>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
