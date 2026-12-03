/**
 * Student page settings per class+subject (S47, D-260 to D-262).
 *
 * - One row per (class, subject), shared by every teacher of that class+subject; no row = the defaults
 *   with the class's start layout (D-261), computed on read (a student page read never writes).
 * - `studentPageViewFor` is the one place a student request learns what its subject offers: the
 *   answering context (the oldest context of the subject in the child's scope, as `links/page.ts`, D-085)
 *   gives the class whose row is read; a tile is available while its module is on in a context of that
 *   subject; `effectivePage` decides the rest. The page, every write check and the seen gates use it.
 * - A tile switched off means the feature is off for the children of that subject (D-262): the server
 *   refuses with FEATURE_DISABLED and a reason, the section is not built.
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import type * as C from '../../../shared/contracts/studentPageSettings.ts';
import type { StudentPageOwned } from '../../../shared/contracts/studentPageSettings.ts';
import type { ContextModule } from '../../../shared/modules.ts';
import {
  defaultStudentPageSettings,
  effectivePage,
  SIMPLE_MAX_TILES,
  simpleCapRefuses,
  STUDENT_TILES,
  StudentPageSettings,
  TileSet,
  type PageAvailability,
  type StudentPageView,
  type StudentTile,
} from '../../../shared/studentPage.ts';
import type { Db } from '../../db/client.ts';
import { tx } from '../../db/client.ts';
import { studentPageSettings, teachingContexts } from '../../db/schema.ts';
import { audit } from '../../lib/audit.ts';
import { actorUserId, type RequestContext } from '../../lib/context.ts';
import { AppError, invalid } from '../../lib/errors.ts';
import { getMediaPolicy, isModuleAvailable, moduleEnabledLookup } from '../school/modules.ts';
import { assertClassWritable, assertOwnsContext, getClass, isClassWritable, type ClassRow } from '../school/policy.ts';
import type { ScopeContext, StudentScope } from './scope.ts';

type In<T extends { input: z.ZodType }> = z.infer<T['input']>;

const PAGE_MODULES = ['goals', 'classPoints', 'achievements', 'homework'] as const satisfies readonly ContextModule[];

/**
 * One layout's stored tiles, made whole (S49, D-289): the known tiles in the stored order, each once; a
 * tile the row does not know yet (added to `STUDENT_TILES` after the row was saved) is appended with
 * the default's switch; an unknown key is dropped. A switch that is not a boolean takes the default's.
 * So adding a tile never turns back on a tile a teacher switched off.
 */
export function normaliseTileSet(raw: unknown, fallback: TileSet): TileSet {
  const stored = raw && typeof raw === 'object' ? (raw as { order?: unknown; on?: unknown }) : {};
  const known = new Set<string>(STUDENT_TILES);
  const order: StudentTile[] = [];
  if (Array.isArray(stored.order)) for (const k of stored.order) if (typeof k === 'string' && known.has(k) && !order.includes(k as StudentTile)) order.push(k as StudentTile);
  for (const k of fallback.order) if (!order.includes(k)) order.push(k);
  const on = stored.on && typeof stored.on === 'object' ? (stored.on as Record<string, unknown>) : {};
  const flags = Object.fromEntries(STUDENT_TILES.map((k) => [k, typeof on[k] === 'boolean' ? on[k] : fallback.on[k]])) as TileSet['on'];
  return { order, on: flags };
}

/** A stored row read field by field (D-289): a field that does not parse takes the default's value, the others are kept. */
export function normaliseSettings(row: { layout: unknown; simpleJson: unknown; fullJson: unknown; faces: unknown; ownGoal: unknown; waysJson: unknown; listen: unknown }, fallback: StudentPageSettings): StudentPageSettings {
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  const ways = row.waysJson && typeof row.waysJson === 'object' ? (row.waysJson as Record<string, unknown>) : {};
  return {
    layout: row.layout === 'simple' || row.layout === 'full' ? row.layout : fallback.layout,
    simple: normaliseTileSet(row.simpleJson, fallback.simple),
    full: normaliseTileSet(row.fullJson, fallback.full),
    faces: row.faces === 3 || row.faces === 5 ? row.faces : fallback.faces,
    ownGoal: bool(row.ownGoal, fallback.ownGoal),
    ways: { camera: bool(ways.camera, fallback.ways.camera), voice: bool(ways.voice, fallback.ways.voice), text: bool(ways.text, fallback.ways.text), video: bool(ways.video, fallback.ways.video) },
    listen: bool(row.listen, fallback.listen),
  };
}

