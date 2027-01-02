/**
 * Theme packages (S14g, D-158). Administrators import a JSON package; it is validated with the shared
 * validator (`shared/themePackage/validate.ts`: schema, contrast, sound limits) and stored
 * as a draft only when it has no errors. A draft can be previewed (the admin page builds it on the
 * client) but not chosen; enabling offers it next to the built-in themes; disabling keeps the classes'
 * choice but they show the default theme; deleting moves its classes and the board to the default.
 * Every change is audited (the key, status and size, never the whole package).
 * Theme approvals by email (S56h, D-351): a teacher's proposal tells the administrators
 * (`notifyThemeApproval`); enabling or deleting a teacher's waiting draft tells the teacher
 * (`notifyThemeDecision`). Both live in the notifications module and only queue mail for after the commit.
 *
 * Other modules use two helpers and never read `custom_themes` themselves:
 * - `assertThemeUsable(db, key)` before writing a chosen theme key (classes, class display, the board; the year
 *   rollover copies each class's stored key without it);
 * - `effectiveTheme(db, key)` when sending a stored key to a screen (a package that is not enabled
 *   reads as the default theme).
 *
 * A built-in theme wins over a stored package of the same key (S56g, D-321; `strawberry-milk` was an imported
 * theme before it became a built-in key). Such a package stays on
 * Admin → Themes to export or delete, but no screen, picker or class uses it: enabling, disabling and
 * replacing it are refused (`THEME_KEY_BUILTIN`), and deleting it leaves every class and the board alone,
 * because the key they store is the built-in's.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type * as C from '../../../shared/contracts/themes.ts';
import { THEME_DRAFTS_PER_SCHOOL, THEME_DRAFTS_PER_TEACHER, type CustomThemeStatus, type CustomThemeSummary, type ThemeReportDto } from '../../../shared/contracts/themes.ts';
import { DEFAULT_THEME, isThemeKey, type BuiltinThemeKey, type ThemeKey } from '../../../shared/themes.ts';
import { CELEBRATION_BEATS } from '../../../shared/themePackage/motion.ts';
import { LookPath, LookSettings } from '../../../shared/themePackage/customLook.ts';
import { PACKAGE_LIMITS } from '../../../shared/themePackage/limits.ts';
import { StoredThemePackage, type ThemePackage } from '../../../shared/themePackage/schema.ts';
import { validateThemeManifest, validateThemePackage } from '../../../shared/themePackage/validate.ts';
import { tx, type Db } from '../../db/client.ts';
import { auditEvents, classes, customThemes, superSpeakersSettings, themeRevisions, users } from '../../db/schema.ts';
import { audit } from '../../lib/audit.ts';
import { actorUserId, requireUser, type RequestContext } from '../../lib/context.ts';
import { AppError, conflict, forbidden, invalid, notFound } from '../../lib/errors.ts';
import { notifyThemeApproval, notifyThemeDecision, readThemeProposal, resolveThemeApproval } from '../notifications/themeEmails.ts';
import { notifyBoardChange } from '../superSpeakers/events.ts';
import { bundlePictures, type PictureRef } from '../../../shared/themePackage/bundle.ts';
import { assetBytes, assetHashes, discardThemeRevision, dropThemeFiles, saveAssetRefs, themeStorageBytes, withThemeFiles } from './assets.ts';
import type { InspectedAsset } from './bundle.ts';
import { writeBundleZip } from './bundleZip.ts';
import { publishedIdlePair } from './idleCelebration.ts';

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
      .filter((k) => !isThemeKey(k)),
  );
}

/** Can a class or the board use this key now? Built-in themes always; imported ones while enabled. */
export function isThemeUsable(db: Db, key: string): boolean {
  if (isThemeKey(key)) return true;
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

const asJson = (p: ThemePackage) => p as unknown as Record<string, unknown>;
const pkgOf = (r: Row) => ({ ...(r.manifestJson ?? r.packageJson), version: 2 }) as unknown as ThemePackage;
const activePackage = (r: Row) => ({ ...r.packageJson, version: 2, key: r.key, format: 'class-compass-theme' });
const hashManifest = (body: object) => createHash('sha256').update(JSON.stringify(body)).digest('hex');
const withAssets = (p: ThemePackage | ReturnType<typeof activePackage>, db: Db, key: string, rev: number) => ({
  ...p,
  ...('pictures' in p && p.pictures ? { assetHashes: Object.fromEntries(Object.entries(assetHashes(db, key, rev)).sort(([a], [b]) => a.localeCompare(b))), revision: rev } : {}),
});

/** Refuses a change to a stored package whose key is now a built-in theme's (S56g, D-321). */
function assertPackageKey(key: string): void {
  if (isThemeKey(key)) throw conflict('This key belongs to a built-in theme; the imported package is not used', { reason: 'THEME_KEY_BUILTIN', theme: key });
}

/** Classes and board showing this package; none when a built-in wins the key (they use the built-in). */
function usage(db: Db, key: string) {
  if (isThemeKey(key)) return { classCount: 0, board: false };
  const n = db.select({ n: sql<number>`count(*)` }).from(classes).where(eq(classes.theme, key)).get()?.n ?? 0;
  const board = db.select({ theme: superSpeakersSettings.theme }).from(superSpeakersSettings).where(eq(superSpeakersSettings.id, 1)).get()?.theme === key;
  return { classCount: n, board };
}

/** The proposer of this candidate, not the original creator of a theme that is already live. */
function proposerOf(db: Db, r: Row): CustomThemeSummary['proposedBy'] {
  if (r.formatVersion === 1 ? r.status !== 'draft' : pendingRevision(db, r) === null) return null;
  const event = db.select({ id: auditEvents.id }).from(auditEvents).where(and(
    eq(auditEvents.entity, 'custom_theme'), eq(auditEvents.entityId, r.key),
    inArray(auditEvents.action, ['theme.propose', 'theme.bundleDraft']),
    sql`json_extract(${auditEvents.afterJson}, '$.revision') = ${r.revision}`,
  )).orderBy(sql`rowid desc`).get();
  const teacher = event && readThemeProposal(db, `${r.key}:${event.id}`)?.teacher;
  return teacher ? { id: teacher.id, name: teacher.displayName } : null;
}

function revisionRow(db: Db, key: string, revision: number) {
  return db.select().from(themeRevisions).where(and(eq(themeRevisions.themeKey, key), eq(themeRevisions.revision, revision))).get();
}

function pendingRevision(db: Db, r: Row): number | null {
  const stored = revisionRow(db, r.key, r.revision);
  if (r.formatVersion !== 2 || r.revision === r.publishedRevision || !stored || stored.retiredAt != null || stored.returnedNote != null) return null;
  return r.revision;
}

/** A build's own saved revision, without the key or other revisions in the teacher response. */
export function proposalReview(db: Db, key: string, revision: number | null) {
  if (revision === null) return { state: 'making' } as const;
  const theme = db.select().from(customThemes).where(eq(customThemes.key, key)).get();
  if (!theme) {
    const wasLive = db.select({ id: auditEvents.id }).from(auditEvents).where(and(
      eq(auditEvents.entity, 'custom_theme'), eq(auditEvents.entityId, key),
      inArray(auditEvents.action, ['theme.enable', 'theme.rollback']),
      sql`json_extract(${auditEvents.afterJson}, '$.revision') = ${revision}`,
    )).get();
    return { state: wasLive ? 'superseded' : 'declined' } as const;
  }
  const saved = revisionRow(db, key, revision);
  if (saved?.returnedNote && saved.retiredAt === null && theme.revision === revision) return { state: 'returned', note: saved.returnedNote } as const;
  if (theme.publishedRevision === revision && theme.status === 'enabled') return { state: 'published' } as const;
  return { state: pendingRevision(db, theme) === revision ? 'waiting' : 'superseded' } as const;
}

function summary(db: Db, r: Row): CustomThemeSummary {
  const pending = pendingRevision(db, r);
  const p = r.formatVersion === 2 && pending === null && r.publishedRevision !== null ? packageAt(db, r, r.publishedRevision) : pkgOf(r);
  const report = r.reportJson as unknown as ThemeReportDto;
  return {
    key: r.key,
    status: r.status,
    name: { en: p.name?.en ?? r.key, tr: p.name?.tr ?? r.key },
    // A row imported by an older version may name a theme that is gone: the list must still open, so it can be deleted.
    base: isThemeKey(p.base) ? p.base : DEFAULT_THEME,
    ...usage(db, r.key),
    warnings: report.warnings?.length ?? 0,
    bytes: r.bytes,
    revision: r.revision,
    publishedRevision: r.publishedRevision,
    pendingRevision: pending,
    ...(r.formatVersion === 2 && revisionRow(db, r.key, r.revision)?.returnedNote && revisionRow(db, r.key, r.revision)?.retiredAt === null ? { returned: true as const } : {}),
    bundle: r.formatVersion === 2,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    proposedBy: proposerOf(db, r),
  };
}

const auditOf = (r: Pick<Row, 'key' | 'status' | 'bytes' | 'revision'>, p: ThemePackage) => ({ key: r.key, status: r.status, base: p.base, name: p.name, bytes: r.bytes, revision: r.revision });

function firstRevision(db: Db, key: string): number {
  return 1 + (db.select({ n: sql<number>`max(json_extract(${auditEvents.beforeJson}, '$.revision'))` })
    .from(auditEvents).where(and(eq(auditEvents.entity, 'custom_theme'), eq(auditEvents.action, 'theme.delete'), eq(auditEvents.entityId, key))).get()?.n ?? 0);
}

export function listThemes(ctx: RequestContext) {
  const rows = ctx.db.select().from(customThemes).all();
  rows.sort((a, b) => a.key.localeCompare(b.key));
  return { themes: rows.map((r) => summary(ctx.db, r)), limit: PACKAGE_LIMITS.maxCustomThemes, assetBytes: themeStorageBytes(ctx.db) };
}

function packageAt(db: Db, row: Row, revision: number): ThemePackage {
  const saved = revisionRow(db, row.key, revision);
  if (!saved && row.formatVersion === 1 && revision === row.revision) return pkgOf(row);
  if (!saved) throw notFound('Theme revision');
  const { builtinCopyOrigin: _origin, ...manifest } = saved.manifestJson;
  return manifest as ThemePackage;
}

const CopyMotion = LookSettings.pick({ ambient: true }).extend({ pins: z.array(LookPath) });
type BuiltinCopyOrigin = { source: BuiltinThemeKey; original: LookSettings; motion?: z.infer<typeof CopyMotion> };

/** Revision-private provenance; never part of a package, public response, or export. */
export function builtinCopyOriginAt(db: Db, key: string, revision: number): BuiltinCopyOrigin | undefined {
  const origin = revisionRow(db, key, revision)?.manifestJson.builtinCopyOrigin as Partial<BuiltinCopyOrigin> | undefined;
  if (!origin?.source || !isThemeKey(origin.source)) return;
  const original = LookSettings.safeParse(origin.original);
  const motion = CopyMotion.safeParse(origin.motion);
  if (original.success) return { source: origin.source, original: original.data, ...(motion.success ? { motion: motion.data } : {}) };
}

export function getTheme(ctx: RequestContext, input: In<typeof C.getCustomTheme>) {
  const r = rowOf(ctx.db, input.key);
  const selectedRevision = input.revision ?? pendingRevision(ctx.db, r) ?? r.publishedRevision ?? r.revision;
  const pkg = packageAt(ctx.db, r, selectedRevision);
  const report = selectedRevision === r.revision ? r.reportJson as unknown as ThemeReportDto : validateThemeManifest(pkg).report;
  const body = withAssets(pkg, ctx.db, r.key, selectedRevision);
  return { summary: summary(ctx.db, r), package: body, report, selectedRevision, reviewDigest: hashManifest(body) };
}

export const isStored = (db: Db, key: string) => db.select({ key: customThemes.key }).from(customThemes).where(eq(customThemes.key, key)).get() !== undefined;

/** Checks a package; nothing is stored. `exists` says whether saving it would replace a theme. */
export function validateTheme(ctx: RequestContext, input: In<typeof C.validateCustomTheme>) {
  const { report, pkg } = validateThemePackage(input.source);
  const existingRevision = report.key === null ? null : currentThemeRevision(ctx.db, report.key) ?? null;
  return { report, package: pkg as unknown as z.infer<typeof C.validateCustomTheme.output>['package'], exists: existingRevision !== null, existingRevision };
}

/** Validates and returns the package, or throws 400 `THEME_INVALID` with the report. */
export function validOrThrow(source: string): { pkg: ThemePackage; report: ThemeReportDto; bytes: number } {
  const { report, pkg } = validateThemePackage(source);
  if (!pkg) throw invalid('The theme package has errors', { reason: 'THEME_INVALID', errors: report.errors.slice(0, 20) });
  return { pkg, report, bytes: report.stats.bytes };
}

export function createTheme(ctx: RequestContext, input: In<typeof C.createCustomTheme>): CustomThemeSummary {
  return saveDraft(ctx, input.source, 'theme.create');
}

function waitingTeacherDrafts(db: Db, userId?: string, except?: string): number {
  return db.select({ n: sql<number>`count(*)` }).from(customThemes)
    .innerJoin(users, eq(users.id, customThemes.createdBy))
    .leftJoin(themeRevisions, and(eq(themeRevisions.themeKey, customThemes.key), eq(themeRevisions.revision, customThemes.revision)))
    .where(and(eq(users.role, 'teacher'), userId ? eq(users.id, userId) : undefined,
      except ? sql`${customThemes.key} <> ${except}` : undefined,
      sql`${themeRevisions.returnedNote} is null and ( ${customThemes.status} = 'draft' or
        (${customThemes.formatVersion} = 2 and ${customThemes.publishedRevision} <> ${customThemes.revision} and ${themeRevisions.retiredAt} is null))`))
    .get()!.n;
}

export function assertProposalRoom(db: Db, userId: string, replacing?: string) {
  if (waitingTeacherDrafts(db, userId, replacing) >= THEME_DRAFTS_PER_TEACHER) {
    throw conflict('Too many theme drafts are waiting', { reason: 'THEME_DRAFT_LIMIT', limit: THEME_DRAFTS_PER_TEACHER });
  }
  if (waitingTeacherDrafts(db, undefined, replacing) >= THEME_DRAFTS_PER_SCHOOL) {
    throw conflict('Too many theme drafts from teachers are waiting', { reason: 'THEME_DRAFTS_SCHOOL_LIMIT', limit: THEME_DRAFTS_PER_SCHOOL });
  }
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
  const { pkg, report, bytes } = validOrThrow(source);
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
      assertProposalRoom(ctx.db, user.id);
    } else {
      const count = ctx.db.select({ n: sql<number>`count(*)` }).from(customThemes).get()?.n ?? 0;
      if (count - teacherDrafts >= PACKAGE_LIMITS.maxCustomThemes) throw conflict('Too many imported themes', { reason: 'THEME_LIMIT', limit: PACKAGE_LIMITS.maxCustomThemes });
    }
    const now = ctx.now();
    const row: Row = {
      key: pkg.key,
      formatVersion: 1, manifestJson: null, revision: firstRevision(ctx.db, pkg.key), publishedRevision: null,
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
    const proposalId = audit(ctx.db, ctx.actor, { action, entity: 'custom_theme', entityId: row.key, after: auditOf(row, pkg) }, now);
    // S56h (D-351): a teacher's proposal waits for an administrator: notice and email.
    if (action === 'theme.propose') notifyThemeApproval(ctx, { themeKey: row.key, waitingSince: now, actorUserId: actorUserId(ctx.actor), proposalId });
    return summary(ctx.db, row);
  });
}

