/** THM-10 / S61: the paid-job lifecycle and the picture provider's privacy boundary. */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/server/app.ts';
import { auditEvents, classes, schoolSettings, themeAssets, themeBuildJobs, themeBuilds, users } from '../../src/server/db/schema.ts';
import { registeredEndpoints } from '../../src/server/lib/http.ts';
import { usageOf } from '../../src/server/modules/aiConnections/service.ts';
import { purgeThemeBuilds } from '../../src/server/modules/themes/builds/service.ts';
import type { ThemeBuild } from '../../src/shared/contracts/themeBuilds.ts';
import type { ThemePackage } from '../../src/shared/themePackage/schema.ts';
import { SLOTS, type PictureSlot } from '../../src/shared/themePackage/slots.ts';
import { FAKE_BLOCK_WORD, FAKE_KEYS, FakeProvider } from '../ai-fake.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { setAi } from '../mcp-helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';

vi.mock('../../src/server/modules/themes/builds/pictures.ts', () => ({
  UnusablePicture: class extends Error {},
  buildPrompt: (picture: string, pkg: ThemePackage, texts: ThemeBuild['texts'], note: string) => ({
    prompt: [picture, pkg.colors.surface, ...Object.values(texts), note].join(' / '),
    shape: 'square', background: picture.startsWith('mascot.') ? 'transparent' : 'opaque', quality: 'low',
    references: picture === 'scene.back' ? [] : ['scene.back', 'counter.filled'],
  }),
  finishPicture: (id: string, bytes: Buffer) => sizedPicture(id, bytes),
  deriveStrip: (bytes: Buffer) => sizedPicture('scene.strip', bytes),
}));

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

