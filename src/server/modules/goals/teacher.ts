/**
 * Goals in the teacher area (S10: GOL-1..6, ACC-10, RPT-5). Every endpoint is `teacher` access
 * (PIN-gated in classroom mode). A teacher works on the goals of students in a class they teach, in
 * the subject of their own teaching context; writes need the Goals module on and a writable class.
 * Reads keep working when the module is switched off (CFG-2).
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import type * as C from '../../../shared/contracts/goals.ts';
import { OutcomeSet, type Category, type DEFAULT_ITEM_KINDS, type Evidence, type Feedback, type Goal, type GoalLibrary, type Preset, type PrivateNote, type Starter, type StarterKind, type TeacherStudentGoals } from '../../../shared/contracts/goals.ts';
import { fillBlank, hasBlank, normaliseStarter, STARTER_SAMPLE, STARTER_TEXT_KIND } from '../../../shared/text/starters.ts';
import { LARGE_WORDS } from '../../../shared/text/largeWords.ts';
import { checkStudentText, findRiskyWord } from '../../../shared/text/textQuality.ts';
import { initials, normaliseName } from '../../../shared/text/turkish.ts';
import type { LocalizedTextValue } from '../../../shared/contracts/define.ts';
import { tx } from '../../db/client.ts';
import { defaultItemArchives, evidence, files, goalCategoryNames, goalEntries, goalPresets, goals, skillCategories, students, subjects, teacherAssessments, teacherFeedback, teachingContexts, textStarters } from '../../db/schema.ts';
import { emitStudentActivity } from '../../lib/activity.ts';
import { audit } from '../../lib/audit.ts';
import { actorUserId, requireUser, type RequestContext } from '../../lib/context.ts';
import { newId } from '../../lib/crypto.ts';
import { AppError, invalid, notFound } from '../../lib/errors.ts';
import { assertModuleEnabled, getMediaPolicy, isModuleEnabled, mergeModuleConfig } from '../school/modules.ts';
import { assertClassWritable, assertOwnsContext, getClass, type ClassRow, type ContextRow } from '../school/policy.ts';
import { assertMediaAllowed, deleteFileRow, videoMaxBytesFor } from '../files/service.ts';
import { liveClassIdsOf, rosterRows } from '../students/service.ts';
import { evidenceDtos, evidenceOf, feedbackDtos, feedbackOf, goalDto, goalDtos, goalsOf, type GoalRow } from './dto.ts';
import { categoryDto, categoryName, categoryNamesOf, defaultLibrary, getCategory, getPreset, hiddenDefaultsOf, inScope, libraryFor, NOTHING_HIDDEN, outcomesOf, presetDto, type CategoryRow, type HiddenDefaults } from './library.ts';
import { getStarter, starterDto } from './starters.ts';
import { limitsOf, wordListsFor } from '../textChecks/service.ts';
import { addPrivateNote, deletePrivateNote, myPrivateNotes } from './private.ts';

type In<T extends { input: z.ZodType }> = z.infer<T['input']>;

interface TeacherScope {
  context: ContextRow;
  cls: ClassRow;
}

const cleanText = (t: LocalizedTextValue): LocalizedTextValue => ({
  ...(t.en?.trim() ? { en: normaliseName(t.en) } : {}),
  ...(t.tr?.trim() ? { tr: normaliseName(t.tr) } : {}),
});

function scopeOf(ctx: RequestContext, contextId: string): TeacherScope {
  const context = assertOwnsContext(ctx, contextId);
  return { context, cls: getClass(ctx.db, context.classId) };
}

/** Writes need the module on (CFG-1) and a writable class and year (DAT-1). */
function assertWritable(ctx: RequestContext, s: TeacherScope): void {
  assertModuleEnabled(ctx.db, s.context.id, 'goals');
  assertClassWritable(ctx.db, s.cls);
}

function assertStudentInClass(ctx: RequestContext, s: TeacherScope, studentId: string) {
  const st = ctx.db.select().from(students).where(eq(students.id, studentId)).get();
  if (!st || !liveClassIdsOf(ctx, studentId).includes(s.cls.id)) throw notFound('Student');
  return st;
}

/** The goal and the teacher's own context for its subject in one of the student's classes (ACC-10); 404 otherwise. */
function goalForTeacher(ctx: RequestContext, goalId: string): { goal: GoalRow } & TeacherScope {
  const goal = ctx.db.select().from(goals).where(eq(goals.id, goalId)).get();
  if (!goal || goal.deletedAt !== null) throw notFound('Goal');
  const classIds = liveClassIdsOf(ctx, goal.studentId);
  const context = classIds.length
    ? ctx.db
        .select()
        .from(teachingContexts)
        .where(and(eq(teachingContexts.teacherId, requireUser(ctx).id), eq(teachingContexts.subjectId, goal.subjectId), inArray(teachingContexts.classId, classIds), isNull(teachingContexts.endedAt)))
        .get()
    : undefined;
  if (!context) throw notFound('Goal');
  return { goal, context, cls: getClass(ctx.db, context.classId) };
}

/**
 * The signed-in teacher's active context for this subject in one of the student's classes (ACC-10),
 * or the same 404 as a missing record: a teacher who no longer teaches the student cannot change
 * what they wrote about them.
 */
