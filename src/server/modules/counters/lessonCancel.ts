/** Cancelling a lesson (D-360): a tap that was not undone rules it out. Undone taps and bar resets hold no count. */
import { and, eq, isNull } from 'drizzle-orm';
import { counterEvents } from '../../db/schema.ts';
import type { LessonCancelRule } from '../lessons/cancelRules.ts';

export const countersCancel: LessonCancelRule = {
  blockedBy: (db, lesson) => (db.select({ id: counterEvents.id }).from(counterEvents).where(and(eq(counterEvents.lessonId, lesson.id), isNull(counterEvents.voidedAt))).limit(1).get() ? ['counters'] : []),
};