beforeEach(async () => {
  logs.length = 0;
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
const make = (b: ThemeBuild, pictures: string[], opId = randomUUID()) => s.admin.post(`${route(b.id)}/make`, { pictures, opId });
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
  const boundary = 'fictional-theme-picture';
  const png = await sharp({ create: { width: 6, height: 8, channels: 3, background: '#f22680' } }).png().toBuffer();
  return ok(s.admin.req('POST', `${pic(b.id, p)}/upload?rights=${rights}`, Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="fictional.png"\r\nContent-Type: image/png\r\n\r\n`),
    png, Buffer.from(`\r\n--${boundary}--\r\n`),
  ]), { 'content-type': `multipart/form-data; boundary=${boundary}` }));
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

function assertNameRefusal(result: { status: number; body: unknown }, marker: string) {
  expect(result.status).toBe(400);
  expect(result.body).toMatchObject({ error: { details: { reason: 'NAME_IN_PROMPT' } } });
  expect(JSON.stringify(result.body)).not.toContain(marker);
}

describe('S61 theme build server', () => {
  it('creates, makes, saves and publishes; stores origins and compacts sprites, with an all-base fallback for a partial mascot', async () => {
    let b = await create();
    expect(picture(b, 'scene.back')).toMatchObject({ state: 'empty', choice: 'base' });
    expect((await s.admin.get(PREFIX)).body).toMatchObject({ builds: [{ id: b.id }], notReady: null });
    const { headers } = await s.admin.get(route(b.id));
    expect(typeof headers.etag).toBe('string');
    expect((await s.admin.req('GET', route(b.id), undefined, { 'if-none-match': headers.etag as string })).status).toBe(304);
    expect((await s.admin.post(PREFIX, { source: source(), texts: TEXTS })).status).toBe(409);
    b = await upload(b, 'counter.filled');
    expect(picture(b, 'counter.filled')).toMatchObject({ origin: 'uploaded', choice: 'own', state: 'ready' });
    const uploaded = await read(b, 'counter.filled');
    expect(uploaded.statusCode).toBe(200);
    expect(uploaded.headers).toMatchObject({ 'cache-control': 'no-store', 'content-type': 'image/webp', 'content-security-policy': 'sandbox', 'x-content-type-options': 'nosniff' });
    const opId = randomUUID();
    const slots = ['scene.back', 'ambient.sprites.2', 'mascot.cheer'];
    const queued = await ok(make(b, slots, opId));
    expect(queued.working).toBe(slots.length);
    b = await complete(b.id);
    expect((await ok(make(b, slots, opId))).version).toBe(b.version);
    expect(b.used).toBe(3);
    expect(picture(b, 'scene.back')).toMatchObject({ origin: 'generated', choice: 'own', state: 'ready', attempts: 1 });
    expect(picture(b, 'scene.strip')).toMatchObject({ origin: 'derived', choice: 'own', state: 'ready', prompt: null });
    expect(posted().map((r) => r.path)).toEqual(['/v1/images/generations', '/v1/images/edits', '/v1/images/edits']);
    const generated = await read(b, 'scene.back');
    for (const request of posted()) {
      expect(request.raw.includes(uploaded.rawPayload)).toBe(false);
      expect(request.raw.includes(picture(b, 'counter.filled').sha!)).toBe(false);
    }
    expect(posted()[1]!.raw.includes(generated.rawPayload)).toBe(true);
    expect(jobs(b.id).map((j) => j.picture)).toEqual(slots);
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
    expect(await ok(s.admin.post(`/api/admin/themes/${b.key}/publish`, { revision: 2, reviewed: true }))).toMatchObject({ status: 'enabled', publishedRevision: 2 });
    expect((await s.admin.get(`/api/themes/custom/${b.key}`)).status).toBe(200);
    const work = path.join(dir, 'theme-work', b.id);
    expect(fs.readdirSync(work)).toHaveLength(5);
    await ok(s.admin.del(route(b.id)));
    expect(fs.existsSync(work)).toBe(false);
    expect(jobs(b.id)).toEqual([]);
    expect(auditOf(b.id).map((a) => a.action)).toEqual(['themeBuild.create', 'themeBuild.upload', 'themeBuild.make', 'themeBuild.save', 'themeBuild.save', 'themeBuild.delete']);
    expect(JSON.parse(auditOf(b.id)[1]!.afterJson!)).toMatchObject({ rights: 'yes', picture: 'counter.filled' });
    expect(JSON.parse(auditOf(b.id)[2]!.afterJson!)).toMatchObject({ count: 3, pictures: slots });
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
  });

  it('never re-dispatches a making or queued job after a simulated crash', async () => {
    const b = await create(), opId = randomUUID();
    const release = holdCalls();
    await ok(make(b, ['scene.back', 'counter.filled'], opId));
    await vi.waitFor(() => expect(release).toHaveLength(1));
    await env.app.close();
    // Simulate the persisted rows at the instant the first process stopped, without its close hook.
    const [first, second] = jobs(b.id);
    env.db.update(themeBuildJobs).set({ state: 'making', failure: null }).where(eq(themeBuildJobs.seq, first!.seq)).run();
    env.db.update(themeBuildJobs).set({ state: 'queued', failure: null }).where(eq(themeBuildJobs.seq, second!.seq)).run();
    env.app = await buildApp(env.deps);
    await env.app.ready();
    const restored = await get(b.id);
    expect(restored.used).toBe(1);
    expect(picture(restored, 'scene.back')).toMatchObject({ state: 'failed', failure: 'uncertain' });
    expect(picture(restored, 'counter.filled')).toMatchObject({ state: 'failed', failure: 'cancelled' });
    expect((await ok(make(b, ['scene.back', 'counter.filled'], opId))).working).toBe(0);
    expect(posted()).toHaveLength(1);
  });

  it('runs at most two jobs across builds, one per build, and cancel drops only waiting jobs', async () => {
    const a = await create(), b = await create('other-paper-bay'), c = await create('third-paper-bay');
    const release = holdCalls();
    await ok(make(a, ['scene.back', 'counter.filled']));
    await ok(make(b, ['scene.back']));
    await ok(make(c, ['scene.back']));
    try {
      await vi.waitFor(() => expect(release).toHaveLength(2));
      expect(picture(await get(c.id), 'scene.back').state).toBe('queued');
      const cancelled = await ok(s.admin.post(`${route(a.id)}/cancel`));
      expect(picture(cancelled, 'scene.back').state).toBe('making');
      expect(picture(cancelled, 'counter.filled')).toMatchObject({ state: 'failed', failure: 'cancelled' });
    } finally {
      fake.override = null;
      release.forEach((send) => send());
    }
    await Promise.all([complete(a.id), complete(b.id), complete(c.id)]);
    expect(posted()).toHaveLength(3);
  });

  it('quotes the remaining allowances and refuses a stale or newly over-budget confirmation without queuing', async () => {
    const b = await create();
    const before = totalUsage();
    expect(b.left).toEqual({ today: 20 - before, month: 150 - before, build: 60 });
    const changed: ThemeBuild = await ok(s.admin.patch(pic(b.id, 'counter.empty'), { note: 'a red button' }));
    const opId = randomUUID();
    const stale = await s.admin.post(`${route(b.id)}/make`, { pictures: ['counter.empty'], opId, version: b.version });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ error: { details: { reason: 'BUILD_CHANGED' } } });
    await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureBuildLimit: 1 }));
    const tooMany = await s.admin.post(`${route(b.id)}/make`, { pictures: ['counter.empty', 'counter.filled'], opId, version: changed.version });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body).toMatchObject({ error: { details: { reason: 'BUILD_LIMIT_CHANGED', available: 1 } } });
    expect(jobs(b.id)).toEqual([]);
    expect(posted()).toEqual([]);
    await ok(s.admin.post(`${route(b.id)}/make`, { pictures: ['counter.empty'], opId, version: changed.version }));
    const finished = await complete(b.id);
    expect(finished.left).toEqual({ today: 19 - before, month: 149 - before, build: 0 });
    const replay = await ok(s.admin.post(`${route(b.id)}/make`, { pictures: ['counter.empty'], opId, version: changed.version }));
    expect(replay.version).toBe(finished.version);
    expect(jobs(b.id)).toHaveLength(1);
    expect(posted()).toHaveLength(1);
  });

  it('dispatches exactly the confirmed prompt even when an edit lands while a job is waiting', async () => {
    const b = await create();
    const release = holdCalls();
    try {
      await ok(s.admin.post(`${route(b.id)}/make`, { pictures: ['counter.empty', 'counter.filled'], opId: randomUUID(), version: b.version }));
      await vi.waitFor(() => expect(release).toHaveLength(1));
      await ok(s.admin.patch(pic(b.id, 'counter.filled'), { note: 'a newly added copper rim' }));
      expect(jobs(b.id)[1]?.prompt).toBe(picture(b, 'counter.filled').prompt);
    } finally {
      fake.override = null;
      release.forEach((send) => send());
    }
    await complete(b.id);
    expect(posted()).toHaveLength(2);
    expect(posted()[1]?.body.prompt).toBe(picture(b, 'counter.filled').prompt);
    expect(posted()[1]?.body.prompt).not.toContain('newly added');
  });

  it('saves again after deletion but requires explicit replacement after re-import', async () => {
    const b = await create();
    const save = (replace?: true) => s.admin.post(`${route(b.id)}/save`, replace ? { replace } : {});
    const themePath = `/api/admin/themes/${b.key}`;
    expect((await ok(save())).theme).toMatchObject({ status: 'draft', revision: 1 });
    await ok(s.admin.req('DELETE', themePath, { confirm: b.key }));
    expect((await ok(save())).theme).toMatchObject({ status: 'draft', revision: 2 });
    await ok(s.admin.req('DELETE', themePath, { confirm: b.key }));
    const name = { en: 'Replacement draft', tr: 'Yeni taslak' };
    await ok(s.admin.post('/api/admin/themes', { source: source(b.key, { name }) }));
    const refused = await save();
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ error: { details: { reason: 'THEME_REVISION_CHANGED' } } });
    expect((await ok(s.admin.get(themePath))).summary).toMatchObject({ revision: 3, name });
    expect((await ok(save(true))).theme).toMatchObject({ status: 'draft', revision: 4, name: b.name });
  });

  it.each([
    [401, 'invalid_api_key', 'keyRejected'],
    [429, 'rate_limit_exceeded', 'rateLimited'],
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
    await ok(make(b, ['mascot.idle', 'counter.empty']));
    const finished = await complete(b.id);
    expect(picture(finished, 'mascot.idle').failure).toBe(failure);
    expect(picture(finished, 'counter.empty')).toMatchObject({ failure: 'cancelled', attempts: 0 });
    expect(posted()).toHaveLength(1);
    expect(totalUsage()).toBe(before);
    const diagnostic = logs.map((line) => JSON.parse(line)).find((line) => line.code === 'THEME_BUILD_PROVIDER_FAILURE');
    expect(diagnostic).toMatchObject({ httpStatus: status, model: 'gpt-image-1' });
    expect(logs.join('')).not.toContain(privateReply);
    expect(logs.join('')).not.toContain(TEXTS.mascot);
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

  it('stops the request at the build budget, but a refused call refunds both budgets and does not stop the next job', async () => {
    let b = await create();
    const before = totalUsage();
    await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureBuildLimit: 1 }));
    await ok(s.admin.patch(pic(b.id, 'counter.empty'), { note: FAKE_BLOCK_WORD }));
    await ok(make(b, ['counter.empty', 'counter.filled', 'scene.back', 'topBand']));
    b = await complete(b.id);
    expect(picture(b, 'counter.empty')).toMatchObject({ state: 'failed', failure: 'blocked', attempts: 1 });
    expect(picture(b, 'counter.filled')).toMatchObject({ state: 'ready', attempts: 1 });
    expect(picture(b, 'scene.back')).toMatchObject({ state: 'failed', failure: 'budget', attempts: 0 });
    expect(picture(b, 'topBand')).toMatchObject({ state: 'failed', failure: 'cancelled', attempts: 0 });
    expect(posted()).toHaveLength(2);
    expect(totalUsage() - before).toBe(1);
    expect(b.used).toBe(1);
    expect(jobs(b.id)[0]).toMatchObject({ refunded: true, reservedDay: expect.any(String), model: 'gpt-image-1', prompt: expect.stringContaining(FAKE_BLOCK_WORD) });
  });

  it('rechecks account and picture connection before sending subsequent jobs', async () => {
    const a = await create(), b = await create('other-paper-bay');
    const release = holdCalls();
    await ok(make(a, ['scene.back', 'counter.filled', 'topBand']));
    await ok(make(b, ['scene.back', 'counter.filled', 'topBand']));
    try {
      await vi.waitFor(() => expect(release).toHaveLength(2));
      await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureConnectionId: null }));
      release.shift()!();
      const finished = await complete(a.id);
      expect(picture(finished, 'counter.filled').failure).toBe('notReady');
      expect(picture(finished, 'topBand').failure).toBe('cancelled');
      env.db.update(users).set({ disabledAt: env.clock.now() }).where(eq(users.id, s.adminUser.id)).run();
      release.shift()!();
      await vi.waitFor(() => expect(jobs(b.id).map((j) => j.failure)).toEqual([null, 'notReady', 'cancelled']));
      expect(posted()).toHaveLength(2);
    } finally {
      fake.override = null;
      release.forEach((send) => send());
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
        await ok(s.admin.patch(pic(b.id, 'counter.empty'), { note: 'a little fox can dance' }));
        await ok(make(b, ['counter.empty']));
        expect(picture(await complete(b.id), 'counter.empty').state).toBe('ready');
        expect(posted().at(-1)?.raw.toString()).not.toContain(key);
        expect((await ok(s.admin.post(`${route(b.id)}/save`))).theme).toMatchObject({ key });
      } finally {
        await setAi(s.admin, { mcpEnabled: false, aiStudentDataAllowed: false });
      }
    }
    const b = await create('late-name-bay');
    await ok(s.admin.patch(pic(b.id, 'counter.filled'), { note: 'Rivolla Rivermark' }));
    const release = holdCalls();
    await ok(make(b, ['scene.back', 'counter.filled']));
    try {
      await vi.waitFor(() => expect(release).toHaveLength(1));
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

  it('registers eleven admin-only endpoints and refuses an anonymous or teacher session', async () => {
    const routes = new Map(registeredEndpoints.filter((e) => e.path.startsWith(PREFIX)).map((e) => [`${e.method} ${e.path}`, e]));
    expect(routes.size).toBe(11);
    expect([...routes.values()].every((e) => e.access === 'admin' && !e.mcp)).toBe(true);
    const signedOut = new Client(env);
    expect((await signedOut.get(PREFIX)).status).toBe(401);
    expect((await s.teacherA.get(PREFIX)).status).toBe(403);
    const b = await create();
    const url = `${pic(b.id, 'scene.back')}/${'0'.repeat(64)}.webp`;
    expect((await signedOut.get(url)).status).toBe(404);
    expect((await s.teacherA.get(url)).status).toBe(404);
    expect((await make(b, ['scene.strip'])).body).toMatchObject({ error: { details: { reason: 'BUILD_PICTURE_DERIVED' } } });
    expect(posted()).toHaveLength(0);
  });
});
