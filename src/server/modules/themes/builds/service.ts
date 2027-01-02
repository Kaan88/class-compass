/** Theme builds (S61, THM-10). No request or provider error text is written to the audit log. */
import { and, desc, eq, inArray, isNull, lt, ne, notExists, notInArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import sharp from 'sharp';
import type { z } from 'zod';
import * as C from '../../../../shared/contracts/themeBuilds.ts';
import type { LookState } from '../../../../shared/contracts/themeLooks.ts';
import { changedLookPath, floatMove, lookChanges, LOOK_FIELDS, lookSettings, withLook, type LookHistory } from '../../../../shared/themePackage/customLook.ts';
import { proposedLook, revisedLook, type Edit } from './lookEdits.ts';
import { bundlePictures, PictureManifest, pictureFile } from '../../../../shared/themePackage/bundle.ts';
import type { PictureRef } from '../../../../shared/themePackage/bundle.ts';
import { PICTURE_SLOTS, SPRITE_SLOTS } from '../../../../shared/themePackage/slots.ts';
import { ThemePackage } from '../../../../shared/themePackage/schema.ts';
import { isThemeKey, themeLabelKey } from '../../../../shared/themes.ts';
import { tx, type Db } from '../../../db/client.ts';
import { aiConnections, themeBuildJobs, themeBuildPictures, themeBuilds, users } from '../../../db/schema.ts';
import { audit } from '../../../lib/audit.ts';
import { actorUserId, type AppDeps, type RequestContext } from '../../../lib/context.ts';
import { newId } from '../../../lib/crypto.ts';
import { translate } from '../../../lib/i18n.ts';
import { AppError, conflict, forbidden, invalid, notFound } from '../../../lib/errors.ts';
import { isGptImageModel } from '../../aiConnections/adapters/images.ts';
import { imageMimeOf, type ImageInput } from '../../aiConnections/adapters/types.ts';
import { AiCallError } from '../../aiConnections/http.ts';
import { generateImage } from '../../aiConnections/provider.ts';
import { assertMayGenerate, connectionSettings, mayHaveCharged, pictureAllowance, pictureReadiness, recordTokens, refundPictures, reservePictures } from '../../aiConnections/service.ts';
import { hashThemeAsset } from '../../files/themePicture.ts';
import { assetBytes, assetHashes, hasStoredThemePicture, revisionAssets } from '../assets.ts';
import { validateThemeBundle, type InspectedAsset } from '../bundle.ts';
import { builtinCopyOriginAt, currentThemeRevision, discardReturnedProposal, exportBundle, getTheme, isStored, proposalReview, saveBundleDraft, validOrThrow } from '../service.ts';
import { readBundleZip } from '../bundleZip.ts';
import { builtinCopyPackage, builtinPictureTexts, defaultPictureTexts, isLegacyBuiltinCopy } from './builtinCopies.ts';
import { buildPrompt, CutOffPicture, deriveStrip, finishPicture, PictureInputFault, refusedThumbnail, UnusablePicture, isWingedRequest, picturePalette, pictureRequest } from './pictures.ts';
import { promptGuard } from './privacy.ts';
import { pictureExists, readWorkPicture, removeBuildDir, removeOrphanPictures, removePicture, storedPicture, workDirs, writePicture } from './storage.ts';

type In<T extends { input: z.ZodType }> = z.infer<T['input']>;
type Build = typeof themeBuilds.$inferSelect;
type Picture = typeof themeBuildPictures.$inferSelect;
type Job = typeof themeBuildJobs.$inferSelect;
type Failure = NonNullable<Job['failure']>;
type Output = { id: string; bytes: Buffer; origin: NonNullable<Picture['origin']> };

const SCENE = 'scene.back';
const STRIP = 'scene.strip';
const WORKING = ['queued', 'making'] as const;
const KEEP_MS = 30 * 86_400_000;

export const PICTURES_AT_ONCE: number = 3;
const MAX_RATE_LIMIT_PUT_BACKS = 3;

// Provider calls may overlap. Only one source image is decoded/processed at a time, including uploads.
let pixelWork = Promise.resolve();
function onePictureAtATime<T>(work: () => Promise<T>): Promise<T> {
  const next = pixelWork.then(work);
  pixelWork = next.then(() => {}, () => {});
  return next;
}

const referencePicture = (picture: string) => C.needsIdleMascot(picture) ? 'mascot.idle' : picture === 'counter.filled' ? 'counter.empty' : null;
type PictureMaker = ReturnType<typeof assertMayGenerate>;
const canSendReference = ({ row, model }: PictureMaker) => row.modelsJson.some((m) => m.name === model && m.imageReference === true);
const identityOf = (row: PictureMaker['row']) => hashThemeAsset(Buffer.from(JSON.stringify([
  row.id, row.type, row.baseUrl, row.localNetwork, row.secretSetAt,
])));
export const makerTag = (maker: PictureMaker) => hashThemeAsset(Buffer.from(JSON.stringify([identityOf(maker.row), maker.model, canSendReference(maker)])));

function changedMaker(db: Db, job: Job, selected = connectionSettings(db)): boolean {
  if (!job.connectionId || selected.pictureConnectionId !== job.connectionId || selected.pictureModel !== job.model) return true;
  const row = db.select().from(aiConnections).where(eq(aiConnections.id, job.connectionId)).get();
  return !row || row.deletedAt !== null || identityOf(row) !== job.makerIdentity;
}

class BuildSendRefused extends Error {
  failure: Failure;
  constructor(failure: Failure) {
    super(failure);
    this.failure = failure;
  }
}

function plannedReference(ctx: AppDeps, id: string, picture: string, rows: Map<string, Picture>, queued: Map<string, number>, supportsReference: boolean) {
  const anchor = referencePicture(picture);
  if (!anchor) return {};
  const seq = queued.get(anchor);
  if (seq !== undefined && supportsReference) return { referenceSeq: seq };
  if (seq !== undefined && (picture === 'counter.filled' || C.isMascotPose(picture))) return { afterSeq: seq };
  if (!supportsReference) return {};
  const p = rows.get(anchor);
  return p?.origin === 'generated' && p.choice !== 'base' && p.choice !== 'none' &&
    p.sha && pictureExists(ctx.config, id, p.file) ? { referenceSha: p.sha } : {};
}

const hasReference = (plan: { referenceSeq?: number | null; referenceSha?: string | null }) => plan.referenceSeq != null || plan.referenceSha != null;
const referenceKey = (plan: { referenceSeq?: number | null; referenceSha?: string | null; afterSeq?: number | null }) =>
  plan.referenceSeq != null ? `job:${plan.referenceSeq}` : plan.afterSeq != null ? `after:${plan.afterSeq}` : plan.referenceSha ?? undefined;

export function buildActor(ctx: RequestContext, access: 'staff' | 'admin' = 'staff') {
  const id = actorUserId(ctx.actor);
  const user = ctx.user;
  if (!id || user?.id !== id || user.disabledAt !== null || (access === 'admin' && user.role !== 'admin')) throw forbidden();
  return user;
}

function accessBuild(ctx: RequestContext, id: string, access: 'staff' | 'admin' = 'staff'): Build {
  const user = buildActor(ctx);
  const row = load(ctx, id);
  if (user.role !== 'admin' && (row.ownerUserId !== user.id || access === 'admin')) throw notFound('Theme build');
  return row;
}

function editableBuild(ctx: RequestContext, id: string, access: 'staff' | 'admin' = 'staff') {
  const build = accessBuild(ctx, id, access);
  if (build.ownerUserId !== null && build.ownerUserId !== ctx.user?.id) throw forbidden();
  return build;
}

function buildOwnerName(db: Db, row: Build): string | null {
  return row.ownerUserId === null ? null : db.select({ name: users.displayName }).from(users).where(eq(users.id, row.ownerUserId)).get()?.name ?? null;
}

function load(ctx: Pick<AppDeps, 'db'>, id: string): Build {
  const row = ctx.db.select().from(themeBuilds).where(eq(themeBuilds.id, id)).get();
  if (!row) throw notFound('Theme build');
  return row;
}

function bump(ctx: Pick<AppDeps, 'db' | 'now'>, id: string, extra: Partial<Pick<Build, 'key' | 'packageJson' | 'textsJson' | 'savedRevision'>> = {}) {
  ctx.db.update(themeBuilds).set({ ...extra, version: sql`${themeBuilds.version} + 1`, updatedAt: ctx.now() }).where(eq(themeBuilds.id, id)).run();
}

const pictureWhere = (id: string, picture: string) => and(eq(themeBuildPictures.buildId, id), eq(themeBuildPictures.picture, picture));
const picturesOf = (db: Db, id: string) => new Map(db.select().from(themeBuildPictures).where(eq(themeBuildPictures.buildId, id)).all().map((p) => [p.picture, p]));
const usedPictures = (db: Db, id: string) => db.select({ n: sql<number>`count(*)` }).from(themeBuildJobs)
  .where(and(eq(themeBuildJobs.buildId, id), eq(themeBuildJobs.refunded, false), sql`${themeBuildJobs.reservedDay} is not null`)).get()!.n;
const ownPictureBytes = (ctx: AppDeps, id: string, picture: Picture | undefined) =>
  picture && picture.choice !== 'base' && picture.choice !== 'none' ? storedPicture(ctx.config, id, picture) : null;
const hasOwnIdle = (ctx: AppDeps, build: Build, idle: Picture | undefined) => Boolean(ownPictureBytes(ctx, build.id, idle));
const activeJobs = (db: Db, id: string) => db.select({ picture: themeBuildJobs.picture }).from(themeBuildJobs)
  .where(and(eq(themeBuildJobs.buildId, id), inArray(themeBuildJobs.state, WORKING))).all();

/** Automatic motion is tied to the exact accepted cutout, not the position of its slot. */
function hasAutomaticFlap(ctx: RequestContext, build: Build, id: string, p: { sha: string | null; origin: string | null }, savedSha?: string) {
  if (!p.sha || !id.startsWith('ambient.sprites.')) return false;
  const saved = C.savedPictureRef(build.packageJson.pictures, id);
  if (p.origin !== 'generated' && saved && 'file' in saved && saved.autoMove === 'flap' && build.savedRevision) {
    const sha = savedSha ?? revisionAssets(ctx.db, build.key, build.savedRevision).find(({ asset }) => asset.slot === C.savedPictureId(build.packageJson.pictures, id))?.asset.sha256;
    if (p.sha === sha) return true;
  }
  if (id !== 'ambient.sprites.1' || p.origin !== 'generated') return false;
  const prompt = ctx.db.select({ prompt: themeBuildJobs.prompt }).from(themeBuildJobs).where(and(
    eq(themeBuildJobs.buildId, build.id), eq(themeBuildJobs.picture, id), eq(themeBuildJobs.state, 'ready'),
  )).orderBy(desc(themeBuildJobs.seq)).get()?.prompt;
  return !!prompt && isWingedRequest(prompt);
}

const wasCutOff = (job: Job | undefined, uploadedAfterSeq: number) =>
  job?.failure === 'cutOff' && job.seq > uploadedAfterSeq;
const isRefusal = (job: Job | undefined, uploadedAfterSeq: number) =>
  job !== undefined && job.seq > uploadedAfterSeq &&
  (job.failure === 'cutOff' || job.failure === 'unusable' || job.failure === 'blocked');

function view(ctx: RequestContext, row: Build, withPrompts: boolean): Omit<C.ThemeBuild, 'bandColor'> {
  const { id, packageJson: pkg } = row;
  const texts = pictureTexts(row.textsJson);
  const look = { scheme: pkg.scheme ?? 'light' } as const;
  const pictures = picturesOf(ctx.db, id);
  const latest = new Map<string, { job: Job; attempts: number; lastPaid?: Job; previousPaid?: Job }>();
  let used = 0;
  for (const job of ctx.db.select().from(themeBuildJobs).where(and(eq(themeBuildJobs.buildId, id), ne(themeBuildJobs.state, 'skipped'))).orderBy(themeBuildJobs.seq).all()) {
    if (job.reservedDay && !job.refunded) used++;
    const previous = latest.get(job.picture);
    const paid = job.reservedDay !== null && !job.refunded;
    latest.set(job.picture, {
      ...previous, job, attempts: (previous?.attempts ?? 0) + Number(job.reservedDay !== null),
      ...(paid ? { lastPaid: job, ...(previous?.lastPaid ? { previousPaid: previous.lastPaid } : {}) } : {}),
    });
  }
  const ready = pictureReadiness(ctx);
  const canMake = ctx.user?.role === 'admin' ? row.ownerUserId === null : connectionSettings(ctx.db).teacherPicturesAllowed;
  const supportsReference = ready.ready && canSendReference(ready);
  const queued = new Map([...latest].flatMap(([id, { job }]) => job.state === 'making' || job.state === 'queued' ? [[id, job.seq] as const] : []));
  const slots: C.BuildPicture[] = C.BUILD_PICTURES.map((picture) => {
    const p = pictures.get(picture)!;
    const j = latest.get(picture);
    const exists = picture === 'mascot.idle' ? Boolean(storedPicture(ctx.config, id, p)) : pictureExists(ctx.config, id, p.file);
    let state: C.BuildPicture['state'] = exists ? 'ready' : 'empty';
    if (j?.job.state === 'queued' || j?.job.state === 'making') state = j.job.state;
    else if (p.choice !== 'base' && p.choice !== 'none' && j?.job.state === 'failed' && j.job.seq > p.uploadedAfterSeq && (!p.file || exists)) state = 'failed';
    const offered = C.pictureOffered(picture, look);
    const active = j && (state === 'queued' || state === 'making') ? j.job : null;
    const quotedReference = active ?? plannedReference(ctx, id, picture, pictures, queued, supportsReference);
    const reference = offered && referencePicture(picture) ? hasReference(quotedReference) ? 'sent' : 'missing' : null;
    let prompt: string | null = null;
    let withAnchor: C.BuildPicture['withAnchor'];
    if (withPrompts && offered && !C.DERIVED_PICTURES.includes(picture)) {
      const cutOff = wasCutOff(j?.lastPaid, p.uploadedAfterSeq);
      prompt = active?.prompt ?? buildPrompt(picture, pkg, texts, p.note, { cutOff, reference: reference !== 'missing' }).prompt;
      const anchor = referencePicture(picture);
      if (anchor && (supportsReference || picture === 'counter.filled' || C.isMascotPose(picture))) {
        withAnchor = { id: anchor, reference: supportsReference ? 'sent' : 'missing',
          prompt: buildPrompt(picture, pkg, texts, p.note, { cutOff, reference: supportsReference }).prompt };
      }
    }
    return {
      id: picture, state, choice: p.choice === 'none' ? 'none' : exists ? p.choice ?? 'own' : 'base',
      ...(p.choice === 'base' ? { baseChosen: true as const } : {}),
      sha: exists ? p.sha : null, origin: exists ? p.origin : null,
      ...(exists && p.choice !== 'base' && p.choice !== 'none' && hasAutomaticFlap(ctx, row, picture, p) ? { autoFlap: true as const } : {}),
      failure: state === 'failed' ? j?.job.failure ?? null : null,
      repeatedRefusal: state === 'failed' && j?.lastPaid === j?.job &&
        isRefusal(j?.lastPaid, p.uploadedAfterSeq) && isRefusal(j?.previousPaid, p.uploadedAfterSeq) || undefined,
      refusedFile: withPrompts && ctx.user?.role === 'admin' && state === 'failed' && pictureExists(ctx.config, id, p.refusedFile) ? p.refusedFile ?? undefined : undefined,
      note: p.note, prompt, reference, referenceKey: referenceKey(quotedReference), withAnchor, attempts: j?.attempts ?? 0,
    };
  });
  const idle = slots.find((p) => p.id === 'mascot.idle');
  const counted = slots.filter((p) => !C.DERIVED_PICTURES.includes(p.id) && C.pictureOffered(p.id, look) &&
    !C.pictureSettled(p) && !(row.textsJson.builtinSource && p.choice === 'base') &&
    !(C.pictureSettled(idle) && C.poseNeedsOwnIdle(p.id, C.usesOwnPicture(idle))));
  return {
    id, key: row.key, name: pkg.name, version: row.version, createdAt: row.createdAt, updatedAt: row.updatedAt, savedRevision: row.savedRevision,
    ...(row.textsJson.builtinSource ? { builtinCopy: true as const,
      ...(slots.every((p) => p.choice === 'base') ? { keepsBuiltinPictures: true as const } : {}) } : {}),
    ready: counted.filter((p) => p.sha !== null).length,
    working: slots.filter((p) => p.state === 'queued' || p.state === 'making').length,
    total: counted.length, package: pkg, texts: C.BuildTexts.parse(texts), pictures: slots, used,
    ...(row.textsJson.builtinSource && row.textsJson.lookHistory ? {
      copyMotion: { original: row.textsJson.lookHistory.original.ambient ?? null, pins: row.textsJson.lookHistory.locked.filter((pin) => pin.startsWith('ambient.')) },
    } : {}),
    limit: connectionSettings(ctx.db).pictureBuildLimit, left: pictureAllowance(ctx, used, true),
    maker: ready.ready && canMake ? makerTag(ready) : null,
    lookNeedsSave: row.textsJson.lookHistory?.byHand === true,
  };
}

/** The build's name for the Assistant's card (a card never shows ids). */
export const themeBuildName = (db: Db, id: string) =>
  db.select({ pkg: themeBuilds.packageJson }).from(themeBuilds).where(eq(themeBuilds.id, id)).get()?.pkg.name;

export function listThemeBuilds(ctx: RequestContext, guided: ReadonlySet<string>) {
  buildActor(ctx, 'admin');
  const readiness = pictureReadiness(ctx);
  const builds = ctx.db.select().from(themeBuilds).orderBy(desc(themeBuilds.updatedAt), themeBuilds.id).all().map((row) => {
    const { id, key, name, version, ready, working, total, savedRevision, createdAt, updatedAt, used, builtinCopy, keepsBuiltinPictures } = view(ctx, row, false);
    return { id, key, name, version, ready, working, total, savedRevision, createdAt, updatedAt, used, builtinCopy, keepsBuiltinPictures, ...(row.savedRevision === null && guided.has(id) ? { guided: true as const } : {}), ownerName: buildOwnerName(ctx.db, row), ...(row.ownerUserId ? { teacherOwned: true as const } : {}) };
  });
  return { builds, notReady: readiness.ready ? null : readiness.reason };
}

export async function getThemeBuild(ctx: RequestContext, { id }: In<typeof C.getThemeBuild>): Promise<C.ThemeBuild> {
  const row = accessBuild(ctx, id);
  const build = view(ctx, row, ctx.user?.role === 'admin');
  const band = storedPicture(ctx.config, id, picturesOf(ctx.db, id).get('topBand')!);
  const current = currentThemeRevision(ctx.db, build.key);
  return { ...build, ...(ctx.user?.role === 'admin' ? { ownerName: buildOwnerName(ctx.db, row), ...(row.ownerUserId ? { teacherOwned: true as const, teacherReview: proposalReview(ctx.db, row.key, row.savedRevision).state } : {}) } : {}), ...(current !== undefined && current !== build.savedRevision ? { olderThanDraft: true as const } : {}),
    bandColor: band ? await bandGround(band) : null };
}


export function hasOwnedThemeBuild(db: Db, userId: string): boolean {
  return Boolean(db.select({ id: themeBuilds.id }).from(themeBuilds).where(eq(themeBuilds.ownerUserId, userId)).get());
}

export function listTeacherThemeBuilds(ctx: RequestContext) {
  const user = buildActor(ctx);
  const builds = ctx.db.select().from(themeBuilds).where(eq(themeBuilds.ownerUserId, user.id))
    .orderBy(desc(themeBuilds.updatedAt), themeBuilds.id).all()
    .map((row) => {
      const build = view(ctx, row, false);
      const { mascotDone, other } = C.guidedPictures(build.pictures, { scheme: row.packageJson.scheme ?? 'light' });
      return C.TeacherBuildSummary.parse({ ...build, review: proposalReview(ctx.db, row.key, row.savedRevision),
        ...(row.savedRevision === null && (build.builtinCopy || mascotDone && !other.length) && !build.working ? { readyToSend: true } : {}) });
    });
  return { builds, picturesAllowed: connectionSettings(ctx.db).teacherPicturesAllowed };
}

export function themeLook(pkg: ThemePackage): z.infer<typeof C.ThemeLook> {
  return { palette: [pkg.colors.accent, pkg.colors['accent-soft'], pkg.colors.surface, pkg.colors.text],
    sample: { bg: pkg.colors.bg, surface: pkg.colors.surface, text: pkg.colors.text, bar: pkg.colors['accent-soft'],
      button: pkg.colors.accent, buttonText: pkg.colors['accent-text'], border: pkg.colors['border-strong'] },
    letters: pkg.typography, frame: pkg.outline ?? null, sounds: pkg.sounds, scheme: pkg.scheme ?? 'light' };
}

export function getTeacherThemeBuild(ctx: RequestContext, { id }: In<typeof C.teacherBuild>) {
  const row = accessBuild(ctx, id);
  const review = proposalReview(ctx.db, row.key, row.savedRevision);
  const settled = review.state === 'waiting' || review.state === 'published';
  return C.TeacherBuild.parse({ ...view(ctx, row, true), look: themeLook(row.packageJson), review,
    ...(settled && row.savedRevision !== null ? { savedOwnMascot: Boolean(assetHashes(ctx.db, row.key, row.savedRevision)['mascot.idle']) } : {}) });
}

/** What the Assistant's guided flow needs to know about a build's rows (these tables have one owner). */
export const buildIdOfKey = (db: Db, key: string) => db.select({ id: themeBuilds.id }).from(themeBuilds).where(eq(themeBuilds.key, key)).get()?.id;
export const buildIdOfOperation = (db: Db, opId: string) =>
  db.select({ id: themeBuildJobs.buildId }).from(themeBuildJobs).where(eq(themeBuildJobs.opId, opId)).get()?.id;
export const buildSaveState = (db: Db, id: string) =>
  db.select({ key: themeBuilds.key, version: themeBuilds.version, savedRevision: themeBuilds.savedRevision }).from(themeBuilds).where(eq(themeBuilds.id, id)).get();
/** Pictures a person set to "No picture" or to the base's. The view's 'base' also means "no own file yet". */
export const decidedPictures = (db: Db, id: string) => new Set(
  [...picturesOf(db, id).values()].filter((p) => p.choice === 'none' || p.choice === 'base').map((p) => p.picture));
/** Failed jobs, newest first. */
export const failedBuildJobs = (db: Db, id: string) => db.select({
  picture: themeBuildJobs.picture, failure: themeBuildJobs.failure, reservedDay: themeBuildJobs.reservedDay, refunded: themeBuildJobs.refunded,
}).from(themeBuildJobs).where(and(eq(themeBuildJobs.buildId, id), eq(themeBuildJobs.state, 'failed'))).orderBy(desc(themeBuildJobs.seq)).all();

export function assertFreeKey(db: Db, key: string) {
  if (isThemeKey(key) || isStored(db, key) || db.select({ id: themeBuilds.id }).from(themeBuilds).where(eq(themeBuilds.key, key)).get()) {
    throw conflict('A theme or build with this key exists', { reason: 'THEME_KEY_TAKEN' });
  }
}

/** Stable key for a new theme, including a build whose original key was imported meanwhile. */
export function freeThemeKey(db: Db, stem: string) {
  for (let n = 1; n <= 1000; n++) {
    const key = n === 1 ? stem : `${stem.slice(0, 25).replace(/-$/u, '')}-${n}`;
    try { assertFreeKey(db, key); return key; } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'CONFLICT') throw error;
    }
  }
  throw conflict('Choose a different theme name', { reason: 'THEME_KEY_TAKEN' });
}

