/**
 * Class Points reward steps (S38b, D-221, D-222, D-224): the ladder of a class+subject, the rows of what
 * each child has reached, the owed list of privileges and taking a reward away. The only code that reads or
 * writes `class_point_steps` and `class_point_reached` (single owner, test-enforced). The step RULE is the
 * pure functions of `domain/classPoints.ts` (`reachedByGive`, `reachedQuietly`, `undoReached`); this file
 * reads the totals from `ledger.ts`, calls them and writes what they return. Nothing here reads the ledger
 * tables.
 *
 * A step is reached once ever (unique student+step). A give writes the row with its batch id (the board
 * celebrates it); anything else (a void of a minus, a reset undone, a step added or lowered) writes it
 * quietly. Voids, resets and minus points never remove a row; only the give screen's Undo deletes one, by
 * the peak rule. Taking a reward away is a mark on the row (`taken_*`) with a reason only the teacher sees:
 * the reason is in no audit entry, classroom or student response.
 */
import { createHash } from 'node:crypto';
import { and, asc, count, eq, inArray, isNotNull, isNull, max } from 'drizzle-orm';
import type { z } from 'zod';
import { childrenReachingAtOnce, nextStep, reachedByGive, reachedQuietly, thresholdAvailable, undoReached, type LadderStep as DomainStep, type ReachedInsert } from '../../../domain/classPoints.ts';
import { localDate } from '../../../domain/dates.ts';
import { MAX_LIVE_STEPS, REACHED_CUE_WINDOW_MS } from '../../../shared/classPoints.ts';
import type * as C from '../../../shared/contracts/classPointsSteps.ts';
import type * as S from '../../../shared/contracts/classPointsStudent.ts';
import type { LocalizedTextValue } from '../../../shared/contracts/define.ts';
import { compareNames, normaliseName } from '../../../shared/text/turkish.ts';
import { tx, type Db } from '../../db/client.ts';
import { auditEvents, classes, classPointReached, classPointSteps, schoolYears, teachingContexts } from '../../db/schema.ts';
import { emitStudentActivity } from '../../lib/activity.ts';
import { audit } from '../../lib/audit.ts';
import { requireUser, type RequestContext } from '../../lib/context.ts';
import { newId } from '../../lib/crypto.ts';
import { AppError, notFound } from '../../lib/errors.ts';
import { notify } from '../../lib/notify.ts';
import { isModuleEnabled, moduleEnabledLookup } from '../school/modules.ts';
import { assertOwnsContext, effectiveTimezone, getClass, todayFor, type ContextRow } from '../school/policy.ts';
import { rosterRowsOn } from '../students/service.ts';
import { MODULE, userId, writableContext } from './access.ts';
import { clearRevokedChoice, ensureCharacterStarters, replaceStepPictures, rewardPictures, stepPictureIds } from './characters.ts';
import { peaksOf, totalsOf } from './ledger.ts';

type In<T extends { input: z.ZodType }> = z.infer<T['input']>;
type StepRow = typeof classPointSteps.$inferSelect;
type FullReachedRow = typeof classPointReached.$inferSelect;
/** A reached row WITHOUT the teacher's take-away reason and who took it: every helper reads this projection, so "never read" is true of the student page, the reports, the card and the achievements facts. Only `rewardsByStudent` (the teacher's class overview, for rows she took away) reads the reason. */
type ReachedRow = Omit<FullReachedRow, 'takeReason' | 'takenBy'>;

/** A rule or privilege label with blank languages dropped and names normalised (shared by the rules and the ladder). */
export const cleanLabel = (t: LocalizedTextValue | undefined): LocalizedTextValue => {
  const out: LocalizedTextValue = {};
  if (t?.en?.trim()) out.en = normaliseName(t.en);
  if (t?.tr?.trim()) out.tr = normaliseName(t.tr);
  return out;
};
const hasText = (t: LocalizedTextValue) => Boolean(t.en || t.tr);

// ---------------------------------------------------------------- reads
/** The steps of a class+subject by threshold (ids break ties); live ones only unless `includeArchived`. */
export const stepsOf = (db: Db, contextId: string, includeArchived = false): StepRow[] =>
  db
    .select()
    .from(classPointSteps)
    .where(includeArchived ? eq(classPointSteps.contextId, contextId) : and(eq(classPointSteps.contextId, contextId), isNull(classPointSteps.archivedAt)))
    .orderBy(asc(classPointSteps.threshold), asc(classPointSteps.id))
    .all();

/**
 * The ladder as it stood just before `endExclusive` (a report's period ends at the first instant of the next local day): the steps
 * that existed then and were not removed then, with each step's removal and "use again" history read from its audit entries
 * (`classPoints.step_archive` / `step_unarchive`), because the row only keeps the last state. A step restored today therefore
 * keeps its earlier gap, and a step made or removed exactly at the boundary belongs to the next period (third pass 2026-11-30).
 * A removal whose audit entries are gone falls back to the row's own `archivedAt`.
 */
export function ladderAt(db: Db, contextId: string, endExclusive: number): StepRow[] {
  const all = stepsOf(db, contextId, true).filter((st) => st.createdAt < endExclusive);
  if (!all.length) return [];
  const last = new Map<string, boolean>(); // step id -> active after its last change before the boundary
  const events = db
    .select({ at: auditEvents.at, id: auditEvents.id, action: auditEvents.action, entityId: auditEvents.entityId })
    .from(auditEvents)
    .where(and(eq(auditEvents.entity, 'class_point_step'), inArray(auditEvents.action, ['classPoints.step_archive', 'classPoints.step_unarchive']), inArray(auditEvents.entityId, all.map((st) => st.id))))
    .orderBy(asc(auditEvents.at), asc(auditEvents.id))
    .all();
  for (const e of events) if (e.entityId && e.at < endExclusive) last.set(e.entityId, e.action === 'classPoints.step_unarchive');
  return all.filter((st) => last.get(st.id) ?? (st.archivedAt === null || st.archivedAt >= endExclusive));
}

