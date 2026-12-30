/** Admin-only theme builds (S61, THM-10). No request or provider error text is written to the audit log. */
import { and, desc, eq, inArray, lt, ne, notInArray, sql } from 'drizzle-orm';
import sharp from 'sharp';
import type { z } from 'zod';
import * as C from '../../../../shared/contracts/themeBuilds.ts';
import { pictureFile } from '../../../../shared/themePackage/bundle.ts';
import type { PictureManifest, PictureRef } from '../../../../shared/themePackage/bundle.ts';
import { PICTURE_SLOTS, SPRITE_SLOTS } from '../../../../shared/themePackage/slots.ts';
import type { ThemePackage } from '../../../../shared/themePackage/schema.ts';
import { tx, type Db } from '../../../db/client.ts';
import { themeBuildJobs, themeBuildPictures, themeBuilds, users } from '../../../db/schema.ts';
import { audit } from '../../../lib/audit.ts';
import { actorUserId, type AppDeps, type RequestContext } from '../../../lib/context.ts';
import { newId } from '../../../lib/crypto.ts';
import { AppError, conflict, forbidden, invalid, notFound } from '../../../lib/errors.ts';
import { isGptImageModel } from '../../aiConnections/adapters/images.ts';
import { imageMimeOf, type ImageInput } from '../../aiConnections/adapters/types.ts';
import { AiCallError } from '../../aiConnections/http.ts';
import { AI_IMAGE_REFERENCES_MAX, generateImage } from '../../aiConnections/provider.ts';
import { connectionSettings, mayHaveCharged, pictureAllowance, pictureReadiness, recordTokens, refundPictures, reservePictures } from '../../aiConnections/service.ts';
import { hashThemeAsset } from '../../files/themePicture.ts';
import { hasStoredThemePicture } from '../assets.ts';
import { validateThemeBundle } from '../bundle.ts';
import { currentThemeRevision, isStored, saveBundleDraft, validOrThrow } from '../service.ts';
import { buildPrompt, deriveStrip, finishPicture, UnusablePicture } from './pictures.ts';
import { promptGuard } from './privacy.ts';
import { pictureExists, removeBuildDir, removeOrphanPictures, removePicture, storedPicture, workDirs, writePicture } from './storage.ts';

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

