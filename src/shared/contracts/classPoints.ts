/**
 * Class Points contracts (S38a, D-219, D-220). A per class+subject, opt-in module. The classroom reads
 * rules, totals and this lesson's gives from the polled lesson state and gives or takes back points with
 * outbox commands (no PIN). Rules, resets, history and voids are `teacher` endpoints (PIN-gated).
 * Rule 7 exception (D-220): a minus point appears on a classroom screen only as it happens; no
 * classroom response ever carries a history, count or list of a child's minus points beyond the gives
 * of the running lesson. No `mcp` field: nothing here is offered to AI tools.
 */
import { z } from 'zod';
import { MAX_GIVE_CHILDREN, RULE_VALUE_MAX } from '../classPoints.ts';
import { BadgeIconKey } from './achievements.ts';
import { ChooseCharacter } from './classPointCharacters.ts';
import { LocalizedText, Ok, endpoint, pii } from './define.ts';
import { LadderStep, ReachedCue, RewardRow } from './classPointsSteps.ts';
import { Id, RequiredLocalizedText } from './school.ts';

export const RuleValue = z
  .number()
  .int()
  .min(-RULE_VALUE_MAX)
  .max(RULE_VALUE_MAX)
  .refine((v) => v !== 0, 'A rule cannot be worth 0');

export const PointRule = z.object({
  id: z.string(),
  label: LocalizedText,
  icon: BadgeIconKey,
  value: z.number().int(),
  archived: z.boolean(),
});
export type PointRule = z.infer<typeof PointRule>;

/**
 * A change the classroom shows for a moment (D-220): the rule, its value and the children it went to.
 * `ageMs` is how old it was when the server answered; the client hides a line by its own timer from the
 * moment it got the response, never by comparing clocks.
 */
export const PointChange = z.object({
  batchId: z.string(),
  label: LocalizedText,
  icon: BadgeIconKey,
  value: z.number().int(),
  studentIds: z.array(z.string()),
  ageMs: z.number().int().min(0),
});
export type PointChange = z.infer<typeof PointChange>;

/**
 * Class Points in the polled lesson state: null without a lesson or while the module is off. The rule 7
 * exception (D-220) in numbers: totals (never below 0), the gives that are less than 30 seconds old,
 * and the last plus of the lesson. Nothing older than that, no minus count, no minus history.
 */
export const ClassPointsLessonState = z.object({
  /** Totals above 0, by student id; a child who is not listed has 0. Never below 0. */
  totals: z.record(z.string(), z.number().int().min(0)),
  /** Live gives less than 30 seconds old (plus and minus), newest first. */
  recent: z.array(PointChange),
  /** The newest live plus give of this lesson, whatever its age (the strip box keeps it); null when none. */
  lastPlus: PointChange.nullable(),
  /** Only selected, displayable pictures in this context's roster (D-223). */
  characterPictures: z.record(z.string(), Id).optional(),
  /** The live reward steps (S38b), by threshold: the board predicts a step reached at the tap from them (D-224). */
  steps: z.array(LadderStep),
  /** The steps each child has a row for (taken away or not), ids only; a child with none is not listed. */
  reachedIds: z.record(z.string(), z.array(z.string())),
  /** Steps reached by gives of this lesson in the last two minutes, for the boards that did not give them (D-224). */
  reached: z.array(ReachedCue),
});
export type ClassPointsLessonState = z.infer<typeof ClassPointsLessonState>;

/** One give of the running lesson, in the give screen's "Given this lesson" list. */
export const PointGive = z.object({
  batchId: z.string(),
  ruleId: z.string(),
  label: LocalizedText,
  icon: BadgeIconKey,
  value: z.number().int(),
  /** The children whose point still counts. */
  studentIds: z.array(z.string()),
  /** Can Undo still take it back? 10 minutes from the give's ARRIVAL on the server to the Undo's arrival (never from the tap). */
  undoable: z.boolean(),
});
export type PointGive = z.infer<typeof PointGive>;

/**
 * The give screen's own classroom GET: the active rules and the running lesson's gives (D-220). With no
 * running lesson (or a lesson id that is not the running one) the list is empty and nothing from an
 * earlier lesson is ever listed. The starter rules are written here the first time (never in the polled
 * lesson state).
 */
export const classroomClassPoints = endpoint({
  method: 'GET',
  path: '/api/classroom/contexts/:contextId/class-points',
  access: 'classroom',
  input: z.object({ contextId: Id, lessonId: Id.optional() }),
  output: z.object({ enabled: z.boolean(), pointRules: z.array(PointRule), gives: z.array(PointGive) }),
});

// ---------------------------------------------------------------- commands (POST /api/commands)
const LessonRef = { contextId: Id, lessonId: Id };
export const ClassPointsCommands = {
  /**
   * One rule for one or several children (the give's opId is its batch id). `givenAt` is when the
   * teacher tapped (the classroom's server-corrected clock), so a give queued offline neither shows its
   * minus line again nor restarts its Undo time when it arrives. Omitted = server time.
   */
  'classPoints.give': z.object({
    ...LessonRef,
    ruleId: Id,
    studentIds: z
      .array(Id)
      .min(1)
      .max(MAX_GIVE_CHILDREN)
      .refine((ids) => new Set(ids).size === ids.length, 'Each child once'),
    givenAt: z.number().int().nonnegative().optional(),
    /** The rule's value as the teacher saw it at the tap: a rule changed since (even to a minus) is refused with RULE_CHANGED. */
    ruleValue: z.number().int().optional(),
  }),
  /** Takes a give of this lesson back (voids it, never deletes) within 10 minutes, counted from the give's arrival to the Undo's arrival on the server (never from the tap). Idempotent. */
  'classPoints.undo': z.object({ ...LessonRef, batchId: z.string().uuid() }),
  'classPoints.chooseCharacter': ChooseCharacter,
} as const;
export type ClassPointsCommandType = keyof typeof ClassPointsCommands;
export type ClassPointsCommandPayload<T extends ClassPointsCommandType> = z.input<(typeof ClassPointsCommands)[T]>;