const reachedColumns = {
  id: classPointReached.id,
  contextId: classPointReached.contextId,
  studentId: classPointReached.studentId,
  stepId: classPointReached.stepId,
  batchId: classPointReached.batchId,
  reachedAt: classPointReached.reachedAt,
  kindSnapshot: classPointReached.kindSnapshot,
  thresholdSnapshot: classPointReached.thresholdSnapshot,
  labelSnapshotJson: classPointReached.labelSnapshotJson,
  pictureIdsSnapshotJson: classPointReached.pictureIdsSnapshotJson,
  seenAt: classPointReached.seenAt,
  privilegeState: classPointReached.privilegeState,
  plannedDate: classPointReached.plannedDate,
  doneDate: classPointReached.doneDate,
  doneAt: classPointReached.doneAt,
  takenAt: classPointReached.takenAt,
} as const;

const reachedOf = (db: Db, contextId: string, studentIds?: readonly string[]): ReachedRow[] =>
  studentIds && !studentIds.length
    ? []
    : db
        .select(reachedColumns)
        .from(classPointReached)
        .where(and(eq(classPointReached.contextId, contextId), studentIds ? inArray(classPointReached.studentId, [...studentIds]) : undefined))
        .all();

export function earnedPictureIds(db: Db, contextId: string, studentIds: readonly string[]): Set<string> {
  return new Set(reachedOf(db, contextId, studentIds).flatMap((r) =>
    r.kindSnapshot === 'character' && r.takenAt === null ? (r.pictureIdsSnapshotJson ?? []) : []));
}

const domainStep = (s: StepRow): DomainStep => ({ id: s.id, threshold: s.threshold, archived: s.archivedAt !== null });
const characterStepsWithPictures = (db: Db, ownerId: string, steps: readonly StepRow[]) =>
  stepPictureIds(db, ownerId, steps.filter((s) => s.kind === 'character').map((s) => s.id), true);
const cardStep = (s: { threshold: number; kind: C.StepKind; label: LocalizedTextValue }): C.CardStep => ({ threshold: s.threshold, kind: s.kind, label: s.label });
const rosterIds = (ctx: RequestContext, context: ContextRow): string[] => {
  const cls = getClass(ctx.db, context.classId);
  return rosterRowsOn(ctx.db, cls.id, todayFor(ctx, cls)).map((r) => r.student.id);
};

/** Changes whenever a row is reached, taken away or given back, or a step is edited (the lesson state's ETag). */
export function stepsStamp(db: Db, contextId: string, ownerId?: string): string {
  const reached = db.select({ n: count(), at: max(classPointReached.reachedAt), taken: max(classPointReached.takenAt) }).from(classPointReached).where(eq(classPointReached.contextId, contextId)).get();
  const given = db.select({ n: count() }).from(classPointReached).where(and(eq(classPointReached.contextId, contextId), isNotNull(classPointReached.takenAt))).get();
  const steps = db.select({ n: count(), at: max(classPointSteps.updatedAt) }).from(classPointSteps).where(eq(classPointSteps.contextId, contextId)).get();
  const pictureSteps = ownerId ? [...characterStepsWithPictures(db, ownerId, stepsOf(db, contextId)).keys()].sort() : [];
  const pictures = pictureSteps.length ? createHash('sha256').update(JSON.stringify(pictureSteps)).digest('base64url').slice(0, 16) : 'none';
  return `${reached?.n ?? 0}.${reached?.at ?? 0}.${reached?.taken ?? 0}.${given?.n ?? 0}.${steps?.n ?? 0}.${steps?.at ?? 0}.${pictures}`;
}

/**
 * The reward parts of the polled lesson state (positive things only). `liveGives` are the gives of the
 * running lesson that still stand (`batchId:studentId` to the time of the give, not voided): only a step one of them reached
 * is a cue, and its age is the give's own age (an offline give uploaded late is an old cue, not a fresh one; D-224).
 * `reachedIds` keeps a reward the teacher took away: the child still does not earn it again (D-221).
 */
export function lessonStepState(db: Db, contextId: string, studentIds: readonly string[], liveGives: ReadonlyMap<string, number>, now: number, ownerId?: string) {
  const live = stepsOf(db, contextId);
  const pictureSteps = ownerId ? characterStepsWithPictures(db, ownerId, live) : new Map();
  const steps: C.LadderStep[] = live.map((s) => ({
    id: s.id, threshold: s.threshold, kind: s.kind, label: s.labelJson,
    ...(s.kind === 'character' ? { hasPictures: pictureSteps.has(s.id) } : {}),
  }));
  const rows = reachedOf(db, contextId, studentIds);
  const reachedIds: Record<string, string[]> = {};
  for (const r of rows) (reachedIds[r.studentId] ??= []).push(r.stepId);
  const reached: C.ReachedCue[] = rows
    .filter((r) => r.batchId !== null && r.takenAt === null && liveGives.has(`${r.batchId}:${r.studentId}`) && now - r.reachedAt <= REACHED_CUE_WINDOW_MS)
    .sort((a, b) => a.reachedAt - b.reachedAt || a.thresholdSnapshot - b.thresholdSnapshot || (a.id < b.id ? -1 : 1))
    .map((r) => ({
      key: `${r.batchId}:${r.studentId}:${r.stepId}`,
      batchId: r.batchId!,
      studentId: r.studentId,
      stepId: r.stepId,
      kind: r.kindSnapshot,
      threshold: r.thresholdSnapshot,
      label: r.labelSnapshotJson,
      ageMs: Math.max(0, now - (liveGives.get(`${r.batchId}:${r.studentId}`) ?? r.reachedAt)),
    }));
  return { steps, reachedIds, reached };
}

