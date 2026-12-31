import { z } from 'zod';
import { endpoint, Empty } from './define.ts';
import { BuildPicturesLeft, PICTURE_LIMIT_BLOCKS, TeacherBuild, ThemeBuild, ThemeLook } from './themeBuilds.ts';

export const DESIGN_FIELDS = ['description', 'mascotHint', 'sceneHint'] as const;
const line = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\p{Cc}\p{Cf}]*$/u);
const Words = z.object({ description: z.string().trim().min(1).max(1600), mascotHint: line(160).optional(), sceneHint: line(160).optional(),
  scheme: z.enum(['light', 'dark']) });
export const DesignSentence = z.strictObject({ en: line(250), tr: line(250) });
const Id = z.object({ id: z.uuid() });
const Confirm = Id.extend({ opId: z.uuid(), maker: z.string().max(64), count: z.literal(1) });
export const DesignPreview = ThemeLook.extend({ name: DesignSentence, mascot: DesignSentence, adaptation: DesignSentence.nullable() });
export const DESIGN_FAILURES = ['interrupted', 'notReady', 'budget', 'provider', 'invalid', 'unsafe', 'tooLong'] as const;
const StartBlock = z.enum(['pictures', ...PICTURE_LIMIT_BLOCKS, 'waiting', 'catalogue', 'storage']);
const Result = z.discriminatedUnion('state', [
  Id.extend({ state: z.literal('designing') }),
  Id.extend({ state: z.literal('failed'), failure: z.enum(DESIGN_FAILURES) }),
  Id.extend({ state: z.literal('ready'), preview: DesignPreview, maker: z.string().max(64).nullable(), left: BuildPicturesLeft, needed: z.number().int().positive(), blocked: StartBlock.nullable() }),
  Id.extend({ state: z.literal('started'), buildId: z.uuid() }),
]);
const Availability = z.object({ open: z.boolean(), reason: z.enum(['noChat', 'teacherPicturesOff', 'chatNotReady', 'budget']).nullable(),
  latestId: z.uuid().nullable(), picturesReady: z.boolean() });

const admin = '/api/admin/theme-builds/design' as const;
const teacher = '/api/teacher/theme-builds/design' as const;

export const adminDesignAvailability = endpoint({ method: 'GET', path: admin, access: 'admin', input: Empty, output: Availability });
export const teacherDesignAvailability = endpoint({ method: 'GET', path: teacher, access: 'teacher', input: Empty, output: Availability });
export const adminDesign = endpoint({ method: 'POST', path: admin, access: 'admin', input: Words, output: Result });
export const teacherDesign = endpoint({ method: 'POST', path: teacher, access: 'teacher', input: Words, output: Result });
export const adminDesignResult = endpoint({ method: 'GET', path: `${admin}/:id`, access: 'admin', background: true, input: Id, output: Result });
export const teacherDesignResult = endpoint({ method: 'GET', path: `${teacher}/:id`, access: 'teacher', background: true, input: Id, output: Result });
export const adminStartDesign = endpoint({ method: 'POST', path: `${admin}/:id/start`, access: 'admin', input: Confirm, output: ThemeBuild });
export const teacherStartDesign = endpoint({ method: 'POST', path: `${teacher}/:id/start`, access: 'teacher', input: Confirm, output: TeacherBuild });
