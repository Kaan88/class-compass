/**
 * D-357: signing in on a classroom screen by scanning its QR code with a signed-in phone (ACC-2, ACC-4,
 * ACC-9, PIN-1, SEC-3). The flow, and above all the attacks: a photographed or relayed code, replay,
 * guessing, flooding, a phone that lies around, a planted cookie, another browser's request, an account
 * that changes between the yes and the sign-in. Fictional people only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditEvents, phoneSignIns, sessions, users } from '../../src/server/db/schema.ts';
import { registeredEndpoints } from '../../src/server/lib/http.ts';
import { flushSignInEvents } from '../../src/server/modules/auth/signInAlerts.ts';
import { PHONE_APPROVALS_PER_ACCOUNT, PHONE_CODE_ALPHABET, PHONE_MAX_OPEN, PHONE_SIGN_IN_MS, PHONE_STARTS_PER_ADDRESS, purgePhoneSignIns } from '../../src/server/modules/auth/phoneSignIn.ts';
import { NEVER_EXPORTED } from '../../src/server/modules/maintenance/exports.ts';
import { runNotificationTick } from '../../src/server/modules/notifications/digest.ts';
import type { Config } from '../../src/server/config.ts';
import { Client, makeEnv, seedUser, TEST_ORIGIN, type TestEnv } from '../helpers.ts';
import { buildSchool, ok, type School } from '../school-fixture.ts';

let env: TestEnv;
afterEach(async () => {
  await env?.app.close();
  env = undefined as never;
});

const PASSWORD = 'correct-horse-battery';
const PIN = '482913';
const COOKIE = 'cc_phone';
const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

type Reply = { status: number; body: any };
const reason = (r: Reply) => r.body?.error?.details?.reason;
const audits = (action: string) => env.db.select().from(auditEvents).where(eq(auditEvents.action, action)).all();
const rows = () => env.db.select().from(phoneSignIns).all();
const counted = (kind: string) => {
  flushSignInEvents(env.db);
  return (env.db.$client.prepare('select coalesce(sum(count), 0) n from sign_in_events where kind = ?').get(kind) as { n: number }).n;
};
const wait = (ms: number) => env.clock.advance(ms);

interface Screen {
  c: Client;
  requestId: string;
  token: string;
  code: string;
}
/** A signed-out classroom screen that shows a QR code. */
async function screen(c = new Client(env)): Promise<Screen> {
  c.userAgent = CHROME_WIN;
  const r = await ok(c.post('/api/auth/phone/start'));
  return { c, requestId: r.requestId, code: r.code, token: new URL(r.link).hash.replace('#t=', '') };
}
const collect = (s: Screen, c = s.c) => c.post('/api/auth/phone/collect', { requestId: s.requestId });
const inspect = (c: Client, s: Pick<Screen, 'token'>) => c.post('/api/auth/phone/inspect', { token: s.token });
const approve = (c: Client, s: Pick<Screen, 'token' | 'code'>, more: Record<string, unknown> = { pin: PIN }) => c.post('/api/auth/phone/approve', { token: s.token, code: s.code, ...more });

/** The school with the switch on, and Ayşe's phone: signed in with her password, her PIN set. */
async function setup(overrides: Partial<Config> = {}): Promise<{ s: School; phone: Client }> {
  env = await makeEnv(overrides);
  const s = await buildSchool(env);
  await ok(s.admin.put('/api/admin/sign-in-policy/phone', { enabled: true }));
  await ok(s.teacherA.post('/api/auth/pin', { currentPassword: PASSWORD, pin: PIN }));
  const phone = new Client(env);
  phone.userAgent = SAFARI_IPHONE;
  await phone.login('ayse.teacher');
  return { s, phone };
}
const setAyse = (s: School, patch: Partial<typeof users.$inferInsert>) => env.db.update(users).set(patch).where(eq(users.id, s.ayse.id)).run();

