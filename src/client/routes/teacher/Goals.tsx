/**
 * Goals in the teacher area (S10: GOL-1..6, RPT-5; PIN-gated in classroom mode).
 * - Overview: every student of the class with active/achieved goals, evidence and latest confidence.
 * - Student: set goals (preset or own words, practice choices, review date), progress updates,
 *   outcomes, feedback the student sees, evidence, and PRIVATE notes (lock icon, never shown to the
 *   student or anyone else, GOL-6).
 * - Library: the default categories and presets plus this teacher's own; own items are archived for
 *   everyone, defaults only for this teacher's classes (S13b2, D-116). S14d (D-152): sentence starters.
 * - Settings: outcome labels (also the module's panel on the class settings page).
 * S22b (D-176): every category can be renamed here; a default is renamed for this teacher's classes in
 *   the subject only (its id stays, so goals, topics and reports still group by it), with the class
 *   languages (`LangFields`) and a way back to the school name.
 * S13a: goal categories are also the lesson topics (D-101); a student's goals and evidence can be
 * filtered by topic.
 * S20b (D-170): "Add evidence" on each goal card opens the evidence form (the shared `EvidenceAdder`,
 * S9 upload pipeline) for that goal; uploads name the class+subject so the server checks it first.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as Files from '../../../shared/contracts/files.ts';
import * as G from '../../../shared/contracts/goals.ts';
import type { Category, Goal, GoalLibrary, OutcomeDef, TeacherStudentGoals } from '../../../shared/contracts/goals.ts';
import * as School from '../../../shared/contracts/school.ts';
import { hideStudentText } from '../../../shared/contracts/textChecks.ts';
import { pickText, type MessageKey } from '../../../shared/i18n/index.ts';
import { call, upload } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { SENSITIVE } from '../../lib/queryClient.ts';
import { useRun } from '../../lib/useRun.ts';
import { EvidenceAdder } from '../../modules/goals/EvidenceAdder.tsx';
import type { TeacherPageSearch } from '../../modules/types.ts';
import { TeacherStarters } from '../../modules/goals/StartersLibrary.tsx';
import { ConfidenceChip, EntryLine, EvidenceView, FeedbackLine, GoalSummary, goalText, whenText } from '../../modules/goals/shared.tsx';
import { Button } from '../../ui/Button.tsx';
import { EmptyState } from '../../ui/Feedback.tsx';
import { OffHint } from '../../ui/OffHint.tsx';
import { Select, TextArea, TextField, Toggle } from '../../ui/Fields.tsx';
import type { ClassLocale } from '../../../shared/classLanguage.ts';
import type { LocalizedTextValue } from '../../../shared/contracts/define.ts';
import { IconArchive, IconBack, IconLock, IconPencil, IconPin, IconPlus, IconTrash, IconUndo } from '../../ui/icons.tsx';
import { DataTable } from '../../ui/Layout.tsx';
import { Avatar } from '../../ui/Students.tsx';
import { StudentStatsButton } from '../../ui/StudentName.tsx';
import { Tabs } from '../../ui/Tabs.tsx';
import { LangFields, useEditorLocales, useSubjectEditorLocales } from '../../ui/LangFields.tsx';

const CONTEXTS_KEY = ['classroom', 'contexts'] as const;
const ALL = [SENSITIVE, 'teacher', 'goals'] as const;
const OWN = '__own__';

const localized = (en: string, tr: string) => ({ ...(en.trim() ? { en: en.trim() } : {}), ...(tr.trim() ? { tr: tr.trim() } : {}) });

function NewGoalForm({ contextId, studentId, library }: { contextId: string; studentId: string; library: GoalLibrary }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const cats = library.categories.filter((c) => !c.archived);
  const [categoryId, setCategoryId] = useState(cats[0]?.id ?? '');
  const presets = library.presets.filter((p) => !p.archived && p.categoryId === categoryId);
  const [choice, setChoice] = useState(OWN);
  const [text, setText] = useState('');
  const [practice, setPractice] = useState('');
  const [reviewOn, setReviewOn] = useState('');
  const own = choice === OWN;
  const valid = Boolean(categoryId) && (own ? Boolean(text.trim()) : true) && (!reviewOn || /^\d{4}-\d{2}-\d{2}$/u.test(reviewOn));
  const save = () =>
    void run(
      () =>
        call(G.teacherCreateGoal, {
          contextId,
          studentId,
          categoryId,
          ...(own ? { text: text.trim() } : { presetId: choice }),
          practiceChoices: practice
            .split(/[\n,]/u)
            .map((x) => x.trim())
            .filter(Boolean)
            .slice(0, G.MAX_PRACTICE_CHOICES),
          reviewOn: reviewOn || null,
        }),
      { success: t('goals.toast.goalAdded'), invalidate: [ALL] },
    ).then((r) => {
      if (r) {
        setText('');
        setPractice('');
        setReviewOn('');
      }
    });
  return (
    <section className="cc-card cc-stack" aria-labelledby="goals-new">
      <h3 id="goals-new" className="cc-h2">
        {t('goals.newGoal')}
      </h3>
      <div className="cc-row">
        <Select label={t('goals.category')} items={cats.map((c) => ({ id: c.id, label: pickText(c.name, locale) }))} value={categoryId} onChange={setCategoryId} />
        <Select label={t('goals.preset')} items={[{ id: OWN, label: t('goals.ownWords') }, ...presets.map((p) => ({ id: p.id, label: pickText(p.text, locale) }))]} value={choice} onChange={setChoice} />
      </div>
      {own ? <TextField label={t('goals.goalWords')} value={text} onChange={setText} maxLength={500} /> : null}
      <div className="cc-row">
        <TextField label={t('goals.practice')} description={t('goals.practiceHint')} value={practice} onChange={setPractice} />
        <TextField label={t('goals.reviewDate')} description={t('homework.field.dateHint')} type="date" value={reviewOn} onChange={setReviewOn} />
      </div>
      <div>
        <Button variant="primary" isDisabled={!valid} onPress={save}>
          <IconPlus />
          {t('goals.addGoal')}
        </Button>
      </div>
    </section>
  );
}

/**
 * Moderation (S13c item 12, D-123): hide a student's own goal, entry or evidence from the student page,
 * or show it again. The words are kept as written (GOL-5); the server audits each change.
 */
