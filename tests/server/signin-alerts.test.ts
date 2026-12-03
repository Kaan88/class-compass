/**
 * S43 (D-231): the daily sign-in summary for administrators (ACC-1, ACC-2, PIN-8). Failed sign-ins and
 * lockouts are counted as numbers per hour and kind, never with an address, login or IP; once a day the
 * counts become ONE notice for every active administrator, and a quiet day makes no notice. Time comes
 * from the test clock. Fictional people and addresses only.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { groupOf, isAdminCategory, NOTIFICATION_GROUPS } from '../../src/shared/notifications.ts';
import { SIGN_IN_EVENT_KINDS, signInTotal } from '../../src/shared/signInAlerts.ts';
import { notifications, sessions, signInSummaries, users } from '../../src/server/db/schema.ts';
import { notify } from '../../src/server/lib/notify.ts';
import { setUserSetting } from '../../src/server/lib/userSettings.ts';
import { NEVER_EXPORTED } from '../../src/server/modules/maintenance/exports.ts';
import { flushSignInEvents } from '../../src/server/modules/auth/signInAlerts.ts';
import { runNotificationTick } from '../../src/server/modules/notifications/digest.ts';
import { runSignInSummary } from '../../src/server/modules/notifications/signInSummary.ts';
import { en as enMessages, tr as trMessages } from '../messages.ts';
import { Client, FakeMailer, makeEnv, seedUser, type TestEnv } from '../helpers.ts';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const SMTP = { SMTP_HOST: 'smtp.example.org', smtpEnabled: true, SMTP_FROM: 'noreply@example.org' };
const GOOGLE = { GOOGLE_SIGNIN_CLIENT_ID: 'fictional-client.example.org', GOOGLE_SIGNIN_CLIENT_SECRET: 'fictional-client-secret' };

let env: TestEnv;
let mailer: FakeMailer;
afterEach(async () => env.app.close());

async function setup(config: Partial<TestEnv['config']> = {}) {
  mailer = new FakeMailer();
  env = await makeEnv({ ...SMTP, ...config }, { mailer });
  const ayse = await seedUser(env, 'teacher', 'ayse.teacher');
  const root = await seedUser(env, 'admin', 'root.admin');
  const second = await seedUser(env, 'admin', 'second.admin');
  env.db.update(users).set({ email: 'ayse@example.org' }).where(eq(users.id, ayse.id)).run();
  env.db.update(users).set({ email: 'root@example.org', emailVerifiedAt: 1 }).where(eq(users.id, root.id)).run();
  env.db.update(users).set({ email: 'ikinci@example.org', locale: 'tr', emailVerifiedAt: 1 }).where(eq(users.id, second.id)).run();
  return { ayse, root, second };
}

/** The stored counters, summed by kind. */
function counters(): Record<string, number> {
  flushSignInEvents(env.db); // refused requests wait in memory for a minute (second review)
  const rows = env.db.$client.prepare('select kind, sum(count) n from sign_in_events group by kind').all() as Array<{ kind: string; n: number }>;
  return Object.fromEntries(rows.map((r) => [r.kind, r.n]));
}
const wrong = (c: Client, login = 'ayse.teacher') => c.post('/api/auth/login', { login, password: 'not-the-password' });
const wrongEmailCode = () => {
  const code = mailer.sent.at(-1)?.text.match(/^\d{6}$/mu)?.[0];
  expect(code).toBeDefined();
  return code === '000000' ? '000001' : '000000';
};
/** Runs the summary one hour on, so the hour the events happened in is complete. */
function summaryNextHour() {
  env.clock.advance(HOUR);
  return runSignInSummary(env.deps);
}
const noticesOf = (userId: string) => env.db.select().from(notifications).where(eq(notifications.userId, userId)).all();