describe('the flow (D-357)', () => {
  it('shows a code, asks on the phone, and signs in the screen that asked, once, as an ordinary session', async () => {
    const { s, phone } = await setup();
    const sc = await screen();
    expect(sc.code).toMatch(new RegExp(`^[${PHONE_CODE_ALPHABET}]{4}$`, 'u'));
    expect((await collect(sc)).body).toEqual({ status: 'waiting' });
    wait(5_000);
    // The phone sees the same code, the kind of device and the time; no address, no User-Agent, no id.
    const seen = await ok(inspect(phone, sc));
    expect(seen).toEqual({ code: sc.code, browser: 'chrome', os: 'windows', requestedAt: env.clock.now() - 5_000, expiresInMs: PHONE_SIGN_IN_MS - 5_000, proof: 'pin' });
    // Looking is not a yes.
    expect((await collect(sc)).body).toEqual({ status: 'waiting' });
    await ok(approve(phone, sc));
    const got = await ok(collect(sc));
    expect(got).toMatchObject({ status: 'signed_in', me: { id: s.ayse.id, role: 'teacher', classroomMode: false, reauthFresh: false } });
    expect((await ok(sc.c.get('/api/auth/me'))).id).toBe(s.ayse.id);
    expect(sc.c.cookies.has(COOKIE)).toBe(false);

    // Listed by name under the own sessions, and endable from the phone.
    const mine = (await ok(phone.get('/api/auth/sessions'))).sessions as Array<{ id: string; method: string; browser: string }>;
    const made = mine.find((x) => x.method === 'phone')!;
    expect(made).toMatchObject({ browser: 'chrome', os: 'windows', current: false });
    const stored = env.db.select().from(sessions).where(eq(sessions.id, made.id)).get()!;
    const password = env.db.select().from(sessions).where(eq(sessions.authMethod, 'password')).all().at(-1)!;
    expect(stored.expiresAt - stored.createdAt).toBe(password.expiresAt - password.createdAt);
    await ok(phone.del(`/api/auth/sessions/${made.id}`));
    expect((await sc.c.get('/api/auth/me')).status).toBe(401);
  });

  it('is audited without the token, the secret or the short code', async () => {
    const { s, phone } = await setup();
    const sc = await screen();
    const secret = sc.c.cookies.get(COOKIE)!;
    await ok(approve(phone, sc));
    await ok(collect(sc));
    const no = await screen();
    await ok(phone.post('/api/auth/phone/deny', { token: no.token }));
    expect(audits('auth.phone_approve').map((a) => a.entityId)).toEqual([s.ayse.id]);
    expect(audits('auth.phone_deny')).toHaveLength(1);
    expect(audits('auth.login').at(-1)).toMatchObject({ entityId: s.ayse.id, afterJson: '{"method":"phone"}' });
    const all = env.db.select().from(auditEvents).all().map((a) => `${a.beforeJson} ${a.afterJson}`).join('\n');
    for (const value of [sc.token, secret, no.token, `"${sc.code}"`, `"${no.code}"`]) expect(all).not.toContain(value);
  });

  it('a no ends the request: the screen is told once, nobody is signed in, and it counts for the daily summary', async () => {
    const { phone } = await setup();
    const sc = await screen();
    await ok(phone.post('/api/auth/phone/deny', { token: sc.token }));
    expect(reason(await approve(phone, sc))).toBe('PHONE_SIGN_IN_INVALID');
    expect((await collect(sc)).body).toEqual({ status: 'denied' });
    expect((await sc.c.get('/api/auth/me')).status).toBe(401);
    expect(counted('phone')).toBe(1);
    // The next code works.
    const next = await screen(sc.c);
    await ok(approve(phone, next));
    expect((await collect(next)).body.status).toBe('signed_in');
  });

  it('works while nobody signs in with a password (it is not a password), and classroom mode behaves as after any sign-in', async () => {
    const { s, phone } = await setup();
    env.db.$client.prepare('update school_settings set passwords_off = 1').run();
    setAyse(s, { signInMethod: 'email_link', passwordHash: '' });
    const sc = await screen();
    await ok(approve(phone, sc));
    await ok(collect(sc));
    expect((await sc.c.get('/api/teacher/notifications')).status).toBe(200);
    await ok(sc.c.post('/api/classroom/enter'));
    expect((await sc.c.get('/api/teacher/notifications')).status).toBe(423);
    await ok(sc.c.post('/api/auth/pin/unlock', { pin: PIN }));
    expect((await sc.c.get('/api/teacher/notifications')).status).toBe(200);
  });
});

