/**
 * Teacher notifications (S14e3, D-155): what a student did that a teacher may want to see later.
 * Shared by the server (writer, digest) and the client (bell, page, settings).
 *
 * - A notification row holds ids only (student, subject, class+subject, the thing it is about) and a
 *   count; the text a teacher sees is read at display time, after the access check, so a deleted or
 *   hidden item, or a student the teacher no longer teaches, never shows.
 * - Categories are switched per teacher (the user setting `notifications.settings`); `DEFAULT_ON`
 *   lists the ones that start on. Two categories are daily aggregates (one row per teacher, student,
 *   category and day, with a count): blocked text and Super Speakers points.
 * - Notices for administrators (S40, D-228, `ADMIN_CATEGORIES`) share the table and the sink but are in no teacher group.
 * - The optional daily email digest is off by default and carries counts only (student names only
 *   when the teacher opts in), never student text.
 * - Theme approvals (S56h, D-351): `themeApproval` tells every administrator that a teacher's theme draft
 *   waits for approval (an administrator category, emailed too); `themeDecided` tells the teacher who
 *   proposed it what was decided (a personal category: one recipient, `PERSONAL_CATEGORIES`).
 */
import { z } from 'zod';
import type { PolicyKey } from './modules.ts';

export const NOTIFICATION_CATEGORIES = [
  'goalCreated',
  'goalEdited',
  'goalAchieved',
  'reflection',
  'note',
  'selfAssessment',
  'evidenceText',
  'evidenceLink',
  'evidencePicture',
  'evidenceDocument',
  'evidenceVoice',
  'evidenceVideo',
  'achievementEarned',
  'avatarChanged',
  'avatarPicture',
  'textBlocked',
  'linkNewDevice',
  'speakersPoints',
  'lessonStillRunning',
  'lessonAutoEnded',
  'emailChanged',
  'signInAlert',
  'privilegeOwed',
  'goalDueSoon',
  'themeApproval',
  'themeDecided',
] as const;
export const NotificationCategory = z.enum(NOTIFICATION_CATEGORIES);
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

/** Categories that start on (owner decision 2026-11-09); the others start off. */
export const DEFAULT_ON: Readonly<Record<NotificationCategory, boolean>> = {
  goalCreated: true,
  goalEdited: true,
  goalAchieved: true,
  reflection: true,
  note: true,
  selfAssessment: true,
  evidenceText: true,
  evidenceLink: true,
  evidencePicture: true,
  evidenceDocument: true,
  evidenceVoice: true,
  /** S27a (D-193). */
  evidenceVideo: true,
  achievementEarned: true,
  avatarChanged: false,
  /** S24 (D-184): a student sent their own picture to check (on by default: nobody else sees it until a teacher decides). */
  avatarPicture: true,
  textBlocked: false,
  linkNewDevice: false,
  speakersPoints: false,
  /** S37 (D-218): about the teacher's own lesson, not a student (`studentId` null); on, the teacher asked for them. */
  lessonStillRunning: true,
  lessonAutoEnded: true,
  /** S40 (D-228): for administrators, about a person's sign-in address; always on (administrators have no switches). */
  emailChanged: true,
  /** S43 (D-231): for administrators, the daily summary of failed sign-ins and lockouts. */
  signInAlert: true,
  /** S45 (D-237): children reached a privilege step with a give (one line per give, naming them); on, the owner asked for it. */
  privilegeOwed: true,
  /** S48 (D-285): a goal's "by when" day is three days away or closer (once per goal and day, from the notifications tick); on. */
  goalDueSoon: true,
  /** S56h (D-351): for administrators, a teacher's theme draft waits for approval; always on (no in-app switch; the email has its own). */
  themeApproval: true,
  /** S56h (D-351): an administrator approved or declined the teacher's own theme draft; on. */
  themeDecided: true,
};

/** One row per teacher, student, category and local day, with a count (unique partial index). */
export const AGGREGATE_CATEGORIES = ['textBlocked', 'speakersPoints'] as const satisfies readonly NotificationCategory[];
export const isAggregate = (c: NotificationCategory) => (AGGREGATE_CATEGORIES as readonly string[]).includes(c);

/** The module whose switch gates a category (null = core: always on while the teacher teaches the student). */
export const CATEGORY_MODULE: Readonly<Record<NotificationCategory, PolicyKey | null>> = {
  goalCreated: 'goals',
  goalEdited: 'goals',
  goalAchieved: 'goals',
  reflection: 'goals',
  note: 'goals',
  selfAssessment: 'goals',
  evidenceText: 'goals',
  evidenceLink: 'goals',
  evidencePicture: 'goals',
  evidenceDocument: 'goals',
  evidenceVoice: 'goals',
  evidenceVideo: 'goals',
  achievementEarned: 'achievements',
  avatarChanged: null,
  avatarPicture: null,
  textBlocked: null,
  linkNewDevice: null,
  speakersPoints: 'superSpeakers',
  lessonStillRunning: null,
  lessonAutoEnded: null,
  emailChanged: null,
  signInAlert: null,
  privilegeOwed: 'classPoints',
  goalDueSoon: 'goals',
  themeApproval: null,
  themeDecided: null,
};

