/**
 * Theme packages (S14g, D-158). Administrators import a JSON package; it is validated with the shared
 * validator (`shared/themePackage/validate.ts`: schema, contrast, sound limits, strict SVG) and stored
 * as a draft only when it has no errors. A draft can be previewed (the admin page builds it on the
 * client) but not chosen; enabling offers it next to the built-in themes; disabling keeps the classes'
 * choice but they show the default theme; deleting moves its classes and the board to the default.
 * Every change is audited (the key, status and size, never the whole package).
 * Theme approvals by email (S56h, D-351): a teacher's proposal tells the administrators
 * (`notifyThemeApproval`); enabling or deleting a teacher's waiting draft tells the teacher
 * (`notifyThemeDecision`). Both live in the notifications module and only queue mail for after the commit.
 *
 * Other modules use two helpers and never read `custom_themes` themselves:
 * - `assertThemeUsable(db, key)` before writing a theme key (classes, class display, the board);
 * - `effectiveTheme(db, key)` when sending a stored key to a screen (a package that is not enabled
 *   reads as the default theme).
 *
 * A finished built-in theme wins over a stored package of the same key (S56g, D-321, `builtinWins`;
 * `strawberry-milk` was an imported theme before it became a built-in key). Such a package stays on
 * Admin → Themes to export or delete, but no screen, picker or class uses it: enabling, disabling and
 * replacing it are refused (`THEME_KEY_BUILTIN`), and deleting it leaves every class and the board alone,
 * because the key they store is the built-in's. While the built-in is a hidden skeleton, nothing of this
 * applies: a package already stored under the key works like any imported theme.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type * as C from '../../../shared/contracts/themes.ts';
import { THEME_DRAFTS_PER_SCHOOL, THEME_DRAFTS_PER_TEACHER, type CustomThemeStatus, type CustomThemeSummary, type ThemeReportDto } from '../../../shared/contracts/themes.ts';
import { builtinWins, DEFAULT_THEME, type ThemeKey } from '../../../shared/themes.ts';
import { PACKAGE_LIMITS } from '../../../shared/themePackage/limits.ts';
import type { ThemePackage } from '../../../shared/themePackage/schema.ts';
import { validateThemePackage } from '../../../shared/themePackage/validate.ts';
import { tx, type Db } from '../../db/client.ts';
import { auditEvents, classes, customThemes, superSpeakersSettings, users } from '../../db/schema.ts';
import { audit } from '../../lib/audit.ts';
import { actorUserId, requireUser, type RequestContext } from '../../lib/context.ts';
import { AppError, conflict, invalid, notFound } from '../../lib/errors.ts';
import { notifyThemeApproval, notifyThemeDecision, resolveThemeApproval } from '../notifications/themeEmails.ts';
import { notifyBoardChange } from '../superSpeakers/events.ts';

type In<T extends { input: z.ZodType }> = z.infer<T['input']>;
type Row = typeof customThemes.$inferSelect;

/** Keys of the enabled imported themes. */
export function enabledThemeKeys(db: Db): Set<string> {
  return new Set(
    db
      .select({ key: customThemes.key })
      .from(customThemes)
      .where(eq(customThemes.status, 'enabled'))
      .all()
      .map((r) => r.key)
      .filter((k) => !builtinWins(k)),
  );
}

/**
 * Can a class or the board use this key now? Finished built-in themes always; imported ones while enabled,
 * also under a hidden skeleton's key (a skeleton itself is never usable: S56g, D-321).
 */
export function isThemeUsable(db: Db, key: string): boolean {
  if (builtinWins(key)) return true;
  return db.select({ key: customThemes.key }).from(customThemes).where(and(eq(customThemes.key, key), eq(customThemes.status, 'enabled'))).get() !== undefined;
}

/** Throws 400 `THEME_NOT_AVAILABLE` unless the key is a built-in theme or an enabled package. */
export function assertThemeUsable(db: Db, key: string): void {
  if (!isThemeUsable(db, key)) throw invalid('This theme is not available', { reason: 'THEME_NOT_AVAILABLE', theme: key });
}

