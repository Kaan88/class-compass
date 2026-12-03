/**
 * The notification sink (S14e3, D-155), registered through the notifications manifest's
 * `notificationSink` and called by `notify()` (lib/notify.ts) inside the writing transaction.
 *
 * Recipients: the student's CURRENT teachers (active class+subjects of the classes the student is in
 * today, D-027) of the event's subject (every subject when it is null), with the category's module on
 * in that class+subject, the category switched on in the teacher's settings, an active teacher
 * account, and never the teacher who caused the event (`actorUserId`). A deactivated student has no
 * current classes, so nobody is notified.
 *
 * An administrator notice (S40, D-228) has no student or class+subject. `ADMIN_CATEGORY_RULES` decides
 * whether to exclude the actor, how to dedupe and whether `entityId` names an account.
 *
 * Rows hold ids only. Daily aggregates add to the day's row; other categories add to an unread row
 * about the same record (a student editing one goal five times is one line with a count of 5).
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { NotificationCategory } from '../../../shared/notifications.ts';
import { isIsoDate, localDate } from '../../../domain/dates.ts';
import { ADMIN_CATEGORY_RULES, CATEGORY_MODULE, categoryOn, isAdminCategory, isAggregate, isPersonalCategory, type AdminCategory, type AdminCategoryRule } from '../../../shared/notifications.ts';
import { classes, lessonAutoEndEmails, notifications, subjects, teachingContexts, users } from '../../db/schema.ts';
import { newId } from '../../lib/crypto.ts';
import { mayQueueEmail } from '../../lib/emails.ts';
import type { NotifyDeps, NotifyEvent } from '../../lib/notify.ts';
import { getUserSetting } from '../../lib/userSettings.ts';
import { studentScope, type ScopeContext } from '../links/scope.ts';
import { isModuleEnabled } from '../school/modules.ts';
import { getSchoolSettings } from '../school/policy.ts';

/** The class+subject each recipient teacher gets the event in (one per teacher). */
export function recipientsOf(deps: NotifyDeps, e: Pick<NotifyEvent, 'category' | 'studentId' | 'subjectId' | 'contextId' | 'actorUserId'>): Map<string, ScopeContext> {
  const out = new Map<string, ScopeContext>();
  if (e.studentId === null) {
    // A notice about a lesson (S37, D-218): the teacher of its class+subject, while it is theirs (the
    // one who can end its lessons, `assertOwnsContext`).
    if (!e.contextId) return out;
    const row = deps.db
      .select({ context: teachingContexts, cls: classes, subject: subjects })
      .from(teachingContexts)
      .innerJoin(classes, eq(classes.id, teachingContexts.classId))
      .innerJoin(subjects, eq(subjects.id, teachingContexts.subjectId))
      .innerJoin(users, eq(users.id, teachingContexts.teacherId))
      .where(and(eq(teachingContexts.id, e.contextId), isNull(teachingContexts.endedAt), eq(users.role, 'teacher'), isNull(users.disabledAt)))
      .get();
    // A notice about one give (S45, D-237) belongs to a module: nothing while it is off in that class+subject.
    const module = CATEGORY_MODULE[e.category];
    if (row && module && !isModuleEnabled(deps.db, row.context.id, module)) return out;
    if (row && row.context.teacherId !== e.actorUserId) out.set(row.context.teacherId, row);
    return out;
  }
  let scope;
  try {
    scope = studentScope(deps, e.studentId);
  } catch {
    return out; // the student is gone (erased in the same transaction)
  }
  const module = CATEGORY_MODULE[e.category];
  for (const c of scope.contexts) {
    if (e.subjectId !== null && c.subject.id !== e.subjectId) continue;
    if (e.actorUserId && c.context.teacherId === e.actorUserId) continue;
    if (module && !isModuleEnabled(deps.db, c.context.id, module)) continue;
    const prev = out.get(c.context.teacherId);
    // The event's own class+subject wins for its teacher; otherwise the oldest (studentScope's order).
    if (!prev || c.context.id === e.contextId) out.set(c.context.teacherId, c);
  }
  if (!out.size) return out;
  const active = new Set(
    deps.db
      .select({ id: users.id })
      .from(users)
      .where(and(inArray(users.id, [...out.keys()]), eq(users.role, 'teacher'), isNull(users.disabledAt)))
      .all()
      .map((u) => u.id),
  );
  for (const id of [...out.keys()]) if (!active.has(id)) out.delete(id);
  return out;
}

