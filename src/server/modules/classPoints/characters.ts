/** D-223: one owner for the four character tables, the library policy and classroom choices. */
import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { and, count, eq, gte, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import type { z } from 'zod';
import type { LocalizedTextValue } from '../../../shared/contracts/define.ts';
import * as C from '../../../shared/contracts/classPointCharacters.ts';
import type * as S from '../../../shared/contracts/classPointsStudent.ts';
import { compareNames, lowerTr } from '../../../shared/text/turkish.ts';
import { tx, type Db } from '../../db/client.ts';
import { classes, classPointCharacters, classPointChoices, classPointPictures, classPointStepPictures, subjects, teachingContexts, users } from '../../db/schema.ts';
import { audit } from '../../lib/audit.ts';
import type { CommandMeta } from '../../lib/commands.ts';
import { requireStudent, requireUser, type RequestContext } from '../../lib/context.ts';
import { newId } from '../../lib/crypto.ts';
import { AppError, forbidden, invalid, notFound } from '../../lib/errors.ts';
import { assertMediaAllowed, deleteFileRow, getFileRow, ingestTemp, ingestUpload, sendFile, type IngestOptions } from '../files/service.ts';
import { assertLessonRunning, getActiveLesson, lessonForCommand, settleLesson } from '../lessons/service.ts';
import { studentScope } from '../links/scope.ts';
import { assertTileOn } from '../links/studentPageSettings.ts';
import { assertModuleEnabled, isModuleAvailable, isModuleEnabled } from '../school/modules.ts';
import { assertOwnsContext, getClass, isClassWritable, type ClassRow, type ContextRow } from '../school/policy.ts';
import { rosterRows } from '../students/service.ts';
import { BUILT_IN_PICTURES, DEMO_REWARD_GROUP, STAGED_CHARACTERS, STARTING_CHARACTERS, builtInArt, stageKey } from './builtInArt.ts';
import { MODULE } from './access.ts';
import { assertPictureBudget } from './pictureBudget.ts';
import { earnedPictureIds } from './steps.ts';

type Picture = typeof classPointPictures.$inferSelect;
const ENTITY = 'class_point_picture';
const live = isNull(classPointPictures.removedAt);
const missing = () => notFound('Picture');
const auditPicture = (ctx: RequestContext, action: string, pictureId: string, details: Record<string, unknown> = {}) =>
  audit(ctx.db, ctx.actor, { action: `classPoints.character_${action}`, entity: ENTITY, entityId: pictureId, after: details }, ctx.now());
const option = (r: Picture): C.CharacterOption => ({ id: r.id, name: r.nameJson });
const cleanName = (n: LocalizedTextValue) => ({ ...(n.en?.trim() ? { en: n.en.trim() } : {}), ...(n.tr?.trim() ? { tr: n.tr.trim() } : {}) });
const orderByName = <T extends { name: LocalizedTextValue }>(a: T, b: T) => compareNames(a.name.en ?? a.name.tr ?? '', b.name.en ?? b.name.tr ?? '');

const libraryWhere = (ownerId: string) => and(eq(classPointPictures.ownerUserId, ownerId), live);

function assertLibraryAvailable(db: Db) {
  if (!isModuleAvailable(db, MODULE)) throw new AppError('FEATURE_DISABLED', 'Class Points is turned off', { module: MODULE });
}

function assertRemoveConfirmed(confirm: string) {
  if (lowerTr(confirm.trim()) !== lowerTr(C.REMOVE_CHARACTER_CONFIRM)) throw invalid('Type REMOVE to confirm', { reason: 'CONFIRMATION_MISMATCH' });
}

const BUILT_IN_KEYS = BUILT_IN_PICTURES.map((p) => p.key);

/**
 * Idempotent built-in pictures per account (S51, D-303): the starting singles, and every staged character as a group
 * row with its stage pictures (not starting, linked to no reward step). A row that exists in any state (archived,
 * removed, edited, detached from a deleted group) is never touched or made again, so nothing a teacher put away comes
 * back. A staged character arrives whole, once: when its group or any of its stage pictures is already there, the
 * teacher has had it. Existing libraries get what is new to them the next time this runs.
 */
export function ensureCharacterStarters(ctx: RequestContext, ownerId: string): void {
  const seen = ctx.db.select({ n: count() }).from(classPointPictures).where(and(eq(classPointPictures.ownerUserId, ownerId), inArray(classPointPictures.starterKey, BUILT_IN_KEYS))).get()?.n;
  if (seen === BUILT_IN_KEYS.length) return;
  tx(ctx.db, () => {
    let made = 0;
    let groups = 0;
    for (const item of STARTING_CHARACTERS) {
      made += ctx.db.insert(classPointPictures)
        .values({ id: newId(), ownerUserId: ownerId, starterKey: item.key, nameJson: item.name, starting: true })
        .onConflictDoNothing({ target: [classPointPictures.ownerUserId, classPointPictures.starterKey] }).run().changes;
    }
    const pictureKeys = new Set(ctx.db.select({ key: classPointPictures.starterKey }).from(classPointPictures)
      .where(and(eq(classPointPictures.ownerUserId, ownerId), isNotNull(classPointPictures.starterKey))).all().map((r) => r.key));
    const groupKeys = new Set(ctx.db.select({ key: classPointCharacters.starterKey }).from(classPointCharacters)
      .where(and(eq(classPointCharacters.ownerUserId, ownerId), isNotNull(classPointCharacters.starterKey))).all().map((r) => r.key));
    for (const group of STAGED_CHARACTERS) {
      const keys = group.stages.map((_, i) => stageKey(group.key, i + 1));
      if (groupKeys.has(group.key) || keys.some((key) => pictureKeys.has(key))) continue;
      const characterId = newId();
      ctx.db.insert(classPointCharacters).values({ id: characterId, ownerUserId: ownerId, nameJson: group.name, starterKey: group.key }).run();
      ctx.db.insert(classPointPictures).values(group.stages.map((name, i) => ({
        id: newId(), ownerUserId: ownerId, starterKey: keys[i]!, nameJson: name, characterId, stage: i + 1, starting: false,
      }))).run();
      made += keys.length;
      groups += 1;
    }
    if (made) audit(ctx.db, ctx.actor, { action: 'classPoints.character_starters', entity: ENTITY, entityId: null, after: { ownerId, count: made, groups } }, ctx.now());
  });
}

/**
 * Demo history and showcase only: the live stages of the demo's staged character, in stage order, which their
 * character steps open one after another (S51: an earned picture, never a starting choice).
 */
export function demoRewardPictures(ctx: RequestContext): string[] {
  assertLibraryAvailable(ctx.db);
  const ownerUserId = requireUser(ctx).id;
  ensureCharacterStarters(ctx, ownerUserId);
  const group = STAGED_CHARACTERS.find((g) => g.key === DEMO_REWARD_GROUP)!;
  const keys = group.stages.map((_, i) => stageKey(group.key, i + 1));
  const rows = ctx.db.select({ id: classPointPictures.id, key: classPointPictures.starterKey }).from(classPointPictures)
    .where(and(libraryWhere(ownerUserId), isNull(classPointPictures.archivedAt), inArray(classPointPictures.starterKey, keys))).all();
  return keys.flatMap((key) => rows.filter((r) => r.key === key).map((r) => r.id));
}

function getPicture(db: Db, pictureId: string, ownerId?: string): Picture {
  const r = db.select().from(classPointPictures).where(and(live, eq(classPointPictures.id, pictureId), ownerId ? eq(classPointPictures.ownerUserId, ownerId) : undefined)).get();
  if (!r) throw missing();
  return r;
}

export function library(ctx: RequestContext): z.infer<typeof C.listCharacters.output> {
  assertLibraryAvailable(ctx.db);
  const ownerId = requireUser(ctx).id;
  ensureCharacterStarters(ctx, ownerId);
  const contexts = ctx.db.select({ id: teachingContexts.id, className: classes.name, subjectName: subjects.name }).from(teachingContexts)
    .innerJoin(classes, eq(classes.id, teachingContexts.classId)).innerJoin(subjects, eq(subjects.id, teachingContexts.subjectId))
    .where(and(eq(teachingContexts.teacherId, ownerId), isNull(teachingContexts.endedAt))).all()
    .sort((a, b) => compareNames(a.className, b.className) || orderByName({ name: a.subjectName }, { name: b.subjectName }));
  const uses = ctx.db.select({ pictureId: classPointChoices.pictureId, contextId: classPointChoices.contextId, count: count() })
    .from(classPointChoices).innerJoin(classPointPictures, eq(classPointPictures.id, classPointChoices.pictureId))
    .innerJoin(teachingContexts, eq(teachingContexts.id, classPointChoices.contextId))
    .where(and(libraryWhere(ownerId), eq(teachingContexts.teacherId, ownerId), isNull(teachingContexts.endedAt)))
    .groupBy(classPointChoices.pictureId, classPointChoices.contextId).all();
  const usageByPicture = Map.groupBy(uses, (r) => r.pictureId);
  return {
    uploadsEnabled: isModuleAvailable(ctx.db, 'media.characterPictures'),
    pictures: ctx.db.select().from(classPointPictures).where(libraryWhere(ownerId)).all().map((r) => ({
      ...option(r), characterId: r.characterId, stage: r.stage, starting: r.starting, archived: r.archivedAt !== null,
      uses: (usageByPicture.get(r.id) ?? []).map(({ contextId, count }) => ({ contextId, count })),
    })).sort(orderByName),
    contexts,
    groups: ctx.db.select().from(classPointCharacters).where(eq(classPointCharacters.ownerUserId, ownerId)).all().map((r) => ({ id: r.id, name: r.nameJson })).sort(orderByName),
  };
}

/** The configured links of steps already resolved in their context by steps.ts. */
export function stepPictureIds(db: Db, ownerId: string, stepIds: string[], activeOnly = false): Map<string, string[]> {
  const byStep = new Map<string, string[]>();
  if (!stepIds.length) return byStep;
  const rows = db.select({ stepId: classPointStepPictures.stepId, pictureId: classPointStepPictures.pictureId }).from(classPointStepPictures)
    .innerJoin(classPointPictures, eq(classPointPictures.id, classPointStepPictures.pictureId))
    .where(and(inArray(classPointStepPictures.stepId, stepIds), libraryWhere(ownerId), activeOnly ? isNull(classPointPictures.archivedAt) : undefined))
    .orderBy(classPointStepPictures.pictureId).all();
  for (const { stepId, pictureId } of rows) {
    if (!byStep.has(stepId)) byStep.set(stepId, []);
    byStep.get(stepId)!.push(pictureId);
  }
  return byStep;
}

export function rewardPictures(db: Db, ownerId: string, ids: ReadonlySet<string>): Map<string, C.CharacterOption> {
  if (!ids.size) return new Map();
  const rows = db.select().from(classPointPictures).where(libraryWhere(ownerId)).all();
  return new Map(rows.filter((r) => ids.has(r.id)).map((r) => [r.id, option(r)]));
}

/**
 * A class+subject whose pictures can no longer be changed from home: an archived class or year (DAT-1), or a teacher
 * whose account was deactivated (DAT-3: the library and the choices are kept read-only, never handed to anyone).
 */
export function choicesClosed(db: Db, context: ContextRow, cls: ClassRow): boolean {
  return !isClassWritable(db, cls) || !db.select({ id: users.id }).from(users).where(and(eq(users.id, context.teacherId), isNull(users.disabledAt))).get();
}

/** Only called inside a step write's transaction, with its checked context, kind and id. */
export function replaceStepPictures(db: Db, ownerId: string, stepId: string, requested: readonly string[]): string[] {
  const ids = [...new Set(requested)].sort();
  const existing = new Set(stepPictureIds(db, ownerId, [stepId]).get(stepId));
  for (const id of ids) {
    const r = getPicture(db, id, ownerId);
    if (r.archivedAt !== null && !existing.has(id)) throw missing();
  }
  db.delete(classPointStepPictures).where(eq(classPointStepPictures.stepId, stepId)).run();
  if (ids.length) db.insert(classPointStepPictures).values(ids.map((pictureId) => ({ stepId, pictureId }))).run();
  return ids;
}

export function createGroup(ctx: RequestContext, input: z.infer<typeof C.createCharacterGroup.input>) {
  assertLibraryAvailable(ctx.db);
  const ownerUserId = requireUser(ctx).id;
  const id = newId();
  const name = cleanName(input.name);
  tx(ctx.db, () => {
    ctx.db.insert(classPointCharacters).values({ id, ownerUserId, nameJson: name }).run();
    audit(ctx.db, ctx.actor, { action: 'classPoints.character_group_create', entity: 'class_point_character', entityId: id }, ctx.now());
  });
  return { id, name };
}

function ownGroup(db: Db, groupId: string, ownerId: string) {
  const group = db.select().from(classPointCharacters).where(and(eq(classPointCharacters.id, groupId), eq(classPointCharacters.ownerUserId, ownerId))).get();
  if (!group) throw notFound('Character');
  return group;
}

export function renameGroup(ctx: RequestContext, input: z.infer<typeof C.renameCharacterGroup.input>) {
  assertLibraryAvailable(ctx.db);
  const name = cleanName(input.name);
  return tx(ctx.db, () => {
    const group = ownGroup(ctx.db, input.groupId, requireUser(ctx).id);
    ctx.db.update(classPointCharacters).set({ nameJson: name }).where(eq(classPointCharacters.id, group.id)).run();
    audit(ctx.db, ctx.actor, { action: 'classPoints.character_group_rename', entity: 'class_point_character', entityId: group.id, before: { name: group.nameJson }, after: { name } }, ctx.now());
    return { id: group.id, name };
  });
}

export function deleteGroup(ctx: RequestContext, input: z.infer<typeof C.deleteCharacterGroup.input>) {
  assertLibraryAvailable(ctx.db);
  return tx(ctx.db, () => {
    const group = ownGroup(ctx.db, input.groupId, requireUser(ctx).id);
    assertRemoveConfirmed(input.confirm);
    // Clear both columns even on archived and removed pictures. The pictures and choices stay.
    const { changes } = ctx.db.update(classPointPictures).set({ characterId: null, stage: null }).where(eq(classPointPictures.characterId, group.id)).run();
    ctx.db.delete(classPointCharacters).where(eq(classPointCharacters.id, group.id)).run();
    audit(ctx.db, ctx.actor, { action: 'classPoints.character_group_delete', entity: 'class_point_character', entityId: group.id, before: { name: group.nameJson }, after: { detached: changes } }, ctx.now());
    return { ok: true as const };
  });
}

/** The school's switches and the teacher's tick: checked before a byte of an upload (one picture or a batch) is read. */
export function assertUploadAllowed(ctx: RequestContext, confirmed: boolean | undefined): void {
  assertLibraryAvailable(ctx.db);
  assertMediaAllowed(ctx.db, 'character_picture', 'character');
  if (confirmed !== true) throw invalid('Confirm the picture has no real child or private person and can be used in class', { reason: 'CONFIRM_REQUIRED' });
}

/** How one confirmed picture enters the library, whichever way its bytes arrived: same checks, same audit. */
function pictureIngest(ctx: RequestContext, id: string, name: LocalizedTextValue, details: Record<string, unknown> = {}): IngestOptions {
  const ownerUserId = requireUser(ctx).id;
  return {
    kind: 'character_picture',
    ownerStudentId: null,
    onStored(db, row) {
      assertUploadAllowed(ctx, true); // The school can turn the switch off while the bytes are arriving.
      if (db.select({ id: users.id }).from(users).where(and(eq(users.id, ownerUserId), isNull(users.disabledAt))).get() === undefined) throw missing();
      db.insert(classPointPictures).values({ id, ownerUserId, fileId: row.id, nameJson: name, starting: false }).run();
      auditPicture(ctx, 'upload', id, { fileId: row.id, confirmed: true, ...details });
    },
  };
}

export async function uploadPicture(ctx: RequestContext, input: z.infer<typeof C.uploadCharacter.input>, req: FastifyRequest) {
  assertUploadAllowed(ctx, input.confirmed);
  assertPictureBudget(requireUser(ctx).id, ctx.now());
  const name = cleanName(input);
  if (!name.en && !name.tr) throw invalid('Give the picture a name');
  const id = newId();
  await ingestUpload(ctx, req, pictureIngest(ctx, id, name));
  return { id, name };
}

/**
 * One picture of a batch (S45), from a temp file the caller received and measured (`characterBatch.ts`). The caller
 * has run `assertUploadAllowed` once for the batch; everything after the bytes is the single upload's path.
 */
export async function storeBatchPicture(ctx: RequestContext, tmp: string, fileName: string | null, name: LocalizedTextValue): Promise<C.CharacterOption> {
  const id = newId();
  await ingestTemp(ctx, tmp, fileName, pictureIngest(ctx, id, name, { batch: true }));
  return { id, name };
}

export function editPicture(ctx: RequestContext, input: z.infer<typeof C.editCharacter.input>) {
  assertLibraryAvailable(ctx.db);
  const ownerId = requireUser(ctx).id;
  tx(ctx.db, () => {
    const old = getPicture(ctx.db, input.pictureId, ownerId);
    const { name, characterId, stage, starting, archived } = input;
    if ((characterId === null) !== (stage === null)) throw invalid('Set both the character group and stage, or neither', { reason: 'CHARACTER_STAGE_REQUIRED' });
    if (characterId !== null && stage !== null) {
      ownGroup(ctx.db, characterId, ownerId);
      if (ctx.db.select({ id: classPointPictures.id }).from(classPointPictures)
        .where(and(libraryWhere(ownerId), eq(classPointPictures.characterId, characterId), eq(classPointPictures.stage, stage), ne(classPointPictures.id, old.id))).get()) {
        throw new AppError('CONFLICT', 'That stage already has a picture', { reason: 'CHARACTER_STAGE_TAKEN' });
      }
    }
    ctx.db.update(classPointPictures).set({ nameJson: cleanName(name), characterId, stage, starting, archivedAt: archived ? (old.archivedAt ?? ctx.now()) : null })
      .where(eq(classPointPictures.id, old.id)).run();
    auditPicture(ctx, 'edit', old.id, { characterId, stage, starting, archived });
  });
  return { ok: true as const };
}

/** Teacher uploads by default; the built-in pictures (60 per teacher, S51) only when asked for, with their count always. */
export function adminLibrary(ctx: RequestContext, input: z.infer<typeof C.listAdminCharacters.input>): z.infer<typeof C.listAdminCharacters.output> {
  const builtInCount = ctx.db.select({ n: count() }).from(classPointPictures).where(and(live, isNotNull(classPointPictures.starterKey))).get()?.n ?? 0;
  return {
    pictures: ctx.db.select({ r: classPointPictures, ownerName: users.displayName }).from(classPointPictures)
      .innerJoin(users, eq(users.id, classPointPictures.ownerUserId)).where(input.builtIn ? live : and(live, isNull(classPointPictures.starterKey))).all()
      .map(({ r, ownerName }) => ({ ...option(r), ownerName, archived: r.archivedAt !== null, builtIn: r.starterKey !== null }))
      .sort((a, b) => compareNames(a.ownerName, b.ownerName) || orderByName(a, b)),
    builtInCount,
  };
}

export function removeOwnPicture(ctx: RequestContext, input: z.infer<typeof C.removeOwnCharacter.input>) {
  const row = getPicture(ctx.db, input.pictureId, requireUser(ctx).id);
  return removePicture(ctx, row, input.confirm, 'owner');
}

export function removeAdminPicture(ctx: RequestContext, input: z.infer<typeof C.removeAdminCharacter.input>) {
  if (requireUser(ctx).role !== 'admin') throw forbidden('Administrator account required');
  const row = getPicture(ctx.db, input.pictureId);
  return removePicture(ctx, row, input.confirm, 'admin');
}

async function removePicture(ctx: RequestContext, row: Picture, confirm: string, scope: 'owner' | 'admin') {
  assertRemoveConfirmed(confirm);
  const remove = () => {
    // Keep the choices as student history, but never read associated art again.
    ctx.db.update(classPointPictures).set({ removedAt: ctx.now(), archivedAt: row.archivedAt ?? ctx.now() }).where(eq(classPointPictures.id, row.id)).run();
    ctx.db.delete(classPointStepPictures).where(eq(classPointStepPictures.pictureId, row.id)).run();
    auditPicture(ctx, 'remove', row.id, { ownerId: row.ownerUserId, ...(scope === 'admin' ? { name: row.nameJson } : {}) });
  };
  const file = row.fileId ? getFileRow(ctx.db, row.fileId) : null;
  if (file?.kind === 'character_picture' && file.uploadedById === row.ownerUserId && file.deletedAt === null) await deleteFileRow(ctx, file, remove);
  else tx(ctx.db, remove);
  return { ok: true as const };
}

function choicesIn(db: Db, context: ContextRow, studentId?: string) {
  return db.select({ studentId: classPointChoices.studentId, picture: classPointPictures }).from(classPointChoices)
    .innerJoin(classPointPictures, eq(classPointPictures.id, classPointChoices.pictureId))
    .where(and(eq(classPointChoices.contextId, context.id), libraryWhere(context.teacherId), studentId ? eq(classPointChoices.studentId, studentId) : undefined));
}

function currentChoice(db: Db, context: ContextRow, studentId: string): C.CharacterOption | null {
  const r = choicesIn(db, context, studentId).get();
  return r ? option(r.picture) : null;
}

export function boardCharacters(ctx: RequestContext, context: ContextRow, studentIds: readonly string[]): Record<string, string> {
  const roster = new Set(studentIds);
  return Object.fromEntries(choicesIn(ctx.db, context).all().filter((r) => roster.has(r.studentId)).map((r) => [r.studentId, r.picture.id]));
}

export function characterStamp(db: Db, context: ContextRow): string {
  // Hash the complete, ordered map (not a timestamp or count). An ETag must not contain embedded quotes.
  const choices = choicesIn(db, context).orderBy(classPointChoices.studentId).all().map((r) => [r.studentId, r.picture.id]);
  return createHash('sha256').update(JSON.stringify(choices)).digest('base64url').slice(0, 16);
}

export const cardCharacter = currentChoice;

/** Did a child of this class+subject choose a character at or after `since`? (Cancelling a lesson, D-360.) */
export const choseCharacterSince = (db: Db, contextId: string, since: number): boolean =>
  !!db.select({ studentId: classPointChoices.studentId }).from(classPointChoices).where(and(eq(classPointChoices.contextId, contextId), gte(classPointChoices.chosenAt, since))).limit(1).get();

export function hasCharacterChoice(db: Db, studentId: string, contextIds: string[]): boolean {
  return contextIds.length > 0 && !!db.select({ studentId: classPointChoices.studentId }).from(classPointChoices)
    .where(and(eq(classPointChoices.studentId, studentId), inArray(classPointChoices.contextId, contextIds))).get();
}

/** Drop only a choice this lost grant supported, and return its picture ID for the caller's audit. */
export function clearRevokedChoice(db: Db, context: ContextRow, studentId: string, lost: readonly string[]): string | undefined {
  if (!lost.length) return undefined;
  const choice = choicesIn(db, context, studentId).get()?.picture;
  // Use current eligibility: having been in the starting set when chosen does not replace a lost grant.
  if (!choice || !lost.includes(choice.id) || choice.starting || earnedPictureIds(db, context.id, [studentId]).has(choice.id)) return undefined;
  db.delete(classPointChoices).where(and(eq(classPointChoices.contextId, context.id), eq(classPointChoices.studentId, studentId))).run();
  return choice.id;
}

function ownsForRead(ctx: RequestContext, contextId: string) {
  try {
    return assertOwnsContext(ctx, contextId);
  } catch (err) {
    if (err instanceof AppError && err.code === 'FORBIDDEN') throw missing();
    throw err;
  }
}

/** Only callable with a class+subject and a student already verified by the caller. */
function optionsFor(db: Db, context: ContextRow, studentId: string) {
  const earned = [...earnedPictureIds(db, context.id, [studentId])];
  const rows = db.select().from(classPointPictures).where(and(libraryWhere(context.teacherId), isNull(classPointPictures.archivedAt),
    or(eq(classPointPictures.starting, true), earned.length ? inArray(classPointPictures.id, earned) : undefined))).all();
  return {
    options: rows.map(option).sort(orderByName),
    current: currentChoice(db, context, studentId),
  };
}

export function classroomOptions(ctx: RequestContext, input: z.infer<typeof C.classroomCharacterOptions.input>) {
  const context = ownsForRead(ctx, input.contextId);
  const cls = getClass(ctx.db, context.classId);
  const active = getActiveLesson(ctx.db, context.id);
  if (!isModuleEnabled(ctx.db, context.id, MODULE) || !active || active.id !== input.lessonId || settleLesson(ctx, active)?.status !== 'active' ||
      !rosterRows(ctx, cls).some((r) => r.student.id === input.studentId)) throw missing();
  if (!isClassWritable(ctx.db, cls)) return { options: [], current: currentChoice(ctx.db, context, input.studentId) };
  ensureCharacterStarters(ctx, context.teacherId);
  return optionsFor(ctx.db, context, input.studentId);
}

/** The picture rule of choosing (D-223): the teacher's own, not archived, and a starting or an earned one. Then it is the child's character. */
function applyChoice(ctx: RequestContext, context: ContextRow, studentId: string, pictureId: string, opId?: string) {
  const picture = getPicture(ctx.db, pictureId, context.teacherId);
  if (picture.archivedAt !== null || (!picture.starting && !earnedPictureIds(ctx.db, context.id, [studentId]).has(picture.id))) {
    throw new AppError('CONFLICT', 'This picture cannot be chosen now', { reason: 'CHARACTER_NOT_AVAILABLE' });
  }
  const chosenAt = ctx.now();
  const prev = currentChoice(ctx.db, context, studentId);
  if (prev?.id !== pictureId) {
    ctx.db.insert(classPointChoices).values({ contextId: context.id, studentId, pictureId, chosenAt })
      .onConflictDoUpdate({ target: [classPointChoices.contextId, classPointChoices.studentId], set: { pictureId, chosenAt } }).run();
    audit(ctx.db, ctx.actor, { action: 'classPoints.character_choose', entity: 'student', entityId: studentId, ...(opId ? { opId } : {}), after: { contextId: context.id, pictureId } }, chosenAt);
  }
  return { pictureId };
}

export function chooseCharacter(ctx: RequestContext, input: z.infer<typeof C.ChooseCharacter>, meta: CommandMeta) {
  const { context, cls, lesson } = lessonForCommand(ctx, input, meta);
  assertLessonRunning(lesson);
  assertModuleEnabled(ctx.db, context.id, MODULE);
  if (!rosterRows(ctx, cls).some((r) => r.student.id === input.studentId)) throw new AppError('CONFLICT', 'This student is not in this class today', { reason: 'STUDENT_NOT_IN_CLASS' });
  return applyChoice(ctx, context, input.studentId, input.pictureId, meta.opId);
}

/**
 * The child's character part of "My points" (S38d, D-223): their current picture and the ones they may choose
 * (the starting set and what they earned, never an archived one). Only for a class+subject the caller found in
 * the student's own scope. A class that can no longer be written offers nothing to choose.
 */
export function studentCharacterState(ctx: RequestContext, context: ContextRow, cls: ClassRow, studentId: string) {
  const canChoose = !choicesClosed(ctx.db, context, cls);
  if (!canChoose) return { canChoose, options: [] as C.CharacterOption[], current: currentChoice(ctx.db, context, studentId) };
  // Read-only: the starting pictures are seeded on the teacher's side (the library, the rules and steps pages, the give screen), never here.
  return { canChoose, ...optionsFor(ctx.db, context, studentId) };
}

/** The child chooses at home (S38d): the same picture rule as on the board, in the child's own class+subject only. */
export function studentChoose(ctx: RequestContext, input: z.infer<typeof S.studentChooseCharacter.input>) {
  const { studentId } = requireStudent(ctx);
  const scope = studentScope(ctx, studentId);
  const target = scope.contexts.find((r) => r.context.id === input.contextId);
  if (!target || !isModuleEnabled(ctx.db, target.context.id, MODULE)) throw notFound('Class Points');
  // The My points tile of the subject is off: choosing is off too (S47, D-262).
  assertTileOn(ctx, scope, target.subject.id, 'points');
  if (!isClassWritable(ctx.db, target.cls)) throw new AppError('CONFLICT', 'This class is archived and read-only', { reason: 'CLASS_ARCHIVED' });
  if (choicesClosed(ctx.db, target.context, target.cls)) throw new AppError('CONFLICT', 'Choosing is closed for this class now', { reason: 'CHARACTER_READ_ONLY' });
  return tx(ctx.db, () => applyChoice(ctx, target.context, studentId, input.pictureId));
}

async function serve(ctx: RequestContext, req: FastifyRequest, reply: FastifyReply, picture: Picture) {
  if (picture.fileId) {
    const f = getFileRow(ctx.db, picture.fileId);
    if (!f || f.deletedAt !== null || f.kind !== 'character_picture' || f.uploadedByType !== 'user' || f.uploadedById !== picture.ownerUserId || f.ownerStudentId !== null) throw missing();
    return sendFile(ctx, req, reply, f);
  }
  const art = picture.starterKey && builtInArt(picture.starterKey);
  if (!art) throw missing();
  return reply.type('image/webp').headers({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "sandbox; default-src 'none'",
    'Content-Disposition': 'inline; filename="character.webp"',
    'Cross-Origin-Resource-Policy': 'same-origin',
  }).send(await art);
}

export function teacherImage(ctx: RequestContext, input: z.infer<typeof C.teacherCharacterImage.input>, req: FastifyRequest, reply: FastifyReply) {
  if (!isModuleAvailable(ctx.db, MODULE)) throw missing();
  return serve(ctx, req, reply, getPicture(ctx.db, input.pictureId, requireUser(ctx).id));
}

export function classroomImage(ctx: RequestContext, input: z.infer<typeof C.classroomCharacterImage.input>, req: FastifyRequest, reply: FastifyReply) {
  const context = ownsForRead(ctx, input.contextId);
  if (!isModuleEnabled(ctx.db, context.id, MODULE)) throw missing();
  const cls = getClass(ctx.db, context.classId);
  if (!isClassWritable(ctx.db, cls)) throw missing();
  const lesson = getActiveLesson(ctx.db, context.id);
  if (!lesson || settleLesson(ctx, lesson)?.status !== 'active') throw missing();
  const picture = getPicture(ctx.db, input.pictureId, context.teacherId);
  if (!picture.starting || picture.archivedAt !== null) {
    const roster = rosterRows(ctx, cls).map((r) => r.student.id);
    const chosen = roster.length > 0 && ctx.db.select({ studentId: classPointChoices.studentId }).from(classPointChoices)
      .where(and(eq(classPointChoices.pictureId, picture.id), eq(classPointChoices.contextId, context.id), inArray(classPointChoices.studentId, roster))).get();
    if (!chosen && (picture.archivedAt !== null || !earnedPictureIds(ctx.db, context.id, roster).has(picture.id))) throw missing();
  }
  return serve(ctx, req, reply, picture);
}

export function studentImage(ctx: RequestContext, input: z.infer<typeof C.studentCharacterImage.input>, req: FastifyRequest, reply: FastifyReply) {
  const { studentId } = requireStudent(ctx);
  const scope = studentScope(ctx, studentId);
  const target = scope.contexts.find((r) => r.context.id === input.contextId);
  if (!target || !isModuleEnabled(ctx.db, target.context.id, MODULE)) throw missing();
  // Only My points shows these pictures: with its tile off for the subject, none is served (D-262, S47 fifth review).
  assertTileOn(ctx, scope, target.subject.id, 'points');
  const { context } = target;
  const picture = getPicture(ctx.db, input.pictureId, context.teacherId);
  // A class that can no longer be written, or whose teacher was deactivated, still shows the child's CURRENT character, read-only: nothing else is served (S38d).
  if (choicesClosed(ctx.db, context, target.cls) && currentChoice(ctx.db, context, studentId)?.id !== picture.id) throw missing();
  if ((!picture.starting || picture.archivedAt !== null) && currentChoice(ctx.db, context, studentId)?.id !== picture.id &&
      (picture.archivedAt !== null || !earnedPictureIds(ctx.db, context.id, [studentId]).has(picture.id))) throw missing();
  return serve(ctx, req, reply, picture);
}