/** Groups for the page's filter and the settings screen, in display order. */
export const NOTIFICATION_GROUPS = {
  goals: ['goalCreated', 'goalEdited', 'goalAchieved', 'goalDueSoon', 'reflection', 'note', 'selfAssessment'],
  evidence: ['evidenceText', 'evidenceLink', 'evidencePicture', 'evidenceDocument', 'evidenceVoice', 'evidenceVideo'],
  achievements: ['achievementEarned', 'privilegeOwed', 'speakersPoints'],
  other: ['avatarChanged', 'avatarPicture', 'textBlocked', 'linkNewDevice'],
  lessons: ['lessonStillRunning', 'lessonAutoEnded'],
  themes: ['themeDecided'],
} as const satisfies Record<string, readonly NotificationCategory[]>;
export type NotificationGroup = keyof typeof NOTIFICATION_GROUPS;
export const NOTIFICATION_GROUP_KEYS = Object.keys(NOTIFICATION_GROUPS) as NotificationGroup[];
export const NotificationGroup = z.enum(['goals', 'evidence', 'achievements', 'other', 'lessons', 'themes']);
/** The teacher group of a category; null for the administrator categories (`isAdminCategory`). */
export const groupOf = (c: NotificationCategory): NotificationGroup | null => NOTIFICATION_GROUP_KEYS.find((g) => (NOTIFICATION_GROUPS[g] as readonly string[]).includes(c)) ?? null;

/**
 * What a row is about (`notifications.entity`). S56h (D-351): `custom_theme` names a theme key (a draft that
 * waits for approval); `theme_decision` names the audit record of an administrator's decision on a draft
 * (`theme.enable` or `theme.delete`), from which the read side takes the theme's name and the outcome.
 */
export const NOTIFICATION_ENTITIES = ['goal', 'goal_entry', 'evidence', 'student_achievement', 'student', 'student_link', 'text_check', 'point_event', 'lesson', 'user', 'sign_in_summary', 'achievement_batch', 'class_point_batch', 'custom_theme', 'theme_decision'] as const;

/**
 * S45 (D-237): what a notice about ONE GIVE is about. A Class Points give to several children can earn each of
 * them an achievement or a privilege at once; instead of one line per child the teacher of the class+subject
 * gets one line for the give. Such a row has no student (`studentId` null, `contextId` set), names the give's
 * batch in `entityId` and counts the children; who they are is read when the page is shown (only children the
 * teacher still teaches, never an award or a reward taken back since).
 */
export const GIVE_ENTITIES = ['achievement_batch', 'class_point_batch'] as const satisfies readonly (typeof NOTIFICATION_ENTITIES)[number][];
/** The record a notice about achievements earned with one give points at: the give's batch id (never an audit record type). */
export const ACHIEVEMENT_GIVE = 'achievement_batch' satisfies (typeof GIVE_ENTITIES)[number];
export const isGiveEntity = (e: string) => (GIVE_ENTITIES as readonly string[]).includes(e);

/** Categories about the teacher's own lesson rather than a student (S37, D-218): rows without a student. */
export const LESSON_CATEGORIES = ['lessonStillRunning', 'lessonAutoEnded'] as const satisfies readonly NotificationCategory[];
export const isLessonCategory = (c: NotificationCategory) => (LESSON_CATEGORIES as readonly string[]).includes(c);
export type NotificationEntity = (typeof NOTIFICATION_ENTITIES)[number];

/**
 * Categories for administrators (S40, D-228): rows without a student or a class+subject. They are
 * in no teacher group; only active administrators get them, with the rules below.
 */
export const ADMIN_CATEGORIES = ['emailChanged', 'signInAlert', 'themeApproval'] as const satisfies readonly NotificationCategory[];
export type AdminCategory = (typeof ADMIN_CATEGORIES)[number];
export const isAdminCategory = (c: NotificationCategory): c is AdminCategory => (ADMIN_CATEGORIES as readonly string[]).includes(c);

/**
 * How an administrator category is written (S40, D-228). Also declare its common category keys,
 * `ADMIN_DETAILS` read rule, and `ADMIN_CATEGORY_VIEWS` client entry. Administrators have no switches.
 * - `excludeActor`: omit the administrator who caused the event.
 * - `dedupe`: `entity` (an unread row about the same record), `daily` (one row a day, later events add
 *   to its count) or `dailyOnce` (one row a day, later events change nothing: a summary a tick writes).
 *   See `writeAdminNotification`.
 * - `aboutPerson`: `entityId` is an account, whose name the page shows.
 * - `mandatory`: written whatever the administrator's stored preference says (no switch exists; an old or
 *   hand-written `false` cannot silence it). `signInAlert` is not mandatory: its stored preference is respected.
 */
