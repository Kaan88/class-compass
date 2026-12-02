/** D-223: character pictures are private assets, not student avatars or AI tool data. */
import { z } from 'zod';
import { pii } from '../pii.ts';
import { LocalizedText, Ok, endpoint } from './define.ts';
import { Id, QueryBool, RequiredLocalizedText } from './school.ts';

export const CHARACTER_NAME_MAX = 60;
export const CHARACTER_STAGE_MAX = 99;
export const REMOVE_CHARACTER_CONFIRM = 'REMOVE';
const nameField = z.string().trim().max(CHARACTER_NAME_MAX).optional();
const CharacterName = RequiredLocalizedText.refine((n) => [n.en, n.tr].every((s) => (s?.trim().length ?? 0) <= CHARACTER_NAME_MAX));
const stage = z.number().int().min(1).max(CHARACTER_STAGE_MAX);

export const CharacterOption = z.object({ id: Id, name: LocalizedText });
export type CharacterOption = z.infer<typeof CharacterOption>;
const CharacterGroup = CharacterOption;
const LibraryPicture = CharacterOption.extend({
  characterId: Id.nullable(),
  stage: stage.nullable(),
  starting: z.boolean(),
  archived: z.boolean(),
  uses: z.array(z.object({ contextId: Id, count: z.number().int().positive() })),
});
export type LibraryPicture = z.infer<typeof LibraryPicture>;

const teacherPath = '/api/teacher/class-points/characters';
const adminPath = '/api/admin/class-points/characters';
const classroomPath = '/api/classroom/contexts/:contextId/class-points/characters';

export const listCharacters = endpoint({
  method: 'GET',
  path: teacherPath,
  access: 'teacher',
  input: z.object({}),
  output: z.object({
    uploadsEnabled: z.boolean(),
    pictures: z.array(LibraryPicture),
    groups: z.array(CharacterGroup),
    contexts: z.array(z.object({ id: Id, className: z.string(), subjectName: LocalizedText })),
  }),
});
export const createCharacterGroup = endpoint({
  method: 'POST', path: `${teacherPath}/groups`, access: 'teacher',
  input: z.object({ name: CharacterName }), output: CharacterGroup,
});
export const renameCharacterGroup = endpoint({
  method: 'PATCH', path: `${teacherPath}/groups/:groupId`, access: 'teacher',
  input: z.object({ groupId: Id, name: CharacterName }), output: CharacterGroup,
});
export const deleteCharacterGroup = endpoint({
  method: 'DELETE', path: `${teacherPath}/groups/:groupId`, access: 'teacher',
  input: z.object({ groupId: Id, confirm: z.string().max(20) }), output: Ok,
});
export const uploadCharacter = endpoint({
  method: 'POST', path: `${teacherPath}/pictures`, access: 'teacher',
  input: z.object({ en: nameField, tr: nameField, confirmed: QueryBool.optional() }),
  output: CharacterOption,
});
/**
 * Several pictures in one request (S45): multipart with up to `maxPictures` `file` parts, each a still picture or a
 * .zip of pictures. Every picture passes the single upload's checks; the limits bound what one request can cost.
 * S46 (D-244): an optional text field `names` before the file parts: a JSON array of at most `maxPictures` names (each at
 * most `CHARACTER_NAME_MAX` after trimming), index-aligned with the file parts in order (a .zip part takes an empty entry, and
 * a part with a name that turns out to be a zip is refused as `FILE_TYPE_NOT_ALLOWED`, so every named part has exactly one
 * result). An empty entry, or a picture without one, is named from its file name (`nameFromFileName`); a malformed field
 * refuses the request (`VALIDATION`, 400, with `details.reason` `BAD_NAMES`) before a file is read; a field after the first file
 * part is ignored.
 */
const MB = 1024 * 1024;
export const CHARACTER_BATCH = {
  /** Pictures tried per request, zip entries included. */
  maxPictures: 50,
  /** Bytes received per request (pictures and zips as sent); under Cloudflare's 100 MB proxy cap (owner, 2026-12-01). */
  maxBytes: 90 * MB,
  /** One zip as sent. */
  zipMaxBytes: 50 * MB,
  /**
   * Entries of one zip that could be pictures (folders, `__MACOSX/`, dot files and system files are not counted, S49
   * D-292), so a Mac zip of 150 pictures (about 300 entries with its resource forks) opens.
   */
  zipMaxEntries: 200,
  /** Every entry of one zip's directory, skipped ones included: a hard cap on the work of listing it (S49, D-292). */
  zipMaxDirectoryEntries: 1000,
  /** Bytes unpacked from zips per request, counted while unpacking. */
  zipMaxInflatedBytes: 100 * MB,
  /** Requests a minute the route takes (its flood guard); the upload page paces its requests to stay under it (S46 review). */
  requestsPerMinute: 6,
} as const;
/**
 * Pictures an account may have re-encoded in one minute, single uploads and batches together (S45, D-236): the server's
 * budget (`pictureBudget.ts`); the upload page holds at most this many pictures at a time (S46, D-244).
 */
