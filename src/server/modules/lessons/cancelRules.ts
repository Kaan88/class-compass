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
import { and, asc, desc, eq, getTableColumns, gte, lt, sql } from 'drizzle-orm';
import { LESSON_CANCEL_WINDOW_MS, type LessonCancelBlock } from '../../../shared/lessonCancel.ts';
import type { Db } from '../../db/client.ts';
import { auditEvents } from '../../db/schema.ts';
import type { RequestContext } from '../../lib/context.ts';
import type { LessonRow } from './endSteps.ts';

export interface LessonCancelRule {
  /** The kinds of records people made in the lesson since it started (a pure read, part of the classroom poll: keep it cheap). */
  blockedBy: (db: Db, lesson: LessonRow) => readonly LessonCancelBlock[];
  /** Inside the cancelling transaction; the lesson is already `cancelled`. Returns counts only, for the audit row (never who: SEC-3). */
  undo?: (ctx: RequestContext, lesson: LessonRow, opId: string) => Record<string, number>;
}

const rules: Array<{ module: string; rule: LessonCancelRule }> = [];
export function registerLessonCancelRule(module: string, rule: LessonCancelRule): void {
  if (!rules.some((r) => r.module === module)) rules.push({ module, rule });
}

/** Why this lesson cannot be cancelled: every kind of record made in it, each once. */
export const cancelBlocks = (db: Db, lesson: LessonRow): LessonCancelBlock[] => [...new Set(rules.flatMap((r) => r.rule.blockedBy(db, lesson)))];

/** Undoes the start in every module; the counts by module, for the audit. */
export function undoStart(ctx: RequestContext, lesson: LessonRow, opId: string): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const { module, rule } of rules) if (rule.undo) out[module] = rule.undo(ctx, lesson, opId);
  return out;
}

/** What the classroom knows about cancelling (lesson state): null unless the lesson runs and is in its first minutes. */
export function cancelStateOf(db: Db, lesson: LessonRow, now: number): { until: number; blockedBy: LessonCancelBlock[] } | null {
  const until = lesson.startedAt + LESSON_CANCEL_WINDOW_MS;
  return lesson.status === 'active' && now < until ? { until, blockedBy: cancelBlocks(db, lesson) } : null;
}

/** The order rows were written in: many audit rows of one command share a time. */
const seq = sql<number>`audit_events.rowid`;
const auditColumns = { ...getTableColumns(auditEvents), seq };
export type OrderedAudit = typeof auditEvents.$inferSelect & { seq: number };

/**
 * The audit rows of one kind of record written since the lesson started, oldest first. `byStart`: written by the start
 * command itself (its opId is the lesson's id). That is how the values from before the start are known, also for a lesson
 * started before D-360.
 */
export function auditsSinceStart(db: Db, lesson: LessonRow, entity: string, entityId?: string): Array<OrderedAudit & { byStart: boolean }> {
  return db
    .select(auditColumns)
    .from(auditEvents)
    .where(and(gte(auditEvents.at, lesson.startedAt), eq(auditEvents.entity, entity), entityId ? eq(auditEvents.entityId, entityId) : undefined))
    .orderBy(asc(seq))
    .all()
    .map((r) => ({ ...r, byStart: r.opId === lesson.id }));
}

/** The last audit row of a record written before `before`, or undefined. */
export const auditBefore = (db: Db, entity: string, entityId: string, before: number): OrderedAudit | undefined =>
  db
    .select(auditColumns)
    .from(auditEvents)
    .where(and(eq(auditEvents.entity, entity), eq(auditEvents.entityId, entityId), lt(seq, before)))
    .orderBy(desc(seq))
    .limit(1)
    .get();