/** The classroom student card's reward parts: the next step and the rewards reached (never one taken away). */
export function cardRewards(db: Db, contextId: string, studentId: string, total: number): { next: C.CardStep | null; rewards: C.CardStep[] } {
  const steps = stepsOf(db, contextId);
  const rows = reachedOf(db, contextId, [studentId]);
  const next = nextStep(steps.map(domainStep), total, rows.map((r) => r.stepId));
  const nextRow = next ? steps.find((s) => s.id === next.id) : undefined;
  return {
    next: nextRow ? cardStep({ threshold: nextRow.threshold, kind: nextRow.kind, label: nextRow.labelJson }) : null,
    rewards: rows
      .filter((r) => r.takenAt === null)
      .sort((a, b) => a.thresholdSnapshot - b.thresholdSnapshot)
      .map((r) => cardStep({ threshold: r.thresholdSnapshot, kind: r.kindSnapshot, label: r.labelSnapshotJson })),
  };
}

/**
 * The student page's reward parts (S38d, D-221, D-222): the ladder with what is next, the privileges as an owed /
 * planned / done list and the rewards reached since the child last saw the page. Positive things only: a reward the
 * teacher took away is not in the ladder, not in the list and not in `fresh`, and her reason is never read here.
 * The caller passes a class+subject it found in the student's own scope.
 */
export function studentRewards(db: Db, contextId: string, studentId: string, total: number) {
  const live = stepsOf(db, contextId);
  const rows = reachedOf(db, contextId, [studentId]);
  const have = new Set(rows.map((r) => r.stepId));
  const next = nextStep(live.map(domainStep), total, have);
  const mine = rows.filter((r) => r.takenAt === null).sort((a, b) => a.thresholdSnapshot - b.thresholdSnapshot);
  const steps: S.StudentLadderStep[] = [
    ...mine.map((r) => ({ threshold: r.thresholdSnapshot, kind: r.kindSnapshot, label: r.labelSnapshotJson, state: 'reached' as const })),
    ...live.filter((s) => !have.has(s.id)).map((s) => ({ threshold: s.threshold, kind: s.kind, label: s.labelJson, state: s.id === next?.id ? ('next' as const) : ('later' as const) })),
  ].sort((a, b) => a.threshold - b.threshold);
  const order = { owed: 0, planned: 1, done: 2 } as const;
  const privileges: S.StudentPrivilege[] = mine
    .filter((r) => r.privilegeState !== null)
    .map((r) => ({ threshold: r.thresholdSnapshot, label: r.labelSnapshotJson, state: r.privilegeState!, plannedDate: r.plannedDate, doneDate: r.doneDate, at: r.reachedAt }))
    .sort((a, b) => order[a.state] - order[b.state] || (a.state === 'planned' ? (a.plannedDate ?? '').localeCompare(b.plannedDate ?? '') : b.at - a.at))
    .map(({ at: _at, ...p }) => p);
  // A reward no give reached (`batch_id` null: a step added below the total, an undone give) is quiet: the page marks it seen but never celebrates it (S38d).
  const fresh: S.StudentFreshReward[] = mine.filter((r) => r.seenAt === null).map((r) => ({ reachedId: r.id, kind: r.kindSnapshot, threshold: r.thresholdSnapshot, label: r.labelSnapshotJson, quiet: r.batchId === null }));
  return { steps, privileges, fresh };
}

/** The child's own rewards, celebrated: marked seen. Rows of other children or other classes are skipped without a word. */
export function markRewardsSeen(db: Db, studentId: string, contextIds: readonly string[], reachedIds: readonly string[], now: number): void {
  if (!contextIds.length || !reachedIds.length) return;
  db.update(classPointReached).set({ seenAt: now })
    .where(and(eq(classPointReached.studentId, studentId), inArray(classPointReached.contextId, [...contextIds]), inArray(classPointReached.id, [...new Set(reachedIds)]), isNull(classPointReached.seenAt)))
    .run();
}

/** The class overview's reward rows per child (teacher only: a taken-away row carries the teacher's reason). */
export function rewardsByStudent(db: Db, context: ContextRow, studentIds: readonly string[]): Map<string, C.RewardRow[]> {
  const out = new Map<string, C.RewardRow[]>();
  const rows = reachedOf(db, context.id, studentIds);
  const pictures = rewardPictures(db, context.teacherId, new Set(rows.flatMap((r) => r.pictureIdsSnapshotJson ?? [])));
  // The teacher's own overview is the one place the reason is read, and only for rows she took away.
  const reasons = new Map(rows.filter((r) => r.takenAt !== null).length ? db.select({ id: classPointReached.id, reason: classPointReached.takeReason }).from(classPointReached).where(and(eq(classPointReached.contextId, context.id), isNotNull(classPointReached.takenAt))).all().map((r) => [r.id, r.reason] as const) : []);
  for (const r of rows.sort((a, b) => a.thresholdSnapshot - b.thresholdSnapshot)) {
    const list = out.get(r.studentId) ?? [];
    list.push({
      reachedId: r.id,
      stepId: r.stepId,
      kind: r.kindSnapshot,
      threshold: r.thresholdSnapshot,
      label: r.labelSnapshotJson,
      privilegeState: r.privilegeState,
      taken: r.takenAt !== null,
      takeReason: r.takenAt !== null ? (reasons.get(r.id) ?? null) : null,
      pictures: (r.pictureIdsSnapshotJson ?? []).flatMap((id) => pictures.get(id) ?? []),
    });
    out.set(r.studentId, list);
  }
  return out;
}

/** Has the student reached anything in these class+subjects? (The import revert, IMP-5.) */
export function hasReached(db: Db, studentId: string, contextIds: readonly string[]): boolean {
  if (!contextIds.length) return false;
  return Boolean(db.select({ id: classPointReached.id }).from(classPointReached).where(and(eq(classPointReached.studentId, studentId), inArray(classPointReached.contextId, [...contextIds]))).limit(1).get());
}

