/** THM-10 / S61: a whole theme with the real picture processing, from the provider's answers (a local fake) to a published theme. */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { themeAssets } from '../../src/server/db/schema.ts';
import { BUILD_PICTURES, DERIVED_PICTURES, type ThemeBuild } from '../../src/shared/contracts/themeBuilds.ts';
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
      fake.picture = text.includes('Isolate on a transparent background') ? cutout : text.includes('1536x1024') ? wide : tile;
    }
    return false;
  };
  const source = JSON.stringify({ ...JSON.parse(fs.readFileSync(new URL('../../docs/examples/harbour.theme.json', import.meta.url), 'utf8')), key: 'whole-flow' });
  let b: ThemeBuild = await ok(s.admin.post('/api/admin/theme-builds', { source, texts: { mascot: 'a small red fox', scene: 'a quiet meadow', style: 'soft cut paper' } }));
  const at = `/api/admin/theme-builds/${b.id}`;
  const paid = BUILD_PICTURES.filter((id) => !DERIVED_PICTURES.includes(id));
  await ok(s.admin.post(`${at}/make`, { pictures: paid, opId: randomUUID() }));
  b = await vi.waitFor(async () => {
    const now: ThemeBuild = await ok(s.admin.get(at));
    expect(now.working).toBe(0);
    return now;
  }, { timeout: 90_000, interval: 250 });
  expect(b.pictures.filter((p) => p.state !== 'ready').map((p) => `${p.id}: ${p.state} ${p.failure}`)).toEqual([]);
  expect(b).toMatchObject({ used: paid.length, ready: BUILD_PICTURES.length });

  const { theme, report } = await ok(s.admin.post(`${at}/save`));
  expect(report.errors).toEqual([]);
  expect(theme).toMatchObject({ status: 'draft', revision: 1 });
  const { package: saved } = await ok(s.admin.get('/api/admin/themes/whole-flow'));
  // The bar has the colour of the picture's own ground (lossy WebP moves it by a level or two).
  [1, 3, 5].forEach((i) => expect(Math.abs(parseInt(saved.bandColor.slice(i, i + 2), 16) - parseInt(GROUND.slice(i, i + 2), 16))).toBeLessThanOrEqual(3));
  const assets = env.db.select().from(themeAssets).all();
  expect(assets.map((a) => a.slot).sort()).toEqual([...BUILD_PICTURES].sort());
  expect(new Set(assets.map((a) => a.origin))).toEqual(new Set(['generated']));
  await ok(s.admin.post('/api/admin/themes/whole-flow/publish', { revision: 1, reviewed: true }));
  expect((await s.admin.get('/api/themes/custom/whole-flow')).status).toBe(200);
}, 120_000);
