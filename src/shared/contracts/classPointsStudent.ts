/**
 * Class Points on the student page (S38d, D-221, D-223): the child's own "My points" section, choosing a
 * character at home and telling the server which new rewards were celebrated. Positive things only (D-220):
 * the total, the ladder with what is next, rewards reached (never one the teacher took away, never her reason),
 * privileges as an owed / planned / done list and the child's character. No minus point, no history, no other
 * child. Kept in a file of its own so the student page loads no teacher endpoint. No `mcp` field.
 */
import { z } from 'zod';
import { LocalizedText, Ok, endpoint } from './define.ts';
import { Id, IsoDate } from './school.ts';

export const STUDENT_SEEN_MAX = 30;

export const StudentCharacter = z.object({ id: Id, name: LocalizedText });
export type StudentCharacter = z.infer<typeof StudentCharacter>;

/** One rung of the ladder as the child sees it: reached (it is theirs), the next one, or still ahead. */
export const StudentLadderStep = z.object({
  threshold: z.number().int(),
  kind: z.enum(['character', 'privilege']),
  /** A privilege's words; empty for a character step. */
  label: LocalizedText,
  state: z.enum(['reached', 'next', 'later']),
});
export type StudentLadderStep = z.infer<typeof StudentLadderStep>;

export const StudentPrivilege = z.object({
  threshold: z.number().int(),
  label: LocalizedText,
  state: z.enum(['owed', 'planned', 'done']),
  plannedDate: IsoDate.nullable(),
  doneDate: IsoDate.nullable(),
});
export type StudentPrivilege = z.infer<typeof StudentPrivilege>;

/** A reward reached since the child last saw this page (a loud one is celebrated once; all are marked seen). */
export const StudentFreshReward = z.object({ reachedId: Id, kind: z.enum(['character', 'privilege']), threshold: z.number().int(), label: LocalizedText, /** No give reached it: reported as seen, never celebrated. */ quiet: z.boolean() });
export type StudentFreshReward = z.infer<typeof StudentFreshReward>;

const StudentPointsClass = z.object({
  contextId: Id,
  /** The class's name, so a child in two classes of one subject can tell them apart. */
  className: z.string(),
  /** From 0 up. */
  total: z.number().int().min(0),
  /** False when the class can no longer be written (an archived class or year). */
  canChoose: z.boolean(),
  character: StudentCharacter.nullable(),
  /** The starting pictures and the ones the child earned (archived ones left out). */
  options: z.array(StudentCharacter),
  steps: z.array(StudentLadderStep),
  privileges: z.array(StudentPrivilege),
  fresh: z.array(StudentFreshReward),
});
/** The same section for each OTHER class of the same subject the child is in (never combined totals); empty for almost every child. */
export const StudentClassPointsSection = StudentPointsClass.extend({ others: z.array(StudentPointsClass) });
export type StudentClassPointsSection = z.infer<typeof StudentClassPointsSection>;
export type StudentPointsClass = z.infer<typeof StudentPointsClass>;

/** The child chooses their own character for a class+subject (a picture they may choose, nothing else). */
export const studentChooseCharacter = endpoint({
  method: 'PUT',
  path: '/api/student/class-points/contexts/:contextId/character',
  access: 'student',
  input: z.object({ contextId: Id, pictureId: Id }),
  output: z.object({ pictureId: Id }),
});

/** The page celebrated these rewards; only the child's own rows are marked, anything else is skipped without a word. */
export const studentSeenRewards = endpoint({
  method: 'POST',
  path: '/api/student/class-points/seen',
  access: 'student',
  input: z.object({ reachedIds: z.array(Id).max(STUDENT_SEEN_MAX).default([]) }),
  output: Ok,
});

export const studentCharacterImage = endpoint({
  method: 'GET',
  path: '/api/student/class-points/contexts/:contextId/characters/pictures/:pictureId/image',
  access: 'student',
  input: z.object({ contextId: Id, pictureId: Id }),
  output: z.unknown(),
  concealImageAccess: true,
});
