/**
 * Class Points ledger reads (S38a/S38b, D-219): every child's total and peak in one class+subject, from
 * `class_point_events` and `class_point_resets`. Shared by `service.ts` (gives, lesson state, history) and
 * `steps.ts` (the reached rule). Reads only; the writes stay in `service.ts` (single owner, test-enforced:
 * these two files are the owners of the ledger tables).
 */
import { and, asc, eq, inArray, isNull, max } from 'drizzle-orm';
import { classPeaks, classTotals, type PointEvent, type PointReset } from '../../../domain/classPoints.ts';
import type { LocalizedTextValue } from '../../../shared/contracts/define.ts';
import type { Db } from '../../db/client.ts';
import { classPointEvents, classPointResets } from '../../db/schema.ts';

function ledgerOf(db: Db, contextId: string): { events: PointEvent[]; resets: PointReset[] } {
  const events = db
    .select({ studentId: classPointEvents.studentId, seq: classPointEvents.seq, value: classPointEvents.value, voidedAt: classPointEvents.voidedAt })
    .from(classPointEvents)
    .where(eq(classPointEvents.contextId, contextId))
    .all();
  const resets = db
    .select({ studentId: classPointResets.studentId, afterSeq: classPointResets.afterSeq, undoneAt: classPointResets.undoneAt })
    .from(classPointResets)
    .where(eq(classPointResets.contextId, contextId))
    .all();
  return {
    events: events.map((e) => ({ studentId: e.studentId, seq: e.seq, value: e.value, voided: e.voidedAt !== null })),
    resets: resets.map((r) => ({ studentId: r.studentId, afterSeq: r.afterSeq, undone: r.undoneAt !== null })),
  };
}

/**
 * Every child's total in this class+subject (one pass over its ledger). With `studentIds` (the children in
 * the class on the day) the map holds exactly those, so a child who left the class is never sent to a screen.
 */
export function totalsOf(db: Db, contextId: string, studentIds?: readonly string[]): Map<string, number> {
  const { events, resets } = ledgerOf(db, contextId);
  return classTotals(events, resets, studentIds);
}

/** Every child's highest running total over the whole history (the Undo rule of reached steps, decision 10). */
export function peaksOf(db: Db, contextId: string, studentIds?: readonly string[]): Map<string, number> {
  const { events, resets } = ledgerOf(db, contextId);
  return classPeaks(events, resets, studentIds);
}

/** The highest `seq` of the class+subject's ledger (0 when empty). */
export const lastSeq = (db: Db, contextId: string): number => db.select({ m: max(classPointEvents.seq) }).from(classPointEvents).where(eq(classPointEvents.contextId, contextId)).get()?.m ?? 0;

/**
 * The gives of one lesson that still stand, as `batchId:studentId` keys: a child's line taken back (Undo, or a void in
 * the teacher area) is not here, so a step her give reached stops being a cue to celebrate (D-224).
 */
export function lessonLiveGives(db: Db, lessonId: string): Set<string> {
  return new Set(
    db
      .select({ batchId: classPointEvents.batchId, studentId: classPointEvents.studentId })
      .from(classPointEvents)
      .where(and(eq(classPointEvents.lessonId, lessonId), isNull(classPointEvents.voidedAt)))
      .all()
      .map((r) => `${r.batchId}:${r.studentId}`),
  );
}

/** What the reports and the achievement rules may read of one live give (never a void reason, never who gave it). */
export interface LiveGive {
  studentId: string;
  ruleId: string;
  value: number;
  localDate: string;
  occurredAt: number;
  label: LocalizedTextValue;
  icon: string;
}

/**
 * The live (not voided) gives of one class+subject, resets ignored: a reset restarts the total, not what was
 * earned or given (S38e, D-225). Oldest first by `seq`. Reports and the achievements facts read the ledger only here.
 */
export function liveGivesOf(db: Db, contextId: string, studentIds?: readonly string[]): LiveGive[] {
  if (studentIds && !studentIds.length) return [];
  return db
    .select()
    .from(classPointEvents)
    .where(and(eq(classPointEvents.contextId, contextId), isNull(classPointEvents.voidedAt), studentIds ? inArray(classPointEvents.studentId, [...studentIds]) : undefined))
    .orderBy(asc(classPointEvents.seq))
    .all()
    .map((e) => ({ studentId: e.studentId, ruleId: e.ruleId, value: e.value, localDate: e.localDate, occurredAt: e.occurredAt, label: e.labelSnapshotJson, icon: e.iconSnapshot }));
}