function logChange(ctx: RequestContext, id: string, action: string, after?: Record<string, unknown>) {
  audit(ctx.db, ctx.actor, { action: `themeBuild.${action}`, entity: 'theme_build', entityId: id, after }, ctx.now());
}

export function createThemeBuild(ctx: RequestContext, input: In<typeof C.createThemeBuild>) {
  buildActor(ctx, 'admin');
  const pkg = validOrThrow(input.source).pkg;
  const id = tx(ctx.db, () => insertThemeBuild(ctx, pkg, input.texts));
  return getThemeBuild(ctx, { id });
}

/** Account-scoped replay for as long as the working copy exists, without a job or reservation row. */
export function copyBuiltinTheme(ctx: RequestContext, { key: base, opId }: In<typeof C.copyBuiltinTheme>) {
  const user = buildActor(ctx);
  const hash = hashThemeAsset(Buffer.from(JSON.stringify(['builtin-theme-copy', user.id, opId.toLowerCase()])));
  // Version 8 keeps these ids apart from ordinary generated UUIDs and works with the picture store.
  const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  return tx(ctx.db, () => {
    const existing = ctx.db.select().from(themeBuilds).where(eq(themeBuilds.id, id)).get();
    if (existing) {
      accessBuild(ctx, id);
      if (existing.textsJson.builtinSource !== base) throw conflict('This operation id has already been used');
      return { id };
    }
    // The checked-in recolours used by the AI tools; never the downloadable ZIP with its own files.
    const key = freeThemeKey(ctx.db, `${base}-copy`);
    const { pkg } = validOrThrow(JSON.stringify(builtinCopyPackage(base, key)));
    insertThemeBuild(ctx, pkg, builtinPictureTexts(base), id, { original: lookSettings(pkg), locked: [] }, base);
    return { id };
  });
}

