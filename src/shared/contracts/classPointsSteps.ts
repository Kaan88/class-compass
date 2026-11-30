/**
 * Class Points reward steps (S38b, D-221, D-222, D-224). A ladder per class+subject, the same for every
 * child: a step has a threshold (total points) and a kind (a character step opens pictures, S38c; a
 * privilege step has class-facing text). A child reaches a step once ever; a privilege then waits on the
 * teacher's owed list (owed, planned, done). The classroom reads the ladder, who has what (ids only) and the
 * steps reached in the last two minutes from the polled lesson state (D-224); everything else here is a
 * `teacher` endpoint (PIN-gated). A reason for taking a reward away is the teacher's alone: it is in no
 * classroom or student response. No `mcp` field: nothing here is offered to AI tools.
 */
import { z } from 'zod';
import { STEP_THRESHOLD_MAX, TAKE_REASON_MAX, TAKE_REASON_MIN } from '../classPoints.ts';
import { CharacterOption } from './classPointCharacters.ts';
import { LocalizedText, Ok, endpoint, pii } from './define.ts';
import { Id, IsoDate } from './school.ts';

export const StepKind = z.enum(['character', 'privilege']);
export type StepKind = z.infer<typeof StepKind>;
export const PrivilegeState = z.enum(['owed', 'planned', 'done']);
export type PrivilegeState = z.infer<typeof PrivilegeState>;
export const StepThreshold = z.number().int().min(1).max(STEP_THRESHOLD_MAX);

/** A live step as the classroom sees it: positive things only. A character step's text may be empty. */
export const LadderStep = z.object({
  id: z.string(), threshold: z.number().int(), kind: StepKind, label: LocalizedText,
  /** Whether a character step has a live picture; older cached ladders may omit this. */
  hasPictures: z.boolean().optional(),
});
export type LadderStep = z.infer<typeof LadderStep>;

/**
 * A step a board celebrates (D-224): reached by a give of the running lesson in the last two minutes.
 * `key` is `batchId:studentId:stepId`; a board plays a key once (remembered in `sessionStorage`).
 */
export const ReachedCue = z.object({
  key: z.string(),
  batchId: z.string(),
  studentId: z.string(),
  stepId: z.string(),
  kind: StepKind,
  threshold: z.number().int(),
  label: LocalizedText,
  /** How old the cue was when the server answered; a board plays only a fresh one. */
  ageMs: z.number().int().min(0),
});
export type ReachedCue = z.infer<typeof ReachedCue>;

// ---------------------------------------------------------------- the steps editor (teacher)
export const PointStep = z.object({
  id: z.string(),
  threshold: z.number().int(),
  kind: StepKind,
  /** A privilege step's text (the class sees it); empty for a character step. */
  label: LocalizedText,
  archived: z.boolean(),
  /** How many children have reached it (taken away or not); a kind can only change while this is 0. */
  reachedBy: z.number().int().min(0),
  pictureIds: z.array(Id),
  /**
   * A short digest of the pictures linked now (D-223, second review). An editor sends it back with a changed
   * picture list; a list built on an older state (another tab, or an administrator's removal) is refused with
   * `STEP_CHANGED` instead of granting a picture someone had unlinked.
   */
  pictureVersion: z.string(),
});
export type PointStep = z.infer<typeof PointStep>;

/** A saved step and how many children reached something at once because of the save (quietly, no celebration). */
export const StepSaved = z.object({ step: PointStep, quietly: z.number().int().min(0) });
export type StepSaved = z.infer<typeof StepSaved>;
export const STEP_PICTURES_MAX = 40;
const PictureIds = z.array(Id).max(STEP_PICTURES_MAX);

export const listPointSteps = endpoint({
  method: 'GET',
  path: '/api/teacher/contexts/:contextId/class-points/steps',
  access: 'teacher',
  input: z.object({ contextId: Id }),
  /** The live steps by threshold, then the removed ones. */
  output: z.object({ enabled: z.boolean(), steps: z.array(PointStep) }),
});

export const createPointStep = endpoint({
  method: 'POST',
  path: '/api/teacher/contexts/:contextId/class-points/steps',
  access: 'teacher',
  input: z.object({ contextId: Id, threshold: StepThreshold, kind: StepKind, label: LocalizedText.optional(), pictureIds: PictureIds.optional() }),
  output: StepSaved,
});