/** The theme a screen should show for a stored key: the key while usable, else the default theme. */
export function effectiveTheme(db: Db, key: string): ThemeKey {
  return isThemeUsable(db, key) ? key : DEFAULT_THEME;
}

function rowOf(db: Db, key: string): Row {
  const row = db.select().from(customThemes).where(eq(customThemes.key, key)).get();
  if (!row) throw notFound('Theme');
  return row;
}

const pkgOf = (r: Row) => r.packageJson as unknown as ThemePackage;

/** Refuses a change to a stored package whose key is now a finished built-in theme's (S56g, D-321). */
function assertPackageKey(key: string): void {
  if (builtinWins(key)) throw conflict('This key belongs to a built-in theme; the imported package is not used', { reason: 'THEME_KEY_BUILTIN', theme: key });
}

/** Classes and board showing this package; none when a built-in wins the key (they use the built-in). */
function usage(db: Db, key: string) {
  if (builtinWins(key)) return { classCount: 0, board: false };
  const n = db.select({ n: sql<number>`count(*)` }).from(classes).where(eq(classes.theme, key)).get()?.n ?? 0;
  const board = db.select({ theme: superSpeakersSettings.theme }).from(superSpeakersSettings).where(eq(superSpeakersSettings.id, 1)).get()?.theme === key;
  return { classCount: n, board };
}

/** The teacher who proposed a draft (S27d, D-196): the creator when that account is a teacher's. */
function proposerOf(db: Db, r: Row): CustomThemeSummary['proposedBy'] {
  if (!r.createdBy) return null;
  const u = db.select({ id: users.id, name: users.displayName, role: users.role }).from(users).where(eq(users.id, r.createdBy)).get();
  return u && u.role === 'teacher' ? { id: u.id, name: u.name } : null;
}

function summary(db: Db, r: Row): CustomThemeSummary {
  const p = pkgOf(r);
  const report = r.reportJson as unknown as ThemeReportDto;
  return {
    key: r.key,
    status: r.status,
    name: { en: p.name?.en ?? r.key, tr: p.name?.tr ?? r.key },
    base: p.base ?? DEFAULT_THEME,
    ...usage(db, r.key),
    warnings: report.warnings?.length ?? 0,
    bytes: r.bytes,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    proposedBy: proposerOf(db, r),
  };
}

const auditOf = (r: Pick<Row, 'key' | 'status' | 'bytes'>, p: ThemePackage) => ({ key: r.key, status: r.status, base: p.base, name: p.name, bytes: r.bytes });

export function listThemes(ctx: RequestContext) {
  const rows = ctx.db.select().from(customThemes).all();
  rows.sort((a, b) => a.key.localeCompare(b.key));
  return { themes: rows.map((r) => summary(ctx.db, r)), limit: PACKAGE_LIMITS.maxCustomThemes };
}

export function getTheme(ctx: RequestContext, input: In<typeof C.getCustomTheme>) {
  const r = rowOf(ctx.db, input.key);
  return { summary: summary(ctx.db, r), package: r.packageJson as z.infer<typeof C.getCustomTheme.output>['package'], report: r.reportJson as unknown as ThemeReportDto };
}

const isStored = (db: Db, key: string) => db.select({ key: customThemes.key }).from(customThemes).where(eq(customThemes.key, key)).get() !== undefined;

/**
 * The shared validator, except that a package already stored under a skeleton's key keeps that key (S56g,
 * D-321), so it can be checked, replaced and enabled. A new package under any built-in key is refused.
 */
const validatePackage = (db: Db, source: unknown) => validateThemePackage(source, (key) => !builtinWins(key) && isStored(db, key));

/** Checks a package; nothing is stored. `exists` says whether saving it would replace a theme. */
export function validateTheme(ctx: RequestContext, input: In<typeof C.validateCustomTheme>) {
  const { report, pkg } = validatePackage(ctx.db, input.source);
  const exists = report.key !== null && isStored(ctx.db, report.key);
  return { report, package: pkg as unknown as z.infer<typeof C.validateCustomTheme.output>['package'], exists };
}

