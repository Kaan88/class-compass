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
import { ADMIN_CATEGORIES, NotificationCategory, NotificationGroup, NotificationSettings, NOTIFICATION_ENTITIES } from '../notifications.ts';
import { LocalizedText, endpoint, Empty } from './define.ts';
import { Id } from './school.ts';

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
  input: NotificationSettings,
  output: NotificationSettingsView,
});

// ---------------------------------------------------------------- administrators (S40, D-228)
/**
 * Notices for administrators (S40, D-228): today only "the address of an account changed". `admin`
 * access (423 while locked, like the teacher bell). The row holds the account's id; the name is read
 * when the page is shown. The old and the new address are never in a notice: the audit log has them
 * (`auth.email_change`, `user.update`), behind the administrator's own page.
 */
export const AdminNotificationItem = z.object({
  id: z.string(),
  category: z.enum(ADMIN_CATEGORIES),
  /** The account the notice is about (a category whose rule has `aboutPerson`); null for the others and when it no longer exists. */
  person: z.object({ id: z.string(), displayName: z.string() }).nullable(),
  /** The school day it is about (school timezone), for the daily categories. */
  localDate: z.string(),
  /**
   * Counts a category shows besides its text, read when the page is shown (`ADMIN_DETAILS` in
   * `adminService.ts`, allow-listed per category): whole numbers only, never an address, a name or text.
   */
  detail: z.record(z.string().max(40), z.number().int().min(0)).nullable(),
  /** How many times it happened while unread. */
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
  output: z.object({ items: z.array(AdminNotificationItem), unread: z.number().int(), truncated: z.boolean() }),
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
