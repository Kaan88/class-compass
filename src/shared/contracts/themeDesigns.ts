import { z } from 'zod';
import { endpoint, Empty } from './define.ts';
import { DesignChoices, LookPath } from '../themePackage/customLook.ts';
import { LookEdit, LookState } from './themeLooks.ts';
import { BuildPicturesLeft, PICTURE_LIMIT_BLOCKS, TeacherBuild, ThemeBuild, ThemeLook } from './themeBuilds.ts';

export const DESIGN_FIELDS = ['description', 'mascotHint', 'sceneHint'] as const;
const line = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\p{Cc}\p{Cf}]*$/u);
export const DesignWords = z.object({ description: z.string().trim().min(1).max(1600), mascotHint: line(160).optional(), sceneHint: line(160).optional(),
  scheme: z.enum(['light', 'dark']), choices: DesignChoices.optional() });
export const DesignSentence = z.strictObject({ en: line(250), tr: line(250) });
const Id = z.object({ id: z.uuid() });
const Confirm = Id.extend({ opId: z.uuid(), maker: z.string().max(64), count: z.literal(1), version: z.number().int().positive().optional() });
export const DesignPreview = ThemeLook.extend({ name: DesignSentence, mascot: DesignSentence, adaptation: DesignSentence.nullable() });
export const DESIGN_FAILURES = ['interrupted', 'notReady', 'budget', 'provider', 'invalid', 'unsafe', 'tooLong'] as const;
const StartBlock = z.enum(['pictures', ...PICTURE_LIMIT_BLOCKS, 'waiting', 'catalogue', 'storage']);
const Result = z.discriminatedUnion('state', [
  Id.extend({ state: z.literal('designing') }),
  Id.extend({ state: z.literal('failed'), failure: z.enum(DESIGN_FAILURES) }),
  Id.extend({ state: z.literal('ready'), version: z.number().int().positive(), preview: DesignPreview, maker: z.string().max(64).nullable(), left: BuildPicturesLeft, needed: z.number().int().positive(), blocked: StartBlock.nullable() }),
  Id.extend({ state: z.literal('started'), buildId: z.uuid() }),
]);
export const LookTarget = z.strictObject({ kind: z.enum(['design', 'build']), id: z.uuid(), version: z.number().int().positive() });
const WordFields = z.array(LookPath).min(1).max(32);
export const WordsEdit = z.strictObject({ target: LookTarget, description: DesignWords.shape.description,
  fields: WordFields.optional(), allowPinned: z.boolean().optional() });
export const WordsPatch = z.strictObject({ fields: WordFields, patch: z.record(z.string(), z.unknown()) });
export type LookTarget = z.infer<typeof LookTarget>;
export const WORDS_FAILURES = [...DESIGN_FAILURES, 'blockedPins', 'editName', 'lookChanged'] as const;
export const WordsResult = z.discriminatedUnion('state', [
  Id.extend({ state: z.literal('designing'), target: LookTarget }),
  Id.extend({ state: z.literal('ready'), target: LookTarget, look: LookState.shape.look, changed: z.array(LookPath), keptPins: z.array(LookPath), nameNotChanged: z.boolean().optional() }),
  Id.extend({ state: z.literal('failed'), target: LookTarget, failure: z.enum(WORDS_FAILURES), blockingPins: z.array(LookPath).optional() }),
  Id.extend({ state: z.literal('started'), target: LookTarget }),
]);
const Availability = z.object({ open: z.boolean(), reason: z.enum(['noChat', 'teacherPicturesOff', 'chatNotReady', 'budget']).nullable(),
  latestId: z.uuid().nullable(), picturesReady: z.boolean(), messagesLeft: z.number().int().nonnegative().nullable().optional(),
  hasOwnBuild: z.boolean().optional(), wordsOpen: z.boolean().optional(),
  wordsReason: z.enum(['noChat', 'teacherPicturesOff', 'chatNotReady', 'budget']).nullable().optional() });

const admin = '/api/admin/theme-builds/design' as const;
const teacher = '/api/teacher/theme-builds/design' as const;

export const adminDesignLook = endpoint({ method: 'GET', path: `${admin}/:id/look`, access: 'admin', input: Id, output: LookState });
export const teacherDesignLook = endpoint({ method: 'GET', path: `${teacher}/:id/look`, access: 'teacher', input: Id, output: LookState });
export const adminEditDesignLook = endpoint({ method: 'PATCH', path: `${admin}/:id/look`, access: 'admin', input: LookEdit, output: LookState });
export const teacherEditDesignLook = endpoint({ method: 'PATCH', path: `${teacher}/:id/look`, access: 'teacher', input: LookEdit, output: LookState });
export const adminWords = endpoint({ method: 'POST', path: `${admin}/words`, access: 'admin', input: WordsEdit, output: WordsResult });
export const teacherWords = endpoint({ method: 'POST', path: `${teacher}/words`, access: 'teacher', input: WordsEdit, output: WordsResult });
const LatestWords = z.object({ id: z.uuid().nullable() });
const TargetId = LookTarget.pick({ kind: true, id: true });
export const adminLatestWords = endpoint({ method: 'GET', path: `${admin}/words`, access: 'admin', input: TargetId, output: LatestWords });
export const teacherLatestWords = endpoint({ method: 'GET', path: `${teacher}/words`, access: 'teacher', input: TargetId, output: LatestWords });
export const adminWordsResult = endpoint({ method: 'GET', path: `${admin}/words/:id`, access: 'admin', background: true, input: Id, output: WordsResult });
export const teacherWordsResult = endpoint({ method: 'GET', path: `${teacher}/words/:id`, access: 'teacher', background: true, input: Id, output: WordsResult });
export const adminAcceptWords = endpoint({ method: 'POST', path: `${admin}/words/:id/accept`, access: 'admin', input: Id, output: LookState });
export const teacherAcceptWords = endpoint({ method: 'POST', path: `${teacher}/words/:id/accept`, access: 'teacher', input: Id, output: LookState });

export const adminDesignAvailability = endpoint({ method: 'GET', path: admin, access: 'admin', input: Empty, output: Availability });
export const teacherDesignAvailability = endpoint({ method: 'GET', path: teacher, access: 'teacher', input: Empty, output: Availability });
export const adminDesign = endpoint({ method: 'POST', path: admin, access: 'admin', input: DesignWords, output: Result });
export const teacherDesign = endpoint({ method: 'POST', path: teacher, access: 'teacher', input: DesignWords, output: Result });
export const adminDesignResult = endpoint({ method: 'GET', path: `${admin}/:id`, access: 'admin', background: true, input: Id, output: Result });
export const teacherDesignResult = endpoint({ method: 'GET', path: `${teacher}/:id`, access: 'teacher', background: true, input: Id, output: Result });
export const adminStartDesign = endpoint({ method: 'POST', path: `${admin}/:id/start`, access: 'admin', input: Confirm, output: ThemeBuild });
export const teacherStartDesign = endpoint({ method: 'POST', path: `${teacher}/:id/start`, access: 'teacher', input: Confirm, output: TeacherBuild });