/**
 * For the teacher's notifications (S45, D-237): the children each give put on the owed list, with the privilege's
 * words, in this class+subject. A reward taken away since is left out (and its reason is never read here).
 */
export function privilegesOfGives(db: Db, gives: ReadonlyArray<{ contextId: string; batchId: string }>): Map<string, Array<{ studentId: string; label: LocalizedTextValue }>> {
  const out = new Map<string, Array<{ studentId: string; label: LocalizedTextValue }>>();
  const batchIds = [...new Set(gives.map((g) => g.batchId))];
  if (!batchIds.length) return out;
  const contextOf = new Map(gives.map((g) => [g.batchId, g.contextId]));
  const rows = db
    .select({ batchId: classPointReached.batchId, contextId: classPointReached.contextId, studentId: classPointReached.studentId, label: classPointReached.labelSnapshotJson })
    .from(classPointReached)
    .where(and(inArray(classPointReached.batchId, batchIds), eq(classPointReached.kindSnapshot, 'privilege'), isNull(classPointReached.takenAt)))
    .all();
  for (const r of rows) {
    if (r.batchId === null || contextOf.get(r.batchId) !== r.contextId) continue;
    out.set(r.batchId, [...(out.get(r.batchId) ?? []), { studentId: r.studentId, label: r.label }]);
  }
  return out;
}

// ---------------------------------------------------------------- the reached rule (writes)
function writeReached(ctx: RequestContext, context: ContextRow, inserts: readonly ReachedInsert[], now: number, why: string): void {
  if (!inserts.length) return;
  const byId = new Map(stepsOf(ctx.db, context.id, true).map((s) => [s.id, s]));
  const pictures = stepPictureIds(ctx.db, context.teacherId, [...new Set(inserts.map((i) => i.stepId))].filter((id) => byId.get(id)?.kind === 'character'));
  ctx.db
    .insert(classPointReached)
    .values(
      inserts.map((i) => {
        const s = byId.get(i.stepId)!;
        return {
          id: newId(),
          contextId: context.id,
          studentId: i.studentId,
          stepId: s.id,
          batchId: i.batchId,
          reachedAt: now,
          kindSnapshot: s.kind,
          thresholdSnapshot: s.threshold,
          labelSnapshotJson: s.labelJson,
          pictureIdsSnapshotJson: pictures.get(s.id) ?? null,
          seenAt: null,
          privilegeState: s.kind === 'privilege' ? ('owed' as const) : null,
          plannedDate: null,
          doneDate: null,
          takenAt: null,
          takenBy: null,
          takeReason: null,
        };
      }),
    )
    .run();
  audit(
    ctx.db,
    ctx.actor,
    { action: 'classPoints.steps_reached', entity: 'teaching_context', entityId: context.id, after: { why, celebrated: inserts[0]!.batchId !== null, rows: inserts.map((i) => ({ studentId: i.studentId, stepId: i.stepId })) } },
    now,
  );
  // S45 (D-237): a give that put children on the owed list tells the teacher of the class+subject, in ONE line for the
  // give (ids only; the names are read when the page is shown). She gave the points herself, so she is not left out as
  // the actor: the notice is for her list of things to plan. A quiet reach (a step she just added or lowered, a void, a
  // reset undone) follows her own action in the teacher area and is on the Privileges page; it sends nothing.
  const owed = new Set(inserts.filter((i) => i.batchId !== null && byId.get(i.stepId)?.kind === 'privilege').map((i) => i.studentId));
  if (owed.size) notify(ctx, { category: 'privilegeOwed', studentId: null, subjectId: context.subjectId, contextId: context.id, entity: 'class_point_batch', entityId: inserts[0]!.batchId, count: owed.size });
  // A step reached quietly (a give emits for itself) can open an achievement (S38e, D-225).
  if (inserts[0]!.batchId === null) emitStudentActivity(ctx, { source: 'classPoints', studentIds: [...new Set(inserts.map((i) => i.studentId))], contextId: context.id });
}

/** After a give wrote its events: the steps the given children reached with it (celebrated, batch id set). A minus reaches none. */
export function reachAfterGive(ctx: RequestContext, context: ContextRow, p: { batchId: string; studentIds: readonly string[]; value: number }): number {
  const steps = stepsOf(ctx.db, context.id);
  if (!steps.length || !(p.value > 0)) return 0;
  const inserts = reachedByGive(steps.map(domainStep), totalsOf(ctx.db, context.id, p.studentIds), reachedOf(ctx.db, context.id, p.studentIds), p.batchId, p.value);
  writeReached(ctx, context, inserts, ctx.now(), 'give');
  return inserts.length;
}

/**
 * After anything that is not a give (a void, a reset undone, a step added, lowered or brought back): the
 * rows nobody celebrates. `onlyStudentIds` limits it to those children; always only children in the class
 * today. Returns how many children reached something.
 */
export function reachQuietly(ctx: RequestContext, context: ContextRow, why: string, onlyStudentIds?: readonly string[]): number {
  const steps = stepsOf(ctx.db, context.id);
  if (!steps.length) return 0;
  const roster = rosterIds(ctx, context);
  const ids = onlyStudentIds ? roster.filter((id) => onlyStudentIds.includes(id)) : roster;
  if (!ids.length) return 0;
  const inserts = reachedQuietly(steps.map(domainStep), totalsOf(ctx.db, context.id, ids), reachedOf(ctx.db, context.id, ids));
  writeReached(ctx, context, inserts, ctx.now(), why);
  return new Set(inserts.map((i) => i.studentId)).size;
}

/**
 * The give screen's Undo, reached part: call it after the batch's events were voided. A row the give reached
 * stays (quietly) when the child's history without the give would still have reached the step (the peak
 * rule), otherwise it is deleted, so the step can be earned legitimately later; a privilege already done
 * stays. If the undone give was a minus, the totals it lifts reach their steps quietly.
 */