function HideToggle({ kind, id, hidden }: { kind: 'goal' | 'entry' | 'evidence'; id: string; hidden: boolean }) {
  const { t } = useI18n();
  const run = useRun();
  return (
    <span className="cc-row">
      {hidden ? <span className="cc-chip">{t('textCheck.hiddenLabel')}</span> : null}
      <Button size="small" variant="ghost" onPress={() => void run(() => call(hideStudentText, { kind, itemId: id, hidden: !hidden }), { invalidate: [ALL] })} data-testid="student-text-hide">
        {hidden ? t('textCheck.unhide') : t('textCheck.hide')}
      </Button>
    </span>
  );
}

/**
 * Pin to home (S47, D-265): the child sees this goal first on their page. Only an open goal the child can
 * see can be pinned; the pinned one says so in words with an icon (never colour alone).
 */
export function PinGoal({ goal, contextId, studentId }: { goal: Goal; contextId: string; studentId: string }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const text = goalText(goal, locale);
  const pin = (goalId: string | null) => void run(() => call(G.teacherPinGoal, { contextId, studentId, goalId }), { invalidate: [ALL] });
  if (goal.pinned && goal.status === 'active' && goal.hidden !== true)
    return (
      <div className="cc-row" data-testid="goal-pin">
        <span className="cc-chip" data-testid="goal-pinned">
          <IconPin />
          {t('goals.pinned')}
        </span>
        <Button size="small" variant="ghost" onPress={() => pin(null)} aria-label={t('goals.unpinNamed', { goal: text })}>
          {t('goals.unpin')}
        </Button>
      </div>
    );
  if (goal.status !== 'active' || goal.hidden === true) return null;
  return (
    <div className="cc-row" data-testid="goal-pin">
      <Button size="small" onPress={() => pin(goal.id)} aria-label={t('goals.pinNamed', { goal: text })} data-testid="goal-pin-button">
        <IconPin />
        {t('goals.pin')}
      </Button>
      <span className="cc-muted">{t('goals.pinHint')}</span>
    </div>
  );
}