/** The active administrators, except the one who caused the event (S40, D-228). */
export function adminRecipientsOf(deps: NotifyDeps, actorUserId: string | null | undefined): string[] {
  return deps.db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'admin'), isNull(users.disabledAt)))
    .all()
    .map((u) => u.id)
    .filter((id) => id !== actorUserId);
}

/**
 * The row of an administrator notice (S40, D-228; the rules per category are `ADMIN_CATEGORY_RULES`):
 * to every active administrator (except the actor, unless the rule says otherwise) with the category on.
 * `dedupe` decides what a second event does, all of it synchronous (so two ticks or two requests cannot
 * both insert; there is no unique index for rows without a student, which SQLite would not dedupe):
 * - `entity`: an unread row about the same record (`entityId`) takes the event as one more; with a null
 *   `entityId` it always inserts.
 * - `daily`: one row per administrator, category and local day; a later event adds to its count and
 *   makes it new again.
 * - `dailyOnce`: the same row, but a later event the same day changes nothing (a summary written by a
 *   tick that may run twice).
 * The day is the event's `localDate` when it has one (a notice about an earlier day), else today at the school.
 */
export function writeAdminNotification(deps: NotifyDeps, e: NotifyEvent, rule: AdminCategoryRule = ADMIN_CATEGORY_RULES[e.category as AdminCategory]): void {
  const recipients = adminRecipientsOf(deps, rule.excludeActor ? e.actorUserId : null);
  if (!recipients.length) return;
  const now = deps.now();
  if (e.localDate !== undefined && !isIsoDate(e.localDate)) throw new Error(`Invalid notification localDate: ${e.localDate}`);
  const date = e.localDate ?? localDate(now, getSchoolSettings(deps.db).timezone);
  const add = Math.max(1, Math.floor(e.count ?? 1));
  for (const userId of recipients) {
    if (!rule.mandatory && !categoryOn(getUserSetting(deps.db, userId, 'notifications.settings'), e.category)) continue;
    const mine = and(eq(notifications.userId, userId), eq(notifications.category, e.category));
    const existing =
      rule.dedupe === 'entity'
        ? e.entityId
          ? deps.db.select().from(notifications).where(and(mine, eq(notifications.entityId, e.entityId), isNull(notifications.readAt))).get()
          : undefined
        : deps.db.select().from(notifications).where(and(mine, eq(notifications.localDate, date))).get();
    if (existing) {
      if (rule.dedupe === 'dailyOnce') continue;
      deps.db
        .update(notifications)
        .set({ count: existing.count + add, digestedCount: existing.readAt !== null ? existing.count : existing.digestedCount, updatedAt: now, readAt: null })
        .where(eq(notifications.id, existing.id))
        .run();
      continue;
    }
    deps.db
      .insert(notifications)
      .values({ id: newId(), userId, studentId: null, subjectId: null, contextId: null, category: e.category, entity: e.entity, entityId: e.entityId, count: add, digestedCount: 0, localDate: date, createdAt: now, updatedAt: now, readAt: null })
      .run();
  }
}

/**
 * A personal notice (S56h, D-351: `PERSONAL_CATEGORIES`): one row for `recipientUserId` while that account is
 * an active teacher with the category on, never for the actor. An unread row about the same record takes the
 * event as one more (the same record is decided once, so this only guards a repeated call).
 */
