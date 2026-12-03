/**
 * Teacher notifications, read side (S14e3, D-155): the page, the bell count, mark read, settings.
 *
 * Access is re-checked on every read (`visibleRows`): a row shows only while the signed-in teacher
 * teaches the student now (an active class+subject of a class the student is in today) in the row's
 * subject (any subject for rows about the whole student), with the category's module on there. So a
 * teacher who lost the class, or a module switched off everywhere, hides the rows without deleting
 * them (they are purged after the retention period).
 *
 * Snippets are read here, from the record the row points to: the student's own text, cut to
 * SNIPPET_MAX characters, only while the record exists and is not hidden, and never a text that the
 * current word lists (school + this teacher) would block. Private teacher notes, Secret Student data
 * and blocked attempts' text are never read (blocked text is never stored at all, D-123).
 *
 * A personal notice (S56h, D-351: `themeDecided`) is about the teacher's own theme draft, not a student or a
 * class+subject: it shows to its owner only (every row here is the owner's), with no class+subject, and its
 * theme name and outcome are read from the decision's audit record.
 */
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import type * as C from '../../../shared/contracts/notifications.ts';
import type { NotificationItem, NotificationSettingsView } from '../../../shared/contracts/notifications.ts';
import { CATEGORY_MODULE, groupOf, isGiveEntity, isPersonalCategory, NOTIFICATIONS_PAGE_MAX, snippetOf, type NotificationCategory, type NotificationSettings, type NotificationSettingsInput } from '../../../shared/notifications.ts';
import { findRiskyWord } from '../../../shared/text/textQuality.ts';
import { sortByName } from '../../../shared/text/turkish.ts';
import { tx, type Db } from '../../db/client.ts';
import { evidence, goalEntries, goals, lessons, notifications, studentAchievements, teachingContexts } from '../../db/schema.ts';
import type { AppDeps, RequestContext } from '../../lib/context.ts';
import { requireUser } from '../../lib/context.ts';
import { getUserSetting, setUserSetting } from '../../lib/userSettings.ts';
import { privilegesOfGives } from '../classPoints/steps.ts';
import { canFillIn, lessonFillInUntil } from '../lessons/service.ts';
import { teacherStudentScopes, type ScopeContext } from '../links/scope.ts';
import { moduleEnabledLookup } from '../school/modules.ts';
import { wordListsFor } from '../textChecks/service.ts';
import { readThemeDecision } from './themeEmails.ts';

type In<T extends { input: z.ZodType }> = z.infer<T['input']>;
export type NotificationRow = typeof notifications.$inferSelect;

/** How many of a teacher's newest rows are looked at for the page (before the access check). */
const SCAN_MAX = 2000;

/**
 * The rows the teacher may see now, each with the class+subject it is shown in (the row's own when
 * it is still active, otherwise the teacher's first current one for the student in that subject).
 * A personal notice (S56h, D-351) has none: `sc` is null.
 */
export function visibleRows(deps: Pick<AppDeps, 'db' | 'now'>, userId: string, rows: readonly NotificationRow[]): Array<{ row: NotificationRow; sc: ScopeContext | null; fullName: string | null }> {
  const out: Array<{ row: NotificationRow; sc: ScopeContext | null; fullName: string | null }> = [];
  if (!rows.length) return out;
  // The teacher's current access is read once per call (S15a, D-162): their active class+subjects,
  // who is in those classes today and the module switches, a few queries in all. The rules are the
  // ones `studentScope` applies per student (it used to be called once per student here).
  const access = teacherStudentScopes(deps, userId);
  const moduleOn = moduleEnabledLookup(
    deps.db,
    // Only the contexts a row can be shown in need their switches.
    [...new Set(rows.flatMap((r) => (r.studentId === null ? (r.contextId ? [r.contextId] : []) : (access.scopeOf(r.studentId)?.contexts ?? []).map((c) => c.context.id))))],
  );
  for (const row of rows) {
    if (isPersonalCategory(row.category)) {
      // About the teacher's own theme draft (S56h, D-351): theirs to see, in no class+subject.
      if (row.userId === userId) out.push({ row, sc: null, fullName: null });
      continue;
    }
    if (row.studentId === null) {
      // A notice about a lesson (S37, D-218): shown while the class+subject is still the teacher's.
      // A notice about one give (S45, D-237) also needs its module on there, like a student's row.
      const sc = row.contextId ? access.contextOf(row.contextId) : null;
      const module = CATEGORY_MODULE[row.category];
      if (sc && (!module || moduleOn(sc.context.id, module))) out.push({ row, sc, fullName: null });
      continue;
    }
    const scope = access.scopeOf(row.studentId);
    if (!scope) continue;
    const module = CATEGORY_MODULE[row.category];
    const options = scope.contexts.filter((c) => {
      if (row.subjectId !== null && c.subject.id !== row.subjectId) return false;
      return !module || moduleOn(c.context.id, module);
    });
    if (!options.length) continue;
    out.push({ row, sc: options.find((c) => c.context.id === row.contextId) ?? options[0]!, fullName: scope.student.fullName });
  }
  return out;
}

