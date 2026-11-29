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
  // The child's total on the classroom student card, nothing else (D-154, D-220).
  classroomCard: [{ key: 'classPoints', order: 15, build: classPointsCard }],
});
