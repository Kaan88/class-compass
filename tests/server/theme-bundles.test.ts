/** S59 (THM-2, THM-7; D-342/D-343): approval belongs to the exact served bytes. */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import JSZip from 'jszip';
import { z } from 'zod';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/server/app.ts';
import { loadConfig } from '../../src/server/config.ts';
import { openDatabase } from '../../src/server/db/client.ts';
import { auditEvents, customThemes, files, pendingFileRemovals, themeAssets, themeRevisions, userSettings } from '../../src/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import { createBackup, restoreBackup, uploadKeys } from '../../src/server/ops/backup.ts';
import { readBundleZip, writeBundleZip } from '../../src/server/modules/themes/bundleZip.ts';
import { sweepDeletedFileBytes } from '../../src/server/modules/files/sweep.ts';
import { makeSoundPack } from '../../src/shared/themePackage/sound.ts';
import { Sounds, StoredThemePackage, ThemePackage } from '../../src/shared/themePackage/schema.ts';
import { pruneThemeRevisions } from '../../src/server/modules/themes/assets.ts';
import { hashThemeAsset } from '../../src/server/modules/files/themePicture.ts';
import { BUNDLE_LIMITS, PictureManifest } from '../../src/shared/themePackage/bundle.ts';
import { PICTURE_BUDGETS, SLOTS } from '../../src/shared/themePackage/slots.ts';
import { idlePairFits } from '../../src/server/modules/themes/idleCelebration.ts';
import { THEME_KEYS } from '../../src/shared/themes.ts';
import { Mcp, makeToken, setAi } from '../mcp-helpers.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';
import { linkUrl, openLink } from '../student-helpers.ts';

// Recreate the strict a8521b36 renderer boundaries that changed in S61.
const legacyPictureRef = z.union([
  z.strictObject({ file: z.string().regex(/^assets\/[A-Za-z0-9.]+\.webp$/u), rimApplied: z.literal(true).optional() }),
  z.strictObject({ from: z.enum(THEME_KEYS) }),
]);
const legacyDisplay = StoredThemePackage.extend({
  sounds: Sounds.unwrap().omit({ muted: true }).nullable(),
  ambient: z.strictObject({ behaviour: z.enum(['fall', 'rise', 'drift', 'twinkle']) }).optional(),
  pictures: PictureManifest.and(z.record(z.string(), z.union([legacyPictureRef, z.array(legacyPictureRef)]))).optional(),
  motion: ThemePackage.shape.motion.extend({
    celebrate: ThemePackage.shape.motion.shape.celebrate.extend({ preset: z.enum(['hop', 'squash', 'pop', 'sway', 'grow']) }),
  }),
});
const legacyManifest = (answer: Record<string, unknown>) => {
  const manifest = { ...answer };
  delete manifest.assetHashes;
  delete manifest.revision;
  return legacyDisplay.parse(manifest);
};

const base = JSON.parse(fs.readFileSync(new URL('../../docs/examples/harbour.theme.json', import.meta.url), 'utf8')) as Record<string, unknown>;
const key = 'bundle-harbour';
const asset = 'assets/scene.strip.webp';
const host = 'board.example.org';
let dir: string, env: TestEnv, school: School;
beforeEach(async () => {
  const parent = path.resolve('data-test');
  await mkdir(parent, { recursive: true });
  dir = await mkdtemp(path.join(parent, 's59-'));
  env = await makeEnv({ DATA_DIR: dir, SPEAKERS_ORIGIN: `http://${host}` });
  school = await buildSchool(env);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await env.app.close();
  env.db.$client.close();
  await rm(dir, { recursive: true, force: true });
});

const reencodeScene = (source: Buffer) => sharp(source).webp({ quality: 85, alphaQuality: 100 }).toBuffer();

async function entries(color = '#a16e73', slug = key) {
  return new Map([
    ['theme.json', Buffer.from(JSON.stringify({ ...base, version: 2, key: slug, pictures: { 'scene.strip': { file: asset } } }))],
    [asset, await sharp({ create: { width: 960, height: 440, channels: 3, background: color } }).webp().toBuffer()],
  ]);
}
function cornerPicture() {
  const rgba = Buffer.alloc(96 * 96 * 4);
  for (let y = 16; y < 80; y++) for (let x = 16; x < 80; x++) rgba.set([33, 123, 89, 255], 4 * (y * 96 + x));
  return sharp(rgba, { raw: { width: 96, height: 96, channels: 4 } });
}

