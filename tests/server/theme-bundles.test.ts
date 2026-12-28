/** S59 (THM-2, THM-7; D-342/D-343): approval belongs to the exact served bytes. */
import fs from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/server/app.ts';
import { loadConfig } from '../../src/server/config.ts';
import { openDatabase } from '../../src/server/db/client.ts';
import { customThemes, files, pendingFileRemovals, themeAssets, themeRevisions } from '../../src/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import { createBackup, restoreBackup, uploadKeys } from '../../src/server/ops/backup.ts';
import { readBundleZip, writeBundleZip } from '../../src/server/modules/themes/bundleZip.ts';
import { pruneThemeRevisions } from '../../src/server/modules/themes/assets.ts';
import { BUNDLE_LIMITS } from '../../src/shared/themePackage/bundle.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';
import { linkUrl, openLink } from '../student-helpers.ts';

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

async function entries(color = '#a16e73', slug = key) {
  return new Map([
    ['theme.json', Buffer.from(JSON.stringify({ ...base, version: 2, key: slug, pictures: { 'scene.strip': { file: asset } } }))],
    [asset, await sharp({ create: { width: 960, height: 440, channels: 3, background: color } }).webp().toBuffer()],
  ]);
}
const importZip = (zip: Buffer, client = school.admin, revision?: number) => {
  const boundary = 'fictional-theme-bundle';
  return client.req('POST', '/api/admin/themes/bundle' + (revision ? `?replaceRevision=${revision}&replaceKey=${key}` : ''), Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="example.cctheme"\r\nContent-Type: application/zip\r\n\r\n`), zip,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]), { 'content-type': `multipart/form-data; boundary=${boundary}` });
};
const publish = (revision: number) => school.admin.post(`/api/admin/themes/${key}/publish`, { revision, reviewed: true });
const publicUrl = (sha: string) => `/theme-assets/${key}/${sha}.webp`;
const draftUrl = (role: string, sha: string, revision = 1) => `/api/${role}/themes/${key}/revisions/${revision}/pictures/${sha}.webp`;
const hashes = () => env.db.select().from(themeAssets).all();
const cookie = (client: Client) => [...client.cookies].map(([k, v]) => `${k}=${v}`).join('; ');

describe('S59 theme bundles', () => {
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
    expect(manifest.headers.etag).toBe(`"${key}-1"`);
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
    await ok(importZip(writeBundleZip(await entries())));
    await ok(publish(1));
    await ok(importZip(writeBundleZip(await entries('#a16e73', 'another-bundle'))));
    expect(env.db.select().from(files).all()).toHaveLength(1);
    const original = hashes().find((a) => a.themeKey === key)!;
    await ok(importZip(writeBundleZip(await entries('#706ea1')), school.admin, 1));
    const next = hashes().find((a) => a.themeKey === key && a.revision === 2)!;
    expect((await school.admin.get(publicUrl(next.sha256))).status).toBe(404);
    expect((await school.admin.get(publicUrl(original.sha256))).status).toBe(200);
    expect((await publish(1)).status).toBe(409);
    await ok(publish(2));
    expect((await school.admin.get(publicUrl(original.sha256))).status).toBe(404);
    await ok(school.admin.post(`/api/admin/themes/${key}/rollback`, { revision: 1, reviewed: true }));
    expect((await school.admin.get(publicUrl(original.sha256))).status).toBe(200);
    await ok(publish(2));
    pruneThemeRevisions(env.db, env.clock.now() + BUNDLE_LIMITS.retention + 1);
    expect(hashes().some((a) => a.themeKey === key && a.revision === 1)).toBe(false);
    expect(env.db.select().from(files).where(eq(files.id, original.fileId)).get()?.deletedAt).toBeNull();
    await ok(school.admin.req('DELETE', '/api/admin/themes/another-bundle', { confirm: 'another-bundle' }));
    expect(env.db.select().from(files).where(eq(files.id, original.fileId)).get()?.deletedAt).not.toBeNull();
  });

  it('rejects unlisted, nested, path, encrypted, duplicate and over-budget archives before storage', async () => {
    const good = await entries();
    const archive = writeBundleZip(good);
    const invalidArchive: Buffer[] = [
      writeBundleZip(new Map([...good, ['assets/pattern.webp', Buffer.from('unexpected')]])),
      writeBundleZip(new Map([...good, [asset, archive]])),
      await new JSZip().file('../theme.json', '{}', { createFolders: false }).generateAsync({ type: 'nodebuffer' }),
      Buffer.alloc(BUNDLE_LIMITS.zip + 1),
      await new JSZip().file('theme.json', ' '.repeat(BUNDLE_LIMITS.inflated + 1)).generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }),
    ];
    const central = archive.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
    const encrypted = Buffer.from(archive);
    encrypted.writeUInt16LE(1, central + 8);
    invalidArchive.push(encrypted);
    const duplicates = writeBundleZip(new Map([['theme.json', Buffer.from('{}')]]));
    // Append a second central-directory record pointing at the same entry.
    const end = duplicates.subarray(-22);
    const start = end.readUInt32LE(16);
    const record = duplicates.subarray(start, -22);
    const newEnd = Buffer.from(end);
    newEnd.writeUInt16LE(2, 8); newEnd.writeUInt16LE(2, 10); newEnd.writeUInt32LE(record.length * 2, 12);
    invalidArchive.push(Buffer.concat([duplicates.subarray(0, -22), record, newEnd]));
    for (const bytes of invalidArchive) expect((await importZip(bytes)).status).toBe(400);
    expect(env.db.select().from(customThemes).all()).toHaveLength(0);
    expect(await uploadKeys(env.config.uploadsDir)).toEqual([]);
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
