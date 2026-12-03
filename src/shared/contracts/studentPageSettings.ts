/**
 * The teacher's Student page panel (S47, D-260 to D-262): the layout, the tiles and their order, the
 * Simple options and Listen of one class+subject. In its own file so the student bundle never loads
 * teacher endpoints. Teacher access (PIN-gated in classroom mode); no AI tool opt-in.
 */
import { z } from 'zod';
import { STUDENT_LAYOUTS, StudentPageSettings, StudentPageView } from '../studentPage.ts';
import { endpoint } from './define.ts';
import { Id } from './school.ts';

/** `on`: the module is on in a context of this class+subject (any co-teacher's counts, as for the children); `off`: off in all of them; `school`: an administrator turned it off. */
export const PageModuleState = z.enum(['on', 'off', 'school']);
export type PageModuleState = z.infer<typeof PageModuleState>;

/** Read-only switches others own (or that live elsewhere), for the panel's notes (D-233). */
export const StudentPageOwned = z.object({
  classId: Id,
  modules: z.object({ goals: PageModuleState, classPoints: PageModuleState, achievements: PageModuleState, homework: PageModuleState }),
  /** The school's media switches (administrator). */
  media: z.object({ photos: z.boolean(), audio: z.boolean(), video: z.boolean(), documents: z.boolean(), avatarPictures: z.boolean() }),
  /** The class's avatar switches (whole class, every subject). */
  avatar: z.object({ locked: z.boolean(), uploads: z.boolean() }),
  /** Movement in this class (Class settings). */
  animations: z.boolean(),
  /** Simple look of this class (Class settings, S56f, D-330): the children's page then draws the theme at Calm. */
  simpleLook: z.boolean(),
  classWritable: z.boolean(),
  startLayout: z.enum(STUDENT_LAYOUTS),
});
export type StudentPageOwned = z.infer<typeof StudentPageOwned>;

/** `view`: what the children of this class+subject get now (tiles over the Simple limit count as off). */
export const StudentPagePanel = z.object({ settings: StudentPageSettings, view: StudentPageView, owned: StudentPageOwned });
export type StudentPagePanel = z.infer<typeof StudentPagePanel>;

export const getStudentPageSettings = endpoint({
  method: 'GET',
  path: '/api/teacher/contexts/:contextId/student-page',
  access: 'teacher',
  input: z.object({ contextId: Id }),
  output: StudentPagePanel,
});

export const setStudentPageSettings = endpoint({
  method: 'PUT',
  path: '/api/teacher/contexts/:contextId/student-page',
  access: 'teacher',
  input: z.object({ contextId: Id, settings: StudentPageSettings }),
  output: StudentPagePanel,
});
