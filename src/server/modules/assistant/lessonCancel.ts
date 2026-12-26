/**
 * Cancelling a lesson and the assistant's duties (D-360). The ticks are per class+subject and day (D-100). Those given on
 * the start screen go back to what they were, where nobody ticked or unticked them since; a tick given during the lesson
 * is a record and rules the cancel out. Whose turn it is follows the attendance that is put back (D-065, D-068), and the
 * week's plan is not the lesson's. In a colleague's class+subject the replacement may have ticks by now: attendance that
 * would take the day from that child stays (`keepsAttendance`), or the ticks would no longer be seen.
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { assistantDutyChecks, teachingContexts } from '../../db/schema.ts';
import { audit } from '../../lib/audit.ts';
import { auditsSinceStart, type LessonCancelRule } from '../lessons/cancelRules.ts';
import type { LessonRow } from '../lessons/endSteps.ts';
import { hidesDutyTicks } from './service.ts';

type Tick = { date: string; studentId: string; responsibilityId: string };
interface Change {
  tick: Tick;
  /** What the first change of the start set (null: the start did not touch it). */
  start: boolean | null;
  /** Somebody ticked or unticked it after the start. */
  later: boolean;
}

/** The duty changes of this class+subject since the lesson started, one entry per duty and child. */
function changesOf(db: Db, lesson: LessonRow): Change[] {
  const out = new Map<string, Change>();
  for (const a of auditsSinceStart(db, lesson, 'teaching_context', lesson.contextId)) {
    if (a.action !== 'assistant.duty_check' && a.action !== 'assistant.duty_uncheck') continue;
    const tick = JSON.parse(a.afterJson!) as Tick;
    const key = `${tick.date}:${tick.studentId}:${tick.responsibilityId}`;
    const c = out.get(key) ?? { tick, start: null, later: false };
    if (!a.byStart) c.later = true;
    else if (c.start === null) c.start = a.action === 'assistant.duty_check';
    out.set(key, c);
  }
  return [...out.values()];
}

const rowOf = (db: Db, lesson: LessonRow, t: Tick) =>
  db
    .select()
    .from(assistantDutyChecks)
    .where(and(eq(assistantDutyChecks.contextId, lesson.contextId), eq(assistantDutyChecks.localDate, t.date), eq(assistantDutyChecks.studentId, t.studentId), eq(assistantDutyChecks.responsibilityId, t.responsibilityId)))
    .get();

export const assistantCancel: LessonCancelRule = {
  blockedBy: (db, lesson) => (changesOf(db, lesson).some((c) => c.later && rowOf(db, lesson, c.tick)?.uncheckedAt === null) ? ['assistant'] : []),
  undo: (ctx, lesson, opId) => {
    const now = ctx.now();
    let duties = 0;
    for (const { tick, start, later } of changesOf(ctx.db, lesson)) {
      const row = rowOf(ctx.db, lesson, tick);
      if (start === null || later || !row) continue;
      // Ticked again keeps the time it was first ticked; an unticked row stays, as Untick does (D-100).
      ctx.db.update(assistantDutyChecks).set({ uncheckedAt: start ? now : null }).where(eq(assistantDutyChecks.id, row.id)).run();
      audit(ctx.db, ctx.actor, { action: start ? 'assistant.duty_uncheck' : 'assistant.duty_check', entity: 'teaching_context', entityId: lesson.contextId, opId, after: tick }, now);
      duties += 1;
    }
    return { duties };
  },
  keepsAttendance: (db, _lesson, { classId, date, studentId, status }) =>
    db
      .select({ id: teachingContexts.id })
      .from(teachingContexts)
      .where(and(eq(teachingContexts.classId, classId), isNull(teachingContexts.endedAt)))
      .all()
      .some((c) => hidesDutyTicks(db, c.id, date, studentId, status)),
};
