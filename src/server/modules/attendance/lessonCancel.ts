/**
 * Cancelling a lesson and attendance (D-360). The daily attendance confirmed on the start screen belongs to the class's
 * day, not to the lesson, so each mark goes back to what it was before the start, but only where it is still what the
 * start wrote. A mark anybody changed since (this lesson, another lesson, the teacher area) stays. So do all marks when
 * another lesson of the class started after this one: its teacher saw them on the start screen and confirmed them.
 *
 * The values from before are read from the audit rows of the start command, never from a snapshot, so this also works for
 * a lesson started before D-360.
 */
import { and, eq, gte, ne } from 'drizzle-orm';
import type { AttendanceStatus } from '../../../domain/attendance.ts';
import type { Db } from '../../db/client.ts';
import { attendanceDaily, attendanceLessonExceptions, lessons, users } from '../../db/schema.ts';
import { requireUser } from '../../lib/context.ts';
import { auditBefore, auditsSinceStart, type LessonCancelRule } from '../lessons/cancelRules.ts';
import type { LessonRow } from '../lessons/endSteps.ts';
import { isModuleEnabled } from '../school/modules.ts';
import { restoreDailyCore } from './service.ts';

type Snapshot = { classId: string; status: AttendanceStatus | null; note: string | null };

/** Did another lesson of the class start on this day after this one, with attendance on? */
const usedByLaterLesson = (db: Db, lesson: LessonRow): boolean =>
  db
    .select({ contextId: lessons.contextId })
    .from(lessons)
    .where(and(eq(lessons.classId, lesson.classId), eq(lessons.localDate, lesson.localDate), ne(lessons.id, lesson.id), ne(lessons.status, 'cancelled'), gte(lessons.startedAt, lesson.startedAt)))
    .all()
    .some((l) => isModuleEnabled(db, l.contextId, 'attendance'));

export const attendanceCancel: LessonCancelRule = {
  // A mark for this lesson only (ATT-2) is a record of the lesson. A change of the day's attendance is not: it stays.
  blockedBy: (db, lesson) => (db.select({ s: attendanceLessonExceptions.studentId }).from(attendanceLessonExceptions).where(eq(attendanceLessonExceptions.lessonId, lesson.id)).limit(1).get() ? ['attendance'] : []),
  undo: (ctx, lesson, opId) => {
    const written = auditsSinceStart(ctx.db, lesson, 'attendance_daily');
    /** Per record: what the start wrote (a start can name a child twice) and whether anybody wrote it again. */
    const marks = new Map<string, { first: (typeof written)[number]; changed: boolean }>();
    for (const a of written) {
      const id = a.entityId!;
      const mark = marks.get(id);
      if (a.byStart) {
        if (!mark) marks.set(id, { first: a, changed: false });
      } else if (mark) mark.changed = true;
    }
    const used = marks.size > 0 && usedByLaterLesson(ctx.db, lesson);
    let restored = 0;
    let kept = 0;
    for (const [id, { first, changed }] of marks) {
      const current = ctx.db.select().from(attendanceDaily).where(eq(attendanceDaily.id, id)).get();
      if (used || changed || !current) {
        kept += 1;
        continue;
      }
      const before = JSON.parse(first.beforeJson!) as Snapshot;
      // The name and time beside the mark are again those of whoever had made it.
      const prior = before.status === null ? undefined : auditBefore(ctx.db, 'attendance_daily', id, first.seq);
      const by = prior?.actorType === 'user' && prior.actorId ? ctx.db.select({ id: users.id }).from(users).where(eq(users.id, prior.actorId)).get()?.id : undefined;
      restoreDailyCore(ctx, current, before.status === null ? null : { classId: before.classId, status: before.status, note: before.note, recordedBy: by ?? requireUser(ctx).id, updatedAt: prior?.at ?? ctx.now() }, opId);
      restored += 1;
    }
    return { restored, kept };
  },
};