function admin(ctx: RequestContext): string {
  const id = actorUserId(ctx.actor);
  if (!id || ctx.user?.id !== id || ctx.user.role !== 'admin' || ctx.user.disabledAt !== null) throw forbidden();
  return id;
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
const activeJobs = (db: Db, id: string) => db.select({ picture: themeBuildJobs.picture }).from(themeBuildJobs)
  .where(and(eq(themeBuildJobs.buildId, id), inArray(themeBuildJobs.state, WORKING))).all();

function view(ctx: RequestContext, row: Build, withPrompts: boolean): Omit<C.ThemeBuild, 'bandColor'> {
  const { id, packageJson: pkg, textsJson: texts } = row;
  const pictures = picturesOf(ctx.db, id);
  const latest = new Map<string, { job: Job; attempts: number }>();
  let used = 0;
  for (const job of ctx.db.select().from(themeBuildJobs).where(and(eq(themeBuildJobs.buildId, id), ne(themeBuildJobs.state, 'skipped'))).orderBy(themeBuildJobs.seq).all()) {
    if (job.reservedDay && !job.refunded) used++;
    latest.set(job.picture, { job, attempts: (latest.get(job.picture)?.attempts ?? 0) + Number(job.reservedDay !== null) });
  }
  const slots: C.BuildPicture[] = C.BUILD_PICTURES.map((picture) => {
    const p = pictures.get(picture)!;
    const j = latest.get(picture);
    const exists = pictureExists(ctx.config, id, p.file);
    let state: C.BuildPicture['state'] = exists ? 'ready' : 'empty';
    if (j?.job.state === 'queued' || j?.job.state === 'making') state = j.job.state;
    else if (j?.job.state === 'failed' && j.job.seq > p.uploadedAfterSeq && (!p.file || exists)) state = 'failed';
    // The starter picture module is filled in separately. A missing preview never affects the rest of the build.
    let prompt: string | null = null;
    if (withPrompts && !C.DERIVED_PICTURES.includes(picture)) {
      try { prompt = buildPrompt(picture, pkg, texts, p.note).prompt; } catch { /* no preview */ }
    }
    return {
      id: picture, state, choice: p.choice === 'none' ? 'none' : exists ? p.choice ?? 'own' : 'base',
      sha: exists ? p.sha : null, origin: exists ? p.origin : null,
      failure: state === 'failed' ? j?.job.failure ?? null : null, note: p.note, prompt, attempts: j?.attempts ?? 0,
    };
  });
  return {
    id, key: row.key, name: pkg.name, version: row.version, createdAt: row.createdAt, updatedAt: row.updatedAt, savedRevision: row.savedRevision,
    ready: slots.filter((p) => p.sha !== null).length,
    working: slots.filter((p) => p.state === 'queued' || p.state === 'making').length,
    total: slots.length, package: pkg, texts, pictures: slots, used, limit: connectionSettings(ctx.db).pictureBuildLimit, left: pictureAllowance(ctx, used),
  };
}

export function listThemeBuilds(ctx: RequestContext) {
  admin(ctx);
  const readiness = pictureReadiness(ctx);
  const builds = ctx.db.select().from(themeBuilds).orderBy(desc(themeBuilds.updatedAt), themeBuilds.id).all().map((row) => {
    const { id, key, name, version, ready, working, total, savedRevision, createdAt, updatedAt } = view(ctx, row, false);
    return { id, key, name, version, ready, working, total, savedRevision, createdAt, updatedAt };
  });
  return { builds, notReady: readiness.ready ? null : readiness.reason };
}

export async function getThemeBuild(ctx: RequestContext, { id }: In<typeof C.getThemeBuild>): Promise<C.ThemeBuild> {
  admin(ctx);
  const build = view(ctx, load(ctx, id), true);
  const row = picturesOf(ctx.db, id).get('topBand')!;
  const band = storedPicture(ctx.config, id, row);
  return { ...build, bandColor: band ? await bandGround(band) : null };
}

function assertFreeKey(db: Db, key: string) {
  if (isStored(db, key) || db.select({ id: themeBuilds.id }).from(themeBuilds).where(eq(themeBuilds.key, key)).get()) {
    throw conflict('A theme or build with this key exists', { reason: 'THEME_KEY_TAKEN' });
  }
}

function logChange(ctx: RequestContext, id: string, action: string, after?: Record<string, unknown>) {
  audit(ctx.db, ctx.actor, { action: `themeBuild.${action}`, entity: 'theme_build', entityId: id, after }, ctx.now());
}

export function createThemeBuild(ctx: RequestContext, input: In<typeof C.createThemeBuild>) {
  admin(ctx);
  const guard = promptGuard(ctx.db);
  guard(...Object.values(input.texts));
  const pkg = validOrThrow(input.source).pkg;
  const id = newId();
  tx(ctx.db, () => {
    assertFreeKey(ctx.db, pkg.key);
    const now = ctx.now();
    ctx.db.insert(themeBuilds).values({ id, key: pkg.key, packageJson: pkg, textsJson: input.texts, createdAt: now, updatedAt: now }).run();
    ctx.db.insert(themeBuildPictures).values(C.BUILD_PICTURES.map((picture) => ({ buildId: id, picture }))).run();
    logChange(ctx, id, 'create');
  });
  return getThemeBuild(ctx, { id });
}

export function updateThemeBuild(ctx: RequestContext, input: In<typeof C.updateThemeBuild>) {
  admin(ctx);
  const row = load(ctx, input.id), guard = promptGuard(ctx.db);
  const texts = input.texts ?? row.textsJson;
  guard(...Object.values(texts));
  const pkg = input.source === undefined ? row.packageJson : validOrThrow(input.source).pkg;
  tx(ctx.db, () => {
    if (pkg.key !== row.key) assertFreeKey(ctx.db, pkg.key);
    bump(ctx, row.id, { packageJson: pkg, key: pkg.key, textsJson: texts, savedRevision: pkg.key === row.key ? row.savedRevision : null });
  });
  return getThemeBuild(ctx, input);
}

export function updateBuildPicture(ctx: RequestContext, input: In<typeof C.updateBuildPicture>) {
  admin(ctx);
  load(ctx, input.id);
  if (input.note !== undefined) promptGuard(ctx.db)(input.note);
  tx(ctx.db, () => {
    if (input.choice === undefined && input.note === undefined) return;
    ctx.db.update(themeBuildPictures).set({ note: input.note, choice: input.choice }).where(pictureWhere(input.id, input.picture)).run();
    bump(ctx, input.id);
  });
  return getThemeBuild(ctx, input);
}

const runners = new WeakMap<Db, () => void>();

export function makeBuildPictures(ctx: RequestContext, input: In<typeof C.makeBuildPictures>) {
  const requestedBy = admin(ctx);
  const requested = [...new Set(input.pictures)];
  tx(ctx.db, () => {
    const build = load(ctx, input.id);
    const repeated = ctx.db.select({ buildId: themeBuildJobs.buildId }).from(themeBuildJobs).where(eq(themeBuildJobs.opId, input.opId)).get();
    if (repeated?.buildId === build.id) return;
    if (repeated) throw conflict('This operation id has already been used');
    if (input.version !== undefined && input.version !== build.version) throw conflict('Reload the build before making pictures', { reason: 'BUILD_CHANGED' });
    if (requested.some((p) => C.DERIVED_PICTURES.includes(p))) throw invalid('This picture is cut from the scene', { reason: 'BUILD_PICTURE_DERIVED' });
    const busy = new Set(activeJobs(ctx.db, build.id).map((j) => j.picture));
    const pictures = picturesOf(ctx.db, build.id);
    const guard = promptGuard(ctx.db);
    guard(...Object.values(build.textsJson));
    const queued = requested.filter((p) => !busy.has(p));
    // A confirmed request quotes a count. If another build or a settings edit consumed its allowance,
    // don't silently buy only part of it. Unversioned callers still have per-call reservation checks.
    if (input.version !== undefined && queued.length) {
      const available = C.picturesAvailable(pictureAllowance(ctx, usedPictures(ctx.db, build.id)));
      if (queued.length > available) throw conflict('Review the new picture allowance before making pictures', { reason: 'BUILD_LIMIT_CHANGED', available });
    }
    const prompts = new Map<string, string>();
    for (const picture of queued) {
      const { note } = pictures.get(picture)!;
      guard(note);
      let prompt: string;
      try { prompt = buildPrompt(picture, build.packageJson, build.textsJson, note).prompt; } catch {
        throw invalid('The picture prompt could not be prepared', { reason: 'BUILD_PICTURE_UNUSABLE' });
      }
      guard(prompt);
      prompts.set(picture, prompt);
    }
    ctx.db.insert(themeBuildJobs).values(requested.map((picture, i) => ({
      buildId: build.id, picture, requestedBy, requestId: input.opId, opId: i === 0 ? input.opId : null, prompt: prompts.get(picture), state: busy.has(picture) ? 'skipped' as const : 'queued' as const,
    }))).run();
    bump(ctx, build.id);
    logChange(ctx, build.id, 'make', { count: queued.length, pictures: queued });
  });
  runners.get(ctx.db)?.();
  return getThemeBuild(ctx, input);
}

function cancelQueued(db: Db, id: string, requestId?: string) {
  return db.update(themeBuildJobs).set({ state: 'failed', failure: 'cancelled' }).where(and(
    eq(themeBuildJobs.buildId, id), eq(themeBuildJobs.state, 'queued'), requestId === undefined ? undefined : eq(themeBuildJobs.requestId, requestId),
  )).run().changes;
}

export function cancelBuildPictures(ctx: RequestContext, input: In<typeof C.cancelBuildPictures>) {
  admin(ctx);
  load(ctx, input.id);
  tx(ctx.db, () => { if (cancelQueued(ctx.db, input.id)) bump(ctx, input.id); });
  return getThemeBuild(ctx, input);
}

async function finish(ctx: AppDeps, id: string, picture: string, source: Buffer, origin: 'generated' | 'uploaded'): Promise<Output[]> {
  const bytes = await finishPicture(picture, source);
  const output: Output[] = [{ id: picture, bytes, origin }];
  if (picture === SCENE) {
    const strip = ctx.db.select().from(themeBuildPictures).where(pictureWhere(id, STRIP)).get();
    if (strip && !(strip.origin === 'uploaded' && pictureExists(ctx.config, id, strip.file))) {
      output.push({ id: STRIP, bytes: await deriveStrip(bytes), origin: 'derived' });
    }
  }
  return output;
}

/** Link all replacement files (including a derived strip) in the same transaction as the job/audit. */
function putPictures(ctx: AppDeps, id: string, output: Output[], commit: () => void) {
  const existing = picturesOf(ctx.db, id);
  const writes = output.filter((p) => p.origin !== 'derived' || existing.get(p.id)?.origin !== 'uploaded' ||
    !pictureExists(ctx.config, id, existing.get(p.id)!.file)).map((p) => ({ ...p, file: newId() }));
  const remove = (file: string) => {
    try { removePicture(ctx.config, id, file); } catch { /* sweep retries orphan files */ }
  };
  try {
    for (const p of writes) writePicture(ctx.config, id, p.file, p.bytes);
    tx(ctx.db, () => {
      for (const p of writes) {
        // An upload supersedes the last failure in the view, not the durable job outcome.
        const uploadedAfterSeq = p.origin === 'uploaded' ? ctx.db.select({ seq: themeBuildJobs.seq }).from(themeBuildJobs)
          .where(and(eq(themeBuildJobs.buildId, id), eq(themeBuildJobs.picture, p.id))).orderBy(desc(themeBuildJobs.seq)).get()?.seq ?? 0 : undefined;
        ctx.db.update(themeBuildPictures).set({ file: p.file, sha: hashThemeAsset(p.bytes), origin: p.origin, uploadedAfterSeq }).where(pictureWhere(id, p.id)).run();
      }
      commit();
      bump(ctx, id);
    });
  } catch (error) {
    for (const p of writes) remove(p.file);
    throw error;
  }
  for (const p of writes) {
    const old = existing.get(p.id)?.file;
    if (old) remove(old);
  }
}

export async function uploadBuildPicture(ctx: RequestContext, input: In<typeof C.uploadBuildPicture>, source: Buffer) {
  admin(ctx);
  load(ctx, input.id);
  const assertNotBusy = () => {
    if (activeJobs(ctx.db, input.id).some(({ picture }) => picture === input.picture)) throw conflict('Wait for the picture job to finish', { reason: 'BUILD_PICTURE_BUSY' });
  };
  assertNotBusy();
  let output: Output[];
  try {
    if (!imageMimeOf(source)) throw new UnusablePicture();
    output = await finish(ctx, input.id, input.picture, source, 'uploaded');
  } catch {
    throw invalid('The file cannot become this picture', { reason: 'BUILD_PICTURE_UNUSABLE' });
  }
  load(ctx, input.id);
  assertNotBusy();
  putPictures(ctx, input.id, output, () => logChange(ctx, input.id, 'upload', { picture: input.picture, rights: input.rights }));
  return getThemeBuild(ctx, input);
}

export function readBuildPicture(ctx: RequestContext, input: In<typeof C.themeBuildPicture>) {
  admin(ctx);
  const p = ctx.db.select().from(themeBuildPictures).where(pictureWhere(input.id, input.picture)).get();
  const bytes = p && p.sha === input.sha ? storedPicture(ctx.config, input.id, p) : null;
  if (!bytes) throw notFound('Theme picture');
  return bytes;
}

/** The plain ground of a finished top bar picture (its left part): the bar takes this colour, or the picture is a block in it. */
async function bandGround(band: Buffer): Promise<string> {
  const [r, g, b] = await sharp(band).removeAlpha().extract({ left: 256, top: 90, width: 1, height: 1 }).raw().toBuffer();
  return `#${[r!, g!, b!].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

async function buildBundle(ctx: RequestContext, build: Build) {
  const pkg = build.packageJson;
  const rows = picturesOf(ctx.db, build.id);
  const contents = new Map<string, Buffer>();
  const origins = new Map<string, 'generated' | 'uploaded'>();
  const choices = new Map(C.BUILD_PICTURES.map((id) => {
    const p = rows.get(id)!;
    const bytes = p.choice === 'none' || p.choice === 'base' ? null : storedPicture(ctx.config, build.id, p);
    return [id, { choice: p.choice === 'none' || p.choice === 'base' ? p.choice : bytes ? 'own' : 'base', bytes, origin: p.origin }] as const;
  }));
  const poses = PICTURE_SLOTS.filter((slot) => slot.startsWith('mascot.'));
  const fallbackMascot = new Set(poses.map((p) => choices.get(p)?.choice)).size > 1;
  const ref = (id: string, compiledId: string): PictureRef | undefined => {
    const p = choices.get(id)!;
    if (p.choice === 'none') return undefined;
    if (p.choice === 'base') return { from: pkg.base };
    const file = pictureFile(compiledId);
    contents.set(file, p.bytes!);
    origins.set(compiledId, p.origin === 'generated' || (p.origin === 'derived' && rows.get(SCENE)?.origin === 'generated') ? 'generated' : 'uploaded');
    return { file };
  };
  const pictures: PictureManifest = {};
  for (const slot of PICTURE_SLOTS) {
    if ((SPRITE_SLOTS as readonly string[]).includes(slot)) {
      const refs: PictureRef[] = [];
      for (let i = 0; i < C.BUILD_SPRITES; i++) {
        const r = ref(`${slot}.${i}`, `${slot}.${refs.length}`);
        if (r) refs.push(r);
      }
      if (refs.length) pictures[slot] = refs;
    } else {
      const r = fallbackMascot && poses.includes(slot) ? { from: pkg.base } : ref(slot, slot);
      if (r) pictures[slot] = r;
    }
  }
  const band = contents.get(pictureFile('topBand'));
  const manifest: ThemePackage = { ...pkg, version: 2, pictures, ...(band ? { bandColor: await bandGround(band) } : {}) };
  const partialMascot = fallbackMascot && poses.some((p) => choices.get(p)?.choice === 'own');
  return { manifest, contents, origins, fallbackMascot, partialMascot };
}

export async function saveThemeBuild(ctx: RequestContext, input: In<typeof C.saveThemeBuild>): Promise<z.infer<typeof C.saveThemeBuild.output>> {
  admin(ctx);
  const build = load(ctx, input.id);
  const { manifest, contents, origins, fallbackMascot, partialMascot } = await buildBundle(ctx, build);
  const warnings: Awaited<ReturnType<typeof validateThemeBundle>>['report']['warnings'] = [];
  const validate = () => {
    contents.set('theme.json', Buffer.from(JSON.stringify(manifest)));
    return validateThemeBundle(contents, (sha) => hasStoredThemePicture(ctx.db, sha));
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
  if (fallbackMascot) report.warnings.push({ code: partialMascot ? 'BUILD_PARTIAL_MASCOT' : 'MASCOT_FROM_BASE', path: 'pictures', message: 'The base mascot is used for all five poses. To use your own mascot, choose your own pictures for all five.' });
  if (!pkg || !report.ok) return { theme: null, report };
  if (load(ctx, input.id).version !== build.version) throw conflict('Reload the build before saving', { reason: 'BUILD_CHANGED' });
  const current = currentThemeRevision(ctx.db, pkg.key);
  const expected = current === undefined || input.replace ? current : build.savedRevision ?? undefined;
  const theme = saveBundleDraft(ctx, pkg, report, assets.map((a) => ({ ...a, origin: origins.get(a.id) })), expected, (saved) => {
    bump(ctx, build.id, { savedRevision: saved.revision });
    logChange(ctx, build.id, 'save', { revision: saved.revision });
  });
  return { theme, report };
}

export function deleteThemeBuild(ctx: RequestContext, input: In<typeof C.deleteThemeBuild>) {
  admin(ctx);
  load(ctx, input.id);
  tx(ctx.db, () => {
    ctx.db.delete(themeBuilds).where(eq(themeBuilds.id, input.id)).run();
    logChange(ctx, input.id, 'delete');
  });
  removeBuildDir(ctx.config, input.id);
  return { ok: true as const };
}

/** Restart and daily cleanup also remove orphaned folders (e.g. after restoring an older snapshot). */
export function purgeThemeBuilds(ctx: Pick<AppDeps, 'db' | 'config' | 'now'>) {
  const stale = lt(themeBuilds.updatedAt, ctx.now() - KEEP_MS);
  ctx.db.delete(themeBuilds).where(and(stale, notInArray(themeBuilds.id, ctx.db.select({ id: themeBuildJobs.buildId })
    .from(themeBuildJobs).where(inArray(themeBuildJobs.state, WORKING))))).run();
  const live = new Set(ctx.db.select({ id: themeBuilds.id }).from(themeBuilds).all().map(({ id }) => id));
  for (const id of workDirs(ctx.config)) {
    if (!live.has(id)) removeBuildDir(ctx.config, id);
    else removeOrphanPictures(ctx.config, id, new Set([...picturesOf(ctx.db, id).values()].flatMap((p) => p.file ?? [])));
  }
}

function failJob(ctx: AppDeps, job: Job, failure: Failure) {
  ctx.db.update(themeBuildJobs).set({ state: 'failed', failure }).where(eq(themeBuildJobs.seq, job.seq)).run();
  if (['budget', 'notReady', 'keyRejected', 'rateLimited', 'badModel'].includes(failure)) cancelQueued(ctx.db, job.buildId, job.requestId);
  bump(ctx, job.buildId);
}

function callFailure(error: unknown): Failure {
  if (error instanceof AiCallError) {
    const codes = (error.providerHint ?? '').split(' ');
    if (error.failure === 'BLOCKED') return 'blocked';
    if (error.failure === 'KEY_REJECTED' || codes.includes('invalid_api_key')) return 'keyRejected';
    if (error.failure === 'RATE_LIMITED' || error.httpStatus === 402 ||
        codes.some((c) => ['billing_hard_limit_reached', 'insufficient_quota', 'rate_limit_exceeded'].includes(c))) return 'rateLimited';
    if (error.failure === 'MODEL_NOT_FOUND' || codes.includes('model_not_found')) return 'badModel';
    if (error.detail === 'NOT_AN_IMAGE' && error.sent) return 'unusable';
  }
  return mayHaveCharged(error) ? 'uncertain' : 'provider';
}

type PictureDiagnostic = Pick<AiCallError, 'failure' | 'detail' | 'httpStatus' | 'providerHint'> & { model: string };

async function runJob(deps: AppDeps, job: Job, signal: AbortSignal, log: (entry: PictureDiagnostic) => void) {
  const { db } = deps;
  const user = job.requestedBy ? db.select().from(users).where(eq(users.id, job.requestedBy)).get() : null;
  if (!user || user.role !== 'admin' || user.disabledAt !== null) {
    tx(db, () => failJob(deps, job, 'notReady'));
    return;
  }
  const ctx: RequestContext = { ...deps, user, session: null, student: null, ip: '', actor: { type: 'user', id: user.id, role: 'admin' } };
  const build = load(ctx, job.buildId);
  const pictures = picturesOf(db, build.id);
  const note = pictures.get(job.picture)!.note;
  const plan = buildPrompt(job.picture, build.packageJson, build.textsJson, note);
  const prompt = job.prompt;
  if (prompt === null) {
    tx(db, () => failJob(ctx, job, 'unusable'));
    return;
  }
  const references: ImageInput[] = [];
  for (const id of new Set(plan.references)) {
    if (references.length >= AI_IMAGE_REFERENCES_MAX) break;
    const p = pictures.get(id);
    if (p?.origin !== 'generated') continue;
    const bytes = storedPicture(ctx.config, build.id, p);
    if (bytes) references.push({ bytes, mimeType: 'image/webp' });
  }
  let background = plan.background;
  let image;
  let reserved: ReturnType<typeof reservePictures>;
  for (;;) {
    try {
      promptGuard(db)(prompt);
    } catch {
      tx(db, () => failJob(ctx, job, 'blocked'));
      return;
    }
    try {
      reserved = tx(db, () => {
        const reservation = reservePictures(ctx, { build: { used: () => usedPictures(db, build.id) } });
        db.update(themeBuildJobs).set({ state: 'making', model: reservation.model, reservedDay: reservation.day, refunded: false }).where(eq(themeBuildJobs.seq, job.seq)).run();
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
        references: row.modelsJson.find((m) => m.name === model)?.imageReference === true ? references : [],
      });
      break;
    } catch (error) {
      if (error instanceof AiCallError) {
        const { failure, detail, httpStatus, providerHint } = error;
        log({ failure, detail, httpStatus, providerHint, model });
      }
      const failure = callFailure(error);
      const retry = failure === 'provider' && background === 'transparent' && !signal.aborted &&
        (row.type === 'openai' || row.type === 'openaiCompatible') && isGptImageModel(model) &&
        error instanceof AiCallError && error.httpStatus === 400 && !mayHaveCharged(error) && error.providerHint?.split(' ').includes('background') &&
        user.id === db.select({ id: users.id }).from(users).where(and(eq(users.id, user.id), eq(users.role, 'admin'), sql`${users.disabledAt} is null`)).get()?.id &&
        db.select({ id: themeBuilds.id }).from(themeBuilds).where(eq(themeBuilds.id, build.id)).get();
      tx(db, () => {
        if (!mayHaveCharged(error)) {
          refundPictures(ctx, row.id, user.id, day);
          db.update(themeBuildJobs).set({ refunded: true }).where(eq(themeBuildJobs.seq, job.seq)).run();
        }
        if (!retry) failJob(ctx, job, failure);
      });
      if (!retry) return;
      background = 'opaque'; // Not sent by the adapter. Keep the confirmed prompt, including its plain-ground fallback.
    }
  }
  if (image.inputTokens !== null || image.outputTokens !== null) recordTokens(ctx, reserved.row.id, user.id, { inputTokens: image.inputTokens ?? 0, outputTokens: image.outputTokens ?? 0 });
  if (!db.select({ id: themeBuilds.id }).from(themeBuilds).where(eq(themeBuilds.id, build.id)).get()) return;
  let output: Output[];
  try { output = await finish(ctx, build.id, job.picture, image.bytes, 'generated'); } catch {
    tx(db, () => failJob(ctx, job, 'unusable'));
    return;
  }
  // A delete during a provider call or picture processing must never recreate the build directory.
  if (!db.select({ id: themeBuilds.id }).from(themeBuilds).where(eq(themeBuilds.id, build.id)).get()) return;
  putPictures(ctx, build.id, output, () => db.update(themeBuildJobs).set({ state: 'ready' }).where(eq(themeBuildJobs.seq, job.seq)).run());
}

/** One process owns the DB. Interrupted reservations stay charged and are never dispatched again. */
export function startThemeBuildRunner(deps: AppDeps, report: (code: string, detail?: PictureDiagnostic) => void) {
  const { db } = deps;
  const recover = (restart: boolean) => tx(db, () => {
    const interrupted = db.select().from(themeBuildJobs).where(restart ? inArray(themeBuildJobs.state, WORKING) : eq(themeBuildJobs.state, 'queued')).all();
    for (const job of interrupted) failJob(deps, job, job.state === 'making' ? 'uncertain' : 'cancelled');
  });
  recover(true);

  const running = new Map<string, Promise<void>>();
  const abort = new AbortController();
  let scheduled = false;
  const wake = () => {
    if (scheduled || abort.signal.aborted) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (abort.signal.aborted) return;
      try {
        while (running.size < 2) {
          const blocked = [...running.keys()];
          const job = db.select().from(themeBuildJobs).where(and(eq(themeBuildJobs.state, 'queued'),
            blocked.length ? notInArray(themeBuildJobs.buildId, blocked) : undefined)).orderBy(themeBuildJobs.seq).get();
          if (!job) break;
          const task = runJob(deps, job, abort.signal, (detail) => report('THEME_BUILD_PROVIDER_FAILURE', detail)).catch(() => {
            report('THEME_BUILD_JOB_FAILED');
            try { tx(db, () => failJob(deps, job, 'provider')); } catch { report('THEME_BUILD_STATE_FAILED'); }
          }).finally(() => { running.delete(job.buildId); wake(); });
          running.set(job.buildId, task);
        }
      } catch { report('THEME_BUILD_QUEUE_FAILED'); }
    });
  };
  runners.set(db, wake);
  return async () => {
    abort.abort();
    runners.delete(db);
    try { recover(false); } finally { await Promise.all(running.values()); }
  };
}
