/** Class Points (S38a, D-219, D-220): teacher rules, points given in lessons, totals and resets. */
import { defineServerModule } from '../manifest.ts';
import { classPointsCommands } from './commands.ts';
import { classPointsLessonState, registerClassPointsRoutes } from './routes.ts';
import { classPointsCard } from './service.ts';

export const classPointsManifest = defineServerModule({
  key: 'classPoints',
  policyKey: 'classPoints',
  routes: registerClassPointsRoutes,
  commands: classPointsCommands,
  lessonState: [classPointsLessonState],
  // Positive-only: the child's total and selected character (D-154, D-220, D-223).
  classroomCard: [{ key: 'classPoints', order: 15, build: classPointsCard }],
});
