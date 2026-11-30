/** D-223: character pictures are private assets, not student avatars or AI tool data. */
import { z } from 'zod';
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
export const editCharacter = endpoint({
  method: 'PATCH', path: `${teacherPath}/pictures/:pictureId`, access: 'teacher',
  input: z.object({ pictureId: Id, name: CharacterName, starting: z.boolean(), archived: z.boolean(), characterId: Id.nullable(), stage: stage.nullable() }),
  output: Ok,
});
const RemoveInput = z.object({ pictureId: Id, confirm: z.string().max(20) });
export const removeOwnCharacter = endpoint({ method: 'DELETE', path: `${teacherPath}/pictures/:pictureId`, access: 'teacher', input: RemoveInput, output: Ok });
export const listAdminCharacters = endpoint({
  method: 'GET', path: adminPath, access: 'admin', input: z.object({}),
  output: z.object({ pictures: z.array(CharacterOption.extend({ ownerName: z.string(), archived: z.boolean(), builtIn: z.boolean() })) }),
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
export const studentCharacterImage = endpoint({
  method: 'GET', path: '/api/student/class-points/contexts/:contextId/characters/pictures/:pictureId/image', access: 'student',
  input: z.object({ contextId: Id, pictureId: Id }), output: z.unknown(), concealImageAccess: true,
});