function GoalCard({ goal, outcomes, onAddEvidence, contextId, studentId }: { goal: Goal; outcomes: readonly OutcomeDef[]; onAddEvidence: () => void; contextId: string; studentId: string }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const [progress, setProgress] = useState('');
  const [outcome, setOutcome] = useState('');
  const opts = { invalidate: [ALL] };
  return (
    <li className="cc-card cc-stack cc-goal" data-testid="teacher-goal">
      <GoalSummary goal={goal} outcomes={outcomes} />
      {goal.authorType === 'student' ? <HideToggle kind="goal" id={goal.id} hidden={goal.hidden === true} /> : null}
      <PinGoal goal={goal} contextId={contextId} studentId={studentId} />
      <div>
        <Button onPress={onAddEvidence} aria-label={t('goals.addEvidenceFor', { goal: goal.text })} data-testid="goal-add-evidence">
          <IconPlus />
          {t('goals.addEvidence')}
        </Button>
      </div>
      {goal.entries.length ? (
        <ul className="cc-stack">
          {goal.entries.map((e) => (
            <EntryLine key={e.id} entry={e} actions={e.authorType === 'student' ? <HideToggle kind="entry" id={e.id} hidden={e.hidden === true} /> : null} />
          ))}
        </ul>
      ) : null}
      {goal.assessments.length > 1 ? (
        <p className="cc-muted">
          {t('goals.outcomeHistory', {
            list: goal.assessments.map((a) => `${pickText(outcomes.find((o) => o.key === a.outcome)?.label, locale) || a.outcome} (${whenText(a.createdAt, locale)})`).join(', '),
          })}
        </p>
      ) : null}
      <div className="cc-row" style={{ alignItems: 'flex-end' }}>
        <TextField label={t('goals.progressUpdate')} value={progress} onChange={setProgress} maxLength={2000} />
        <Button isDisabled={!progress.trim()} onPress={() => void run(() => call(G.teacherAddProgress, { goalId: goal.id, body: progress.trim() }), opts).then((r) => r && setProgress(''))}>
          {t('goals.addProgress')}
        </Button>
      </div>
      <div className="cc-row" style={{ alignItems: 'flex-end' }}>
        <Select label={t('goals.outcome')} placeholder={t('goals.chooseOutcome')} items={outcomes.map((o) => ({ id: o.key, label: pickText(o.label, locale) }))} value={outcome} onChange={setOutcome} />
        <Button isDisabled={!outcome} onPress={() => void run(() => call(G.teacherAssessGoal, { goalId: goal.id, outcome: outcome as G.GoalOutcome }), opts).then((r) => r && setOutcome(''))}>
          {t('goals.recordOutcome')}
        </Button>
        <Select
          label={t('goals.statusLabel')}
          items={G.GOAL_STATUSES.map((s) => ({ id: s, label: t(`goals.status.${s}` as MessageKey) }))}
          value={goal.status}
          onChange={(v) => void run(() => call(G.teacherUpdateGoal, { goalId: goal.id, status: v as G.GoalStatus }), opts)}
        />
        <TextField
          label={t('goals.reviewDate')}
          type="date"
          value={goal.reviewOn ?? ''}
          onChange={(v) => (v === '' || /^\d{4}-\d{2}-\d{2}$/u.test(v)) && void run(() => call(G.teacherUpdateGoal, { goalId: goal.id, reviewOn: v || null }), opts)}
        />
      </div>
    </li>
  );
}

function PrivateNotes({ contextId, data }: { contextId: string; data: TeacherStudentGoals }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const [body, setBody] = useState('');
  return (
    <section className="cc-card cc-stack cc-private" aria-labelledby="goals-private" data-testid="private-notes">
      <h3 id="goals-private" className="cc-h2 cc-row">
        <IconLock />
        {t('goals.privateNotes')}
      </h3>
      <p className="cc-muted">{t('goals.privateHint')}</p>
      <ul className="cc-stack">
        {data.privateNotes.map((n) => (
          <li key={n.id} className="cc-stack">
            <div className="cc-row">
              <span className="cc-muted">{whenText(n.createdAt, locale)}</span>
              <Button size="small" variant="ghost" onPress={() => void run(() => call(G.teacherDeletePrivateNote, { noteId: n.id }), { invalidate: [ALL] })}>
                <IconTrash />
                {t('goals.deleteNote')}
              </Button>
            </div>
            <p className="cc-entry__body">{n.body}</p>
          </li>
        ))}
      </ul>
      <TextArea label={t('goals.newPrivateNote')} rows={3} value={body} onChange={setBody} maxLength={2000} />
      <div>
        <Button isDisabled={!body.trim()} onPress={() => void run(() => call(G.teacherAddPrivateNote, { contextId, studentId: data.student.id, body: body.trim() }), { invalidate: [ALL] }).then((r) => r && setBody(''))}>
          <IconLock />
          {t('goals.savePrivateNote')}
        </Button>
      </div>
    </section>
  );
}

const EVIDENCE_FLAGS = ['photos', 'audio', 'documents', 'video'] as const;

/**
 * S45 (D-233): the ways to add evidence the school's media switches leave out are named in one note
 * above the evidence form (the form itself is shared with the student page and stays silent there).
 */
export function EvidenceOffHint({ media }: { media: Record<(typeof EVIDENCE_FLAGS)[number], boolean> }) {
  const { t, locale } = useI18n();
  const off = EVIDENCE_FLAGS.filter((f) => !media[f]);
  if (!off.length) return null;
  const list = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(off.map((f) => t(`goals.evidenceOff.${f}`)));
  return (
    <OffHint who="adminModules" testId="evidence-off-hint">
      {t('goals.evidenceOff.sentence', { list })}
    </OffHint>
  );
}