describe('counting failed sign-ins and lockouts (D-231)', () => {
  beforeEach(async () => {
    await setup();
  });

  it('counts wrong passwords, the lock that follows the sixth, and a request refused while locked', async () => {
    const c = new Client(env);
    for (let i = 0; i < 5; i++) expect((await wrong(c)).status).toBe(401);
    expect(counters()).toEqual({ password: 5 });
    expect((await wrong(c)).status).toBe(401); // the sixth wrong password starts the lock
    expect(counters()).toEqual({ password: 6, passwordLockout: 1 });
    expect((await c.post('/api/auth/login', { login: 'ayse.teacher', password: 'correct-horse-battery' })).status).toBe(429);
    expect(counters()).toEqual({ password: 6, passwordLockout: 1, tooManyRequests: 1 });
    // An unknown login counts too, and a good sign-in counts nothing.
    expect((await wrong(new Client(env), 'nobody.example')).status).toBe(401);
    env.clock.advance(2 * 60_000);
    expect((await new Client(env).post('/api/auth/login', { login: 'second.admin', password: 'correct-horse-battery' })).status).toBe(200);
    expect(counters()).toEqual({ password: 7, passwordLockout: 1, tooManyRequests: 1 });
  });

  it('keeps a number per hour and kind, and nothing about who (no address, login or IP)', async () => {
    const c = new Client(env);
    c.ip = '203.0.113.77';
    await wrong(c);
    const columns = (env.db.$client.prepare('pragma table_info(sign_in_events)').all() as Array<{ name: string }>).map((r) => r.name);
    expect(columns).toEqual(['bucket', 'kind', 'count']);
    const dump = JSON.stringify(env.db.$client.prepare('select * from sign_in_events').all());
    expect(dump).not.toMatch(/someone|unknown|203\.0\.113|ayse/u);
    expect(NEVER_EXPORTED).toEqual(expect.arrayContaining(['sign_in_events', 'sign_in_summaries']));
  });

  it('counts wrong sign-in codes and links that did not work', async () => {
    env.db.update(users).set({ signInMethod: 'email_link' }).where(eq(users.login, 'ayse.teacher')).run();
    const c = new Client(env);
    const asked = (await c.post('/api/auth/email-link/request', { email: 'ayse@example.org' })).body as { requestId: string };
    expect(mailer.sent.length).toBe(1);
    const code = wrongEmailCode();
    for (let i = 0; i < 5; i++) expect((await c.post('/api/auth/email-link/code', { requestId: asked.requestId, code })).status).toBe(401);
    expect(counters()).toMatchObject({ emailCode: 5 });
    expect((await c.post('/api/auth/email-link/complete', { token: 'x'.repeat(40) })).status).toBe(401);
    expect(counters()).toMatchObject({ emailCode: 5, emailLink: 1 });
    expect(Object.keys(counters()).every((k) => (SIGN_IN_EVENT_KINDS as readonly string[]).includes(k))).toBe(true);
  });

  it('counts the lock of the sign-in codes of an account once, when the tenth wrong code closes it', async () => {
    env.db.update(users).set({ signInMethod: 'email_link' }).where(eq(users.login, 'ayse.teacher')).run();
    const c = new Client(env);
    for (let round = 0; round < 2; round++) {
      const asked = (await c.post('/api/auth/email-link/request', { email: 'ayse@example.org' })).body as { requestId: string };
      const code = wrongEmailCode();
      for (let i = 0; i < 5; i++) expect((await c.post('/api/auth/email-link/code', { requestId: asked.requestId, code })).status).toBe(401);
      env.clock.advance(60_000);
    }
    expect(counters()).toMatchObject({ emailCode: 10, codeLockout: 1 });
  });

  it('counts a failed passkey sign-in; Google and the sign-in server only when they are set up', async () => {
    const c = new Client(env);
    expect((await c.post('/api/auth/passkeys/signin/finish', { response: { id: 'unknown-credential' } })).status).toBe(401);
    expect(counters()).toEqual({ passkey: 1 });
    // Not set up: a 403 "not available", not a failed sign-in.
    expect((await c.post('/api/auth/google/complete', { state: 'x'.repeat(20), code: 'fictional' })).status).toBe(403);
    expect((await c.post('/api/auth/sso/complete', { state: 'x'.repeat(20), code: 'fictional' })).status).toBe(403);
    expect(counters()).toEqual({ passkey: 1 });
  });

  it('counts a Google sign-in that did not work when Google is set up', async () => {
    await env.app.close();
    await setup(GOOGLE);
    const r = await new Client(env).post('/api/auth/google/complete', { state: 'x'.repeat(20), code: 'fictional' });
    expect(r.status).toBe(401);
    expect(counters()).toEqual({ google: 1 });
  });

  it('counts a request the rate limit refused on a sign-in route', async () => {
    await env.app.close();
    await setup({ loginRateLimit: 2 });
    const c = new Client(env);
    expect((await wrong(c)).status).toBe(401);
    expect((await wrong(c)).status).toBe(401);
    expect((await wrong(c)).status).toBe(429);
    expect(counters()).toEqual({ password: 2, tooManyRequests: 1 });
  });

  it('does not count a route-level 429 on a password-reset request', async () => {
    const c = new Client(env);
    const request = () => c.post('/api/auth/password-reset/request', { email: 'unlisted@example.org' });
    for (let i = 0; i < 5; i++) expect((await request()).status).toBe(200);
    expect((await request()).status).toBe(429);
    expect(counters()).toEqual({});
  });

  it('does not count an account re-authentication lock as a password sign-in lock', async () => {
    const c = new Client(env);
    await c.login('ayse.teacher');
    for (let i = 0; i < 6; i++) {
      await c.post('/api/auth/pin', { currentPassword: 'wrong-current-password', pin: '2468' });
    }
    expect((await c.post('/api/auth/pin', { currentPassword: 'correct-horse-battery', pin: '2468' })).status).toBe(429);
    expect(counters()).toEqual({});
  });

  it('counts classroom PIN pauses and a session ended by ten wrong PINs, but not one wrong PIN', async () => {
    const c = new Client(env);
    await c.login('ayse.teacher');
    expect((await c.post('/api/auth/pin', { currentPassword: 'correct-horse-battery', pin: '2468' })).status).toBe(200);
    expect((await c.post('/api/classroom/enter')).status).toBe(200);
    expect((await c.post('/api/auth/pin/unlock', { pin: '0000' })).status).toBe(401);
    expect(counters()).toEqual({});
    for (let i = 0; i < 4; i++) await c.post('/api/auth/pin/unlock', { pin: '0000' });
    expect(counters()).toEqual({ pinPause: 1 });
    for (let i = 0; i < 4; i++) {
      env.clock.advance(5 * 60_000 + 1);
      await c.post('/api/auth/pin/unlock', { pin: '0000' });
    }
    env.clock.advance(5 * 60_000 + 1);
    await c.post('/api/auth/pin/unlock', { pin: '0000' });
    expect(counters()).toEqual({ pinPause: 5, pinSignOut: 1 });
  });
});