function scopeForStudent(ctx: RequestContext, studentId: string, subjectId: string, what: string): TeacherScope {
  const classIds = liveClassIdsOf(ctx, studentId);
  const context = classIds.length
    ? ctx.db
        .select()
        .from(teachingContexts)
        .where(and(eq(teachingContexts.teacherId, requireUser(ctx).id), eq(teachingContexts.subjectId, subjectId), inArray(teachingContexts.classId, classIds), isNull(teachingContexts.endedAt)))
        .get()
    : undefined;
  if (!context) throw notFound(what);
  return { context, cls: getClass(ctx.db, context.classId) };
}

/**
 * Library entries (own categories and presets) belong to a subject, not to one class: changing them
 * needs at least one active context of the teacher in that subject whose class and year are writable
 * (DAT-1). Otherwise the archived-class answer of the first context, or 404 when none is left.
 */
function assertLibraryWritable(ctx: RequestContext, subjectId: string | null, what: string): void {
  const contexts = subjectId
    ? ctx.db
        .select()
        .from(teachingContexts)
        .where(and(eq(teachingContexts.teacherId, requireUser(ctx).id), eq(teachingContexts.subjectId, subjectId), isNull(teachingContexts.endedAt)))
        .all()
    : [];
  if (!contexts.length) throw notFound(what);
  let first: unknown = null;
  for (const c of contexts) {
    try {
      assertClassWritable(ctx.db, getClass(ctx.db, c.classId));
      return;
    } catch (e) {
      first ??= e;
    }
  }
  throw first;
}

function teacherIdsOf(s: TeacherScope): string[] {
  return [s.context.teacherId];
}

// ---------------------------------------------------------------- reads
export function overview(ctx: RequestContext, contextId: string) {
  const s = scopeOf(ctx, contextId);
  const subject = ctx.db.select().from(subjects).where(eq(subjects.id, s.context.subjectId)).get();
  const roster = rosterRows(ctx, s.cls).map((r) => r.student);
  const ids = roster.map((r) => r.id);
  const goalRows = ids.length ? ctx.db.select().from(goals).where(and(inArray(goals.studentId, ids), eq(goals.subjectId, s.context.subjectId), isNull(goals.deletedAt))).all() : [];
  const goalIds = goalRows.map((g) => g.id);
  const entries = goalIds.length ? ctx.db.select().from(goalEntries).where(and(inArray(goalEntries.goalId, goalIds), isNull(goalEntries.deletedAt))).all() : [];
  const ev = ids.length ? ctx.db.select().from(evidence).where(and(inArray(evidence.studentId, ids), eq(evidence.subjectId, s.context.subjectId), isNull(evidence.deletedAt))).all() : [];
  const goalOwner = new Map(goalRows.map((g) => [g.id, g.studentId]));
  return {
    contextId: s.context.id,
    className: s.cls.name,
    subjectName: subject?.name ?? {},
    enabled: isModuleEnabled(ctx.db, s.context.id, 'goals'),
    students: roster.map((st) => {
      const mine = goalRows.filter((g) => g.studentId === st.id);
      const myEntries = entries.filter((e) => goalOwner.get(e.goalId) === st.id);
      const myEvidence = ev.filter((e) => e.studentId === st.id);
      const self = myEntries.filter((e) => e.kind === 'self_assessment' && e.confidence !== null).sort((a, b) => b.createdAt - a.createdAt)[0];
      const times = [...mine.map((g) => g.updatedAt), ...myEntries.map((e) => e.updatedAt), ...myEvidence.map((e) => e.updatedAt)];
      return {
        id: st.id,
        fullName: st.fullName,
        initials: initials(st.fullName),
        avatarHue: st.avatarHue,
        activeGoals: mine.filter((g) => g.status === 'active').length,
        achievedGoals: mine.filter((g) => g.status === 'achieved').length,
        evidence: myEvidence.length,
        lastConfidence: self?.confidence ?? null,
        lastActivityAt: times.length ? Math.max(...times) : null,
      };
    }),
  };
}

export function studentDetail(ctx: RequestContext, contextId: string, studentId: string): TeacherStudentGoals {
  const s = scopeOf(ctx, contextId);
  const st = assertStudentInClass(ctx, s, studentId);
  const subjectId = s.context.subjectId;
  const media = getMediaPolicy(ctx.db);
  return {
    student: { id: st.id, fullName: st.fullName, initials: initials(st.fullName), avatarHue: st.avatarHue },
    subjectId,
    goals: goalDtos(ctx.db, goalsOf(ctx.db, studentId, subjectId)),
    evidence: evidenceDtos(ctx.db, evidenceOf(ctx.db, studentId, subjectId)),
    feedback: feedbackDtos(ctx.db, feedbackOf(ctx.db, studentId, subjectId)),
    privateNotes: myPrivateNotes(ctx.db, requireUser(ctx).id, studentId, subjectId),
    library: libraryFor(ctx.db, s.context.id, subjectId, teacherIdsOf(s), true),
    media: { photos: media.evidencePhotos, audio: media.evidenceAudio, documents: media.evidenceDocuments, video: media.evidenceVideo, videoMaxBytes: videoMaxBytesFor(ctx, studentId) },
  };
}

export function library(ctx: RequestContext, contextId: string): GoalLibrary {
  const s = scopeOf(ctx, contextId);
  return libraryFor(ctx.db, s.context.id, s.context.subjectId, teacherIdsOf(s), true);
}