export function writePersonalNotification(deps: NotifyDeps, e: NotifyEvent): void {
  const userId = e.recipientUserId;
  if (!userId || userId === e.actorUserId) return;
  const active = deps.db.select({ id: users.id }).from(users).where(and(eq(users.id, userId), eq(users.role, 'teacher'), isNull(users.disabledAt))).get();
  if (!active || !categoryOn(getUserSetting(deps.db, userId, 'notifications.settings'), e.category)) return;
  const now = deps.now();
  const add = Math.max(1, Math.floor(e.count ?? 1));
  const existing = e.entityId
    ? deps.db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.category, e.category), eq(notifications.entityId, e.entityId), isNull(notifications.readAt))).get()
    : undefined;
  if (existing) {
    deps.db.update(notifications).set({ count: existing.count + add, updatedAt: now }).where(eq(notifications.id, existing.id)).run();
    return;
  }
  deps.db
    .insert(notifications)
    .values({ id: newId(), userId, studentId: null, subjectId: null, contextId: null, category: e.category, entity: e.entity, entityId: e.entityId, count: add, digestedCount: 0, localDate: localDate(now, getSchoolSettings(deps.db).timezone), createdAt: now, updatedAt: now, readAt: null })
    .run();
}

export function writeNotifications(deps: NotifyDeps, e: NotifyEvent): void {
  if (isAdminCategory(e.category)) return writeAdminNotification(deps, e);
  if (isPersonalCategory(e.category)) return writePersonalNotification(deps, e);
  const recipients = recipientsOf(deps, e);
  if (!recipients.size) return;
  const now = deps.now();
  const date = localDate(now, getSchoolSettings(deps.db).timezone);
  const add = Math.max(1, Math.floor(e.count ?? 1));
  for (const [userId, c] of recipients) {
    if (!categoryOn(getUserSetting(deps.db, userId, 'notifications.settings'), e.category)) continue;
    // The lesson-end email's job (S37, D-315), queued only when the email registry says yes (S56i, D-352);
    // its sender asks `mayEmail` again right before it sends.
    if (e.category === 'lessonAutoEnded' && e.entity === 'lesson' && e.entityId && mayQueueEmail(deps.db, userId, 'lessonAutoEnded')) {
      deps.db.insert(lessonAutoEndEmails).values({ lessonId: e.entityId, userId, status: 'pending' }).onConflictDoNothing().run();
    }
    const existing = isAggregate(e.category) && e.studentId !== null
      ? deps.db
          .select()
          .from(notifications)
          .where(and(eq(notifications.userId, userId), eq(notifications.studentId, e.studentId), eq(notifications.category, e.category), eq(notifications.localDate, date)))
          .get()
      : e.entityId
        ? deps.db
            .select()
            .from(notifications)
            .where(and(eq(notifications.userId, userId), eq(notifications.category, e.category), eq(notifications.entityId, e.entityId), isNull(notifications.readAt)))
            .get()
        : undefined;
    if (existing) {
      // Read again (an aggregate the teacher already read becomes new with the next point). What the
      // teacher had already read is not new: the digest counts only what came after it.
      const digestedCount = existing.readAt !== null ? existing.count : existing.digestedCount;
      deps.db
        .update(notifications)
        .set({ count: existing.count + add, digestedCount, updatedAt: now, readAt: null, contextId: c.context.id })
        .where(eq(notifications.id, existing.id))
        .run();
      continue;
    }
    deps.db
      .insert(notifications)
      .values({
        id: newId(),
        userId,
        studentId: e.studentId,
        subjectId: e.subjectId,
        contextId: c.context.id,
        category: e.category,
        entity: e.entity,
        entityId: e.entityId,
        count: add,
        digestedCount: 0,
        localDate: date,
        createdAt: now,
        updatedAt: now,
        readAt: null,
      })
      .run();
  }
}

/** The resolver behind `resolveNotifications` (S37, D-218): unread notices about a closed record become read. */
export function resolveRows(deps: NotifyDeps, which: { categories: readonly NotificationCategory[]; entityId: string }): void {
  if (which.categories.length === 0) return;
  deps.db
    .update(notifications)
    .set({ readAt: deps.now() })
    .where(and(eq(notifications.entityId, which.entityId), inArray(notifications.category, [...which.categories]), isNull(notifications.readAt)))
    .run();
}
