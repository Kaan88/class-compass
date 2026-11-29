/**
 * Secret Student commands (POST /api/commands) and the End Lesson step (LES-3, SEC-1/4/5). Every
 * command names its lesson and is refused for any other (LES-4). Results before the reveal carry
 * counts only (SEC-3).
 */
import { SecretCommands, SecretEndStepInput } from '../../../shared/contracts/secret.ts';
import { command } from '../../lib/commands.ts';
import { endLessonStep } from '../lessons/endSteps.ts';
import { draw, endStep, recordOutcome, redraw, reveal } from './service.ts';

/** Listed in the manifest; registered once by installModules() (D-069). */
export const secretCommands = [
  command({ type: 'secret.draw', payload: SecretCommands['secret.draw'], handle: (ctx, p, meta) => draw(ctx, p, meta) }),
  command({ type: 'secret.redraw', payload: SecretCommands['secret.redraw'], handle: (ctx, p, meta) => redraw(ctx, p, meta) }),
  command({ type: 'secret.reveal', payload: SecretCommands['secret.reveal'], handle: (ctx, p, meta) => reveal(ctx, p, meta) }),
  command({ type: 'secret.recordOutcome', payload: SecretCommands['secret.recordOutcome'], handle: (ctx, p, meta) => recordOutcome(ctx, p, meta) })
];

/** Before the core reflection (order 100): reveal + outcomes (SEC-5). */
// Applied late too (S42, D-230): in the fill-in of a lesson that ended by itself the round is revealed
// (it was closed unrevealed) and the teacher records the outcomes, in the teacher area only. `endStep`
// works on an ended lesson, so no `canApplyLate`.
export const secretEndStep = endLessonStep({ key: 'secretStudents', module: 'secretStudents', order: 40, input: SecretEndStepInput, apply: endStep });