describe('the two secrets (a photographed, swapped or replayed code)', () => {
  it('the QR code is an address of this site with its token in the fragment only; the screen’s secret is only in a strict HttpOnly cookie', async () => {
    await setup();
    const c = new Client(env);
    const r = await c.post('/api/auth/phone/start');
    const link = new URL(r.body.link);
    expect([link.origin, link.pathname, link.search]).toEqual([TEST_ORIGIN, '/approve-screen', '']);
    const secret = c.cookies.get(COOKIE)!;
    expect(JSON.stringify(r.body)).not.toContain(secret);
    const header = [r.headers['set-cookie']].flat().join('\n');
    expect(header).toMatch(/HttpOnly/u);
    expect(header).toMatch(/SameSite=Strict/u);
    expect(header).toMatch(/Max-Age=120/u);
    // Kept only as HMACs, and never part of an export.
    const stored = JSON.stringify(rows());
    expect(stored).not.toContain(secret);
    expect(stored).not.toContain(link.hash.slice(3));
    expect(NEVER_EXPORTED).toContain('phone_sign_ins');
  });

  it('a pupil who photographed the code gets nothing: it needs a signed-in teacher to answer and the screen’s cookie to collect', async () => {
    const { phone } = await setup();
    const sc = await screen();
    const pupil = new Client(env);
    expect((await inspect(pupil, sc)).status).toBe(401);
    expect((await approve(pupil, sc)).status).toBe(401);
    expect((await pupil.post('/api/auth/phone/deny', { token: sc.token })).status).toBe(401);
    await ok(approve(phone, sc));
    // Even after the yes, with everything the code and the page show: no cookie, the token as cookie, a cookie of their own.
    expect(reason(await collect(sc, pupil))).toBe('PHONE_SIGN_IN_INVALID');
    pupil.cookies.set(COOKIE, sc.token);
    expect(reason(await collect(sc, pupil))).toBe('PHONE_SIGN_IN_INVALID');
    const own = await screen(new Client(env));
    expect(reason(await collect(sc, own.c))).toBe('PHONE_SIGN_IN_INVALID');
    expect(pupil.cookies.has('cc')).toBe(false);
    // The screen that asked still gets it.
    expect((await collect(sc)).body.status).toBe('signed_in');
  });

  it('the screen’s secret approves nothing', async () => {
    const { phone } = await setup();
    const sc = await screen();
    expect(reason(await approve(phone, { token: sc.c.cookies.get(COOKIE)!, code: sc.code }))).toBe('PHONE_SIGN_IN_INVALID');
  });

  it('a swapped code: the phone shows the other screen’s characters, and sending what the teacher’s own screen shows ends that request', async () => {
    const { phone } = await setup();
    const mine = await screen();
    const attacker = await screen();
    expect(attacker.code).not.toBe(mine.code);
    expect((await ok(inspect(phone, attacker))).code).toBe(attacker.code);
    const wrong = await approve(phone, { token: attacker.token, code: mine.code });
    expect([wrong.status, reason(wrong)]).toEqual([401, 'PHONE_SIGN_IN_INVALID']);
    // One wrong code ends it: no guessing on, not even with the right one.
    expect(reason(await approve(phone, attacker))).toBe('PHONE_SIGN_IN_INVALID');
    expect((await collect(attacker)).body).toEqual({ status: 'denied' });
    expect(counted('phone')).toBe(1);
    expect((await collect(mine)).body).toEqual({ status: 'waiting' });
  });

  it('replay: one yes, one collection, one session', async () => {
    const { phone } = await setup();
    const sc = await screen();
    const secret = sc.c.cookies.get(COOKIE)!;
    await ok(approve(phone, sc));
    expect(reason(await approve(phone, sc))).toBe('PHONE_SIGN_IN_INVALID');
    expect(reason(await inspect(phone, sc))).toBe('PHONE_SIGN_IN_INVALID');
    const copy = new Client(env);
    copy.cookies.set(COOKIE, secret);
    const both = await Promise.all([collect(sc), collect(sc, copy)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 401]);
    copy.cookies.set(COOKIE, secret);
    expect(reason(await collect(sc, copy))).toBe('PHONE_SIGN_IN_INVALID');
    expect(env.db.select().from(sessions).where(eq(sessions.authMethod, 'phone')).all()).toHaveLength(1);
  });

  it('two answers in flight: only one yes is written', async () => {
    const { phone } = await setup();
    const sc = await screen();
    const answers = await Promise.all([approve(phone, sc), approve(phone, sc)]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 401]);
    expect(audits('auth.phone_approve')).toHaveLength(1);
  });

  it('gives the very same answer for an unknown, a used and an expired code or screen', async () => {
    const { phone } = await setup();
    const used = await screen();
    const usedSecret = used.c.cookies.get(COOKIE)!;
    await ok(approve(phone, used));
    await ok(collect(used));
    used.c.cookies.set(COOKIE, usedSecret);
    const expired = await screen();
    wait(PHONE_SIGN_IN_MS);
    const unknown = { token: 'x'.repeat(22), code: 'CCCC' };
    const phoneSide = [unknown, used, expired].flatMap((x) => [inspect(phone, x), approve(phone, x), phone.post('/api/auth/phone/deny', { token: x.token })]);
    const stranger = new Client(env);
    stranger.cookies.set(COOKIE, 'y'.repeat(43));
    const screenSide = [collect(used), collect(expired), collect(expired, stranger), collect(expired, new Client(env))];
    const answers = (await Promise.all([...phoneSide, ...screenSide])).map((r) => JSON.stringify([r.status, r.body]));
    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toContain('PHONE_SIGN_IN_INVALID');
  });

  it('expires: a yes after two minutes, or one that is collected too late, signs nobody in', async () => {
    const { phone } = await setup();
    const late = await screen();
    wait(PHONE_SIGN_IN_MS);
    expect(reason(await approve(phone, late))).toBe('PHONE_SIGN_IN_INVALID');
    const slow = await screen();
    await ok(approve(phone, slow));
    wait(PHONE_SIGN_IN_MS);
    expect(reason(await collect(slow))).toBe('PHONE_SIGN_IN_INVALID');
    expect(env.db.select().from(sessions).where(eq(sessions.authMethod, 'phone')).all()).toHaveLength(0);
  });

  it('a new code ends the one before it, a page collects only its own request, and leaving the page ends it', async () => {
    const { phone } = await setup();
    const c = new Client(env);
    const first = await screen(c);
    const second = await screen(c);
    expect(reason(await inspect(phone, first))).toBe('PHONE_SIGN_IN_INVALID');
    await ok(approve(phone, second));
    // The older tab polls with the newer tab's cookie: refused, and the yes is not lost.
    expect(reason(await collect(first))).toBe('PHONE_SIGN_IN_INVALID');
    expect((await collect(second)).body.status).toBe('signed_in');
    const third = await screen();
    await ok(third.c.post('/api/auth/phone/cancel', { requestId: 'another-request' }));
    expect((await ok(inspect(phone, third))).code).toBe(third.code);
    const secret = third.c.cookies.get(COOKIE)!;
    await ok(approve(phone, third));
    await ok(third.c.post('/api/auth/phone/cancel', { requestId: third.requestId }));
    third.c.cookies.set(COOKIE, secret);
    expect(reason(await collect(third))).toBe('PHONE_SIGN_IN_INVALID');
  });
});

