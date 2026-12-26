/**
 * Cancelling a lesson (D-360): groups that are on the screen were chosen for this lesson, so they rule it out. Groups that
 * were put away again do not: the row stays with the cancelled lesson and the grouping history leaves it out.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { lessonGroupings } from '../../db/schema.ts';
import type { LessonCancelRule } from '../lessons/cancelRules.ts';

export const groupingCancel: LessonCancelRule = {
  blockedBy: (db, lesson) => (db.select({ id: lessonGroupings.id }).from(lessonGroupings).where(and(eq(lessonGroupings.lessonId, lesson.id), isNull(lessonGroupings.clearedAt))).limit(1).get() ? ['groups'] : []),
};
