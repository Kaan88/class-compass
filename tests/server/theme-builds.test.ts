/** THM-10 / S61: the paid-job lifecycle and the picture provider's privacy boundary. */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildBase, buildPreview } from '../../src/client/routes/admin/ThemeBuildPreview.tsx';
import { definitionFromPackage } from '../../src/client/themes/custom.tsx';
import { THEMES } from '../../src/client/themes/registry.ts';
import { buildApp } from '../../src/server/app.ts';
import { aiConnections, aiConnectionUsage, auditEvents, classes, schoolSettings, themeAssets, themeBuildJobs, themeBuilds, users } from '../../src/server/db/schema.ts';
import { registeredEndpoints } from '../../src/server/lib/http.ts';
import { usageOf } from '../../src/server/modules/aiConnections/service.ts';
import { PICTURES_AT_ONCE, purgeThemeBuilds } from '../../src/server/modules/themes/builds/service.ts';
import { BUILD_PICTURES, DERIVED_PICTURES, needsIdleMascot, quoteBuildPictures, type ThemeBuild } from '../../src/shared/contracts/themeBuilds.ts';
import type { ThemePackage } from '../../src/shared/themePackage/schema.ts';
import { SLOTS, type PictureSlot } from '../../src/shared/themePackage/slots.ts';
import { FAKE_BLOCK_WORD, FAKE_KEYS, FakeProvider } from '../ai-fake.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { setAi } from '../mcp-helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';

vi.mock('../../src/server/modules/themes/builds/pictures.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/server/modules/themes/builds/pictures.ts')>();
  class CutOffPicture extends real.UnusablePicture {}
  return {
    ...real,
    CutOffPicture,
    finishPicture: async (id: string, bytes: Buffer) => {
      if (id === cutOffFor) throw new CutOffPicture();
      if (id === processPixelsFor) return real.finishPicture(id, bytes).catch((error: unknown) => {
        if (error instanceof real.CutOffPicture) throw new CutOffPicture(error.message);
        throw error;
      });
      pixelActive++;
      peakPixels = Math.max(peakPixels, pixelActive);
      try { return await sizedPicture(id, bytes); } finally { pixelActive--; }
    },
    deriveStrip: async (bytes: Buffer) => {
      stripsDerived++;
      pixelActive++;
      peakPixels = Math.max(peakPixels, pixelActive);
      try { return await sizedPicture('scene.strip', bytes); } finally { pixelActive--; }
    },
  };
});

async function sizedPicture(id: string, bytes: Buffer) {
  const slot = id.replace(/\.\d+$/u, '') as PictureSlot;
  const { size: { w, h }, kind } = SLOTS[slot];
  const { dominant: { r, g, b } } = await sharp(bytes).stats();
  const pixels = Buffer.alloc(w * h * 4);
  const inset = kind === 'cutout' ? 8 : 0;
  for (let y = inset; y < h - inset; y++) {
    for (let x = inset; x < w - inset; x++) pixels.set([r, g, b, 255], 4 * (y * w + x));
  }
  return sharp(pixels, { raw: { width: w, height: h, channels: 4 } }).webp().toBuffer();
}

const BASE = JSON.parse(fs.readFileSync(new URL('../../docs/examples/harbour.theme.json', import.meta.url), 'utf8')) as ThemePackage;
const PREFIX = '/api/admin/theme-builds';
const TEXTS = { mascot: 'a fox with a scarf', scene: 'a bay at dawn', style: 'soft cut paper' };
const source = (key = 'paper-bay', patch: Partial<ThemePackage> = {}) => JSON.stringify({ ...BASE, key, ...patch });
const picture = (b: ThemeBuild, id: string) => b.pictures.find((p) => p.id === id)!;
const route = (id: string) => `${PREFIX}/${id}`;
const pic = (id: string, p: string) => `${route(id)}/pictures/${p}`;
let env: TestEnv, s: School, fake: FakeProvider, dir: string, connectionId: string;
const logs: string[] = [];
const independent = BUILD_PICTURES.filter((p) => !needsIdleMascot(p) && !DERIVED_PICTURES.includes(p) && p !== 'counter.filled');
let cutOffFor: string | undefined;
let processPixelsFor: string | undefined;
let pixelActive = 0, peakPixels = 0, stripsDerived = 0;