// ---------------------------------------------------------------- goals
export function createGoal(ctx: RequestContext, input: In<typeof C.teacherCreateGoal>): Goal {
  return tx(ctx.db, () => {
    const s = scopeOf(ctx, input.contextId);
    assertWritable(ctx, s);
    assertStudentInClass(ctx, s, input.studentId);
    const subjectId = s.context.subjectId;
    const preset = input.presetId ? getPreset(ctx.db, input.presetId) : undefined;
    if (input.presetId && (!preset || !inScope(preset, subjectId, teacherIdsOf(s)))) throw notFound('Preset goal');
    const category = getCategory(ctx.db, preset?.categoryId ?? input.categoryId);
    if (!category || !inScope(category, subjectId, teacherIdsOf(s))) throw notFound('Category');
    const text = input.text ?? (preset ? (preset.text.en ?? preset.text.tr ?? '') : '');
    if (!text.trim()) throw invalid('Write the goal or choose a preset goal', { reason: 'GOAL_TEXT_REQUIRED' });
    const now = ctx.now();
    const row: GoalRow = {
      id: newId(),
      studentId: input.studentId,
      subjectId,
      contextId: s.context.id,
      categoryId: category.id,
      authorType: 'teacher',
      authorId: requireUser(ctx).id,
      presetId: preset?.id ?? null,
      text: text.trim(),
      practiceChoicesJson: input.practiceChoices ?? [],
      reviewOn: input.reviewOn ?? null,
      status: 'active',
      // The name the class sees (a default the teacher renamed, D-176) is the one remembered (DAT-6).
      labelSnapshot: { category: categoryName(category, categoryNamesOf(ctx.db, s.context.teacherId, subjectId)), ...(preset && !input.text ? { preset: preset.text } : {}) },
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      hiddenAt: null,
      hiddenBy: null,
      achievedAt: null,
      pinnedAt: null,
      pinnedBy: null,
    };
    ctx.db.insert(goals).values(row).run();
    audit(ctx.db, ctx.actor, { action: 'goal.create', entity: 'goal', entityId: row.id, after: { studentId: row.studentId, subjectId, categoryId: row.categoryId, presetId: row.presetId, reviewOn: row.reviewOn } }, now);
    emitStudentActivity(ctx, { source: 'goals', studentIds: [row.studentId], subjectId });
    return goalDto(ctx.db, row);
  });
}

export function updateGoal(ctx: RequestContext, input: In<typeof C.teacherUpdateGoal>): Goal {
  return tx(ctx.db, () => {
    const { goal, ...s } = goalForTeacher(ctx, input.goalId);
    assertWritable(ctx, s);
    // A student's own words stay theirs (GOL-5): teachers change status, review date and category only.
    if ((input.text !== undefined || input.practiceChoices !== undefined) && goal.authorType !== 'teacher') {
      throw new AppError('FORBIDDEN', 'The student wrote this goal; only they can change its words', { reason: 'STUDENT_CONTRIBUTION' });
    }
    const patch: Partial<GoalRow> = { updatedAt: ctx.now() };
    if (input.text !== undefined) {
      patch.text = input.text;
      patch.labelSnapshot = { category: goal.labelSnapshot.category };
    }
    if (input.practiceChoices !== undefined) patch.practiceChoicesJson = input.practiceChoices;
    if (input.reviewOn !== undefined) patch.reviewOn = input.reviewOn;
    if (input.status !== undefined) {
      patch.status = input.status;
      // When the goal became achieved (the achievement rules use it, not updatedAt, so later edits never re-date it).
      if (input.status !== goal.status) patch.achievedAt = input.status === 'achieved' ? ctx.now() : null;
      // A goal that is no longer open is no longer pinned (S49, D-298): reopened later, it does not take home over again.
      if (input.status !== 'active') Object.assign(patch, { pinnedAt: null, pinnedBy: null });
    }
    if (input.categoryId !== undefined && input.categoryId !== goal.categoryId) {
      const cat = getCategory(ctx.db, input.categoryId);
      if (!cat || !inScope(cat, goal.subjectId, teacherIdsOf(s))) throw notFound('Category');
      patch.categoryId = cat.id;
      patch.labelSnapshot = { ...(patch.labelSnapshot ?? goal.labelSnapshot), category: categoryName(cat, categoryNamesOf(ctx.db, s.context.teacherId, goal.subjectId)) };
    }
    ctx.db.update(goals).set(patch).where(eq(goals.id, goal.id)).run();
    audit(ctx.db, ctx.actor, { action: 'goal.update', entity: 'goal', entityId: goal.id, before: { status: goal.status, reviewOn: goal.reviewOn, categoryId: goal.categoryId }, after: { status: patch.status, reviewOn: patch.reviewOn, categoryId: patch.categoryId, textChanged: input.text !== undefined, ...(goal.pinnedAt !== null && patch.pinnedAt === null ? { unpinned: true } : {}) } }, ctx.now());
    emitStudentActivity(ctx, { source: 'goals', studentIds: [goal.studentId], subjectId: goal.subjectId });
    return goalDto(ctx.db, ctx.db.select().from(goals).where(eq(goals.id, goal.id)).get()!);
  });
}

/**
 * Pin one goal of a student to their page's home, or unpin (S47, D-265). The goal must be the student's,
 * in this class+subject's subject, open and not hidden; pinning clears any other pin of the student in
 * that subject in the same transaction, so there is at most one.
 */
