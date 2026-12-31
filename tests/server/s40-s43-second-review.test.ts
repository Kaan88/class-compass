/**
 * Second review of S40 (D-228) and S43 (D-231), 2026-11-30: races around passwords and PINs, the CLI
 * reset, refused requests counted in memory, the summary mail to verified addresses only, a skipped
 * midnight, retention of grouped notices, mandatory address notices, the lock-versus-wrong-code count.
 * ACC-2 (accounts, sign-in), ACC-9 (administrator notices), PIN-7, PIN-8. Fictional people only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { tx } from '../../src/server/db/client.ts';
import { authAttempts, notifications, schoolSettings, sessions, users } from '../../src/server/db/schema.ts';
import { hashPassword } from '../../src/server/lib/crypto.ts';
import { setUserSetting } from '../../src/server/lib/userSettings.ts';
import { switchToPassword } from '../../src/server/modules/auth/emailSignIn.ts';
import { applyAdminPasswordReset } from '../../src/server/modules/auth/passwordReset.ts';
import { changePassword, login, setPin } from '../../src/server/modules/auth/service.ts';
import { flushSignInEvents } from '../../src/server/modules/auth/signInAlerts.ts';
import { purgeNotifications, runNotificationTick } from '../../src/server/modules/notifications/digest.ts';
import { runSignInSummary } from '../../src/server/modules/notifications/signInSummary.ts';
import { writeAdminNotification } from '../../src/server/modules/notifications/writer.ts';
import { Client, FakeMailer, makeEnv, seedUser, type TestEnv } from '../helpers.ts';
import { PASSWORD } from '../mcp-helpers.ts';
import { buildSchool, ok } from '../school-fixture.ts';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const SMTP = { SMTP_HOST: 'smtp.example.org', smtpEnabled: true, SMTP_FROM: 'noreply@example.org' };
const SYSTEM = { type: 'system', id: null } as const;
const TEMPORARY = 'temporary-password-after-reset';
let env: TestEnv;
let mailer: FakeMailer;
afterEach(async () => env.app.close());

async function boot(config: Partial<TestEnv['config']> = {}) {
  mailer = new FakeMailer();
  env = await makeEnv({ ...SMTP, ...config }, { mailer });
  return buildSchool(env);
}
/** Only the accounts, no school: for tests that use up a sign-in rate limit. */
async function bare(config: Partial<TestEnv['config']>) {
  mailer = new FakeMailer();
  env = await makeEnv({ ...SMTP, ...config }, { mailer });
  await seedUser(env, 'teacher', 'ayse.teacher');
  await seedUser(env, 'admin', 'root.admin');
}
const userRow = (id: string) => env.db.select().from(users).where(eq(users.id, id)).get()!;
const liveSession = (userId: string) => env.db.select().from(sessions).where(eq(sessions.userId, userId)).all().find((r) => r.revokedAt === null);
// Hashed up front: the reset must land while another request is still verifying, not after its own hashing.
const TEMPORARY_HASH = await hashPassword(TEMPORARY);
const resetNow = (userId: string, action: 'auth.password_reset_admin' | 'auth.password_reset_cli' = 'auth.password_reset_admin') => {
  const hash = TEMPORARY_HASH;
  tx(env.db, () => applyAdminPasswordReset(env.db, SYSTEM, userId, hash, env.clock.now(), action));
  return hash;
};
const counters = (): Record<string, number> => {
  flushSignInEvents(env.db);
  const rows = env.db.$client.prepare('select kind, sum(count) n from sign_in_events group by kind').all() as Array<{ kind: string; n: number }>;
  return Object.fromEntries(rows.map((r) => [r.kind, r.n]));
};
const auditCount = (action: string) => (env.db.$client.prepare('select count(*) n from audit_events where action = ?').get(action) as { n: number }).n;

it('S3 refuses to switch to a password if the sign-in session ended during hashing', async () => {
  const s = await boot();
  const now = env.clock.now();
  env.db.update(users).set({ signInMethod: 'email_link', passwordHash: '' }).where(eq(users.id, s.ayse.id)).run();
  const session = liveSession(s.ayse.id)!;
  env.db.update(sessions).set({ authMethod: 'email_link' }).where(eq(sessions.id, session.id)).run();
  const pending = switchToPassword(env.deps, userRow(s.ayse.id), { ...session, authMethod: 'email_link' }, 'a-brand-new-password-2');
  env.db.update(sessions).set({ revokedAt: now }).where(eq(sessions.id, session.id)).run();
  await expect(pending).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  expect(userRow(s.ayse.id)).toMatchObject({ signInMethod: 'email_link', passwordHash: '' });
});

