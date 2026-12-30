/**
 * What cancelling a lesson has to know from the modules (D-360). A module that stores something for a lesson, or whose
 * records a person makes during one, declares a `lessonCancel` rule in its manifest:
 *
 * - `blockedBy`: did a person record something in this lesson after its start? Then it cannot be cancelled: nothing a
 *   teacher or a child recorded is ever deleted or left behind uncounted. What was taken back (Undo) does not block.
 * - `undo`: put back what the start itself wrote, where nobody changed it since, and close what must not count.
 *
 * The rules run whether or not the module is switched on for the class+subject now: it may have been on a minute ago.
 */
import { and, asc, eq, getTableColumns, gt, gte, or, sql, type SQL } from 'drizzle-orm';
import type { AttendanceStatus } from '../../../domain/attendance.ts';
import { LESSON_CANCEL_WINDOW_MS, type LessonCancelBlock } from '../../../shared/lessonCancel.ts';
import type { Db } from '../../db/client.ts';
import { auditEvents } from '../../db/schema.ts';
import type { RequestContext } from '../../lib/context.ts';
import type { LessonRow } from './endSteps.ts';

export interface LessonCancelRule {
  /** The kinds of records people made in the lesson since it started (a pure read, part of the classroom poll: keep it cheap). */
  blockedBy: (db: Db, lesson: LessonRow) => readonly LessonCancelBlock[];
  /** Default 0; attendance runs after the other modules so it can see which ticks remain. */
  undoOrder?: number;
  /** Inside the cancelling transaction; the lesson is already `cancelled`. Returns counts only, for the audit row (never who: SEC-3). */
  undo?: (ctx: RequestContext, lesson: LessonRow, opId: string) => Record<string, number>;
  /** Would putting back this child's attendance hide something people recorded today? Then the mark stays as it is. */
  keepsAttendance?: (db: Db, lesson: LessonRow, change: AttendanceBack) => boolean;
}
/** A daily attendance mark a cancel is about to put back; `status` null = it was not recorded. */
export interface AttendanceBack {
  classId: string;
  date: string;
  studentId: string;
  status: AttendanceStatus | null;
}

const rules: Array<{ module: string; rule: LessonCancelRule }> = [];
export function registerLessonCancelRule(module: string, rule: LessonCancelRule): void {
  if (!rules.some((r) => r.module === module)) rules.push({ module, rule });
}

/**
 * Why this lesson cannot be cancelled: every kind of record made in it, each once. `other` is left out beside `assistant`:
 * the two together, right after a duty was ticked, would hint at the automatic achievement the tick earned.
 */
export function cancelBlocks(db: Db, lesson: LessonRow): LessonCancelBlock[] {
  const kinds = new Set(rules.flatMap((r) => r.rule.blockedBy(db, lesson)));
  if (kinds.has('assistant')) kinds.delete('other');
  return [...kinds];
}

/** Does any module need this mark to stay as it is? */
export const attendanceKept = (db: Db, lesson: LessonRow, change: AttendanceBack): boolean => rules.some((r) => r.rule.keepsAttendance?.(db, lesson, change));

/** Undoes the start in every module; the counts by module, for the audit. */
export function undoStart(ctx: RequestContext, lesson: LessonRow, opId: string): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const { module, rule } of [...rules].sort((a, b) => (a.rule.undoOrder ?? 0) - (b.rule.undoOrder ?? 0))) {
    if (rule.undo) out[module] = rule.undo(ctx, lesson, opId);
  }
  return out;
}

/** What the classroom knows about cancelling (lesson state): null unless the lesson runs and is in its first minutes. */
export function cancelStateOf(db: Db, lesson: LessonRow, now: number): { until: number; blockedBy: LessonCancelBlock[] } | null {
  const until = lesson.startedAt + LESSON_CANCEL_WINDOW_MS;
  return lesson.status === 'active' && now < until ? { until, blockedBy: cancelBlocks(db, lesson) } : null;
}

/** The order rows were written in: many audit rows of one command share a time. */
export const auditSeq = sql<number>`audit_events.rowid`;
export const auditColumns = { ...getTableColumns(auditEvents), seq: auditSeq };
export type OrderedAudit = typeof auditEvents.$inferSelect & { seq: number };

const isStartAudit = (lessonId: string) =>
  and(eq(auditEvents.entity, 'lesson'), eq(auditEvents.entityId, lessonId), eq(auditEvents.action, 'lesson.start'));

/** Where a lesson's start stands in the audit log: its own row, the last one its command wrote. */
export const startSeq = (db: Db, lessonId: string): number | undefined =>
  db.select({ seq: auditSeq }).from(auditEvents).where(isStartAudit(lessonId)).get()?.seq;

/** If a legacy start has no attendance flag, keep the mark rather than guess that nobody saw it. */
export const startAttendanceUse = (db: Db, lessonId: string) =>
  db.select({ seq: auditSeq, attendanceOff: sql<number | null>`json_type(${auditEvents.afterJson}, '$.attendanceOn') = 'false'` })
    .from(auditEvents).where(isStartAudit(lessonId)).get();

/**
 * "Written after this lesson started", by the order of the rows, never by their time: a server clock that was set back
 * must not hide a record. The time decides only if the start left no audit row.
 */
export function afterStart(db: Db, lesson: Pick<LessonRow, 'id' | 'startedAt'>): SQL {
  const start = startSeq(db, lesson.id);
  return start === undefined ? gte(auditEvents.at, lesson.startedAt) : gt(auditSeq, start);
}

/**
 * The audit rows of one kind of record written since the lesson started, oldest first. `byStart`: written by the start
 * command itself (its opId is the lesson's id). That is how the values from before the start are known, also for a lesson
 * started before D-360.
 */
export function auditsSinceStart(db: Db, lesson: LessonRow, entity: string, entityId?: string): Array<OrderedAudit & { byStart: boolean }> {
  return db
    .select(auditColumns)
    .from(auditEvents)
    .where(and(eq(auditEvents.entity, entity), entityId ? eq(auditEvents.entityId, entityId) : undefined, or(eq(auditEvents.opId, lesson.id), afterStart(db, lesson))))
    .orderBy(asc(auditSeq))
    .all()
    .map((r) => ({ ...r, byStart: r.opId === lesson.id }));
}

/**
 * What was done to any record of one kind after the start. For a poll: it reads only the few rows written since (the `+`
 * keeps SQLite from walking the whole history of that kind instead).
 */
export const actionsAfterStart = (db: Db, lesson: LessonRow, entity: string): OrderedAudit[] =>
  db
    .select(auditColumns)
    .from(auditEvents)
    .where(and(afterStart(db, lesson), sql`+${auditEvents.entity} = ${entity}`))
    .orderBy(asc(auditSeq))
    .all();