export function pinGoal(ctx: RequestContext, input: In<typeof C.teacherPinGoal>): { goalId: string | null } {
  return tx(ctx.db, () => {
    const s = scopeOf(ctx, input.contextId);
    assertWritable(ctx, s);
    assertStudentInClass(ctx, s, input.studentId);
    const subjectId = s.context.subjectId;
    const pinned = goalsOf(ctx.db, input.studentId, subjectId).filter((g) => g.pinnedAt !== null);
    if (input.goalId !== null) {
      const g = ctx.db.select().from(goals).where(eq(goals.id, input.goalId)).get();
      if (!g || g.deletedAt !== null || g.studentId !== input.studentId || g.subjectId !== subjectId) throw notFound('Goal');
      if (g.status !== 'active' || g.hiddenAt !== null) throw new AppError('CONFLICT', 'Only an open goal the child can see can be pinned', { reason: 'GOAL_NOT_PINNABLE' });
    }
    const now = ctx.now();
    for (const g of pinned) {
      if (g.id === input.goalId) continue;
      ctx.db.update(goals).set({ pinnedAt: null, pinnedBy: null }).where(eq(goals.id, g.id)).run();
      audit(ctx.db, ctx.actor, { action: 'goal.unpin', entity: 'goal', entityId: g.id, after: { studentId: input.studentId, subjectId } }, now);
    }
    if (input.goalId !== null && !pinned.some((g) => g.id === input.goalId)) {
      ctx.db.update(goals).set({ pinnedAt: now, pinnedBy: actorUserId(ctx.actor) }).where(eq(goals.id, input.goalId)).run();
      audit(ctx.db, ctx.actor, { action: 'goal.pin', entity: 'goal', entityId: input.goalId, after: { studentId: input.studentId, subjectId } }, now);
    }
    emitStudentActivity(ctx, { source: 'goals', studentIds: [input.studentId], subjectId });
    return { goalId: input.goalId };
  });
}

export function addProgress(ctx: RequestContext, input: In<typeof C.teacherAddProgress>): Goal {
  return tx(ctx.db, () => {
    const { goal, ...s } = goalForTeacher(ctx, input.goalId);
    assertWritable(ctx, s);
    const now = ctx.now();
    const id = newId();
    ctx.db.insert(goalEntries).values({ id, goalId: goal.id, authorType: 'teacher', authorId: requireUser(ctx).id, kind: 'progress', body: input.body, confidence: null, createdAt: now, updatedAt: now, deletedAt: null }).run();
    ctx.db.update(goals).set({ updatedAt: now }).where(eq(goals.id, goal.id)).run();
    audit(ctx.db, ctx.actor, { action: 'goal_entry.create', entity: 'goal_entry', entityId: id, after: { goalId: goal.id, kind: 'progress' } }, now);
    return goalDto(ctx.db, ctx.db.select().from(goals).where(eq(goals.id, goal.id)).get()!);
  });
}

/** Teacher outcome (GOL-3): a new row each time, so the history of outcomes is kept. */
export function assess(ctx: RequestContext, input: In<typeof C.teacherAssessGoal>): Goal {
  return tx(ctx.db, () => {
    const { goal, ...s } = goalForTeacher(ctx, input.goalId);
    assertWritable(ctx, s);
    const now = ctx.now();
    const id = newId();
    ctx.db.insert(teacherAssessments).values({ id, goalId: goal.id, teacherId: requireUser(ctx).id, outcome: input.outcome, createdAt: now }).run();
    audit(ctx.db, ctx.actor, { action: 'goal.assess', entity: 'goal', entityId: goal.id, after: { outcome: input.outcome } }, now);
    return goalDto(ctx.db, goal);
  });
}

// ---------------------------------------------------------------- feedback and private notes (GOL-6)
export function addFeedback(ctx: RequestContext, input: In<typeof C.teacherAddFeedback>): Feedback {
  return tx(ctx.db, () => {
    const s = scopeOf(ctx, input.contextId);
    assertWritable(ctx, s);
    assertStudentInClass(ctx, s, input.studentId);
    if (input.goalId) {
      const g = ctx.db.select().from(goals).where(eq(goals.id, input.goalId)).get();
      if (!g || g.deletedAt !== null || g.studentId !== input.studentId || g.subjectId !== s.context.subjectId) throw notFound('Goal');
    }
    const now = ctx.now();
    const row = { id: newId(), studentId: input.studentId, subjectId: s.context.subjectId, goalId: input.goalId ?? null, teacherId: requireUser(ctx).id, body: input.body, createdAt: now, updatedAt: now, deletedAt: null, hiddenAt: null, hiddenBy: null };
    ctx.db.insert(teacherFeedback).values(row).run();
    audit(ctx.db, ctx.actor, { action: 'feedback.create', entity: 'teacher_feedback', entityId: row.id, after: { studentId: row.studentId, goalId: row.goalId } }, now);
    return feedbackDtos(ctx.db, [row])[0]!;
  });
}

export function deleteFeedback(ctx: RequestContext, feedbackId: string): void {
  tx(ctx.db, () => {
    const f = ctx.db.select().from(teacherFeedback).where(eq(teacherFeedback.id, feedbackId)).get();
    if (!f || f.deletedAt !== null || f.teacherId !== requireUser(ctx).id) throw notFound('Feedback');
    // Like every write: the teacher still teaches the student here, module on, class and year writable.
    assertWritable(ctx, scopeForStudent(ctx, f.studentId, f.subjectId, 'Feedback'));
    ctx.db.update(teacherFeedback).set({ deletedAt: ctx.now(), updatedAt: ctx.now() }).where(eq(teacherFeedback.id, f.id)).run();
    audit(ctx.db, ctx.actor, { action: 'feedback.delete', entity: 'teacher_feedback', entityId: f.id, before: { studentId: f.studentId, goalId: f.goalId } }, ctx.now());
  });
}

