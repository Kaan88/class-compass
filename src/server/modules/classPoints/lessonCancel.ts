/**
 * Cancelling a lesson (D-360): a give that still stands rules it out, and so does a character a child chose since the
 * start (a child's own choice is a record too). A give that was undone, with the steps it reached, does not. The choice
 * is reported as `other`: "Class Points" would send the teacher looking for a point to undo.
 */
import { actionsAfterStart, type LessonCancelRule } from '../lessons/cancelRules.ts';
import { hasCharacterChoice } from './characters.ts';
import { lessonLiveGives } from './ledger.ts';

export const classPointsCancel: LessonCancelRule = {
  blockedBy: (db, lesson) => {
    const chose = actionsAfterStart(db, lesson, 'student').some(
      (a) => a.action === 'classPoints.character_choose' && (JSON.parse(a.afterJson!) as { contextId: string }).contextId === lesson.contextId && hasCharacterChoice(db, a.entityId!, [lesson.contextId]),
    );
    return [...(lessonLiveGives(db, lesson.id).size > 0 ? (['classPoints'] as const) : []), ...(chose ? (['other'] as const) : [])];
  },
};
