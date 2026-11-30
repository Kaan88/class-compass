/**
 * Third pass of the auth and file fixes (2026-11-30, Astra re-check): a PIN replaced while an unlock is
 * verified (M10), the idle predicate at the final account-change check, a sign-in summary that must not
 * close a window over refusals still waiting in memory (M9, D-231), the backup counting what its archive
 * really holds, a tar entry that is never half written, and bytes of an erased student that are retried
 * until they are gone (M8, D-223). The passkey parts are in `passkeys.test.ts`. ACC-2, PIN-7, DAT-4, OPS-2,
 * DAT-5 (erasure). Fictional people only.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { pendingFileRemovals, sessions, users } from '../../src/server/db/schema.ts';
import { hashPin } from '../../src/server/lib/crypto.ts';
import { changePassword, unlockPin } from '../../src/server/modules/auth/service.ts';
import { flushSignInEvents, recordSignInEvent } from '../../src/server/modules/auth/signInAlerts.ts';
import { sweepDeletedFileBytes } from '../../src/server/modules/files/sweep.ts';
import { runSignInSummary } from '../../src/server/modules/notifications/signInSummary.ts';
import { createBackup } from '../../src/server/ops/backup.ts';
import { readTar, TarWriter } from '../../src/server/ops/tar.ts';
import { makeEnv, seedUser, type TestEnv } from '../helpers.ts';
import { multipart } from '../import-fixtures.ts';
import { addStudent, buildSchool, ok } from '../school-fixture.ts';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const PASSWORD = 'correct-horse-battery';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%' + '%EOF\n');
let env: TestEnv;
let root: string | null = null;
afterEach(async () => {
  vi.restoreAllMocks();
  await env.app.close();
  if (root) fs.rmSync(root, { recursive: true, force: true });
  root = null;
});

const userRow = (id: string) => env.db.select().from(users).where(eq(users.id, id)).get()!;
const liveSession = (userId: string) => env.db.select().from(sessions).where(eq(sessions.userId, userId)).all().find((r) => r.revokedAt === null)!;
const count = (sql: string, ...args: unknown[]) => (env.db.$client.prepare(sql).get(...args) as { n: number }).n;

describe('PIN unlock and the final account check use the live-session predicate (ACC-2, PIN-7)', () => {
  it('a PIN replaced while an unlock is being verified does not let the old PIN finish the unlock (M10)', async () => {
    env = await makeEnv();
    const s = await buildSchool(env);
    await ok(s.teacherA.post('/api/auth/pin', { currentPassword: PASSWORD, pin: '4821' }));
    const replacement = await hashPin(env.config.SECRET_PEPPER, '9137'); // hashed up front: the swap must land while the check runs
    const attempt = unlockPin(env.deps, userRow(s.ayse.id), liveSession(s.ayse.id), '4821'); // verifying the old PIN ...
    env.db.update(users).set({ pinHash: replacement }).where(eq(users.id, s.ayse.id)).run(); // ... while it is replaced
    await expect(attempt).rejects.toMatchObject({ code: 'CONFLICT', details: { reason: 'ACCOUNT_CHANGED' } });
    expect(liveSession(s.ayse.id).pinUnlockedUntil).toBeNull();
    // The new PIN opens it.
    expect(await unlockPin(env.deps, userRow(s.ayse.id), liveSession(s.ayse.id), '9137')).toBeGreaterThan(env.clock.now());
  });

  it('a session that went idle during the check unlocks nothing (M10)', async () => {
    env = await makeEnv();
    const s = await buildSchool(env);
    await ok(s.teacherA.post('/api/auth/pin', { currentPassword: PASSWORD, pin: '4821' }));
    const row = liveSession(s.ayse.id);
    const attempt = unlockPin(env.deps, userRow(s.ayse.id), row, '4821');
    env.db.update(sessions).set({ lastSeenAt: env.clock.now() - 91 * DAY }).where(eq(sessions.id, row.id)).run();
    await expect(attempt).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(env.db.select().from(sessions).where(eq(sessions.id, row.id)).get()!.pinUnlockedUntil).toBeNull();
  });

  it('a deactivated account unlocks nothing (M10)', async () => {
    env = await makeEnv();
    const s = await buildSchool(env);
    await ok(s.teacherA.post('/api/auth/pin', { currentPassword: PASSWORD, pin: '4821' }));
    const row = liveSession(s.ayse.id);
    const attempt = unlockPin(env.deps, userRow(s.ayse.id), row, '4821');
    env.db.update(users).set({ disabledAt: env.clock.now() }).where(eq(users.id, s.ayse.id)).run();
    await expect(attempt).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(env.db.select().from(sessions).where(eq(sessions.id, row.id)).get()!.pinUnlockedUntil).toBeNull();
  });

  it('the final account-change check refuses an idle session too, like a request would (low finding)', async () => {
    env = await makeEnv();
    const s = await buildSchool(env);
    const before = userRow(s.ayse.id).passwordHash;
    const row = liveSession(s.ayse.id);
    const change = changePassword(env.deps, userRow(s.ayse.id), row, PASSWORD, 'a-brand-new-password-1');
    env.db.update(sessions).set({ lastSeenAt: env.clock.now() - 91 * DAY }).where(eq(sessions.id, row.id)).run();
    await expect(change).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(userRow(s.ayse.id).passwordHash).toBe(before);
  });
});

describe('the sign-in summary does not close a window over queued refusals (M9, D-231)', () => {
  it('a failed flush keeps the summary back until the counts are written; then they are in it', async () => {
    env = await makeEnv();
    await seedUser(env, 'admin', 'root.admin');
    const now = env.clock.now();
    for (let i = 0; i < 3; i++) recordSignInEvent(env.db, 'tooManyRequests', now); // queued in memory
    recordSignInEvent(env.db, 'password', now); // written at once
    env.clock.advance(8 * HOUR); // after 07:00 local: a summary is due, covering the hours that are over
    env.db.$client.exec("create trigger refuse_events before insert on sign_in_events begin select raise(abort, 'disk trouble'); end");
    const log: string[] = [];
    expect(runSignInSummary(env.deps, (code) => log.push(code))).toMatchObject({ made: false });
    expect(log).toEqual(['signin_summary_waiting_flush']); // a code only, once for the tick, no personal data
    expect(count('select count(*) n from sign_in_summaries')).toBe(0);
    env.db.$client.exec('drop trigger refuse_events');
    expect(runSignInSummary(env.deps, (code) => log.push(code))).toMatchObject({ made: true, counts: { tooManyRequests: 3, password: 1 } });
    expect(log).toEqual(['signin_summary_waiting_flush']); // nothing more once it was written
    expect(flushSignInEvents(env.db)).toBe(0);
  });
});

describe('backup completeness is counted from the archive (M8, DAT-4, OPS-2)', () => {
  async function fileEnv() {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-third-'));
    env = await makeEnv({ DATA_DIR: path.join(root, 'data'), uploadsDir: path.join(root, 'uploads'), ocrCacheDir: path.join(root, 'ocr') });
    return buildSchool(env);
  }

  it('a file that vanishes between the listing and the copy is missing, not counted as backed up', async () => {
    const s = await fileEnv();
    const kid = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Ece Deniz Kaya' });
    const m = multipart(PDF, 'story.pdf', 'application/pdf');
    await ok(s.teacherA.req('POST', `/api/files?kind=document&ownerStudentId=${kid.id}&contextId=${s.ctxA.id}`, m.body, m.headers));
    const key = (env.db.$client.prepare('select storage_key k from files').get() as { k: string }).k;
    const realOpen = fsp.open.bind(fsp);
    vi.spyOn(fsp, 'open').mockImplementation(((p: any, ...rest: any[]) => {
      if (String(p).replaceAll('\\', '/').endsWith(key)) fs.rmSync(p); // deleted after the listing, before the copy
      return (realOpen as any)(p, ...rest);
    }) as any);
    const b = await createBackup({ config: env.config, sqlite: env.db.$client, now: env.clock.now(), kind: 'local', includeUploads: true });
    expect(b.manifest.uploads).toMatchObject({ count: 0, missingReferenced: 1 });
    expect(b.manifest.files.map((f) => f.name)).toEqual(['class-compass.db']);
  });

  it('a tar entry that fails after its header was written is cut off, not kept half written', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-third-'));
    env = await makeEnv();
    const source = path.join(root, 'big.bin');
    fs.writeFileSync(source, Buffer.alloc(3000, 7));
    const tarFile = path.join(root, 'x.tar');
    const w = await TarWriter.create(tarFile);
    await w.addBuffer('a.txt', Buffer.from('aaa'));
    const realOpen = fsp.open.bind(fsp);
    vi.spyOn(fsp, 'open').mockImplementation((async (p: any, ...rest: any[]) => {
      const handle = await (realOpen as any)(p, ...rest);
      if (p !== source) return handle;
      // The read breaks after some bytes were already copied into the archive.
      return new Proxy(handle, {
        get(target, prop) {
          if (prop === 'createReadStream') return () => (async function* () { yield Buffer.alloc(100, 7); throw new Error('read failed'); })();
          const v = Reflect.get(target, prop);
          return typeof v === 'function' ? v.bind(target) : v;
        },
      });
    }) as any);
    await expect(w.addFile('uploads/b', source)).rejects.toThrow('read failed');
    vi.restoreAllMocks();
    await w.addBuffer('c.txt', Buffer.from('ccc'));
    await w.finish();
    expect((await readTar(tarFile)).map((e) => e.name)).toEqual(['a.txt', 'c.txt']);
  });
});

describe('erased bytes are retried until they are gone (M8, DAT-5)', () => {
  it('an unlink that fails after hard erasure stays queued and the sweep removes it; only opaque keys are queued', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-third-'));
    const uploadsDir = path.join(root, 'uploads');
    env = await makeEnv({ DATA_DIR: path.join(root, 'data'), uploadsDir, ocrCacheDir: path.join(root, 'ocr') });
    const s = await buildSchool(env);
    const ada = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Ada Zümrüt Yılmaz' });
    const m = multipart(PDF, 'ada-story.pdf', 'application/pdf');
    await ok(s.teacherA.req('POST', `/api/files?kind=document&ownerStudentId=${ada.id}&contextId=${s.ctxA.id}`, m.body, m.headers));
    const key = (env.db.$client.prepare('select storage_key k from files').get() as { k: string }).k;
    const onDisk = () => fs.existsSync(path.join(uploadsDir, ...key.split('/')));
    expect(onDisk()).toBe(true);
    await ok(s.admin.post(`/api/admin/students/${ada.id}/deactivate`));

    // The disk refuses the unlink (a locked file, a read-only volume).
    const realRm = fsp.rm.bind(fsp);
    vi.spyOn(fsp, 'rm').mockImplementation((async (p: any, ...rest: any[]) => {
      if (String(p).replaceAll('\\', '/').endsWith(key)) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      return (realRm as any)(p, ...rest);
    }) as any);
    await ok(s.admin.post(`/api/admin/students/${ada.id}/erase`, { confirm: 'Ada Zümrüt Yılmaz' }));
    expect(count('select count(*) n from files')).toBe(0); // nothing points at the bytes any more ...
    expect(onDisk()).toBe(true); // ... and they are still there
    expect(env.db.select().from(pendingFileRemovals).all().map((r) => ({ area: r.area, key: r.key }))).toEqual([{ area: 'uploads', key }]);
    // The queue holds nothing that names a person.
    expect(JSON.stringify(env.db.$client.prepare('select * from pending_file_removals').all())).not.toMatch(/Ada|Zümrüt|story/u);
    expect(await sweepDeletedFileBytes(env.deps)).toBe(0); // still refused: stays queued
    expect(count('select count(*) n from pending_file_removals')).toBe(1);

    vi.restoreAllMocks();
    expect(await sweepDeletedFileBytes(env.deps)).toBe(1);
    expect(onDisk()).toBe(false);
    expect(count('select count(*) n from pending_file_removals')).toBe(0);
  });
});
