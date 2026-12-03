/**
 * Notices for administrators (S40, D-228): the read side. Written by the same sink as the teacher
 * notices (`writer.ts`), read here by the signed-in administrator only (`admin` access). A row holds
 * an account id only for categories about a person; that name is read now. No address is stored or shown.
 * A theme that waits for approval (S56h, D-351) holds the theme key; its name, state and proposing teacher are
 * read now. The administrator's one setting (the theme approval email) is read and written here too.
 */
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type * as C from '../../../shared/contracts/notifications.ts';
import type { AdminNotificationItem } from '../../../shared/contracts/notifications.ts';
import { ADMIN_CATEGORIES, ADMIN_CATEGORY_RULES, isAdminCategory, type AdminCategory } from '../../../shared/notifications.ts';
import { SIGN_IN_EVENT_KINDS } from '../../../shared/signInAlerts.ts';
import { tx } from '../../db/client.ts';
import { auditEvents, customThemes, notifications, signInSummaries, users } from '../../db/schema.ts';
import type { AppDeps, RequestContext } from '../../lib/context.ts';
import { requireUser } from '../../lib/context.ts';
import { getUserSetting, setUserSetting } from '../../lib/userSettings.ts';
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
  themeApproval: null,
};

const ThemeName = z.object({ en: z.string(), tr: z.string() }).partial();

const DeletedName = z.object({ name: z.object({ en: z.string(), tr: z.string() }) });

/**
 * `themeApproval` rows (S56h, D-351): each theme as it is now and the teacher who proposed it. A deleted
 * theme has no state; its name comes from its latest `theme.delete` record and the proposer from its
 * latest `theme.propose` record, so a declined draft's notice still says what it was and who asked.
 */
function themesOf(db: Pick<AppDeps, 'db'>['db'], rows: readonly Row[]) {
  const keys = [...new Set(rows.flatMap((r) => (r.category === 'themeApproval' && r.entityId ? [r.entityId] : [])))];
  const live = keys.length ? db.select({ key: customThemes.key, status: customThemes.status, packageJson: customThemes.packageJson, createdBy: customThemes.createdBy }).from(customThemes).where(inArray(customThemes.key, keys)).all() : [];
  const themes: Array<{ key: string; status: (typeof live)[number]['status'] | null; name: { en?: string; tr?: string } | null; createdBy: string | null }> = live.map((t) => ({
    key: t.key, status: t.status, createdBy: t.createdBy, name: ThemeName.safeParse((t.packageJson as { name?: unknown }).name).data ?? null,
  }));
  const goneKeys = keys.filter((k) => !live.some((t) => t.key === k));
  if (goneKeys.length) {
    // Newest first: the first record per key is the latest one.
    const records = db.select({ action: auditEvents.action, entityId: auditEvents.entityId, actorType: auditEvents.actorType, actorId: auditEvents.actorId, beforeJson: auditEvents.beforeJson }).from(auditEvents)
      .where(and(eq(auditEvents.entity, 'custom_theme'), inArray(auditEvents.entityId, goneKeys), inArray(auditEvents.action, ['theme.propose', 'theme.delete'])))
      .orderBy(desc(auditEvents.at), desc(auditEvents.id)).all();
    for (const key of goneKeys) {
      const deleted = records.find((r) => r.entityId === key && r.action === 'theme.delete');
      const proposed = records.find((r) => r.entityId === key && r.action === 'theme.propose');
      let name: { en: string; tr: string } | null = null;
      try {
        name = DeletedName.safeParse(JSON.parse(deleted?.beforeJson ?? 'null')).data?.name ?? null;
      } catch {
        // An unreadable record: the notice shows the key.
      }
      themes.push({ key, status: null, name, createdBy: proposed?.actorType === 'user' ? proposed.actorId : null });
    }
  }
  const ids = [...new Set(themes.flatMap((t) => (t.createdBy ? [t.createdBy] : [])))];
  const teachers = new Map((ids.length ? db.select({ id: users.id, displayName: users.displayName, role: users.role }).from(users).where(inArray(users.id, ids)).all() : []).filter((u) => u.role === 'teacher').map((u) => [u.id, { id: u.id, displayName: u.displayName }]));
  return new Map(themes.map((t) => [t.key, { name: t.name, status: t.status, proposer: (t.createdBy ? teachers.get(t.createdBy) : undefined) ?? null }]));
}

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
  const themes = themesOf(ctx.db, page);
  const items: AdminNotificationItem[] = page.map((r) => {
    const theme = r.category === 'themeApproval' && r.entityId ? { key: r.entityId, now: themes.get(r.entityId) } : null;
    return {
    id: r.id,
    category: r.category,
    person: theme ? (theme.now?.proposer ?? null) : ((ADMIN_CATEGORY_RULES[r.category].aboutPerson && r.entityId ? people.get(r.entityId) : undefined) ?? null),
    theme: theme ? { key: theme.key, name: theme.now?.name ? { en: theme.now.name.en, tr: theme.now.name.tr } : null, status: theme.now?.status ?? null } : null,
    localDate: r.localDate,
    detail: ADMIN_DETAILS[r.category]?.(ctx, r) ?? null,
    count: r.count,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    read: r.readAt !== null,
    };
  });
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

function adminSettingsView(ctx: RequestContext, themeApprovalEmail: boolean): C.AdminNotificationSettings {
  const user = requireUser(ctx);
  return { themeApprovalEmail, emailReady: Boolean(ctx.mailer), hasEmail: Boolean(user.email) };
}

/** The administrator's email switch (S56h, D-351), stored in their `notifications.settings` (default on). */
export function getAdminNotificationSettings(ctx: RequestContext): C.AdminNotificationSettings {
  return adminSettingsView(ctx, getUserSetting(ctx.db, requireUser(ctx).id, 'notifications.settings').themeApprovalEmail);
}

export function setAdminNotificationSettings(ctx: RequestContext, input: In<typeof C.setAdminNotificationSettings>): C.AdminNotificationSettings {
  const userId = requireUser(ctx).id;
  return tx(ctx.db, () => {
    // Only this switch changes; everything else stored for the account is kept.
    const stored = getUserSetting(ctx.db, userId, 'notifications.settings');
    setUserSetting(ctx.db, userId, 'notifications.settings', { ...stored, themeApprovalEmail: input.themeApprovalEmail }, ctx.now());
    return adminSettingsView(ctx, input.themeApprovalEmail);
  });
}