export interface AdminCategoryRule {
  excludeActor: boolean;
  dedupe: 'entity' | 'daily' | 'dailyOnce';
  aboutPerson: boolean;
  mandatory: boolean;
}
export const ADMIN_CATEGORY_RULES: Readonly<Record<AdminCategory, AdminCategoryRule>> = {
  emailChanged: { excludeActor: true, dedupe: 'entity', aboutPerson: true, mandatory: true },
  signInAlert: { excludeActor: false, dedupe: 'dailyOnce', aboutPerson: false, mandatory: false },
  /** S56h (D-351): `entityId` is the theme key; written by `notifyThemeApproval` (notifications/themeEmails.ts). */
  themeApproval: { excludeActor: true, dedupe: 'entity', aboutPerson: false, mandatory: true },
};

/**
 * Personal categories (S56h, D-351): a notice for ONE named account (`NotifyEvent.recipientUserId`), about
 * something of their own rather than a student or a class+subject. The sink writes it only for an active
 * teacher with the category on, never for the actor; the read side shows it to that teacher alone.
 */
export const PERSONAL_CATEGORIES = ['themeDecided'] as const satisfies readonly NotificationCategory[];
export const isPersonalCategory = (c: NotificationCategory) => (PERSONAL_CATEGORIES as readonly string[]).includes(c);

/** Longest snippet of student text on the notifications page (characters, then "…"). */
export const SNIPPET_MAX = 120;
/** Rows a teacher sees at most on the page (newest first). */
export const NOTIFICATIONS_PAGE_MAX = 300;

export const DigestSettings = z.object({
  enabled: z.boolean(),
  /** Local hour (school timezone) after which the day's email is sent. */
  hour: z.number().int().min(0).max(23),
  /** Name the students in the email (counts per student); off = counts per kind only. */
  includeNames: z.boolean(),
});
export type DigestSettings = z.infer<typeof DigestSettings>;

export const DEFAULT_DIGEST_SETTINGS: DigestSettings = { enabled: false, hour: 16, includeNames: false };

/**
 * What the notification settings page sends: the categories. S56i (D-352): the email fields are still accepted
 * from an older page or script, and the server writes them through the email registry (`server/lib/emails.ts`);
 * a request that leaves one out keeps its stored value. The administrator's theme approval switch is not taken
 * here (it is on the Emails page).
 */
export const NotificationSettingsInput = z.object({
  categories: z.partialRecord(NotificationCategory, z.boolean()),
  digest: DigestSettings.optional(),
  lessonAutoEndedEmail: z.boolean().optional(),
  /** S56h (D-351): teachers: email me when my theme draft is approved or declined (default on). */
  themeDecidedEmail: z.boolean().optional(),
});
export type NotificationSettingsInput = z.infer<typeof NotificationSettingsInput>;

/**
 * Stored per account (user setting `notifications.settings`). Categories not stored use `DEFAULT_ON`. The email
 * switches (and the digest's hour and names switch) are read and written only through the email registry
 * (`server/lib/emails.ts`, S56i, D-352); they stay here, where they were before S56i, so nothing stored moves.
 */
export const NotificationSettings = NotificationSettingsInput.extend({
  digest: DigestSettings.default(DEFAULT_DIGEST_SETTINGS),
  lessonAutoEndedEmail: z.boolean().default(true),
  /** S56h (D-351): administrators: email me when a theme waits for approval (default on). */
  themeApprovalEmail: z.boolean().default(true),
  themeDecidedEmail: z.boolean().default(true),
});
export type NotificationSettings = z.infer<typeof NotificationSettings>;

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  categories: {},
  digest: DEFAULT_DIGEST_SETTINGS,
  lessonAutoEndedEmail: true,
  themeApprovalEmail: true,
  themeDecidedEmail: true,
};

/** Is the category on for these settings (stored value, else the default)? */
export const categoryOn = (s: Pick<NotificationSettings, 'categories'>, c: NotificationCategory) => s.categories[c] ?? DEFAULT_ON[c];

/** Cuts student text to `max` characters (by code point) with an ellipsis. */
export function snippetOf(text: string | null | undefined, max = SNIPPET_MAX): string | null {
  const flat = (text ?? '').replace(/\s+/gu, ' ').trim();
  if (!flat) return null;
  const chars = [...flat];
  return chars.length <= max ? flat : `${chars.slice(0, max - 1).join('').trimEnd()}…`;
}
