/**
 * Cancelling a lesson and today's topics (D-360): the topics of the start screen or the weekly plan belong to the start.
 * Topics the teacher changed during the lesson are a record (the reports count lessons per topic), so they rule it out
 * until they are again those of the start. The routine stage, the timer and what the board shows only run the lesson and
 * are recorded nowhere, so they never do.
 */
import { auditsSinceStart, type LessonCancelRule } from './cancelRules.ts';

export const topicsCancel: LessonCancelRule = {
  blockedBy: (db, lesson) => {
    const first = auditsSinceStart(db, lesson, 'lesson', lesson.id).find((a) => a.action === 'lesson.topics');
    if (!first) return [];
    const atStart = (JSON.parse(first.beforeJson!) as { topics: string[] }).topics;
    return JSON.stringify(atStart) === JSON.stringify(lesson.topicsJson.map((t) => t.id)) ? [] : ['topics'];
  },
};
