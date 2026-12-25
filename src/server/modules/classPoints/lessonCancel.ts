/**
 * Cancelling a lesson (D-360): a give that still stands rules it out, and so does a character a child chose since the
 * start (a child's own choice is a record too). A give that was undone, with the steps it reached, does not.
 */
import type { LessonCancelRule } from '../lessons/cancelRules.ts';
import { choseCharacterSince } from './characters.ts';
import { lessonLiveGives } from './ledger.ts';

export const classPointsCancel: LessonCancelRule = {
  blockedBy: (db, lesson) => (lessonLiveGives(db, lesson.id).size > 0 || choseCharacterSince(db, lesson.contextId, lesson.startedAt) ? ['classPoints'] : []),
};