export function undoReachedRows(ctx: RequestContext, context: ContextRow, batchId: string, studentIds: readonly string[]): void {
  const roster = rosterIds(ctx, context);
  const ids = studentIds.filter((id) => roster.includes(id));
  const steps = stepsOf(ctx.db, context.id, true);
  const rows = reachedOf(ctx.db, context.id, studentIds);
  const plan = undoReached(
    steps.map(domainStep),
    totalsOf(ctx.db, context.id, ids),
    peaksOf(ctx.db, context.id, ids),
    rows.map((r) => ({ studentId: r.studentId, stepId: r.stepId, batchId: r.batchId, done: r.privilegeState === 'done', takenAway: r.takenAt !== null, thresholdSnapshot: r.thresholdSnapshot })),
    batchId,
  );
  const now = ctx.now();
  const keyOf = (r: { studentId: string; stepId: string }) => `${r.studentId}:${r.stepId}`;
  const byKey = new Map(rows.map((r) => [keyOf(r), r]));
  const removeIds = plan.remove.map((r) => byKey.get(keyOf(r))!.id);
  const unbatchIds = plan.unbatch.map((r) => byKey.get(keyOf(r))!.id);
  if (removeIds.length) ctx.db.delete(classPointReached).where(inArray(classPointReached.id, removeIds)).run();
  if (unbatchIds.length) ctx.db.update(classPointReached).set({ batchId: null }).where(inArray(classPointReached.id, unbatchIds)).run();
  writeReached(ctx, context, plan.add, now, 'undo');
  const choiceCleared: Array<{ studentId: string; pictureId: string }> = [];
  for (const removed of plan.remove) {
    const row = byKey.get(keyOf(removed))!;
    const pictureId = clearRevokedChoice(ctx.db, context, row.studentId, row.pictureIdsSnapshotJson ?? []);
    if (pictureId) choiceCleared.push({ studentId: row.studentId, pictureId });
  }
  if (removeIds.length || unbatchIds.length) {
    audit(ctx.db, ctx.actor, {
      action: 'classPoints.steps_undo', entity: 'class_point_batch', entityId: batchId,
      after: { removed: plan.remove.map((r) => ({ studentId: r.studentId, stepId: r.stepId })), kept: unbatchIds.length, ...(choiceCleared.length ? { choiceCleared } : {}) },
    }, now);
  }
}

// ---------------------------------------------------------------- the steps editor
/** A digest of the linked picture ids: the version of a step's picture list (D-223, second review). */
const pictureVersionOf = (ids: readonly string[]) => createHash('sha256').update([...ids].sort().join(',')).digest('base64url').slice(0, 12);

const stepDto = (s: StepRow, reachedBy: number, pictureIds: string[] = []): C.PointStep =>
  ({ id: s.id, threshold: s.threshold, kind: s.kind, label: s.labelJson, archived: s.archivedAt !== null, reachedBy, pictureIds, pictureVersion: pictureVersionOf(pictureIds) });

function reachedCounts(db: Db, contextId: string): Map<string, number> {
  return new Map(
    db
      .select({ stepId: classPointReached.stepId, n: count() })
      .from(classPointReached)
      .where(eq(classPointReached.contextId, contextId))
      .groupBy(classPointReached.stepId)
      .all()
      .map((r) => [r.stepId, r.n] as const),
  );
}

export function listSteps(ctx: RequestContext, contextId: string): { enabled: boolean; steps: C.PointStep[] } {
  const context = assertOwnsContext(ctx, contextId);
  if (!isModuleEnabled(ctx.db, context.id, MODULE)) return { enabled: false, steps: [] };
  ensureCharacterStarters(ctx, context.teacherId); // the steps editor offers the starting pictures too (S38d)
  const counts = reachedCounts(ctx.db, context.id);
  const all = stepsOf(ctx.db, context.id, true);
  const live = all.filter((s) => s.archivedAt === null);
  const removed = all.filter((s) => s.archivedAt !== null).sort((a, b) => a.threshold - b.threshold);
  const pictures = stepPictureIds(ctx.db, context.teacherId, all.filter((s) => s.kind === 'character').map((s) => s.id));
  return { enabled: true, steps: [...live, ...removed].map((s) => stepDto(s, counts.get(s.id) ?? 0, pictures.get(s.id))) };
}

const getStep = (db: Db, id: string): StepRow => {
  const s = db.select().from(classPointSteps).where(eq(classPointSteps.id, id)).get();
  if (!s) throw notFound('Step');
  return s;
};

const takenThreshold = () => new AppError('CONFLICT', 'Another step already has this number of points', { reason: 'STEP_THRESHOLD_TAKEN' });
const textRequired = () => new AppError('VALIDATION', 'A privilege needs its text', { reason: 'STEP_TEXT_REQUIRED' });
const stepChanged = () => new AppError('CONFLICT', 'This step was changed somewhere else', { reason: 'STEP_CHANGED' });
const picturesRequired = () => new AppError('VALIDATION', 'A character step needs at least one available picture', { reason: 'STEP_PICTURES_REQUIRED' });

function saved(ctx: RequestContext, context: ContextRow, stepId: string, quietly: number): C.StepSaved {
  const s = getStep(ctx.db, stepId);
  const pictureIds = s.kind === 'character' ? stepPictureIds(ctx.db, context.teacherId, [s.id]).get(s.id) : undefined;
  return { step: stepDto(s, reachedCounts(ctx.db, s.contextId).get(s.id) ?? 0, pictureIds), quietly };
}

