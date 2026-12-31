import { z } from 'zod';
import { endpoint } from './define.ts';
import { LookPath, LookSettings } from '../themePackage/customLook.ts';

const Id = z.object({ id: z.uuid() });
export const LookState = Id.extend({
  version: z.number().int().positive(),
  editable: z.boolean(),
  look: LookSettings,
  original: LookSettings.nullable(),
  previous: LookSettings.nullable(),
  pins: z.array(LookPath),
  locked: z.array(LookPath),
  stalePictures: z.array(z.string().max(64)),
  darkSwitchCancelsTexture: z.boolean(),
});
export const LookEdit = Id.extend({
  version: LookState.shape.version,
  edit: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('set'), look: LookSettings,
      pins: z.array(LookPath).max(256).optional(), releasePins: z.array(LookPath).max(256).optional() }),
    z.strictObject({ kind: z.enum(['undo', 'reset']) }),
  ]),
});
const admin = '/api/admin/theme-builds/:id/look' as const;
const teacher = '/api/teacher/theme-builds/:id/look' as const;
export const adminBuildLook = endpoint({ method: 'GET', path: admin, access: 'admin', input: Id, output: LookState });
export const teacherBuildLook = endpoint({ method: 'GET', path: teacher, access: 'teacher', input: Id, output: LookState });
export const adminEditBuildLook = endpoint({ method: 'PATCH', path: admin, access: 'admin', input: LookEdit, output: LookState });
export const teacherEditBuildLook = endpoint({ method: 'PATCH', path: teacher, access: 'teacher', input: LookEdit, output: LookState });