describe('a password check that outlives an administrator reset (ACC-2)', () => {
  it('a sign-in that verified the old password does not open a session after the reset', async () => {
    const s = await boot();
    const before = env.db.select().from(sessions).where(eq(sessions.userId, s.ayse.id)).all().length;
    const attempt = login({ ...env.deps, ip: '192.0.2.1' }, 'ayse.teacher', PASSWORD); // verifying the old hash ...
    resetNow(s.ayse.id); // ... while the administrator resets the account
    await expect(attempt).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(env.db.select().from(sessions).where(eq(sessions.userId, s.ayse.id)).all()).toHaveLength(before);
    expect(liveSession(s.ayse.id)).toBeUndefined();
    await new Client(env).login('ayse.teacher', TEMPORARY); // the temporary password signs in normally
  });

  it('a password change in progress does not overwrite the reset, and does not act for an ended session', async () => {
    const s = await boot();
    const change = changePassword(env.deps, userRow(s.ayse.id), liveSession(s.ayse.id)!, PASSWORD, 'a-brand-new-password-1');
    const resetHash = resetNow(s.ayse.id);
    await expect(change).rejects.toMatchObject({ code: 'UNAUTHENTICATED' }); // its session ended with the reset
    expect(userRow(s.ayse.id).passwordHash).toBe(resetHash);
    expect(userRow(s.ayse.id).mustChangePassword).toBe(true);

    // The session still lives but the hash moved on by another path: a conflict, nothing written.
    await new Client(env).login('ayse.teacher', TEMPORARY);
    // Prepare the replacement first so the competing write does not wait for a second hash.
    const other = await hashPassword('someone-elses-password-1');
    const verifying = changePassword(env.deps, userRow(s.ayse.id), liveSession(s.ayse.id)!, TEMPORARY, 'a-brand-new-password-2');
    env.db.update(users).set({ passwordHash: other }).where(eq(users.id, s.ayse.id)).run();
    await expect(verifying).rejects.toMatchObject({ code: 'CONFLICT', details: { reason: 'ACCOUNT_CHANGED' } });
    expect(userRow(s.ayse.id).passwordHash).toBe(other);
  });

  it('setting a PIN needs the session to still be live', async () => {
    const s = await boot();
    const setting = setPin(env.deps, userRow(s.ayse.id), liveSession(s.ayse.id)!, PASSWORD, '4821');
    resetNow(s.ayse.id);
    await expect(setting).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(userRow(s.ayse.id).pinHash).toBeNull();
  });
});

describe('the CLI reset shares the administrator reset (ACC-2)', () => {
  it('clears the re-authentication lock, voids emailed reset links and ends sessions, with its own audit entry', async () => {
    const s = await boot();
    await ok(s.admin.patch(`/api/admin/users/${s.ayse.id}`, { email: 'ayse@school.example' }));
    for (let i = 0; i < 6; i++) await s.teacherA.post('/api/auth/pin', { currentPassword: 'wrong-test-password', pin: '4821' });
    expect((await s.teacherA.post('/api/auth/pin', { currentPassword: PASSWORD, pin: '4821' })).status).toBe(429);
    const anon = new Client(env);
    await ok(anon.post('/api/auth/password-reset/request', { email: 'ayse@school.example' }));
    const token = /#token=([A-Za-z0-9_-]+)/u.exec(mailer.sent.at(-1)!.text)![1]!;

    resetNow(s.ayse.id, 'auth.password_reset_cli');

    expect(env.db.select().from(authAttempts).where(eq(authAttempts.key, `reauth:user:${s.ayse.id}`)).get()).toBeUndefined();
    // The older emailed link can no longer replace the recovery password.
    const late = await anon.post('/api/auth/password-reset/complete', { token, newPassword: 'attackers-chosen-password' });
    expect(late.status).toBe(400);
    expect(late.body.error.details.reason).toBe('RESET_TOKEN_INVALID');
    expect(liveSession(s.ayse.id)).toBeUndefined();
    expect(auditCount('auth.password_reset_cli')).toBe(1);
    await new Client(env).login('ayse.teacher', TEMPORARY);
  });
});

