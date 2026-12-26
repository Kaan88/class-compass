/**
 * The guided tour's offer on the server (D-359): only an account made for a new person is asked, once, and
 * the answer follows the account; accounts from before the tour and seeded ones are never asked. A child is
 * asked on the very first visit of their page, never when a signed-in teacher looks at it. Fictional data only.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditEvents, studentLinks, userSettings, users } from '../../src/server/db/schema.ts';
import { loadConfig } from '../../src/server/config.ts';
import { openDatabase, runMigrations } from '../../src/server/db/client.ts';
import { getUserSetting } from '../../src/server/lib/userSettings.ts';
import { ensureSchoolDefaults } from '../../src/server/modules/school/defaults.ts';
import { seedDemo } from '../../src/server/seed/demo.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';
import { linkUrl, tokenOf } from '../student-helpers.ts';

let env: TestEnv;
beforeEach(async () => {
  env = await makeEnv();
});
afterEach(async () => env.app.close());

const NEW_PASSWORD = 'fictional-long-password';

/** An account an administrator makes, signed in, with its temporary password changed. */
async function newAccount(s: School, role: 'teacher' | 'admin') {
  const login = `new.${role}`;
  const made = await ok(s.admin.post('/api/admin/users', { login, displayName: 'Deniz Örnek', role, email: `${login}@school.example`, setup: 'temporary_password' }));
  const c = new Client(env);
  await c.login(login, made.temporaryPassword);
  await ok(c.post('/api/auth/password', { currentPassword: made.temporaryPassword, newPassword: NEW_PASSWORD }));
  return { c, id: made.user.id as string, login };
}

