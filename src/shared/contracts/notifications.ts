/**
 * Teacher notifications (S14e3, D-155): the bell, the notifications page and its settings. All
 * `teacher` access (423 while the classroom lock is on; the bell lives behind the PIN gate).
 *
 * The list re-checks access on every read: only students the teacher teaches now (in that subject,
 * with the category's module on) are listed. Snippets are at most SNIPPET_MAX characters of the
 * student's own text, only for items that still exist and are not hidden, and never a text that the
 * current word lists would block. No private notes, no Secret Student data, no blocked words.
 */
import { z } from 'zod';
import { ADMIN_CATEGORIES, NotificationCategory, NotificationGroup, NotificationSettings, NotificationSettingsInput, NOTIFICATION_ENTITIES } from '../notifications.ts';
import { LocalizedText, endpoint, Empty } from './define.ts';
import { Id, TimeZone } from './school.ts';

export const NotificationItem = z.object({
  id: z.string(),
  category: NotificationCategory,
  /** Null for a notice about the teacher's own lesson (S37, D-218: `lessonStillRunning`, `lessonAutoEnded`). */
  student: z.object({ id: z.string(), fullName: z.string() }).nullable(),
  /** The teacher's own class+subject for the student (deep links), when there is one. */
  context: z.object({ id: z.string(), classId: z.string(), className: z.string(), subjectName: LocalizedText }).nullable(),
  entity: z.enum(NOTIFICATION_ENTITIES),
  /** The goal the item belongs to (goals, entries, evidence on a goal), for the deep link. */
  goalId: z.string().nullable(),
  count: z.number().int().min(1),
  /**
   * A notice about one give to several children (S45, D-237: achievements or privileges earned together): the
   * children it names now, in name order (only ones the teacher still teaches, never one whose award or reward
   * was taken back). Null for every other row. `student` is null on such a row and `count` is their number.
   */
  students: z.array(z.object({ id: z.string(), fullName: z.string() })).nullable(),
  localDate: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  read: z.boolean(),
  /** Up to SNIPPET_MAX characters of the student's own text; null when there is none to show. */
  snippet: z.string().nullable(),
  /** The achievement's name (achievementEarned). */
  label: LocalizedText.nullable(),
  /** The item was deleted, hidden or taken back since. */
  gone: z.boolean(),
  /**
   * `lessonAutoEnded` (S37, D-218): the lesson and until when End Lesson can still be filled in; null
   * once that is over (the end of the next school day) or done, so the link is gone by itself.
   */
  fillIn: z.object({ lessonId: z.string(), until: z.number() }).nullable(),
  /** `goalDueSoon` (S48, D-285): the goal's "by when" day as it is now (`YYYY-MM-DD`); null for every other row. */
  dueOn: z.string().nullable(),
  /**
   * `themeDecided` (S56h, D-351): what an administrator decided about the teacher's own theme draft, with the
   * theme's name as it was then (from the decision's audit record); null for every other row and when the
   * record cannot be read.
   */
  theme: z.object({ key: z.string(), name: LocalizedText, decision: z.enum(['approved', 'declined']) }).nullable(),
});
export type NotificationItem = z.infer<typeof NotificationItem>;

const Flag = z.enum(['0', '1']);
export const notificationsList = endpoint({
  method: 'GET',
  path: '/api/teacher/notifications',
  access: 'teacher',
  input: z.object({ unread: Flag.optional(), group: NotificationGroup.optional(), contextId: Id.optional() }),
  output: z.object({ items: z.array(NotificationItem), unread: z.number().int(), truncated: z.boolean() }),
});

/**
 * Polled every 60 s while the bell is on screen; answers 304 to a matching `If-None-Match`. A
 * background poll: it never keeps a classroom device's PIN unlock alive (PIN-7).
 */
export const notificationsCount = endpoint({
  method: 'GET',
  path: '/api/teacher/notifications/count',
  access: 'teacher',
  background: true,
  input: Empty,
  output: z.object({ unread: z.number().int() }),
});

export const markNotificationsRead = endpoint({
  method: 'POST',
  path: '/api/teacher/notifications/read',
  access: 'teacher',
  input: z.union([z.object({ ids: z.array(Id).min(1).max(500) }), z.object({ all: z.literal(true) })]),
  output: z.object({ ok: z.literal(true), unread: z.number().int() }),
});

export const NotificationSettingsView = NotificationSettings.extend({
  /** The school sends email (SMTP configured) and the account has an address, so the digest can arrive. */
  emailReady: z.boolean(),
  hasEmail: z.boolean(),
});
export type NotificationSettingsView = z.infer<typeof NotificationSettingsView>;

