/**
 * Cancelling a lesson (D-360). Homework is not stored for a lesson and a cancel never touches it, but homework given or
 * checked for this class+subject since the start means the lesson took place, so it rules the cancel out.
 */
import { and, eq, gte, isNull } from 'drizzle-orm';
import { homeworkAssignments, homeworkMarkChanges } from '../../db/schema.ts';
import type { LessonCancelRule } from '../lessons/cancelRules.ts';

export const homeworkCancel: LessonCancelRule = {
  blockedBy: (db, lesson) => {
    const given = db.select({ id: homeworkAssignments.id }).from(homeworkAssignments).where(and(eq(homeworkAssignments.contextId, lesson.contextId), gte(homeworkAssignments.createdAt, lesson.startedAt), isNull(homeworkAssignments.archivedAt))).limit(1).get();
    const checked = () =>
      db
        .select({ id: homeworkMarkChanges.id })
        .from(homeworkMarkChanges)
        .innerJoin(homeworkAssignments, eq(homeworkAssignments.id, homeworkMarkChanges.assignmentId))
        .where(and(eq(homeworkAssignments.contextId, lesson.contextId), gte(homeworkMarkChanges.changedAt, lesson.startedAt), isNull(homeworkMarkChanges.undoneAt)))
        .limit(1)
        .get();
    return given || checked() ? ['homework'] : [];
  },
};