export function privateNote(ctx: RequestContext, input: In<typeof C.teacherAddPrivateNote>): PrivateNote {
  return tx(ctx.db, () => {
    const s = scopeOf(ctx, input.contextId);
    assertClassWritable(ctx.db, s.cls);
    assertStudentInClass(ctx, s, input.studentId);
    return addPrivateNote(ctx, input.studentId, s.context.subjectId, input.body);
  });
}

/** The author deletes their note while they still teach the student and the class and year are writable (DAT-1). */
export const removePrivateNote = (ctx: RequestContext, noteId: string) =>
  deletePrivateNote(ctx, noteId, (n) => assertClassWritable(ctx.db, scopeForStudent(ctx, n.studentId, n.subjectId, 'Note').cls));

// ---------------------------------------------------------------- categories, presets, outcome labels (GOL-1)
export function createCategory(ctx: RequestContext, input: In<typeof C.createCategory>): Category {
  return tx(ctx.db, () => {
    const s = scopeOf(ctx, input.contextId);
    assertClassWritable(ctx.db, s.cls);
    const now = ctx.now();
    const row = { id: newId(), subjectId: s.context.subjectId, name: cleanText(input.name), icon: input.icon ?? null, sortOrder: 1000, createdBy: requireUser(ctx).id, archivedAt: null, createdAt: now, updatedAt: now };
    ctx.db.insert(skillCategories).values(row).run();
    audit(ctx.db, ctx.actor, { action: 'goal_category.create', entity: 'skill_category', entityId: row.id, after: { name: row.name, subjectId: row.subjectId } }, now);
    return categoryDto(row);
  });
}

/**
 * A teacher archives or restores a DEFAULT category or preset for their own classes only (S13b2,
 * D-116): a row in `default_item_archives`; the default itself and other teachers are unaffected.
 * Default presets (and a default category's icon) cannot be changed by teachers; a default category's
 * name can, for their own classes (`renameDefaultCategory`, D-176). Returns the viewer's state of the item.
 */
function setDefaultHidden(ctx: RequestContext, kind: (typeof DEFAULT_ITEM_KINDS)[number], itemId: string, archived: boolean | undefined, renamed: boolean): HiddenDefaults {
  const userId = requireUser(ctx).id;
  if (renamed) throw new AppError('FORBIDDEN', 'Default items belong to the school and cannot be changed', { reason: 'DEFAULT_ITEM_READ_ONLY' });
  if (archived !== undefined) {
    const where = and(eq(defaultItemArchives.userId, userId), eq(defaultItemArchives.kind, kind), eq(defaultItemArchives.itemId, itemId));
    const had = Boolean(ctx.db.select().from(defaultItemArchives).where(where).get());
    if (archived && !had) ctx.db.insert(defaultItemArchives).values({ userId, kind, itemId, archivedAt: ctx.now() }).run();
    if (!archived && had) ctx.db.delete(defaultItemArchives).where(where).run();
    if (archived !== had) {
      audit(ctx.db, ctx.actor, { action: archived ? 'goal_default.hide' : 'goal_default.show', entity: DEFAULT_ENTITY[kind], entityId: itemId, after: { scope: 'teacher' } }, ctx.now());
    }
  }
  return hiddenDefaultsOf(ctx.db, [userId]);
}

/** The audit record type of each kind of default item. */
const DEFAULT_ENTITY = { category: 'skill_category', preset: 'goal_preset', starter: 'text_starter' } as const satisfies Record<(typeof DEFAULT_ITEM_KINDS)[number], string>;

const sameText = (a: LocalizedTextValue, b: LocalizedTextValue) => (a.en ?? '') === (b.en ?? '') && (a.tr ?? '') === (b.tr ?? '');

/**
 * A teacher's own name for a DEFAULT category in the subject of one of their class+subjects (S22b,
 * D-176): a `goal_category_names` row, so the default row, its id and other teachers are unaffected
 * and goals, lesson topics and reports keep grouping by the id. Needs a writable class and year
 * (DAT-1); audited. A name equal to the default's, or `resetName`, removes the row.
 */
function renameDefaultCategory(ctx: RequestContext, c: CategoryRow, input: In<typeof C.updateCategory>): void {
  if (!input.contextId) throw invalid('Say which class+subject the new name is for', { reason: 'CONTEXT_REQUIRED' });
  const s = scopeOf(ctx, input.contextId);
  assertClassWritable(ctx.db, s.cls);
  const userId = requireUser(ctx).id;
  const subjectId = s.context.subjectId;
  const where = and(eq(goalCategoryNames.userId, userId), eq(goalCategoryNames.subjectId, subjectId), eq(goalCategoryNames.categoryId, c.id));
  const before = ctx.db.select().from(goalCategoryNames).where(where).get();
  const name = input.resetName ? null : cleanText(input.name!);
  const next = name && !sameText(name, c.name) ? name : null;
  if (next ? before && sameText(before.name, next) : !before) return;
  if (next) {
    ctx.db
      .insert(goalCategoryNames)
      .values({ userId, subjectId, categoryId: c.id, name: next, updatedAt: ctx.now() })
      .onConflictDoUpdate({ target: [goalCategoryNames.userId, goalCategoryNames.subjectId, goalCategoryNames.categoryId], set: { name: next, updatedAt: ctx.now() } })
      .run();
  } else ctx.db.delete(goalCategoryNames).where(where).run();
  audit(ctx.db, ctx.actor, { action: 'goal_category.rename', entity: 'skill_category', entityId: c.id, before: { name: before?.name ?? c.name }, after: { name: next ?? c.name, subjectId, scope: 'teacher', default: next === null } }, ctx.now());
}