function setStepPictures(ctx: RequestContext, context: ContextRow, stepId: string, kind: C.StepKind, requested: readonly string[], before: readonly string[] = []) {
  if (kind !== 'character' && requested.length) throw new AppError('VALIDATION', 'Only character steps unlock pictures', { reason: 'STEP_PICTURES_REQUIRE_CHARACTER' });
  const ids = replaceStepPictures(ctx.db, context.teacherId, stepId, requested);
  if (kind === 'character' && !stepPictureIds(ctx.db, context.teacherId, [stepId], true).has(stepId)) throw picturesRequired();
  const added = ids.filter((id) => !before.includes(id));
  if (added.length) {
    // Extend existing grants quietly, including taken ones (which stay inactive until given back).
    // Removing a link only changes future reaches; it never removes a picture from a snapshot.
    const grants = ctx.db.select({ id: classPointReached.id, pictureIdsSnapshotJson: classPointReached.pictureIdsSnapshotJson }).from(classPointReached).where(and(
      eq(classPointReached.contextId, context.id), eq(classPointReached.stepId, stepId),
      eq(classPointReached.kindSnapshot, 'character'),
    )).all();
    for (const row of grants) {
      const existing = row.pictureIdsSnapshotJson ?? [];
      const merged = [...new Set([...existing, ...added])];
      if (merged.length !== existing.length) {
        ctx.db.update(classPointReached).set({ pictureIdsSnapshotJson: merged }).where(eq(classPointReached.id, row.id)).run();
      }
    }
  }
  return ids;
}

export function createStep(ctx: RequestContext, input: In<typeof C.createPointStep>): C.StepSaved {
  return tx(ctx.db, () => {
    const { context } = writableContext(ctx, input.contextId);
    const live = stepsOf(ctx.db, context.id);
    if (live.length >= MAX_LIVE_STEPS) throw new AppError('CONFLICT', 'The class already has the most steps', { reason: 'TOO_MANY_STEPS' });
    if (!thresholdAvailable(live.map(domainStep), input.threshold)) throw takenThreshold();
    const label = input.kind === 'privilege' ? cleanLabel(input.label) : {};
    if (input.kind === 'privilege' && !hasText(label)) throw textRequired();
    const now = ctx.now();
    const id = newId();
    ctx.db.insert(classPointSteps).values({ id, contextId: context.id, threshold: input.threshold, kind: input.kind, labelJson: label, archivedAt: null, createdBy: userId(ctx), createdAt: now, updatedAt: now }).run();
    const pictureIds = setStepPictures(ctx, context, id, input.kind, input.pictureIds ?? []);
    audit(ctx.db, ctx.actor, { action: 'classPoints.step_create', entity: 'class_point_step', entityId: id, after: { contextId: context.id, threshold: input.threshold, kind: input.kind, label, pictureIds } }, now);
    return saved(ctx, context, id, reachQuietly(ctx, context, 'step_added'));
  });
}

export function updateStep(ctx: RequestContext, input: In<typeof C.updatePointStep>): C.StepSaved {
  return tx(ctx.db, () => {
    const step = getStep(ctx.db, input.stepId);
    const { context } = writableContext(ctx, step.contextId);
    // A removed step takes one change only: its pictures, so the teacher can fix them before using it again.
    const removed = step.archivedAt !== null;
    if (removed && (step.kind !== 'character' || input.pictureIds === undefined || input.threshold !== undefined || input.kind !== undefined || input.label !== undefined)) {
      throw new AppError('CONFLICT', 'This step was removed', { reason: 'STEP_REMOVED' });
    }
    // A picture list built on an older state (another tab, an administrator's removal) must not grant what someone unlinked.
    // EVERY replacement of the links needs the version the editor opened with: an explicit list, and a kind change (it replaces
    // the links implicitly). An editor from before the version (an old open tab) sends none and is told to open the step again;
    // a threshold or words change replaces nothing and stays independent of the links (third pass 2026-11-30, D-223).
    if (input.pictureIds !== undefined || (input.kind !== undefined && input.kind !== step.kind)) {
      if (input.pictureVersion === undefined || input.pictureVersion !== pictureVersionOf(stepPictureIds(ctx.db, context.teacherId, [step.id]).get(step.id) ?? [])) throw stepChanged();
    }
    const kind = input.kind ?? step.kind;
    if (kind !== step.kind && (reachedCounts(ctx.db, context.id).get(step.id) ?? 0) > 0) throw new AppError('CONFLICT', 'A step children have reached cannot change kind', { reason: 'STEP_KIND_LOCKED' });
    const threshold = input.threshold ?? step.threshold;
    if (threshold !== step.threshold && !thresholdAvailable(stepsOf(ctx.db, context.id).map(domainStep), threshold, step.id)) throw takenThreshold();
    const label = kind === 'privilege' ? cleanLabel(input.label ?? step.labelJson) : {};
    if (kind === 'privilege' && !hasText(label)) throw textRequired();
    const now = ctx.now();
    const beforePictures = stepPictureIds(ctx.db, context.teacherId, [step.id]).get(step.id) ?? [];
    ctx.db.update(classPointSteps).set({ threshold, kind, labelJson: label, updatedAt: now }).where(eq(classPointSteps.id, step.id)).run();
    const requested = input.pictureIds ?? (kind !== step.kind ? [] : undefined);
    const pictureIds = requested ? setStepPictures(ctx, context, step.id, kind, requested, beforePictures) : beforePictures;
    if (!requested && kind === 'character' && !stepPictureIds(ctx.db, context.teacherId, [step.id], true).has(step.id)) throw picturesRequired();
    // A privilege still waiting shows the corrected words; a done one keeps what it said.
    if (kind === 'privilege' && JSON.stringify(label) !== JSON.stringify(step.labelJson)) {
      ctx.db.update(classPointReached).set({ labelSnapshotJson: label }).where(and(eq(classPointReached.stepId, step.id), isNull(classPointReached.doneDate))).run();
    }
    audit(ctx.db, ctx.actor, { action: 'classPoints.step_update', entity: 'class_point_step', entityId: step.id, before: { threshold: step.threshold, kind: step.kind, label: step.labelJson, pictureIds: beforePictures }, after: { threshold, kind, label, pictureIds } }, now);
    return saved(ctx, context, step.id, removed ? 0 : reachQuietly(ctx, context, 'step_changed'));
  });
}