/** Insert a validated package, in the caller's transaction. The guided forms share this with imports. */
export function insertThemeBuild(ctx: RequestContext, pkg: ThemePackage, texts: C.BuildTexts, id = newId(), lookHistory?: LookHistory, builtinSource?: ThemePackage['base']) {
  const user = buildActor(ctx);
  promptGuard(ctx.db)(guardedPictureWords({ ...texts, builtinSource }));
  assertFreeKey(ctx.db, pkg.key);
  const now = ctx.now();
  ctx.db.insert(themeBuilds).values({ id, key: pkg.key, packageJson: pkg,
    textsJson: { ...texts, ...(lookHistory ? { lookHistory } : {}), ...(builtinSource ? { builtinSource } : {}) },
    ownerUserId: user.role === 'teacher' ? user.id : null, createdAt: now, updatedAt: now }).run();
  ctx.db.insert(themeBuildPictures).values(C.BUILD_PICTURES.map((picture) => ({ buildId: id, picture, choice: builtinSource ? 'base' as const : null }))).run();
  logChange(ctx, id, 'create');
  return id;
}

/** Restore an exact current revision; its pictures are never eligible to go to a provider. */
export function resumeThemeBuild(ctx: RequestContext, input: In<typeof C.resumeThemeBuild>) {
  buildActor(ctx, 'admin');
  if (isThemeKey(input.key)) throw notFound('Theme');
  const selected = getTheme(ctx, { key: input.key });
  if (selected.selectedRevision !== input.revision) {
    throw conflict('Reload the theme before changing it', { reason: 'THEME_REVISION_CHANGED' });
  }
  const existing = ctx.db.select().from(themeBuilds).where(eq(themeBuilds.key, input.key)).get();
  if (existing) {
    editableBuild(ctx, existing.id, 'admin');
    return getThemeBuild(ctx, existing);
  }
  const { assetHashes: _hashes, revision: _revision, ...manifest } = selected.package as Record<string, unknown>;
  const parsed = ThemePackage.safeParse(manifest);
  const owned = parsed.success ? bundlePictures(parsed.data.pictures) : [];
  if (!parsed.success && input.lookOnly) throw invalid('This older theme cannot be changed here', { reason: 'BUILD_OLDER_THEME' });
  if (!parsed.success) throw invalid('This theme has no saved pictures to restore', { reason: 'BUILD_NO_SAVED_PICTURES' });
  const pkg = parsed.data;
  const origin = builtinCopyOriginAt(ctx.db, pkg.key, input.revision);
  const copy = origin ?? (isLegacyBuiltinCopy(pkg)
    ? { source: pkg.base, original: lookSettings(builtinCopyPackage(pkg.base, pkg.key)) } : undefined);
  if (!owned.length && !input.lookOnly && !copy) throw invalid('This theme has no saved pictures to restore', { reason: 'BUILD_NO_SAVED_PICTURES' });
  const contents = assetBytes(ctx, input.key, input.revision);
  const id = newId(), now = ctx.now();
  try {
    const pictures = new Map(owned.map(({ id: picture, slot, file: name, ref }) => {
      const bytes = contents.get(name);
      if (!bytes) throw notFound('Theme picture');
      const file = newId();
      writePicture(ctx.config, id, file, bytes);
      return [ref.spriteIndex === undefined ? picture : `${slot}.${ref.spriteIndex}`, { file, sha: hashThemeAsset(bytes), origin: 'uploaded' as const }];
    }));
    tx(ctx.db, () => {
      const texts = copy ? { ...builtinPictureTexts(copy.source), builtinSource: copy.source,
        lookHistory: { original: copy.original, locked: origin?.motion?.pins ?? [] } } : defaultPictureTexts;
      const refs = pkg.pictures?.['ambient.sprites'];
      let ambient = origin?.motion ? origin.motion.ambient : pkg.ambient;
      if (!origin?.motion && ambient?.moves && Array.isArray(refs) && refs.some((ref: PictureRef) => ref.spriteIndex !== undefined)) {
        const savedMoves = ambient.moves;
        const moves: NonNullable<typeof ambient.moves> = [];
        refs.forEach((ref: PictureRef, i) => {
          const move = savedMoves[i];
          if (move === undefined) return;
          const index = ref.spriteIndex ?? i;
          while (moves.length <= index) moves.push('automatic');
          moves[index] = move;
        });
        ambient = { ...ambient, moves };
      }
      const workingPackage = ambient === pkg.ambient ? pkg : { ...pkg, ambient };
      ctx.db.insert(themeBuilds).values({ id, key: pkg.key, packageJson: workingPackage, textsJson: texts, savedRevision: input.revision, createdAt: now, updatedAt: now }).run();
      ctx.db.insert(themeBuildPictures).values(C.BUILD_PICTURES.map((picture) => ({
        buildId: id, picture, choice: pkg.pictures ? C.savedPictureChoice(C.savedPictureRef(pkg.pictures, picture)) : copy ? 'base' : null, ...pictures.get(picture),
      }))).run();
      logChange(ctx, id, 'resume', { revision: input.revision });
    });
  } catch (error) {
    removeBuildDir(ctx.config, id);
    throw error;
  }
  return getThemeBuild(ctx, { id });
}

type PictureTexts = C.BuildTexts & Pick<Build['textsJson'], 'builtinSource'>;
const pictureTextFields = ['mascot', 'scene', 'style'] as const;
/** Upgrade the original generic directions on existing, unedited working copies. */
const pictureTexts = (texts: PictureTexts) => texts.builtinSource && sameTexts(texts, defaultPictureTexts)
  ? builtinPictureTexts(texts.builtinSource) : texts;
/** Only exact, checked-in directions are exempt. Notes and changed words still pass every privacy check. */
const guardedPictureWords = (stored: PictureTexts) => {
  const texts = pictureTexts(stored);
  return pictureTextFields.map((field) => stored.builtinSource && texts[field] === builtinPictureTexts(stored.builtinSource)[field] ? '' : texts[field]);
};
const sameTexts = (a: C.BuildTexts, b: C.BuildTexts) => a.mascot === b.mascot && a.scene === b.scene && a.style === b.style;

function builtinLabels(texts: Build['textsJson']) {
  if (!texts.builtinSource || !texts.lookHistory) return undefined;
  const key = themeLabelKey(texts.builtinSource);
  return { original: texts.lookHistory.original, name: { en: translate('en', key), tr: translate('tr', key) } };
}

const waiting = (ctx: RequestContext, row: Build) =>
  row.ownerUserId !== null && proposalReview(ctx.db, row.key, row.savedRevision).state === 'waiting';

