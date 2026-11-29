/**
 * Notices for administrators (S40, D-228): the read side. Written by the same sink as the teacher
 * notices (`writer.ts`), read here by the signed-in administrator only (`admin` access). A row holds
 * the account's id; its name is read now. No address is stored or shown: the audit log has them.
 */
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import type * as C from '../../../shared/contracts/notifications.ts';
import type { AdminNotificationItem } from '../../../shared/contracts/notifications.ts';
import { ADMIN_CATEGORIES } from '../../../shared/notifications.ts';
import { notifications, users } from '../../db/schema.ts';
import type { RequestContext } from '../../lib/context.ts';
import { requireUser } from '../../lib/context.ts';

type In<T extends { input: z.ZodType }> = z.infer<T['input']>;

/** Rows an administrator sees at most on the page (newest first). */
const PAGE_MAX = 200;

const mine = (userId: string, unreadOnly: boolean) =>
  and(eq(notifications.userId, userId), inArray(notifications.category, [...ADMIN_CATEGORIES]), unreadOnly ? isNull(notifications.readAt) : undefined);

export function adminUnreadCount(ctx: Pick<RequestContext, 'db'>, userId: string): number {
  return ctx.db.select({ id: notifications.id }).from(notifications).where(mine(userId, true)).all().length;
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
  const page = rows.slice(0, PAGE_MAX);
  const ids = [...new Set(page.flatMap((r) => (r.entityId ? [r.entityId] : [])))];
  const people = new Map((ids.length ? ctx.db.select({ id: users.id, displayName: users.displayName }).from(users).where(inArray(users.id, ids)).all() : []).map((u) => [u.id, u]));
  const items: AdminNotificationItem[] = page.map((r) => ({
    id: r.id,
    category: r.category as AdminNotificationItem['category'],
    person: (r.entityId ? people.get(r.entityId) : undefined) ?? null,
    count: r.count,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    read: r.readAt !== null,
  }));
  return { items, unread: adminUnreadCount(ctx, uid), truncated: rows.length > PAGE_MAX };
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