const userRows = (db: Db, userId: string, unreadOnly: boolean, limit = SCAN_MAX) =>
  db
    .select()
    .from(notifications)
    .where(unreadOnly ? and(eq(notifications.userId, userId), isNull(notifications.readAt)) : eq(notifications.userId, userId))
    .orderBy(desc(notifications.updatedAt), desc(notifications.id))
    .limit(limit)
    .all();

/** Unread rows the teacher may see (the bell counts lines on the page, not the counts inside them). */
export function unreadCount(deps: Pick<AppDeps, 'db' | 'now'>, userId: string): number {
  return visibleRows(deps, userId, userRows(deps.db, userId, true)).length;
}

const ENTRY_CATEGORIES = new Set<NotificationCategory>(['reflection', 'note', 'selfAssessment']);
const GOAL_CATEGORIES = new Set<NotificationCategory>(['goalCreated', 'goalEdited', 'goalAchieved', 'goalDueSoon']);

interface Detail {
  snippet: string | null;
  label: NotificationItem['label'];
  gone: boolean;
  goalId: string | null;
  /** A notice about one give (S45, D-237): the children it names now, in name order; null for every other row. */
  students: NotificationItem['students'];
  /** `goalDueSoon` (S48, D-285): the goal's "by when" day now. */
  dueOn?: string | null;
}

/**
 * Who a notice about one give names now (S45, D-237): the children of the give who still hold what it gave them (an
 * award not revoked, a privilege not taken away) and whom the teacher still teaches, and what they got when it is the
 * same for all of them. Nobody left means the line is "gone".
 */
function giveDetails(deps: Pick<AppDeps, 'db' | 'now'>, rows: readonly NotificationRow[], teacherId: string): Map<string, Detail> {
  const out = new Map<string, Detail>();
  const gives = rows.filter((r) => isGiveEntity(r.entity) && r.entityId !== null && r.contextId !== null);
  if (!gives.length) return out;
  const access = teacherStudentScopes(deps, teacherId);
  const awardGives = gives.filter((r) => r.entity === 'achievement_batch');
  const awards = awardGives.length
    ? deps.db
        .select({ batchId: studentAchievements.sourceBatchId, contextId: studentAchievements.contextId, studentId: studentAchievements.studentId, label: studentAchievements.nameSnapshot })
        .from(studentAchievements)
        .where(and(inArray(studentAchievements.sourceBatchId, [...new Set(awardGives.map((r) => r.entityId!))]), isNull(studentAchievements.revokedAt), eq(studentAchievements.quiet, false)))
        .all()
    : [];
  const privileges = privilegesOfGives(deps.db, gives.filter((r) => r.entity === 'class_point_batch').map((r) => ({ contextId: r.contextId!, batchId: r.entityId! })));
  for (const r of gives) {
    const got = r.entity === 'achievement_batch' ? awards.filter((a) => a.batchId === r.entityId && a.contextId === r.contextId) : (privileges.get(r.entityId!) ?? []);
    const names = new Map<string, string>();
    for (const g of got) {
      const fullName = access.scopeOf(g.studentId)?.student.fullName;
      if (fullName) names.set(g.studentId, fullName);
    }
    const shown = got.filter((g) => names.has(g.studentId));
    const labels = new Set(shown.map((g) => JSON.stringify(g.label)));
    out.set(r.id, {
      snippet: null,
      label: labels.size === 1 ? shown[0]!.label : null,
      gone: names.size === 0,
      goalId: null,
      students: sortByName([...names].map(([id, fullName]) => ({ id, fullName })), (x) => x.fullName),
    });
  }
  return out;
}