export function setStepArchived(ctx: RequestContext, stepId: string, archived: boolean): C.StepSaved {
  return tx(ctx.db, () => {
    const step = getStep(ctx.db, stepId);
    const { context } = writableContext(ctx, step.contextId);
    let quietly = 0;
    if ((step.archivedAt !== null) !== archived) {
      const live = stepsOf(ctx.db, context.id);
      if (!archived) {
        if (live.length >= MAX_LIVE_STEPS) throw new AppError('CONFLICT', 'The class already has the most steps', { reason: 'TOO_MANY_STEPS' });
        if (!thresholdAvailable(live.map(domainStep), step.threshold)) throw takenThreshold();
        // Children reach a character step quietly the moment it is back: it needs a picture they can choose (admin removal may have emptied it).
        if (step.kind === 'character' && !stepPictureIds(ctx.db, context.teacherId, [step.id], true).has(step.id)) throw picturesRequired();
      }
      const now = ctx.now();
      ctx.db.update(classPointSteps).set({ archivedAt: archived ? now : null, updatedAt: now }).where(eq(classPointSteps.id, step.id)).run();
      audit(ctx.db, ctx.actor, { action: archived ? 'classPoints.step_archive' : 'classPoints.step_unarchive', entity: 'class_point_step', entityId: step.id }, now);
      if (!archived) quietly = reachQuietly(ctx, context, 'step_back');
    }
    return saved(ctx, context, step.id, quietly);
  });
}

/** How many children would reach something at once if a step had this threshold (and whether the number is free). */
export function previewStep(ctx: RequestContext, contextId: string, threshold: number, stepId: string | undefined): { children: number; available: boolean } {
  const context = assertOwnsContext(ctx, contextId);
  if (!isModuleEnabled(ctx.db, context.id, MODULE)) return { children: 0, available: true };
  const live = stepsOf(ctx.db, context.id).map(domainStep);
  const available = thresholdAvailable(live, threshold, stepId);
  if (!available) return { children: 0, available };
  const edited = stepId ? getStep(ctx.db, stepId) : null;
  if (edited && edited.contextId !== context.id) throw notFound('Step');
  const after = [...live.filter((s) => s.id !== stepId), { id: stepId ?? 'new', threshold }];
  const ids = rosterIds(ctx, context);
  return { children: childrenReachingAtOnce(after, totalsOf(ctx.db, context.id, ids), reachedOf(ctx.db, context.id, ids)), available };
}

// ---------------------------------------------------------------- privileges: the owed list

export function listPrivileges(ctx: RequestContext, contextId: string) {
  const context = assertOwnsContext(ctx, contextId);
  const cls = getClass(ctx.db, context.classId);
  const today = todayFor(ctx, cls);
  const timezone = effectiveTimezone(ctx.db, cls);
  if (!isModuleEnabled(ctx.db, context.id, MODULE)) return { enabled: false, today, timezone, items: [] };
  const roster = rosterRowsOn(ctx.db, cls.id, today);
  const names = new Map(roster.map((r) => [r.student.id, r.student.fullName]));
  const rows = reachedOf(ctx.db, context.id, [...names.keys()]).filter((r) => r.privilegeState !== null && r.takenAt === null);
  const item = (r: ReachedRow): C.PrivilegeItem => ({
    reachedId: r.id,
    studentId: r.studentId,
    fullName: names.get(r.studentId) ?? '',
    threshold: r.thresholdSnapshot,
    label: r.labelSnapshotJson,
    state: r.privilegeState!,
    plannedDate: r.plannedDate,
    doneDate: r.doneDate,
    reachedAt: r.reachedAt,
  });
  const by = (state: C.PrivilegeState) => rows.filter((r) => r.privilegeState === state);
  const name = (r: ReachedRow) => names.get(r.studentId) ?? '';
  const owed = by('owed').sort((a, b) => a.reachedAt - b.reachedAt || compareNames(name(a), name(b)));
  const planned = by('planned').sort((a, b) => (a.plannedDate ?? '').localeCompare(b.plannedDate ?? '') || compareNames(name(a), name(b)));
  const done = by('done').sort((a, b) => (b.doneDate ?? '').localeCompare(a.doneDate ?? '') || compareNames(name(a), name(b)));
  return { enabled: true, today, timezone, items: [...owed, ...planned, ...done].map(item) };
}

/** The tile badge: privileges waiting across the teacher's class+subjects with the module on (children in the class today). */
export function privilegesOwed(ctx: RequestContext): { owed: number } {
  const tid = requireUser(ctx).id;
  // The same scope as the teacher's own context list (`myContexts`): a class or school year that is archived is not on the
  // privileges page, so its owed rewards are not on the badge either (Astra review 2026-11-30).
  const contexts = ctx.db
    .select({ context: teachingContexts })
    .from(teachingContexts)
    .innerJoin(classes, eq(classes.id, teachingContexts.classId))
    .innerJoin(schoolYears, eq(schoolYears.id, classes.schoolYearId))
    .where(and(eq(teachingContexts.teacherId, tid), isNull(teachingContexts.endedAt), isNull(classes.archivedAt), isNull(schoolYears.archivedAt)))
    .all()
    .map((r) => r.context);
  const enabled = moduleEnabledLookup(ctx.db, contexts.map((c) => c.id));
  let owed = 0;
  for (const context of contexts) {
    if (!enabled(context.id, MODULE)) continue;
    const ids = rosterIds(ctx, context);
    owed += reachedOf(ctx.db, context.id, ids).filter((r) => r.privilegeState === 'owed' && r.takenAt === null).length;
  }
  return { owed };
}