export const updatePointStep = endpoint({
  method: 'PATCH',
  path: '/api/teacher/class-points/steps/:stepId',
  access: 'teacher',
  /** Send only what changed. `pictureIds` needs `pictureVersion` of the step as the editor opened it. A removed step takes only a picture change. */
  input: z.object({ stepId: Id, threshold: StepThreshold.optional(), kind: StepKind.optional(), label: LocalizedText.optional(), pictureIds: PictureIds.optional(), pictureVersion: z.string().max(40).optional() }),
  output: StepSaved,
});

export const setPointStepArchived = endpoint({
  method: 'POST',
  path: '/api/teacher/class-points/steps/:stepId/archive',
  access: 'teacher',
  input: z.object({ stepId: Id, archived: z.boolean() }),
  output: StepSaved,
});

/** Before saving: how many children would reach a step at once with this threshold (a new step, or `stepId` moved). */
export const previewPointStep = endpoint({
  method: 'GET',
  path: '/api/teacher/contexts/:contextId/class-points/steps-preview',
  access: 'teacher',
  input: z.object({ contextId: Id, threshold: z.coerce.number().int().min(1).max(STEP_THRESHOLD_MAX), stepId: Id.optional() }),
  output: z.object({ children: z.number().int().min(0), available: z.boolean() }),
});

// ---------------------------------------------------------------- privileges (teacher)
export const PrivilegeItem = z.object({
  reachedId: z.string(),
  studentId: z.string(),
  fullName: z.string().meta(pii('studentName')),
  threshold: z.number().int(),
  label: LocalizedText,
  state: PrivilegeState,
  plannedDate: IsoDate.nullable(),
  doneDate: IsoDate.nullable(),
  reachedAt: z.number(),
});
export type PrivilegeItem = z.infer<typeof PrivilegeItem>;

export const listPrivileges = endpoint({
  method: 'GET',
  path: '/api/teacher/contexts/:contextId/class-points/privileges',
  access: 'teacher',
  input: z.object({ contextId: Id }),
  /** Children in the class today, rewards not taken away: waiting (oldest first), planned (by day), done (newest first). */
  output: z.object({ enabled: z.boolean(), today: IsoDate, timezone: z.string(), items: z.array(PrivilegeItem) }),
});

/** owed, or planned for a day (`date` required, today or later), or done (on `date`, default today). */
export const setPrivilegeState = endpoint({
  method: 'POST',
  path: '/api/teacher/class-points/reached/:reachedId/privilege',
  access: 'teacher',
  input: z.object({ reachedId: Id, state: PrivilegeState, date: IsoDate.optional() }),
  output: Ok,
});

/**
 * The tile badge: privileges waiting (owed) across the teacher's class+subjects that have the module on. Polled every
 * minute, so it is a background poll (PIN-7): it checks the PIN unlock but never slides its window.
 */
export const privilegesOwed = endpoint({
  method: 'GET',
  path: '/api/teacher/class-points/privileges-owed',
  access: 'teacher',
  background: true,
  input: z.object({}),
  output: z.object({ owed: z.number().int().min(0) }),
});

// ---------------------------------------------------------------- taking a reward away (teacher)
const Reason = z.string().trim().min(TAKE_REASON_MIN).max(TAKE_REASON_MAX);

export const takeAwayReward = endpoint({
  method: 'POST',
  path: '/api/teacher/class-points/reached/:reachedId/take-away',
  access: 'teacher',
  input: z.object({ reachedId: Id, reason: Reason }),
  output: Ok,
});

export const giveBackReward = endpoint({
  method: 'POST',
  path: '/api/teacher/class-points/reached/:reachedId/give-back',
  access: 'teacher',
  input: z.object({ reachedId: Id }),
  output: Ok,
});

/** One reward a child has, in the class overview (teacher only: the reason of a take-away is hers). */
export const RewardRow = z.object({
  reachedId: z.string(),
  stepId: z.string(),
  kind: StepKind,
  threshold: z.number().int(),
  label: LocalizedText,
  privilegeState: PrivilegeState.nullable(),
  taken: z.boolean(),
  takeReason: z.string().nullable().meta(pii('teacherText')),
  pictures: z.array(CharacterOption),
});
export type RewardRow = z.infer<typeof RewardRow>;

/** A step on the classroom student card: the next one, or a reward reached (never one that was taken away, never its state). */
export const CardStep = z.object({ threshold: z.number().int(), kind: StepKind, label: LocalizedText });
export type CardStep = z.infer<typeof CardStep>;
