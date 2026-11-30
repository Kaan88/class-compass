/**
 * Student activity hook (S13c, D-121). Modules that record something a student DID (a goal, an
 * entry, evidence, a homework mark, an assistant day, a Secret Student outcome) call
 * `emitStudentActivity` inside their write transaction; listeners declared in module manifests
 * (`activityListeners`, registered by `installModules()`) react synchronously in the same
 * transaction — the achievements rule engine re-evaluates the student's automatic badges, so an
 * award is never lost and a replay never awards twice (the evaluation is idempotent).
 *
 * The event carries ids only (no text), so a listener can never learn what a student wrote, and a
 * pre-reveal Secret Student identity is never emitted (the secret module emits after the reveal).
 */
import type { RequestContext } from './context.ts';

export const ACTIVITY_SOURCES = ['goals', 'homework', 'assistant', 'secretStudents', 'speakers', 'classPoints'] as const;
export type ActivitySource = (typeof ACTIVITY_SOURCES)[number];

export interface StudentActivity {
  source: ActivitySource;
  studentIds: readonly string[];
  /** The class+subject (homework, assistant, Secret Students). */
  contextId?: string;
  /** The subject (goals and evidence belong to a student and a subject). */
  subjectId?: string;
  /**
   * What was recorded belongs to a lesson that ended earlier (the fill-in of S37/S42): an award it earns is quiet, so no
   * classroom announcement of a lesson that runs now can name the child beside it (S42 second review, D-230).
   */
  late?: boolean;
  /** The command (batch) that made the activity, when its awards must be traceable to it: the Undo of a Class Points give re-checks exactly the awards this give made (S38e, D-225). */
  batchId?: string;
}

export type ActivityListener = (ctx: RequestContext, activity: StudentActivity) => void;

/** What an activity that was taken back looked like: the same shape, and the batch that is taken back (S38e, D-225: Undo of a give). */
export interface StudentActivityRetraction extends StudentActivity {
  /** Only the awards this batch made are checked again (never an award by time: an offline give keeps its tap time). */
  batchId: string;
}
export type ActivityRetractListener = (ctx: RequestContext, retraction: StudentActivityRetraction) => void;

const listeners: ActivityListener[] = [];
const retractListeners: ActivityRetractListener[] = [];

export function registerActivityListener(l: ActivityListener): void {
  listeners.push(l);
}

export function registerActivityRetractListener(l: ActivityRetractListener): void {
  retractListeners.push(l);
}

/**
 * Call inside the writing transaction, after work was TAKEN BACK (the Undo of a Class Points give, 10 minutes): a listener
 * re-checks what it awarded because of it and takes back what no longer holds. Only Undo calls it; a later void or a
 * reset never takes an achievement away (D-225).
 */
export function retractStudentActivity(ctx: RequestContext, retraction: StudentActivityRetraction): void {
  if (!retraction.studentIds.length) return;
  for (const l of retractListeners) l(ctx, retraction);
}

/** Call inside the writing transaction, after the write. Listeners must be small and synchronous. */
export function emitStudentActivity(ctx: RequestContext, activity: StudentActivity): void {
  if (!activity.studentIds.length) return;
  for (const l of listeners) l(ctx, activity);
}