/** Validates and returns the package, or throws 400 `THEME_INVALID` with the report. */
function validOrThrow(db: Db, source: string): { pkg: ThemePackage; report: ThemeReportDto; bytes: number } {
  const { report, pkg } = validatePackage(db, source);
  if (!pkg) throw invalid('The theme package has errors', { reason: 'THEME_INVALID', errors: report.errors.slice(0, 20) });
  return { pkg, report, bytes: report.stats.bytes };
}

export function createTheme(ctx: RequestContext, input: In<typeof C.createCustomTheme>): CustomThemeSummary {
  return saveDraft(ctx, input.source, 'theme.create');
}

/**
 * A teacher's proposal (S27d, D-196): the same validation and limits as an import, saved as a draft
 * that records the teacher (`created_by`, shown as "Proposed by" on Admin → Themes), at most
 * `THEME_DRAFTS_PER_TEACHER` waiting drafts per teacher. Never enabled and never assigned here.
 */
export function proposeTheme(ctx: RequestContext, input: In<typeof C.proposeCustomTheme>): CustomThemeSummary {
  return saveDraft(ctx, input.source, 'theme.propose');
}

function saveDraft(ctx: RequestContext, source: string, action: 'theme.create' | 'theme.propose'): CustomThemeSummary {
  const user = requireUser(ctx);
  const { pkg, report, bytes } = validOrThrow(ctx.db, source);
  return tx(ctx.db, () => {
    if (isStored(ctx.db, pkg.key)) throw conflict('A theme with this key exists', { reason: 'THEME_KEY_TAKEN' });
    // Teachers' waiting drafts have their own room (S27d review, D-196): at most THEME_DRAFTS_PER_TEACHER
    // per teacher and THEME_DRAFTS_PER_SCHOOL together, and they never count against the administrators'
    // limit of imported themes, so proposals can never block an administrator's import.
    const teacherDrafts =
      ctx.db
        .select({ n: sql<number>`count(*)` })
        .from(customThemes)
        .innerJoin(users, eq(users.id, customThemes.createdBy))
        .where(and(eq(customThemes.status, 'draft'), eq(users.role, 'teacher')))
        .get()?.n ?? 0;
    if (action === 'theme.propose') {
      const open = ctx.db.select({ n: sql<number>`count(*)` }).from(customThemes).where(and(eq(customThemes.createdBy, user.id), eq(customThemes.status, 'draft'))).get()?.n ?? 0;
      if (open >= THEME_DRAFTS_PER_TEACHER) throw conflict('Too many theme drafts are waiting', { reason: 'THEME_DRAFT_LIMIT', limit: THEME_DRAFTS_PER_TEACHER });
      if (teacherDrafts >= THEME_DRAFTS_PER_SCHOOL) throw conflict('Too many theme drafts from teachers are waiting', { reason: 'THEME_DRAFTS_SCHOOL_LIMIT', limit: THEME_DRAFTS_PER_SCHOOL });
    } else {
      const count = ctx.db.select({ n: sql<number>`count(*)` }).from(customThemes).get()?.n ?? 0;
      if (count - teacherDrafts >= PACKAGE_LIMITS.maxCustomThemes) throw conflict('Too many imported themes', { reason: 'THEME_LIMIT', limit: PACKAGE_LIMITS.maxCustomThemes });
    }
    const now = ctx.now();
    const row: Row = {
      key: pkg.key,
      packageJson: pkg as unknown as Record<string, unknown>,
      reportJson: report as unknown as Record<string, unknown>,
      status: 'draft',
      bytes,
      createdBy: user.id,
      updatedBy: user.id,
      createdAt: now,
      updatedAt: now,
    };
    ctx.db.insert(customThemes).values(row).run();
    audit(ctx.db, ctx.actor, { action, entity: 'custom_theme', entityId: row.key, after: auditOf(row, pkg) }, now);
    // S56h (D-351): a teacher's proposal waits for an administrator: notice and email.
    if (action === 'theme.propose') notifyThemeApproval(ctx, { themeKey: row.key, waitingSince: now, actorUserId: actorUserId(ctx.actor) });
    return summary(ctx.db, row);
  });
}