/** A give's answer is an acknowledgement: no child, no value (a retry after the lesson ended must not reveal a minus). */
export const GiveResult = z.object({ batchId: z.string() });

// ---------------------------------------------------------------- rules (teacher area)
export const listPointRules = endpoint({
  method: 'GET',
  path: '/api/teacher/contexts/:contextId/class-points/rules',
  access: 'teacher',
  input: z.object({ contextId: Id }),
  /** Active rules in the teacher's order, then the removed ones. */
  output: z.object({ enabled: z.boolean(), rules: z.array(PointRule) }),
});

export const createPointRule = endpoint({
  method: 'POST',
  path: '/api/teacher/contexts/:contextId/class-points/rules',
  access: 'teacher',
  input: z.object({ contextId: Id, label: RequiredLocalizedText, icon: BadgeIconKey, value: RuleValue }),
  output: PointRule,
});

export const updatePointRule = endpoint({
  method: 'PATCH',
  path: '/api/teacher/class-points/rules/:ruleId',
  access: 'teacher',
  input: z.object({ ruleId: Id, label: RequiredLocalizedText.optional(), icon: BadgeIconKey.optional(), value: RuleValue.optional() }),
  output: PointRule,
});

export const setPointRuleArchived = endpoint({
  method: 'POST',
  path: '/api/teacher/class-points/rules/:ruleId/archive',
  access: 'teacher',
  input: z.object({ ruleId: Id, archived: z.boolean() }),
  output: PointRule,
});

/** The new order of the active rules (every active rule of the class+subject, once). */
export const orderPointRules = endpoint({
  method: 'PUT',
  path: '/api/teacher/contexts/:contextId/class-points/rules-order',
  access: 'teacher',
  input: z.object({ contextId: Id, ruleIds: z.array(Id).min(1).max(64) }),
  output: Ok,
});

/** Adds the active rules of another of the teacher's class+subjects that this one does not have yet. */
export const copyPointRules = endpoint({
  method: 'POST',
  path: '/api/teacher/contexts/:contextId/class-points/rules-copy',
  access: 'teacher',
  input: z.object({ contextId: Id, fromContextId: Id }),
  output: z.object({ added: z.number().int(), skipped: z.number().int() }),
});

// ---------------------------------------------------------------- overview, history, resets (teacher area)
export const classPointsOverview = endpoint({
  method: 'GET',
  path: '/api/teacher/contexts/:contextId/class-points',
  access: 'teacher',
  input: z.object({ contextId: Id }),
  output: z.object({
    enabled: z.boolean(),
    /** The children in the class today, in name order (never sorted by points). */
    students: z.array(
      z.object({
        id: z.string(),
        fullName: z.string().meta(pii('studentName')),
        initials: z.string().meta(pii('studentInitials')),
        avatarHue: z.number().int(),
        total: z.number().int().min(0),
        /** The rewards the child has reached (taken away ones marked, with the teacher's reason). */
        rewards: z.array(RewardRow),
      }),
    ),
  }),
});

export const PointHistoryLine = z.object({
  eventId: z.string(),
  studentId: z.string(),
  fullName: z.string().meta(pii('studentName')),
  label: LocalizedText,
  icon: BadgeIconKey,
  value: z.number().int(),
  at: z.number(),
  voidedAt: z.number().nullable(),
  /** The teacher's reason for a void; null for a line taken back with Undo. */
  voidReason: z.string().nullable().meta(pii('teacherText')),
});
export type PointHistoryLine = z.infer<typeof PointHistoryLine>;

export const PointResetLine = z.object({
  batchId: z.string(),
  at: z.number(),
  /** How many children this reset covered. */
  students: z.number().int(),
  /** The child's name when it covered one child, else null. */
  fullName: z.string().nullable().meta(pii('studentName')),
  undoneAt: z.number().nullable(),
  /** Until when it can still be undone; null once undone or too late. */
  undoUntil: z.number().nullable(),
});
export type PointResetLine = z.infer<typeof PointResetLine>;

export const classPointsHistory = endpoint({
  method: 'GET',
  path: '/api/teacher/contexts/:contextId/class-points/history',
  access: 'teacher',
  input: z.object({ contextId: Id, studentId: Id.optional(), sign: z.enum(['plus', 'minus']).optional(), page: z.coerce.number().int().min(1).default(1) }),
  output: z.object({
    timezone: z.string(),
    page: z.number().int(),
    pages: z.number().int(),
    /** One line per child of a give, newest first. */
    lines: z.array(PointHistoryLine),
    resets: z.array(PointResetLine),
  }),
});

export const voidPoint = endpoint({
  method: 'POST',
  path: '/api/teacher/class-points/events/:eventId/void',
  access: 'teacher',
  input: z.object({ eventId: Id, reason: z.string().trim().min(3).max(200) }),
  output: Ok,
});

/** One child (`studentId`) or the whole class (null). */
export const resetPoints = endpoint({
  method: 'POST',
  path: '/api/teacher/contexts/:contextId/class-points/resets',
  access: 'teacher',
  input: z.object({ contextId: Id, studentId: Id.nullable() }),
  output: z.object({ batchId: z.string(), students: z.number().int() }),
});

export const undoPointReset = endpoint({
  method: 'POST',
  path: '/api/teacher/class-points/resets/:batchId/undo',
  access: 'teacher',
  input: z.object({ batchId: Id }),
  output: Ok,
});