function addNonImageBytes(source: Buffer, chunk: string, marker: Buffer): Buffer {
  for (let offset = 12; offset + 8 <= source.length;) {
    const size = source.readUInt32LE(offset + 4);
    const end = offset + 8 + size;
    const next = end + size % 2;
    if (source.toString('ascii', offset, offset + 4) === chunk) {
      if (chunk === 'VP8X') {
        const copy = Buffer.from(source);
        marker.copy(copy, offset + 9);
        return copy;
      }
      const length = size + marker.length;
      const copy = Buffer.concat([source.subarray(0, end), marker, Buffer.alloc(length % 2), source.subarray(next)]);
      copy.writeUInt32LE(copy.length - 8, 4);
      copy.writeUInt32LE(length, offset + 4);
      return copy;
    }
    offset = next;
  }
  throw new Error(`Missing fixture chunk ${chunk}`);
}
const importZip = (zip: Buffer, client = school.admin, revision?: number) => {
  const boundary = 'fictional-theme-bundle';
  return client.req('POST', '/api/admin/themes/bundle' + (revision ? `?replaceRevision=${revision}&replaceKey=${key}` : ''), Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="example.cctheme"\r\nContent-Type: application/zip\r\n\r\n`), zip,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]), { 'content-type': `multipart/form-data; boundary=${boundary}` });
};
const preview = (revision: number) => school.admin.get(`/api/admin/themes/${key}?revision=${revision}`);
const publish = async (revision: number, digest?: string) => {
  const reviewDigest = digest ?? (await preview(revision)).body?.reviewDigest ?? 'a'.repeat(64);
  return school.admin.post(`/api/admin/themes/${key}/publish`, { revision, reviewed: true, reviewDigest });
};
const publicUrl = (sha: string) => `/theme-assets/${key}/${sha}.webp`;
const draftUrl = (role: string, sha: string, revision = 1) => `/api/${role}/themes/${key}/revisions/${revision}/pictures/${sha}.webp`;
const downloadBundle = (slug: string, revision?: number) => env.app.inject({
  url: `/api/admin/themes/${slug}/bundle${revision ? `?revision=${revision}` : ''}`, headers: { cookie: cookie(school.admin) },
});
const hashes = () => env.db.select().from(themeAssets).all();
const cookie = (client: Client) => [...client.cookies].map(([k, v]) => `${k}=${v}`).join('; ');

describe('S59 theme bundles', () => {
  it.each([1, 2])('S61 imports a v%i bundle with the retired ambient drawing shape and its warning', async (version) => {
    const content = await entries();
    const manifest = JSON.parse(content.get('theme.json')!.toString());
    content.set('theme.json', Buffer.from(JSON.stringify({ ...manifest, version,
      ambient: { preset: 'bubbles', density: 20, speed: 'slow', size: 'medium', color: 'accent' },
    })));
    await ok(importZip(writeBundleZip(content)));
    const draft = await ok(preview(1));
    expect(draft.package).toMatchObject({ version: 2, pictures: { 'scene.strip': { file: asset } } });
    expect(draft.package).not.toHaveProperty('ambient');
    expect(draft.report.warnings).toContainEqual(expect.objectContaining({ code: 'AMBIENT_DROPPED', path: 'ambient' }));
  });

  it('S61 the public manifest authorizes idle poses only while the published picture sizes are known', async () => {
    const content = await entries();
    const manifest = JSON.parse(content.get('theme.json')!.toString());
    const legacySounds = manifest.sounds;
    manifest.sounds = { ...legacySounds, muted: ['lessonStart'] };
    manifest.motion.celebrate.preset = 'dance';
    manifest.ambient = { behaviour: 'drift', density: 'many', moves: ['flap'] };
    const wings = 'assets/ambient.sprites.0.webp';
    manifest.pictures['ambient.sprites'] = [{ file: wings, autoMove: 'flap' }];
    content.set(wings, await cornerPicture().webp().toBuffer());
    manifest.pictures['mascot.cheer'] = { from: 'explorer' };
    manifest.pictures['mascot.celebrate'] = { from: 'explorer' };
    content.set('theme.json', Buffer.from(JSON.stringify(manifest)));
    await ok(importZip(writeBundleZip(content)));
    await ok(publish(1));
    const anon = new Client(env);
    const plain = `/api/themes/custom/${key}`, url = `${plain}?pair=1`;
    const initial = await anon.get(url);
    const { idleCelebrationPair, ...oldShape } = initial.body;
    expect(idleCelebrationPair).toBe(true);
    expect(oldShape.sounds.muted).toEqual(['lessonStart']);
    expect(() => legacyManifest(oldShape)).toThrow();
    const legacy = await anon.req('GET', plain, undefined, { 'if-none-match': initial.headers.etag! });
    expect(legacy.status).toBe(200);
    expect(legacy.body).toEqual({
      ...oldShape, motion: { ...manifest.motion, celebrate: { ...manifest.motion.celebrate, preset: 'hop' } },
      ambient: { behaviour: 'drift' },
      sounds: legacySounds,
      pictures: { ...manifest.pictures, 'ambient.sprites': [{ file: wings }] },
    });
    expect((await anon.req('GET', url, undefined, { 'if-none-match': legacy.headers.etag! })).status).toBe(200);
    expect((await anon.req('GET', plain, undefined, { 'if-none-match': legacy.headers.etag! })).status).toBe(304);
    expect((await anon.req('GET', url, undefined, { 'if-none-match': initial.headers.etag! })).status).toBe(304);
    const oldList = await ok(school.admin.get('/api/themes/available'));
    const newList = await ok(school.admin.get('/api/themes/available?motion=1'));
    const oldListEntry = oldList.themes.find((p: { key: string }) => p.key === key);
    expect(oldListEntry).toEqual(legacy.body);
    expect(legacyManifest(legacy.body).sounds).toEqual(legacySounds);
    expect(legacyManifest(oldListEntry).sounds).toEqual(legacySounds);
    // The mute alone would make the old renderer reject an otherwise compatible answer.
    expect(() => legacyManifest({ ...legacy.body, sounds: manifest.sounds })).toThrow();
    expect(newList.themes.find((p: { key: string }) => p.key === key)).toEqual(oldShape);
    const zip = await JSZip.loadAsync((await downloadBundle(key)).rawPayload);
    const exported = ThemePackage.parse(JSON.parse(await zip.file('theme.json')!.async('string')));
    expect(exported.sounds?.muted).toEqual(['lessonStart']);
    const row = hashes().find((row) => row.slot === 'scene.strip')!;
    env.db.update(files).set({ size: 0 }).where(eq(files.id, row.fileId)).run();
    const missing = await anon.req('GET', url, undefined, { 'if-none-match': initial.headers.etag! });
    expect(missing.status).toBe(200);
    expect(missing.body.idleCelebrationPair).toBe(false);
    expect(missing.headers.etag).not.toBe(initial.headers.etag);
  });

  it.each([
    [{ from: 'arena', spriteIndex: 5 }, true], [{ from: 'arena', spriteIndex: 6 }, false],
    [{ from: 'arena', spriteIndex: -1 }, false], [{ from: 'arena', spriteIndex: 0.5 }, false],
    [{ file: 'assets/celebration.sprites.0.webp', autoMove: 'flap' }, false],
  ] as const)('THM-7: validates a celebration reference against its own position limit (%j)', (ref, valid) => {
    expect(PictureManifest.safeParse({ 'celebration.sprites': [ref] }).success).toBe(valid);
    expect(PictureManifest.safeParse({ 'ambient.sprites': [{ from: 'arena', spriteIndex: 5 }] }).success).toBe(false);
    expect(PictureManifest.safeParse({ 'celebration.sprites': [{ from: 'arena', spriteIndex: 1 }, { from: 'arena' }] }).success).toBe(false);
    expect(PictureManifest.safeParse({ 'counter.empty': { from: 'arena', spriteIndex: 0 } }).success).toBe(false);
  });

  it('THM-7: only current pages receive celebration positions, while older pages keep the rest of the theme', async () => {
    const content = await entries();
    const manifest = JSON.parse(content.get('theme.json')!.toString());
    const celebrations = 'celebration.sprites';
    manifest.pictures[celebrations] = [{ from: 'arena', spriteIndex: 1 }, { from: 'arena', spriteIndex: 2 }];
    content.set('theme.json', Buffer.from(JSON.stringify(manifest)));
    await ok(importZip(writeBundleZip(content)));
    await ok(publish(1));
    const publicUrl = `/api/themes/custom/${key}`;
    for (const query of ['', '?pair=1', '?pair=2']) {
      const body = await ok(school.admin.get(publicUrl + query));
      expect(body.pictures[celebrations]).toEqual(query.endsWith('2') ? manifest.pictures[celebrations] : []);
      expect(body.pictures['scene.strip']).toEqual(manifest.pictures['scene.strip']);
    }
    for (const query of ['', '?motion=1', '?motion=2']) {
      const list = await ok(school.admin.get('/api/themes/available' + query));
      expect(list.themes.find((p: { key: string }) => p.key === key).pictures[celebrations])
        .toEqual(query.endsWith('2') ? manifest.pictures[celebrations] : []);
    }
    const exported = await readBundleZip((await downloadBundle(key)).rawPayload);
    expect(JSON.parse(exported.get('theme.json')!.toString()).pictures[celebrations]).toEqual(manifest.pictures[celebrations]);
  });

  it('S61 refuses a pair one byte over the student home budget even when each file fits its slot', () => {
    const size = (extra: number) => (_source: string, slot: string) => ({
      identity: slot, bytes: slot === 'scene.strip' ? PICTURE_BUDGETS.studentHome - 160_000 + extra : 40_000,
    });
    expect(idlePairFits('explorer', undefined, size(0))).toBe(true);
    expect(idlePairFits('explorer', undefined, size(1))).toBe(false);
  });

  it('D4 rejects an approval and conditional GET for different content at the same revision after restore', async () => {
    await ok(importZip(writeBundleZip(await entries())));
    const old = await ok(preview(1));
    await ok(publish(1, old.reviewDigest));
    const publicPath = `/api/themes/custom/${key}`;
    const previous = await new Client(env).get(publicPath);
    const stored = env.db.select().from(themeRevisions).where(eq(themeRevisions.themeKey, key)).get()!;
    const newManifest = { ...stored.manifestJson, name: { en: 'Different Harbour', tr: 'Başka Liman' } };
    env.db.update(themeRevisions).set({ manifestJson: newManifest }).where(eq(themeRevisions.themeKey, key)).run();
    env.db.update(customThemes).set({ packageJson: newManifest, manifestJson: newManifest }).where(eq(customThemes.key, key)).run();
    expect((await publish(1, old.reviewDigest)).status).toBe(409);
    const response = await new Client(env).req('GET', publicPath, undefined, { 'if-none-match': previous.headers.etag! });
    expect(response.status).toBe(200);
    expect(response.body.name.en).toBe('Different Harbour');
    expect(response.headers.etag).not.toBe(previous.headers.etag);
  });

  it('D7 exports the compact manifest accepted by the bounded importer', async () => {
    await ok(importZip(writeBundleZip(await entries())));
    const download = await downloadBundle(key);
    const zip = await JSZip.loadAsync(download.rawPayload);
    const source = await zip.file('theme.json')!.async('string');
    expect(source).toBe(JSON.stringify(JSON.parse(source)));
  });

  it('DC1/DC3 applies the documented rollback SQL to a throw-away DB and sweeps only newly orphaned theme files on the app clock', async () => {
    await ok(importZip(writeBundleZip(await entries())));
    const incompatibleAsset = hashes()[0]!;
    const keepKey = 'keep-on-explorer';
    const compatible = await entries('#3f7c67', keepKey);
    compatible.set('theme.json', Buffer.from(JSON.stringify({
      ...JSON.parse(compatible.get('theme.json')!.toString()), base: 'explorer',
    })));
    await ok(importZip(writeBundleZip(compatible)));
    const retainedAsset = hashes().find((a) => a.themeKey === keepKey)!;
    await ok(publish(1));
    await ok(school.admin.patch(`/api/admin/classes/${school.c3a.id}`, { theme: key }));
    const retainedSettings = {
      categories: { lessonAutoEnded: false }, lessonAutoEndedEmail: false,
      digest: { enabled: false, hour: 16, includeNames: false },
    };
    const setting = { userId: school.ayse.id, key: 'notifications.settings', updatedAt: env.clock.now() };
    env.db.insert(userSettings).values([
      { ...setting, valueJson: { ...retainedSettings, categories: { ...retainedSettings.categories, themeDecided: false } } },
      { ...setting, userId: school.mehmet.id, valueJson: retainedSettings },
      { ...setting, key: 'different.settings', valueJson: { categories: { themeDecided: false } } },
    ]).run();
    const ops = fs.readFileSync(new URL('../../docs/OPERATIONS.md', import.meta.url), 'utf8');
    const sql = /CREATE TEMP TABLE cc_rollback_theme_keys[\s\S]*?COMMIT;/u.exec(ops)![0];
    env.db.$client.exec(`PRAGMA foreign_keys = ON; BEGIN IMMEDIATE; ${sql}`);
    expect(env.db.$client.pragma('foreign_key_check')).toEqual([]);
    expect(env.db.select().from(userSettings).all()).toEqual(expect.arrayContaining([
      { ...setting, valueJson: retainedSettings },
      { ...setting, userId: school.mehmet.id, valueJson: retainedSettings },
      { ...setting, key: 'different.settings', valueJson: { categories: { themeDecided: false } } },
    ]));
    expect(env.db.select().from(customThemes).all().map((t) => t.key)).toEqual([keepKey]);
    expect(hashes().map((a) => a.themeKey)).toEqual([keepKey]);
    expect(env.db.$client.prepare('select theme from classes where id = ?').get(school.c3a.id)).toEqual({ theme: 'classroom' });
    await sweepDeletedFileBytes(env.deps);
    expect(env.db.select().from(files).where(eq(files.id, incompatibleAsset.fileId)).get()?.deletedAt).toBe(env.clock.now());
    expect(env.db.select().from(files).where(eq(files.id, retainedAsset.fileId)).get()?.deletedAt).toBeNull();
  });
  it('D2/E2 refuses a JSON replacement checked before another administrator saved a picture revision', async () => {
    const path = `/api/admin/themes/${key}`;
    await ok(importZip(writeBundleZip(await entries())));
    await ok(publish(1));
    const source = JSON.stringify({ ...base, key });
    const checked = await ok(school.admin.post('/api/admin/themes/validate', { source }));
    expect(checked.existingRevision).toBe(1);
    await ok(importZip(writeBundleZip(await entries('#2a724f')), school.admin, 1));
    const stale = await school.admin.put(path, { source, revision: checked.existingRevision });
    expect(stale.status).toBe(409);
    expect(stale.body.error.details.reason).toBe('THEME_REVISION_CHANGED');
    expect(await ok(school.admin.get(path))).toMatchObject({ selectedRevision: 2, package: { pictures: { 'scene.strip': { file: asset } } } });
    expect(await ok(new Client(env).get(`/api/themes/custom/${key}`))).toMatchObject({ revision: 1 });
  });
  it.each(THEME_KEYS)('exports the %s example as a recolour that both AI tools accept (THM-2)', async (builtin) => {
    const zip = fs.readFileSync(new URL(`../../docs/examples/${builtin}.cctheme`, import.meta.url));
    const draft = await ok(importZip(zip));
    await setAi(school.admin, { mcpEnabled: true });
    try {
      const admin = new Mcp(env, (await makeToken(school.admin, { scopes: ['themes:write'] })).secret);
      await admin.init();
      const exported = await admin.call('export_theme', { key: draft.key });
      expect(exported.isError, exported.text).toBe(false);
      const pkg = { ...exported.data.package, key: 'example-recolour' };
      const validated = await admin.call('validate_theme', { package: pkg });
      const imported = await admin.call('import_theme_draft', { package: pkg });
      expect.soft(validated.data.report.errors).toEqual([]);
      expect.soft(validated.data.report.ok).toBe(true);
      expect(imported.isError, imported.text).toBe(false);
      expect(imported.data).toMatchObject({ key: pkg.key, status: 'draft', bundle: false });
    } finally {
      await setAi(school.admin, { mcpEnabled: false });
    }
  });

  it.each(['VP8 ', 'VP8L', 'ALPH', 'VP8X'])('removes non-image bytes inside %s on import (THM-2)', async (chunk) => {
    const cutout = chunk === 'ALPH' || chunk === 'VP8X';
    const slot = cutout ? 'frame.cornerAccent' : 'scene.strip';
    const file = `assets/${slot}.webp`;
    const picture = cutout ? cornerPicture() : sharp({ create: { width: 960, height: 440, channels: 3, background: '#a16e73' } });
    const original = await picture.webp({ lossless: chunk === 'VP8L' }).toBuffer();
    const marker = Buffer.from(chunk === 'VP8X' ? 'XYZ' : 'Fictional metadata');
    const upload = addNonImageBytes(original, chunk, marker);
    expect((await sharp(upload).raw().toBuffer()).equals(await sharp(original).raw().toBuffer())).toBe(true);
    const zip = writeBundleZip(new Map([
      ['theme.json', Buffer.from(JSON.stringify({ ...base, key, pictures: { [slot]: { file } } }))],
      [file, upload],
    ]));
    await ok(importZip(zip));
    const exported = await readBundleZip((await downloadBundle(key)).rawPayload);
    expect(exported.get(file)!.includes(marker)).toBe(false);
  });

  it('reads post-switchover v1 recolours as v2, dropping retired art with a warning', async () => {
    const source = JSON.stringify({ ...base, key, version: 1, art: { pattern: 'retired drawing' } });
    const draft = await ok(school.admin.post('/api/admin/themes', { source }));
    expect(draft.warnings).toBe(1);
    await ok(school.admin.post(`/api/admin/themes/${key}/enable`));
    const live = await ok(new Client(env).get(`/api/themes/custom/${key}`));
    expect(live.version).toBe(2);
    expect(live).not.toHaveProperty('pictures');
    expect(live).not.toHaveProperty('art');
  });

  it('keeps uploads private until exact publication and restores the published bytes on an empty volume', async () => {
    const zip = writeBundleZip(await entries());
    const anon = new Client(env);
    const student = await addStudent(school.teacherA, school.c3a.id, { fullName: 'Ada Kurgu' });
    const studentClient = await openLink(env, await linkUrl(school.teacherA, school.c3a.id, student.id));
    for (const who of [anon, school.teacherA, studentClient]) expect((await importZip(zip, who)).status).toBe(who === school.teacherA ? 403 : 401);
    expect(await ok(importZip(zip))).toMatchObject({ status: 'draft', revision: 1, publishedRevision: null });
    const { sha256, fileId } = hashes()[0]!;
    for (const who of [anon, school.teacherA, school.admin, studentClient]) expect((await who.get(publicUrl(sha256))).status).toBe(404);
    expect((await env.app.inject({ url: publicUrl(sha256), headers: { host } })).statusCode).toBe(404);
    expect((await school.admin.get(`/api/files/${fileId}`)).status).toBe(404);
    expect((await school.admin.del(`/api/files/${fileId}`)).status).toBe(404);
    // Even a stale owner link cannot make a school theme picture part of a child's export.
    env.db.update(files).set({ ownerStudentId: student.id }).where(eq(files.id, fileId)).run();
    const childExport = await ok(school.admin.post(`/api/admin/students/${student.id}/export`));
    const download = await env.app.inject({ url: `/api/admin/exports/${childExport.token}`, headers: { cookie: cookie(school.admin) } });
    const childZip = await JSZip.loadAsync(download.rawPayload);
    expect(Object.keys(childZip.files).filter((name) => name.startsWith('uploads/') || name === 'tables/files.csv' || name === 'tables/theme_assets.csv')).toEqual([]);
    env.db.update(files).set({ ownerStudentId: null }).where(eq(files.id, fileId)).run();
    expect((await school.admin.get(draftUrl('admin', sha256))).headers['cache-control']).toBe('no-store');
    expect((await school.teacherA.get(draftUrl('admin', sha256))).status).toBe(404);
    expect((await school.teacherA.get(draftUrl('teacher', sha256))).status).toBe(404);
    expect((await anon.get(draftUrl('teacher', sha256))).status).toBe(404);
    env.db.update(customThemes).set({ createdBy: school.ayse.id }).run();
    expect((await school.teacherA.get(draftUrl('teacher', sha256))).status).toBe(200);
    expect((await school.teacherB.get(draftUrl('teacher', sha256))).status).toBe(404);

    expect((await school.admin.post(`/api/admin/themes/${key}/publish`, { revision: 1 })).status).toBe(400);
    expect((await school.admin.post(`/api/admin/themes/${key}/enable`)).status).toBe(409);
    expect((await publish(2)).status).toBe(409);
    expect(await ok(publish(1))).toMatchObject({ status: 'enabled', publishedRevision: 1 });
    const manifest = await anon.get(`/api/themes/custom/${key}`);
    expect(manifest.headers.etag).toMatch(/^"[a-f0-9]{64}"$/u);
    expect(manifest.body.assetHashes).toEqual({ 'scene.strip': sha256 });
    const live = await env.app.inject({ url: publicUrl(sha256), headers: { host } });
    expect(live.statusCode).toBe(200);
    expect(live.headers).toMatchObject({
      'content-type': 'image/webp', 'cache-control': 'private, max-age=2592000, immutable',
      'x-content-type-options': 'nosniff', 'content-security-policy': 'sandbox',
    });
    const exported = await env.app.inject({ url: `/api/admin/themes/${key}/bundle`, headers: { cookie: cookie(school.admin) } });
    expect((await readBundleZip(exported.rawPayload)).get(asset)).toEqual(live.rawPayload);

    const backup = await createBackup({ config: env.config, sqlite: env.db.$client, kind: 'local', now: env.clock.now(), includeUploads: true });
    const restoredConfig = loadConfig({ NODE_ENV: 'test', DATA_DIR: path.join(dir, 'empty'), SECRET_PEPPER: 'example-test-pepper-0123456789' });
    await restoreBackup({ config: restoredConfig, file: backup.file, now: env.clock.now(), force: false, probe: async () => false });
    const restoredDb = openDatabase(restoredConfig.dbPath);
    const restored = await buildApp({ ...env.deps, config: restoredConfig, db: restoredDb });
    try {
      const response = await restored.inject({ url: publicUrl(sha256) });
      expect(response.statusCode).toBe(200);
      expect(response.rawPayload).toEqual(live.rawPayload);
    } finally {
      await restored.close();
      restoredDb.$client.close();
    }
    await ok(school.admin.post(`/api/admin/themes/${key}/disable`));
    expect((await anon.get(publicUrl(sha256))).status).toBe(404);
  });

  it('deduplicates across themes, keeps the old pointer for replacement, and prunes only unreferenced files', async () => {
    const outside = await entries();
    await ok(importZip(writeBundleZip(outside)));
    await ok(publish(1));
    const copy = await entries('#a16e73', 'another-bundle');
    copy.set(asset, outside.get(asset)!);
    await ok(importZip(writeBundleZip(copy)));
    expect(env.db.select().from(files).all()).toHaveLength(1);
    const original = hashes().find((a) => a.themeKey === key)!;
    expect(hashes().find((a) => a.themeKey === 'another-bundle')?.sha256).toBe(original.sha256);
    expect(original.sha256).toBe(hashThemeAsset(await reencodeScene(outside.get(asset)!)));
    expect(original.sha256).not.toBe(hashThemeAsset(outside.get(asset)!));
    await ok(importZip(writeBundleZip(await entries('#706ea1')), school.admin, 1));
    const next = hashes().find((a) => a.themeKey === key && a.revision === 2)!;
    expect((await school.admin.get(publicUrl(next.sha256))).status).toBe(404);
    expect((await school.admin.get(publicUrl(original.sha256))).status).toBe(200);
    expect((await publish(1)).status).toBe(409);
    await ok(publish(2));
    expect((await school.admin.get(publicUrl(original.sha256))).status).toBe(404);
    const rollbackUrl = `/api/admin/themes/${key}/rollback`;
    expect((await school.teacherA.post(rollbackUrl, { revision: 1, reviewed: true })).status).toBe(403);
    expect((await school.admin.post(rollbackUrl, { revision: 1, reviewed: false })).status).toBe(400);
    expect(await ok(school.admin.post(rollbackUrl, { revision: 1, reviewed: true }))).toMatchObject({ revision: 2, publishedRevision: 1, status: 'enabled', pendingRevision: null });
    expect((await school.admin.get(publicUrl(original.sha256))).status).toBe(200);
    expect((await school.admin.get(publicUrl(next.sha256))).status).toBe(404);
    expect(env.db.select().from(themeRevisions).all().find((row) => row.themeKey === key && row.revision === 2)?.retiredAt).toBe(env.clock.now());
    expect(env.db.select().from(auditEvents).where(eq(auditEvents.action, 'theme.rollback')).get()?.entityId).toBe(key);
    expect(await ok(school.admin.get(`/api/admin/themes/${key}`))).toMatchObject({ selectedRevision: 1 });
    await ok(publish(2));
    pruneThemeRevisions(env.db, env.clock.now() + BUNDLE_LIMITS.retention + 1);
    expect(hashes().some((a) => a.themeKey === key && a.revision === 1)).toBe(false);
    expect(env.db.select().from(files).where(eq(files.id, original.fileId)).get()?.deletedAt).toBeNull();
    await ok(school.admin.req('DELETE', '/api/admin/themes/another-bundle', { confirm: 'another-bundle' }));
    expect(env.db.select().from(files).where(eq(files.id, original.fileId)).get()?.deletedAt).not.toBeNull();
  });

  it('rejects each archive fault for its own reason, with a valid import as control', async () => {
    const good = await entries();
    const archive = writeBundleZip(good);
    const end = archive.subarray(-22);
    const central = end.readUInt32LE(16);
    const changeCentral = (change: (zip: Buffer, at: number) => void, source = archive) => {
      const zip = Buffer.from(source);
      change(zip, zip.subarray(-22).readUInt32LE(16));
      return zip;
    };
    const jszip = () => {
      const zip = new JSZip();
      for (const [name, data] of good) zip.file(name, data, { createFolders: false });
      return zip;
    };
    const zipped = (zip: JSZip) => zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });

    // Same local entries and names, with one duplicate directory record.
    const record = archive.subarray(central, central + 46 + archive.readUInt16LE(central + 28));
    const duplicateEnd = Buffer.from(end);
    duplicateEnd.writeUInt16LE(3, 8); duplicateEnd.writeUInt16LE(3, 10);
    duplicateEnd.writeUInt32LE(end.readUInt32LE(12) + record.length, 12);
    const duplicate = Buffer.concat([archive.subarray(0, -22), record, duplicateEnd]);

    // An inert gap before the central directory changes only the upload size.
    const padding = Buffer.alloc(BUNDLE_LIMITS.zip + 1 - archive.length);
    const paddedEnd = Buffer.from(end);
    paddedEnd.writeUInt32LE(central + padding.length, 16);
    const oversized = Buffer.concat([archive.subarray(0, central), padding, archive.subarray(central, -22), paddedEnd]);
    // A valid provenance object whose insignificant whitespace exceeds the inflated budget.
    const inflated = await zipped(jszip().file('provenance.json', '{}' + ' '.repeat(BUNDLE_LIMITS.inflated)));
    const deflated = await zipped(jszip());
    const crowded = new Map(good);
    for (let i = crowded.size; i < 65; i++) crowded.set(`assets/extra.${i}.webp`, Buffer.alloc(0));

    const cases = {
      unlisted: writeBundleZip(new Map([...good, ['assets/pattern.webp', Buffer.from('unexpected')]])),
      entryPath: await zipped(jszip().file('../unlisted.txt', '', { createFolders: false })),
      compressedSize: oversized,
      inflatedSize: inflated,
      encrypted: changeCentral((zip, at) => zip.writeUInt16LE(1, at + 8)),
      duplicate,
      entryType: changeCentral((zip, at) => zip.writeUInt32LE(0xa0000000, at + 38)),
      entrySize: changeCentral((zip, at) => zip.writeUInt32LE(zip.readUInt32LE(at + 24) - 1, at + 24), deflated),
      entryCount: writeBundleZip(crowded),
    };
    for (const [reason, bytes] of Object.entries(cases)) {
      const refusal = await importZip(bytes);
      expect(refusal.status, reason).toBe(400);
      expect(refusal.body.error.details.report.errors[0], reason).toMatchObject({ code: 'BUNDLE', params: { reason } });
    }
    expect(env.db.select().from(customThemes).all()).toHaveLength(0);
    expect(await uploadKeys(env.config.uploadsDir)).toEqual([]);
    await ok(importZip(archive));
  });

  it('reports a specific picture slot and reason in the API and bundle checker without logging the input', async () => {
    const good = await entries();
    const wrong = writeBundleZip(new Map([...good, [asset, Buffer.from('private source text')]]));
    const response = await importZip(wrong);
    expect(response.status).toBe(400);
    const report = response.body.error.details.report;
    expect(report.errors[0]).toMatchObject({ code: 'BUNDLE', path: 'pictures.scene.strip', params: { reason: 'pictureDecode' } });
    expect(JSON.stringify(response.body)).not.toContain('private source text');
    const nested = await importZip(writeBundleZip(new Map([...good, [asset, writeBundleZip(good)]])));
    expect(nested.status).toBe(400);
    expect(nested.body.error.details.report.errors[0]).toMatchObject({ path: 'pictures.scene.strip', params: { reason: 'pictureDecode' } });
    const invalidManifest = writeBundleZip(new Map([...good, ['theme.json', Buffer.from(JSON.stringify({ ...base, version: 2, base: 'private source text' }))]]));
    const refused = await importZip(invalidManifest);
    expect(refused.status).toBe(400);
    expect(refused.body.error.details.report.errors[0]).toMatchObject({ code: 'BASE_REMOVED', path: 'base' });
    expect(JSON.stringify(refused.body)).not.toContain('private source text');

    const file = path.join(dir, 'wrong.cctheme');
    fs.writeFileSync(file, wrong);
    const cli = spawnSync(process.execPath, ['scripts/theme-check.ts', file], { encoding: 'utf8' });
    expect(cli.status).toBe(1);
    expect(JSON.parse(cli.stdout)).toEqual(report);
    expect(cli.stderr).toBe('');
  });

  it('accepts a picture inside its byte limit that grows when it is encoded again, and still refuses one over it (D-342)', async () => {
    const { size: { w, h }, maxBytes } = SLOTS['scene.strip'];
    let n = 7;
    const coarse = Buffer.from(Array.from({ length: (w / 8) * (h / 8) * 3 }, () => (n = (n * 48271) % 2147483647) % 256));
    const cloudy = await sharp(await sharp(coarse, { raw: { width: w / 8, height: h / 8, channels: 3 } }).png().toBuffer()).resize(w, h, { fit: 'fill', kernel: 'cubic' }).png().toBuffer();
    const good = await entries();
    const small = await sharp(cloudy).webp({ quality: 40 }).toBuffer();
    expect(small.length).toBeLessThan(maxBytes);
    expect((await reencodeScene(small)).length).toBeGreaterThan(maxBytes);
    await ok(importZip(writeBundleZip(new Map([...good, [asset, small]]))));
    const stored = (await readBundleZip((await downloadBundle(key)).rawPayload)).get(asset)!;
    expect(stored.equals(small)).toBe(false); // never the uploaded bytes
    expect(stored.length).toBeLessThanOrEqual(maxBytes);

    const large = await sharp(cloudy).webp({ quality: 95 }).toBuffer();
    expect(large.length).toBeGreaterThan(maxBytes);
    const refused = await importZip(writeBundleZip(new Map([...await entries(undefined, 'too-large'), [asset, large]])));
    expect(refused.status).toBe(400);
    expect(refused.body.error.details.report.errors[0]).toMatchObject({ path: 'pictures.scene.strip', params: { reason: 'pictureBytes' } });
  });

  it('keeps stored WebP bytes and an applied dark rim stable across bundle export and reimport', async () => {
    const good = await entries();
    const file = 'assets/frame.cornerAccent.webp';
    const picture = cornerPicture;
    const original = await picture().webp({ lossless: true }).toBuffer();
    const tagged = await picture().withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/">Fictional metadata</x:xmpmeta>').webp().toBuffer();
    const manifest = { ...base, version: 2, key, scheme: 'dark', stickerRim: 'auto', pictures: {
      'scene.strip': { file: asset }, 'frame.cornerAccent': { file },
    } };
    good.set(file, original);
    good.set('theme.json', Buffer.from(JSON.stringify(manifest)));
    await ok(importZip(writeBundleZip(good)));
    const first = await readBundleZip((await downloadBundle(key)).rawPayload);
    expect(first.get(asset)).toEqual(await reencodeScene(good.get(asset)!));
    const rim = first.get(file)!;
    expect(rim.equals(original)).toBe(false);
    expect(hashes().find((a) => a.slot === 'frame.cornerAccent')?.lockJson).toMatchObject({ alphaBox: [13, 13, 83, 83] });
    const exported = ThemePackage.parse(JSON.parse(first.get('theme.json')!.toString()));
    expect(exported.pictures?.['frame.cornerAccent']).toEqual({ file, rimApplied: true });
    const copy = 'round-trip-copy';
    first.set('theme.json', Buffer.from(JSON.stringify({ ...exported, key: copy })));
    await ok(importZip(writeBundleZip(first)));
    const reexported = await readBundleZip((await downloadBundle(copy)).rawPayload);
    expect(reexported.get(file)).toEqual(rim);
    expect(reexported.get(asset)).toEqual(first.get(asset));
    const hashesOf = (slug: string) => hashes().filter((row) => row.themeKey === slug).map((row) => [row.slot, row.sha256]);
    expect(hashesOf(copy)).toEqual(hashesOf(key));

    // An imported mark only bypasses the rim, never inspection or metadata stripping.
    first.set(file, tagged);
    first.set('theme.json', Buffer.from(JSON.stringify({ ...exported, key: 'metadata-copy' })));
    await ok(importZip(writeBundleZip(first)));
    const clean = await readBundleZip((await downloadBundle('metadata-copy')).rawPayload);
    expect(await sharp(tagged).metadata()).toHaveProperty('xmp');
    expect((await sharp(clean.get(file)!).metadata()).xmp).toBeUndefined();
    first.set(file, good.get(asset)!);
    first.set('theme.json', Buffer.from(JSON.stringify({ ...exported, key: 'invalid-marked-copy' })));
    const wrong = await importZip(writeBundleZip(first));
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.details.report.errors[0]).toMatchObject({ path: 'pictures.frame.cornerAccent', params: { reason: 'pictureFormat' } });
  });

  it('keeps custom sound parameters, overrides and resolved cues identical through a .cctheme round trip', async () => {
    await ok(importZip(writeBundleZip(await entries())));
    const first = await readBundleZip((await downloadBundle(key)).rawPayload);
    const snd = (bytes: Buffer) => ThemePackage.parse(JSON.parse(bytes.toString())).sounds!;
    const original = snd(first.get('theme.json')!);
    expect(original.overrides).toBeDefined();
    expect(original).toEqual(base.sounds);
    const copy = 'sound-test-copy';
    first.set('theme.json', Buffer.from(JSON.stringify({ ...JSON.parse(first.get('theme.json')!.toString()), key: copy })));
    await ok(importZip(writeBundleZip(first)));
    const next = await readBundleZip((await downloadBundle(copy)).rawPayload);
    const repeated = snd(next.get('theme.json')!);
    expect(repeated).toEqual(original);
    expect(makeSoundPack(repeated, repeated.overrides)).toEqual(makeSoundPack(original, original.overrides));
  });

  it('exports and previews the exact published or pending revision', async () => {
    const original = await entries();
    const replacement = await entries('#706ea1');
    await ok(importZip(writeBundleZip(original)));
    await ok(publish(1));
    await ok(importZip(writeBundleZip(replacement), school.admin, 1));
    for (const [revision, contents] of [[1, original], [2, replacement]] as const) {
      const got = await ok(school.admin.get(`/api/admin/themes/${key}?revision=${revision}`));
      expect(got.selectedRevision).toBe(revision);
      expect(got.summary.publishedRevision).toBe(1);
      const sha = hashes().find((a) => a.revision === revision)!.sha256;
      expect(got.package.assetHashes).toEqual({ 'scene.strip': sha });
      const zip = await downloadBundle(key, revision);
      expect(zip.headers['content-disposition']).toContain(`${key}-r${revision}.cctheme`);
      expect((await readBundleZip(zip.rawPayload)).get(asset)).toEqual(await reencodeScene(contents.get(asset)!));
    }
    expect((await readBundleZip((await downloadBundle(key)).rawPayload)).get(asset)).toEqual(await reencodeScene(original.get(asset)!));
    expect((await downloadBundle(key, 99)).statusCode).toBe(404);
  });

  it('cleans partial writes and recovers a crash snapshot through the durable removal journal', async () => {
    const zip = writeBundleZip(await entries());
    const write = fs.writeFileSync.bind(fs);
    vi.spyOn(fs, 'writeFileSync').mockImplementationOnce((file, data, options) => {
      write(file, Buffer.from(data as Uint8Array).subarray(0, 20), options);
      throw new Error('Test partial picture write');
    });
    expect((await importZip(zip)).status).toBe(500);
    expect(await uploadKeys(env.config.uploadsDir)).toEqual([]);
    expect(env.db.select().from(files).all()).toEqual([]);
    expect(env.db.select().from(pendingFileRemovals).all()).toEqual([]);

    const crashConfig = loadConfig({ NODE_ENV: 'test', DATA_DIR: path.join(dir, 'crash'), SECRET_PEPPER: 'example-test-pepper-0123456789' });
    fs.mkdirSync(crashConfig.DATA_DIR, { recursive: true });
    const rename = fs.renameSync.bind(fs);
    vi.spyOn(fs, 'renameSync').mockImplementationOnce((from, to) => {
      rename(from, to);
      // Snapshot just after the rename, before SQLite commits the file/revision or clears the journal.
      write(crashConfig.dbPath, env.db.$client.serialize());
      fs.cpSync(env.config.uploadsDir, crashConfig.uploadsDir, { recursive: true });
      throw new Error('Test interrupted process');
    });
    expect((await importZip(zip)).status).toBe(500);
    const reopened = openDatabase(crashConfig.dbPath);
    try {
      expect(await uploadKeys(crashConfig.uploadsDir)).toHaveLength(1);
      expect(reopened.select().from(files).all()).toEqual([]);
      expect(reopened.select().from(pendingFileRemovals).all()).toHaveLength(2);
      await sweepDeletedFileBytes({ db: reopened, config: crashConfig, now: env.clock.now });
      expect(await uploadKeys(crashConfig.uploadsDir)).toEqual([]);
      expect(reopened.select().from(pendingFileRemovals).all()).toEqual([]);
    } finally {
      reopened.$client.close();
    }
  });

  it('rolls back the filesystem journal, candidate and publish pointer at persistence boundaries', async () => {
    const zip = writeBundleZip(await entries());
    vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => { throw new Error('Test rename interruption'); });
    expect((await importZip(zip)).status).toBe(500);
    expect(env.db.select().from(files).all()).toEqual([]);
    expect(env.db.select().from(pendingFileRemovals).all()).toEqual([]);
    expect(await uploadKeys(env.config.uploadsDir)).toEqual([]);
    env.db.$client.exec("create trigger s59_test_ref before insert on theme_assets begin select raise(abort,'test reference interruption'); end");
    expect((await importZip(zip)).status).toBe(500);
    expect(env.db.select().from(themeRevisions).all()).toEqual([]);
    expect(env.db.select().from(files).all()).toEqual([]);
    expect(await uploadKeys(env.config.uploadsDir)).toEqual([]);
    env.db.$client.exec('drop trigger s59_test_ref');
    await ok(importZip(zip));
    env.db.$client.exec("create trigger s59_test_audit before insert on audit_events when new.action = 'theme.enable' begin select raise(abort,'test publish interruption'); end");
    expect((await publish(1)).status).toBe(500);
    expect(env.db.select().from(customThemes).get()?.publishedRevision).toBeNull();
    expect((await school.admin.get(publicUrl(hashes()[0]!.sha256))).status).toBe(404);
    expect((await school.admin.get(draftUrl('admin', hashes()[0]!.sha256))).status).toBe(200);
  });
});