export function updateCategory(ctx: RequestContext, input: In<typeof C.updateCategory>): Category {
  return tx(ctx.db, () => {
    const c = getCategory(ctx.db, input.categoryId);
    if (c && c.createdBy === null) {
      const renaming = Boolean(input.name) || input.resetName === true;
      // Checked before anything changes: a default's icon stays the school's.
      if (input.icon !== undefined) setDefaultHidden(ctx, 'category', c.id, undefined, true);
      if (renaming) renameDefaultCategory(ctx, c, input);
      const hidden = setDefaultHidden(ctx, 'category', c.id, input.archived, false);
      const subjectId = input.contextId ? scopeOf(ctx, input.contextId).context.subjectId : null;
      return categoryDto(c, hidden, subjectId ? categoryNamesOf(ctx.db, requireUser(ctx).id, subjectId) : undefined);
    }
    // Custom categories: teachers edit only their own.
    if (!c || c.createdBy !== requireUser(ctx).id) throw notFound('Category');
    assertLibraryWritable(ctx, c.subjectId, 'Category');
    const patch: Partial<typeof skillCategories.$inferInsert> = { updatedAt: ctx.now() };
    if (input.name) patch.name = cleanText(input.name);
    if (input.resetName) throw invalid('Only a default category has a default name', { reason: 'NOT_A_DEFAULT' });
    if (input.icon !== undefined) patch.icon = input.icon;
    if (input.archived !== undefined) patch.archivedAt = input.archived ? ctx.now() : null;
    ctx.db.update(skillCategories).set(patch).where(eq(skillCategories.id, c.id)).run();
    audit(ctx.db, ctx.actor, { action: 'goal_category.update', entity: 'skill_category', entityId: c.id, before: { name: c.name, archived: c.archivedAt !== null }, after: { name: patch.name, archived: input.archived } }, ctx.now());
    return categoryDto(getCategory(ctx.db, c.id)!);
  });
}

export function createPreset(ctx: RequestContext, input: In<typeof C.createPreset>): Preset {
  return tx(ctx.db, () => {
    const s = scopeOf(ctx, input.contextId);
    assertClassWritable(ctx.db, s.cls);
    const cat = getCategory(ctx.db, input.categoryId);
    if (!cat || !inScope(cat, s.context.subjectId, teacherIdsOf(s))) throw notFound('Category');
    const now = ctx.now();
    const row = { id: newId(), categoryId: cat.id, subjectId: s.context.subjectId, text: cleanText(input.text), createdBy: requireUser(ctx).id, archivedAt: null, createdAt: now, updatedAt: now };
    ctx.db.insert(goalPresets).values(row).run();
    audit(ctx.db, ctx.actor, { action: 'goal_preset.create', entity: 'goal_preset', entityId: row.id, after: { categoryId: cat.id, subjectId: row.subjectId } }, now);
    return presetDto(row);
  });
}

export function updatePreset(ctx: RequestContext, input: In<typeof C.updatePreset>): Preset {
  return tx(ctx.db, () => {
    const p = getPreset(ctx.db, input.presetId);
    if (p && p.createdBy === null) return presetDto(p, setDefaultHidden(ctx, 'preset', p.id, input.archived, Boolean(input.text)));
    if (!p || p.createdBy !== requireUser(ctx).id) throw notFound('Preset goal');
    assertLibraryWritable(ctx, p.subjectId, 'Preset goal');
    const patch: Partial<typeof goalPresets.$inferInsert> = { updatedAt: ctx.now() };
    if (input.text) patch.text = cleanText(input.text);
    if (input.archived !== undefined) patch.archivedAt = input.archived ? ctx.now() : null;
    ctx.db.update(goalPresets).set(patch).where(eq(goalPresets.id, p.id)).run();
    audit(ctx.db, ctx.actor, { action: 'goal_preset.update', entity: 'goal_preset', entityId: p.id, after: { textChanged: Boolean(input.text), archived: input.archived } }, ctx.now());
    return presetDto(getPreset(ctx.db, p.id)!);
  });
}

// ---------------------------------------------------------------- sentence starters (S14d, D-152)
/**
 * A teacher's starter text, per language: stored with every blank written `___`; it needs a blank, no
 * risky word, and must pass the student text checks once a sample word fills the blank (a starter is
 * meant to be lengthened, so "too short" alone is accepted). Returns the cleaned text.
 */
function cleanStarterText(ctx: RequestContext, kind: StarterKind, text: LocalizedTextValue): LocalizedTextValue {
  const lists = wordListsFor(ctx.db, [requireUser(ctx).id]);
  const out: LocalizedTextValue = {};
  for (const lang of ['en', 'tr'] as const) {
    const raw = text[lang]?.trim();
    if (!raw) continue;
    const t = normaliseStarter(raw);
    if (!hasBlank(t)) throw invalid('Put ___ where the student writes', { reason: 'STARTER_NEEDS_BLANK', lang });
    const res = findRiskyWord(t, lists) ? ({ ok: false, reason: 'BLOCKED_WORD' } as const) : checkStudentText(fillBlank(t, STARTER_SAMPLE[lang]), STARTER_TEXT_KIND[kind], { limits: limitsOf(ctx.db), lists, words: LARGE_WORDS });
    if (!res.ok && res.reason !== 'TOO_SHORT') throw invalid('Students could not use this starter', { reason: 'STARTER_INVALID', textReason: res.reason, lang });
    out[lang] = t;
  }
  return out;
}