export function buildLook(ctx: RequestContext, { id }: { id: string }): z.infer<typeof LookState> {
  const row = accessBuild(ctx, id);
  const pkg = row.packageJson;
  const pictures = picturesOf(ctx.db, id);
  const history = row.textsJson.lookHistory;
  const lastReady = new Map(ctx.db.select().from(themeBuildJobs)
    .where(and(eq(themeBuildJobs.buildId, id), eq(themeBuildJobs.state, 'ready'))).orderBy(themeBuildJobs.seq).all()
    .map((job) => [job.picture, job]));
  const stalePictures = C.BUILD_PICTURES.filter((id) => {
    const slot = id === STRIP ? SCENE : id;
    const picture = pictures.get(slot);
    const job = lastReady.get(slot);
    if (!picture?.sha || !pictures.get(id)?.sha || picture.origin !== 'generated' || !job?.prompt || job.seq <= picture.uploadedAfterSeq) return false;
    if (id === STRIP && pictures.get(id)?.origin !== 'derived') return false;
    const previous = picturePalette(job.prompt);
    return previous !== undefined && previous !== picturePalette(buildPrompt(slot, pkg, row.textsJson, '', { reference: false }).prompt);
  });
  const darkSwitchCancelsTexture = pkg.scheme !== 'dark' && !!ctx.db.select({ seq: themeBuildJobs.seq }).from(themeBuildJobs)
    .where(and(eq(themeBuildJobs.buildId, id), eq(themeBuildJobs.picture, 'texture'), eq(themeBuildJobs.state, 'queued'))).get();
  return { id, version: history?.version ?? 1, look: lookSettings(pkg), original: history?.original ?? null, previous: history?.previous ?? null,
    editable: (row.ownerUserId === null || row.ownerUserId === ctx.user?.id) && !waiting(ctx, row),
    pins: history?.locked ?? [], locked: history?.locked ?? [], stalePictures, darkSwitchCancelsTexture };
}

export function changeBuildLook(ctx: RequestContext, input: { id: string; version: number; edit: Edit }, manual = true) {
  tx(ctx.db, () => {
    const row = editableBuild(ctx, input.id);
    if ((row.textsJson.lookHistory?.version ?? 1) !== input.version) throw conflict('Reload the build before changing its look', { reason: 'THEME_LOOK_CHANGED' });
    if (waiting(ctx, row)) throw conflict('Wait for the review before changing the look', { reason: 'THEME_LOOK_WAITING' });
    const { next, history } = revisedLook(ctx.db, lookSettings(row.packageJson), row.textsJson.lookHistory, input.edit, manual, undefined, builtinLabels(row.textsJson));
    if (!history) return;
    bump(ctx, row.id, { packageJson: withLook(row.packageJson, next), textsJson: { ...row.textsJson, lookHistory: { ...history, dirty: true, byHand: true } } });
    logChange(ctx, row.id, 'look');
  });
  return buildLook(ctx, input);
}

export async function updateThemeBuild(ctx: RequestContext, input: In<typeof C.updateThemeBuild>) {
  let keptPins: string[] | undefined, changed: string[] | undefined, releasedPins: string[] | undefined;
  tx(ctx.db, () => {
    const row = editableBuild(ctx, input.id, 'admin');
    const currentTexts = pictureTexts(row.textsJson);
    if (input.texts && input.was && !sameTexts(currentTexts, input.was)) {
      throw conflict('Reload the build before changing its texts', { reason: 'BUILD_TEXTS_CHANGED' });
    }
    let texts = { ...row.textsJson, ...(input.texts ? { ...currentTexts, ...input.texts } : {}) };
    if (input.texts) promptGuard(ctx.db)(guardedPictureWords(texts));
    const stored = row.packageJson;
    let pkg = input.source === undefined ? stored : {
      ...validOrThrow(input.source).pkg, ...(stored.pictures ? { pictures: stored.pictures,
        ...(stored.bandColor ? { bandColor: stored.bandColor } : {}), ...(stored.sceneEdges ? { sceneEdges: stored.sceneEdges } : {}) } : {}),
    };
    const editsAppearance = input.appearance !== undefined || input.removeAppearance !== undefined;
    if (editsAppearance || input.source !== undefined) {
      const version = texts.lookHistory?.version ?? 1;
      if (input.lookVersion !== undefined ? input.lookVersion !== version : editsAppearance && input.version !== row.version) {
        throw conflict('Reload the build before changing its look', { reason: 'THEME_LOOK_CHANGED' });
      }
      if (waiting(ctx, row)) throw conflict('Wait for the review before changing the look', { reason: 'THEME_LOOK_WAITING' });
      const before = lookSettings(stored);
      let look = lookSettings(pkg);
      if (editsAppearance) {
        const patch = { ...input.appearance, ...Object.fromEntries((input.removeAppearance ?? []).map((key) => [key, undefined])) };
        const result = proposedLook(before, patch, LOOK_FIELDS, texts.lookHistory?.locked ?? [], true);
        if (result.blockingPins.length) throw conflict('Hand-set values prevent this look', { reason: 'THEME_LOOK_BLOCKED_PINS', pins: result.blockingPins });
        if (!result.proposed.success) throw invalid('The look does not pass the theme rules', { reason: 'THEME_LOOK_INVALID' });
        keptPins = result.keptPins;
        look = result.proposed.data;
        pkg = withLook(stored, look);
      }
      const { next, history } = revisedLook(ctx.db, before, texts.lookHistory, { kind: 'set', look }, false, undefined, builtinLabels(texts));
      look = next;
      pkg = withLook(pkg, look);
      changed = lookChanges(before, look);
      if (history) {
        if (!editsAppearance && input.source !== undefined) {
          // A deliberate whole-package replacement only releases pins whose values it overwrote.
          const released = history.locked.filter((pin) => changedLookPath(before, look, pin));
          history.locked = history.locked.filter((pin) => !released.includes(pin));
          releasedPins = released;
        }
        texts = { ...texts, lookHistory: { ...history, dirty: true } };
        logChange(ctx, row.id, 'look');
      }
      if (!history && editsAppearance && sameTexts(row.textsJson, texts) && input.source === undefined) return;
    }
    if (pkg.key !== row.key) assertFreeKey(ctx.db, pkg.key);
    bump(ctx, row.id, { packageJson: pkg, key: pkg.key, textsJson: texts, savedRevision: pkg.key === row.key ? row.savedRevision : null });
    if (!sameTexts(row.textsJson, texts)) logChange(ctx, row.id, 'texts');
  });
  return { ...await getThemeBuild(ctx, input), keptPins, changed, releasedPins };
}

export function updateBuildPicture(ctx: RequestContext, input: In<typeof C.updateBuildPicture>) {
  editableBuild(ctx, input.id);
  if (input.note !== undefined) promptGuard(ctx.db)([input.note], true);
  tx(ctx.db, () => {
    if (input.choice === undefined && input.note === undefined) return;
    const where = pictureWhere(input.id, input.picture);
    const previous = ctx.db.select().from(themeBuildPictures).where(where).get()!;
    if (input.note !== undefined && input.was !== undefined && input.was !== previous.note && input.note !== previous.note) {
      throw conflict('Reload the picture before changing its extra words', { reason: 'BUILD_NOTE_CHANGED' });
    }
    if ((input.note === undefined || input.note === previous.note) && (input.choice === undefined || input.choice === previous.choice)) return;
    ctx.db.update(themeBuildPictures).set({ note: input.note, choice: input.choice }).where(where).run();
    bump(ctx, input.id);
    if (input.note !== undefined && input.note !== previous.note) logChange(ctx, input.id, 'note', { picture: input.picture });
    if (input.choice !== undefined && input.choice !== previous.choice) logChange(ctx, input.id, 'choice', { picture: input.picture, choice: input.choice });
  });
  return getThemeBuild(ctx, input);
}

const runners = new WeakMap<Db, { wake: () => void; noRetry: Set<number> }>();

export function makeBuildPictures(ctx: RequestContext, input: In<typeof C.makeBuildPictures>) {
  queueBuildPictures(ctx, input);
  return getThemeBuild(ctx, input);
}

export function queueBuildPictures(ctx: RequestContext, input: In<typeof C.makeBuildPictures>) {
  const user = buildActor(ctx);
  const requestedBy = user.id;
  const requested = [...new Set(input.pictures)];
  const discarded: string[] = [];
  tx(ctx.db, () => {
    const build = editableBuild(ctx, input.id);
    if (user.role === 'teacher') assertMayGenerate(ctx);
    const repeated = ctx.db.select({ buildId: themeBuildJobs.buildId }).from(themeBuildJobs).where(eq(themeBuildJobs.opId, input.opId)).get();
    if (repeated?.buildId === build.id) return;
    if (repeated) throw conflict('This operation id has already been used');
    if (input.version !== build.version) throw conflict('Reload the build before making pictures', { reason: 'BUILD_CHANGED' });
    const ready = pictureReadiness(ctx);
    if (!ready.ready || input.maker !== makerTag(ready)) {
      throw conflict('Review the picture connection before making pictures', { reason: 'BUILD_MAKER_CHANGED' });
    }
    if (requested.some((p) => C.DERIVED_PICTURES.includes(p))) throw invalid('This picture is cut from the scene', { reason: 'BUILD_PICTURE_DERIVED' });
    if (requested.some((p) => !C.pictureOffered(p, { scheme: build.packageJson.scheme ?? 'light' }))) throw invalid('This picture is not offered for this theme', { reason: 'BUILD_PICTURE_NOT_OFFERED' });
    const active = new Map(ctx.db.select().from(themeBuildJobs).where(and(eq(themeBuildJobs.buildId, build.id),
      inArray(themeBuildJobs.state, WORKING))).all().map((job) => [job.picture, job.seq]));
    const pictures = picturesOf(ctx.db, build.id);
    const makesIdle = requested.includes('mascot.idle') && !active.has('mascot.idle');
    if (!makesIdle && requested.some(C.isMascotPose) && !hasOwnIdle(ctx, build, pictures.get('mascot.idle'))) {
      throw invalid('Make a resting mascot before changing its pose', { reason: 'BUILD_PICTURE_NOT_OFFERED' });
    }
    const guard = promptGuard(ctx.db);
    const words = guardedPictureWords(build.textsJson);
    guard(words);
    const queued = requested.filter((p) => !active.has(p));
    const available = C.picturesAvailable(pictureAllowance(ctx, usedPictures(ctx.db, build.id)));
    if (queued.length > available) throw conflict('Review the new picture allowance before making pictures', { reason: 'BUILD_LIMIT_CHANGED', available });
    const supportsReference = canSendReference(ready);
    // Insert anchors before their dependents even when the request listed them last.
    const ordered = [...new Set(requested.flatMap((picture) => {
      const anchor = referencePicture(picture);
      return anchor && requested.includes(anchor) ? [anchor, picture] : [picture];
    }))];
    for (const [i, picture] of ordered.entries()) {
      const common = { buildId: build.id, picture, requestedBy, requestId: input.opId, opId: i === 0 ? input.opId : null };
      if (active.has(picture)) {
        ctx.db.insert(themeBuildJobs).values({ ...common, state: 'skipped' }).run();
        continue;
      }
      const { note: storedNote, uploadedAfterSeq } = pictures.get(picture)!;
      const note = C.pictureTakesExtraWords(picture) ? storedNote : undefined;
      if (note !== undefined) guard([note], true);
      const latestPaid = ctx.db.select().from(themeBuildJobs).where(and(
        eq(themeBuildJobs.buildId, build.id), eq(themeBuildJobs.picture, picture),
        eq(themeBuildJobs.refunded, false), sql`${themeBuildJobs.reservedDay} is not null`,
      )).orderBy(desc(themeBuildJobs.seq)).get();
      const reference = plannedReference(ctx, build.id, picture, pictures, active, supportsReference);
      const options = { reference: hasReference(reference), cutOff: wasCutOff(latestPaid, uploadedAfterSeq) };
      const { prompt } = buildPrompt(picture, build.packageJson, pictureTexts(build.textsJson), note ?? '', options);
      // The same filtering without the app's own directions: a copy's shipped words are sent but not checked.
      const { words: composedWords } = buildPrompt(picture, build.packageJson, { mascot: words[0]!, scene: words[1]!, style: words[2]! }, note ?? '', options);
      guard(composedWords);
      const { seq } = ctx.db.insert(themeBuildJobs).values({
        ...common, ...reference, state: 'queued', prompt, promptWords: [...words, ...(note === undefined ? [] : [note]), ...composedWords], connectionId: ready.row.id, model: ready.model, makerIdentity: identityOf(ready.row),
      }).returning({ seq: themeBuildJobs.seq }).get();
      active.set(picture, seq);
      const { refusedFile } = pictures.get(picture)!;
      if (refusedFile) discarded.push(refusedFile);
      ctx.db.update(themeBuildPictures).set({ choice: null, refusedFile: null }).where(pictureWhere(build.id, picture)).run();
    }
    bump(ctx, build.id);
    logChange(ctx, build.id, 'make', { count: queued.length, pictures: queued });
  });
  for (const file of discarded) discardWorkPicture(ctx, input.id, file);
  runners.get(ctx.db)?.wake();
}