it('S1 isolates a shared address by normalised login and separates different PIN accounts', async () => {
  const s = await boot({ loginRateLimit: 2, pinUnlockRateLimit: 2 });
  const c = new Client(env);
  const loginAs = (name: string, password: string) => c.post('/api/auth/login', { login: name, password });
  expect((await loginAs(' Ayse.Teacher ', 'not-the-password')).status).toBe(401);
  expect((await loginAs('ayse.teacher', 'not-the-password')).status).toBe(429); // fixture sign-in used one slot
  expect((await loginAs('root.admin', PASSWORD)).status).toBe(200);

  for (const teacher of [s.teacherA, s.teacherB]) {
    await ok(teacher.post('/api/auth/pin', { currentPassword: PASSWORD, pin: '2468' }));
    await ok(teacher.post('/api/classroom/enter'));
  }
  for (let i = 0; i < 2; i++) expect((await s.teacherA.post('/api/auth/pin/unlock', { pin: '0000' })).status).toBe(401);
  expect((await s.teacherA.post('/api/auth/pin/unlock', { pin: '2468' })).status).toBe(429);
  expect((await s.teacherB.post('/api/auth/pin/unlock', { pin: '2468' })).status).toBe(200);
});

describe('refused sign-in requests are counted in memory (S43, D-231)', () => {
  it('a 429 writes nothing until the flush; the flush, the summary and closing the app write it', async () => {
    await bare({ loginRateLimit: 2 });
    const c = new Client(env);
    const wrong = () => c.post('/api/auth/login', { login: 'ayse.teacher', password: 'not-the-password' });
    await wrong();
    await wrong();
    for (let i = 0; i < 5; i++) expect((await wrong()).status).toBe(429);
    const stored = () => (env.db.$client.prepare("select coalesce(sum(count), 0) n from sign_in_events where kind = 'tooManyRequests'").get() as { n: number }).n;
    expect(stored()).toBe(0); // the two wrong passwords were written at once, the refusals were not
    expect(counters()).toMatchObject({ password: 2, tooManyRequests: 5 });
    expect(flushSignInEvents(env.db)).toBe(0); // nothing is counted twice

    // The summary flushes first, so it sees them.
    await wrong();
    expect(stored()).toBe(5);
    env.clock.advance(8 * HOUR);
    expect(runSignInSummary(env.deps)).toMatchObject({ made: true, counts: { password: 2, tooManyRequests: 6 } });

    // Closing the app writes the rest.
    await wrong();
    await env.app.close();
    expect(stored()).toBe(7);
  });

  it('writes many hours in bounded batches without losing a count', async () => {
    await bare({ loginRateLimit: 1 });
    const c = new Client(env);
    await c.post('/api/auth/login', { login: 'ayse.teacher', password: 'not-the-password' });
    for (let h = 0; h < 120; h++) {
      env.clock.advance(HOUR);
      c.ip = `203.0.113.${(h % 200) + 1}`;
      await c.post('/api/auth/login', { login: 'ayse.teacher', password: 'not-the-password' });
      await c.post('/api/auth/login', { login: 'ayse.teacher', password: 'not-the-password' });
    }
    const refusedRows = () => (env.db.$client.prepare("select count(*) n from sign_in_events where kind = 'tooManyRequests'").get() as { n: number }).n;
    expect(refusedRows()).toBe(0); // 120 refusals so far, none written
    expect(flushSignInEvents(env.db)).toBe(120);
    const rows = env.db.$client.prepare("select count(*) n, sum(count) c from sign_in_events where kind = 'tooManyRequests'").get() as { n: number; c: number };
    expect(rows).toEqual({ n: 120, c: 120 });
  });
});

