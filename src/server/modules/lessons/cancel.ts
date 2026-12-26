/**
 * 'lesson.cancel' (D-360): take back a lesson started by mistake (wrong class, wrong time). It then counts nowhere:
 * the row stays with the status `cancelled`, and the audit log keeps who cancelled it and what was put back.
 *
 * Who may: whoever may end the lesson (`lessonForCommand`: the teacher of the class+subject, a class that is not archived).
 * When: the server's clock decides, at arrival. A cancel queued offline that arrives after the first minutes, or after
 * something was recorded in the lesson, is refused and the lesson goes on; the teacher ends it as usual.
 */
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import type { CancelLessonResult, LessonCommands } from '../../../shared/contracts/lessons.ts';
import { LESSON_CANCEL_GRACE_MS, LESSON_CANCEL_WINDOW_MS } from '../../../shared/lessonCancel.ts';
import { lessons } from '../../db/schema.ts';
import { audit } from '../../lib/audit.ts';
import type { CommandMeta } from '../../lib/commands.ts';
import type { RequestContext } from '../../lib/context.ts';
import { AppError } from '../../lib/errors.ts';
import { assertOwnsContext } from '../school/policy.ts';
import { cancelBlocks, undoStart } from './cancelRules.ts';
import { assertLessonRunning, closeLessonNotices, lessonForCommand, stoppedTimer, updateLesson, wrongLesson } from './service.ts';

export function cancelLesson(ctx: RequestContext, p: z.infer<(typeof LessonCommands)['lesson.cancel']>, meta: CommandMeta): CancelLessonResult {
  if ((meta.contextId && meta.contextId !== p.contextId) || (meta.lessonId && meta.lessonId !== p.lessonId)) wrongLesson();
  const prior = ctx.db.select().from(lessons).where(eq(lessons.id, p.lessonId)).get();
  // A double tap, or a second device: what was asked for is already so.
  if (prior?.status === 'cancelled' && prior.contextId === p.contextId) {
    assertOwnsContext(ctx, p.contextId);
    return { cancelled: true, lessonId: prior.id, attendanceKept: 0 };
  }
  const { lesson } = lessonForCommand(ctx, p, meta);
  assertLessonRunning(lesson);
  const now = ctx.now();
  if (now >= lesson.startedAt + LESSON_CANCEL_WINDOW_MS + LESSON_CANCEL_GRACE_MS) throw new AppError('CONFLICT', 'This lesson can no longer be cancelled', { reason: 'LESSON_CANCEL_TOO_LATE' });
  if (cancelBlocks(ctx.db, lesson).length) throw new AppError('CONFLICT', 'Something was already recorded in this lesson', { reason: 'LESSON_CANCEL_BLOCKED' });

  // Cancelled first: what the modules do next must no longer see a running lesson (a Secret Student is not replaced in it).
  const cancelled = updateLesson(ctx, lesson, { status: 'cancelled', endedAt: now, timerJson: stoppedTimer(lesson.timerJson, now) });
  const undone = undoStart(ctx, cancelled, meta.opId);
  audit(
    ctx.db,
    ctx.actor,
    { action: 'lesson.cancel', entity: 'lesson', entityId: lesson.id, before: { status: 'active', startedAt: lesson.startedAt }, after: { status: 'cancelled', contextId: lesson.contextId, localDate: lesson.localDate, undone }, opId: meta.opId },
    now,
  );
  closeLessonNotices(ctx, lesson.id, ['lessonStillRunning', 'lessonAutoEnded']);
  return { cancelled: true, lessonId: lesson.id, attendanceKept: undone.attendance?.kept ?? 0 };
}
