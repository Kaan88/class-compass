/**
 * Cancelling a lesson (D-360): the goal typed on the start screen belongs to the start; its row stays with the cancelled
 * lesson and no report reads it. A goal set or changed during the lesson, or answered, is a record and rules it out.
 */
import { auditsSinceStart, type LessonCancelRule } from '../lessons/cancelRules.ts';
import { goalOf } from './service.ts';

export const lessonGoalsCancel: LessonCancelRule = {
  blockedBy: (db, lesson) => {
    const goal = goalOf(db, lesson.id);
    if (!goal) return [];
    const typedLater = () => auditsSinceStart(db, lesson, 'lesson', lesson.id).some((a) => a.action === 'lesson_goal.set' && !a.byStart);
    return goal.outcome !== null || typedLater() ? ['lessonGoal'] : [];
  },
};