function StudentGoals({ contextId, studentId, onBack }: { contextId: string; studentId: string; onBack: () => void }) {
  const { t, locale } = useI18n();
  const [topic, setTopic] = useState('');
  const run = useRun();
  const q = useQuery({ queryKey: [...ALL, 'student', contextId, studentId], queryFn: () => call(G.teacherStudentGoals, { contextId, studentId }) });
  const [feedback, setFeedback] = useState('');
  const [feedbackGoal, setFeedbackGoal] = useState('');
  // S20b: the goal the evidence form is for; "Add evidence" on a goal card sets it and moves focus to the form.
  const [evidenceGoal, setEvidenceGoal] = useState('');
  const [focusEvidence, setFocusEvidence] = useState(0);
  const evidenceHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusEvidence) evidenceHeading.current?.focus();
  }, [focusEvidence]);
  if (!q.data) return <p className="cc-muted">{t('common.loading')}</p>;
  const d = q.data;
  // Topic filter (S13a): goals by their category; evidence by the goal it belongs to.
  const goalTopic = new Map(d.goals.map((g) => [g.id, g.category.id]));
  const topics = [...new Map(d.goals.map((g) => [g.category.id, g.category])).values()];
  const goals = topic ? d.goals.filter((g) => g.category.id === topic) : d.goals;
  const evidence = topic ? d.evidence.filter((e) => e.goalId !== null && goalTopic.get(e.goalId) === topic) : d.evidence;
  return (
    <div className="cc-stack" data-testid="teacher-student-goals">
      <div className="cc-row">
        <Button onPress={onBack}>
          <IconBack />
          {t('goals.backToClass')}
        </Button>
        <Avatar name={d.student.fullName} id={d.student.id} hue={d.student.avatarHue} initials={d.student.initials} />
        <h2 className="cc-h2">{d.student.fullName}</h2>
        <StudentStatsButton id={d.student.id} name={d.student.fullName} contextId={contextId} />
      </div>
      <NewGoalForm contextId={contextId} studentId={studentId} library={d.library} />
      <section className="cc-stack" aria-labelledby="goals-list">
        <h3 id="goals-list" className="cc-h2">
          {t('goals.goals')}
        </h3>
        {topics.length > 1 ? (
          <div data-testid="goals-topic-filter">
            <Select label={t('goals.topicFilter')} items={[{ id: '', label: t('goals.allTopics') }, ...topics.map((c) => ({ id: c.id, label: pickText(c.name, locale) }))]} value={topic} onChange={setTopic} />
          </div>
        ) : null}
        {goals.length === 0 ? <p className="cc-muted">{t('goals.noGoals')}</p> : null}
        <ul className="cc-stack">
          {goals.map((g) => (
            <GoalCard
              key={g.id}
              goal={g}
              contextId={contextId}
              studentId={studentId}
              outcomes={d.library.outcomes}
              onAddEvidence={() => {
                setEvidenceGoal(g.id);
                setFocusEvidence((n) => n + 1);
              }}
            />
          ))}
        </ul>
      </section>
      <section className="cc-card cc-stack" aria-labelledby="goals-feedback">
        <h3 id="goals-feedback" className="cc-h2">
          {t('goals.feedback')}
        </h3>
        <p className="cc-muted">{t('goals.feedbackHint')}</p>
        <Select label={t('goals.feedbackFor')} items={[{ id: '', label: t('goals.feedbackGeneral') }, ...d.goals.map((g) => ({ id: g.id, label: g.text }))]} value={feedbackGoal} onChange={setFeedbackGoal} />
        <TextArea label={t('goals.feedbackWords')} rows={3} value={feedback} onChange={setFeedback} maxLength={2000} />
        <div>
          <Button
            variant="primary"
            isDisabled={!feedback.trim()}
            onPress={() =>
              void run(() => call(G.teacherAddFeedback, { contextId, studentId, body: feedback.trim(), ...(feedbackGoal ? { goalId: feedbackGoal } : {}) }), { success: t('goals.toast.feedbackSent'), invalidate: [ALL] }).then((r) => r && setFeedback(''))
            }
          >
            {t('goals.sendFeedback')}
          </Button>
        </div>
        <ul className="cc-stack">
          {d.feedback.map((f) => (
            <FeedbackLine
              key={f.id}
              item={f}
              actions={
                <div>
                  <Button size="small" variant="ghost" onPress={() => void run(() => call(G.teacherDeleteFeedback, { feedbackId: f.id }), { invalidate: [ALL] })}>
                    <IconTrash />
                    {t('goals.deleteFeedback')}
                  </Button>
                </div>
              }
            />
          ))}
        </ul>
      </section>
      <section className="cc-stack" aria-labelledby="goals-evidence">
        <h3 id="goals-evidence" className="cc-h2" tabIndex={-1} ref={evidenceHeading}>
          {t('goals.evidence')}
        </h3>
        <p className="cc-muted">{t('goals.teacherEvidenceHint')}</p>
        <EvidenceOffHint media={d.media} />
        <EvidenceAdder
          idPrefix={`teacher-evidence-${studentId}`}
          goals={d.goals.map((g) => ({ id: g.id, label: g.text }))}
          media={d.media}
          goalId={evidenceGoal}
          onGoalChange={setEvidenceGoal}
          upload={(kind, file, name, onProgress) => upload(Files.uploadFile, { kind, ownerStudentId: studentId, contextId }, file, name, onProgress)}
          add={(input) => call(G.teacherAddEvidence, { contextId, studentId, ...input })}
          run={(fn, success) => run(fn, { success, invalidate: [ALL] })}
        />
        {evidence.length === 0 ? <p className="cc-muted">{t('goals.noEvidence')}</p> : null}
        <ul className="cc-stack">
          {evidence.map((e) => (
            <EvidenceView
              key={e.id}
              item={e}
              fileUrl={G.teacherFileUrl}
              goalLabel={e.goalId ? d.goals.find((g) => g.id === e.goalId)?.text : undefined}
              actions={
                e.authorType === 'teacher' ? (
                  <div>
                    <Button size="small" variant="ghost" onPress={() => window.confirm(t('goals.confirmDeleteEvidence')) && void run(() => call(G.teacherDeleteEvidence, { evidenceId: e.id }), { invalidate: [ALL] })}>
                      <IconTrash />
                      {t('goals.deleteEvidence')}
                    </Button>
                  </div>
                ) : (
                  <HideToggle kind="evidence" id={e.id} hidden={e.hidden === true} />
                )
              }
            />
          ))}
        </ul>
      </section>
      <PrivateNotes contextId={contextId} data={d} />
    </div>
  );
}

