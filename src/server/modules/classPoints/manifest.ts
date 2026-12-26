/** Class Points (S38a, D-219, D-220): teacher rules, points given in lessons, totals and resets. */
import { defineServerModule } from '../manifest.ts';
import { classPointsCommands } from './commands.ts';
import { classPointsCancel } from './lessonCancel.ts';
import { classPointsSection, classPointsTimeline } from './report.ts';
import { classPointsLessonState, registerClassPointsRoutes } from './routes.ts';
import { classPointsCard } from './service.ts';
import type { StudentClassPointsSection } from '../../../shared/contracts/classPointsStudent.ts';
import { mergeStudentPoints, studentPointsSection } from './student.ts';

export const classPointsManifest = defineServerModule({
  key: 'classPoints',
  policyKey: 'classPoints',
  routes: registerClassPointsRoutes,
  commands: classPointsCommands,
  lessonCancel: classPointsCancel,
  lessonState: [classPointsLessonState],
  // Positive-only: the child's total and selected character (D-154, D-220, D-223).
  classroomCard: [{ key: 'classPoints', order: 15, build: classPointsCard }],
  // Counts only; minus counts for the teacher and the administrator, never for an AI tool (S38e, D-225 as changed in S45).
  reports: [
    {
      key: 'classPoints',
      order: 92,
      meta: {
        title: 'report.section.classPoints',
        tables: [
          { key: 'students', title: 'report.classPoints.byStudent' },
          { key: 'rules', title: 'report.classPoints.byRule' },
          { key: 'steps', title: 'report.classPoints.byStep' },
        ],
      },
      build: classPointsSection,
    },
  ],
  timeline: [{ key: 'classPoints', order: 92, build: classPointsTimeline }],
  // "My points" on the student page (S38d): the child's own total, ladder, privileges and character; positive things only.
  studentPage: [{ key: 'classPoints', order: 40, build: studentPointsSection, merge: (a, b) => mergeStudentPoints(a as StudentClassPointsSection, b as StudentClassPointsSection) }],
});
