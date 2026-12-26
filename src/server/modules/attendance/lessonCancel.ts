/**
 * D-360: daily marks belong to the class's day, not to a lesson. Put back what cancelled starts wrote, but never
 * roll back a person's later change or confirmation, or a mark a later, uncancelled lesson used.
 */
import { and, asc, eq, getTableColumns, or, sql } from 'drizzle-orm';
import type { AttendanceStatus } from '../../../domain/attendance.ts';
import { attendanceDaily, attendanceLessonExceptions, auditEvents, lessons, users } from '../../db/schema.ts';
import { requireUser } from '../../lib/context.ts';
import { attendanceKept, startSeq, type LessonCancelRule } from '../lessons/cancelRules.ts';
import { isModuleEnabled } from '../school/modules.ts';
import { rosterRowsOn } from '../students/service.ts';
import { restoreDailyCore } from './service.ts';

type Snapshot = { classId: string; status: AttendanceStatus | null; note: string | null; recordedBy?: string; recordedAt?: number };
const seq = sql<number>`audit_events.rowid`;

export const attendanceCancel: LessonCancelRule = {
  // A mark for this lesson only (ATT-2) is a record of the lesson. A change of the day's attendance is not: it stays.
  blockedBy: (db, lesson) => (db.select({ s: attendanceLessonExceptions.studentId }).from(attendanceLessonExceptions).where(eq(attendanceLessonExceptions.lessonId, lesson.id)).limit(1).get() ? ['attendance'] : []),
  // Duty ticks belonging to this start are undone before checking whether attendance would hide any remaining ticks.
  undoOrder: 1,
  undo: (ctx, lesson, opId) => {
    const db = ctx.db;
    const day = db.select().from(lessons).where(and(eq(lessons.classId, lesson.classId), eq(lessons.localDate, lesson.localDate))).all()
      .map((l) => ({ ...l, seq: startSeq(db, l.id) }));
    const here = day.find((l) => l.id === lesson.id)!;
    const later = (a: typeof here, b: typeof here) => a.seq !== undefined && b.seq !== undefined ? a.seq > b.seq : a.startedAt > b.startedAt;
    const cancelled = new Map(day.filter((l) => l.status === 'cancelled').map((l) => [l.id, l]));
    // A real later lesson is a fence even if it didn't write a mark. A cancelled one is not a fence.
    const used = day.filter((l) => l.status !== 'cancelled' && isModuleEnabled(db, l.contextId, 'attendance'));
    const candidates = [...cancelled.values()].filter((l) => !later(l, here));
    const candidateIds = new Set(candidates.map((l) => l.id));
    const starts = db.select({ id: auditEvents.entityId, opId: auditEvents.opId }).from(auditEvents)
      .where(and(eq(auditEvents.entity, 'attendance_daily'), sql`${auditEvents.opId} in (select id from lessons where class_id = ${lesson.classId} and local_date = ${lesson.localDate} and status = 'cancelled')`)).all();
    const ids = new Set(starts.filter((a) => a.opId && candidateIds.has(a.opId)).map((a) => a.id!));
    // Include the original operations and all subsequent changes, but never treat undo itself as a new attendance edit.
    const cancelOps = db.select({ opId: auditEvents.opId }).from(auditEvents).where(and(eq(auditEvents.entity, 'lesson'), eq(auditEvents.action, 'lesson.cancel')));

    // A child who moved to another class since: that class's lesson may be using the mark, so it stays.
    const roster = new Set(rosterRowsOn(db, lesson.classId, lesson.localDate).map((r) => r.student.id));
    let restored = 0;
    let kept = 0;
    for (const id of ids) {
      const history = db.select({ ...getTableColumns(auditEvents), seq }).from(auditEvents)
        .where(and(eq(auditEvents.entity, 'attendance_daily'), eq(auditEvents.entityId, id), or(sql`${auditEvents.opId} is null`, sql`${auditEvents.opId} not in (${cancelOps})`)))
        .orderBy(asc(seq)).all();
      const last = history.at(-1);
      if (!last) continue;
      const owner = last.opId ? cancelled.get(last.opId) : undefined;
      if (!owner || used.some((l) => later(l, owner))) {
        if (history.some((a) => a.opId === lesson.id)) kept += 1;
        continue;
      }
      // Work backwards through cancelled starts until the previous real edit (or a lesson that used the mark).
      let i = history.length - 1;
      while (i > 0) {
        const prior = history[i - 1]!;
        const from = prior.opId ? cancelled.get(prior.opId) : undefined;
        if (!from || used.some((l) => later(l, from))) break;
        i -= 1;
      }
      const before = JSON.parse(history[i]!.beforeJson!) as Snapshot;
      const current = db.select().from(attendanceDaily).where(eq(attendanceDaily.id, id)).get();
      if (!current) continue; // Already removed by a previous cancel (or no record left to put back).
      const prior = history[i - 1];
      const priorSnapshot = prior?.afterJson ? JSON.parse(prior.afterJson) as Snapshot : undefined;
      const userId = before.recordedBy ?? priorSnapshot?.recordedBy ?? (prior?.actorType === 'user' ? prior.actorId : null);
      const by = userId ? db.select({ id: users.id }).from(users).where(eq(users.id, userId)).get()?.id : undefined;
      const recordedBy = by ?? requireUser(ctx).id;
      const updatedAt = before.recordedAt ?? priorSnapshot?.recordedAt ?? prior?.at ?? ctx.now();
      if (before.status === current.status && before.classId === current.classId && before.note === current.note && recordedBy === current.recordedBy && updatedAt === current.updatedAt) continue;
      if (!roster.has(current.studentId) || attendanceKept(db, lesson, { classId: current.classId, date: current.localDate, studentId: current.studentId, status: before.status })) {
        kept += 1;
        continue;
      }
      restoreDailyCore(ctx, current, before.status === null ? null : { classId: before.classId, status: before.status, note: before.note, recordedBy, updatedAt }, opId);
      restored += 1;
    }
    return { restored, kept };
  },
};