function cancelQueued(db: Db, id: string, requestId?: string, failure: Failure = 'cancelled') {
  const scope = and(eq(themeBuildJobs.buildId, id), requestId === undefined ? undefined : eq(themeBuildJobs.requestId, requestId));
  const changes = db.update(themeBuildJobs).set({ state: 'failed', failure })
    .where(and(scope, eq(themeBuildJobs.state, 'queued'))).run().changes;
  // Let calls in flight settle, but never send them again. Restart recovery fails them anyway.
  const noRetry = runners.get(db)?.noRetry;
  if (noRetry) {
    const making = db.select({ seq: themeBuildJobs.seq }).from(themeBuildJobs).where(and(scope, eq(themeBuildJobs.state, 'making'))).all();
    for (const { seq } of making) noRetry.add(seq);
  }
  return changes;
}

/** In the same write that turns off teacher pictures. */
export function stopTeacherPictureJobs(db: Db, now: number) {
  const teachers = db.select({ id: users.id }).from(users).where(eq(users.role, 'teacher'));
  const scope = inArray(themeBuildJobs.requestedBy, teachers);
  const waiting = db.update(themeBuildJobs).set({ state: 'failed', failure: 'notReady' })
    .where(and(scope, eq(themeBuildJobs.state, 'queued'))).returning({ id: themeBuildJobs.buildId }).all();
  // A provider may be resolving its connection but not have sent the request yet. Mark even those
  // reservations so that re-enabling the switch cannot revive a send. Already sent requests settle normally.
  const making = db.update(themeBuildJobs).set({ failure: 'notReady' })
    .where(and(scope, eq(themeBuildJobs.state, 'making'))).returning({ id: themeBuildJobs.buildId }).all();
  for (const id of new Set([...waiting, ...making].map((row) => row.id))) {
    db.update(themeBuilds).set({ version: sql`${themeBuilds.version} + 1`, updatedAt: now }).where(eq(themeBuilds.id, id)).run();
  }
}

export function cancelBuildPictures(ctx: RequestContext, input: In<typeof C.cancelBuildPictures>) {
  editableBuild(ctx, input.id);
  tx(ctx.db, () => { if (cancelQueued(ctx.db, input.id)) bump(ctx, input.id); });
  return getThemeBuild(ctx, input);
}

function finish(ctx: AppDeps, id: string, picture: string, source: Buffer, origin: 'generated' | 'uploaded'): Promise<Output[]> {
  return onePictureAtATime(async () => {
    const bytes = await finishPicture(picture, source);
    const output: Output[] = [{ id: picture, bytes, origin }];
    if (picture === SCENE) {
      const strip = ctx.db.select().from(themeBuildPictures).where(pictureWhere(id, STRIP)).get();
      if (strip && !(strip.origin === 'uploaded' && pictureExists(ctx.config, id, strip.file))) {
        output.push({ id: STRIP, bytes: await deriveStrip(bytes), origin: 'derived' });
      }
    }
    return output;
  });
}

function discardWorkPicture(ctx: AppDeps, id: string, file: string) {
  try { removePicture(ctx.config, id, file); } catch { /* sweep retries orphan files */ }
}

/** Link all replacement files (including a derived strip) in the same transaction as the job/audit. */
function putPictures(ctx: AppDeps, id: string, output: Output[], commit: () => void) {
  const existing = picturesOf(ctx.db, id);
  const writes = output.filter((p) => p.origin !== 'derived' || existing.get(p.id)?.origin !== 'uploaded' ||
    !pictureExists(ctx.config, id, existing.get(p.id)!.file)).map((p) => ({ ...p, file: newId() }));
  const remove = (file: string) => discardWorkPicture(ctx, id, file);
  try {
    for (const p of writes) writePicture(ctx.config, id, p.file, p.bytes);
    tx(ctx.db, () => {
      for (const p of writes) {
        // An upload supersedes the last failure in the view, not the durable job outcome.
        const uploadedAfterSeq = p.origin === 'uploaded' ? ctx.db.select({ seq: themeBuildJobs.seq }).from(themeBuildJobs)
          .where(and(eq(themeBuildJobs.buildId, id), eq(themeBuildJobs.picture, p.id))).orderBy(desc(themeBuildJobs.seq)).get()?.seq ?? 0 : undefined;
        ctx.db.update(themeBuildPictures).set({
          file: p.file, sha: hashThemeAsset(p.bytes), origin: p.origin, uploadedAfterSeq, refusedFile: null, choice: p.origin === 'uploaded' ? null : undefined,
        }).where(pictureWhere(id, p.id)).run();
      }
      commit();
      bump(ctx, id);
    });
  } catch (error) {
    for (const p of writes) remove(p.file);
    throw error;
  }
  for (const p of writes) {
    const old = existing.get(p.id);
    if (old?.file) remove(old.file);
    if (old?.refusedFile) remove(old.refusedFile);
  }
}

export async function uploadBuildPicture(ctx: RequestContext, input: In<typeof C.uploadBuildPicture>, source: Buffer) {
  editableBuild(ctx, input.id, 'admin');
  const assertNotBusy = () => {
    if (activeJobs(ctx.db, input.id).some(({ picture }) => picture === input.picture)) throw conflict('Wait for the picture job to finish', { reason: 'BUILD_PICTURE_BUSY' });
  };
  assertNotBusy();
  let output: Output[];
  try {
    if (!imageMimeOf(source)) throw new PictureInputFault('BUILD_PICTURE_FORMAT');
    output = await finish(ctx, input.id, input.picture, source, 'uploaded');
  } catch (error) {
    if (!(error instanceof UnusablePicture)) throw error;
    const reason = error instanceof PictureInputFault ? error.reason : error instanceof CutOffPicture ? 'BUILD_PICTURE_CUT_OFF' : 'BUILD_PICTURE_UNUSABLE';
    throw invalid('The file cannot become this picture', { reason });
  }
  editableBuild(ctx, input.id, 'admin');
  assertNotBusy();
  putPictures(ctx, input.id, output, () => logChange(ctx, input.id, 'upload', { picture: input.picture, rights: input.rights }));
  return getThemeBuild(ctx, input);
}

export function readBuildPicture(ctx: RequestContext, input: In<typeof C.themeBuildPicture>) {
  accessBuild(ctx, input.id);
  const p = ctx.db.select().from(themeBuildPictures).where(pictureWhere(input.id, input.picture)).get();
  const bytes = p && p.sha === input.sha ? storedPicture(ctx.config, input.id, p) : null;
  if (!bytes) throw notFound('Theme picture');
  return bytes;
}

/** The Assistant's only reader for working pictures. Never follow a saved asset or refused thumbnail. */
export function readBuildPictureForLook(ctx: RequestContext, id: string, picture: string): Buffer | 'uploaded' | 'missing' | 'not offered' {
  const build = accessBuild(ctx, id);
  return eligibleLookPicture(ctx, build, picturesOf(ctx.db, id), picture);
}

/** A bounded discovery result, without prompts, owners or asset references. */
export function listBuildsForLook(ctx: RequestContext, limit: number) {
  const user = buildActor(ctx);
  return ctx.db.select().from(themeBuilds)
    .where(user.role === 'admin' ? undefined : eq(themeBuilds.ownerUserId, user.id))
    .orderBy(desc(themeBuilds.updatedAt), themeBuilds.id).limit(limit).all().map((build) => {
      const rows = picturesOf(ctx.db, build.id);
      const picturesReady = [...rows.keys()].some((picture) => {
        try { return Buffer.isBuffer(eligibleLookPicture(ctx, build, rows, picture)); }
        catch { return false; }
      });
      return { id: build.id, name: build.packageJson.name, picturesReady };
    });
}

function eligibleLookPicture(ctx: RequestContext, build: Build, rows: Map<string, Picture>, picture: string) {
  const id = build.id;
  const p = rows.get(picture);
  if (!p || !C.pictureOffered(picture, { scheme: build.packageJson.scheme ?? 'light' }) || p.choice === 'none' || p.choice === 'base' ||
      C.isMascotPose(picture) && !hasOwnIdle(ctx, build, rows.get('mascot.idle'))) return 'not offered';
  if (p.origin === 'uploaded') return 'uploaded';
  if (p.origin === 'derived') {
    if (picture !== STRIP) return 'not offered';
    const scene = rows.get(SCENE);
    if (scene?.origin === 'uploaded') return 'uploaded';
    if (scene?.origin !== 'generated' || scene.file === scene.refusedFile || !storedPicture(ctx.config, id, scene)) return 'missing';
  } else if (p.origin !== 'generated') return 'missing';
  if (p.file === p.refusedFile) return 'missing';
  return storedPicture(ctx.config, id, p) ?? 'missing';
}

