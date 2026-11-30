/**
 * Notices for administrators (S40, D-228): the read side. Written by the same sink as the teacher
 * notices (`writer.ts`), read here by the signed-in administrator only (`admin` access). A row holds
 * an account id only for categories about a person; that name is read now. No address is stored or shown.
 */
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type * as C from '../../../shared/contracts/notifications.ts';
import type { AdminNotificationItem } from '../../../shared/contracts/notifications.ts';
import { ADMIN_CATEGORIES, ADMIN_CATEGORY_RULES, isAdminCategory, type AdminCategory } from '../../../shared/notifications.ts';
import { SIGN_IN_EVENT_KINDS } from '../../../shared/signInAlerts.ts';
import { notifications, signInSummaries, users } from '../../db/schema.ts';
import type { AppDeps, RequestContext } from '../../lib/context.ts';
import { requireUser } from '../../lib/context.ts';
import { getSchoolSettings } from '../school/policy.ts';

type In<T extends { input: z.ZodType }> = z.infer<T['input']>;
type Row = typeof notifications.$inferSelect;
type AdminRow = Row & { category: AdminCategory };

/**
 * What a category shows besides its text, read when the page is shown (S40, D-228): whole numbers only,
 * chosen here per category, so the notice row stays ids and counts. A category with nothing to add
 * has `null`. The sign-in summary reads its stored counts and reporting window here.
 */
export const ADMIN_DETAILS: Readonly<Record<AdminCategory, ((deps: Pick<AppDeps, 'db'>, row: Row) => Record<string, number> | null) | null>> = {
  emailChanged: null,
  signInAlert: ({ db }, row) => {
    if (row.entity !== 'sign_in_summary' || !row.entityId) return null;
    const summary = db.select({ counts: signInSummaries.countsJson, fromAt: signInSummaries.fromAt, toAt: signInSummaries.toAt }).from(signInSummaries)
      .where(and(eq(signInSummaries.id, row.entityId), eq(signInSummaries.localDate, row.localDate))).get();
    if (!summary) return null;
    // The JSON column is not an API schema. Expose only known event kinds and valid positive counts.
    const counts = Object.fromEntries(SIGN_IN_EVENT_KINDS.flatMap((kind) => {
      const count = summary.counts?.[kind];
      return typeof count === 'number' && Number.isSafeInteger(count) && count > 0 ? [[kind, count]] : [];
    }));
    return { ...counts, fromAt: summary.fromAt, toAt: summary.toAt };
  },
};

/** Rows an administrator sees at most on the page (newest first). */
const PAGE_MAX = 200;

const mine = (userId: string, unreadOnly: boolean) =>
  and(eq(notifications.userId, userId), inArray(notifications.category, [...ADMIN_CATEGORIES]), unreadOnly ? isNull(notifications.readAt) : undefined);

export function adminUnreadCount(ctx: Pick<RequestContext, 'db'>, userId: string): number {
  return ctx.db.select({ n: sql<number>`count(*)` }).from(notifications).where(mine(userId, true)).get()?.n ?? 0;
}

export function listAdminNotifications(ctx: RequestContext, input: In<typeof C.adminNotificationsList>) {
  const uid = requireUser(ctx).id;
  const rows = ctx.db
    .select()
    .from(notifications)
    .where(mine(uid, input.unread === '1'))
    .orderBy(desc(notifications.updatedAt), desc(notifications.id))
    .limit(PAGE_MAX + 1)
    .all();
  const page = rows.slice(0, PAGE_MAX).filter((row): row is AdminRow => isAdminCategory(row.category));
  const ids = [...new Set(page.flatMap((r) => (ADMIN_CATEGORY_RULES[r.category].aboutPerson && r.entityId ? [r.entityId] : [])))];
  const people = new Map((ids.length ? ctx.db.select({ id: users.id, displayName: users.displayName }).from(users).where(inArray(users.id, ids)).all() : []).map((u) => [u.id, u]));
  const items: AdminNotificationItem[] = page.map((r) => ({
    id: r.id,
    category: r.category,
    person: (ADMIN_CATEGORY_RULES[r.category].aboutPerson && r.entityId ? people.get(r.entityId) : undefined) ?? null,
    localDate: r.localDate,
    detail: ADMIN_DETAILS[r.category]?.(ctx, r) ?? null,
    count: r.count,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    read: r.readAt !== null,
  }));
  return { items, unread: adminUnreadCount(ctx, uid), truncated: rows.length > PAGE_MAX, timezone: getSchoolSettings(ctx.db).timezone };
}

export function adminCountWithEtag(ctx: RequestContext): { unread: number; etag: string } {
  const unread = adminUnreadCount(ctx, requireUser(ctx).id);
  return { unread, etag: `"nc-${unread}"` };
}

export function markAdminNotificationsRead(ctx: RequestContext, input: In<typeof C.markAdminNotificationsRead>) {
  const uid = requireUser(ctx).id;
  const where = 'ids' in input ? and(mine(uid, true), inArray(notifications.id, [...new Set(input.ids)])) : mine(uid, true);
  ctx.db.update(notifications).set({ readAt: ctx.now() }).where(where).run();
  return { ok: true as const, unread: adminUnreadCount(ctx, uid) };
}