/**
 * The stored settings of a class+subject, or the defaults with the class's start layout. A row of an
 * older shape or with a damaged field is normalised, never thrown away (S49, D-289).
 */
export function settingsFor(db: Db, cls: ClassRow, subjectId: string): StudentPageSettings {
  const row = db.select().from(studentPageSettings).where(and(eq(studentPageSettings.classId, cls.id), eq(studentPageSettings.subjectId, subjectId))).get();
  const fallback = defaultStudentPageSettings(cls.studentPageStartLayout);
  return row ? normaliseSettings(row, fallback) : fallback;
}

function mediaOf(db: Db): PageAvailability['media'] {
  const m = getMediaPolicy(db);
  return { photos: m.evidencePhotos, audio: m.evidenceAudio, video: m.evidenceVideo };
}

/** A tile's module is available when it is on in at least one of these contexts (the section can come from any of them, D-085). */
function availabilityOf(db: Db, contextIds: readonly string[]): PageAvailability {
  const on = moduleEnabledLookup(db, contextIds);
  const modules = Object.fromEntries(PAGE_MODULES.map((m) => [m, contextIds.some((id) => on(id, m))])) as PageAvailability['modules'];
  return { modules, media: mediaOf(db) };
}

export interface SubjectPage {
  /** The answering context: the oldest context of the subject in the child's scope. */
  sc: ScopeContext;
  view: StudentPageView;
}

/** What one subject of the child's page offers (null when the subject is not in the child's scope today). */
export function studentPageViewFor(ctx: Pick<RequestContext, 'db'>, scope: StudentScope, subjectId: string): SubjectPage | null {
  const options = scope.contexts.filter((c) => c.subject.id === subjectId);
  const sc = options[0];
  if (!sc) return null;
  const view = effectivePage(settingsFor(ctx.db, sc.cls, subjectId), availabilityOf(ctx.db, options.map((c) => c.context.id)));
  return { sc, view };
}

/** Every subject of the child's scope, in scope order. */
export function studentPageViews(ctx: Pick<RequestContext, 'db'>, scope: StudentScope): Map<string, SubjectPage> {
  const out = new Map<string, SubjectPage>();
  for (const c of scope.contexts) {
    if (out.has(c.subject.id)) continue;
    const v = studentPageViewFor(ctx, scope, c.subject.id);
    if (v) out.set(c.subject.id, v);
  }
  return out;
}

/** The tile is on for the child in this subject (`newGoal` follows the layout's add-a-goal switch). */
export const tileOn = (view: StudentPageView, tile: StudentTile): boolean => (tile === 'newGoal' ? view.newGoal : view.tiles.includes(tile));

export const tileOff = (tile: StudentTile) => new AppError('FEATURE_DISABLED', 'This is switched off on your page', { reason: 'TILE_OFF', tile });

/** Refuse unless the tile is on for the child in this subject. */
export function assertTileOn(ctx: Pick<RequestContext, 'db'>, scope: StudentScope, subjectId: string, tile: StudentTile): SubjectPage {
  const page = studentPageViewFor(ctx, scope, subjectId);
  if (!page || !tileOn(page.view, tile)) throw tileOff(tile);
  return page;
}

/**
 * The avatar is the child's, the tile is per class+subject (D-262): a change made from a subject's page
 * needs the My avatar tile on there; a request that names no subject needs it on in every subject of
 * the child (a child with no subject keeps today's rule). "Pause avatar changes" stays any-class-wins.
 */
export function assertAvatarTileOn(ctx: Pick<RequestContext, 'db'>, scope: StudentScope, subjectId: string | undefined): void {
  if (subjectId !== undefined) {
    assertTileOn(ctx, scope, subjectId, 'avatar');
    return;
  }
  for (const page of studentPageViews(ctx, scope).values()) if (!tileOn(page.view, 'avatar')) throw tileOff('avatar');
}

// ---------------------------------------------------------------- teacher panel
/** Active contexts of this class+subject (every co-teacher's): the modules the children get come from any of them. */
function classSubjectContextIds(db: Db, classId: string, subjectId: string): string[] {
  return db
    .select({ id: teachingContexts.id })
    .from(teachingContexts)
    .where(and(eq(teachingContexts.classId, classId), eq(teachingContexts.subjectId, subjectId), isNull(teachingContexts.endedAt)))
    .all()
    .map((r) => r.id);
}