export const getNotificationSettings = endpoint({
  method: 'GET',
  path: '/api/teacher/notification-settings',
  access: 'teacher',
  input: Empty,
  output: NotificationSettingsView,
});

export const setNotificationSettings = endpoint({
  method: 'PUT',
  path: '/api/teacher/notification-settings',
  access: 'teacher',
  input: NotificationSettingsInput,
  output: NotificationSettingsView,
});

// ---------------------------------------------------------------- administrators (S40, D-228)
/**
 * Notices for administrators (S40, D-228; S43, D-231; S56h, D-351). `admin` access (423 while locked, like the
 * teacher bell). An address change can show the account's name, never an address. A sign-in summary
 * shows counts and its reporting window, never who tried to sign in. A theme that waits for approval shows
 * the theme's name and state now and the teacher who proposed it, never the package.
 */
export const AdminNotificationItem = z.object({
  id: z.string(),
  category: z.enum(ADMIN_CATEGORIES),
  /**
   * The account the notice is about (a category whose rule has `aboutPerson`), or for `themeApproval` the
   * teacher who proposed the theme (from its proposal record once the theme is deleted); null for the others
   * and when it no longer exists.
   */
  person: z.object({ id: z.string(), displayName: z.string() }).nullable(),
  /**
   * `themeApproval` (S56h, D-351): the theme as it is now: its key, its name (once deleted, the name its
   * deletion record kept; null if none) and its status (`draft` = still waiting; null once deleted). Null
   * for every other category.
   */
  theme: z.object({ key: z.string(), name: LocalizedText.nullable(), status: z.enum(['draft', 'enabled', 'disabled']).nullable() }).nullable(),
  /** The school day it is about (school timezone), for the daily categories. */
  localDate: z.string(),
  /**
   * Counts or timestamps a category shows, read when the page is shown (`ADMIN_DETAILS` in
   * `adminService.ts`, allow-listed per category): whole numbers only, never an address, a name or text.
   */
  detail: z.record(z.string().max(40), z.number().int().min(0)).nullable(),
  /** Number of events the notice represents (for a daily summary, the total). */
  count: z.number().int().min(1),
  createdAt: z.number(),
  updatedAt: z.number(),
  read: z.boolean(),
});
export type AdminNotificationItem = z.infer<typeof AdminNotificationItem>;

export const adminNotificationsList = endpoint({
  method: 'GET',
  path: '/api/admin/notifications',
  access: 'admin',
  input: z.object({ unread: Flag.optional() }),
  output: z.object({
    items: z.array(AdminNotificationItem), unread: z.number().int(), truncated: z.boolean(),
    /** School timezone for reporting windows, regardless of the browser's local timezone. */
    timezone: TimeZone,
  }),
});

/** Polled like the teacher bell (ETag, background: never keeps a classroom device's PIN unlock alive). */
export const adminNotificationsCount = endpoint({
  method: 'GET',
  path: '/api/admin/notifications/count',
  access: 'admin',
  background: true,
  input: Empty,
  output: z.object({ unread: z.number().int() }),
});

export const markAdminNotificationsRead = endpoint({
  method: 'POST',
  path: '/api/admin/notifications/read',
  access: 'admin',
  input: z.union([z.object({ ids: z.array(Id).min(1).max(500) }), z.object({ all: z.literal(true) })]),
  output: z.object({ ok: z.literal(true), unread: z.number().int() }),
});

/**
 * The administrator's own notification settings (S56h, D-351), shown on Admin → Notifications: one email
 * switch, "Email me when a theme waits for approval" (default on). The in-app notices have no switch.
 */
export const AdminNotificationSettings = z.object({
  themeApprovalEmail: z.boolean(),
  /** The school sends email (SMTP configured). */
  emailReady: z.boolean(),
  /** The account has an email address. */
  hasEmail: z.boolean(),
});
export type AdminNotificationSettings = z.infer<typeof AdminNotificationSettings>;

export const getAdminNotificationSettings = endpoint({
  method: 'GET',
  path: '/api/admin/notification-settings',
  access: 'admin',
  input: Empty,
  output: AdminNotificationSettings,
});

export const setAdminNotificationSettings = endpoint({
  method: 'PUT',
  path: '/api/admin/notification-settings',
  access: 'admin',
  input: z.object({ themeApprovalEmail: z.boolean() }),
  output: AdminNotificationSettings,
});