describe('the daily summary for administrators (D-231)', () => {
  let ayse: { id: string };
  let root: { id: string };
  let second: { id: string };
  beforeEach(async () => {
    ({ ayse, root, second } = await setup());
  });

  const someFailures = async () => {
    const c = new Client(env);
    c.ip = '203.0.113.77';
    for (let i = 0; i < 6; i++) expect((await wrong(c)).status).toBe(401);
    expect((await c.post('/api/auth/passkeys/signin/finish', { response: { id: 'fictional-credential' } })).status).toBe(401);
  };

  it('tells every active administrator once, with counts by kind and nothing about who', async () => {
    env.db.update(users).set({ disabledAt: env.clock.now() }).where(eq(users.id, second.id)).run();
    await someFailures();
    const made = summaryNextHour();
    expect(made).toMatchObject({ made: true, total: 8, notified: 1 });
    expect(noticesOf(second.id)).toEqual([]); // deactivated
    expect(noticesOf(ayse.id)).toEqual([]); // a teacher gets none
    const mine = noticesOf(root.id);
    expect(mine).toMatchObject([{ category: 'signInAlert', entity: 'sign_in_summary', studentId: null, contextId: null, count: 8, readAt: null }]);
    const admin = new Client(env);
    await admin.login('root.admin');
    // S40's bell counts it.
    expect((await admin.get('/api/admin/notifications/count')).body).toEqual({ unread: 1 });
    // The summary row holds the counts and the window of a day.
    const row = env.db.select().from(signInSummaries).get()!;
    expect(row).toMatchObject({ total: 8, countsJson: { password: 6, passwordLockout: 1, passkey: 1 } });
    expect(row.toAt - row.fromAt).toBe(DAY);
    expect(mine[0]!.entityId).toBe(row.id);
    // Counts only: nothing an unknown person typed, no address or IP, in the notice or the summary.
    const dump = JSON.stringify([env.db.$client.prepare('select * from sign_in_summaries').all(), mine]);
    expect(dump).not.toMatch(/ayse|root\.admin|@|203\.0\.113|not-the-password|fictional-credential/u);
    // Even stale/unexpected keys in the stored JSON are not part of the API's detail registry.
    env.db.update(signInSummaries).set({ countsJson: { ...row.countsJson, ...{ 'extra@example.org': 1, emailCode: -1 } } }).where(eq(signInSummaries.id, row.id)).run();
    const list = await admin.get('/api/admin/notifications');
    expect(list.status).toBe(200);
    expect(list.body).toEqual({
      items: [{
        id: mine[0]!.id, category: 'signInAlert', localDate: row.localDate, person: null, theme: null, count: 8,
        detail: { password: 6, passwordLockout: 1, passkey: 1, fromAt: row.fromAt, toAt: row.toAt },
        createdAt: row.createdAt, updatedAt: row.createdAt, read: false,
      }],
      unread: 1, truncated: false, timezone: 'Europe/Istanbul',
    });
    // One notice only: the same day makes no second one.
    expect(runSignInSummary(env.deps)).toMatchObject({ made: false, total: 0, notified: 0 });
    expect(noticesOf(root.id)).toHaveLength(1);
  });

  it('uses the S40 writer’s dailyOnce rule even when the first notice has been read', async () => {
    await someFailures();
    summaryNextHour();
    const admin = new Client(env);
    await admin.login('root.admin');
    await admin.post('/api/admin/notifications/read', { all: true });
    const before = noticesOf(root.id);
    expect(before).toMatchObject([{ count: 8, readAt: env.clock.now() }]);
    env.clock.advance(HOUR);
    notify(env.deps, {
      category: 'signInAlert', entity: 'sign_in_summary', entityId: 'different-summary',
      studentId: null, subjectId: null, count: 100,
    });
    expect(noticesOf(root.id)).toEqual(before);
  });

  it('makes no notice on a quiet day, but remembers the day', async () => {
    expect(summaryNextHour()).toMatchObject({ made: true, total: 0, notified: 0 });
    expect(noticesOf(root.id)).toEqual([]);
    expect(env.db.$client.prepare('select count(*) n from sign_in_summaries').get()).toEqual({ n: 1 });
    const admin = new Client(env);
    await admin.login('root.admin');
    expect((await admin.get('/api/admin/notifications')).body).toEqual({ items: [], unread: 0, truncated: false, timezone: 'Europe/Istanbul' });
  });

  it('waits for the morning hour, counts whole hours, and the next window starts where the last ended', async () => {
    env.clock.t = Date.UTC(2026, 10, 9, 1, 0, 0); // 04:00 in Istanbul
    await someFailures();
    env.clock.t = Date.UTC(2026, 10, 9, 2, 0, 0); // 05:00 local
    expect(runSignInSummary(env.deps)).toMatchObject({ made: false, total: 0, notified: 0 }); // before 07:00 local
    // A failure in the hour that is still running is not counted yet.
    env.clock.t = Date.UTC(2026, 10, 9, 4, 10, 0);
    await wrong(new Client(env));
    env.clock.t = Date.UTC(2026, 10, 9, 4, 30, 0); // 07:30 local
    expect(runSignInSummary(env.deps)).toMatchObject({ made: true, total: 8, notified: 2 });
    // Next day: only what happened after the first window (the next wrong password and its new lock).
    env.clock.t = Date.UTC(2026, 10, 10, 5, 0, 0);
    expect(runSignInSummary(env.deps)).toMatchObject({ made: true, total: 2, notified: 2 });
    const rows = env.db.$client.prepare('select from_at f, to_at t from sign_in_summaries order by to_at').all() as Array<{ f: number; t: number }>;
    expect(rows[1]!.f).toBe(rows[0]!.t);
  });

  it('catches up a missed summary after midnight under yesterday’s school date, with only yesterday’s counts', async () => {
    const yesterday = '2026-11-09';
    const today = '2026-11-10';
    const midnight = Date.UTC(2026, 10, 9, 21); // 00:00 Istanbul, still November 9 UTC
    const c = new Client(env);
    env.clock.t = midnight - 45 * 60_000;
    expect((await wrong(c)).status).toBe(401);
    env.clock.t = midnight + 15 * 60_000;
    expect((await c.post('/api/auth/passkeys/signin/finish', { response: { id: 'fictional-credential' } })).status).toBe(401);

    env.clock.t = midnight + HOUR + 10 * 60_000; // both buckets complete, yesterday's tick was missed
    await runNotificationTick(env.deps);
    expect(env.db.select().from(signInSummaries).all()).toMatchObject([
      { localDate: yesterday, createdAt: env.clock.now(), toAt: midnight, total: 1, countsJson: { password: 1 } },
    ]);
    const admin = new Client(env);
    await admin.login('root.admin');
    const list = () => admin.get('/api/admin/notifications');
    expect((await list()).body).toMatchObject({
      items: [{ localDate: yesterday, category: 'signInAlert', count: 1, detail: { password: 1, fromAt: midnight - DAY, toAt: midnight }, read: false }],
      unread: 1,
    });
    expect(mailer.sent).toHaveLength(2);
    expect(await admin.post('/api/admin/notifications/read', { all: true })).toMatchObject({ status: 200 });
    const before = noticesOf(root.id);

    env.clock.advance(10 * 60_000);
    await runNotificationTick(env.deps);
    // A replay with a different record ID must also dedupe on the explicit report date.
    notify(env.deps, {
      category: 'signInAlert', entity: 'sign_in_summary', entityId: 'duplicate-summary',
      studentId: null, subjectId: null, count: 100, localDate: yesterday,
    });
    expect(env.db.select().from(signInSummaries).all()).toHaveLength(1);
    expect(noticesOf(root.id)).toEqual(before);
    expect(mailer.sent).toHaveLength(2);

    env.clock.t = midnight + 7 * HOUR + 5 * 60_000;
    await runNotificationTick(env.deps);
    expect((await list()).body).toMatchObject({
      items: [
        { localDate: today, count: 1, detail: { passkey: 1 }, read: false },
        { localDate: yesterday, count: 1, detail: { password: 1 }, read: true },
      ],
      unread: 1,
    });
  });

  it('is part of the notification tick, which a server that was down at the hour still makes', async () => {
    await someFailures();
    env.clock.advance(3 * HOUR);
    await runNotificationTick(env.deps);
    expect(noticesOf(root.id)).toHaveLength(1);
    expect(noticesOf(second.id)).toHaveLength(1);
    await runNotificationTick(env.deps);
    expect(noticesOf(root.id)).toHaveLength(1);
  });

  it('is read through the administrator notifications (S40), per administrator, and only by an administrator', async () => {
    await someFailures();
    summaryNextHour();
    const a = new Client(env);
    await a.login('root.admin');
    const b = new Client(env);
    await b.login('second.admin');
    expect((await a.get('/api/admin/notifications/count')).body).toEqual({ unread: 1 });
    expect((await a.post('/api/admin/notifications/read', { all: true })).body).toEqual({ ok: true, unread: 0 });
    expect((await a.get('/api/admin/notifications/count')).body).toEqual({ unread: 0 });
    expect((await b.get('/api/admin/notifications/count')).body).toEqual({ unread: 1 }); // read by one administrator, still new for the other
    const teacher = new Client(env);
    await teacher.login('ayse.teacher');
    expect((await teacher.get('/api/admin/notifications')).status).toBe(403);
    expect((await teacher.get('/api/admin/notifications/count')).status).toBe(403);
    expect((await teacher.post('/api/admin/notifications/read', { all: true })).status).toBe(403);
    expect((await new Client(env).get('/api/admin/notifications')).status).toBe(401);
    // A teacher's own notification list never shows an administrator's notice, and an administrator has no teacher list.
    expect((await teacher.get('/api/teacher/notifications')).body.items).toEqual([]);
    expect((await a.get('/api/teacher/notifications')).status).toBe(403);
    // Admins cannot enter the classroom route; simulate a locked classroom session to check the API gate.
    env.db.update(sessions).set({ classroomMode: true }).where(eq(sessions.userId, root.id)).run();
    expect((await a.get('/api/admin/notifications')).status).toBe(423);
  });

  it('deletes counters and summaries after their retention', async () => {
    await someFailures();
    summaryNextHour();
    expect(counters().password).toBe(6);
    env.clock.advance(15 * DAY);
    runSignInSummary(env.deps);
    expect(counters()).toEqual({});
    env.clock.advance(80 * DAY);
    runSignInSummary(env.deps);
    expect(env.db.$client.prepare('select count(*) n from sign_in_summaries where created_at < ?').get(env.clock.now() - 90 * DAY)).toEqual({ n: 0 });
  });
});

