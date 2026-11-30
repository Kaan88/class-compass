/**
 * Class Points commands (POST /api/commands): give points and Undo. Handlers run inside the command
 * transaction; the give's opId is its batch id, so retries and replays never give twice (CPT-1).
 * Every command names its lesson and is refused for any other (LES-4). No PIN (classroom).
 */
import { ClassPointsCommands } from '../../../shared/contracts/classPoints.ts';
import { command } from '../../lib/commands.ts';
import { chooseCharacter } from './characters.ts';
import { give, giveReplay, undo } from './service.ts';

/** Listed in the manifest; registered once by installModules() (D-069). */
export const classPointsCommands = [
  command({ type: 'classPoints.give', payload: ClassPointsCommands['classPoints.give'], handle: (ctx, p, meta) => give(ctx, p, meta), redactReplay: giveReplay }),
  command({ type: 'classPoints.undo', payload: ClassPointsCommands['classPoints.undo'], handle: (ctx, p, meta) => undo(ctx, p, meta) }),
  command({ type: 'classPoints.chooseCharacter', payload: ClassPointsCommands['classPoints.chooseCharacter'], handle: chooseCharacter }),
];