/** Snippets and "gone" flags for a page of rows, a few queries per kind of record. */
function details(deps: Pick<AppDeps, 'db' | 'now'>, rows: readonly NotificationRow[], teacherId: string): Map<string, Detail> {
  const db: Db = deps.db;
  const ofGives = giveDetails(deps, rows, teacherId);
  const ids = (pick: (r: NotificationRow) => boolean) => [...new Set(rows.filter(pick).flatMap((r) => (r.entityId ? [r.entityId] : [])))];
  const goalIds = ids((r) => GOAL_CATEGORIES.has(r.category));
  const entryIds = ids((r) => ENTRY_CATEGORIES.has(r.category));
  const evidenceIds = ids((r) => r.entity === 'evidence');
  const awardIds = ids((r) => r.category === 'achievementEarned');
  const entryRows = entryIds.length ? db.select().from(goalEntries).where(inArray(goalEntries.id, entryIds)).all() : [];
  const allGoalIds = [...new Set([...goalIds, ...entryRows.map((e) => e.goalId)])];
  const goalRows = new Map((allGoalIds.length ? db.select().from(goals).where(inArray(goals.id, allGoalIds)).all() : []).map((g) => [g.id, g]));
  const entries = new Map(entryRows.map((e) => [e.id, e]));
  const evidences = new Map((evidenceIds.length ? db.select().from(evidence).where(inArray(evidence.id, evidenceIds)).all() : []).map((e) => [e.id, e]));
  const awards = new Map((awardIds.length ? db.select().from(studentAchievements).where(inArray(studentAchievements.id, awardIds)).all() : []).map((a) => [a.id, a]));
  const lists = wordListsFor(db, [teacherId]);
  // Never show a text the current word lists would block (a word may have been added since).
  const safe = (text: string | null | undefined) => {
    const s = snippetOf(text);
    return s && !findRiskyWord(text ?? '', lists) ? s : null;
  };
  const goalGone = (g: { deletedAt: number | null; hiddenAt: number | null } | undefined) => !g || g.deletedAt !== null || g.hiddenAt !== null;
  const out = new Map<string, Detail>();
  for (const r of rows) {
    let d: Detail = { snippet: null, label: null, gone: false, goalId: null, students: null };
    const give = ofGives.get(r.id);
    if (give) d = give;
    else if (GOAL_CATEGORIES.has(r.category)) {
      const g = r.entityId ? goalRows.get(r.entityId) : undefined;
      const gone = goalGone(g);
      d = { snippet: gone ? null : safe(g!.text), label: null, gone, goalId: gone ? null : g!.id, students: null, dueOn: r.category === 'goalDueSoon' && !gone ? g!.reviewOn : null };
    } else if (ENTRY_CATEGORIES.has(r.category)) {
      const e = r.entityId ? entries.get(r.entityId) : undefined;
      const g = e ? goalRows.get(e.goalId) : undefined;
      const gone = !e || e.deletedAt !== null || e.hiddenAt !== null || goalGone(g);
      d = { snippet: gone ? null : safe(e!.body), label: null, gone, goalId: gone ? null : g!.id, students: null };
    } else if (r.entity === 'evidence') {
      const e = r.entityId ? evidences.get(r.entityId) : undefined;
      const gone = !e || e.deletedAt !== null || e.hiddenAt !== null;
      d = { snippet: gone ? null : safe(e!.kind === 'link' ? (e!.body ?? e!.url) : e!.body), label: null, gone, goalId: gone ? null : e!.goalId, students: null };
    } else if (r.category === 'achievementEarned') {
      const a = r.entityId ? awards.get(r.entityId) : undefined;
      const gone = !a || a.revokedAt !== null;
      d = { snippet: null, label: gone ? null : a!.nameSnapshot, gone, goalId: null, students: null };
    }
    out.set(r.id, d);
  }
  return out;
}

/** `themeDecided` (S56h, D-351): the decision and the theme's name, from the decision's audit record. */
function themeOf(ctx: RequestContext, decisionId: string): NotificationItem['theme'] {
  const d = readThemeDecision(ctx, decisionId);
  return d ? { key: d.key, name: d.name, decision: d.decision } : null;
}

