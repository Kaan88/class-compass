/** THM-10 / S61: a whole theme with the real picture processing, from the provider's answers (a local fake) to a published theme. */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { themeAssets, themeBuilds, users } from '../../src/server/db/schema.ts';
import { assistantPrivacy, assistantTools, runAssistantTool } from '../../src/server/modules/mcp/assistant.ts';
import type { ToolEnv } from '../../src/server/modules/mcp/toolkit.ts';
import { prepareThemeBuildMake } from '../../src/server/modules/mcp/tools.ts';
import { validateThemeBundle } from '../../src/server/modules/themes/bundle.ts';
import { readBundleZip, writeBundleZip } from '../../src/server/modules/themes/bundleZip.ts';
import type { ThemePackage } from '../../src/shared/themePackage/schema.ts';
import { finishPicture } from '../../src/server/modules/themes/builds/pictures.ts';
import { purgeThemeBuilds } from '../../src/server/modules/themes/builds/service.ts';
import { BUILD_PICTURES, BUILD_SPRITES, DERIVED_PICTURES, type ThemeBuild } from '../../src/shared/contracts/themeBuilds.ts';
import { FAKE_KEYS, FakeProvider } from '../ai-fake.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { buildSchool, ok, type School } from '../school-fixture.ts';

const GROUND = '#f6e9d1';
const svg = (w: number, h: number, shapes: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${shapes}</svg>`)).png().toBuffer();
let env: TestEnv, s: School, fake: FakeProvider, dir: string;

beforeEach(async () => {
  fs.mkdirSync('data-test', { recursive: true });
  dir = fs.mkdtempSync(path.resolve('data-test/s61-flow-'));
  fake = new FakeProvider();
  const base = await fake.start();
  env = await makeEnv({ DATA_DIR: dir }, { aiProviderUrls: { openai: `${base}/v1` } });
  s = await buildSchool(env);
  const { id } = await ok(s.admin.post('/api/admin/ai-connections', { type: 'openai', name: 'Fake picture connection', models: ['gpt-image-1'], apiKey: FAKE_KEYS.openai, kvkkConfirmed: true }));
  await ok(s.admin.post(`/api/admin/ai-connections/${id}/test-pictures`, { model: 'gpt-image-1' }));
  await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureConnectionId: id, pictureModel: 'gpt-image-1', pictureDailyLimit: 40, pictureBuildLimit: 40 }));
});
afterEach(async () => {
  await env?.app.close();
  await fake?.close();
  env?.db.$client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

it('makes every picture of a theme, saves it as a draft and publishes it', async () => {
  const cutout = await svg(1024, 1024, '<circle cx="512" cy="560" r="300" fill="#c6603f"/><circle cx="430" cy="500" r="30" fill="#33222a"/>');
  const wide = await svg(1536, 1024, `<rect width="1536" height="1024" fill="${GROUND}"/><circle cx="1400" cy="512" r="60" fill="#437362"/><rect y="940" width="1536" height="84" fill="#87b38b"/>`);
  const tile = await svg(1024, 1024, '<rect width="1024" height="1024" fill="#fbf7ee"/><circle cx="300" cy="300" r="20" fill="#d8c8a8"/><circle cx="760" cy="700" r="20" fill="#d8c8a8"/>');
  fake.override = (r) => {
    if (r.path.includes('/images/')) {
      const text = r.raw.toString('latin1');
      const transparent = r.body?.background === 'transparent' || text.includes('name="background"\r\n\r\ntransparent');
      fake.picture = transparent ? cutout : text.includes('1536x1024') ? wide : tile;
    }
    return false;
  };
  const source = JSON.stringify({
    ...JSON.parse(fs.readFileSync(new URL('../../docs/examples/harbour.theme.json', import.meta.url), 'utf8')), key: 'whole-flow',
    name: { en: 'Private Theme Title', tr: 'Özel Tema Adı' },
    description: { en: 'Private Package Summary', tr: 'Özel Paket Özeti' },
  });
  let b: ThemeBuild = await ok(s.admin.post('/api/admin/theme-builds', { source, texts: { mascot: 'a small red fox', scene: 'a quiet meadow', style: 'soft cut paper' } }));
  const at = `/api/admin/theme-builds/${b.id}`;
  const paid = BUILD_PICTURES.filter((id) => !DERIVED_PICTURES.includes(id));
  await ok(s.admin.post(`${at}/make`, { pictures: paid, opId: randomUUID(), version: b.version, maker: b.maker }));
  b = await vi.waitFor(async () => {
    const now: ThemeBuild = await ok(s.admin.get(at));
    expect(now.working).toBe(0);
    return now;
  }, { timeout: 90_000, interval: 250 });
  expect(b.pictures.filter((p) => p.state !== 'ready').map((p) => `${p.id}: ${p.state} ${p.failure}`)).toEqual([]);
  expect(b).toMatchObject({ used: paid.length, ready: paid.length, total: paid.length });
  const requests = fake.requests.filter((r) => r.path.includes('/images/')).slice(-paid.length);
  expect(requests).toHaveLength(paid.length);
  const sent = requests.map(({ raw }) => raw.toString());
  const grain = sent.filter((request) => request.includes('plain near-white paper or fabric grain'));
  expect(grain).toHaveLength(1);
  for (const request of sent) {
    if (request === grain[0]) {
      expect(request).not.toContain('soft cut paper');
      expect(request).not.toContain('a quiet meadow');
    } else expect(request).toContain('soft cut paper');
    for (const marker of ['whole-flow', 'Private Theme Title', 'Özel Tema Adı', 'Private Package Summary', 'Özel Paket Özeti']) {
      expect(request).not.toContain(marker);
    }
  }

  const { theme, report } = await ok(s.admin.post(`${at}/save`));
  expect(report.errors).toEqual([]);
  expect(theme).toMatchObject({ status: 'draft', revision: 1 });
  const { package: saved, reviewDigest } = await ok(s.admin.get('/api/admin/themes/whole-flow'));
  expect(saved.bandColor).toBe(b.bandColor);
  // The bar has the colour of the picture's own ground (lossy WebP moves it by a level or two).
  [1, 3, 5].forEach((i) => expect(Math.abs(parseInt(saved.bandColor.slice(i, i + 2), 16) - parseInt(GROUND.slice(i, i + 2), 16))).toBeLessThanOrEqual(3));
  const assets = env.db.select().from(themeAssets).all();
  expect(assets.map((a) => a.slot).sort()).toEqual([...BUILD_PICTURES].sort());
  expect(new Set(assets.map((a) => a.origin))).toEqual(new Set(['generated']));
  for (const slot of ['pattern', 'texture'] as const) {
    expect(assets.find((a) => a.slot === slot)).toMatchObject({
      sha256: b.pictures.find((p) => p.id === slot)!.sha,
      lockJson: { checks: expect.arrayContaining(['contrast']) },
    });
  }
  await ok(s.admin.post('/api/admin/themes/whole-flow/publish', { revision: 1, reviewed: true, reviewDigest }));
  expect((await s.admin.get('/api/themes/custom/whole-flow')).status).toBe(200);

  await ok(s.admin.req('DELETE', at));
  const resumed: ThemeBuild = await ok(s.admin.post('/api/admin/theme-builds/resume', { key: b.key, revision: 1 }));
  expect(resumed.id).not.toBe(b.id);
  expect(resumed).toMatchObject({ key: b.key, savedRevision: 1, ready: paid.length, total: paid.length, used: 0 });
  expect(new Set(resumed.pictures.map((p) => p.origin))).toEqual(new Set(['uploaded']));
  expect(resumed.pictures.find((p) => p.id === 'mascot.cheer')).toMatchObject({ reference: 'missing' });
  expect(resumed.pictures.find((p) => p.id === 'counter.filled')).toMatchObject({ reference: 'missing' });
  const resumedPath = `/api/admin/theme-builds/${resumed.id}`;
  const user = env.db.select().from(users).where(eq(users.id, s.adminUser.id)).get()!;
  const ctx = { ...env.deps, user, session: null, student: null, ip: '', actor: { type: 'user', id: user.id, role: 'admin' } as const };
  const tool = assistantTools('admin').find((candidate) => candidate.name === 'theme_build_change')!;
  const appearance = { ...JSON.parse(source), sounds: null };
  delete appearance.artPalette;
  const palette = ['#112233', '#334455', '#556677', '#778899', '#99aabb'];
  const change = async (pkg: object, remove?: string[]) => {
    const { version: lookVersion } = await ok(s.admin.get(resumedPath + '/look'));
    const result = await runAssistantTool({ app: env.app, ctx }, tool, { id: resumed.id, package: pkg, lookVersion, remove }, assistantPrivacy(env.db, user, 0));
    expect(result.isError, result.content).toBe(false);
    const updated: ThemeBuild = await ok(s.admin.get(resumedPath));
    expect(updated.package).toMatchObject({ sounds: null, pictures: resumed.package.pictures, bandColor: resumed.package.bandColor });
    expect(updated.pictures.map((p) => p.sha)).toEqual(resumed.pictures.map((p) => p.sha));
    return updated;
  };
  expect((await change({ ...appearance, artPalette: palette })).pictures.find((p) => p.id === 'mascot.idle')?.prompt)
    .toContain(`Palette: ${palette.join(', ')}.`);
  expect((await change(appearance)).package.artPalette).toEqual(palette);
  const cleared = await change(appearance, ['artPalette']);
  expect(cleared.package).not.toHaveProperty('artPalette');
  expect(cleared.pictures.find((p) => p.id === 'mascot.idle')?.prompt).not.toContain(palette[0]);

  const revision2 = await ok(s.admin.post(`${resumedPath}/save`));
  expect(revision2.theme).toMatchObject({ revision: 2, publishedRevision: 1 });
  expect((await ok(s.admin.post('/api/admin/theme-builds/resume', { key: b.key, revision: 2 }))).olderThanDraft).toBeUndefined();
  // Model an external save: the current draft advanced, but this build still records revision 1.
  env.db.update(themeBuilds).set({ savedRevision: 1 }).where(eq(themeBuilds.id, resumed.id)).run();
  const older = await ok(s.admin.post('/api/admin/theme-builds/resume', { key: b.key, revision: 2 }));
  expect(older).toMatchObject({ id: resumed.id, savedRevision: 1, olderThanDraft: true });
  expect((await ok(s.admin.get(resumedPath))).olderThanDraft).toBe(true);
  expect((await s.admin.post(`${resumedPath}/save`)).status).toBe(409);
  expect((await ok(s.admin.get('/api/admin/themes/whole-flow'))).summary.revision).toBe(2);
  expect(fake.requests.filter((r) => r.path.includes('/images/'))).toHaveLength(paid.length + 2);
}, 120_000);

it.each([
  ['admin', false], ['admin', true], ['teacher', false], ['teacher', true],
] as const)('THM-10: %s pays only for usable mascot poses (copy: %s)', async (role, copy) => {
  await ok(s.admin.put('/api/admin/ai-connection-settings', { teacherPicturesAllowed: true }));
  fake.picture = await svg(1024, 1024, '<circle cx="512" cy="560" r="300" fill="#c6603f"/>');
  const base = JSON.parse(fs.readFileSync(new URL('../../docs/examples/harbour.theme.json', import.meta.url), 'utf8'));
  const prefix = `/api/${role}/theme-builds`;
  const actor = role === 'admin' ? s.admin : s.teacherA;
  const { id } = copy ? await ok(actor.post(prefix + '/copy', { key: 'explorer', opId: randomUUID() }))
    : await ok(s.admin.post('/api/admin/theme-builds', { source: JSON.stringify({ ...base, key: 'paper-hill' }),
      texts: { mascot: 'a small fox', scene: 'a quiet meadow', style: 'cut paper' } }));
  if (!copy && role === 'teacher') env.db.update(themeBuilds).set({ ownerUserId: s.ayse.id }).where(eq(themeBuilds.id, id)).run();
  const at = `${prefix}/${id}`;
  if (!copy && role === 'admin') await ok(actor.patch(at + '/pictures/mascot.idle', { choice: 'base' }));
  const get = () => ok(actor.get(at));
  const before = fake.requests.length;
  const current = await get();
  const pose = 'mascot.cheer', idle = 'mascot.idle';
  const refused = await actor.post(at + '/make', { version: current.version, maker: current.maker, opId: randomUUID(), pictures: [pose] });
  expect(refused.status).toBe(400);
  expect(refused.body).toMatchObject({ error: { details: { reason: 'BUILD_PICTURE_NOT_OFFERED' } } });
  expect(await get()).toMatchObject({ used: 0, working: 0 });
  expect(fake.requests).toHaveLength(before);

  // Confirm both in one request, even if the request listed the pose first.
  const input = { version: current.version, maker: current.maker, opId: randomUUID(), pictures: [pose, idle] };
  await ok(actor.post(at + '/make', input));
  const done = await vi.waitFor(async () => {
    const b = await get();
    expect(b.working).toBe(0);
    return b;
  }, { timeout: 6000 });
  expect(done.used).toBe(2);
  expect(fake.requests).toHaveLength(before + 2);
  await ok(actor.post(at + '/make', input));
  expect((await get()).used).toBe(2);
  expect(fake.requests).toHaveLength(before + 2);
  const result = await ok(actor.post(at + '/save', { version: done.version }));
  if (role === 'teacher') expect(result.saved).toBe(true);
  const { key } = await ok(s.admin.get('/api/admin/theme-builds/' + id));
  const saved = (await ok(s.admin.get('/api/admin/themes/' + key))).package;
  expect(saved.pictures).toMatchObject({ [idle]: { file: 'assets/mascot.idle.webp' }, [pose]: { file: 'assets/mascot.cheer.webp' } });
});

it.each([
  { version: 'one-gap', slots: [1, 2], moves: ['drift', 'sway', 'flap'], working: ['automatic', 'sway', 'flap'], copy: false },
  { version: 'two-gaps', slots: [2], moves: ['drift', 'sway', 'spin'], working: ['automatic', 'automatic', 'spin'], copy: true },
  { version: 'behaviour-only', slots: [1, 2], moves: undefined, working: undefined, copy: false },
  { version: 'no-indices', slots: [0, 1], moves: ['drift', 'sway'], working: ['drift', 'sway'], copy: false },
] as const)('THM-10: reopens the saved moves alongside their floats ($version)', async ({ version, slots, moves, working, copy }) => {
  const admin = '/api/admin/theme-builds';
  const themes = '/api/admin/themes';
  const base = JSON.parse(fs.readFileSync(new URL('../../docs/examples/harbour.theme.json', import.meta.url), 'utf8'));
  const key = `floating-${version}`;
  const { id } = await ok(copy ? s.admin.post(admin + '/copy', { key: 'arena', opId: randomUUID() })
    : s.admin.post(admin, { source: JSON.stringify({ ...base, key, ambient: { behaviour: 'fall', moves } }),
      texts: { mascot: 'a small fox', scene: 'a quiet meadow', style: 'cut paper' } }));
  const at = admin + '/' + id;
  if (copy) {
    const state = await ok(s.admin.get(at + '/look'));
    await ok(s.admin.patch(at + '/look', { version: state.version, edit: {
      kind: 'set', look: { ...state.look, ambient: { ...state.look.ambient, behaviour: 'fall', moves } },
      pins: ['ambient.moves.2'],
    } }));
  }
  const boundary = 'fictional-theme-float';
  const multipart = (name: string, bytes: Buffer) => Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\n\r\n`),
    bytes, Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const headers = { 'content-type': `multipart/form-data; boundary=${boundary}` };
  for (let i = 0; i < BUILD_SPRITES; i++) {
    const path = at + '/pictures/ambient.sprites.' + i;
    if (slots.some((slot) => slot === i)) {
      const picture = await svg(128, 128, `<circle cx="64" cy="64" r="35" fill="rgb(${50 + i * 40},70,100)"/>`);
      await ok(s.admin.req('POST', path + '/upload?rights=yes', multipart('float.png', picture), headers));
    } else await ok(s.admin.patch(path, { choice: 'none' }));
  }
  const { theme } = await ok(s.admin.post(at + '/save'));
  let revision = theme.revision;
  if (copy) {
    const downloaded = await env.app.inject({ url: `${themes}/${theme.key}/bundle`,
      headers: { cookie: [...s.admin.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
    expect(downloaded.statusCode).toBe(200);
    const entries = await readBundleZip(downloaded.rawPayload);
    const exported = JSON.parse(entries.get('theme.json')!.toString('utf8'));
    expect(exported.builtinCopyOrigin).toBeUndefined();
    entries.set('theme.json', Buffer.from(JSON.stringify({ ...exported, key })));
    await ok(s.admin.req('POST', themes + '/bundle', multipart('copy.cctheme', writeBundleZip(entries)), headers));
    revision = (await ok(s.admin.get(themes + '/' + key))).selectedRevision;
  }
  const before: ThemePackage = (await ok(s.admin.get(themes + '/' + key))).package;
  expect(before.ambient?.moves).toEqual(moves && slots.map((slot) => moves[slot]));
  const refs = before.pictures?.['ambient.sprites'];
  expect(Array.isArray(refs) && refs.map((ref) => 'spriteIndex' in ref ? ref.spriteIndex : undefined)).toEqual(slots.map((slot, i) => slot === i ? undefined : slot));
  env.clock.advance(31 * 86_400_000);
  purgeThemeBuilds(env.deps);
  await s.admin.login('root.admin');
  const reopened = await ok(s.admin.post(admin + '/resume', { key, revision }));
  expect(reopened.id).not.toBe(id);
  expect(reopened.package.ambient.moves).toEqual(working);
  expect(reopened.pictures.filter((p: { id: string; sha: string | null }) => p.id.startsWith('ambient.sprites.') && p.sha)
    .map((p: { id: string }) => p.id)).toEqual(slots.map((slot) => `ambient.sprites.${slot}`));
  await ok(s.admin.post(`${admin}/${reopened.id}/save`));
  const after: ThemePackage = (await ok(s.admin.get(themes + '/' + key))).package;
  expect(after.ambient).toEqual(before.ambient);
  expect(after.pictures).toEqual(before.pictures);
});

it('keeps a more visible pattern within contrast limits for every light example package', async () => {
  const source = await svg(1024, 1024, '<rect width="1024" height="1024" fill="#fff"/><circle cx="400" cy="400" r="140" fill="#000"/>');
  const tile = await finishPicture('pattern', source);
  const folder = new URL('../../docs/examples/', import.meta.url);
  for (const name of fs.readdirSync(folder).filter((file) => file.endsWith('.theme.json'))) {
    const pkg = JSON.parse(fs.readFileSync(new URL(name, folder), 'utf8'));
    if (pkg.scheme === 'dark') continue;
    const manifest = { ...pkg, version: 2, pictures: { pattern: { file: 'assets/pattern.webp' } } };
    const { report, assets } = await validateThemeBundle(new Map([
      ['theme.json', Buffer.from(JSON.stringify(manifest))], ['assets/pattern.webp', tile],
    ]));
    expect(report.errors, name).toEqual([]);
    expect(assets[0]?.lock.checks, name).toContain('contrast');
  }
});

it('leaves out own grounds that fail contrast and saves the dark draft', async () => {
  const base = JSON.parse(fs.readFileSync(new URL('../../docs/examples/harbour.theme.json', import.meta.url), 'utf8'));
  const docs = fs.readFileSync(new URL('../../docs/THEMING.md', import.meta.url), 'utf8').replace(/\r\n/gu, '\n');
  const dark = JSON.parse(/<!-- dark palette[^>]*-->\s*```json\n([\s\S]*?)\n```/u.exec(docs)![1]!);
  const source = JSON.stringify({
    ...base, key: 'dark-build', scheme: 'dark', patternOpacity: 0.15,
    colors: { ...base.colors, ...dark, 'text-muted': '#929fae' },
  });
  let b: ThemeBuild = await ok(s.admin.post('/api/admin/theme-builds', {
    source: JSON.stringify({ ...base, key: 'dark-build' }), texts: { mascot: 'a fox', scene: 'a meadow', style: 'cut paper' },
  }));
  const at = `/api/admin/theme-builds/${b.id}`;
  const light = await svg(1536, 1024, '<rect width="1536" height="1024" fill="#ffffff"/>');
  fake.picture = light;
  // A picture already made for the light look must still be validated if the look changes to dark.
  await ok(s.admin.post(`${at}/make`, { pictures: ['pattern', 'texture', 'topBand'], opId: randomUUID(), version: b.version, maker: b.maker }));
  const ready = await vi.waitFor(async () => {
    const now: ThemeBuild = await ok(s.admin.get(at));
    expect(now.working).toBe(0);
    return now;
  });
  expect(ready.pictures.filter((p) => p.state === 'ready').map((p) => p.id)).toEqual(['pattern', 'texture', 'topBand']);
  b = await ok(s.admin.patch(at, { source }));
  const before = fake.requests.length;
  const refused = await s.admin.post(`${at}/make`, { pictures: ['texture'], opId: randomUUID(), version: b.version, maker: b.maker });
  expect(refused.status).toBe(400);
  expect(refused.body).toMatchObject({ error: { details: { reason: 'BUILD_PICTURE_NOT_OFFERED' } } });
  expect(fake.requests).toHaveLength(before);
  expect(b.total).toBe(BUILD_PICTURES.length - DERIVED_PICTURES.length - 1);
  expect(b.ready).toBe(2);
  const { theme, report } = await ok(s.admin.post(`${at}/save`));
  expect(report.errors).toEqual([]);
  expect(report.warnings.filter((issue: { code: string }) => issue.code === 'BUILD_GROUND_LEFT_OUT').map((issue: { path: string }) => issue.path))
    .toEqual(['pictures.topBand', 'pictures.pattern', 'pictures.texture']);
  expect(theme).toMatchObject({ status: 'draft' });
  const saved = (await ok(s.admin.get('/api/admin/themes/dark-build'))).package;
  expect(saved).not.toHaveProperty('bandColor');
  expect(saved.pictures).not.toHaveProperty('texture');
  expect(saved.pictures).not.toHaveProperty('pattern');
  expect(saved.pictures.topBand).toEqual({ from: base.base });
  expect(env.db.select().from(themeAssets).all()).toEqual([]);
});

it('THM-10/11: Assistant starts, confirms a limited batch and reads status through the real build handlers', async () => {
  fake.requests.length = 0;
  fake.picture = await svg(1024, 1024, '<circle cx="512" cy="560" r="300" fill="#c6603f"/>');
  await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureBuildLimit: 1 }));
  const user = env.db.select().from(users).where(eq(users.id, s.adminUser.id)).get()!;
  const toolEnv: ToolEnv = { app: env.app, ctx: {
    ...env.deps, user, session: null, student: null, ip: '', actor: { type: 'user', id: user.id, role: 'admin' },
  } };
  const privacy = assistantPrivacy(env.db, user, 0);
  const call = (name: string, args: Record<string, unknown>, picturePlan?: ToolEnv['picturePlan']) =>
    runAssistantTool({ ...toolEnv, picturePlan }, assistantTools('admin').find((tool) => tool.name === name)!, args, privacy);
  const pkg = JSON.parse(fs.readFileSync(new URL('../../docs/examples/harbour.theme.json', import.meta.url), 'utf8'));
  const texts = { mascot: 'a small red fox', scene: 'a quiet meadow', style: 'soft cut paper' };
  const start = await call('theme_build_start', { package: { ...pkg, key: 'assistant-real-flow' }, texts });
  expect(start.isError, start.content).toBe(false);
  const { builds: [build] } = await ok(s.admin.get('/api/admin/theme-builds'));
  expect(start.content).toContain(build.id);
  expect(fake.requests).toHaveLength(0);

  expect((await prepareThemeBuildMake(toolEnv, { id: build.id, group: 'illustrations' })).pictures)
    .toEqual([expect.stringMatching(/^illustration\./u)]);
  await expect(prepareThemeBuildMake(toolEnv, { id: build.id, group: 'mascot-poses' })).rejects.toThrow('Make your own resting mascot');
  const args = { id: build.id, group: 'missing' };
  const plan = await prepareThemeBuildMake(toolEnv, args);
  expect(plan).toMatchObject({ pictures: ['mascot.idle'], left: { build: 1 }, limited: true, waiting: true, version: build.version });
  expect((await call('theme_build_make', args)).isError).toBe(true);
  expect(fake.requests).toHaveLength(0);
  const made = await call('theme_build_make', args, plan);
  expect(made.isError, made.content).toBe(false);
  const finished = await vi.waitFor(async () => {
    const current: ThemeBuild = await ok(s.admin.get(`/api/admin/theme-builds/${build.id}`));
    expect(current.working).toBe(0);
    return current;
  });
  expect(finished.pictures.find((picture) => picture.id === 'mascot.idle')).toMatchObject({ state: 'ready', origin: 'generated' });
  expect(fake.requests).toHaveLength(1);
  const counters = { id: build.id, group: 'counters' };
  await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureBuildLimit: 3 }));
  const pair = await prepareThemeBuildMake(toolEnv, counters);
  expect(pair.pictures).toEqual(['counter.empty', 'counter.filled']);
  expect(pair.shown?.find((p) => p.id === 'counter.filled')).toMatchObject({
    reference: 'sent', referenceKey: 'batch:counter.empty', prompt: expect.stringContaining('Match the empty counter'),
  });
  await ok(s.admin.put('/api/admin/ai-connection-settings', { pictureBuildLimit: 1 }));
  const status = await call('theme_build_status', { id: build.id });
  expect(status.isError, status.content).toBe(false);
  expect(status.content).toContain('"id":"mascot.idle","state":"ready"');
  expect(status.content).toContain('"build":0');
  expect(status.content).not.toContain(finished.pictures.find((picture) => picture.id === 'mascot.idle')!.sha);
});