function ownReached(ctx: RequestContext, reachedId: string): { row: ReachedRow; context: ContextRow } {
  const row = ctx.db.select(reachedColumns).from(classPointReached).where(eq(classPointReached.id, reachedId)).get();
  if (!row) throw notFound('Reward');
  const { context } = writableContext(ctx, row.contextId);
  return { row, context };
}

export function setPrivilegeState(ctx: RequestContext, input: In<typeof C.setPrivilegeState>) {
  return tx(ctx.db, () => {
    const { row, context } = ownReached(ctx, input.reachedId);
    if (row.privilegeState === null) throw new AppError('CONFLICT', 'This reward is not a privilege', { reason: 'NOT_A_PRIVILEGE' });
    if (row.takenAt !== null) throw new AppError('CONFLICT', 'This reward was taken away', { reason: 'REWARD_TAKEN_AWAY' });
    const cls = getClass(ctx.db, context.classId);
    const today = localDate(ctx.now(), effectiveTimezone(ctx.db, cls));
    const wasDone = row.privilegeState === 'done';
    let patch: Partial<ReachedRow>;
    if (input.state === 'owed') patch = { privilegeState: 'owed', plannedDate: null, doneDate: null, doneAt: null };
    else if (input.state === 'planned') {
      if (!input.date) throw new AppError('VALIDATION', 'Choose a day', { reason: 'DATE_REQUIRED' });
      if (input.date < today) throw new AppError('VALIDATION', 'Choose today or a later day', { reason: 'DATE_IN_THE_PAST' });
      patch = { privilegeState: 'planned', plannedDate: input.date, doneDate: null, doneAt: null };
    } else {
      const doneOn = input.date ?? today;
      if (doneOn > today) throw new AppError('VALIDATION', 'A privilege cannot be done in the future', { reason: 'DATE_IN_THE_FUTURE' });
      // `done_date` is the day the teacher sees (she may pick an earlier one); `done_at` is when she ticked it, from the server clock (S38e review: "Start fresh" asks when it happened, not which day it is called).
      // Correcting the day of a privilege that is already done is not a new completion: the instant stays the one it was ticked at (third pass 2026-11-30, M6).
      patch = { privilegeState: 'done', doneDate: doneOn, doneAt: wasDone ? row.doneAt : ctx.now() };
    }
    ctx.db.update(classPointReached).set(patch).where(eq(classPointReached.id, row.id)).run();
    // Only the transition into done is an event for the achievements; saving a done privilege again (a date correction) emits nothing.
    if (patch.privilegeState === 'done' && !wasDone) emitStudentActivity(ctx, { source: 'classPoints', studentIds: [row.studentId], contextId: context.id });
    audit(ctx.db, ctx.actor, { action: 'classPoints.privilege', entity: 'class_point_reached', entityId: row.id, before: { state: row.privilegeState }, after: { state: patch.privilegeState, plannedDate: patch.plannedDate ?? null, doneDate: patch.doneDate ?? null } }, ctx.now());
    return { ok: true as const };
  });
}

// ---------------------------------------------------------------- taking a reward away by hand
export function takeAway(ctx: RequestContext, reachedId: string, reason: string) {
  return tx(ctx.db, () => {
    const { row, context } = ownReached(ctx, reachedId);
    if (row.takenAt !== null) throw new AppError('CONFLICT', 'This reward was already taken away', { reason: 'REWARD_TAKEN_AWAY' });
    const now = ctx.now();
    ctx.db.update(classPointReached).set({ takenAt: now, takenBy: userId(ctx), takeReason: reason }).where(eq(classPointReached.id, row.id)).run();
    const choiceCleared = clearRevokedChoice(ctx.db, context, row.studentId, row.pictureIdsSnapshotJson ?? []);
    // The reason is the teacher's alone: not in the audit entry either.
    audit(ctx.db, ctx.actor, { action: 'classPoints.reward_take_away', entity: 'class_point_reached', entityId: row.id, after: { studentId: row.studentId, stepId: row.stepId, ...(choiceCleared ? { choiceCleared } : {}) } }, now);
    return { ok: true as const };
  });
}

export function giveBack(ctx: RequestContext, reachedId: string) {
  return tx(ctx.db, () => {
    const { row } = ownReached(ctx, reachedId);
    if (row.takenAt === null) return { ok: true as const };
    ctx.db.update(classPointReached).set({ takenAt: null, takenBy: null, takeReason: null }).where(eq(classPointReached.id, row.id)).run();
    audit(ctx.db, ctx.actor, { action: 'classPoints.reward_give_back', entity: 'class_point_reached', entityId: row.id, after: { studentId: row.studentId, stepId: row.stepId } }, ctx.now());
    return { ok: true as const };
  });
}

/**
 * What reports and the achievement rules may read of one reached reward (S38e, D-225): when and what, and for a
 * privilege its state and done date. The teacher's reason for taking a reward away, who took it and the
 * `taken_*` mark are never part of it.
 */
export interface ReachedFact {
  studentId: string;
  stepId: string;
  kind: C.StepKind;
  threshold: number;
  label: LocalizedTextValue;
  reachedAt: number;
  privilegeState: ReachedRow['privilegeState'];
  doneDate: string | null;
  /** When the teacher ticked it done (server clock); null for a row done before this was recorded. */
  doneAt: number | null;
}

export function reachedFactsOf(db: Db, contextId: string, studentIds?: readonly string[]): ReachedFact[] {
  return reachedOf(db, contextId, studentIds).map((r) => ({
    studentId: r.studentId,
    stepId: r.stepId,
    kind: r.kindSnapshot,
    threshold: r.thresholdSnapshot,
    label: r.labelSnapshotJson,
    reachedAt: r.reachedAt,
    privilegeState: r.privilegeState,
    doneDate: r.doneDate,
    doneAt: r.doneAt,
  }));
}
