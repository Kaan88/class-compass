/**
 * Cancelling a lesson (D-360): a give that still stands rules it out, and so does a character a child chose since the
 * start (a child's own choice is a record too). A give that was undone, with the steps it reached, does not.
 */
import { and, eq, gte } from 'drizzle-orm';
import { classPointChoices } from '../../db/schema.ts';
import type { LessonCancelRule } from '../lessons/cancelRules.ts';
import { lessonLiveGives } from './ledger.ts';

export const classPointsCancel: LessonCancelRule = {
  blockedBy: (db, lesson) =>
    lessonLiveGives(db, lesson.id).size > 0 || db.select({ s: classPointChoices.studentId }).from(classPointChoices).where(and(eq(classPointChoices.contextId, lesson.contextId), gte(classPointChoices.chosenAt, lesson.startedAt))).limit(1).get()
      ? ['classPoints']
      : [],
};