describe('the offer to a new account (D-359)', () => {
  it.each(['teacher', 'admin'] as const)('a new %s is asked until they answer, on every device', async (role) => {
    const s = await buildSchool(env);
    const { c, id, login } = await newAccount(s, role);
    expect((await ok(c.get('/api/auth/me'))).tourOffer).toBe(true);

    await ok(c.post('/api/auth/tour', { answer: 'declined' }));
    expect(await ok(c.get('/api/auth/me'))).not.toHaveProperty('tourOffer');
    const other = new Client(env);
    await other.login(login, NEW_PASSWORD);
    expect(await ok(other.get('/api/auth/me'))).not.toHaveProperty('tourOffer');
    expect(getUserSetting(env.db, id, 'tour.offer')).toBe('declined');
  });

  it('an invited person is asked too', async () => {
    const s = await buildSchool(env);
    const made = await ok(s.admin.post('/api/admin/users', { login: 'invited.teacher', displayName: 'Deniz Örnek', role: 'teacher', email: 'invited@school.example', setup: 'invite' }));
    expect(getUserSetting(env.db, made.user.id, 'tour.offer')).toBe('open');
  });

  it('the first administrator, made on the server with admin:create, is asked too', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cc-tour-'));
    try {
      // The school's own row, as after the server's first start.
      const config = loadConfig({ NODE_ENV: 'test', SECRET_PEPPER: 'test-pepper-0123456789abcdef', PUBLIC_ORIGIN: 'http://localhost:5173', DATA_DIR: dir });
      const db = openDatabase(config.dbPath);
      runMigrations(db);
      ensureSchoolDefaults({ ...env.deps, db, config });
      db.$client.close();
      const r = spawnSync(process.execPath, [path.resolve('src/server/cli.ts'), 'admin:create', '--login', 'first.admin', '--name', 'Robin Example', '--email', 'first@school.example'], {
        env: { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', NODE_ENV: 'test', SECRET_PEPPER: 'test-pepper-0123456789abcdef', PUBLIC_ORIGIN: 'http://localhost:5173', DATA_DIR: dir, CC_PASSWORD: NEW_PASSWORD },
        encoding: 'utf8',
        timeout: 50_000,
      });
      expect(r.status, r.stderr).toBe(0);
      const file = new Database(config.dbPath, { readonly: true });
      try {
        expect(file.prepare("select value_json from user_settings where key = 'tour.offer'").pluck().all()).toEqual(['"open"']);
      } finally {
        file.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('an account from before the tour has no row and is never asked', async () => {
    const s = await buildSchool(env);
    for (const c of [s.admin, s.teacherA]) expect(await ok(c.get('/api/auth/me'))).not.toHaveProperty('tourOffer');
    expect(env.db.select().from(userSettings).where(eq(userSettings.key, 'tour.offer')).all()).toEqual([]);
  });

  it('the answer needs a signed-in account, takes only the two answers, changes only the own account and writes no audit row', async () => {
    const s = await buildSchool(env);
    const { c } = await newAccount(s, 'teacher');
    const before = env.db.select().from(auditEvents).all().length;
    expect((await new Client(env).post('/api/auth/tour', { answer: 'taken' })).status).toBe(401);
    for (const answer of ['open', 'none', '', null]) expect((await c.post('/api/auth/tour', { answer })).status).toBe(400);
    await ok(s.teacherB.post('/api/auth/tour', { answer: 'taken' }));
    expect((await ok(c.get('/api/auth/me'))).tourOffer).toBe(true);
    expect(env.db.select().from(auditEvents).all()).toHaveLength(before);
  });

  it('is behind the PIN in classroom mode', async () => {
    const s = await buildSchool(env);
    await ok(s.teacherA.post('/api/auth/pin', { currentPassword: 'correct-horse-battery', pin: '482913' }));
    await ok(s.teacherA.post('/api/classroom/enter', {}));
    const r = await s.teacherA.post('/api/auth/tour', { answer: 'taken' });
    expect(r.status).toBe(423);
    expect(r.body.error.code).toBe('PIN_REQUIRED');
  });
});

describe('the offer on a child’s first visit (D-359)', () => {
  let s: School;
  let token: string;
  let ada: { id: string };
  const open = (c: Client, t = token) => ok(c.post('/api/student/session', { token: t }));
  beforeEach(async () => {
    s = await buildSchool(env);
    ada = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Ada Kurgu' });
    token = tokenOf(await linkUrl(s.teacherA, s.c3a.id, ada.id));
  });

  it('only the first opening of the page is a first visit, whatever the device', async () => {
    const phone = new Client(env);
    expect(await open(phone)).toEqual({ ok: true, firstVisit: true });
    expect(await open(phone)).toEqual({ ok: true, firstVisit: false });
    expect(await open(new Client(env))).toEqual({ ok: true, firstVisit: false });
  });

  it('a replaced link does not make the child new again', async () => {
    await open(new Client(env));
    await ok(s.teacherA.post(`/api/teacher/students/${ada.id}/link/emergency`, { action: 'replace', confirmName: 'Ada Kurgu', reason: 'Fictional card was lost' }));
    const next = tokenOf(await linkUrl(s.teacherA, s.c3a.id, ada.id));
    expect(next).not.toBe(token);
    expect((await open(new Client(env), next)).firstVisit).toBe(false);
  });

  it('a signed-in teacher who looks at the page is not offered the child’s tour', async () => {
    expect((await open(s.teacherA)).firstVisit).toBe(false);
  });

  it('a signed-in teacher who looks first does not use up the child’s offer', async () => {
    const link = () => env.db.select().from(studentLinks).where(eq(studentLinks.studentId, ada.id)).get()!;
    await open(s.teacherA);
    // The page itself asks the server too, and each request marks the link as used.
    env.clock.advance(2 * 60_000);
    await ok(s.teacherA.get('/api/student/page'));
    expect(link().lastUsedAt).not.toBeNull();
    expect(link().firstVisitAt).toBeNull();
    const phone = new Client(env);
    expect((await open(phone)).firstVisit).toBe(true);
    const first = link().firstVisitAt;
    expect(first).not.toBeNull();
    env.clock.advance(60_000);
    expect((await open(phone)).firstVisit).toBe(false);
    expect(link().firstVisitAt).toBe(first);
  });
});

it('the demo school is a school in use: no account and no child is new (D-359)', async () => {
  await seedDemo(env.deps);
  expect(env.db.select().from(users).all().length).toBeGreaterThan(0);
  expect(env.db.select().from(userSettings).where(eq(userSettings.key, 'tour.offer')).all()).toEqual([]);
  const links = env.db.select().from(studentLinks).all();
  expect(links.length).toBeGreaterThan(0);
  expect(links.every((l) => l.lastUsedAt !== null && l.firstVisitAt !== null)).toBe(true);
});