export const CHARACTER_PICTURES_PER_MINUTE = 150;
/** `accept` hint of the batch picker; the server decides by content. */
export const CHARACTER_BATCH_ACCEPT = 'image/jpeg,image/png,image/webp,.zip,application/zip';
/** Why one file of a batch was not added. The first eight are the single upload's reasons. */
export const CHARACTER_BATCH_REASONS = [
  'FILE_TYPE_NOT_ALLOWED', 'FILE_EMPTY', 'FILE_TOO_LARGE', 'IMAGE_ANIMATED', 'IMAGE_TOO_LARGE', 'IMAGE_HEIC', 'IMAGE_UNREADABLE', 'QUOTA_GLOBAL',
  'MEDIA_DISABLED', 'NAME_REQUIRED', 'BATCH_FULL', 'BATCH_TOO_LARGE', 'RATE_LIMITED',
  'ZIP_UNREADABLE', 'ZIP_ENCRYPTED', 'ZIP_TOO_LARGE', 'ZIP_TOO_MANY_ENTRIES', 'ZIP_EMPTY', 'FAILED',
] as const;
export type CharacterBatchReason = (typeof CHARACTER_BATCH_REASONS)[number];
const BatchResult = z.object({
  /** The file's own name without any path (a zip entry's base name). */
  file: z.string().max(120).meta(pii('teacherText')),
  reason: z.enum(CHARACTER_BATCH_REASONS).nullable(),
  picture: CharacterOption.nullable(),
});
export type CharacterBatchResult = z.infer<typeof BatchResult>;
export const uploadCharacterBatch = endpoint({
  method: 'POST', path: `${teacherPath}/picture-batches`, access: 'teacher',
  /** `en` / `tr`: the languages the names (taken from the file names) are stored in; both when neither is sent. */
  input: z.object({ confirmed: QueryBool.optional(), en: QueryBool.optional(), tr: QueryBool.optional() }),
  output: z.object({ results: z.array(BatchResult) }),
});
export const editCharacter = endpoint({
  method: 'PATCH', path: `${teacherPath}/pictures/:pictureId`, access: 'teacher',
  input: z.object({ pictureId: Id, name: CharacterName, starting: z.boolean(), archived: z.boolean(), characterId: Id.nullable(), stage: stage.nullable() }),
  output: Ok,
});
const RemoveInput = z.object({ pictureId: Id, confirm: z.string().max(20) });
export const removeOwnCharacter = endpoint({ method: 'DELETE', path: `${teacherPath}/pictures/:pictureId`, access: 'teacher', input: RemoveInput, output: Ok });
/**
 * The administrator's list (D-223). Teacher uploads only unless `builtIn` asks for the built-in pictures too (S51 review:
 * every teacher holds 60 of them); `builtInCount` is how many live built-in pictures there are in all.
 */
export const listAdminCharacters = endpoint({
  method: 'GET', path: adminPath, access: 'admin', input: z.object({ builtIn: QueryBool.optional() }),
  output: z.object({
    pictures: z.array(CharacterOption.extend({ ownerName: z.string(), archived: z.boolean(), builtIn: z.boolean() })),
    builtInCount: z.number().int().nonnegative(),
  }),
});
export const removeAdminCharacter = endpoint({ method: 'DELETE', path: `${adminPath}/pictures/:pictureId`, access: 'admin', input: RemoveInput, output: Ok });

export const classroomCharacterOptions = endpoint({
  method: 'GET', path: `${classroomPath}/students/:studentId`, access: 'classroom',
  input: z.object({ contextId: Id, studentId: Id, lessonId: Id }),
  output: z.object({ options: z.array(CharacterOption), current: CharacterOption.nullable() }),
});
export const ChooseCharacter = z.object({ contextId: Id, lessonId: Id, studentId: Id, pictureId: Id });
export const teacherCharacterImage = endpoint({
  method: 'GET', path: `${teacherPath}/pictures/:pictureId/image`, access: 'teacher',
  input: z.object({ pictureId: Id }), output: z.unknown(), concealImageAccess: true,
});
export const classroomCharacterImage = endpoint({
  method: 'GET', path: `${classroomPath}/pictures/:pictureId/image`, access: 'classroom',
  input: z.object({ contextId: Id, pictureId: Id }), output: z.unknown(), concealImageAccess: true,
});
/** Defined with the student page contracts (S38d) so the student page loads no teacher endpoint. */
export { studentCharacterImage } from './classPointsStudent.ts';
