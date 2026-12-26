/**
 * Teacher notification emitter (S14e3, D-155). A module that records something a student did (or
 * that happened to a student) calls `notify(deps, event)` inside its writing transaction; the
 * notifications module's sink (its manifest's `notificationSink`, registered by `installModules()`)
 * decides who gets a row and writes it in the same transaction.
 *
 * This is deliberately NOT the student activity hook (`lib/activity.ts`): activity re-runs the
 * achievement rules, and an award would then emit activity again. `notify` never calls back into a
 * module, so it cannot recurse.
 *
 * Events carry ids only (no text): the student, the subject (null = about the student as a whole,
 * e.g. their avatar), optionally the class+subject, and the record it is about. A notice about a
 * lesson (S37, D-218: `lessonStillRunning`, `lessonAutoEnded`) has no student: `studentId` is null and
 * `contextId` names the class+subject, whose teacher (the one who can end its lessons) gets it. The sink writes only
 * for the student's current teachers of that subject, with the category's module on and the category
 * switched on in the teacher's settings, and never for `actorUserId` (the teacher who caused it).
 * A notice about one give to several children (S45, D-237: `GIVE_ENTITIES`, the categories
 * `achievementEarned` for two or more children and `privilegeOwed`) has no student either: `studentId`
 * is null, `contextId` names the class+subject, `entityId` is the give's batch id and `count` the number
 * of children. The row never holds a child; the list resolves the names when it is read, and the sink
 * writes it only while the category's module is on in that class+subject.
 * A notice for administrators (S40, D-228: `ADMIN_CATEGORIES`) has no student or class+subject.
 * A category about a person names the account in `entityId` (never an address); the category
 * rules decide whether to exclude `actorUserId`.
 * A personal notice (S56h, D-351: `PERSONAL_CATEGORIES`, e.g. `themeDecided`) names its one recipient in
 * `recipientUserId` and has no student or class+subject.
 */
import type { NotificationCategory, NotificationEntity } from '../../shared/notifications.ts';
import type { AppDeps } from './context.ts';

export interface NotifyEvent {
  category: NotificationCategory;
  /** Null only for the lesson categories (`isLessonCategory`, which name their class+subject in `contextId`), a notice about one give (`isGiveEntity`, also with `contextId`), the administrator categories (`isAdminCategory`) and the personal categories (`isPersonalCategory`). */
  studentId: string | null;
  /** The subject the event belongs to; null = the student as a whole (every current teacher). */
  subjectId: string | null;
  /** The class+subject it happened in, when there is one (achievements). */
  contextId?: string | null;
  entity: NotificationEntity;
  /** The record it is about (null for daily aggregates). */
  entityId: string | null;
  /** Who caused it, to omit them for teacher notifications and admin categories with `excludeActor`. */
  actorUserId?: string | null;
  /** How many (aggregates: points given in one go). Default 1. */
  count?: number;
  /** Administrator categories only: the school-local day (`YYYY-MM-DD`) the notice is about, when it is not the day it is written (a summary written after midnight). Default: today. */
  localDate?: string;
  /** Personal categories only (S56h, D-351): the one account the notice is for. */
  recipientUserId?: string | null;
}

export type NotifyDeps = Pick<AppDeps, 'db' | 'now'>;
export type NotificationSink = (deps: NotifyDeps, event: NotifyEvent) => void;

const sinks: NotificationSink[] = [];

export function registerNotificationSink(s: NotificationSink): void {
  if (!sinks.includes(s)) sinks.push(s);
}

/** Call inside the writing transaction, after the write. Sinks are small and synchronous. */
export function notify(deps: NotifyDeps, event: NotifyEvent): void {
  for (const s of sinks) s(deps, event);
}

/** Marks notifications about a record as read (S37, D-218: a lesson that is closed). Owned by the notifications module. */
export type NotificationResolver = (deps: NotifyDeps, which: { categories: readonly NotificationCategory[]; entityId: string }) => void;
const resolvers: NotificationResolver[] = [];

export function registerNotificationResolver(r: NotificationResolver): void {
  if (!resolvers.includes(r)) resolvers.push(r);
}

/** Call inside the writing transaction: the notices about `entityId` in these categories are done. */
export function resolveNotifications(deps: NotifyDeps, which: { categories: readonly NotificationCategory[]; entityId: string }): void {
  for (const r of resolvers) r(deps, which);
}