describe('overlapping PIN checks count once (PIN-7, PIN-8)', () => {
  async function classroomSession(failures: number) {
    const s = await boot();
    await ok(s.teacherA.post('/api/auth/pin', { currentPassword: PASSWORD, pin: '2468' }));
    await ok(s.teacherA.post('/api/classroom/enter'));
    env.db.update(sessions).set({ pinFailures: failures, pinLockedUntil: null }).where(eq(sessions.id, liveSession(s.ayse.id)!.id)).run();
    return s;
  }

  it('two wrong PINs at four failures: one pause, one count, five failures', async () => {
    const s = await classroomSession(4);
    const [a, b] = await Promise.all([s.teacherA.post('/api/auth/pin/unlock', { pin: '0000' }), s.teacherA.post('/api/auth/pin/unlock', { pin: '0000' })]);
    expect([a.status, b.status]).toEqual([423, 423]);
    expect(counters()).toEqual({ pinPause: 1 });
    expect(liveSession(s.ayse.id)).toMatchObject({ pinFailures: 5 });
    expect(auditCount('auth.pin_failed')).toBe(1);
  });

  it('two wrong PINs at nine failures: the session ends once and is counted once', async () => {
    const s = await classroomSession(9);
    const [a, b] = await Promise.all([s.teacherA.post('/api/auth/pin/unlock', { pin: '0000' }), s.teacherA.post('/api/auth/pin/unlock', { pin: '0000' })]);
    expect([a.status, b.status]).toEqual([401, 401]);
    expect(counters()).toEqual({ pinSignOut: 1 });
    expect(liveSession(s.ayse.id)).toBeUndefined();
    expect(auditCount('auth.pin_session_revoked')).toBe(1);
  });
});

describe('the summary mail goes to verified addresses only (S43, D-231)', () => {
  it('an administrator whose address is unverified keeps the in-app notice and gets no mail', async () => {
    mailer = new FakeMailer();
    env = await makeEnv(SMTP, { mailer });
    const root = await seedUser(env, 'admin', 'root.admin');
    const verified = await seedUser(env, 'admin', 'second.admin');
    env.db.update(users).set({ email: 'root@example.org', emailVerifiedAt: null }).where(eq(users.id, root.id)).run();
    env.db.update(users).set({ email: 'second@example.org', emailVerifiedAt: 1 }).where(eq(users.id, verified.id)).run();
    const c = new Client(env);
    for (let i = 0; i < 2; i++) await c.post('/api/auth/login', { login: 'nobody.example', password: 'not-the-password' });
    env.clock.advance(8 * HOUR);
    await runNotificationTick(env.deps);
    expect(mailer.sent.map((m) => m.to)).toEqual(['second@example.org']);
    for (const id of [root.id, verified.id]) expect(env.db.select().from(notifications).where(eq(notifications.userId, id)).all()).toHaveLength(1);
  });
});

describe('a skipped midnight (S43, D-231)', () => {
  it('the catch-up window ends where the next local day begins, not an hour earlier', async () => {
    mailer = new FakeMailer();
    env = await makeEnv(SMTP, { mailer });
    await seedUser(env, 'admin', 'root.admin');
    env.db.update(schoolSettings).set({ timezone: 'Africa/Cairo' }).where(eq(schoolSettings.id, 1)).run();
    // Cairo skips 00:00 on 24 April 2026: the day 23 April ends at 22:00 UTC. A failure at 23:30 local
    // (21:30 UTC) belongs to the 23rd; one at 01:30 local (22:30 UTC) to the 24th.
    const c = new Client(env);
    env.clock.t = Date.UTC(2026, 3, 23, 21, 30);
    await c.post('/api/auth/login', { login: 'nobody.example', password: 'not-the-password' });
    env.clock.t = Date.UTC(2026, 3, 23, 22, 30);
    await c.post('/api/auth/login', { login: 'nobody.example', password: 'not-the-password' });
    env.clock.t = Date.UTC(2026, 3, 24, 0, 30); // 03:30 local: before 07:00, the 23rd's summary is missed
    const made = runSignInSummary(env.deps);
    expect(made).toMatchObject({ made: true, total: 1, window: { to: Date.UTC(2026, 3, 23, 22) } });
    expect(env.db.$client.prepare('select local_date d from sign_in_summaries').get()).toEqual({ d: '2026-04-23' });
  });
});