export function readRefusedBuildPicture(ctx: RequestContext, input: In<typeof C.refusedBuildPicture>) {
  accessBuild(ctx, input.id, 'admin');
  const p = ctx.db.select({ file: themeBuildPictures.refusedFile }).from(themeBuildPictures).where(pictureWhere(input.id, input.picture)).get();
  const bytes = p?.file === input.file ? readWorkPicture(ctx.config, input.id, p.file) : null;
  if (!bytes) throw notFound('Theme picture');
  return bytes;
}

/** The plain ground of a finished top bar picture (its left part): the bar takes this colour, or the picture is a block in it. */
async function bandGround(band: Buffer): Promise<string> {
  const [r, g, b] = await sharp(band).removeAlpha().extract({ left: 256, top: 90, width: 1, height: 1 }).raw().toBuffer();
  return `#${[r!, g!, b!].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

async function buildBundle(ctx: RequestContext, build: Build): Promise<{
  manifest: ThemePackage; contents: Map<string, Buffer>; origins: Map<string, NonNullable<InspectedAsset['origin']>>;
  reuseIdle: boolean; partialMascot: boolean;
}> {
  const pkg = build.packageJson;
  const rows = picturesOf(ctx.db, build.id);
  const contents = new Map<string, Buffer>();
  const origins = new Map<string, NonNullable<InspectedAsset['origin']>>();
  const savedAssets = new Map(pkg.pictures && build.savedRevision
    ? revisionAssets(ctx.db, build.key, build.savedRevision).map(({ asset }) => [asset.slot, asset])
    : []);
  const choices = new Map(C.BUILD_PICTURES.map((id) => {
    const p = rows.get(id)!;
    const bytes = ownPictureBytes(ctx, build.id, p);
    return [id, { choice: p.choice === 'none' || p.choice === 'base' ? p.choice : bytes ? 'own' : 'base', bytes, origin: p.origin }] as const;
  }));
  if (build.textsJson.builtinSource && [...choices.values()].every((p) => p.choice === 'base')) {
    // Reverting every picture restores the same implicit borrowing as an untouched copy.
    const { pictures: _pictures, bandColor: _band, sceneEdges: _edges, ...recolour } = pkg;
    return { manifest: recolour, contents, origins, reuseIdle: false, partialMascot: false };
  }
  const borrowsWholeSlot = (slot: string) => Array.from({ length: C.BUILD_SPRITES },
    (_, i) => choices.get(`${slot}.${i}`)?.choice).every((choice) => choice === 'base');
  const usesNativeCount = (slot: string) => borrowsWholeSlot(slot) &&
    (build.textsJson.builtinSource || slot === 'celebration.sprites' && !pkg.pictures);
  const native = SPRITE_SLOTS.some(usesNativeCount) ? PictureManifest.parse(JSON.parse(
    (await readBundleZip(exportBundle(ctx, pkg.base))).get('theme.json')!.toString('utf8'),
  ).pictures) : undefined;
  const mascot = C.buildMascotPlan((id) => choices.get(id)?.choice === 'own');
  const ref = (id: string, compiledId: string): PictureRef | undefined => {
    const p = choices.get(id)!;
    if (p.choice === 'none') return undefined;
    const saved = C.savedPictureRef(pkg.pictures, id);
    if (p.choice === 'base') return saved && 'from' in saved ? saved : { from: pkg.base };
    const file = pictureFile(compiledId);
    contents.set(file, p.bytes!);
    const stored = savedAssets.get(C.savedPictureId(pkg.pictures, id));
    const sameSavedPicture = stored && rows.get(id)?.sha === stored.sha256;
    // A resumed picture cannot be a provider reference, but keeps its saved provenance.
    origins.set(compiledId, sameSavedPicture ? stored.origin :
      p.origin === 'generated' || p.origin === 'derived' && rows.get(SCENE)?.origin === 'generated' ? 'generated' : 'uploaded');
    return { file, ...(saved && 'file' in saved && saved.rimApplied && sameSavedPicture ? { rimApplied: true as const } : {}),
      ...(hasAutomaticFlap(ctx, build, id, rows.get(id)!, stored?.sha256) ? { autoMove: 'flap' as const } : {}) };
  };
  const pictures: PictureManifest = {};
  const moves: NonNullable<NonNullable<ThemePackage['ambient']>['moves']> = [];
  let indexedMoves = false;
  const copyHistory = build.textsJson.builtinSource ? build.textsJson.lookHistory : undefined;
  for (const slot of PICTURE_SLOTS) {
    if ((SPRITE_SLOTS as readonly string[]).includes(slot)) {
      const refs: PictureRef[] = [];
      const nativeRefs = usesNativeCount(slot) ? native?.[slot] : undefined;
      // Extra celebrations belong to the whole built-in set, not to an individual card.
      const changedCelebrations = slot === 'celebration.sprites' && !borrowsWholeSlot(slot);
      const savedRefs = changedCelebrations ? undefined : pkg.pictures?.[slot];
      const count = Array.isArray(nativeRefs) ? nativeRefs.length
        : Math.max(C.BUILD_SPRITES, ...(Array.isArray(savedRefs) ? savedRefs.map((r: PictureRef, i) => (r.spriteIndex ?? i) + 1) : []));
      for (let i = 0; i < count; i++) {
        // A published or exported copy can have more borrowed sprites than the editor has cards.
        const savedRef = C.savedPictureRef(pkg.pictures, `${slot}.${i}`);
        const r = i < C.BUILD_SPRITES ? ref(`${slot}.${i}`, `${slot}.${refs.length}`)
          : nativeRefs ? { from: pkg.base } : savedRef && 'from' in savedRef ? savedRef : undefined;
        if (!r) continue;
        const { spriteIndex: _position, ...reference } = r;
        refs.push(i !== refs.length ? { ...reference, spriteIndex: i } : reference);
        if (slot !== 'ambient.sprites') continue;
        const move = floatMove(pkg.ambient, i, 'file' in r, copyHistory ? copyHistory.original.ambient ?? null : undefined, copyHistory?.locked);
        indexedMoves ||= move !== undefined && move !== pkg.ambient?.behaviour;
        moves.push(move ?? 'automatic');
      }
      if (refs.length) pictures[slot] = refs;
    } else {
      const source = slot.startsWith('mascot.') ? mascot.source(slot) : slot;
      // Bundles require each slot's own path. Storage shares identical bytes by digest.
      const r = source === null ? { from: pkg.base } : ref(source, slot);
      if (r) pictures[slot] = r;
    }
  }
  const band = contents.get(pictureFile('topBand'));
  const ambient = pkg.ambient || indexedMoves ? { ...pkg.ambient, moves: indexedMoves ? moves : undefined } : undefined;
  const manifest: ThemePackage = { ...pkg, version: 2, pictures, ...(ambient ? { ambient } : {}),
    ...(band ? { bandColor: await bandGround(band) } : {}) };
  return { manifest, contents, origins, reuseIdle: mascot.reusesIdle, partialMascot: mascot.usesBase };
}

export async function saveThemeBuild(ctx: RequestContext, input: In<typeof C.saveThemeBuild> & { version?: number }): Promise<z.infer<typeof C.saveThemeBuild.output>> {
  const build = accessBuild(ctx, input.id);
  const user = buildActor(ctx);
  if (build.ownerUserId && build.ownerUserId !== user.id) throw forbidden();
  if (input.version !== undefined && input.version !== build.version) throw conflict('Reload the build before saving', { reason: 'BUILD_CHANGED' });
  if (user.role === 'teacher' && activeJobs(ctx.db, build.id).length) throw conflict('Wait for the pictures before saving', { reason: 'BUILD_PICTURE_BUSY' });
  // Pre-review designs could already have paid for a key that belongs to a built-in theme.
  const packageJson = build.savedRevision === null && isThemeKey(build.key)
    ? { ...build.packageJson, key: freeThemeKey(ctx.db, build.key) } : build.packageJson;
  const { manifest, contents, origins, reuseIdle, partialMascot } = await buildBundle(ctx, { ...build, packageJson });
  const warnings: Awaited<ReturnType<typeof validateThemeBundle>>['report']['warnings'] = [];
  // Keep the exact finished tile bytes. A second lossy encode can reopen a checked seam.
  // The bundle still decodes these and checks dimensions, weight and text contrast.
  const finishedTiles = new Set((['pattern', 'texture'] as const).flatMap((slot) => {
    const bytes = contents.get(pictureFile(slot));
    return bytes ? [hashThemeAsset(bytes)] : [];
  }));
  const validate = () => {
    contents.set('theme.json', Buffer.from(JSON.stringify(manifest)));
    return validateThemeBundle(contents, (sha) => finishedTiles.has(sha) || hasStoredThemePicture(ctx.db, sha));
  };
  let checked = await validate();
  // Only the build's own three ground pictures may be dropped. Imported bundles remain strict.
  for (const slot of ['topBand', 'pattern', 'texture'] as const) {
    const entry = manifest.pictures?.[slot];
    if (!entry || Array.isArray(entry) || !('file' in entry)) continue;
    const contrast = slot === 'topBand'
      ? checked.report.errors.some((e) => e.code === 'CONTRAST' && e.path === 'bandColor')
      : checked.report.errors.some((e) => e.code === 'BUNDLE' && e.params?.reason === 'pictureContrast' && e.path === `pictures.${slot}`);
    if (!contrast) continue;
    contents.delete(entry.file);
    if (slot === 'topBand') {
      manifest.pictures!.topBand = { from: manifest.base };
      delete manifest.bandColor;
    } else delete manifest.pictures![slot];
    const name = slot === 'pattern' ? 'page pattern' : slot === 'texture' ? 'card texture' : 'top bar picture';
    warnings.push({ code: 'BUILD_GROUND_LEFT_OUT', path: `pictures.${slot}`, params: { slot },
      message: `The build’s ${name} was left out because text was hard to read on it.` });
    checked = await validate();
  }
  const { pkg, report, assets } = checked;
  report.warnings.push(...warnings);
  if (partialMascot) report.warnings.push({ code: 'BUILD_PARTIAL_MASCOT', path: 'pictures', message: 'Without your own resting mascot, the theme uses the base mascot.' });
  if (reuseIdle) report.warnings.push({ code: 'BUILD_REUSE_IDLE_MASCOT', path: 'pictures', message: 'Poses without their own picture use your resting mascot.' });
  if (!pkg || !report.ok) return { theme: null, report };
  if (accessBuild(ctx, input.id).version !== build.version) throw conflict('Reload the build before saving', { reason: 'BUILD_CHANGED' });
  let key = pkg.key;
  let current = currentThemeRevision(ctx.db, key);
  const review = proposalReview(ctx.db, key, build.savedRevision).state;
  const history = build.textsJson.lookHistory;
  if (history?.dirty && build.savedRevision !== null && waiting(ctx, build)) {
    throw conflict('Reload the theme and resolve its review before submitting a changed look', { reason: 'THEME_REVISION_CHANGED' });
  }
  // The teacher explicitly resends an obsolete theme as a new proposal; never replace another revision.
  if (user.role === 'teacher' && current !== undefined && (build.savedRevision === null || review === 'superseded')) {
    key = freeThemeKey(ctx.db, key);
    current = undefined;
  }
  const resumeCurrent = user.role === 'admin' && current !== undefined &&
    getTheme(ctx, { key }).selectedRevision === build.savedRevision;
  const expected = input.replace ?? (current === undefined ? undefined : resumeCurrent ? current : build.savedRevision ?? undefined);
  if (expected !== current) {
    throw conflict('Reload the theme before replacing it', { reason: 'THEME_REVISION_CHANGED', revision: current ?? null });
  }
  const theme = saveBundleDraft(ctx, { ...pkg, key }, report, assets.map((a) => ({ ...a, origin: origins.get(a.id) })), expected, (saved) => {
    const packageJson = build.textsJson.builtinSource && build.packageJson.pictures
      ? { ...build.packageJson, pictures: pkg.pictures, key } : { ...build.packageJson, key };
    bump(ctx, build.id, { key, packageJson, savedRevision: saved.revision,
      ...(history ? { textsJson: { ...build.textsJson, lookHistory: { ...history, dirty: false, byHand: false } } } : {}) });
    logChange(ctx, build.id, 'save', { revision: saved.revision });
  }, build.textsJson.builtinSource && history ? {
    source: build.textsJson.builtinSource, original: history.original,
    motion: { ambient: build.packageJson.ambient, pins: history.locked.filter((pin) => pin.startsWith('ambient.')) },
  } : undefined);
  return { theme, report };
}

/** In the return decision's transaction: keep the note and the reviewing build in sync. */
export function markTeacherBuildReturned(ctx: RequestContext, key: string, revision: number) {
  const build = ctx.db.select().from(themeBuilds).where(and(eq(themeBuilds.key, key), eq(themeBuilds.savedRevision, revision))).get();
  if (!build?.ownerUserId) return null;
  bump(ctx, build.id);
  return { id: build.id, owner: build.ownerUserId };
}

export function deleteThemeBuild(ctx: RequestContext, input: In<typeof C.deleteThemeBuild>) {
  const build = accessBuild(ctx, input.id);
  const review = proposalReview(ctx.db, build.key, build.savedRevision);
  if (build.ownerUserId && (review.state === 'waiting' || review.state === 'published')) {
    throw conflict('A submitted theme still uses this build', { reason: 'THEME_BUILD_SUBMITTED' });
  }
  tx(ctx.db, () => {
    if (review.state === 'returned' && build.savedRevision !== null && build.ownerUserId) {
      discardReturnedProposal(ctx, build.key, build.savedRevision, build.ownerUserId);
    }
    ctx.db.delete(themeBuilds).where(eq(themeBuilds.id, input.id)).run();
    logChange(ctx, input.id, 'delete');
  });
  removeBuildDir(ctx.config, input.id);
  return { ok: true as const };
}

/** Restart and daily cleanup also remove orphaned folders (e.g. after restoring an older snapshot). */
export function purgeThemeBuilds(ctx: Pick<AppDeps, 'db' | 'config' | 'now'>) {
  const stale = lt(themeBuilds.updatedAt, ctx.now() - KEEP_MS);
  tx(ctx.db, () => {
    const expired = ctx.db.select().from(themeBuilds).where(and(stale, notInArray(themeBuilds.id, ctx.db.select({ id: themeBuildJobs.buildId })
      .from(themeBuildJobs).where(inArray(themeBuildJobs.state, WORKING))))).all();
    for (const row of expired) {
      // A teacher needs the submitted build to read a return note or see that it is live.
      if (row.ownerUserId && row.savedRevision !== null && activeAccount(ctx.db, row.ownerUserId) &&
          currentThemeRevision(ctx.db, row.key) !== undefined) continue;
      const { id } = row;
      ctx.db.delete(themeBuilds).where(eq(themeBuilds.id, id)).run();
      audit(ctx.db, { type: 'system', id: null }, { action: 'themeBuild.purge', entity: 'theme_build', entityId: id }, ctx.now());
    }
  });
  const live = new Set(ctx.db.select({ id: themeBuilds.id }).from(themeBuilds).all().map(({ id }) => id));
  for (const id of workDirs(ctx.config)) {
    if (!live.has(id)) removeBuildDir(ctx.config, id);
    else removeOrphanPictures(ctx.config, id, new Set([...picturesOf(ctx.db, id).values()].flatMap((p) => [p.file, p.refusedFile].filter((file) => file !== null))));
  }
}

function failJob(ctx: AppDeps, job: Job, failure: Failure, stopRequest = false) {
  ctx.db.update(themeBuildJobs).set({ state: 'failed', failure }).where(eq(themeBuildJobs.seq, job.seq)).run();
  if (stopRequest || ['budget', 'notReady', 'keyRejected', 'rateLimited', 'badModel', 'makerChanged'].includes(failure)) {
    cancelQueued(ctx.db, job.buildId, job.requestId, failure === 'makerChanged' ? failure : 'cancelled');
  }
  bump(ctx, job.buildId);
}

const providerCodes = (error: AiCallError) => (error.providerHint ?? '').split(' ');
const creditRefusal = (error: AiCallError) => error.httpStatus === 402 ||
  providerCodes(error).some((code) => code === 'insufficient_quota' || code === 'billing_hard_limit_reached');

function callFailure(error: unknown): Failure {
  if (error instanceof AiCallError) {
    if (error.sent && error.httpStatus !== null && (error.httpStatus === 408 || error.httpStatus >= 500)) return 'uncertain';
    if (error.httpStatus === 429 || creditRefusal(error)) return 'rateLimited';
    const codes = providerCodes(error);
    if (error.failure === 'BLOCKED') return 'blocked';
    if (error.failure === 'KEY_REJECTED' || codes.includes('invalid_api_key')) return 'keyRejected';
    if (error.failure === 'RATE_LIMITED' || codes.includes('rate_limit_exceeded')) return 'rateLimited';
    if (error.failure === 'MODEL_NOT_FOUND' || codes.includes('model_not_found')) return 'badModel';
    if (error.detail === 'NOT_AN_IMAGE' && error.sent) return 'unusable';
  }
  return mayHaveCharged(error) ? 'uncertain' : 'provider';
}

type PictureDiagnostic = Pick<AiCallError, 'failure' | 'detail' | 'httpStatus' | 'providerHint'> & { model: string };

const activeAccount = (db: Db, id: string) => db.select().from(users).where(and(eq(users.id, id), isNull(users.disabledAt))).get();

async function runJob(deps: AppDeps, job: Job, signal: AbortSignal, log: (entry: PictureDiagnostic) => void, noRetry: Set<number>, waitForAnother: () => boolean) {
  const { db } = deps;
  const user = job.requestedBy ? activeAccount(db, job.requestedBy) : null;
  const build = load(deps, job.buildId);
  if (!user || (user.role === 'teacher' && build.ownerUserId !== user.id) || (build.ownerUserId && !activeAccount(db, build.ownerUserId))) {
    tx(db, () => failJob(deps, job, 'notReady'));
    return;
  }
  const ctx: RequestContext = { ...deps, user, session: null, student: null, ip: '', actor: { type: 'user', id: user.id, role: user.role } };
  if (changedMaker(db, job)) {
    tx(db, () => failJob(ctx, job, 'makerChanged'));
    return;
  }
  const poseBlocked = () => C.isMascotPose(job.picture) &&
    !hasOwnIdle(ctx, build, db.select().from(themeBuildPictures).where(pictureWhere(build.id, 'mascot.idle')).get());
  if (!C.pictureOffered(job.picture, { scheme: build.packageJson.scheme ?? 'light' }) || poseBlocked()) {
    tx(db, () => failJob(ctx, job, 'cancelled'));
    return;
  }
  const { prompt, promptWords } = job;
  if (prompt === null || promptWords === null) {
    tx(db, () => failJob(ctx, job, 'cancelled'));
    return;
  }
  const plan = pictureRequest(job.picture, prompt);
  const references: ImageInput[] = [];
  let quotedFile: Pick<Picture, 'picture' | 'file' | 'sha'> | undefined;
  if (job.afterSeq !== null && !db.select({ seq: themeBuildJobs.seq }).from(themeBuildJobs)
    .where(and(eq(themeBuildJobs.seq, job.afterSeq), eq(themeBuildJobs.state, 'ready'))).get()) {
    tx(db, () => failJob(ctx, job, 'cancelled'));
    return;
  }
  if (hasReference(job)) {
    const anchor = referencePicture(job.picture)!;
    const p = picturesOf(db, build.id).get(anchor);
    // A quoted generated reference must still be the one we would send; never fall back to an upload
    // or silently send the prompt without the picture it says to match.
    const latestReady = job.referenceSeq === null ? null : db.select({ seq: themeBuildJobs.seq }).from(themeBuildJobs)
      .where(and(eq(themeBuildJobs.buildId, build.id), eq(themeBuildJobs.picture, anchor), eq(themeBuildJobs.state, 'ready')))
      .orderBy(desc(themeBuildJobs.seq)).get();
    const matches = job.referenceSeq === null ? p?.sha === job.referenceSha : latestReady?.seq === job.referenceSeq;
    const bytes = matches && p?.origin === 'generated' ? storedPicture(ctx.config, build.id, p) : null;
    if (!bytes) {
      tx(db, () => failJob(ctx, job, 'cancelled'));
      return;
    }
    quotedFile = p;
    references.push({ bytes, mimeType: 'image/webp' });
  }
  let background = plan.background;
  let image;
  let reserved: ReturnType<typeof reservePictures>;
  for (;;) {
    const selected = connectionSettings(db);
    if (changedMaker(db, job, selected)) {
      tx(db, () => failJob(ctx, job, 'makerChanged'));
      return;
    }
    const ready = pictureReadiness(ctx, selected);
    if (hasReference(job) && ready.ready && !canSendReference(ready)) {
      tx(db, () => failJob(ctx, job, 'cancelled'));
      return;
    }
    try {
      promptGuard(db)(promptWords);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      tx(db, () => failJob(ctx, job, 'blocked'));
      return;
    }
    try {
      reserved = tx(db, () => {
        const reservation = reservePictures(ctx, { build: { used: () => usedPictures(db, build.id) } });
        db.update(themeBuildJobs).set({ state: 'making', reservedDay: reservation.day, refunded: false }).where(eq(themeBuildJobs.seq, job.seq)).run();
        bump(ctx, build.id);
        return reservation;
      });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      tx(db, () => failJob(ctx, job, error.code === 'RATE_LIMITED' ? 'budget' : 'notReady'));
      return;
    }
    const { row, model, day } = reserved;
    try {
      image = await generateImage(ctx, {
        connection: row, model, prompt, shape: plan.shape, background, quality: plan.quality, signal,
        references,
        beforeSend: () => {
          const currentUser = activeAccount(db, user.id);
          const current = db.select({ owner: themeBuilds.ownerUserId }).from(themeBuilds).where(eq(themeBuilds.id, build.id)).get();
          if (!current || !currentUser || currentUser.role !== user.role || current.owner !== build.ownerUserId ||
            (current.owner && !activeAccount(db, current.owner))) throw new BuildSendRefused('notReady');
          const state = db.select({ failure: themeBuildJobs.failure }).from(themeBuildJobs).where(eq(themeBuildJobs.seq, job.seq)).get();
          if (state?.failure === 'notReady') throw new BuildSendRefused('notReady');
          const selectedNow = connectionSettings(db);
          if (changedMaker(db, job, selectedNow)) throw new BuildSendRefused('makerChanged');
          let fresh;
          try { fresh = assertMayGenerate({ ...ctx, user: currentUser }); } catch (error) {
            if (error instanceof AppError) throw new BuildSendRefused('notReady');
            throw error;
          }
          if (hasReference(job) && !canSendReference(fresh)) throw new BuildSendRefused('cancelled');
          if (signal.aborted || noRetry.has(job.seq) || poseBlocked()) throw new BuildSendRefused('cancelled');
          if (quotedFile) {
            const p = db.select().from(themeBuildPictures).where(pictureWhere(build.id, quotedFile.picture)).get();
            if (!p || p.origin !== 'generated' || p.file !== quotedFile.file || p.sha !== quotedFile.sha) throw new BuildSendRefused('cancelled');
          }
          try { promptGuard(db)(promptWords); } catch (e) {
            if (e instanceof AppError) throw new BuildSendRefused('blocked');
            throw e;
          }
        },
      });
      break;
    } catch (error) {
      if (error instanceof AiCallError) {
        const { failure, detail, httpStatus, providerHint } = error;
        log({ failure, detail, httpStatus, providerHint, model });
      }
      const failure = error instanceof BuildSendRefused ? error.failure : callFailure(error);
      const canRetry = !signal.aborted && !noRetry.has(job.seq) && !db.select({ seq: themeBuildJobs.seq }).from(themeBuildJobs)
        .where(and(eq(themeBuildJobs.seq, job.seq), eq(themeBuildJobs.failure, 'notReady'))).get();
      const retry = failure === 'provider' && background === 'transparent' && canRetry &&
        (row.type === 'openai' || row.type === 'openaiCompatible') && isGptImageModel(model) &&
        error instanceof AiCallError && error.httpStatus === 400 && !mayHaveCharged(error) && error.providerHint?.split(' ').includes('background') &&
        activeAccount(db, user.id)?.role === user.role &&
        db.select({ id: themeBuilds.id }).from(themeBuilds).where(eq(themeBuilds.id, build.id)).get();
      const uncharged = error instanceof BuildSendRefused || !mayHaveCharged(error);
      const putBack = uncharged && canRetry && error instanceof AiCallError && error.sent &&
        error.httpStatus === 429 && !creditRefusal(error) && waitForAnother();
      tx(db, () => {
        if (uncharged) {
          if (db.select({ id: users.id }).from(users).where(eq(users.id, user.id)).get()) refundPictures(ctx, row.id, user.id, day);
          db.update(themeBuildJobs).set(putBack ? { refunded: true, state: 'queued' } : { refunded: true })
            .where(eq(themeBuildJobs.seq, job.seq)).run();
        }
        if (putBack) bump(ctx, job.buildId);
        else if (!retry) failJob(ctx, job, failure, failure === 'uncertain');
      });
      if (putBack) return 'putBack';
      if (!retry) return;
      background = 'opaque'; // Not sent by the adapter. Keep the confirmed prompt, including its plain-ground fallback.
    }
  }
  if ((image.inputTokens !== null || image.outputTokens !== null) && db.select({ id: users.id }).from(users).where(eq(users.id, user.id)).get()) {
    recordTokens(ctx, reserved.row.id, user.id, { inputTokens: image.inputTokens ?? 0, outputTokens: image.outputTokens ?? 0 });
  }
  if (!db.select({ id: themeBuilds.id }).from(themeBuilds).where(eq(themeBuilds.id, build.id)).get()) return;
  let output: Output[];
  try { output = await finish(ctx, build.id, job.picture, image.bytes, 'generated'); } catch (error) {
    if (!(error instanceof UnusablePicture)) throw error;
    const thumbnail = await onePictureAtATime(() => refusedThumbnail(image.bytes));
    if (!db.select({ id: themeBuilds.id }).from(themeBuilds).where(eq(themeBuilds.id, build.id)).get()) return;
    const file = thumbnail ? newId() : null;
    try {
      if (file && thumbnail) writePicture(ctx.config, build.id, file, thumbnail);
      tx(db, () => {
        if (file) db.update(themeBuildPictures).set({ refusedFile: file }).where(pictureWhere(build.id, job.picture)).run();
        failJob(ctx, job, error instanceof CutOffPicture ? 'cutOff' : 'unusable');
      });
    } catch (e) {
      if (file) discardWorkPicture(ctx, build.id, file);
      throw e;
    }
    return;
  }
  // A delete during a provider call or picture processing must never recreate the build directory.
  if (!db.select({ id: themeBuilds.id }).from(themeBuilds).where(eq(themeBuilds.id, build.id)).get()) return;
  putPictures(ctx, build.id, output, () => db.update(themeBuildJobs).set({ state: 'ready', failure: null }).where(eq(themeBuildJobs.seq, job.seq)).run());
}

/** One process owns the DB. Interrupted reservations stay charged and are never dispatched again. */
export function startThemeBuildRunner(deps: AppDeps, report: (code: string, detail?: PictureDiagnostic) => void) {
  const { db } = deps;
  const recover = (restart: boolean) => tx(db, () => {
    const interrupted = db.select().from(themeBuildJobs).where(restart ? inArray(themeBuildJobs.state, WORKING) : eq(themeBuildJobs.state, 'queued')).all();
    for (const job of interrupted) failJob(deps, job, job.state === 'making' ? 'uncertain' : 'cancelled');
  });
  recover(true);

  const running = new Map<number, Promise<void>>();
  const noRetry = new Set<number>();
  const putBacks = new Map<number, number>();
  let waitingFor = new Set<number>();
  const pauseForAnother = (seq: number) => {
    const prior = putBacks.get(seq) ?? 0;
    if (prior >= MAX_RATE_LIMIT_PUT_BACKS || !db.select({ seq: themeBuildJobs.seq }).from(themeBuildJobs)
      .where(and(eq(themeBuildJobs.seq, seq), eq(themeBuildJobs.state, 'making'))).get()) return false;
    const others = [...running.keys()].filter((key) => key !== seq);
    if (!others.length) return false;
    const making = db.select({ seq: themeBuildJobs.seq }).from(themeBuildJobs)
      .where(and(inArray(themeBuildJobs.seq, others), eq(themeBuildJobs.state, 'making'))).all();
    if (!making.length) return false;
    // No new work starts while paused. A later put-back can only narrow the set of running jobs.
    waitingFor = new Set(making.map((other) => other.seq));
    putBacks.set(seq, prior + 1);
    return true;
  };
  const anchors = alias(themeBuildJobs, 'anchors');
  const poses = C.BUILD_PICTURES.filter(C.isMascotPose);
  const abort = new AbortController();
  let scheduled = false;
  const wake = () => {
    if (scheduled || abort.signal.aborted) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (abort.signal.aborted) return;
      try {
        for (const seq of putBacks.keys()) {
          // Stop, deletion, or another job in this request can cancel a job while it waits.
          if (!db.select({ seq: themeBuildJobs.seq }).from(themeBuildJobs)
            .where(and(eq(themeBuildJobs.seq, seq), inArray(themeBuildJobs.state, WORKING))).get()) putBacks.delete(seq);
        }
        while (!waitingFor.size && running.size < PICTURES_AT_ONCE) {
          const job = db.select().from(themeBuildJobs).where(and(eq(themeBuildJobs.state, 'queued'),
            running.size ? notInArray(themeBuildJobs.seq, [...running.keys()]) : undefined,
            or(isNull(themeBuildJobs.referenceSeq), notInArray(themeBuildJobs.referenceSeq,
              db.select({ seq: anchors.seq }).from(anchors).where(inArray(anchors.state, WORKING)))),
            or(isNull(themeBuildJobs.afterSeq), notInArray(themeBuildJobs.afterSeq,
              db.select({ seq: anchors.seq }).from(anchors).where(inArray(anchors.state, WORKING)))),
            // A batch queued by an older runner may not have stored an explicit pose dependency.
            or(notInArray(themeBuildJobs.picture, poses), notExists(db.select({ seq: anchors.seq }).from(anchors).where(and(
              eq(anchors.buildId, themeBuildJobs.buildId), eq(anchors.requestId, themeBuildJobs.requestId),
              eq(anchors.picture, 'mascot.idle'), inArray(anchors.state, WORKING),
            )))),
          )).orderBy(themeBuildJobs.seq).get();
          if (!job) break;
          let putBack = false;
          const task = runJob(deps, job, abort.signal, (detail) => report('THEME_BUILD_PROVIDER_FAILURE', detail), noRetry, () => pauseForAnother(job.seq))
            .then((result) => { putBack = result === 'putBack'; }).catch(() => {
            report('THEME_BUILD_JOB_FAILED');
            try {
              tx(db, () => {
                const stored = db.select().from(themeBuildJobs).where(eq(themeBuildJobs.seq, job.seq)).get();
                if (!stored) return; // Deleted builds keep their usage, never their work files.
                const charged = stored.reservedDay !== null && !stored.refunded;
                failJob(deps, job, charged ? 'uncertain' : 'provider', charged);
              });
            } catch { report('THEME_BUILD_STATE_FAILED'); }
          }).finally(() => {
            running.delete(job.seq);
            noRetry.delete(job.seq);
            if (!putBack) {
              putBacks.delete(job.seq);
              if (waitingFor.has(job.seq)) waitingFor.clear();
            }
            wake();
          });
          running.set(job.seq, task);
        }
      } catch { report('THEME_BUILD_QUEUE_FAILED'); }
    });
  };
  runners.set(db, { wake, noRetry });
  return async () => {
    abort.abort();
    runners.delete(db);
    try { recover(false); } finally { await Promise.all(running.values()); }
  };
}
