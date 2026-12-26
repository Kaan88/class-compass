/**
 * Student avatars (S13c items 9 and 11, D-124, D-125): a core module. The student picks a ready-made
 * avatar or builds one on their page; the spec is catalogue keys only (validated by the shared
 * contract, so an unknown part is a 400) and is stored on the student row. Teachers can stop changes
 * for a class (`classes.avatars_locked`), choose what shows before a student picks (generated avatar
 * or initials), change one student's avatar with the same editor (D-355) and reset it. Some parts
 * unlock with achievements (any class+subject), for the teacher's change too.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import { AVATAR_UNLOCKS, generatedAvatar, lockedPartsOf, type AvatarSpecValue } from '../../../shared/avatars.ts';
import type * as C from '../../../shared/contracts/avatars.ts';
import type { StudentAvatarInfo, TeacherStudentAvatar } from '../../../shared/contracts/avatars.ts';
import { tx, type Db } from '../../db/client.ts';
import { achievementDefinitions, classes, studentAchievements, students } from '../../db/schema.ts';
import { audit } from '../../lib/audit.ts';
import { notify } from '../../lib/notify.ts';
import { requireStudent, requireUser, type RequestContext } from '../../lib/context.ts';
import { AppError, notFound } from '../../lib/errors.ts';
import { studentScope } from '../links/scope.ts';
import { assertAvatarTileOn } from '../links/studentPageSettings.ts';
import { assertClassWritable, assertTeachesClass, getClass, isClassWritable } from '../school/policy.ts';
import { taughtClassIds } from '../school/service.ts';
import { liveClassIdsOf, rosterRows } from '../students/service.ts';
import { approvedPictureIds, picturesOn, studentPictureInfo } from './pictures.ts';
import { classroomPictureUrl } from '../../../shared/contracts/avatars.ts';

type In<T extends { input: z.ZodType }> = z.infer<T['input']>;

export const specOf = (row: { avatarJson: Record<string, unknown> | null }): AvatarSpecValue | null => (row.avatarJson as AvatarSpecValue | null) ?? null;

/** Keys of the default achievements a student holds (live awards in any class+subject). */
export function earnedDefaultKeys(db: Db, studentId: string): string[] {
  const rows = db
    .select({ key: achievementDefinitions.key })
    .from(studentAchievements)
    .innerJoin(achievementDefinitions, eq(achievementDefinitions.id, studentAchievements.achievementId))
    .where(and(eq(studentAchievements.studentId, studentId), isNull(studentAchievements.revokedAt)))
    .all();
  return [...new Set(rows.flatMap((r) => (r.key ? [r.key] : [])))].sort();
}

export function studentAvatarInfo(db: Db, student: typeof students.$inferSelect, classRows: ReadonlyArray<typeof classes.$inferSelect>): StudentAvatarInfo {
  return {
    spec: specOf(student),
    generated: generatedAvatar(student.id),
    locked: classRows.some((c) => c.avatarsLocked),
    fallback: classRows.some((c) => c.avatarFallback === 'initials') ? 'initials' : 'generated',
    earned: earnedDefaultKeys(db, student.id),
    picture: studentPictureInfo(db, student, classRows),
  };
}

type StudentRow = typeof students.$inferSelect;

/** The one place an avatar is saved: parts that unlock with an achievement need the child's own achievement, whoever saves. */
function storeAvatar(ctx: RequestContext, studentId: string, spec: AvatarSpecValue): StudentRow {
  const earned = new Set(earnedDefaultKeys(ctx.db, studentId));
  const missing = lockedPartsOf(spec).filter((k) => !earned.has(AVATAR_UNLOCKS[k]!));
  if (missing.length) throw new AppError('FORBIDDEN', 'Earn the badge first to use this part', { reason: 'AVATAR_PART_LOCKED', parts: missing });
  ctx.db.update(students).set({ avatarJson: spec as unknown as Record<string, unknown>, avatarUpdatedAt: ctx.now() }).where(eq(students.id, studentId)).run();
  return ctx.db.select().from(students).where(eq(students.id, studentId)).get()!;
}

/**
 * The student whose avatar this teacher may see and change: one they teach in a live class. With `write`,
 * at least one of those classes must be writable (DAT-1).
 */
function teachersStudent(ctx: RequestContext, studentId: string, opts: { write: boolean }): StudentRow {
  const user = requireUser(ctx);
  const s = ctx.db.select().from(students).where(eq(students.id, studentId)).get();
  if (!s) throw notFound('Student');
  const live = liveClassIdsOf(ctx, studentId);
  const taught = user.role === 'admin' ? live : live.filter((c) => taughtClassIds(ctx.db, user.id).includes(c));
  if (!taught.length && user.role !== 'admin') throw new AppError('FORBIDDEN', 'Not your student');
  if (opts.write) {
    // Archived classes and years are read-only (DAT-1): refuse when every class it would act through is archived.
    const clsRows = taught.map((c) => getClass(ctx.db, c));
    if (clsRows.length && !clsRows.some((c) => isClassWritable(ctx.db, c))) assertClassWritable(ctx.db, clsRows[0]!);
  }
  return s;
}