function Overview({ contextId, onOpen }: { contextId: string; onOpen: (studentId: string) => void }) {
  const { t, locale } = useI18n();
  const q = useQuery({ queryKey: [...ALL, 'overview', contextId], queryFn: () => call(G.goalsOverview, { contextId }) });
  if (!q.data) return <p className="cc-muted">{t('common.loading')}</p>;
  return (
    // S23b (D-183): below 52rem each student is a card (the name as its heading, the counts side by
    // side under it), so on a phone a name keeps its words and every column stays in view.
    <DataTable
      caption={t('goals.overviewCaption', { className: q.data.className })}
      emptyText={t('goals.noStudents')}
      rows={q.data.students}
      rowKey={(r) => r.id}
      stack
      compact
      columns={[
        {
          key: 'name',
          header: t('goals.col.student'),
          stackRole: 'title',
          render: (r) => (
            <span className="cc-row">
              <Button variant="ghost" onPress={() => onOpen(r.id)}>
                <Avatar name={r.fullName} id={r.id} hue={r.avatarHue} initials={r.initials} size="sm" />
                {r.fullName}
              </Button>
              {/* The name opens the student's goals; statistics have their own button (S14e2). */}
              <StudentStatsButton id={r.id} name={r.fullName} contextId={contextId} />
            </span>
          ),
        },
        { key: 'active', header: t('goals.col.active'), render: (r) => String(r.activeGoals) },
        { key: 'achieved', header: t('goals.col.achieved'), render: (r) => String(r.achievedGoals) },
        { key: 'evidence', header: t('goals.col.evidence'), render: (r) => String(r.evidence) },
        { key: 'confidence', header: t('goals.col.confidence'), render: (r) => (r.lastConfidence === null ? t('goals.none') : <ConfidenceChip value={r.lastConfidence} />) },
        { key: 'last', header: t('goals.col.last'), render: (r) => (r.lastActivityAt === null ? t('goals.none') : whenText(r.lastActivityAt, locale)) },
      ]}
    />
  );
}

/**
 * One edit in the rename form (S22b review fix, D-176). A default category arrives with the school's
 * name in both languages. When the teacher changes one language, every language they have not typed
 * in that still holds the school's text is cleared: a visible field then shows "Needs translation",
 * and a language that is off for the teacher's classes does not keep a stale school translation that
 * a class would fall back to. A language the teacher typed in themselves is never cleared.
 */
export function renameEdit(
  prev: LocalizedTextValue,
  next: LocalizedTextValue,
  school: LocalizedTextValue | null,
  touched: readonly ClassLocale[],
): { value: LocalizedTextValue; touched: ClassLocale[] } {
  const all: ClassLocale[] = ['en', 'tr'];
  const changed = all.filter((l) => (next[l] ?? '') !== (prev[l] ?? ''));
  const nowTouched = [...touched, ...changed.filter((l) => !touched.includes(l))];
  if (!school) return { value: next, touched: nowTouched };
  const differs = changed.some((l) => (next[l] ?? '').trim() !== (school[l] ?? ''));
  let value = next;
  if (differs) for (const o of all) if (!nowTouched.includes(o) && value[o] && value[o] === school[o]) value = { ...value, [o]: '' };
  return { value, touched: nowTouched };
}