export function createStarter(ctx: RequestContext, input: In<typeof C.createStarter>): Starter {
  return tx(ctx.db, () => {
    const s = scopeOf(ctx, input.contextId);
    assertClassWritable(ctx.db, s.cls);
    let categoryId: string | null = null;
    if (input.categoryId) {
      const cat = getCategory(ctx.db, input.categoryId);
      if (!cat || !inScope(cat, s.context.subjectId, teacherIdsOf(s))) throw notFound('Category');
      categoryId = cat.id;
    }
    const now = ctx.now();
    const row = { id: newId(), kind: input.kind, subjectId: s.context.subjectId, categoryId, text: cleanStarterText(ctx, input.kind, input.text), sortOrder: 1000, createdBy: requireUser(ctx).id, archivedAt: null, createdAt: now, updatedAt: now };
    ctx.db.insert(textStarters).values(row).run();
    audit(ctx.db, ctx.actor, { action: 'text_starter.create', entity: 'text_starter', entityId: row.id, after: { kind: row.kind, subjectId: row.subjectId, categoryId } }, now);
    return starterDto(row, NOTHING_HIDDEN);
  });
}

export function updateStarter(ctx: RequestContext, input: In<typeof C.updateStarter>): Starter {
  return tx(ctx.db, () => {
    const st = getStarter(ctx.db, input.starterId);
    if (st && st.createdBy === null) return starterDto(st, setDefaultHidden(ctx, 'starter', st.id, input.archived, Boolean(input.text)));
    if (!st || st.createdBy !== requireUser(ctx).id) throw notFound('Starter');
    assertLibraryWritable(ctx, st.subjectId, 'Starter');
    const patch: Partial<typeof textStarters.$inferInsert> = { updatedAt: ctx.now() };
    if (input.text) patch.text = cleanStarterText(ctx, st.kind, input.text);
    if (input.archived !== undefined) patch.archivedAt = input.archived ? ctx.now() : null;
    ctx.db.update(textStarters).set(patch).where(eq(textStarters.id, st.id)).run();
    audit(ctx.db, ctx.actor, { action: 'text_starter.update', entity: 'text_starter', entityId: st.id, after: { textChanged: Boolean(input.text), archived: input.archived } }, ctx.now());
    return starterDto(getStarter(ctx.db, st.id)!, NOTHING_HIDDEN);
  });
}

export function getSettings(ctx: RequestContext, contextId: string) {
  const s = scopeOf(ctx, contextId);
  return { outcomes: outcomesOf(ctx.db, s.context.id) };
}

export function setSettings(ctx: RequestContext, input: In<typeof C.setGoalSettings>) {
  return tx(ctx.db, () => {
    const s = scopeOf(ctx, input.contextId);
    assertClassWritable(ctx.db, s.cls);
    const outcomes = input.outcomes.map((o) => ({ key: o.key, label: cleanText(o.label) }));
    const ok = OutcomeSet.safeParse(outcomes);
    if (!ok.success) throw new AppError('VALIDATION', 'Every outcome needs a label', { reason: 'INVALID_OUTCOMES' });
    const before = outcomesOf(ctx.db, s.context.id);
    mergeModuleConfig(ctx.db, s.context.id, 'goals', { outcomes: ok.data }, requireUser(ctx).id, ctx.now());
    audit(ctx.db, ctx.actor, { action: 'goals.settings', entity: 'teaching_context', entityId: s.context.id, before: { outcomes: before }, after: { outcomes: ok.data } }, ctx.now());
    return { outcomes: outcomesOf(ctx.db, s.context.id) };
  });
}

// ---------------------------------------------------------------- evidence by the teacher (S13b2, D-119)
/**
 * Evidence for a student from the teacher Goals page: text, a safe link, or a file the teacher
 * uploaded for this student (`uploadFile` with the student as owner). The media flags are checked
 * again here (an admin may have switched photos or audio off since the upload, D-014).
 */
/**
 * S20b (D-170): an evidence upload from the teacher Goals page names its class+subject; the same
 * checks as `addEvidence` run before the file is stored (owns the context, Goals module on, class
 * and year writable, the student in the class today).
 */
export function assertEvidenceUploadScope(ctx: RequestContext, contextId: string, studentId: string): void {
  const s = scopeOf(ctx, contextId);
  assertWritable(ctx, s);
  assertStudentInClass(ctx, s, studentId);
}

/** True when the file is some student's current profile photo (never attachable or deletable as evidence). */
function isStudentPhotoFile(ctx: RequestContext, fileId: string): boolean {
  return ctx.db.select({ id: students.id }).from(students).where(eq(students.photoFileId, fileId)).get() !== undefined;
}