export function replaceTheme(ctx: RequestContext, input: In<typeof C.replaceCustomTheme>): CustomThemeSummary {
  const user = requireUser(ctx);
  assertPackageKey(input.key);
  const { pkg, report, bytes } = validOrThrow(input.source);
  if (pkg.key !== input.key) throw invalid('The package key does not match this theme', { reason: 'THEME_KEY_MISMATCH' });
  const current = rowOf(ctx.db, input.key);
  if (current.formatVersion === 2) return saveBundleDraft(ctx, pkg, report, [], input.revision);
  return tx(ctx.db, () => {
    const before = rowOf(ctx.db, input.key);
    assertExpectedRevision(before, input.revision);
    const now = ctx.now();
    ctx.db
      .update(customThemes)
      .set({ packageJson: pkg as unknown as Record<string, unknown>, reportJson: report as unknown as Record<string, unknown>, bytes, revision: before.revision + 1, publishedRevision: null, updatedBy: user.id, updatedAt: now })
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
    if (status === 'enabled' && before.formatVersion === 2 && before.publishedRevision === null) throw conflict('Review and publish the exact revision', { reason: 'THEME_REVIEW_REQUIRED' });
    if (before.status === status) return summary(ctx.db, before);
    // A package is re-checked before it goes live: the limits may have changed since it was imported.
    if (status === 'enabled') {
      const { report } = before.formatVersion === 2 ? validateThemeManifest(before.packageJson) : validateThemePackage(before.packageJson);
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
    const builtin = isThemeKey(input.key);
    const moved = builtin ? [] : ctx.db.select({ id: classes.id }).from(classes).where(eq(classes.theme, input.key)).all().map((c) => c.id);
    if (moved.length) ctx.db.update(classes).set({ theme: DEFAULT_THEME, updatedAt: now }).where(inArray(classes.id, moved)).run();
    const board = !builtin && ctx.db.select({ theme: superSpeakersSettings.theme }).from(superSpeakersSettings).where(eq(superSpeakersSettings.id, 1)).get()?.theme === input.key;
    if (board) {
      ctx.db.update(superSpeakersSettings).set({ theme: DEFAULT_THEME, updatedAt: now }).where(eq(superSpeakersSettings.id, 1)).run();
      notifyBoardChange();
    }
    dropThemeFiles(ctx.db, input.key, now);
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

/** Already-open pages may know about float positions but not celebration positions. */
function legacyDisplayPackage(pkg: ReturnType<typeof activePackage>, supportsMotion: boolean): typeof pkg {
  const parsed = StoredThemePackage.safeParse(pkg);
  if (!parsed.success) return pkg;
  const { ambient, pictures, motion, sounds } = parsed.data;
  const sprites = pictures?.['ambient.sprites'];
  const celebrations = pictures?.['celebration.sprites'];
  // Do not draw the wrong built-in decoration or renumber own asset IDs. Fall back to plain
  // celebration effects if an old page cannot draw the set; otherwise keep it without positions.
  const compatibleCelebrations = Array.isArray(celebrations) && celebrations.some((ref: PictureRef) => ref.spriteIndex !== undefined)
    ? celebrations.some((ref: PictureRef, i) => 'from' in ref && (ref.spriteIndex ?? i) !== i) ? []
      : celebrations.map(({ spriteIndex: _index, ...ref }: PictureRef) => ref)
    : celebrations;
  const compatiblePictures = pictures && {
    ...pictures,
    'celebration.sprites': compatibleCelebrations,
    ...(!supportsMotion && Array.isArray(sprites) && {
      'ambient.sprites': sprites.map(({ spriteIndex: _index, ...ref }: PictureRef) => {
        if (!('file' in ref)) return ref;
        const { autoMove: _autoMove, ...compatible } = ref;
        return compatible;
      }),
    }),
  };
  if (supportsMotion) return { ...pkg, ...(compatiblePictures && { pictures: compatiblePictures }) };
  // Older packs require a non-empty, audible cue per event. Keep their cues intact.
  const { muted, ...legacySounds } = sounds ?? {};
  return {
    ...pkg,
    ...(muted && { sounds: legacySounds }),
    ...(ambient && { ambient: ambient.behaviour ? { behaviour: ambient.behaviour } : undefined }),
    ...(compatiblePictures && { pictures: compatiblePictures }),
    ...(Object.hasOwn(CELEBRATION_BEATS, motion.celebrate.preset) && {
      motion: { ...motion, celebrate: { ...motion.celebrate, preset: 'hop' } },
    }),
  };
}

/** Enabled packages for the pickers (never one whose key a built-in wins, S56g). */
export function availableThemes(ctx: RequestContext, motion?: '1' | '2') {
  const rows = ctx.db.select().from(customThemes).where(eq(customThemes.status, 'enabled')).all().filter((r) => !isThemeKey(r.key));
  rows.sort((a, b) => a.key.localeCompare(b.key));
  return { themes: rows.map((r) => withAssets(motion === '2' ? activePackage(r) : legacyDisplayPackage(activePackage(r), Boolean(motion)), ctx.db, r.key, r.publishedRevision ?? r.revision)) };
}

/**
 * One enabled package (public; drafts, disabled and unknown keys are 404) with its ETag, which changes
 * whenever the package is replaced: open screens re-check it and pick up a replaced package (D-158).
 */
function enabledTheme(ctx: RequestContext, key: string) {
  // A key a built-in wins is 404 like an unknown one (S56g, D-321).
  const row = isThemeKey(key) ? undefined : ctx.db.select().from(customThemes).where(and(eq(customThemes.key, key), eq(customThemes.status, 'enabled'))).get();
  if (!row) throw new AppError('NOT_FOUND', 'Theme not found');
  return row;
}

/** Package data, not a negotiated display representation. The caller applies its export allow-list. */
export function publishedThemeForExport(ctx: RequestContext, key: string) {
  return activePackage(enabledTheme(ctx, key));
}

export function publicTheme(ctx: RequestContext, input: In<typeof C.publicCustomTheme>) {
  const r = enabledTheme(ctx, input.key);
  const rev = r.publishedRevision ?? r.revision;
  const pkg = activePackage(r);
  const parsed = input.pair ? StoredThemePackage.safeParse(pkg) : null;
  const body = {
    ...withAssets(input.pair === '2' ? pkg : legacyDisplayPackage(pkg, Boolean(input.pair)), ctx.db, r.key, rev),
    ...(parsed && { idleCelebrationPair: parsed.success && publishedIdlePair(ctx, r.key, rev, parsed.data.base, parsed.data.pictures) }),
  };
  // Hash the whole representation, including picture hashes, not a revision counter a restore can repeat.
  const digest = hashManifest(body);
  return { etag: `"${digest}"`, body };
}

/**
 * Revision of an enabled imported theme (its last change), or null for a built-in or unusable key.
 * The board mixes it into its version, so a replaced package reaches an open board (D-158).
 */
export function themeRevision(db: Db, key: string): number | null {
  if (isThemeKey(key)) return null;
  const row = db.select().from(customThemes).where(and(eq(customThemes.key, key), eq(customThemes.status, 'enabled'))).get();
  return row ? row.publishedRevision ?? row.revision : null;
}

/** Revision of the current draft/candidate, including on a published theme. */
export function currentThemeRevision(db: Db, key: string): number | undefined {
  return db.select({ revision: customThemes.revision }).from(customThemes).where(eq(customThemes.key, key)).get()?.revision;
}

function assertExpectedRevision(row: Row | undefined, expected: number | undefined): void {
  if (row?.revision !== expected) throw conflict('Reload the theme before replacing it', { reason: 'THEME_REVISION_CHANGED' });
}

export function assertThemeRoom(ctx: RequestContext, replacing?: string) {
  const user = requireUser(ctx);
  if (user.role === 'teacher') return assertProposalRoom(ctx.db, user.id, replacing);
  if (!replacing && listThemes(ctx).themes.filter((r) => !(r.status === 'draft' && (r.proposedBy || r.returned))).length >= PACKAGE_LIMITS.maxCustomThemes) {
    throw conflict('Too many imported themes', { reason: 'THEME_LIMIT' });
  }
}

/** Store a candidate without moving the public pointer. A concurrent replacement cannot overwrite a draft. */
export function saveBundleDraft(ctx: RequestContext, pkg: ThemePackage, report: ThemeReportDto, assets: InspectedAsset[], expected?: number, onSaved?: (theme: CustomThemeSummary) => void, builtinCopyOrigin?: BuiltinCopyOrigin): CustomThemeSummary {
  const db = ctx.db;
  const user = requireUser(ctx);
  assertPackageKey(pkg.key);
  const before = db.select().from(customThemes).where(eq(customThemes.key, pkg.key)).get();
  assertExpectedRevision(before, expected);
  assertThemeRoom(ctx, before?.key);
  const bytes = report.stats.bytes + assets.reduce((n, a) => n + a.bytes.length, 0);
  return withThemeFiles(ctx, assets, (ids) => {
    const before = db.select().from(customThemes).where(eq(customThemes.key, pkg.key)).get();
    assertExpectedRevision(before, expected);
    if (user.role === 'teacher') {
      if (before && before.createdBy !== user.id) throw notFound('Theme');
      assertProposalRoom(db, user.id, pkg.key);
    }
    const now = ctx.now(), revision = before ? before.revision + 1 : firstRevision(db, pkg.key);
    const publishedRevision = before?.publishedRevision ?? (before?.status === 'enabled' ? before.revision : null);
    const row = {
      key: pkg.key, manifestJson: asJson(pkg), formatVersion: 2, revision, publishedRevision,
      reportJson: report as unknown as Record<string, unknown>, bytes, updatedBy: user.id, updatedAt: now,
    };
    if (before) {
      db.update(customThemes).set(row).where(eq(customThemes.key, pkg.key)).run();
      if (before.formatVersion === 1 && publishedRevision !== null) db.insert(themeRevisions).values({ themeKey: pkg.key, revision: publishedRevision, manifestJson: asJson(pkgOf(before)) }).onConflictDoNothing().run();

    } else {
      db.insert(customThemes).values({ ...row, packageJson: asJson(pkg), createdBy: user.id, createdAt: now }).run();
    }
    db.insert(themeRevisions).values({ themeKey: pkg.key, revision,
      manifestJson: builtinCopyOrigin ? { ...asJson(pkg), builtinCopyOrigin } : asJson(pkg) }).run();
    saveAssetRefs(ctx, pkg.key, revision, assets, ids);
    if (before && before.revision !== publishedRevision) {
      const prior = db.select().from(themeRevisions).where(and(eq(themeRevisions.themeKey, pkg.key), eq(themeRevisions.revision, before.revision))).get();
      if (prior && prior.retiredAt === null) discardThemeRevision(db, pkg.key, before.revision, now);
    }
    // Carry the proposal of the current wait, not the first proposal of the theme.
    const prior = before && (before.formatVersion === 1 ? before.status === 'draft' : revisionRow(db, pkg.key, before.revision)?.returnedNote == null && before.revision !== before.publishedRevision)
      ? db.select({ id: auditEvents.id, at: auditEvents.at, proposalId: sql<string | null>`json_extract(${auditEvents.afterJson}, '$.proposalId')` })
        .from(auditEvents).where(and(eq(auditEvents.entity, 'custom_theme'), eq(auditEvents.entityId, pkg.key),
          inArray(auditEvents.action, ['theme.propose', 'theme.bundleDraft']),
          sql`json_extract(${auditEvents.afterJson}, '$.revision') = ${before.revision}`,
          sql`rowid > coalesce((select max(rowid) from audit_events where entity = 'custom_theme' and entity_id = ${pkg.key} and action in ('theme.enable', 'theme.rollback', 'theme.delete', 'theme.return')), 0)`))
        .get()
      : undefined;
    const proposalId = prior?.proposalId ?? prior?.id;
    const eventId = audit(db, ctx.actor, { action: user.role === 'teacher' ? 'theme.propose' : 'theme.bundleDraft', entity: 'custom_theme', entityId: pkg.key,
      after: { revision, bytes, publishedRevision, name: pkg.name, proposalId } }, now);
    notifyThemeApproval(ctx, { themeKey: pkg.key, waitingSince: prior?.at ?? now, actorUserId: user.id, proposalId: proposalId ?? eventId });
    const saved = summary(db, rowOf(db, pkg.key));
    onSaved?.(saved);
    return saved;
  });
}

/** Called within the build deletion transaction. Never roll back the revision counter. */
export function discardReturnedProposal(ctx: RequestContext, key: string, revision: number, owner: string) {
  const db = ctx.db;
  const row = rowOf(db, key);
  if (row.revision !== revision || row.createdBy !== owner || !revisionRow(db, key, revision)?.returnedNote) return;
  const before = auditOf(row, pkgOf(row));
  if (row.publishedRevision === null) {
    dropThemeFiles(db, key, ctx.now());
    db.delete(customThemes).where(eq(customThemes.key, key)).run();
  } else {
    const live = packageAt(db, row, row.publishedRevision);
    const { report } = validateThemeManifest(live);
    discardThemeRevision(db, key, revision, ctx.now());
    db.update(customThemes).set({ manifestJson: asJson(live), reportJson: report as unknown as Record<string, unknown>, updatedAt: ctx.now() })
      .where(eq(customThemes.key, key)).run();
  }
  audit(db, ctx.actor, { action: row.publishedRevision === null ? 'theme.delete' : 'theme.withdraw',
    entity: 'custom_theme', entityId: key, before }, ctx.now());
}

/** Send the exact waiting revision of a teacher build back without touching the public pointer. */
export function sendBackThemeRevision(ctx: RequestContext, { key, revision, note }: In<typeof C.sendBackThemeRevision>,
  returnBuild: (ctx: RequestContext, key: string, revision: number) => { id: string; owner: string } | null) {
  const user = requireUser(ctx);
  if (user.role !== 'admin') throw forbidden();
  assertPackageKey(key);
  return tx(ctx.db, () => {
    const db = ctx.db;
    const before = rowOf(db, key);
    if (before.revision !== revision || pendingRevision(db, before) !== revision) {
      throw conflict('This revision is no longer waiting for review', { reason: 'THEME_REVIEW_CHANGED' });
    }
    const build = returnBuild(ctx, key, revision);
    if (!build || proposerOf(db, before)?.id !== build.owner) throw notFound('Teacher theme');
    const pkg = packageAt(db, before, revision);
    db.update(themeRevisions).set({ returnedNote: note }).where(and(eq(themeRevisions.themeKey, key), eq(themeRevisions.revision, revision))).run();
    const decisionId = audit(db, ctx.actor, { action: 'theme.return', entity: 'custom_theme', entityId: key,
      after: { name: pkg.name, revision, buildId: build.id } }, ctx.now());
    notifyThemeDecision(ctx, { themeKey: key, proposerId: build.owner, actorUserId: user.id, decisionId });
    return summary(db, before);
  });
}

export function publishRevision(ctx: RequestContext, key: string, revision: number, review: { digest: string } | { rollback: true }) {
  const db = ctx.db, user = requireUser(ctx);
  assertPackageKey(key);
  const result = tx(db, () => {
    const before = rowOf(db, key), now = ctx.now();
    const rollback = 'rollback' in review;
    if (!rollback && revision !== before.revision) throw conflict('This revision has changed', { reason: 'THEME_REVISION_CHANGED' });
    const stored = revisionRow(db, key, revision);
    const proposer = rollback ? null : proposerOf(db, before);
    if (stored?.returnedNote) throw conflict('This revision was sent back', { reason: 'THEME_REVIEW_CHANGED' });
    if (rollback && (!stored || stored.retiredAt === null || before.publishedRevision === null)) throw notFound('Theme revision');
    const pkgToPublish = packageAt(db, before, revision);
    if ('digest' in review && hashManifest(withAssets(pkgToPublish, db, key, revision)) !== review.digest) {
      throw conflict('Review the current revision before publishing', { reason: 'THEME_REVISION_CHANGED' });
    }
    const { pkg, report } = validateThemeManifest(pkgToPublish);
    if (!pkg) throw invalid('The theme package has errors', { reason: 'THEME_INVALID', errors: report.errors.slice(0, 20) });
    const contents = assetBytes(ctx, key, revision);
    if (bundlePictures(pkg.pictures).some(({ file }) => !contents.has(file))) throw notFound('Theme picture');
    if (before.status === 'enabled' && before.publishedRevision === revision) return summary(db, before);
    if (before.publishedRevision !== null && before.publishedRevision !== revision) db.update(themeRevisions).set({ retiredAt: now }).where(and(eq(themeRevisions.themeKey, key), eq(themeRevisions.revision, before.publishedRevision))).run();
    db.update(themeRevisions).set({ retiredAt: null }).where(and(eq(themeRevisions.themeKey, key), eq(themeRevisions.revision, revision))).run();
    db.update(customThemes).set({ packageJson: asJson(pkg), publishedRevision: revision, status: 'enabled', updatedBy: user.id, updatedAt: now }).where(eq(customThemes.key, key)).run();
    const decisionId = audit(db, ctx.actor, {
      action: rollback ? 'theme.rollback' : 'theme.enable', entity: 'custom_theme', entityId: key,
      before: { status: before.status, revision: before.publishedRevision },
      after: { status: 'enabled', name: pkg.name, revision, reviewed: true, hashes: assetHashes(db, key, revision) },
    }, now);
    if (proposer) notifyThemeDecision(ctx, { themeKey: key, proposerId: proposer.id, actorUserId: user.id, decisionId });
    else resolveThemeApproval(ctx, key);
    return summary(db, rowOf(db, key));
  });
  notifyBoardIfUsing(db, key);
  return result;
}

export function exportBundle(ctx: RequestContext, key: string, requested?: number): Buffer {
  if (isThemeKey(key)) {
    if (requested !== undefined) throw notFound('Theme revision');
    return readFileSync(new URL(`../../../../docs/examples/${key}.cctheme`, import.meta.url));
  }
  const row = rowOf(ctx.db, key);
  // An unlabeled download must not hand out a pending replacement for a published theme.
  const revision = requested ?? row.publishedRevision ?? row.revision;
  const pkg = packageAt(ctx.db, row, revision);
  const contents = assetBytes(ctx, key, revision);
  if (bundlePictures(pkg.pictures).some(({ file }) => !contents.has(file))) throw notFound('Theme picture');
  contents.set('theme.json', Buffer.from(JSON.stringify(pkg)));
  return writeBundleZip(contents);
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
