/**
 * Cancelling a lesson (D-360). Homework is not stored for a lesson and a cancel never touches it, but homework given or
 * checked for this class+subject since the start means the lesson took place, so it rules the cancel out.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { homeworkAssignments, homeworkMarkChanges } from '../../db/schema.ts';
import { actionsAfterStart, type LessonCancelRule } from '../lessons/cancelRules.ts';

export const homeworkCancel: LessonCancelRule = {
  blockedBy: (db, lesson) => {
    const since = actionsAfterStart(db, lesson, 'homework_assignment');
    if (!since.length) return [];
    const created = since.filter((a) => a.action === 'homework.create').map((a) => a.entityId!);
    /** The marks of one save share its batch id, which is the audit row's op id. */
    const batches = since.flatMap((a) => (a.opId && (a.action === 'homework.marks_set' || a.action === 'homework.marks_remaining') ? [a.opId] : []));
    const given = db.select({ id: homeworkAssignments.id }).from(homeworkAssignments).where(and(eq(homeworkAssignments.contextId, lesson.contextId), inArray(homeworkAssignments.id, created))).limit(1).get();
    const checked = () =>
      db
        .select({ id: homeworkMarkChanges.id })
        .from(homeworkMarkChanges)
        .innerJoin(homeworkAssignments, eq(homeworkAssignments.id, homeworkMarkChanges.assignmentId))
        .where(and(eq(homeworkAssignments.contextId, lesson.contextId), inArray(homeworkMarkChanges.batchId, batches), isNull(homeworkMarkChanges.undoneAt)))
        .limit(1)
        .get();
    return given || checked() ? ['homework'] : [];
  },
};