/**
 * Rename a category (S22b, D-176): one field per language of the teacher's classes in this subject;
 * a renamed default shows the school's name and can go back to it. Opened by the category's "Rename"
 * button, below its heading row; `onClose` puts the focus back on that button.
 */
export function CategoryRename({ contextId, category, locales, onClose }: { contextId: string; category: Category; locales: readonly ClassLocale[]; onClose: () => void }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const [name, setName] = useState<LocalizedTextValue>(category.name);
  const [touched, setTouched] = useState<ClassLocale[]>([]);
  // The school's text a default inherits (its current name until the teacher renamed it).
  const school = category.custom ? null : (category.defaultName ?? category.name);
  const edit = (next: LocalizedTextValue) => {
    const r = renameEdit(name, next, school, touched);
    setName(r.value);
    setTouched(r.touched);
  };
  const shown = pickText(category.name, locale);
  const save = (input: { name: typeof name } | { resetName: true }) =>
    void run(() => call(G.updateCategory, { categoryId: category.id, ...(category.custom ? {} : { contextId }), ...input }), { invalidate: [ALL], success: t('goals.toast.renamed') }).then((r) => {
      if (r) onClose();
    });
  const titleId = `rename-${category.id}`;
  // Only the languages shown count: a hidden language's text alone must not enable Save (review fix).
  const filled = locales.some((l) => Boolean(name[l]?.trim()));
  return (
    <section className="cc-stack" aria-labelledby={titleId} data-testid="category-rename">
      <h4 id={titleId} className="cc-h3">
        {t('goals.renameTitle', { name: shown })}
      </h4>
      <p className="cc-muted">
        {t('goals.renameHint')}
        {category.custom ? null : ` ${t('goals.renameDefaultHint')}`}
      </p>
      {category.defaultName ? <p className="cc-muted">{t('goals.schoolName', { name: pickText(category.defaultName, locale) })}</p> : null}
      <LangFields label={t('goals.categoryName')} value={name} onChange={edit} locales={locales} testId="category-rename-fields" autoFocus maxLength={80} />
      <div className="cc-row">
        <Button variant="primary" isDisabled={!filled} onPress={() => save({ name: localized(name.en ?? '', name.tr ?? '') })}>
          {t('common.save')}
        </Button>
        {category.defaultName ? (
          <Button variant="ghost" onPress={() => save({ resetName: true })}>
            <IconUndo />
            {t('goals.useSchoolName')}
          </Button>
        ) : null}
        <Button variant="ghost" onPress={onClose}>
          {t('common.cancel')}
        </Button>
      </div>
    </section>
  );
}