/**
 * What the panel shows besides the settings. A module counts as on when it is on in any active context
 * of the class+subject, as the children's page and the cap count it (S47 review: the panel once used
 * this teacher's context only, so a co-teacher's module took a Simple slot the panel had no switch for).
 */
function ownedOf(ctx: RequestContext, contextIds: readonly string[], cls: ClassRow): StudentPageOwned {
  const on = moduleEnabledLookup(ctx.db, contextIds);
  const modules = Object.fromEntries(PAGE_MODULES.map((m) => [m, !isModuleAvailable(ctx.db, m) ? 'school' : contextIds.some((id) => on(id, m)) ? 'on' : 'off'])) as StudentPageOwned['modules'];
  const media = getMediaPolicy(ctx.db);
  return {
    classId: cls.id,
    modules,
    media: { photos: media.evidencePhotos, audio: media.evidenceAudio, video: media.evidenceVideo, documents: media.evidenceDocuments, avatarPictures: media.avatarPictures },
    avatar: { locked: cls.avatarsLocked, uploads: cls.avatarUploads },
    animations: cls.animationsEnabled,
    simpleLook: cls.simpleLook,
    classWritable: isClassWritable(ctx.db, cls),
    startLayout: cls.studentPageStartLayout,
  };
}

export function getForTeacher(ctx: RequestContext, contextId: string) {
  const context = assertOwnsContext(ctx, contextId);
  const cls = getClass(ctx.db, context.classId);
  const settings = settingsFor(ctx.db, cls, context.subjectId);
  const contextIds = classSubjectContextIds(ctx.db, cls.id, context.subjectId);
  return { settings, view: effectivePage(settings, availabilityOf(ctx.db, contextIds)), owned: ownedOf(ctx, contextIds, cls) };
}

export function setForTeacher(ctx: RequestContext, input: In<typeof C.setStudentPageSettings>) {
  return tx(ctx.db, () => {
    const context = assertOwnsContext(ctx, input.contextId);
    const cls = getClass(ctx.db, context.classId);
    assertClassWritable(ctx.db, cls);
    const next = input.settings;
    const before = settingsFor(ctx.db, cls, context.subjectId);
    // Simple shows six tiles at most, counting My goals; a tile whose module is off does not count (D-262).
    // Only a save that brings a tile into the count over the cap is refused, so a page a module pushed
    // over it later can still be saved (the panel in Full cannot even show the Simple tiles).
    const contextIds = classSubjectContextIds(ctx.db, cls.id, context.subjectId);
    const availability = availabilityOf(ctx.db, contextIds);
    if (simpleCapRefuses(before, next, availability)) throw invalid('Simple shows six tiles at most. Switch one off first.', { reason: 'TOO_MANY_TILES', max: SIMPLE_MAX_TILES });
    const now = ctx.now();
    const values = {
      classId: cls.id,
      subjectId: context.subjectId,
      layout: next.layout,
      simpleJson: next.simple,
      fullJson: next.full,
      faces: next.faces,
      ownGoal: next.ownGoal,
      waysJson: next.ways,
      listen: next.listen,
      updatedAt: now,
      updatedBy: actorUserId(ctx.actor),
    };
    ctx.db
      .insert(studentPageSettings)
      .values(values)
      .onConflictDoUpdate({ target: [studentPageSettings.classId, studentPageSettings.subjectId], set: { ...values } })
      .run();
    const changed = (Object.keys(next) as (keyof StudentPageSettings)[]).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(before[k]));
    audit(ctx.db, ctx.actor, { action: 'student_page.settings', entity: 'class', entityId: cls.id, before: { subjectId: context.subjectId, ...pick(before, changed) }, after: { subjectId: context.subjectId, contextId: context.id, ...pick(next, changed) } }, now);
    const settings = settingsFor(ctx.db, cls, context.subjectId);
    return { settings, view: effectivePage(settings, availability), owned: ownedOf(ctx, contextIds, cls) };
  });
}

const pick = (s: StudentPageSettings, keys: readonly (keyof StudentPageSettings)[]) => Object.fromEntries(keys.map((k) => [k, s[k]]));