/** A lesson that ended by itself whose End Lesson can still be filled in now (S37, D-218), or null. */
function fillInOf(ctx: RequestContext, lessonId: string | null, teacherId: string): NotificationItem['fillIn'] {
  const l = lessonId ? ctx.db.select().from(lessons).where(eq(lessons.id, lessonId)).get() : undefined;
  if (!l || !canFillIn(ctx.db, l, ctx.now())) return null;
  // Only while the lesson's class+subject is still this teacher's (as the notices and `lessonFillIn`).
  const owned = ctx.db.select({ id: teachingContexts.id }).from(teachingContexts).where(and(eq(teachingContexts.id, l.contextId), eq(teachingContexts.teacherId, teacherId), isNull(teachingContexts.endedAt))).get();
  if (!owned) return null;
  return { lessonId: l.id, until: lessonFillInUntil(ctx.db, l) };
}

export function listNotifications(ctx: RequestContext, input: In<typeof C.notificationsList>) {
  const uid = requireUser(ctx).id;
  const visible = visibleRows(ctx, uid, userRows(ctx.db, uid, input.unread === '1')).filter(
    ({ row, sc }) => (!input.group || (groupOf(row.category) ?? '') === input.group) && (!input.contextId || sc?.context.id === input.contextId),
  );
  const page = visible.slice(0, NOTIFICATIONS_PAGE_MAX);
  const more = details(
    ctx,
    page.map((v) => v.row),
    uid,
  );
  const items: NotificationItem[] = page.map(({ row, sc, fullName }) => {
    const d = more.get(row.id)!;
    return {
      id: row.id,
      category: row.category,
      student: row.studentId !== null && fullName !== null ? { id: row.studentId, fullName } : null,
      context: sc ? { id: sc.context.id, classId: sc.cls.id, className: sc.cls.name, subjectName: sc.subject.name } : null,
      entity: row.entity,
      goalId: d.goalId,
      // A notice about one give counts the children it names now (S45, D-237).
      count: d.students ? Math.max(1, d.students.length) : row.count,
      students: d.students,
      localDate: row.localDate,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      read: row.readAt !== null,
      snippet: d.snippet,
      label: d.label,
      gone: d.gone,
      fillIn: row.category === 'lessonAutoEnded' ? fillInOf(ctx, row.entityId, uid) : null,
      dueOn: d.dueOn ?? null,
      theme: row.category === 'themeDecided' && row.entityId ? themeOf(ctx, row.entityId) : null,
    };
  });
  return { items, unread: unreadCount(ctx, uid), truncated: visible.length > page.length };
}

/** The bell's count and its ETag (the count is all the bell shows, so it is the whole validator). */
export function countWithEtag(ctx: RequestContext): { unread: number; etag: string } {
  const unread = unreadCount(ctx, requireUser(ctx).id);
  return { unread, etag: `"nc-${unread}"` };
}

export function markRead(ctx: RequestContext, input: In<typeof C.markNotificationsRead>) {
  const uid = requireUser(ctx).id;
  const mine = and(eq(notifications.userId, uid), isNull(notifications.readAt));
  // Only the teacher's own rows: another account's ids simply match nothing.
  const where = 'ids' in input ? and(mine, inArray(notifications.id, [...new Set(input.ids)])) : mine;
  ctx.db.update(notifications).set({ readAt: ctx.now() }).where(where).run();
  return { ok: true as const, unread: unreadCount(ctx, uid) };
}

function settingsView(ctx: RequestContext, s: NotificationSettings): NotificationSettingsView {
  const user = requireUser(ctx);
  return { ...s, emailReady: Boolean(ctx.mailer), hasEmail: Boolean(user.email) };
}

export const getSettings = (ctx: RequestContext) => settingsView(ctx, getUserSetting(ctx.db, requireUser(ctx).id, 'notifications.settings'));

export function setSettings(ctx: RequestContext, input: NotificationSettingsInput) {
  const userId = requireUser(ctx).id;
  return tx(ctx.db, () => {
    // An email switch the request leaves out keeps its stored value (S56h, D-351; since S56i, D-352, the
    // switches are on the Emails page and this page sends the categories only).
    const stored = getUserSetting(ctx.db, userId, 'notifications.settings');
    const settings: NotificationSettings = {
      ...input,
      // S56i (D-352): the digest is chosen on the Emails page; this page's request leaves it out.
      digest: input.digest ?? stored.digest,
      lessonAutoEndedEmail: input.lessonAutoEndedEmail ?? stored.lessonAutoEndedEmail,
      themeApprovalEmail: input.themeApprovalEmail ?? stored.themeApprovalEmail,
      themeDecidedEmail: input.themeDecidedEmail ?? stored.themeDecidedEmail,
    };
    setUserSetting(ctx.db, userId, 'notifications.settings', settings, ctx.now());
    return settingsView(ctx, settings);
  });
}