export function LibraryTab({ contextId }: { contextId: string }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const q = useQuery({ queryKey: [...ALL, 'library', contextId], queryFn: () => call(G.goalLibrary, { contextId }) });
  // Categories and ready-made goals are stored per subject and teacher, so they reach all of the
  // teacher's classes in this subject: offer the languages of every one of them (review fix, D-172).
  const locales = useSubjectEditorLocales(contextId);
  const [catEn, setCatEn] = useState('');
  const [catTr, setCatTr] = useState('');
  const [presetCat, setPresetCat] = useState('');
  const [presetEn, setPresetEn] = useState('');
  const [presetTr, setPresetTr] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The category whose Rename button gets the focus back once the rename form has gone from the page. */
  const focusAfterRename = useRef<string | null>(null);
  // The button is not on the page while the form is open, so the focus goes to it after the redraw, not on
  // the next animation frame, which can come first (the same fault as on the student's My goals).
  useLayoutEffect(() => {
    if (renaming !== null || focusAfterRename.current === null) return;
    const id = focusAfterRename.current;
    focusAfterRename.current = null;
    list.current?.querySelector<HTMLButtonElement>(`[data-rename-for="${id}"]`)?.focus();
  }, [renaming]);
  const list = useRef<HTMLUListElement>(null);
  if (!q.data) return <p className="cc-muted">{t('common.loading')}</p>;
  const lib = q.data;
  const opts = { invalidate: [ALL] };
  const liveCats = lib.categories.filter((c) => !c.archived);
  const pc = presetCat || liveCats[0]?.id || '';
  const archivedCount = lib.categories.filter((c) => c.archived).length + lib.presets.filter((p) => p.archived).length + lib.starters.filter((s) => s.archived).length;
  const cats = showArchived ? lib.categories : liveCats;
  // Archive / restore: own items through their own row; defaults hide only for this teacher (D-116).
  // A default the school archived can be restored only by an administrator.
  const archiveButton = (item: { archived: boolean; schoolArchived: boolean }, label: string, act: () => Promise<unknown>) =>
    item.schoolArchived ? (
      <span className="cc-chip">{t('goals.schoolArchived')}</span>
    ) : (
      <Button size="small" variant="ghost" aria-label={`${item.archived ? t('goals.restore') : t('goals.archive')}: ${label}`} onPress={() => void run(act, opts)}>
        {item.archived ? <IconUndo /> : <IconArchive />}
        {item.archived ? t('goals.restore') : t('goals.archive')}
      </Button>
    );
  const closeRename = (id: string) => {
    focusAfterRename.current = id;
    setRenaming(null);
  };
  return (
    <div className="cc-stack" data-testid="goals-library">
      <p className="cc-muted">{t('goals.libraryHint')}</p>
      <Toggle label={t('goals.showArchived', { count: archivedCount })} isSelected={showArchived} onChange={setShowArchived} />
      <ul className="cc-stack" ref={list}>
        {cats.map((c) => {
          const name = pickText(c.name, locale);
          return (
            <li key={c.id} className="cc-card cc-stack" data-testid="library-category">
              <div className="cc-row">
                <h3 className="cc-h2">{name}</h3>
                {c.custom ? <span className="cc-chip">{t('goals.custom')}</span> : <span className="cc-chip">{t('goals.default')}</span>}
                {c.defaultName ? <span className="cc-chip">{t('goals.renamedChip')}</span> : null}
                {c.archived && !c.schoolArchived ? <span className="cc-chip">{t('goals.archived')}</span> : null}
                <span className="cc-push-right cc-row">
                  {renaming === c.id ? null : (
                    <Button size="small" variant="ghost" aria-label={`${t('goals.rename')}: ${name}`} data-rename-for={c.id} onPress={() => setRenaming(c.id)}>
                      <IconPencil />
                      {t('goals.rename')}
                    </Button>
                  )}
                  {archiveButton(c, name, () => call(G.updateCategory, { categoryId: c.id, archived: !c.archived }))}
                </span>
              </div>
              {renaming === c.id ? <CategoryRename contextId={contextId} category={c} locales={locales} onClose={() => closeRename(c.id)} /> : null}
              <ul className="cc-stack">
                {lib.presets
                  .filter((p) => p.categoryId === c.id && (showArchived || !p.archived))
                  .map((p) => {
                    const text = pickText(p.text, locale);
                    return (
                      <li key={p.id} className="cc-row" data-testid="library-preset">
                        <span>{text}</span>
                        {p.archived && !p.schoolArchived ? <span className="cc-chip">{t('goals.archived')}</span> : null}
                        {archiveButton(p, text, () => call(G.updatePreset, { presetId: p.id, archived: !p.archived }))}
                      </li>
                    );
                  })}
              </ul>
            </li>
          );
        })}
      </ul>
      <section className="cc-card cc-stack" aria-labelledby="goals-new-cat">
        <h3 id="goals-new-cat" className="cc-h2">
          {t('goals.newCategory')}
        </h3>
        <LangFields label={t('goals.categoryName')} value={{ en: catEn, tr: catTr }} onChange={(v) => (setCatEn(v.en ?? ''), setCatTr(v.tr ?? ''))} locales={locales} testId="goals-new-category" />
        <div>
          <Button
            isDisabled={!catEn.trim() && !catTr.trim()}
            onPress={() =>
              void run(() => call(G.createCategory, { contextId, name: localized(catEn, catTr) }), opts).then((r) => {
                if (r) {
                  setCatEn('');
                  setCatTr('');
                }
              })
            }
          >
            <IconPlus />
            {t('goals.addCategory')}
          </Button>
        </div>
      </section>
      <section className="cc-card cc-stack" aria-labelledby="goals-new-preset">
        <h3 id="goals-new-preset" className="cc-h2">
          {t('goals.newPreset')}
        </h3>
        <Select label={t('goals.category')} items={liveCats.map((c) => ({ id: c.id, label: pickText(c.name, locale) }))} value={pc} onChange={setPresetCat} />
        <LangFields label={t('goals.presetText')} value={{ en: presetEn, tr: presetTr }} onChange={(v) => (setPresetEn(v.en ?? ''), setPresetTr(v.tr ?? ''))} locales={locales} testId="goals-new-preset" />
        <div>
          <Button
            isDisabled={!pc || (!presetEn.trim() && !presetTr.trim())}
            onPress={() =>
              void run(() => call(G.createPreset, { contextId, categoryId: pc, text: localized(presetEn, presetTr) }), opts).then((r) => {
                if (r) {
                  setPresetEn('');
                  setPresetTr('');
                }
              })
            }
          >
            <IconPlus />
            {t('goals.addPreset')}
          </Button>
        </div>
      </section>
      <TeacherStarters contextId={contextId} locales={locales} starters={lib.starters} categories={lib.categories} showArchived={showArchived} run={(fn) => run(fn, opts)} />
    </div>
  );
}