export function replaceTheme(ctx: RequestContext, input: In<typeof C.replaceCustomTheme>): CustomThemeSummary {
  const user = requireUser(ctx);
  assertPackageKey(input.key);
  const { pkg, report, bytes } = validOrThrow(ctx.db, input.source);
  if (pkg.key !== input.key) throw invalid('The package key does not match this theme', { reason: 'THEME_KEY_MISMATCH' });
  return tx(ctx.db, () => {
    const before = rowOf(ctx.db, input.key);
    const now = ctx.now();
    ctx.db
      .update(customThemes)
      .set({ packageJson: pkg as unknown as Record<string, unknown>, reportJson: report as unknown as Record<string, unknown>, bytes, updatedBy: user.id, updatedAt: now })
      .where(eq(customThemes.key, input.key))
      .run();
    const after = rowOf(ctx.db, input.key);
    notifyBoardIfUsing(ctx.db, input.key);
    audit(ctx.db, ctx.actor, { action: 'theme.replace', entity: 'custom_theme', entityId: input.key, before: auditOf(before, pkgOf(before)), after: auditOf(after, pkg) }, now);
    return summary(ctx.db, after);
  });
}

export function setThemeStatus(ctx: RequestContext, key: string, status: Exclude<CustomThemeStatus, 'draft'>): CustomThemeSummary {
  const user = requireUser(ctx);
  return tx(ctx.db, () => {
    const before = rowOf(ctx.db, key);
    assertPackageKey(key);
    if (before.status === status) return summary(ctx.db, before);
    // A package is re-checked before it goes live: the limits may have changed since it was imported.
    if (status === 'enabled') {
      const { report } = validatePackage(ctx.db, before.packageJson);
      if (!report.ok) throw invalid('The theme package has errors', { reason: 'THEME_INVALID', errors: report.errors.slice(0, 20) });
    }
    const now = ctx.now();
    ctx.db.update(customThemes).set({ status, updatedBy: user.id, updatedAt: now }).where(eq(customThemes.key, key)).run();
    const after = rowOf(ctx.db, key);
    notifyBoardIfUsing(ctx.db, key);
    // The name is in the record so a decision on a draft can be told later (S56h, D-351).
    const decisionId = audit(ctx.db, ctx.actor, { action: status === 'enabled' ? 'theme.enable' : 'theme.disable', entity: 'custom_theme', entityId: key, before: { status: before.status }, after: { status, ...usage(ctx.db, key), name: pkgOf(before).name } }, now);
    if (before.status === 'draft') {
      // Enabling a waiting draft approves it; the teacher who proposed it hears so (S56h, D-351).
      if (status === 'enabled') notifyThemeDecision(ctx, { themeKey: key, proposerId: before.createdBy, actorUserId: actorUserId(ctx.actor), decisionId });
      else resolveThemeApproval(ctx, key);
    }
    return summary(ctx.db, after);
  });
}