describe('the daily email to administrators (D-231, owner 2026-11-30)', () => {
  let root: { id: string };
  let second: { id: string };
  beforeEach(async () => {
    ({ root, second } = await setup());
  });
  const someFailures = async () => {
    const c = new Client(env);
    for (let i = 0; i < 6; i++) await wrong(c);
    await c.post('/api/auth/passkeys/signin/finish', { response: { id: 'unknown-credential' } });
  };
  const tick = async (log: string[] = []) => {
    env.clock.advance(HOUR);
    await runNotificationTick(env.deps, (code) => log.push(code));
    return log;
  };

  it('sends counts to each active administrator with an address, in their language, once a day', async () => {
    await someFailures();
    env.clock.advance(HOUR);
    await Promise.all([runNotificationTick(env.deps), runNotificationTick(env.deps)]);
    const to = mailer.sent.map((m) => m.to).sort();
    expect(to).toEqual(['ikinci@example.org', 'root@example.org']); // the teacher gets none
    const en = mailer.sent.find((m) => m.to === 'root@example.org')!;
    const trMail = mailer.sent.find((m) => m.to === 'ikinci@example.org')!;
    expect(en.subject).toBe(enMessages['email.signInSummary.subject']);
    expect(en.text).toContain(`- ${enMessages['signInAlert.kind.password'].replace('{count}', '6')}`);
    expect(en.text).toContain(`- ${enMessages['signInAlert.kind.passwordLockout'].replace('{count}', '1')}`);
    expect(en.text).toContain(`- ${enMessages['signInAlert.kind.passkey'].replace('{count}', '1')}`);
    expect(en.text).toContain('8 sign-in events');
    expect(en.text).toContain(`${env.config.origins.main}/admin/notifications`);
    expect(trMail.subject).toBe(trMessages['email.signInSummary.subject']);
    expect(trMail.text).toContain(`- ${trMessages['signInAlert.kind.password'].replace('{count}', '6')}`);
    // Counts only: nothing an unknown person typed, no IP, no other account's address.
    for (const m of mailer.sent) expect(m.text).not.toMatch(/unknown-credential|not-the-password|127\.0\.0\.1|ayse|ikinci|root\.admin|@/u);
    // Once: the next ticks of the same day send nothing more.
    await tick();
    expect(mailer.sent).toHaveLength(2);
  });

  it('honours the stored category preference without using the teacher digest switch', async () => {
    setUserSetting(env.db, root.id, 'notifications.settings', {
      categories: { signInAlert: false }, digest: { enabled: true, hour: 0, includeNames: true },
    }, env.clock.now());
    await someFailures();
    await tick();
    expect(mailer.sent.map((m) => m.to)).toEqual(['ikinci@example.org']);
    expect(noticesOf(root.id)).toEqual([]);
    expect(noticesOf(second.id)).toHaveLength(1);
  });

  it('sends nothing on a quiet day, and nothing to a deactivated administrator or one without an address', async () => {
    await tick();
    expect(mailer.sent).toEqual([]);
    env.clock.advance(DAY);
    env.db.update(users).set({ disabledAt: env.clock.now() }).where(eq(users.id, second.id)).run();
    env.db.update(users).set({ email: null }).where(eq(users.id, root.id)).run();
    await someFailures();
    await tick();
    expect(mailer.sent).toEqual([]);
    expect(noticesOf(root.id)).toHaveLength(1); // the notice does not need an address
  });

  it('skips silently without mail set up, and a failed send does not stop the others or the notice', async () => {
    await someFailures();
    env.deps.mailer = null;
    const log = await tick();
    expect(log).toEqual(['signin_summary_mail_off']);
    expect(mailer.sent).toEqual([]);
    expect(noticesOf(root.id)).toHaveLength(1);
    // A failing transport: the other administrator still gets theirs, the error and address stay out of the log.
    env.clock.advance(DAY);
    await someFailures();
    const sent: string[] = [];
    env.deps.mailer = {
      send: async (m) => {
        if (m.to === 'root@example.org') throw new Error('smtp down for root@example.org');
        sent.push(m.to);
      },
    };
    const log2 = await tick();
    expect(log2).toEqual(['signin_summary_mail_failed']);
    expect(sent).toEqual(['ikinci@example.org']);
    expect(noticesOf(root.id)).toHaveLength(2);
    await tick();
    expect(sent).toEqual(['ikinci@example.org']);
  });

  it('runSignInSummary alone sends no mail (the tick does)', async () => {
    await someFailures();
    summaryNextHour();
    expect(mailer.sent).toEqual([]);
  });
});

describe('the category (D-231)', () => {
  it('belongs to administrators: in no teacher group and with no module', () => {
    expect(isAdminCategory('signInAlert')).toBe(true);
    expect(isAdminCategory('goalCreated')).toBe(false);
    expect(groupOf('signInAlert')).toBeNull();
    expect(Object.values(NOTIFICATION_GROUPS).flat()).not.toContain('signInAlert');
    expect(signInTotal({ password: 2, pinPause: 1 })).toBe(3);
  });
});