/** Outcome labels (GOL-3) in the class's languages (S20d, D-172). The module's panel on the class settings page. */
export function GoalsSettingsPanel({ contextId }: { contextId: string }) {
  const { t } = useI18n();
  const run = useRun();
  const q = useQuery({ queryKey: [...ALL, 'settings', contextId], queryFn: () => call(G.goalSettings, { contextId }) });
  const locales = useEditorLocales([contextId]);
  const [draft, setDraft] = useState<Array<{ key: G.GoalOutcome; en: string; tr: string }> | null>(null);
  if (!q.data) return <p className="cc-muted">{t('common.loading')}</p>;
  const list = draft ?? q.data.outcomes.map((o) => ({ key: o.key, en: o.label.en ?? '', tr: o.label.tr ?? '' }));
  const patch = (i: number, p: Partial<(typeof list)[number]>) => setDraft(list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const valid = list.every((o) => o.en.trim() || o.tr.trim());
  return (
    <section className="cc-card cc-stack" aria-labelledby="cc-goals-settings">
      <h2 id="cc-goals-settings" className="cc-h2">
        {t('goals.settingsTitle')}
      </h2>
      <p className="cc-muted">{t('goals.outcomesHint')}</p>
      <ul className="cc-stack">
        {list.map((o, i) => (
          <li key={o.key}>
            <LangFields label={t('goals.outcomeN', { n: i + 1 })} value={{ en: o.en, tr: o.tr }} onChange={(v) => patch(i, { en: v.en ?? '', tr: v.tr ?? '' })} locales={locales} testId="goals-outcome" />
          </li>
        ))}
      </ul>
      <div className="cc-row">
        <Button
          variant="primary"
          isDisabled={!draft || !valid}
          onPress={() =>
            void run(() => call(G.setGoalSettings, { contextId, outcomes: list.map((o) => ({ key: o.key, label: localized(o.en, o.tr) })) }), { success: t('goals.toast.settingsSaved'), invalidate: [ALL] }).then((r) => r && setDraft(null))
          }
        >
          {t('common.save')}
        </Button>
        {draft ? <Button onPress={() => setDraft(null)}>{t('common.cancel')}</Button> : null}
      </div>
    </section>
  );
}

function ClassGoals({ contextId, initialStudentId }: { contextId: string; initialStudentId?: string | undefined }) {
  const [studentId, setStudentId] = useState<string | null>(initialStudentId ?? null);
  return studentId ? <StudentGoals contextId={contextId} studentId={studentId} onBack={() => setStudentId(null)} /> : <Overview contextId={contextId} onOpen={setStudentId} />;
}

/**
 * Goals in the teacher area. Deep link (S14e3, notifications): `?contextId=&studentId=` opens that
 * class+subject and the student's goals.
 */
export function GoalsPage({ search = {} }: { search?: TeacherPageSearch }) {
  const { t, locale } = useI18n();
  const contexts = useQuery({ queryKey: CONTEXTS_KEY, queryFn: () => call(School.myContexts, {}) });
  const list = contexts.data?.contexts ?? [];
  const [picked, setPicked] = useState(search.contextId ?? '');
  const ctx = list.find((c) => c.id === picked) ?? list[0];
  return (
    <main className="cc-page cc-stack" data-testid="goals-page">
      <h1 className="cc-h1">{t('teacher.goals')}</h1>
      <p className="cc-muted">{t('goals.teacherIntro')}</p>
      {contexts.isSuccess && !ctx ? <EmptyState title={t('classroom.noClasses.title')} /> : null}
      {ctx ? (
        <>
          <Select label={t('teacher.chooseClass')} items={list.map((c) => ({ id: c.id, label: `${c.className} · ${pickText(c.subjectName, locale)}` }))} value={ctx.id} onChange={setPicked} />
          {ctx.modules.goals === false ? (
            <OffHint who="you" testId="module-off-hint">
              {t('goals.moduleOff')}
            </OffHint>
          ) : null}
          <Tabs
            key={ctx.id}
            label={t('teacher.goals')}
            items={[
              { id: 'students', label: t('goals.tab.students'), content: <ClassGoals contextId={ctx.id} initialStudentId={ctx.id === search.contextId ? search.studentId : undefined} /> },
              { id: 'library', label: t('goals.tab.library'), content: <LibraryTab contextId={ctx.id} /> },
              { id: 'settings', label: t('goals.tab.settings'), content: <GoalsSettingsPanel contextId={ctx.id} /> },
            ]}
          />
        </>
      ) : null}
    </main>
  );
}