export function setOwnAvatar(ctx: RequestContext, input: In<typeof C.studentSetAvatar>): StudentAvatarInfo {
  return tx(ctx.db, () => {
    const { studentId } = requireStudent(ctx);
    const scope = studentScope(ctx, studentId);
    if (!scope.classes.length) throw notFound('Class');
    if (scope.classes.some((c) => c.avatarsLocked)) throw new AppError('FORBIDDEN', 'Your teacher has paused avatar changes', { reason: 'AVATAR_LOCKED' });
    assertAvatarTileOn(ctx, scope, input.subjectId);
    const student = storeAvatar(ctx, studentId, input.spec);
    audit(ctx.db, ctx.actor, { action: 'avatar.set', entity: 'student', entityId: studentId, after: { type: input.spec.type } }, ctx.now());
    notify(ctx, { category: 'avatarChanged', studentId, subjectId: null, entity: 'student', entityId: studentId });
    return studentAvatarInfo(ctx.db, student, scope.classes);
  });
}

/** Only the achievements that unlock avatar parts: the editor needs no other, so no other is sent. */
const UNLOCK_KEYS: ReadonlySet<string> = new Set(Object.values(AVATAR_UNLOCKS));

const teacherAvatarOf = (db: Db, student: StudentRow): TeacherStudentAvatar => ({
  spec: specOf(student),
  generated: generatedAvatar(student.id),
  earned: earnedDefaultKeys(db, student.id).filter((k) => UNLOCK_KEYS.has(k)),
  pictureInUse: approvedPictureIds(db, [student.id]).has(student.id),
});

export const teacherAvatar = (ctx: RequestContext, studentId: string): TeacherStudentAvatar => teacherAvatarOf(ctx.db, teachersStudent(ctx, studentId, { write: false }));

/**
 * A teacher changes a student's avatar (D-355). The pause and the My avatar tile stop students, not their
 * teacher. No `avatarChanged` notification: that one is about what a student did.
 */
export function setStudentAvatar(ctx: RequestContext, input: In<typeof C.setStudentAvatar>): TeacherStudentAvatar {
  return tx(ctx.db, () => {
    const before = teachersStudent(ctx, input.studentId, { write: true });
    // As the photo upload does; the reset stays possible.
    if (before.deactivatedAt) throw new AppError('CONFLICT', 'This student is deactivated', { reason: 'STUDENT_DEACTIVATED' });
    const after = storeAvatar(ctx, before.id, input.spec);
    // Both specs (catalogue keys only, no free text), so a child's own avatar can be put back.
    audit(ctx.db, ctx.actor, { action: 'avatar.teacher_set', entity: 'student', entityId: before.id, before: { spec: before.avatarJson }, after: { spec: after.avatarJson } }, ctx.now());
    return teacherAvatarOf(ctx.db, after);
  });
}

export function resetAvatar(ctx: RequestContext, studentId: string) {
  return tx(ctx.db, () => {
    const s = teachersStudent(ctx, studentId, { write: true });
    ctx.db.update(students).set({ avatarJson: null, avatarUpdatedAt: ctx.now() }).where(eq(students.id, studentId)).run();
    // The previous spec (catalogue keys only, no free text) is kept in the audit row so a mis-tap can be undone.
    audit(ctx.db, ctx.actor, { action: 'avatar.reset', entity: 'student', entityId: studentId, before: { hadAvatar: s.avatarJson !== null, spec: s.avatarJson } }, ctx.now());
    return { ok: true as const };
  });
}

export function getSettings(ctx: RequestContext, classId: string) {
  const cls = assertTeachesClass(ctx, classId);
  return { locked: cls.avatarsLocked, fallback: cls.avatarFallback, uploads: cls.avatarUploads, picturesAvailable: picturesOn(ctx.db) };
}

export function setSettings(ctx: RequestContext, input: In<typeof C.setAvatarSettings>) {
  return tx(ctx.db, () => {
    const cls = assertTeachesClass(ctx, input.classId);
    assertClassWritable(ctx.db, cls);
    const patch: Partial<typeof classes.$inferInsert> = {};
    if (input.locked !== undefined) patch.avatarsLocked = input.locked;
    if (input.fallback !== undefined) patch.avatarFallback = input.fallback;
    if (input.uploads !== undefined) patch.avatarUploads = input.uploads;
    if (Object.keys(patch).length) ctx.db.update(classes).set(patch).where(eq(classes.id, cls.id)).run();
    audit(ctx.db, ctx.actor, { action: 'avatar.settings', entity: 'class', entityId: cls.id, before: { locked: cls.avatarsLocked, fallback: cls.avatarFallback, uploads: cls.avatarUploads }, after: patch }, ctx.now());
    const next = getClass(ctx.db, cls.id);
    return { locked: next.avatarsLocked, fallback: next.avatarFallback, uploads: next.avatarUploads, picturesAvailable: picturesOn(ctx.db) };
  });
}

/** Avatars of the students in the signed-in teacher's classes (classroom-safe: catalogue keys only). */
export function classroomAvatars(ctx: RequestContext) {
  const uid = requireUser(ctx).id;
  const classIds = taughtClassIds(ctx.db, uid);
  const clsRows = classIds.length ? ctx.db.select().from(classes).where(inArray(classes.id, classIds)).all() : [];
  const out: Array<{ id: string; classId: string; spec: AvatarSpecValue | null; pictureUrl: string | null }> = [];
  for (const cls of clsRows) for (const { student } of rosterRows(ctx, cls)) out.push({ id: student.id, classId: cls.id, spec: specOf(student), pictureUrl: null });
  // S24 (D-184): approved own pictures, only while the school switch is on.
  const pics = approvedPictureIds(ctx.db, [...new Set(out.map((o) => o.id))]);
  for (const o of out) {
    const pid = pics.get(o.id);
    if (pid) o.pictureUrl = classroomPictureUrl(o.id, pid);
  }
  return { classes: clsRows.map((c) => ({ classId: c.id, fallback: c.avatarFallback, locked: c.avatarsLocked })), students: out };
}