export function deleteTheme(ctx: RequestContext, input: In<typeof C.deleteCustomTheme>) {
  if (input.confirm.trim() !== input.key) throw invalid('Type the theme key to confirm', { reason: 'CONFIRMATION_MISMATCH' });
  return tx(ctx.db, () => {
    const before = rowOf(ctx.db, input.key);
    const now = ctx.now();
    // Theme is a display choice, not history: every class (archived ones too) moves to the default.
    // Unless a built-in wins the key (S56g, D-321): then the classes and the board chose the built-in.
    const builtin = builtinWins(input.key);
    const moved = builtin ? [] : ctx.db.select({ id: classes.id }).from(classes).where(eq(classes.theme, input.key)).all().map((c) => c.id);
    if (moved.length) ctx.db.update(classes).set({ theme: DEFAULT_THEME, updatedAt: now }).where(inArray(classes.id, moved)).run();
    const board = !builtin && ctx.db.select({ theme: superSpeakersSettings.theme }).from(superSpeakersSettings).where(eq(superSpeakersSettings.id, 1)).get()?.theme === input.key;
    if (board) {
      ctx.db.update(superSpeakersSettings).set({ theme: DEFAULT_THEME, updatedAt: now }).where(eq(superSpeakersSettings.id, 1)).run();
      notifyBoardChange();
    }
    ctx.db.delete(customThemes).where(eq(customThemes.key, input.key)).run();
    const decisionId = audit(
      ctx.db,
      ctx.actor,
      { action: 'theme.delete', entity: 'custom_theme', entityId: input.key, before: auditOf(before, pkgOf(before)), after: { movedClassIds: moved, movedBoard: board, to: DEFAULT_THEME } },
      now,
    );
    // Deleting a waiting draft declines it; the teacher who proposed it hears so (S56h, D-351).
    if (before.status === 'draft') notifyThemeDecision(ctx, { themeKey: input.key, proposerId: before.createdBy, actorUserId: actorUserId(ctx.actor), decisionId });
    else resolveThemeApproval(ctx, input.key);
    return { ok: true as const, movedClasses: moved.length, movedBoard: board };
  });
}

/** Enabled packages for the pickers (never one whose key a built-in wins, S56g). */
export function availableThemes(ctx: RequestContext) {
  const rows = ctx.db.select().from(customThemes).where(eq(customThemes.status, 'enabled')).all().filter((r) => !builtinWins(r.key));
  rows.sort((a, b) => a.key.localeCompare(b.key));
  return { themes: rows.map((r) => r.packageJson as z.infer<typeof C.availableThemes.output>['themes'][number]) };
}

/**
 * One enabled package (public; drafts, disabled and unknown keys are 404) with its ETag, which changes
 * whenever the package is replaced: open screens re-check it and pick up a replaced package (D-158).
 */
export function publicTheme(ctx: RequestContext, input: In<typeof C.publicCustomTheme>) {
  // A key a built-in wins is 404 like an unknown one (S56g, D-321).
  const r = builtinWins(input.key) ? undefined : ctx.db.select().from(customThemes).where(and(eq(customThemes.key, input.key), eq(customThemes.status, 'enabled'))).get();
  if (!r) throw new AppError('NOT_FOUND', 'Theme not found');
  return { etag: `"${r.key}-${r.updatedAt}"`, body: r.packageJson as z.infer<typeof C.publicCustomTheme.output> };
}

/**
 * Revision of an enabled imported theme (its last change), or null for a built-in or unusable key.
 * The board mixes it into its version, so a replaced package reaches an open board (D-158).
 */
export function themeRevision(db: Db, key: string): number | null {
  if (builtinWins(key)) return null;
  return db.select({ at: customThemes.updatedAt }).from(customThemes).where(and(eq(customThemes.key, key), eq(customThemes.status, 'enabled'))).get()?.at ?? null;
}

/** The audit action the S58a purge migration writes (one row, only when it removed something). */
export const THEME_PURGE_ACTION = 'theme.purge';

/**
 * Was this written before the theme purge (S58a)? Theme packages held in Assistant chats are not rows of
 * `custom_themes`, so the purge cannot delete them: a waiting card from before it must never save its theme.
 * False on a database that was never purged.
 */
export function beforeThemePurge(db: Db, writtenAt: number): boolean {
  const at = db.select({ at: sql<number | null>`max(${auditEvents.at})` }).from(auditEvents).where(eq(auditEvents.action, THEME_PURGE_ACTION)).get()?.at ?? null;
  return at !== null && writtenAt < at;
}

/** Tells open Super Speakers boards to re-check when a change to `key` changes what they show. */
function notifyBoardIfUsing(db: Db, key: string): void {
  if (usage(db, key).board) notifyBoardChange();
}
