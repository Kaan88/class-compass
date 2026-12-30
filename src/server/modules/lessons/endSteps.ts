/**
 * End Lesson step registry (LES-3, ARCHITECTURE §2 module manifests). End Lesson is assembled from
 * steps contributed by modules: a step with `module: null` is core (always runs), any other step
 * runs only while its module is enabled for the context, so ending a lesson works with every
 * optional module switched off. Steps are declared in module manifests (`endSteps`, D-069) and
 * registered once by `installModules()`; Secret Students (40) and the assistant (60) run before the
 * core reflection (100).
 *
 * Steps run synchronously inside the 'lesson.end' command transaction, in `order`, BEFORE the lesson
 * is marked ended. Their input arrives as `payload.steps[key]` and is validated by `input`.
 */
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { ReflectionStepInput } from '../../../shared/contracts/lessons.ts';
import type { ContextModule } from '../../../shared/contracts/school.ts';
import type { MessageKey } from '../../../shared/i18n/index.ts';
import type { Db } from '../../db/client.ts';
import { lessons } from '../../db/schema.ts';
import type { RequestContext } from '../../lib/context.ts';
import { isModuleEnabled } from '../school/modules.ts';

export type LessonRow = typeof lessons.$inferSelect;

export interface EndLessonStep<S extends z.ZodType = z.ZodType> {
  /** Stable key, also used by the client to find the step's screen. */
  key: string;
  /** Module that contributes the step; null = core step. */
  module: ContextModule | null;
  /** Lower runs (and is shown) first. Core reflection is 100. */
  order: number;
  input: S;
  /**
   * Optional: the step applies only when this returns true (e.g. a class setting, S13c "Well done!").
   * `lesson` is the lesson being ended (S25d, D-188: the goal review only when the lesson has a goal).
   */
  when?: (db: Db, contextId: string, lesson: LessonRow) => boolean;
  apply: (ctx: RequestContext, lesson: LessonRow, data: z.infer<S>) => void;
  /**
   * Optional (S37, D-218): for an End Lesson that arrives after the lesson ended by itself (its close
   * hooks already ran), can the step still be applied? False = skipped and named in `notApplied`
   * (the Secret Student step does when the window is closed at arrival, or for an end made on the board that arrives late while the
   * screen is locked; a locked save of the fill-in page is refused whole before any step, D-230). Omitted = applied; `apply` must then work on an
   * ended lesson (write only where nothing is recorded yet, or overwrite with the teacher's answer).
   */
  canApplyLate?: (ctx: RequestContext, lesson: LessonRow) => boolean;
  /**
   * Optional (S42 second review): did the data carry an answer worth naming when the step was not applied? Default: the
   * step key was sent at all (every step is sent by the screen, empty or not). A step with a `teacherPart` must declare it
   * (D-356): an end from a second device closes a waiting teacher part only with an answer.
   */
  hasAnswer?: (data: z.infer<S>) => boolean;
  /** If this answer cannot be applied, refuse the whole save so the outbox retains the draft. */
  requireApplied?: (data: z.infer<S>) => boolean;
  /**
   * Optional (D-356): what this step asks the TEACHER (End Lesson's second part) can be filled in after the
   * teacher ended the lesson with Finish later. `whole`: the step is the teacher's alone; its input sent as
   * `null` means left for later, so nothing is applied at the end. `answers`: the step also has a class
   * part, so it always runs at the end; only its teacher answers may come later. Omitted: the step belongs
   * to the class part and is never applied again.
   */
  teacherPart?: 'whole' | 'answers';
  /** A translated label for a still-missing record. Return only a key, never the record itself. */
  missingEmailStep?: (db: Db, lesson: LessonRow) => MessageKey | null;
}

const steps: EndLessonStep[] = [];

export function registerEndLessonStep<S extends z.ZodType>(step: EndLessonStep<S>): void {
  if (steps.some((s) => s.key === step.key)) throw new Error(`Duplicate End Lesson step ${step.key}`);
  steps.push(step as unknown as EndLessonStep);
  steps.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
}

/** Steps that apply to this lesson of a context right now (core + enabled modules), in order. */
export function endStepsFor(db: Db, contextId: string, lesson: LessonRow): EndLessonStep[] {
  return steps.filter((s) => (s.module === null || isModuleEnabled(db, contextId, s.module)) && (!s.when || s.when(db, contextId, lesson)));
}

/** Declare a step for a manifest's `endSteps` (typed input, stored untyped). */
export const endLessonStep = <S extends z.ZodType>(step: EndLessonStep<S>): EndLessonStep => step as unknown as EndLessonStep;

/** Core step: a short reflection (how did the lesson go? + optional note). Listed by the lessons manifest. */
export const reflectionStep = endLessonStep({
  key: 'reflection',
  module: null,
  order: 100,
  input: ReflectionStepInput,
  teacherPart: 'whole',
  hasAnswer: (data) => data.rating !== null || Boolean(data.note?.trim()),
  missingEmailStep: (_db, lesson) => lesson.reflectionJson ? null : 'email.lesson.step.reflection',
  apply: (ctx, lesson, data) => {
    const note = data.note?.trim() ? data.note.trim() : null;
    ctx.db
      .update(lessons)
      .set({ reflectionJson: { rating: data.rating ?? null, note } })
      .where(eq(lessons.id, lesson.id))
      .run();
  },
});

/** Every registered step in run order (core and module steps). */
export const allEndSteps = (): readonly EndLessonStep[] => [...steps];