export function addEvidence(ctx: RequestContext, input: In<typeof C.teacherAddEvidence>): Evidence {
  return tx(ctx.db, () => {
    const s = scopeOf(ctx, input.contextId);
    assertWritable(ctx, s);
    assertStudentInClass(ctx, s, input.studentId);
    const subjectId = s.context.subjectId;
    if (input.goalId) {
      const g = ctx.db.select().from(goals).where(eq(goals.id, input.goalId)).get();
      if (!g || g.deletedAt !== null || g.studentId !== input.studentId || g.subjectId !== subjectId) throw notFound('Goal');
    }
    const body = input.body?.trim() || null;
    let url: string | null = null;
    let fileId: string | null = null;
    if (input.kind === 'text') {
      if (!body) throw invalid('Write something first', { reason: 'EVIDENCE_TEXT_REQUIRED' });
    } else if (input.kind === 'link') {
      if (!input.url) throw invalid('Add the web address', { reason: 'EVIDENCE_URL_REQUIRED' });
      url = new URL(input.url).href;
    } else {
      if (!input.fileId) throw invalid('Upload the file first', { reason: 'EVIDENCE_FILE_REQUIRED' });
      const f = ctx.db.select().from(files).where(eq(files.id, input.fileId)).get();
      const me = requireUser(ctx).id;
      if (!f || f.deletedAt !== null || f.ownerStudentId !== input.studentId || f.uploadedByType !== 'user' || f.uploadedById !== me) throw notFound('File');
      // A student's consent-gated profile photo is never evidence (STU-8): it would become visible to the student
      // and deleting the evidence would delete the photo.
      if (isStudentPhotoFile(ctx, f.id)) throw notFound('File');
      const okKind = input.kind === 'audio' ? f.kind === 'audio' : f.kind === 'document' || f.kind === 'image' || f.kind === 'video';
      if (!okKind) throw invalid('This file does not match the kind of evidence', { reason: 'EVIDENCE_FILE_KIND' });
      assertMediaAllowed(ctx.db, f.kind, 'evidence');
      fileId = f.id;
    }
    const now = ctx.now();
    const row = { id: newId(), studentId: input.studentId, subjectId, goalId: input.goalId ?? null, kind: input.kind, body, url, fileId, authorType: 'teacher' as const, authorId: requireUser(ctx).id, createdAt: now, updatedAt: now, deletedAt: null, hiddenAt: null, hiddenBy: null };
    ctx.db.insert(evidence).values(row).run();
    audit(ctx.db, ctx.actor, { action: 'evidence.create', entity: 'evidence', entityId: row.id, after: { studentId: row.studentId, subjectId, goalId: row.goalId, kind: row.kind, fileId } }, now);
    emitStudentActivity(ctx, { source: 'goals', studentIds: [row.studentId], subjectId });
    return evidenceDtos(ctx.db, [row])[0]!;
  });
}

/** The author (a teacher who still teaches the student in that subject) deletes their evidence; its file goes too. */
export async function deleteEvidence(ctx: RequestContext, evidenceId: string): Promise<void> {
  const file = tx(ctx.db, () => {
    const e = ctx.db.select().from(evidence).where(eq(evidence.id, evidenceId)).get();
    if (!e || e.deletedAt !== null) throw notFound('Evidence');
    const s = scopeForStudent(ctx, e.studentId, e.subjectId, 'Evidence');
    if (e.authorType !== 'teacher' || e.authorId !== requireUser(ctx).id) throw new AppError('FORBIDDEN', 'Only evidence you added yourself can be deleted here', { reason: 'STUDENT_CONTRIBUTION' });
    assertWritable(ctx, s);
    ctx.db.update(evidence).set({ deletedAt: ctx.now(), updatedAt: ctx.now() }).where(eq(evidence.id, e.id)).run();
    audit(ctx.db, ctx.actor, { action: 'evidence.delete', entity: 'evidence', entityId: e.id, before: { kind: e.kind, fileId: e.fileId } }, ctx.now());
    const f = e.fileId ? ctx.db.select().from(files).where(eq(files.id, e.fileId)).get() : undefined;
    const stillShown = f ? ctx.db.select({ id: evidence.id }).from(evidence).where(and(eq(evidence.fileId, f.id), isNull(evidence.deletedAt))).get() : undefined;
    return f && f.deletedAt === null && !stillShown && !isStudentPhotoFile(ctx, f.id) && f.uploadedByType === 'user' && f.uploadedById === requireUser(ctx).id ? f : null;
  });
  if (file) await deleteFileRow(ctx, file);
}

// ---------------------------------------------------------------- school-wide defaults (admin, D-116)
export const adminDefaults = (ctx: RequestContext) => defaultLibrary(ctx.db);

/** An administrator archives a default category, preset or (S14d) sentence starter for every class, or restores it. */
export function adminArchiveDefault(ctx: RequestContext, input: In<typeof C.adminArchiveGoalDefault>) {
  return tx(ctx.db, () => {
    const table = input.kind === 'category' ? skillCategories : input.kind === 'preset' ? goalPresets : textStarters;
    const row = ctx.db.select({ id: table.id, createdBy: table.createdBy, archivedAt: table.archivedAt }).from(table).where(eq(table.id, input.itemId)).get();
    if (!row || row.createdBy !== null) throw notFound(input.kind === 'category' ? 'Category' : input.kind === 'preset' ? 'Preset goal' : 'Starter');
    if ((row.archivedAt !== null) !== input.archived) {
      ctx.db.update(table).set({ archivedAt: input.archived ? ctx.now() : null, updatedAt: ctx.now() }).where(eq(table.id, row.id)).run();
      audit(ctx.db, ctx.actor, { action: input.archived ? 'goal_default.archive' : 'goal_default.restore', entity: DEFAULT_ENTITY[input.kind], entityId: row.id, after: { scope: 'school' } }, ctx.now());
    }
    return defaultLibrary(ctx.db);
  });
}