describe('administrator notices (S40, D-228)', () => {
  it('a grouped notice updated lately is not purged by its old first event', async () => {
    const s = await boot();
    const write = () => tx(env.db, () => writeAdminNotification(env.deps, { category: 'emailChanged', studentId: null, subjectId: null, entity: 'user', entityId: s.mehmet.id, actorUserId: null }));
    write();
    env.clock.advance(89 * DAY);
    write(); // one more event on the same unread row
    env.clock.advance(2 * DAY); // the row was made 91 days ago, last updated 2
    expect(await purgeNotifications(env.deps)).toBe(0);
    expect(env.db.select().from(notifications).all()).toHaveLength(1);
    env.clock.advance(89 * DAY); // its latest event is now past the period too
    expect(await purgeNotifications(env.deps)).toBe(1);
  });

  it('the address notice is mandatory: a stored false does not silence it; the sign-in summary preference still does', async () => {
    const s = await boot();
    setUserSetting(env.db, s.adminUser.id, 'notifications.settings', {
      categories: { emailChanged: false, signInAlert: false }, digest: { enabled: false, hour: 16, includeNames: false },
    }, env.clock.now());
    tx(env.db, () => writeAdminNotification(env.deps, { category: 'emailChanged', studentId: null, subjectId: null, entity: 'user', entityId: s.mehmet.id, actorUserId: null }));
    tx(env.db, () => writeAdminNotification(env.deps, { category: 'signInAlert', studentId: null, subjectId: null, entity: 'sign_in_summary', entityId: 'summary-1' }));
    expect(env.db.select().from(notifications).all().map((r) => r.category)).toEqual(['emailChanged']);
  });

  it('an impossible calendar day is refused as a notice date', async () => {
    await boot();
    const write = (localDate: string) => tx(env.db, () => writeAdminNotification(env.deps, { category: 'signInAlert', studentId: null, subjectId: null, entity: 'sign_in_summary', entityId: 'x', localDate }));
    expect(() => write('2026-02-30')).toThrow(/localDate/u);
    expect(() => write('2026-02-28')).not.toThrow();
  });
});

describe('a valid email code during the code lock (S43, D-231)', () => {
  it('keeps the generic answer and is counted as a refused request, not a wrong code', async () => {
    mailer = new FakeMailer();
    env = await makeEnv(SMTP, { mailer });
    const ayse = await seedUser(env, 'teacher', 'ayse.teacher');
    env.db.update(users).set({ email: 'ayse@example.org', signInMethod: 'email_link' }).where(eq(users.id, ayse.id)).run();
    const c = new Client(env);
    const asked = (await c.post('/api/auth/email-link/request', { email: 'ayse@example.org' })).body as { requestId: string };
    const code = /^\d{6}$/mu.exec(mailer.sent.at(-1)!.text)![0];
    env.db.insert(authAttempts).values({ key: `emailcode:user:${ayse.id}`, failures: 10, lockedUntil: env.clock.now() + 15 * 60_000, updatedAt: env.clock.now() }).run();
    const r = await c.post('/api/auth/email-link/code', { requestId: asked.requestId, code });
    expect(r.status).toBe(401);
    expect(r.body.error.details).toMatchObject({ reason: 'SIGNIN_CODE_INVALID', attemptsLeft: 0 }); // the public reply is unchanged
    expect(counters()).toEqual({ tooManyRequests: 1 });
    // A code for a request that does not exist is still a failed code.
    const wrong = await c.post('/api/auth/email-link/code', { requestId: 'unknown-request-id-1234567890', code: '000000' });
    expect(wrong.status).toBe(401);
    expect(counters()).toEqual({ tooManyRequests: 1, emailCode: 1 });
  });
});

describe('the teacher digest ignores administrator notices (S40, D-228)', () => {
  it('runs the digest for a teacher with an address and finds nothing to send', async () => {
    const s = await boot();
    await ok(s.admin.patch(`/api/admin/users/${s.ayse.id}`, { email: 'ayse@school.example' }));
    await ok(s.teacherA.put('/api/account/emails', { kinds: { digest: true }, digest: { hour: 0, includeNames: true } }));
    tx(env.db, () => writeAdminNotification(env.deps, { category: 'emailChanged', studentId: null, subjectId: null, entity: 'user', entityId: s.mehmet.id, actorUserId: null }));
    mailer.sent.length = 0;
    env.clock.advance(HOUR);
    await runNotificationTick(env.deps);
    expect(mailer.sent.filter((m) => m.to === 'ayse@school.example')).toEqual([]);
    expect(env.db.$client.prepare('select user_id u, status st from notification_digests').all()).toEqual([{ u: s.ayse.id, st: 'empty' }]);
  });
});