describe('session fixation and CSRF', () => {
  it('a screen never keeps a session or a code somebody planted: the session value is new, and starting replaces the cookie', async () => {
    const { phone } = await setup();
    const attacker = await screen();
    const victim = new Client(env);
    victim.cookies.set(COOKIE, attacker.c.cookies.get(COOKIE)!);
    victim.cookies.set('cc', 'planted-session-value');
    const sc = await screen(victim);
    expect(victim.cookies.get(COOKIE)).not.toBe(attacker.c.cookies.get(COOKIE));
    await ok(approve(phone, sc));
    await ok(collect(sc));
    expect(victim.cookies.get('cc')).not.toBe('planted-session-value');
    expect((await attacker.c.get('/api/auth/me')).status).toBe(401);
  });

  it('in production the cookie carries the __Host- name, Secure and Path=/', async () => {
    await setup({ isProd: true });
    const r = await new Client(env).post('/api/auth/phone/start');
    const header = [r.headers['set-cookie']].flat().join('\n');
    expect(header).toMatch(/^__Host-cc-phone=/mu);
    expect(header).toMatch(/Path=\//u);
    expect(header).toMatch(/Secure/u);
    expect(header).not.toMatch(/Domain=/u);
  });

  it('every step refuses a request from another site, and opening the link (a GET) does nothing', async () => {
    const { phone } = await setup();
    const sc = await screen();
    const bodies: Record<string, unknown> = { start: {}, collect: { requestId: sc.requestId }, cancel: { requestId: sc.requestId }, inspect: { token: sc.token }, approve: { token: sc.token, code: sc.code, pin: PIN }, deny: { token: sc.token } };
    for (const [step, body] of Object.entries(bodies)) {
      const c = ['start', 'collect', 'cancel'].includes(step) ? sc.c : phone;
      for (const headers of [{ origin: 'https://attacker.example' }, { 'x-cc-csrf': '' }, { 'sec-fetch-site': 'cross-site' }]) {
        const r = await c.req('POST', `/api/auth/phone/${step}`, body, headers as unknown as Record<string, string>);
        expect([step, r.status, r.body.error.code]).toEqual([step, 403, 'CSRF']);
      }
      expect((await c.get(`/api/auth/phone/${step}`)).status).toBe(404);
    }
    expect((await collect(sc)).body).toEqual({ status: 'waiting' });
  });
});

describe('a phone that is lying around', () => {
  it('needs the PIN; without it nothing happens, and wrong ones pause and then sign the phone out', async () => {
    const { phone } = await setup();
    const sc = await screen();
    expect(reason(await approve(phone, sc, {}))).toBe('PHONE_PIN_NEEDED');
    // The password is not taken in its place: the page asks for the PIN.
    expect(reason(await approve(phone, sc, { currentPassword: PASSWORD }))).toBe('PHONE_PIN_NEEDED');
    for (let i = 0; i < 4; i++) expect(reason(await approve(phone, sc, { pin: '0000' }))).toBe('WRONG_PIN');
    expect((await approve(phone, sc, { pin: '0000' })).body.error.code).toBe('PIN_LOCKED_OUT');
    // Paused: the right PIN does not help either, and the screen still waits.
    expect((await approve(phone, sc)).body.error.code).toBe('PIN_LOCKED_OUT');
    expect((await collect(sc)).body).toEqual({ status: 'waiting' });
    for (let i = 0; i < 5; i++) {
      wait(5 * 60_000);
      await approve(phone, await screen(sc.c), { pin: '0000' });
    }
    expect((await phone.get('/api/auth/me')).status).toBe(401);
    expect(counted('pinSignOut')).toBe(1);
  });

  it('an account without a PIN types its password, with the account’s own lock', async () => {
    const { s, phone } = await setup();
    setAyse(s, { pinHash: null });
    const sc = await screen();
    expect((await ok(inspect(phone, sc))).proof).toBe('password');
    expect(reason(await approve(phone, sc, {}))).toBe('WRONG_PASSWORD');
    for (let i = 0; i < 6; i++) expect(reason(await approve(phone, sc, { currentPassword: 'not-the-password' }))).toBe('WRONG_PASSWORD');
    expect((await approve(phone, sc, { currentPassword: PASSWORD })).status).toBe(429);
    wait(61_000);
    await ok(approve(phone, sc, { currentPassword: PASSWORD }));
    expect((await collect(sc)).body.status).toBe('signed_in');
  });

  it('a passwordless sign-in on the phone in the last 15 minutes is proof enough; later the PIN, or without one a new sign-in', async () => {
    const { s, phone } = await setup();
    setAyse(s, { signInMethod: 'email_link', passwordHash: '' });
    const own = env.db.select().from(sessions).where(eq(sessions.deviceBrowser, 'safari')).get()!;
    env.db.update(sessions).set({ authMethod: 'passkey', createdAt: env.clock.now() }).where(eq(sessions.id, own.id)).run();
    const fresh = await screen();
    expect((await ok(inspect(phone, fresh))).proof).toBe('none');
    await ok(approve(phone, fresh, {}));
    wait(16 * 60_000);
    const later = await screen();
    expect((await ok(inspect(phone, later))).proof).toBe('pin');
    setAyse(s, { pinHash: null });
    expect((await ok(inspect(phone, later))).proof).toBe('signin');
    expect(reason(await approve(phone, later, {}))).toBe('REAUTH_REQUIRED');
    expect((await collect(later)).body).toEqual({ status: 'waiting' });
  });

  it('a session made this way proves nobody on that screen: no account change and no further screen without a proof', async () => {
    const { phone } = await setup();
    const sc = await screen();
    await ok(approve(phone, sc));
    await ok(collect(sc));
    // What a relayed code could win: not a new PIN, passkey or address.
    expect(reason(await sc.c.post('/api/auth/pin', { pin: '1357' }))).toBe('WRONG_PASSWORD');
    expect(reason(await sc.c.post('/api/auth/passkeys/register/start', {}))).toBe('WRONG_PASSWORD');
    const next = await screen();
    expect((await ok(inspect(sc.c, next))).proof).toBe('pin');
    expect(reason(await approve(sc.c, next, {}))).toBe('PHONE_PIN_NEEDED');
  });

  it('a device in classroom mode never approves: not locked, and not with the PIN unlocked either', async () => {
    const { phone } = await setup();
    const sc = await screen();
    await ok(phone.post('/api/classroom/enter'));
    for (const r of [await inspect(phone, sc), await approve(phone, sc)]) expect([r.status, r.body.error.code]).toEqual([423, 'PIN_REQUIRED']);
    await ok(phone.post('/api/auth/pin/unlock', { pin: PIN }));
    for (const r of [await inspect(phone, sc), await approve(phone, sc)]) expect([r.status, reason(r)]).toEqual([403, 'PHONE_IN_CLASSROOM_MODE']);
    expect((await collect(sc)).body).toEqual({ status: 'waiting' });
    await ok(phone.post('/api/classroom/leave'));
    await ok(approve(phone, sc));
  });
});

describe('who may (teachers whose account is in order)', () => {
  it('an administrator cannot look, approve or refuse; the screen stays signed out', async () => {
    const { s } = await setup();
    const sc = await screen();
    for (const r of [await inspect(s.admin, sc), await approve(s.admin, sc, { currentPassword: PASSWORD }), await s.admin.post('/api/auth/phone/deny', { token: sc.token })]) expect(r.status).toBe(403);
    expect((await collect(sc)).body).toEqual({ status: 'waiting' });
  });

  it('a temporary password, a running sign-in lock or code lock, and a deactivated account are refused', async () => {
    const { s, phone } = await setup();
    const sc = await screen();
    setAyse(s, { mustChangePassword: true });
    expect(reason(await approve(phone, sc))).toBe('MUST_CHANGE_PASSWORD');
    setAyse(s, { mustChangePassword: false });
    const lock = (key: string) => env.db.$client.prepare('insert into auth_attempts (key, failures, locked_until, updated_at) values (?, 9, ?, ?)').run(key, env.clock.now() + 30_000, env.clock.now());
    lock(`login:user:${s.ayse.id}`);
    expect((await approve(phone, sc)).status).toBe(429);
    env.db.$client.prepare('delete from auth_attempts').run();
    lock(`emailcode:user:${s.ayse.id}`);
    expect((await approve(phone, sc)).status).toBe(429);
    wait(31_000);
    await ok(s.admin.post(`/api/admin/users/${s.ayse.id}/deactivate`));
    expect((await approve(phone, sc)).status).toBe(401);
    expect((await collect(sc)).body).toEqual({ status: 'waiting' });
  });

  it('what happens between the yes and the sign-in counts: deactivated, made an administrator, a new password to choose, or the phone signed out', async () => {
    const { s, phone } = await setup();
    const cases: Array<[string, () => Promise<unknown> | unknown, () => Promise<unknown> | unknown]> = [
      ['deactivated', () => setAyse(s, { disabledAt: env.clock.now() }), () => setAyse(s, { disabledAt: null })],
      ['administrator now', () => setAyse(s, { role: 'admin' }), () => setAyse(s, { role: 'teacher' })],
      ['must change the password', () => setAyse(s, { mustChangePassword: true }), () => setAyse(s, { mustChangePassword: false })],
      ['phone signed out', () => ok(phone.post('/api/auth/logout')), () => phone.login('ayse.teacher')],
    ];
    for (const [name, change, back] of cases) {
      const sc = await screen();
      await ok(approve(phone, sc));
      const secret = sc.c.cookies.get(COOKIE)!;
      await change();
      const r = await collect(sc);
      expect([name, r.status, reason(r)]).toEqual([name, 401, 'PHONE_SIGN_IN_INVALID']);
      await back();
      // Spent: putting the account back does not bring it back.
      sc.c.cookies.set(COOKIE, secret);
      expect((await collect(sc)).status).toBe(401);
    }
    expect(env.db.select().from(sessions).where(eq(sessions.authMethod, 'phone')).all()).toHaveLength(0);
  });

  it('an account that changes while the PIN is being checked is not approved', async () => {
    const { s, phone } = await setup();
    const sc = await screen();
    const answer = approve(phone, sc);
    // The check of the PIN's hash takes a moment; the session ends in it.
    await new Promise((r) => setImmediate(r));
    env.db.update(sessions).set({ revokedAt: env.clock.now() }).where(eq(sessions.userId, s.ayse.id)).run();
    expect((await answer).status).toBe(401);
    expect(rows().map((r) => r.status)).toEqual(['pending']);
  });

  it('students, scorers and boards have no way in: every phone endpoint is public (the screen) or a teacher’s', () => {
    const own = [...new Map(registeredEndpoints.filter((e) => e.path.startsWith('/api/auth/phone/')).map((e) => [e.path, e.access])).entries()].sort();
    expect(own).toEqual([
      ['/api/auth/phone/approve', 'teacher'],
      ['/api/auth/phone/cancel', 'public'],
      ['/api/auth/phone/collect', 'public'],
      ['/api/auth/phone/deny', 'teacher'],
      ['/api/auth/phone/inspect', 'teacher'],
      ['/api/auth/phone/start', 'public'],
    ]);
    expect(registeredEndpoints.filter((e) => e.path.startsWith('/api/auth/phone/') && e.mcp)).toEqual([]);
  });
});

describe('guessing and flooding', () => {
  it('limits new codes per address, and counts the refusals as such', async () => {
    await setup();
    const c = new Client(env);
    for (let i = 0; i < PHONE_STARTS_PER_ADDRESS; i++) expect((await c.post('/api/auth/phone/start')).status).toBe(200);
    expect((await c.post('/api/auth/phone/start')).status).toBe(429);
    expect(counted('tooManyRequests')).toBe(1);
    // One browser has one open request, however often it asks.
    expect(rows()).toHaveLength(1);
  });

  it('caps the open requests of the school, and lets new ones in when the old ones have expired', async () => {
    await setup();
    const now = env.clock.now();
    for (let i = 0; i < PHONE_MAX_OPEN; i++) env.db.insert(phoneSignIns).values({ id: `r${i}`, approveHash: `a${i}`, screenHash: `s${i}`, code: `-${i}`, createdAt: now, expiresAt: now + PHONE_SIGN_IN_MS }).run();
    expect((await new Client(env).post('/api/auth/phone/start')).status).toBe(429);
    expect(rows()).toHaveLength(PHONE_MAX_OPEN);
    wait(PHONE_SIGN_IN_MS);
    expect((await new Client(env).post('/api/auth/phone/start')).status).toBe(200);
  });

  it('limits the screens one account signs in, over every phone and address', async () => {
    const { phone } = await setup();
    for (let i = 0; i < PHONE_APPROVALS_PER_ACCOUNT; i++) await ok(approve(phone, await screen()));
    const other = new Client(env);
    other.ip = '203.0.113.9';
    await other.login('ayse.teacher');
    const next = await screen();
    expect((await approve(other, next)).status).toBe(429);
    wait(15 * 60_000 + 1);
    await ok(approve(phone, await screen()));
  });

  it('counts a made-up screen secret as a failed sign-in; an ordinary wait counts nothing', async () => {
    await setup();
    const sc = await screen();
    for (let i = 0; i < 5; i++) await collect(sc);
    expect(counted('phone')).toBe(0);
    const guess = new Client(env);
    guess.cookies.set(COOKIE, 'z'.repeat(43));
    expect((await collect(sc, guess)).status).toBe(401);
    expect(counted('phone')).toBe(1);
  });

  it('never logs a token, a secret, the PIN or the short code', async () => {
    const lines: string[] = [];
    env = await makeEnv({}, { logStream: { write: (l) => lines.push(l) } });
    const s = await buildSchool(env);
    await ok(s.admin.put('/api/admin/sign-in-policy/phone', { enabled: true }));
    await ok(s.teacherA.post('/api/auth/pin', { currentPassword: PASSWORD, pin: PIN }));
    const sc = await screen();
    const secret = sc.c.cookies.get(COOKIE)!;
    await ok(inspect(s.teacherA, sc));
    await ok(approve(s.teacherA, sc));
    await ok(collect(sc));
    await collect(sc);
    const log = lines.join('');
    for (const value of [sc.token, secret, PIN, `"${sc.code}"`]) expect(log).not.toContain(value);
  });
});

describe('the school switch and the clean-up', () => {
  it('is off at first: no button and no endpoint; an administrator switches it, audited', async () => {
    env = await makeEnv();
    const s = await buildSchool(env);
    const info = async () => (await ok(new Client(env).get('/api/auth/password-reset'))).phoneSignInEnabled as boolean;
    expect(await info()).toBe(false);
    expect((await ok(s.admin.get('/api/admin/sign-in-policy'))).phoneSignIn).toBe(false);
    expect((await new Client(env).post('/api/auth/phone/start')).status).toBe(404);
    expect((await s.teacherA.put('/api/admin/sign-in-policy/phone', { enabled: true })).status).toBe(403);
    expect((await ok(s.admin.put('/api/admin/sign-in-policy/phone', { enabled: true }))).phoneSignIn).toBe(true);
    await ok(s.admin.put('/api/admin/sign-in-policy/phone', { enabled: true }));
    expect(await info()).toBe(true);
    expect(audits('school.phone_sign_in')).toHaveLength(1);
  });

  it('switched off, every endpoint is gone and a request that was approved a moment ago signs nobody in', async () => {
    const { s, phone } = await setup();
    const sc = await screen();
    const open = await screen();
    await ok(approve(phone, sc));
    await ok(s.admin.put('/api/admin/sign-in-policy/phone', { enabled: false }));
    expect(rows()).toHaveLength(0);
    const answers = [
      await new Client(env).post('/api/auth/phone/start'),
      await collect(sc),
      await sc.c.post('/api/auth/phone/cancel', { requestId: sc.requestId }),
      await inspect(phone, open),
      await approve(phone, open),
      await phone.post('/api/auth/phone/deny', { token: open.token }),
    ];
    expect(answers.map((r) => r.status)).toEqual([404, 404, 404, 404, 404, 404]);
    // Not a failed sign-in, and switching it on again brings nothing back.
    expect(counted('phone')).toBe(0);
    await ok(s.admin.put('/api/admin/sign-in-policy/phone', { enabled: true }));
    expect(reason(await collect(sc))).toBe('PHONE_SIGN_IN_INVALID');
  });

  it('the notifications tick deletes old requests, and keeps the ones the account limit still counts', async () => {
    const { phone } = await setup();
    const sc = await screen();
    await ok(approve(phone, sc));
    wait(PHONE_SIGN_IN_MS + 60_000);
    expect(purgePhoneSignIns(env.deps)).toBe(0);
    wait(15 * 60_000);
    await runNotificationTick(env.deps);
    expect(rows()).toHaveLength(0);
  });

  it('no two open requests show the same characters', async () => {
    env = await makeEnv();
    await seedUser(env, 'admin', 'root.admin');
    env.db.$client.prepare('update school_settings set phone_sign_in = 1').run();
    for (let i = 0; i < 50; i++) await screen();
    expect(new Set(rows().map((r) => r.code)).size).toBe(50);
  });
});
