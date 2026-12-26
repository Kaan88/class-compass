/**
 * Cancelling a lesson (D-360): an achievement given in the lesson rules it out unless it was undone. So does an automatic
 * one earned by the assistant's duties since the start (they can be ticked on the start screen), but only as `other`: an
 * automatic achievement is never announced on the classroom screen, not even as a reason. An automatic award leaves no
 * audit row to order it by, so for it alone the time decides.
 */
import { and, eq, gte, isNull } from 'drizzle-orm';
import { studentAchievements } from '../../db/schema.ts';
import type { LessonCancelRule } from '../lessons/cancelRules.ts';

export const achievementsCancel: LessonCancelRule = {
  blockedBy: (db, lesson) => {
    const live = and(eq(studentAchievements.contextId, lesson.contextId), isNull(studentAchievements.revokedAt));
    const given = db.select({ id: studentAchievements.id }).from(studentAchievements).where(and(live, eq(studentAchievements.lessonId, lesson.id))).limit(1).get();
    const earned = db
      .select({ id: studentAchievements.id })
      .from(studentAchievements)
      .where(and(live, eq(studentAchievements.source, 'auto'), eq(studentAchievements.sourceRef, 'event:assistant'), gte(studentAchievements.awardedAt, lesson.startedAt)))
      .limit(1)
      .get();
    return [...(given ? (['achievements'] as const) : []), ...(earned ? (['other'] as const) : [])];
  },
};