beforeEach(async () => {
  logs.length = 0;
  cutOffFor = processPixelsFor = undefined;
  pixelActive = peakPixels = stripsDerived = 0;
  fs.mkdirSync('data-test', { recursive: true });
  dir = fs.mkdtempSync(path.resolve('data-test/s61-'));
  fake = new FakeProvider();
  const base = await fake.start();
  env = await makeEnv({ DATA_DIR: dir }, { aiProviderUrls: { openai: `${base}/v1` }, logStream: { write: (line) => logs.push(line) } });
  s = await buildSchool(env);
  connectionId = (await ok(s.admin.post('/api/admin/ai-connections', {
    type: 'openai', name: 'Fake picture connection', models: ['gpt-image-1'], apiKey: FAKE_KEYS.openai, kvkkConfirmed: true,
  }))).id;
  expect(await ok(s.admin.post(`/api/admin/ai-connections/${connectionId}/test-pictures`, { model: 'gpt-image-1' }))).toMatchObject({ ok: true, imageReference: true });
  await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureConnectionId: connectionId, pictureModel: 'gpt-image-1' }));
  fake.requests.length = 0;
});
afterEach(async () => {
  await env?.app.close();
  await fake?.close();
  env?.db.$client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const create = async (key?: string): Promise<ThemeBuild> => ok(s.admin.post(PREFIX, { source: source(key), texts: TEXTS }));
const get = async (id: string): Promise<ThemeBuild> => ok(s.admin.get(route(id)));
const make = (b: ThemeBuild, pictures: string[], opId = randomUUID()) =>
  s.admin.post(`${route(b.id)}/make`, { pictures, opId, version: b.version, maker: b.maker });
async function complete(id: string) {
  return vi.waitFor(async () => {
    const b = await get(id);
    expect(b.working).toBe(0);
    return b;
  }, { timeout: 6000 });
}
const posted = () => fake.requests.filter((r) => r.path.includes('/images/'));
const auditOf = (id: string) => env.db.select().from(auditEvents).where(eq(auditEvents.entityId, id)).all();
const jobs = (id: string) => env.db.select().from(themeBuildJobs).where(eq(themeBuildJobs.buildId, id)).orderBy(themeBuildJobs.seq).all();
const totalUsage = () => usageOf(env.deps, connectionId, s.adminUser.id).monthImages;

async function upload(b: ThemeBuild, p: string, rights = 'yes'): Promise<ThemeBuild> {
  const png = await sharp({ create: { width: 6, height: 8, channels: 3, background: '#f22680' } }).png().toBuffer();
  return ok(uploadRequest(b, p, rights, png));
}
function uploadRequest(b: ThemeBuild, p: string, rights: string, png: Buffer) {
  const boundary = 'fictional-theme-picture';
  return s.admin.req('POST', `${pic(b.id, p)}/upload?rights=${rights}`, Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="fictional.png"\r\nContent-Type: image/png\r\n\r\n`),
    png, Buffer.from(`\r\n--${boundary}--\r\n`),
  ]), { 'content-type': `multipart/form-data; boundary=${boundary}` });
}

async function read(b: ThemeBuild, p: string) {
  return env.app.inject({
    url: `${pic(b.id, p)}/${picture(b, p).sha}.webp`,
    headers: { cookie: [...s.admin.cookies].map(([k, v]) => `${k}=${v}`).join('; ') },
  });
}

function holdCalls() {
  const releases: Array<() => void> = [];
  fake.override = (r, response) => {
    if (!r.path.includes('/images/')) return false;
    releases.push(() => fake.answer(r, response));
    return true;
  };
  return releases;
}

const THROTTLED = 'an invented bronze trim';
function holdThrottledCalls() {
  const calls: { tracked: boolean; answered: boolean; send: (refusal?: string, status?: number | 'lost answer') => void }[] = [];
  fake.override = (req, res) => {
    if (!req.path.includes('/images/')) return false;
    const entry = {
      tracked: !!req.body?.prompt?.includes(THROTTLED), answered: false,
      send: (refusal?: string, status: number | 'lost answer' = 429) => {
        if (entry.answered) return;
        entry.answered = true;
        if (status === 'lost answer') res.destroy();
        else if (refusal) {
          const error = refusal === 'background' ? { code: 'unsupported_value', param: 'background' } : { code: refusal };
          res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ error }));
        } else fake.answer(req, res);
      },
    };
    calls.push(entry);
    return true;
  };
  return calls;
}

function assertNameRefusal(result: { status: number; body: unknown }, marker: string) {
  expect(result.status).toBe(400);
  expect(result.body).toMatchObject({ error: { details: { reason: 'NAME_IN_PROMPT' } } });
  expect(JSON.stringify(result.body)).not.toContain(marker);
}

describe('S61 theme build server', () => {
  it('saves accepted generated wings as flap on their file, not as an override for its slot', async () => {
    const id = 'ambient.sprites.1';
    let build = await create();
    await ok(make(build, [id]));
    build = await complete(build.id);
    expect(picture(build, id)).toMatchObject({ origin: 'generated', autoFlap: true });
    await ok(s.admin.post(`${route(build.id)}/save`));
    const saved = await ok(s.admin.get(`/api/admin/themes/${build.key}?revision=1`));
    expect(saved.package.pictures['ambient.sprites'][1]).toEqual({ file: 'assets/ambient.sprites.1.webp', autoMove: 'flap' });
    expect(saved.package.ambient?.moves?.[1]).toBeUndefined();
    await ok(s.admin.del(route(build.id)));
    build = await ok(s.admin.post(`${PREFIX}/resume`, { key: build.key, revision: 1 }));
    expect(picture(build, id).autoFlap).toBe(true);

    build = await upload(build, id);
    expect(picture(build, id).autoFlap).toBeUndefined();
    await ok(s.admin.post(`${route(build.id)}/save`));
    const replaced = await ok(s.admin.get(`/api/admin/themes/${build.key}?revision=2`));
    expect(replaced.package.pictures['ambient.sprites'][1]).toEqual({ file: 'assets/ambient.sprites.1.webp' });

    await ok(s.admin.patch(pic(build.id, id), { choice: 'base' }));
    await ok(s.admin.post(`${route(build.id)}/save`));
    const borrowed = await ok(s.admin.get(`/api/admin/themes/${build.key}?revision=3`));
    expect(borrowed.package.pictures['ambient.sprites'][1]).toEqual({ from: BASE.base });
    expect(borrowed.package.ambient?.moves?.[1]).toBeUndefined();
  });

  it('THM-10 D-373: generates a requested microphone without wing motion and quotes it exactly', async () => {
    const id = 'ambient.sprites.1';
    let b = await create();
    b = await ok(s.admin.patch(pic(b.id, id), { note: 'a mic. Palette: #112233, #445566' }));
    const prompt = picture(b, id).prompt;
    expect(prompt).toContain('a mic');
    expect(prompt).not.toContain('both wings equally spread');
    await ok(make(b, [id]));
    b = await complete(b.id);
    expect(posted()[0]?.body).toMatchObject({ prompt, size: '1024x1024' });
    expect(picture(b, id).state).toBe('ready');
    expect(picture(b, id).autoFlap).toBeUndefined();
    expect((await ok(s.admin.get(`${route(b.id)}/look`))).stalePictures).not.toContain(id);
    await ok(s.admin.post(`${route(b.id)}/save`));
    const saved = await ok(s.admin.get(`/api/admin/themes/${b.key}?revision=1`));
    expect(saved.package.pictures['ambient.sprites'][1]).toEqual({ file: 'assets/ambient.sprites.1.webp' });
  });

  it('creates, makes, saves and publishes; stores origins and compacts sprites, with an all-base fallback for a partial mascot', async () => {
    let b = await create();
    expect(picture(b, 'scene.back')).toMatchObject({ state: 'empty', choice: 'base' });
    expect((await s.admin.get(PREFIX)).body).toMatchObject({ builds: [{ id: b.id }], notReady: null });
    const { headers } = await s.admin.get(route(b.id));
    expect(typeof headers.etag).toBe('string');
    expect((await s.admin.req('GET', route(b.id), undefined, { 'if-none-match': headers.etag as string })).status).toBe(304);
    expect((await s.admin.post(PREFIX, { source: source(), texts: TEXTS })).status).toBe(409);
    b = await ok(s.admin.patch(pic(b.id, 'counter.filled'), { choice: 'none' }));
    b = await upload(b, 'counter.filled');
    expect(picture(b, 'counter.filled')).toMatchObject({ origin: 'uploaded', choice: 'own', state: 'ready' });
    const uploaded = await read(b, 'counter.filled');
    expect(uploaded.statusCode).toBe(200);
    expect(uploaded.headers).toMatchObject({ 'cache-control': 'no-store', 'content-type': 'image/webp', 'content-security-policy': 'sandbox', 'x-content-type-options': 'nosniff' });
    const opId = randomUUID();
    const slots = ['scene.back', 'ambient.sprites.2'];
    const queued = await ok(make(b, slots, opId));
    expect(queued.working).toBe(slots.length);
    b = await complete(b.id);
    expect((await ok(make(b, slots, opId))).version).toBe(b.version);
    expect(b.used).toBe(slots.length);
    expect(picture(b, 'scene.back')).toMatchObject({ origin: 'generated', choice: 'own', state: 'ready', attempts: 1 });
    expect(picture(b, 'scene.strip')).toMatchObject({ origin: 'derived', choice: 'own', state: 'ready', prompt: null });
    expect(posted().map((r) => r.path)).toEqual(Array(slots.length).fill('/v1/images/generations'));
    for (const request of posted()) {
      expect(request.raw.includes(uploaded.rawPayload)).toBe(false);
      expect(request.raw.includes(picture(b, 'counter.filled').sha!)).toBe(false);
    }
    expect(jobs(b.id).map((j) => j.picture)).toEqual(slots);
    // A partial mascot can still come from a free upload, but must never be bought.
    b = await upload(b, 'mascot.cheer');
    await ok(s.admin.patch(pic(b.id, 'ambient.sprites.0'), { choice: 'none' }));
    const other = await create('other-paper-bay');
    await ok(make(other, ['counter.empty']));
    await complete(other.id);
    expect(posted().at(-1)?.path).toBe('/v1/images/generations');

    const saved = await ok(s.admin.post(`${route(b.id)}/save`));
    expect(saved.report.warnings).toContainEqual(expect.objectContaining({ code: 'BUILD_PARTIAL_MASCOT' }));
    expect(saved.theme).toMatchObject({ key: b.key, status: 'draft', revision: 1, publishedRevision: null });
    expect((await s.admin.get(`/api/themes/custom/${b.key}`)).status).toBe(404);
    const draft = await ok(s.admin.get(`/api/admin/themes/${b.key}`));
    expect(draft.package.pictures).toMatchObject({
      'mascot.cheer': { from: BASE.base },
      'ambient.sprites': [{ from: BASE.base }, { file: 'assets/ambient.sprites.1.webp' }],
    });
    expect(Object.fromEntries(env.db.select().from(themeAssets).all().map((a) => [a.slot, a.origin]))).toEqual({
      'scene.back': 'generated', 'scene.strip': 'generated', 'ambient.sprites.1': 'generated', 'counter.filled': 'uploaded',
    });
    expect((await ok(s.admin.post(`${route(b.id)}/save`))).theme).toMatchObject({ revision: 2 });
    const { reviewDigest } = await ok(s.admin.get(`/api/admin/themes/${b.key}?revision=2`));
    expect(await ok(s.admin.post(`/api/admin/themes/${b.key}/publish`, { revision: 2, reviewed: true, reviewDigest }))).toMatchObject({ status: 'enabled', publishedRevision: 2 });
    expect((await s.admin.get(`/api/themes/custom/${b.key}`)).status).toBe(200);
    const work = path.join(dir, 'theme-work', b.id);
    expect(fs.readdirSync(work)).toHaveLength(5);
    await ok(s.admin.del(route(b.id)));
    expect(fs.existsSync(work)).toBe(false);
    expect(jobs(b.id)).toEqual([]);
    expect(auditOf(b.id).map((a) => a.action)).toEqual(['themeBuild.create', 'themeBuild.choice', 'themeBuild.upload', 'themeBuild.make', 'themeBuild.upload', 'themeBuild.choice', 'themeBuild.save', 'themeBuild.save', 'themeBuild.delete']);
    expect(JSON.parse(auditOf(b.id).find((a) => a.action === 'themeBuild.upload')!.afterJson!)).toMatchObject({ rights: 'yes', picture: 'counter.filled' });
    expect(JSON.parse(auditOf(b.id).find((a) => a.action === 'themeBuild.make')!.afterJson!)).toMatchObject({ count: slots.length, pictures: slots });
    expect(logs.join('')).not.toContain(TEXTS.mascot);
  });

  it('keeps an uploaded strip, removes work older than 30 days, and treats restored missing files as empty', async () => {
    let b = await create();
    b = await upload(b, 'scene.strip');
    const original = picture(b, 'scene.strip').sha;
    await ok(make(b, ['scene.back']));
    b = await complete(b.id);
    expect(picture(b, 'scene.strip')).toMatchObject({ sha: original, origin: 'uploaded' });
    await ok(s.admin.post(`${route(b.id)}/save`));
    expect(env.db.select().from(themeAssets).all().find((a) => a.slot === 'scene.strip')?.origin).toBe('uploaded');

    const work = path.join(dir, 'theme-work', b.id);
    fs.rmSync(work, { recursive: true });
    b = await get(b.id);
    expect(picture(b, 'scene.back')).toMatchObject({ state: 'empty', sha: null, origin: null, choice: 'base' });
    expect((await s.admin.get(`${pic(b.id, 'scene.strip')}/${original}.webp`)).status).toBe(404);
    const orphan = path.join(dir, 'theme-work', randomUUID());
    fs.mkdirSync(orphan, { recursive: true });
    env.clock.advance(30 * 86_400_000 + 1);
    purgeThemeBuilds(env.deps);
    expect(env.db.select().from(themeBuilds).all()).toEqual([]);
    expect(fs.existsSync(orphan)).toBe(false);
    expect(auditOf(b.id).at(-1)).toMatchObject({ action: 'themeBuild.purge', actorType: 'system', beforeJson: null, afterJson: null });
  });

  it('never re-dispatches any making or queued job after a simulated crash', async () => {
    const b = await create(), opId = randomUUID();
    const release = holdCalls();
    const slots = independent.slice(0, PICTURES_AT_ONCE + 1);
    await ok(make(b, slots, opId));
    await vi.waitFor(() => expect(release).toHaveLength(PICTURES_AT_ONCE));
    await env.app.close();
    // Simulate the persisted rows before graceful shutdown, including rows from before the migration.
    const rows = jobs(b.id);
    for (const [i, job] of rows.entries()) {
      env.db.update(themeBuildJobs).set({
        state: i < PICTURES_AT_ONCE ? 'making' : 'queued', failure: null, connectionId: null, promptWords: null,
      }).where(eq(themeBuildJobs.seq, job.seq)).run();
    }
    env.app = await buildApp(env.deps);
    await env.app.ready();
    const restored = await get(b.id);
    expect(restored.used).toBe(PICTURES_AT_ONCE);
    expect(slots.map((id) => picture(restored, id).failure)).toEqual([...Array(PICTURES_AT_ONCE).fill('uncertain'), 'cancelled']);
    expect((await ok(make(b, slots, opId))).working).toBe(0);
    expect(posted()).toHaveLength(PICTURES_AT_ONCE);
  });

  it('THM-10: cancels several waiting pictures unpaid after a 60-day restart', async () => {
    let b = await create();
    const slots = independent.slice(0, PICTURES_AT_ONCE + 2);
    b = await ok(s.admin.patch(pic(b.id, slots[0]!), { note: THROTTLED }));
    const before = totalUsage(), calls = holdThrottledCalls();
    try {
      await ok(make(b, slots));
      await vi.waitFor(() => expect(calls).toHaveLength(PICTURES_AT_ONCE));
      calls.find((c) => c.tracked)!.send('rate_limit_exceeded');
      await vi.waitFor(() => expect(jobs(b.id)[0]).toMatchObject({ state: 'queued', refunded: true }));
      const waiting = jobs(b.id).filter((j) => j.state === 'queued');
      expect(waiting).toHaveLength(3);
      expect(totalUsage() - before).toBe(PICTURES_AT_ONCE - 1);
      await env.app.close();

      // Restore the waiting rows as they were in a backup taken before shutdown.
      for (const { seq } of waiting) {
        env.db.update(themeBuildJobs).set({ state: 'queued', failure: null }).where(eq(themeBuildJobs.seq, seq)).run();
      }
      const usage = env.db.select().from(aiConnectionUsage).all();
      fake.override = null;
      fake.requests.length = 0;
      env.clock.t += 60 * 86_400_000;
      env.app = await buildApp(env.deps);
      await env.app.ready();

      await vi.waitFor(() => expect(jobs(b.id).some((j) => j.state === 'queued' || j.state === 'making')).toBe(false));
      expect(posted().length).toBe(0);
      for (const { seq, reservedDay, refunded } of waiting) {
        expect(jobs(b.id).find((j) => j.seq === seq)).toMatchObject({ state: 'failed', failure: 'cancelled', reservedDay, refunded });
      }
      expect(env.db.select().from(aiConnectionUsage).all()).toEqual(usage);
      expect(totalUsage()).toBe(0);
    } finally {
      fake.override = null;
      calls.forEach((c) => c.send());
    }
  });

  it('fills the shared concurrency limit from one build and Stop drops only waiting jobs', async () => {
    const a = await create(), b = await create('other-paper-bay');
    const release = holdCalls();
    const slots = ['scene.back', ...independent.filter((id) => id !== 'scene.back')].slice(0, PICTURES_AT_ONCE + 1);
    await ok(make(a, slots));
    await ok(make(b, ['scene.back']));
    try {
      await vi.waitFor(() => expect(release).toHaveLength(PICTURES_AT_ONCE));
      expect(picture(await get(b.id), 'scene.back').state).toBe('queued');
      const cancelled = await ok(s.admin.post(`${route(a.id)}/cancel`));
      expect(cancelled.used).toBe(PICTURES_AT_ONCE);
      for (const id of slots.slice(0, -1)) expect(picture(cancelled, id).state).toBe('making');
      expect(picture(cancelled, slots.at(-1)!).failure).toBe('cancelled');
    } finally {
      fake.override = null;
      release.forEach((send) => send());
    }
    await Promise.all([complete(a.id), complete(b.id)]);
    expect(posted()).toHaveLength(PICTURES_AT_ONCE + 1);
    expect(peakPixels).toBe(1);
    expect(stripsDerived).toBe(2); // One strip per scene, no paid strip job.
  });

  it('also fills the limit with pictures from different builds', async () => {
    const builds = await Promise.all(Array.from({ length: PICTURES_AT_ONCE + 1 }, (_, i) => create(`parallel-bay-${i}`)));
    const release = holdCalls();
    try {
      for (const b of builds) await ok(make(b, ['counter.empty']));
      await vi.waitFor(() => expect(release).toHaveLength(PICTURES_AT_ONCE));
      const states = builds.map((b) => jobs(b.id)[0]?.state);
      expect(states).toEqual([...Array(PICTURES_AT_ONCE).fill('making'), 'queued']);
    } finally {
      fake.override = null;
      release.forEach((send) => send());
    }
    await Promise.all(builds.map((b) => complete(b.id)));
    expect(posted()).toHaveLength(builds.length);
  });

  it('quotes the remaining allowances and refuses a stale or newly over-budget confirmation without queuing', async () => {
    const b = await create();
    const before = totalUsage();
    expect(b.left).toEqual({ today: 60 - before, month: 150 - before, build: 60, limits: { today: 60, month: 150, build: 60 } });
    const changed: ThemeBuild = await ok(s.admin.patch(pic(b.id, 'counter.empty'), { note: 'a red button' }));
    const opId = randomUUID();
    expect((await s.admin.post(`${route(b.id)}/make`, { pictures: ['counter.empty'], opId, maker: b.maker })).status).toBe(400);
    const stale = await make(b, ['counter.empty'], opId);
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ error: { details: { reason: 'BUILD_CHANGED' } } });
    await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureBuildLimit: 1 }));
    const tooMany = await make(changed, ['counter.empty', 'counter.filled'], opId);
    expect(tooMany.status).toBe(409);
    expect(tooMany.body).toMatchObject({ error: { details: { reason: 'BUILD_LIMIT_CHANGED', available: 1 } } });
    expect(jobs(b.id)).toEqual([]);
    expect(posted()).toEqual([]);
    await ok(make(changed, ['counter.empty'], opId));
    const finished = await complete(b.id);
    expect(finished.left).toEqual({ today: 59 - before, month: 149 - before, build: 0, limits: { today: 60, month: 150, build: 1 } });
    const replay = await ok(make(changed, ['counter.empty'], opId));
    expect(replay.version).toBe(finished.version);
    expect(jobs(b.id)).toHaveLength(1);
    expect(posted()).toHaveLength(1);
  });

  it('waits for a generated reference, then sends the exact confirmed prompt despite subsequent edits', async () => {
    const b = await create();
    const release = holdCalls();
    let confirmed: ThemeBuild['pictures'][number] | undefined;
    try {
      await ok(make(b, ['counter.empty']));
      await vi.waitFor(() => expect(release).toHaveLength(1));
      const waiting = await get(b.id);
      confirmed = picture(waiting, 'counter.filled');
      expect(confirmed.reference).toBe('sent');
      await ok(make(waiting, ['counter.filled']));
      await ok(s.admin.patch(pic(b.id, 'counter.filled'), { note: 'a newly added copper rim', choice: 'base' }));
      expect(jobs(b.id)[1]).toMatchObject({ state: 'queued', prompt: confirmed.prompt, referenceSeq: jobs(b.id)[0]!.seq });
      expect(picture(await get(b.id), 'counter.filled').prompt).toBe(confirmed.prompt);
      expect(posted()).toHaveLength(1);
    } finally {
      fake.override = null;
      release.forEach((send) => send());
    }
    const finished = await complete(b.id);
    expect(posted()).toHaveLength(2);
    expect(posted()[1]?.path).toBe('/v1/images/edits');
    expect(posted()[1]?.raw.includes((await read(finished, 'counter.empty')).rawPayload)).toBe(true);
    expect(posted()[1]?.raw.toString()).toContain(confirmed!.prompt);
    expect(posted()[1]?.raw.toString()).not.toContain('newly added');
    expect(picture(finished, 'counter.filled').choice).toBe('base');
  });

  it.each([true, false])('never buys a dependent whose same-request anchor failed (references: %s)', async (supportsReference) => {
    if (!supportsReference) {
      const where = eq(aiConnections.id, connectionId);
      const { modelsJson } = env.db.select().from(aiConnections).where(where).get()!;
      env.db.update(aiConnections).set({ modelsJson: modelsJson.map((m) => ({ ...m, imageReference: false })) }).where(where).run();
    }
    const b = await create();
    fake.override = (req, res) => {
      if (!req.path.includes('/images/')) return false;
      res.writeHead(400).end('{}');
      return true;
    };
    const preview = picture(b, 'counter.filled');
    expect(preview.reference).toBe('missing');
    expect(preview.prompt).not.toContain('Match the empty counter');
    const queued: ThemeBuild = await ok(make(b, ['counter.filled', 'counter.empty']));
    const [anchor, dependent] = jobs(b.id);
    expect(anchor?.picture).toBe('counter.empty');
    expect(dependent).toMatchObject({ picture: 'counter.filled', ...(supportsReference ? { referenceSeq: anchor?.seq } : { afterSeq: anchor?.seq }) });
    const plan = quoteBuildPictures(b.pictures.filter((p) => p.id.startsWith('counter.')));
    const planned = picture(queued, 'counter.filled');
    expect(planned.reference).toBe(supportsReference ? 'sent' : 'missing');
    expect(planned.prompt).toBe(dependent?.prompt);
    expect(planned.prompt).toBe(plan.find((p) => p.id === 'counter.filled')?.prompt);
    const finished = await complete(b.id);
    expect(picture(finished, 'counter.empty').failure).toBe('provider');
    expect(picture(finished, 'counter.filled')).toMatchObject({ failure: 'cancelled', attempts: 0 });
    expect(posted()).toHaveLength(1);
    expect(finished.used).toBe(0);
  });

  it('saves again after deletion but requires explicit replacement after re-import', async () => {
    const b = await create();
    const save = (replace?: number) => s.admin.post(`${route(b.id)}/save`, { replace });
    const themePath = `/api/admin/themes/${b.key}`;
    expect((await ok(save())).theme).toMatchObject({ status: 'draft', revision: 1 });
    await ok(s.admin.req('DELETE', themePath, { confirm: b.key }));
    expect((await ok(save())).theme).toMatchObject({ status: 'draft', revision: 2 });
    await ok(s.admin.req('DELETE', themePath, { confirm: b.key }));
    const name = { en: 'Replacement draft', tr: 'Yeni taslak' };
    await ok(s.admin.post('/api/admin/themes', { source: source(b.key, { name }) }));
    const lookPath = `${route(b.id)}/look`;
    const look = await ok(s.admin.get(lookPath));
    await ok(s.admin.patch(lookPath, { version: look.version, edit: { kind: 'set', look: { ...look.look, patternOpacity: 0 } } }));
    const refused = await save();
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ error: { details: { reason: 'THEME_REVISION_CHANGED', revision: 3 } } });
    expect((await ok(s.admin.get(themePath))).summary).toMatchObject({ revision: 3, name });
    await ok(s.admin.put(themePath, { source: source(b.key, { name }), revision: 3 }));
    const stale = await save(3);
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ error: { details: { reason: 'THEME_REVISION_CHANGED', revision: 4 } } });
    expect((await ok(save(4))).theme).toMatchObject({ status: 'draft', revision: 5, name: b.name });
  });

  it.each([
    [401, 'invalid_api_key', 'keyRejected'],
    [429, 'insufficient_quota', 'rateLimited'],
    [402, 'payment_required', 'rateLimited'],
    [400, 'billing_hard_limit_reached', 'rateLimited'],
    [404, 'model_not_found', 'badModel'],
  ] as const)('cancels the rest of the batch on HTTP %s (%s)', async (status, code, failure) => {
    const b = await create();
    const before = totalUsage();
    const privateReply = 'PRIVATE-PROVIDER-MESSAGE';
    fake.override = (req, res) => {
      if (!req.path.includes('/images/')) return false;
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { code, message: privateReply } }));
      return true;
    };
    const slots = independent.slice(0, PICTURES_AT_ONCE + 1);
    await ok(make(b, slots));
    const finished = await complete(b.id);
    for (const pictureId of slots.slice(0, -1)) expect(picture(finished, pictureId).failure).toBe(failure);
    expect(picture(finished, slots.at(-1)!)).toMatchObject({ failure: 'cancelled', attempts: 0 });
    expect(posted()).toHaveLength(PICTURES_AT_ONCE);
    expect(totalUsage()).toBe(before);
    const diagnostic = logs.map((line) => JSON.parse(line)).find((line) => line.code === 'THEME_BUILD_PROVIDER_FAILURE');
    expect(diagnostic).toMatchObject({ httpStatus: status, model: 'gpt-image-1' });
    expect(logs.join('')).not.toContain(privateReply);
    expect(logs.join('')).not.toContain(TEXTS.mascot);
  });

  it.each(['resume', 'credit refusal', 'stop'] as const)('handles HTTP 429 with other jobs running: %s', async (scenario) => {
    let b = await create();
    const slots = independent.slice(0, PICTURES_AT_ONCE + 1);
    const trackedId = slots[0]!, tail = slots.at(-1)!;
    b = await ok(s.admin.patch(pic(b.id, trackedId), { note: THROTTLED }));
    const opId = randomUUID(), before = totalUsage();
    const calls = holdThrottledCalls();
    const trackedJob = () => jobs(b.id).find((job) => job.picture === trackedId)!;
    try {
      await ok(make(b, slots, opId));
      await vi.waitFor(() => expect(calls).toHaveLength(PICTURES_AT_ONCE));
      expect(totalUsage() - before).toBe(PICTURES_AT_ONCE);
      const seq = trackedJob().seq;
      calls.find((c) => c.tracked)!.send(scenario === 'credit refusal' ? 'insufficient_quota' : 'rate_limit_exceeded');
      await vi.waitFor(() => expect(trackedJob().refunded).toBe(true));
      expect(totalUsage() - before).toBe(PICTURES_AT_ONCE - 1);
      expect(calls).toHaveLength(PICTURES_AT_ONCE);
      if (PICTURES_AT_ONCE === 1 || scenario === 'credit refusal') {
        expect(trackedJob()).toMatchObject({ state: 'failed', failure: 'rateLimited', seq, opId });
        expect(jobs(b.id).find((job) => job.picture === tail)?.failure).toBe('cancelled');
      } else {
        expect(trackedJob()).toMatchObject({ state: 'queued', failure: null, seq, opId });
        expect(jobs(b.id).find((job) => job.picture === tail)?.state).toBe('queued');
        if (scenario === 'stop') {
          const stopped: ThemeBuild = await ok(s.admin.post(`${route(b.id)}/cancel`));
          expect(stopped.used).toBe(PICTURES_AT_ONCE - 1);
          expect(trackedJob()).toMatchObject({ state: 'failed', failure: 'cancelled', seq });
          expect(picture(stopped, tail).failure).toBe('cancelled');
        } else {
          calls.find((c) => !c.tracked)!.send();
          await vi.waitFor(() => expect(calls).toHaveLength(PICTURES_AT_ONCE + 2));
          expect(trackedJob()).toMatchObject({ state: 'making', refunded: false, seq, opId });
          expect(calls.slice(PICTURES_AT_ONCE).map((c) => c.tracked).sort()).toEqual([false, true]);
          expect(totalUsage() - before).toBe(PICTURES_AT_ONCE + 1);
        }
      }
    } finally {
      fake.override = null;
      calls.forEach((c) => c.send());
    }
    const finished = await complete(b.id);
    const resumed = PICTURES_AT_ONCE > 1 && scenario === 'resume';
    expect(finished.used).toBe(PICTURES_AT_ONCE - 1 + (resumed ? 2 : 0));
    expect(posted()).toHaveLength(PICTURES_AT_ONCE + (resumed ? 2 : 0));
    expect(jobs(b.id)).toHaveLength(slots.length);
    expect(trackedJob().state).toBe(resumed ? 'ready' : 'failed');
  });

  it.each(['Stop before 429', 'HTTP 402 before 429', 'Stop before background refusal'] as const)(
    'does not resend an in-flight refusal after cancellation: %s', async (scenario) => {
      let b = await create();
      const slots = ['mascot.idle', ...independent.filter((id) => id !== 'mascot.idle').slice(0, 2)];
      // All in flight: cancellation cannot be inferred from a cancelled queue row.
      b = await ok(s.admin.patch(pic(b.id, 'mascot.idle'), { note: THROTTLED }));
      const before = totalUsage(), calls = holdThrottledCalls();
      const creditRefusal = scenario === 'HTTP 402 before 429';
      const backgroundRefusal = scenario === 'Stop before background refusal';
      try {
        await ok(make(b, slots));
        await vi.waitFor(() => expect(calls).toHaveLength(slots.length));
        expect(totalUsage() - before).toBe(slots.length);
        if (creditRefusal) {
          calls.find((c) => !c.tracked)!.send('payment_required', 402);
          await vi.waitFor(() => expect(jobs(b.id).slice(1).filter((job) => job.failure === 'rateLimited')).toHaveLength(1));
        } else {
          const stopped: ThemeBuild = await ok(s.admin.post(`${route(b.id)}/cancel`));
          expect(stopped.working).toBe(slots.length);
        }

        calls.find((c) => c.tracked)!.send(backgroundRefusal ? 'background' : 'rate_limit_exceeded', backgroundRefusal ? 400 : 429);
        await vi.waitFor(() => expect(jobs(b.id)[0]?.refunded || calls.length > slots.length).toBe(true));
        expect(calls).toHaveLength(slots.length);
        expect(jobs(b.id)[0]).toMatchObject({ state: 'failed', failure: backgroundRefusal ? 'provider' : 'rateLimited', refunded: true });
        expect(totalUsage() - before).toBe(creditRefusal ? 1 : 2);
      } finally {
        fake.override = null;
        calls.forEach((c) => c.send());
      }
      const done = await complete(b.id);
      expect(slots.slice(1).filter((id) => picture(done, id).state === 'ready')).toHaveLength(creditRefusal ? 1 : 2);
      expect(done.used).toBe(creditRefusal ? 1 : 2);
      expect(posted()).toHaveLength(slots.length);
    },
  );

  it('keeps a queued 429 put-back refunded across crash recovery without re-sending it', async () => {
    let b = await create();
    const slots = independent.slice(0, PICTURES_AT_ONCE + 1), opId = randomUUID();
    b = await ok(s.admin.patch(pic(b.id, slots[0]!), { note: THROTTLED }));
    const before = totalUsage(), calls = holdThrottledCalls();
    try {
      await ok(make(b, slots, opId));
      await vi.waitFor(() => expect(calls).toHaveLength(PICTURES_AT_ONCE));
      calls.find((c) => c.tracked)!.send('rate_limit_exceeded');
      await vi.waitFor(() => expect(jobs(b.id)[0]).toMatchObject({ state: 'queued', refunded: true }));
      expect(totalUsage() - before).toBe(PICTURES_AT_ONCE - 1);
      const snapshot = jobs(b.id);
      await env.app.close();
      // Restore the durable queue as it looked before graceful shutdown, to exercise startup recovery.
      for (const { seq, state, failure } of snapshot) {
        env.db.update(themeBuildJobs).set({ state, failure }).where(eq(themeBuildJobs.seq, seq)).run();
      }
      env.app = await buildApp(env.deps);
      await env.app.ready();
      const restored = await get(b.id);
      expect(picture(restored, slots[0]!)).toMatchObject({ failure: 'cancelled', attempts: 1 });
      for (const id of slots.slice(1, -1)) expect(picture(restored, id).failure).toBe('uncertain');
      expect(picture(restored, slots.at(-1)!)).toMatchObject({ failure: 'cancelled', attempts: 0 });
      expect(restored.used).toBe(PICTURES_AT_ONCE - 1);
      expect(totalUsage() - before).toBe(PICTURES_AT_ONCE - 1);
      expect((await ok(make(b, slots, opId))).working).toBe(0);
      expect(posted()).toHaveLength(PICTURES_AT_ONCE);
    } finally {
      fake.override = null;
      calls.forEach((c) => c.send());
    }
  });

  it('does not put back a HTTP 429 when no other job is running', async () => {
    let b = await create();
    const before = totalUsage();
    b = await ok(s.admin.patch(pic(b.id, 'mascot.idle'), { note: THROTTLED }));
    const calls = holdThrottledCalls();
    try {
      await ok(make(b, ['mascot.idle', 'mascot.cheer']));
      await vi.waitFor(() => expect(calls).toHaveLength(1));
      expect(totalUsage() - before).toBe(1);
      calls[0]!.send('rate_limit_exceeded');
      const finished = await complete(b.id);
      expect(picture(finished, 'mascot.idle').failure).toBe('rateLimited');
      expect(picture(finished, 'mascot.cheer').failure).toBe('cancelled');
      expect(finished.used).toBe(0);
      expect(totalUsage()).toBe(before);
      expect(posted()).toHaveLength(1);
    } finally {
      fake.override = null;
      calls.forEach((c) => c.send());
    }
  });

  it('puts back a rate refusal at most three times, gated on a different job ending each time', async () => {
    let b = await create();
    const before = totalUsage(), slots = independent.slice(0, PICTURES_AT_ONCE + 4);
    const trackedId = slots[0]!;
    b = await ok(s.admin.patch(pic(b.id, trackedId), { note: THROTTLED }));
    const calls = holdThrottledCalls();
    const trackedJob = () => jobs(b.id).find((job) => job.picture === trackedId)!;
    try {
      await ok(make(b, slots));
      const putBacks = PICTURES_AT_ONCE > 1 ? 3 : 0;
      for (let i = 0; i <= putBacks; i++) {
        await vi.waitFor(() => expect(calls.filter((c) => c.tracked)).toHaveLength(i + 1));
        await vi.waitFor(() => expect(calls.filter((c) => !c.tracked)).toHaveLength(PICTURES_AT_ONCE - 1 + i));
        expect(totalUsage() - before).toBe(PICTURES_AT_ONCE + i);
        calls.findLast((c) => c.tracked)!.send('rate_limit_exceeded');
        await vi.waitFor(() => expect(trackedJob().refunded).toBe(true));
        expect(totalUsage() - before).toBe(PICTURES_AT_ONCE - 1 + i);
        if (i < putBacks) {
          expect(trackedJob().state).toBe('queued');
          calls.find((c) => !c.tracked && !c.answered)!.send();
        } else {
          expect(trackedJob()).toMatchObject({ state: 'failed', failure: 'rateLimited' });
        }
      }
    } finally {
      fake.override = null;
      calls.forEach((c) => c.send());
    }
    const finished = await complete(b.id);
    const putBacks = PICTURES_AT_ONCE > 1 ? 3 : 0;
    expect(finished.used).toBe(PICTURES_AT_ONCE - 1 + putBacks);
    expect(posted()).toHaveLength(PICTURES_AT_ONCE + 2 * putBacks);
    expect(picture(finished, slots.at(-1)!).failure).toBe('cancelled');
  });

  it.each(['success', 'second refusal', 'unreadable success'])('retries only a refused transparent option (%s)', async (outcome) => {
    const b = await create();
    const before = totalUsage();
    await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureDailyLimit: before + 1, pictureBuildLimit: 1 }));
    fake.override = (req, res) => {
      if (!req.path.includes('/images/')) return false;
      if (outcome === 'unreadable success') {
        res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
        return true;
      }
      if (posted().length > 1 && outcome === 'success') return false;
      res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({
        error: outcome === 'success' ? { message: "Unknown parameter: 'background'." }
          : { param: 'background', code: 'unsupported_value', message: 'The selected option is not supported.' },
      }));
      return true;
    };
    await ok(make(b, ['mascot.idle']));
    const finished = await complete(b.id);
    const requests = posted();
    expect(requests).toHaveLength(outcome === 'unreadable success' ? 1 : 2);
    expect(requests[0]?.body.background).toBe('transparent');
    if (outcome !== 'unreadable success') {
      expect(requests[1]?.body).not.toHaveProperty('background');
      expect(requests[1]?.body.prompt).toBe(requests[0]?.body.prompt);
    }
    expect(picture(finished, 'mascot.idle')).toMatchObject(outcome === 'success' ? { state: 'ready', failure: null }
      : { state: 'failed', failure: outcome === 'second refusal' ? 'provider' : 'uncertain' });
    const charged = outcome === 'second refusal' ? 0 : 1;
    expect(finished.used).toBe(charged);
    expect(totalUsage() - before).toBe(charged);
  });

  it('reserves before sending, rechecks a lowered build limit and refunds only a refused call', async () => {
    const b = await create();
    const before = totalUsage();
    const slots = independent.slice(0, PICTURES_AT_ONCE + 2);
    const release = holdCalls();
    try {
      await ok(make(b, slots));
      await vi.waitFor(() => expect(release).toHaveLength(PICTURES_AT_ONCE));
      expect(totalUsage() - before).toBe(PICTURES_AT_ONCE);
      await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureBuildLimit: PICTURES_AT_ONCE }));
    } finally {
      fake.override = null;
      release.forEach((send) => send());
    }
    let finished = await complete(b.id);
    expect(picture(finished, slots.at(-2)!).failure).toBe('budget');
    expect(picture(finished, slots.at(-1)!).failure).toBe('cancelled');
    expect(totalUsage() - before).toBe(PICTURES_AT_ONCE);
    const retry = independent.slice(0, PICTURES_AT_ONCE + 1);
    const first = retry[0]!;
    await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureBuildLimit: PICTURES_AT_ONCE + retry.length }));
    finished = await ok(s.admin.patch(pic(b.id, first), { note: FAKE_BLOCK_WORD }));
    await ok(make(finished, retry));
    finished = await complete(b.id);
    expect(picture(finished, first)).toMatchObject({ state: 'failed', failure: 'blocked' });
    for (const id of retry.slice(1)) expect(picture(finished, id).state).toBe('ready');
    expect(totalUsage() - before).toBe(2 * PICTURES_AT_ONCE);
    expect(finished.used).toBe(2 * PICTURES_AT_ONCE);
    expect(jobs(b.id).findLast((j) => j.picture === first)).toMatchObject({ refunded: true, reservedDay: expect.any(String), model: 'gpt-image-1', prompt: expect.stringContaining(FAKE_BLOCK_WORD) });
  });

  it.each(['connection', 'model', 'account', 'key', 'address', 'network', 'rename'])('rechecks the confirmed %s before sending a waiting job', async (change) => {
    const a = await create(), b = await create('other-paper-bay');
    let anotherConnection = connectionId;
    const original = env.db.select().from(aiConnections).where(eq(aiConnections.id, connectionId)).get()!;
    const tested = original.modelsJson[0]!;
    if (change === 'connection') {
      anotherConnection = (await ok(s.admin.post('/api/admin/ai-connections', {
        type: 'openai', name: 'Another fake picture connection', models: [tested.name], apiKey: FAKE_KEYS.openai, kvkkConfirmed: true,
      }))).id;
      env.db.update(aiConnections).set({ modelsJson: [tested] }).where(eq(aiConnections.id, anotherConnection)).run();
    } else if (change === 'model') {
      env.db.update(aiConnections).set({ modelsJson: [tested, { ...tested, name: 'another-picture-model' }] })
        .where(eq(aiConnections.id, connectionId)).run();
    }
    const release = holdCalls();
    const slots = independent.slice(0, PICTURES_AT_ONCE);
    try {
      await ok(make(a, slots));
      await ok(make(b, ['counter.empty', 'counter.filled']));
      await vi.waitFor(() => expect(release).toHaveLength(PICTURES_AT_ONCE));
      if (change === 'account') {
        env.db.update(users).set({ disabledAt: env.clock.now() }).where(eq(users.id, s.adminUser.id)).run();
      } else if (change === 'key') {
        await ok(s.admin.patch(`/api/admin/ai-connections/${connectionId}`, { apiKey: FAKE_KEYS.openai }));
        env.db.update(aiConnections).set({ modelsJson: [tested] }).where(eq(aiConnections.id, connectionId)).run();
      } else if (change === 'address' || change === 'network') {
        // Model the stored identity change without ever constructing a new provider target.
        env.db.update(aiConnections).set(change === 'address' ? { baseUrl: 'https://picture.example.org/v1' } : { localNetwork: true })
          .where(eq(aiConnections.id, connectionId)).run();
      } else if (change === 'rename') {
        await ok(s.admin.patch(`/api/admin/ai-connections/${connectionId}`, { name: 'Renamed fake connection' }));
      } else {
        await ok(s.admin.put('/api/admin/ai-connection-settings', {
          pictureConnectionId: anotherConnection, pictureModel: change === 'model' ? 'another-picture-model' : tested.name,
        }));
      }
      fake.override = null;
      release.splice(0).forEach((send) => send());
      if (change === 'rename') {
        const finished = await complete(b.id);
        expect(finished.maker).toBe(b.maker);
        expect(finished.used).toBe(2);
        return;
      }
      await vi.waitFor(() => expect(jobs(b.id).map((j) => j.failure)).toEqual((change === 'account' ? ['notReady', 'cancelled'] : ['makerChanged', 'makerChanged'])));
      expect(posted()).toHaveLength(PICTURES_AT_ONCE);
      if (change !== 'account') {
        const fresh = await get(b.id);
        expect(fresh.maker).toEqual(expect.any(String));
        expect(fresh.maker).not.toBe(b.maker);
        expect(jobs(b.id)[0]).toMatchObject({ model: tested.name, connectionId, reservedDay: null });
        const refused = await make({ ...fresh, maker: b.maker }, ['scene.back']);
        expect(refused.body).toMatchObject({ error: { details: { reason: 'BUILD_MAKER_CHANGED' } } });
        expect(jobs(b.id)).toHaveLength(2);
      }
    } finally {
      fake.override = null;
      for (const send of release) send();
      env.db.update(users).set({ disabledAt: null }).where(eq(users.id, s.adminUser.id)).run();
    }
  });

  it('refuses identifiers in every prompt input in both student-data modes, including names added after enqueue', async () => {
    await addStudent(s.teacherA, s.c3a.id, { fullName: 'Zalvella Moonmark' });
    await addStudent(s.teacherB, s.c3b.id, { fullName: 'Can Fernmark' });
    env.db.update(users).set({ displayName: 'Gralvia Staffmark' }).where(eq(users.id, s.ayse.id)).run();
    env.db.update(classes).set({ name: 'Pipmere Classmark' }).where(eq(classes.id, s.c3b.id)).run();
    env.db.update(schoolSettings).set({ schoolName: 'Snovy Schoolmark' }).run();
    for (const named of [false, true]) {
      await setAi(s.admin, { mcpEnabled: named, aiStudentDataAllowed: named });
      try {
        for (const [field, marker] of [['mascot', 'Zalvella Moonmark'], ['scene', 'Gralvia Staffmark'], ['style', 'Pipmere Classmark']]) {
          assertNameRefusal(await s.admin.post(PREFIX, { source: source(), texts: { ...TEXTS, [field!]: marker } }), marker!);
        }
        const key = `private-bay-${Number(named)}`;
        const b: ThemeBuild = await ok(s.admin.post(PREFIX, { source: source(key, {
          name: { en: 'Snovy Schoolmark', tr: 'Snovy Schoolmark' },
          description: { en: 'Zalvella Moonmark', tr: 'zalvella moonmark' },
        }), texts: TEXTS }));
        for (const marker of ['Zalvella', 'Staffmark', 'Fernmark', 'Pipmere Classmark', 'Snovy Schoolmark', 'Student 42']) {
          assertNameRefusal(await s.admin.patch(pic(b.id, 'counter.empty'), { note: marker }), marker);
        }
        assertNameRefusal(await s.admin.patch(route(b.id), { texts: { ...TEXTS, mascot: 'Zalvella' } }), 'Zalvella');
        const edited: ThemeBuild = await ok(s.admin.patch(pic(b.id, 'counter.empty'), { note: 'a little fox can dance' }));
        await ok(make(edited, ['counter.empty']));
        expect(picture(await complete(b.id), 'counter.empty').state).toBe('ready');
        expect(posted().at(-1)?.raw.toString()).not.toContain(key);
        expect((await ok(s.admin.post(`${route(b.id)}/save`))).theme).toMatchObject({ key });
      } finally {
        await setAi(s.admin, { mcpEnabled: false, aiStudentDataAllowed: false });
      }
    }
    let b = await create('late-name-bay');
    b = await ok(s.admin.patch(pic(b.id, 'counter.filled'), { note: 'Rivolla Rivermark' }));
    const release = holdCalls();
    await ok(make(b, ['counter.empty', 'counter.filled']));
    try {
      await vi.waitFor(() => expect(release).toHaveLength(1));
      await ok(s.admin.patch(pic(b.id, 'counter.filled'), { note: '' }));
      await addStudent(s.teacherA, s.c3a.id, { fullName: 'Rivolla Rivermark' });
    } finally {
      fake.override = null;
      release.forEach((send) => send());
    }
    expect(picture(await complete(b.id), 'counter.filled').failure).toBe('blocked');
    expect(posted()).toHaveLength(3);
    for (const marker of ['Zalvella', 'Moonmark', 'Staffmark', 'Fernmark', 'Classmark', 'Schoolmark', 'Student 42', 'Rivermark']) {
      for (const request of posted()) expect(request.raw.toString().toLowerCase()).not.toContain(marker.toLowerCase());
    }
  });

  it('THM-10 D-373: ignores a legacy texture note even when it has since become a guarded name', async () => {
    const b = await create();
    const note = 'Mivolla Maplemere';
    await ok(s.admin.patch(pic(b.id, 'texture'), { note }));
    await addStudent(s.teacherA, s.c3a.id, { fullName: note });
    const edited = await get(b.id);
    const quote = picture(edited, 'texture').prompt;
    expect(quote).toContain('plain near-white paper or fabric grain');
    expect(quote).not.toContain(note);
    await ok(make(edited, ['texture']));
    expect(picture(await complete(b.id), 'texture')).toMatchObject({ state: 'ready', attempts: 1 });
    expect(jobs(b.id)[0]?.promptWords?.join(' ')).not.toContain(note);
    expect(posted()).toHaveLength(1);
    expect(posted()[0]?.body?.prompt).toBe(quote);
  });

  it.each([408, 500, 504, 524])('keeps a sent HTTP %s picture counted as uncertain', async (status) => {
    const b = await create(), before = totalUsage();
    fake.override = (r, res) => {
      if (!r.path.includes('/images/')) return false;
      res.writeHead(status).end('{}');
      return true;
    };
    await ok(make(b, ['mascot.idle']));
    const done = await complete(b.id);
    expect(picture(done, 'mascot.idle')).toMatchObject({ failure: 'uncertain', attempts: 1 });
    expect(done.used).toBe(1);
    expect(totalUsage() - before).toBe(1);
    expect(posted()).toHaveLength(1);
  });

  it.each([408, 500, 'lost answer'] as const)('cancels only its own request on an uncertain provider answer: %s', async (outcome) => {
    let b = await create();
    const before = totalUsage(), slots = independent.slice(0, PICTURES_AT_ONCE + 2);
    const tracked = slots[0]!, waiting = slots[PICTURES_AT_ONCE]!, unrelated = slots[PICTURES_AT_ONCE + 1]!;
    b = await ok(s.admin.patch(pic(b.id, tracked), { note: THROTTLED }));
    const calls = holdThrottledCalls();
    try {
      await ok(make(b, slots.slice(0, -1)));
      await ok(make(await get(b.id), [unrelated]));
      await vi.waitFor(() => expect(calls).toHaveLength(PICTURES_AT_ONCE));
      const call = calls.find((entry) => entry.tracked)!;
      call.send('provider_error', outcome);
      await vi.waitFor(() => expect(jobs(b.id)[0]?.failure).toBe('uncertain'));
      expect(jobs(b.id)[0]).toMatchObject({ state: 'failed', refunded: false });
      expect(jobs(b.id)[PICTURES_AT_ONCE]).toMatchObject({ picture: waiting, failure: 'cancelled', reservedDay: null });
    } finally {
      fake.override = null;
      calls.forEach((c) => c.send());
    }
    const done = await complete(b.id);
    for (const id of [...slots.slice(1, PICTURES_AT_ONCE), unrelated]) expect(picture(done, id).state).toBe('ready');
    expect(done.used).toBe(PICTURES_AT_ONCE + 1);
    expect(totalUsage() - before).toBe(PICTURES_AT_ONCE + 1);
    expect(posted()).toHaveLength(PICTURES_AT_ONCE + 1);
  });

  it('keeps paid pictures counted on a write failure and stops buying the queued part of that request', async () => {
    const b = await create(), before = totalUsage();
    const slots = independent.slice(0, PICTURES_AT_ONCE + 1);
    const release = holdCalls();
    const blockedDir = path.join(dir, 'theme-work', b.id);
    fs.mkdirSync(path.dirname(blockedDir), { recursive: true });
    fs.writeFileSync(blockedDir, 'not a directory');
    try {
      await ok(make(b, slots));
      await vi.waitFor(() => expect(release).toHaveLength(PICTURES_AT_ONCE));
    } finally {
      fake.override = null;
      release.forEach((send) => send());
    }
    const done = await complete(b.id);
    for (const id of slots.slice(0, -1)) expect(picture(done, id).failure).toBe('uncertain');
    expect(picture(done, slots.at(-1)!)).toMatchObject({ failure: 'cancelled', attempts: 0 });
    expect(posted()).toHaveLength(PICTURES_AT_ONCE);
    expect(totalUsage() - before).toBe(PICTURES_AT_ONCE);
  });

  it('keeps the charge after a delete during a call and never restores the deleted files; purge skips working builds', async () => {
    const b = await create(), before = totalUsage();
    const release = holdCalls();
    await ok(make(b, ['scene.back']));
    await vi.waitFor(() => expect(release).toHaveLength(1));
    const day = jobs(b.id)[0]!.reservedDay!;
    const originalDayUsage = () => env.db.select().from(aiConnectionUsage).where(eq(aiConnectionUsage.localDate, day)).get()?.images;
    let barrierCalls: Array<() => void> = [];
    try {
      env.clock.advance(31 * 86_400_000);
      purgeThemeBuilds(env.deps);
      expect(jobs(b.id)[0]?.state).toBe('making');
      expect(originalDayUsage()).toBe(before + 1);
      await s.admin.login('root.admin');
      await ok(s.admin.del(route(b.id)));
      const barrier = await create('barrier-bay');
      barrierCalls = holdCalls();
      await ok(make(barrier, independent.slice(0, PICTURES_AT_ONCE)));
      await vi.waitFor(() => expect(barrierCalls).toHaveLength(PICTURES_AT_ONCE - 1));
      release.pop()!(); // Return a successful paid picture, not an aborted request.
      await vi.waitFor(() => expect(barrierCalls).toHaveLength(PICTURES_AT_ONCE));
      expect(jobs(b.id)).toEqual([]);
      expect(fs.existsSync(path.join(dir, 'theme-work', b.id))).toBe(false);
      expect(originalDayUsage()).toBe(before + 1);
    } finally {
      fake.override = null;
      [...release, ...barrierCalls].forEach((send) => send());
    }
  });

  it('refunds a refused pre-midnight build call on its own date, not the next call’s date', async () => {
    const b = await create();
    const dayRows = () => env.db.select().from(aiConnectionUsage).where(eq(aiConnectionUsage.connectionId, connectionId)).all();
    const before = dayRows()[0]!.images;
    const refuse: Array<() => void> = [];
    fake.override = (r, res) => {
      if (!r.path.includes('/images/')) return false;
      refuse.push(() => res.writeHead(400).end('{}'));
      return true;
    };
    await ok(make(b, ['scene.back']));
    await vi.waitFor(() => expect(refuse).toHaveLength(1));
    env.clock.advance(86_400_000);
    await s.admin.login('root.admin');
    fake.override = null;
    refuse[0]!();
    const finished = await complete(b.id);
    await ok(make(finished, ['topBand']));
    await complete(b.id);
    const rows = jobs(b.id);
    expect(rows[0]!.reservedDay).not.toBe(rows[1]!.reservedDay);
    expect(rows[0]!.refunded).toBe(true);
    expect(dayRows().map((r) => r.images)).toEqual([before, 1]);
  });

  it.each([
    ['a calm river with small boats at the sides', 'small boats at the sides'],
    ['an open meadow at the edge of a wood', 'at the edge of a wood'],
    ['Sade bir köy meydanı, ortada küçük bir çeşme', 'ortada küçük bir çeşme'],
    ['A woodland. Keep the sides open for acorns. Leave the middle empty.', 'open for acorns', 'Leave the middle'],
    ['Bir orman. Ortada açık renkli bir fener. Ortayı açık ve boş bırakın.', 'açık renkli bir fener', 'Ortayı açık ve boş bırakın'],
    ['Leave the middle empty.', 'Leave the middle empty'],
  ])('THM-10: keeps motif words when the scene uses layout words (%s)', async (scene, preserved, ...[removed]) => {
    const b: ThemeBuild = await ok(s.admin.post(PREFIX, { source: source(), texts: { ...TEXTS, scene } }));
    const words = picture(b, 'counter.empty').prompt!;
    expect(words).toContain('Choose everyday objects from this setting; do not draw the setting itself:');
    expect(words).toContain(preserved);
    expect(words).toContain('not a little scene, stage, building or collection');
    if (removed) expect(words).not.toContain(removed);
  });

  it.each([
    ['Old stone castle school on a hill at dusk. Keep detail at the sides and bottom. Leave the middle calm, pale and open.', 'Old stone castle school', 'Keep detail', 'Leave the middle'],
    ['Alacakaranlıkta tepede eski taş kale. Ayrıntıları kenarlara ve alta yerleştirin. Ortayı açık ve boş bırakın.', 'eski taş kale', 'Ayrıntıları kenarlara', 'Ortayı açık'],
  ])('sends only motif inspiration and centred sizing for all small cut-outs (%s)', async (scene, motif, ...layout) => {
    const ids = BUILD_PICTURES.filter((id) => /sprites\.|^counter\.|^frame\.cornerAccent$/u.test(id));
    expect(ids).toHaveLength(9);
    const b: ThemeBuild = await ok(s.admin.post(PREFIX, { source: source(), texts: { ...TEXTS, scene } }));
    const noted: ThemeBuild = await ok(s.admin.patch(pic(b.id, 'frame.cornerAccent'), { note: 'Place the ornaments along the lower margin.', was: '' }));
    const plan = quoteBuildPictures(noted.pictures.filter((p) => ids.includes(p.id)));
    await ok(make(noted, ids));
    const done = await complete(b.id);
    expect(posted()).toHaveLength(ids.length);
    expect(done.used).toBe(ids.length);
    for (const p of plan) {
      const prompt = p.prompt!;
      expect(picture(done, p.id).state).toBe('ready');
      expect(posted().some((r) => r.body?.prompt === prompt || (r.path.endsWith('/edits') && r.raw.toString().includes(prompt)))).toBe(true);
      expect(prompt).toContain('Choose everyday objects from this setting; do not draw the setting itself:');
      expect(prompt).toContain(motif);
      expect(prompt).toMatch(/outer (fifth|quarter).*completely empty/u);
      expect(prompt).toContain('not a little scene, stage, building or collection');
      expect(prompt).toContain('readable at 96 px');
      for (const phrase of layout) expect(prompt).not.toContain(phrase);
    }
    expect(picture(noted, 'scene.back').prompt).toContain(scene);
    expect(picture(noted, 'celebration.sprites.1').prompt).toContain('one loosely curled ribbon');
  });

  it('refuses paint at the edge without loosening acceptance and flags two different paid refusals', async () => {
    const id = 'ambient.sprites.0';
    processPixelsFor = id;
    fake.picture = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">'
      + '<rect width="512" height="512" fill="#faebd7"/><rect width="310" height="75" fill="#934a36"/>'
      + '<circle cx="260" cy="260" r="90" fill="#355a9a"/></svg>')).png().toBuffer();
    const b = await create();
    await ok(make(b, [id]));
    const first = await complete(b.id);
    expect(picture(first, id)).toMatchObject({ state: 'failed', failure: 'cutOff', sha: null, attempts: 1 });
    expect(picture(first, id).repeatedRefusal).toBeUndefined();
    expect(picture(b, id).prompt).not.toContain('much smaller this time');
    const quote = picture(first, id).prompt;
    expect(quote).toContain('much smaller this time');
    expect(picture(first, 'ambient.sprites.1').prompt).not.toContain('much smaller this time');
    expect(posted()).toHaveLength(1);
    fake.picture = await sharp({ create: { width: 512, height: 512, channels: 4, background: '#00000000' } }).png().toBuffer();
    await ok(make(first, [id]));
    const second = await complete(b.id);
    expect(picture(second, id)).toMatchObject({ state: 'failed', failure: 'unusable', sha: null, attempts: 2, repeatedRefusal: true });
    expect(posted()).toHaveLength(2);
    expect(second.used).toBe(2);
    expect(posted()[1]?.body?.prompt).toBe(quote);
    const settled = await ok(s.admin.patch(pic(b.id, id), { choice: 'base' }));
    expect(picture(settled, id)).toMatchObject({ choice: 'base', baseChosen: true, state: 'empty', failure: null, attempts: 2 });
    expect(picture(await get(b.id), id).repeatedRefusal).toBeUndefined();
    expect(settled.total).toBe(second.total - 1);
    expect(settled.used).toBe(2);
    expect(posted()).toHaveLength(2);
  });

  it('D-372/373, THM-10: a copy moves its own floats, and recovering the original restores its artwork motion', async () => {
    const { id } = await ok(s.admin.post(PREFIX + '/copy', { key: 'arena', opId: randomUUID() }));
    const [first, wing] = ['ambient.sprites.0', 'ambient.sprites.1'];
    const noted = await ok(s.admin.patch(pic(id, first!), { note: 'a microphone' }));
    expect(picture(noted, first!).prompt).toContain('a microphone');
    await ok(make(noted, [first!, wing!]));
    let work = await complete(id);
    expect(picture(work, first!).autoFlap).toBeUndefined();
    expect(picture(work, wing!).autoFlap).toBe(true);
    const original = THEMES.arena;
    expect(original.ambientPaths?.[0]).toBe('flap');
    const working = (b: ThemeBuild) => buildPreview(buildBase(b.package)!, b.id, b.pictures, null,
      buildBase({ ...b.package, pictures: undefined }), undefined, false, b.copyMotion);
    expect(working(work).ambientPaths?.slice(0, 2)).toEqual(['automatic', 'flap']);
    expect(working(work).ambientArt?.slice(0, 2)).toEqual([null, null]);
    const save = async (b: ThemeBuild) => {
      const saved = await ok(s.admin.post(route(b.id) + '/save', { version: b.version }));
      expect(saved.report.ok, JSON.stringify(saved.report.errors)).toBe(true);
      return ok(s.admin.get('/api/admin/themes/' + b.key));
    };
    const draft = await save(work);
    expect(definitionFromPackage(draft.package, 'preview')?.ambientPaths?.slice(0, 2)).toEqual(['automatic', 'flap']);

    const look = await ok(s.admin.get(route(id) + '/look'));
    await ok(s.admin.patch(route(id) + '/look', { version: look.version, edit: {
      kind: 'set', look: look.look, pins: ['ambient.moves.0'],
    } }));
    work = await get(id);
    expect(working(work).ambientPaths?.slice(0, 2)).toEqual(['flap', 'flap']);
    // Compact the artwork list, then expire the work with a pinned move and an automatic winged picture.
    work = await ok(s.admin.patch(pic(id, first!), { choice: 'none' }));
    const compact = await save(work);
    const url = '/api/admin/themes/' + work.key;
    await ok(s.admin.post(url + '/publish', { revision: compact.selectedRevision, reviewed: true, reviewDigest: compact.reviewDigest }));
    const published = await ok(s.admin.get('/api/themes/custom/' + work.key + '?pair=1'));
    const def = definitionFromPackage(published, 'enabled')!;
    expect(def.ambientPaths?.[0]).toBe('flap');
    expect(def.pictures['ambient.sprites']?.[1]).toBe(original.pictures['ambient.sprites']?.[2]);
    env.clock.advance(31 * 86_400_000);
    purgeThemeBuilds(env.deps);
    await s.admin.login('root.admin');
    const resumed = await ok(s.admin.post(PREFIX + '/resume', { key: work.key, revision: compact.selectedRevision }));
    expect(resumed.id).not.toBe(id);
    expect(picture(resumed, first!).choice).toBe('none');
    expect(picture(resumed, wing!).autoFlap).toBe(true);
    expect(working(resumed).ambientPaths).toEqual(def.ambientPaths);
    const restored = await ok(s.admin.patch(pic(resumed.id, first!), { choice: 'base' }));
    expect(working(restored).ambientArt?.[0]).toEqual(original.ambientArt?.[0] ?? null);
    expect(working(restored).ambientPaths?.slice(0, 2)).toEqual(['flap', 'flap']);
    const restoredDraft = await save(restored);
    expect(definitionFromPackage(restoredDraft.package, 'preview')?.ambientArt?.[0]).toEqual(original.ambientArt?.[0] ?? null);
    expect(posted()).toHaveLength(2);
  });

  it('D-372: uploaded art on an Explorer copy never inherits the bird’s facing or hinge', async () => {
    const { id } = await ok(s.admin.post(PREFIX + '/copy', { key: 'explorer', opId: randomUUID() }));
    const initial = await get(id);
    const float = 'ambient.sprites.2';
    const png = await sharp(Buffer.from('<svg width="128" height="128"><circle cx="64" cy="64" r="35" fill="#aa623a"/></svg>')).png().toBuffer();
    const uploaded = await ok(uploadRequest(initial, float, 'yes', png));
    const preview = (b: ThemeBuild) => buildPreview(buildBase(b.package)!, b.id, b.pictures, null,
      undefined, undefined, false, b.copyMotion);
    expect(preview(uploaded).ambientPaths?.[2]).toBe('automatic');
    expect(preview(uploaded).ambientArt?.[2]).toBeNull();
    const restored = await ok(s.admin.patch(pic(id, float), { choice: 'base' }));
    expect(preview(restored).ambientArt?.[2]).toEqual({ facing: 'right', hinge: 'bird' });
    expect(preview(restored).ambientPaths?.[2]).toBe('flap');
    expect(posted()).toHaveLength(0);
  });

  it('reports cut-off uploads separately and counts a cut-off generation without stopping the rest', async () => {
    const b = await create();
    cutOffFor = 'mascot.idle';
    const png = await sharp({ create: { width: 6, height: 8, channels: 3, background: '#f22680' } }).png().toBuffer();
    const refused = await uploadRequest(b, 'mascot.idle', 'yes', png);
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ error: { details: { reason: 'BUILD_PICTURE_CUT_OFF' } } });
    await ok(make(b, ['mascot.idle', 'counter.empty']));
    const done = await complete(b.id);
    expect(picture(done, 'mascot.idle')).toMatchObject({ failure: 'cutOff', attempts: 1 });
    expect(picture(done, 'counter.empty').state).toBe('ready');
    expect(done.used).toBe(2);
    const thumbnail = picture(done, 'mascot.idle').refusedFile;
    expect(thumbnail).toEqual(expect.any(String));
    const url = `${pic(done.id, 'mascot.idle')}/refused/${thumbnail}.webp`;
    expect((await s.teacherA.get(url)).status).toBe(404);
    const image = await env.app.inject({ url, headers: { cookie: [...s.admin.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
    expect(image.statusCode).toBe(200);
    expect(image.headers).toMatchObject({ 'cache-control': 'no-store', 'content-security-policy': 'sandbox', 'content-type': 'image/webp' });
    const meta = await sharp(image.rawPayload).metadata();
    expect(Math.max(meta.width, meta.height)).toBeLessThanOrEqual(320);
    expect(picture(done, 'mascot.idle').sha).toBeNull();
    cutOffFor = undefined;
    await ok(make(done, ['mascot.idle']));
    expect((await s.admin.get(url)).status).toBe(404);
    await complete(done.id);
  });

  it('rejects an extra-words edit from a second tab without overwriting the first', async () => {
    const b = await create();
    const url = pic(b.id, 'counter.empty');
    await ok(s.admin.patch(url, { note: 'round wooden rings', was: '' }));
    const second = await s.admin.patch(url, { note: 'small blue rings', was: '' });
    expect(second.body).toMatchObject({ error: { details: { reason: 'BUILD_NOTE_CHANGED' } } });
    expect(picture(await get(b.id), 'counter.empty').note).toBe('round wooden rings');
  });

  it('uses only administrator words for the name guard, including Turkish endings and class-code spellings', async () => {
    await addStudent(s.teacherA, s.c3a.id, { fullName: 'Elif-Deniz Fablewood' });
    await addStudent(s.teacherA, s.c3a.id, { fullName: 'Q Thistlewick' });
    env.db.update(classes).set({ name: '3/A' }).where(eq(classes.id, s.c3a.id)).run();
    env.db.update(classes).set({ name: 'A' }).where(eq(classes.id, s.c3b.id)).run();
    env.db.update(schoolSettings).set({ schoolName: 'Art' }).run();
    const b = await create();
    for (const marker of ['Elifin kedisi', 'Deniz kıyısı', '3A', '3/A', '3 A', '3–A', '3–a']) {
      assertNameRefusal(await s.admin.patch(pic(b.id, 'illustration.lockScreen'), { note: marker }), marker);
    }
    const [part] = s.adminUser.displayName.split(/\s+/u);
    for (const ending of ['lerden', '‘in', 'ʼin']) {
      const refused = await s.admin.patch(pic(b.id, 'illustration.lockScreen'), { note: part + ending });
      assertNameRefusal(refused, part + ending);
      expect(refused.body).toMatchObject({ error: { details: { field: 'note' } } });
    }
    const edited: ThemeBuild = await ok(s.admin.patch(pic(b.id, 'illustration.lockScreen'), { note: 'mavi deniz ve Q biçimli bir kabuk' }));
    await ok(make(edited, ['illustration.lockScreen']));
    expect(picture(await complete(b.id), 'illustration.lockScreen').state).toBe('ready');
    expect(posted()[0]?.body.prompt).toMatch(/\bart\b/iu);
  });

  it('allows capitalised artwork words with a name prefix but still blocks whole Turkish endings', async () => {
    for (const name of ['Can', 'Su', 'Ada', 'Deniz', 'Ali', 'Elif']) {
      await addStudent(s.teacherA, s.c3a.id, { fullName: `${name} Fablewood` });
    }
    const b = await create(), slot = pic(b.id, 'counter.empty');
    // Check each input independently so a false positive does not hide the rest.
    const words = ['Canlı renkler', 'Suluboya, pastel tonlar', 'Denizaltı', 'Denizci bir kedi', 'Candle light', 'Sunshine', 'Canoe', 'Alice in a garden'];
    expect(await Promise.all(words.map(async (note) => (await s.admin.patch(slot, { note })).status))).toEqual(words.map(() => 200));
    for (const marker of ['Elifin', 'Denizin', 'Canla', 'Adanın']) {
      assertNameRefusal(await s.admin.patch(slot, { note: marker }), marker);
    }
  });

  it('blocks name parts split by straight and curly apostrophes, but not single letters', async () => {
    await addStudent(s.teacherA, s.c3a.id, { fullName: "O'Brien Fablewood" });
    await addStudent(s.teacherA, s.c3a.id, { fullName: 'D’Marlowe Fablewood' });
    const b = await create(), slot = pic(b.id, 'counter.empty');
    expect((await s.admin.patch(slot, { note: 'O ve D biçimli kabuklar' })).status).toBe(200);
    for (const marker of ["O'Brien", 'O’Brien', 'Brien', 'D’Marlowe', "D'Marlowe", 'Marlowe']) {
      assertNameRefusal(await s.admin.patch(slot, { note: marker }), marker);
    }
  });

  it('separates two administrators’ daily counts and shares the monthly limit', async () => {
    const a = await create(), b = await create('second-admin-bay');
    const other = new Client(env);
    env.db.update(users).set({ role: 'admin' }).where(eq(users.id, s.ayse.id)).run();
    await other.login('ayse.teacher');
    const before = totalUsage();
    await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureDailyLimit: before + 1, pictureMonthlyLimit: before + 2 }));
    const makeOther = (build: ThemeBuild, id: string) => other.post(`${route(build.id)}/make`, {
      pictures: [id], opId: randomUUID(), version: build.version, maker: build.maker,
    });
    await Promise.all([ok(make(a, ['counter.empty'])), ok(makeOther(b, 'counter.empty'))]);
    const [finishedA, finishedB] = await Promise.all([complete(a.id), complete(b.id)]);
    expect(finishedA.used).toBe(1);
    expect(finishedB.used).toBe(1);
    expect(usageOf(env.deps, connectionId, s.adminUser.id).todayImages).toBe(before + 1);
    expect(usageOf(env.deps, connectionId, s.ayse.id).todayImages).toBe(1);
    expect(usageOf(env.deps, connectionId, null).monthImages).toBe(before + 2);
    const over = await makeOther(finishedB, 'scene.back');
    expect(over.body).toMatchObject({ error: { details: { reason: 'BUILD_LIMIT_CHANGED', available: 0 } } });
    expect(posted()).toHaveLength(2);
  });

  it('rejects a second administrator’s stale text edit and audits only the changed fields and choices', async () => {
    const b = await create();
    const other = new Client(env);
    env.db.update(users).set({ role: 'admin' }).where(eq(users.id, s.ayse.id)).run();
    await other.login('ayse.teacher');
    const edited = { ...b.texts, scene: 'some invented silver hills' };
    await ok(s.admin.patch(route(b.id), { texts: edited, was: b.texts }));
    const refused = await other.patch(route(b.id), { texts: { ...b.texts, style: 'a different style' }, was: b.texts });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ error: { details: { reason: 'BUILD_TEXTS_CHANGED' } } });
    await ok(other.patch(pic(b.id, 'pattern'), { note: 'a small lupin', choice: 'none' }));
    expect((await get(b.id)).texts).toEqual(edited);
    expect(auditOf(b.id).map((a) => a.action)).toEqual(['themeBuild.create', 'themeBuild.texts', 'themeBuild.note', 'themeBuild.choice']);
    expect(JSON.stringify(auditOf(b.id))).not.toMatch(/invented silver hills|a small lupin/u);
  });

  it('does not send an uploaded reference, and clears explicit picture choices on queue', async () => {
    let b = await create();
    b = await upload(b, 'mascot.idle');
    b = await ok(s.admin.patch(pic(b.id, 'mascot.cheer'), { choice: 'none' }));
    const preview = picture(b, 'mascot.cheer');
    expect(preview.reference).toBe('missing');
    expect(preview.prompt).not.toMatch(/match the idle mascot/iu);
    await ok(make(b, ['mascot.cheer']));
    const final = await complete(b.id);
    expect(picture(final, 'mascot.cheer')).toMatchObject({ origin: 'generated', choice: 'own' });
    expect(posted()[0]).toMatchObject({ path: '/v1/images/generations', body: { prompt: preview.prompt } });
  });

  it('THM-10: rechecks a queued pose before any provider charge when its resting picture is no longer selected', async () => {
    let b = await upload(await create(), 'mascot.idle');
    const releases = holdCalls();
    try {
      const slots = independent.filter((id) => id !== 'mascot.idle').slice(0, PICTURES_AT_ONCE);
      await ok(make(b, slots));
      await vi.waitFor(() => expect(releases).toHaveLength(PICTURES_AT_ONCE));
      b = await get(b.id);
      const opId = randomUUID();
      await ok(make(b, ['mascot.cheer'], opId));
      expect(picture(await get(b.id), 'mascot.cheer').state).toBe('queued');
      await ok(s.admin.patch(pic(b.id, 'mascot.idle'), { choice: 'base' }));
      fake.override = null;
      releases.splice(0).forEach((release) => release());
      const finished = await complete(b.id);
      expect(picture(finished, 'mascot.cheer')).toMatchObject({ failure: 'cancelled', attempts: 0 });
      expect(finished.used).toBe(PICTURES_AT_ONCE);
      await ok(make(finished, ['mascot.cheer'], opId));
      expect(posted()).toHaveLength(PICTURES_AT_ONCE);
    } finally {
      fake.override = null;
      releases.forEach((release) => release());
    }
  });

  it('THM-10: an older queued batch waits for its own resting mascot before dispatching the pose', async () => {
    let b = await create();
    const releases = holdCalls();
    try {
      const slots = independent.filter((id) => id !== 'mascot.idle').slice(0, PICTURES_AT_ONCE);
      await ok(make(b, slots));
      await vi.waitFor(() => expect(releases).toHaveLength(PICTURES_AT_ONCE));
      b = await get(b.id);
      const opId = randomUUID();
      await ok(make(b, ['mascot.cheer', 'mascot.idle'], opId));
      const pose = jobs(b.id).find((j) => j.picture === 'mascot.cheer')!;
      env.db.update(themeBuildJobs).set({ referenceSeq: null, afterSeq: null }).where(eq(themeBuildJobs.seq, pose.seq)).run();
      releases.splice(0).forEach((release) => release());
      await vi.waitFor(async () => {
        const waiting = await get(b.id);
        expect(releases).toHaveLength(1);
        expect(picture(waiting, 'mascot.idle').state).toBe('making');
        expect(picture(waiting, 'mascot.cheer').state).toBe('queued');
      });
      fake.override = null;
      releases.splice(0).forEach((release) => release());
      const finished = await complete(b.id);
      expect(picture(finished, 'mascot.cheer')).toMatchObject({ state: 'ready', attempts: 1 });
      expect(finished.used).toBe(PICTURES_AT_ONCE + 2);
      expect(posted()).toHaveLength(PICTURES_AT_ONCE + 2);
    } finally {
      fake.override = null;
      releases.forEach((release) => release());
    }
  });

  it('keeps a generated idle mascot private when the selected model cannot take references', async () => {
    let b = await create();
    await ok(make(b, ['mascot.idle']));
    b = await complete(b.id);
    expect(picture(b, 'mascot.cheer').reference).toBe('sent');
    const where = eq(aiConnections.id, connectionId);
    const row = env.db.select().from(aiConnections).where(where).get()!;
    env.db.update(aiConnections).set({ modelsJson: row.modelsJson.map((m) => ({ ...m, imageReference: false })) }).where(where).run();
    const stale = await make(b, ['mascot.cheer']);
    expect(stale.body).toMatchObject({ error: { details: { reason: 'BUILD_MAKER_CHANGED' } } });
    b = await get(b.id);
    const preview = picture(b, 'mascot.cheer');
    expect(preview.reference).toBe('missing');
    expect(preview.prompt).not.toMatch(/match the idle mascot/iu);
    await ok(make(b, ['mascot.cheer']));
    expect(picture(await complete(b.id), 'mascot.cheer').state).toBe('ready');
    expect(posted()[1]).toMatchObject({ path: '/v1/images/generations', body: { prompt: preview.prompt } });
  });

  it('0059 preserves existing 0058 rows and changes the unique making index to build and picture', () => {
    const db = new Database(':memory:');
    try {
      db.pragma('foreign_keys = ON');
      db.exec(`CREATE TABLE users (id text PRIMARY KEY);
        INSERT INTO users VALUES ('admin');`);
      const migrate = (file: string) => db.exec(fs.readFileSync(new URL(`../../drizzle/${file}.sql`, import.meta.url), 'utf8'));
      migrate('0058_s61_theme_builds');
      db.exec(`INSERT INTO theme_builds (id, key, package_json, texts_json, created_at, updated_at) VALUES ('work', 'bay', '{}', '{}', 0, 0);
        INSERT INTO theme_build_pictures (build_id, picture, note) VALUES ('work', 'scene.back', 'the bay');
        INSERT INTO theme_build_jobs (build_id, picture, requested_by, request_id, op_id, state, model, reserved_day)
          VALUES ('work', 'scene.back', 'admin', 'first', 'first', 'making', 'model', '2026-12-30');`);
      migrate('0059_s61_build_queue');
      expect(db.prepare('SELECT * FROM theme_build_jobs').get()).toMatchObject({
        op_id: 'first', reserved_day: '2026-12-30', model: 'model', requested_by: 'admin', connection_id: null, prompt_words: null,
      });
      expect(db.prepare('SELECT note FROM theme_build_pictures').get()).toEqual({ note: 'the bay' });
      expect(db.prepare('SELECT key FROM theme_builds').get()).toEqual({ key: 'bay' });
      const insert = db.prepare("INSERT INTO theme_build_jobs (build_id, picture, request_id, state) VALUES ('work', ?, 'second', 'making')");
      expect(insert.run('counter.empty').changes).toBe(1);
      expect(() => insert.run('scene.back')).toThrow(/UNIQUE constraint/u);
      expect(db.pragma('foreign_key_check')).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('registers twenty-six admin-only build, design, look and copy endpoints and refuses an anonymous or teacher session', async () => {
    const routes = new Map(registeredEndpoints.filter((e) => e.path.startsWith(PREFIX)).map((e) => [`${e.method} ${e.path}`, e]));
    expect(routes.size).toBe(26);
    expect(routes.get(`POST ${PREFIX}/copy`)).toMatchObject({ access: 'admin' });
    expect(registeredEndpoints.find((e) => e.method === 'POST' && e.path === '/api/teacher/theme-builds/copy'))
      .toMatchObject({ access: 'teacher' });
    expect(registeredEndpoints.some((e) => e.path === '/api/teacher/theme-builds/copy' && e.mcp)).toBe(false);
    expect([...routes.values()].every((e) => e.access === 'admin' && !e.mcp)).toBe(true);
    const teacherLookRoutes = [...new Set(registeredEndpoints.filter((e) => e.path.startsWith('/api/teacher/theme-builds/') &&
      (e.path.endsWith('/look') || e.path.includes('/design/words'))))];
    expect(teacherLookRoutes).toHaveLength(8);
    expect(teacherLookRoutes.every((e) => e.access === 'teacher' && !e.mcp)).toBe(true);
    const signedOut = new Client(env);
    expect((await signedOut.get(PREFIX)).status).toBe(401);
    expect((await s.teacherA.get(PREFIX)).status).toBe(403);
    const b = await create();
    const url = `${pic(b.id, 'scene.back')}/${'0'.repeat(64)}.webp`;
    expect((await signedOut.get(url)).status).toBe(404);
    expect((await signedOut.get(`${pic(b.id, 'scene.back')}/refused/${randomUUID()}.webp`)).status).toBe(404);
    expect((await s.teacherA.post(`${PREFIX}/resume`, { key: b.key, revision: 1 })).status).toBe(403);
    expect((await s.teacherA.get(url)).status).toBe(404);
    expect((await make(b, ['scene.strip'])).body).toMatchObject({ error: { details: { reason: 'BUILD_PICTURE_DERIVED' } } });
    expect(posted()).toHaveLength(0);
  });
});
