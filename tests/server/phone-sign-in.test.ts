/**
 * D-357: signing in on a classroom screen by scanning its QR code with a signed-in phone (ACC-2, ACC-4,
 * ACC-9, PIN-1, SEC-3). The flow, and above all the attacks: a photographed or relayed code, replay,
 * guessing, flooding, a phone that lies around, a planted cookie, another browser's request, an account
 * that changes between the yes and the sign-in. Fictional people only.
 */
import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { tx } from '../../src/server/db/client.ts';
import { auditEvents, passkeys, phoneSignIns, sessions, users } from '../../src/server/db/schema.ts';
import { addressKey } from '../../src/server/lib/address.ts';
import { registeredEndpoints } from '../../src/server/lib/http.ts';
import { flushSignInEvents } from '../../src/server/modules/auth/signInAlerts.ts';
import { applyAdminPasswordReset } from '../../src/server/modules/auth/passwordReset.ts';
import { PHONE_APPROVAL_MS, PHONE_APPROVALS_PER_ACCOUNT, PHONE_CODE_ALPHABET, PHONE_CODE_LENGTH, PHONE_MAX_OPEN, PHONE_MAX_OPEN_PER_ADDRESS, PHONE_POLLS_PER_ADDRESS, PHONE_SIGN_IN_MS, PHONE_STARTS_PER_ADDRESS, purgePhoneSignIns } from '../../src/server/modules/auth/phoneSignIn.ts';
import { finishProviderSignIn, type Provider } from '../../src/server/modules/auth/providerSignIn.ts';
import { NEVER_EXPORTED } from '../../src/server/modules/maintenance/exports.ts';
import { runNotificationTick } from '../../src/server/modules/notifications/digest.ts';
import type { Config } from '../../src/server/config.ts';
import { Client, FakeMailer, makeEnv, seedUser, SYSTEM, TEST_ORIGIN, type TestEnv } from '../helpers.ts';
import { buildSchool, ok, type School } from '../school-fixture.ts';

/** Called right after a password was checked, before the code that waits for it goes on. */
const afterPassword = vi.hoisted(() => ({ run: null as (() => void) | null }));
vi.mock('../../src/server/lib/crypto.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/server/lib/crypto.ts')>();
  const verifyPassword: typeof real.verifyPassword = async (...a) => {
    const right = await real.verifyPassword(...a);
    afterPassword.run?.();
    return right;
  };
  return { ...real, verifyPassword };
});

let env: TestEnv;
afterEach(async () => {
  await env?.app.close();
  env = undefined as never;
  afterPassword.run = null;
  vi.restoreAllMocks();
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
const outcome = (c: Client, s: Pick<Screen, 'token'>) => c.post('/api/auth/phone/outcome', { token: s.token });
const undo = (c: Client, s: Pick<Screen, 'token'>) => c.post('/api/auth/phone/undo', { token: s.token });
const approve = (c: Client, s: Pick<Screen, 'token' | 'code'>, more: Record<string, unknown> = { pin: PIN }) => c.post('/api/auth/phone/approve', { token: s.token, code: s.code, ...more });

/** The school with the switch on, and Ayşe's phone: signed in with her password, her PIN set. */
async function setup(overrides: Partial<Config> = {}, mailer: FakeMailer | null = null): Promise<{ s: School; phone: Client }> {
  env = await makeEnv(overrides, { mailer });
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
    // Looking is not a yes, and there is nothing to know about a request this phone has not answered.
    expect(reason(await outcome(phone, sc))).toBe('PHONE_SIGN_IN_INVALID');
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
    // A yes lives ten seconds, and never longer than the code itself.
    const slow = await screen();
    await ok(approve(phone, slow));
    wait(PHONE_APPROVAL_MS);
    expect(reason(await collect(slow))).toBe('PHONE_SIGN_IN_INVALID');
    expect((await outcome(phone, slow)).body).toEqual({ outcome: 'not_signed_in' });
    const last = await screen();
    wait(PHONE_SIGN_IN_MS - 1000);
    await ok(approve(phone, last));
    wait(1000);
    expect(reason(await collect(last))).toBe('PHONE_SIGN_IN_INVALID');
    expect(env.db.select().from(sessions).where(eq(sessions.authMethod, 'phone')).all()).toHaveLength(0);
  });

  it('a slow screen still collects within the ten seconds of the yes', async () => {
    const { phone } = await setup();
    const sc = await screen();
    await ok(approve(phone, sc));
    wait(PHONE_APPROVAL_MS - 1);
    expect((await collect(sc)).body.status).toBe('signed_in');
  });

  it('an answer that got lost on the way signs nobody in: the screen gives up and ends the session it never received', async () => {
    const { phone } = await setup();
    const sc = await screen();
    const secret = sc.c.cookies.get(COOKIE)!;
    await ok(approve(phone, sc));
    const lost = new Client(env);
    lost.cookies.set(COOKIE, secret);
    await ok(collect(sc, lost)); // the server signed it in; this browser never saw the answer
    expect((await lost.get('/api/auth/me')).status).toBe(200);
    expect(reason(await collect(sc))).toBe('PHONE_SIGN_IN_INVALID');
    // Somebody without the secret cannot end it, not even with the request's id.
    await ok(new Client(env).post('/api/auth/phone/cancel', { requestId: sc.requestId }));
    expect((await lost.get('/api/auth/me')).status).toBe(200);
    sc.c.cookies.set(COOKIE, secret);
    await ok(sc.c.post('/api/auth/phone/cancel', { requestId: sc.requestId }));
    expect((await lost.get('/api/auth/me')).status).toBe(401);
    expect((await outcome(phone, sc)).body).toEqual({ outcome: 'signed_out' });
    expect((await phone.get('/api/auth/me')).status).toBe(200);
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

  it('a temporary password and a deactivated account are refused; the locks on wrong passwords stop only a yes by password', async () => {
    const { s, phone } = await setup();
    const sc = await screen();
    setAyse(s, { mustChangePassword: true });
    expect(reason(await approve(phone, sc))).toBe('MUST_CHANGE_PASSWORD');
    setAyse(s, { mustChangePassword: false });
    const lock = (key: string) => env.db.$client.prepare('insert into auth_attempts (key, failures, locked_until, updated_at) values (?, 9, ?, ?)').run(key, env.clock.now() + 30_000, env.clock.now());
    // A pupil who types wrong passwords for the teacher at the sign-in page does not stop the teacher's PIN.
    lock(`login:user:${s.ayse.id}`);
    lock(`emailcode:user:${s.ayse.id}`);
    await ok(approve(phone, await screen()));
    // Nor a fresh passwordless sign-in on the phone.
    const own = env.db.select().from(sessions).where(eq(sessions.deviceBrowser, 'safari')).get()!;
    env.db.update(sessions).set({ authMethod: 'passkey', createdAt: env.clock.now() }).where(eq(sessions.id, own.id)).run();
    await ok(approve(phone, await screen(), {}));
    env.db.update(sessions).set({ authMethod: 'password' }).where(eq(sessions.id, own.id)).run();
    // Where the password is the proof, each lock holds, even for the right one.
    setAyse(s, { pinHash: null });
    for (const key of [`login:user:${s.ayse.id}`, `emailcode:user:${s.ayse.id}`]) {
      env.db.$client.prepare('delete from auth_attempts').run();
      lock(key);
      expect((await approve(phone, sc, { currentPassword: PASSWORD })).status).toBe(429);
    }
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
      ['/api/auth/phone/outcome', 'teacher'],
      ['/api/auth/phone/start', 'public'],
      ['/api/auth/phone/undo', 'teacher'],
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
    for (let i = 0; i < PHONE_MAX_OPEN; i++) env.db.insert(phoneSignIns).values({ id: `r${i}`, approveHash: `a${i}`, screenHash: `s${i}`, code: `-${i}`, addressHash: `elsewhere-${i % 5}`, createdAt: now, expiresAt: now + PHONE_SIGN_IN_MS }).run();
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
    for (let i = 0; i < 50; i++) {
      const c = new Client(env);
      c.ip = `192.0.2.${i % 2}`;
      await screen(c);
    }
    expect(new Set(rows().map((r) => r.code)).size).toBe(50);
  });

  it('a code that another open request shows is drawn again; an expired one may come back', async () => {
    await setup();
    // The dice: the first code, the same again (a collision), then another; then the first once more.
    const [a, b] = [0, 1].map((n) => Array<number>(PHONE_CODE_LENGTH).fill(n)) as [number[], number[]];
    const dice = [...a, ...a, ...b, ...a];
    const draw = vi.spyOn(crypto, 'randomInt').mockImplementation((() => dice.shift()!) as never);
    const first = await screen();
    const second = await screen();
    expect([first.code, second.code]).toEqual([PHONE_CODE_ALPHABET[0]!.repeat(4), PHONE_CODE_ALPHABET[1]!.repeat(4)]);
    expect(draw).toHaveBeenCalledTimes(3 * PHONE_CODE_LENGTH);
    wait(PHONE_SIGN_IN_MS);
    expect((await screen()).code).toBe(first.code);
  });

  it('the characters are ten that stay apart from a distance: none of the pairs that blur together', () => {
    expect(new Set(PHONE_CODE_ALPHABET).size).toBe(10);
    for (const alike of ['HNMKRE', 'FPE', 'TY', 'O0DQ', '1IL', '5S', '8B', '2Z', '36', 'UV']) expect([...PHONE_CODE_ALPHABET].filter((c) => alike.includes(c)).length, alike).toBeLessThanOrEqual(1);
    expect(PHONE_CODE_ALPHABET.length ** PHONE_CODE_LENGTH).toBeGreaterThan(40 * PHONE_MAX_OPEN);
  });
});

describe('taking the account back ends a yes that no screen has collected', () => {
  const SMTP = { SMTP_HOST: 'smtp.example.test', smtpEnabled: true, SMTP_FROM: 'noreply@example.test' } as Partial<Config>;
  const NEW_PASSWORD = 'a-brand-new-secret';
  interface Stage {
    s: School;
    phone: Client;
    mailer: FakeMailer;
  }
  const mailCode = (m: FakeMailer) => /\n(\d{6})\n/u.exec(m.sent.at(-1)!.text)![1]!;
  const mailToken = (m: FakeMailer) => /#token=([A-Za-z0-9_-]+)/u.exec(m.sent.at(-1)!.text)![1]!;
  const sessionIds = async (c: Client) => (await ok(c.get('/api/auth/sessions'))).sessions as Array<{ id: string; current: boolean }>;
  const user = (s: School) => `/api/admin/users/${s.ayse.id}`;
  /** The phone's session as a fresh sign-in by email link, on an account without a password. */
  const passwordless = (s: School) => {
    setAyse(s, { signInMethod: 'email_link', passwordHash: '' });
    env.db.update(sessions).set({ authMethod: 'email_link', createdAt: env.clock.now() }).where(eq(sessions.deviceBrowser, 'safari')).run();
  };
  const passkey = (s: School) =>
    env.db.insert(passkeys).values({ id: 'key-1', userId: s.ayse.id, credentialId: 'fictional', publicKey: 'fictional', counter: 0, transportsJson: [], name: 'My phone', backedUp: false, createdAt: env.clock.now(), lastUsedAt: null }).run();
  const sso: Provider = { key: 'sso', subField: 'ssoSub', linkedAction: 'auth.sso_linked', eligible: () => true, choicePurpose: 'test', noAccount: () => new Error('none') as never, failed: () => new Error('failed') as never, tooMany: () => new Error('many') as never };

  // Each path: what must be so before the yes, and what the person (on the very phone that said yes, where
  // that is possible, so that the phone's own session stays live) or the administrator then does.
  const paths: Array<[string, (x: Stage) => Promise<unknown>, ((x: Stage) => Promise<unknown> | unknown)?]> = [
    ['Sign out everywhere else', async ({ phone }) => ok(phone.post('/api/auth/sessions/end-others', { currentSessionId: (await sessionIds(phone)).find((x) => x.current)!.id }))],
    ['signing one other device out', async ({ phone }) => ok(phone.del(`/api/auth/sessions/${(await sessionIds(phone)).find((x) => !x.current)!.id}`))],
    ['a new password in Profile', ({ phone }) => ok(phone.post('/api/auth/password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }))],
    ['a new password by the emailed link', ({ mailer }) => ok(new Client(env).post('/api/auth/password-reset/complete', { token: mailToken(mailer), newPassword: NEW_PASSWORD })), () => ok(new Client(env).post('/api/auth/password-reset/request', { email: 'ayse@school.example' }))],
    ['a password reset by the administrator', ({ s }) => ok(s.admin.post(`${user(s)}/reset-password`))],
    ['a password reset on the server', async ({ s }) => tx(env.db, () => applyAdminPasswordReset(env.db, SYSTEM, s.ayse.id, 'fictional-hash', env.clock.now(), 'auth.password_reset_cli'))],
    ['a new PIN', ({ phone }) => ok(phone.post('/api/auth/pin', { currentPassword: PASSWORD, pin: '7351' }))],
    ['a PIN cleared by the administrator', ({ s }) => ok(s.admin.post(`${user(s)}/clear-pin`))],
    ['a new address in Profile', ({ phone, mailer }) => ok(phone.post('/api/auth/email/confirm', { code: mailCode(mailer) })), ({ phone }) => ok(phone.post('/api/auth/email/start', { currentPassword: PASSWORD, email: 'ayse.new@school.example' }))],
    ['a new address by the administrator', ({ s }) => ok(s.admin.patch(user(s), { email: 'ayse.other@school.example' }))],
    ['email links instead of the password', ({ phone, mailer }) => ok(phone.post('/api/auth/sign-in-method/email-link/confirm', { code: mailCode(mailer) })), ({ phone }) => ok(phone.post('/api/auth/sign-in-method/email-link/start', { currentPassword: PASSWORD }))],
    ['a password instead of email links', ({ phone }) => ok(phone.post('/api/auth/sign-in-method/password', { newPassword: NEW_PASSWORD })), ({ s }) => passwordless(s)],
    ['passwords switched off for the school', ({ s, mailer }) => ok(s.admin.put('/api/admin/sign-in-policy', { passwordsOff: true, code: mailCode(mailer) })), ({ s }) => ok(s.admin.post('/api/admin/sign-in-policy/code'))],
    ['an invite that is accepted', ({ mailer }) => ok(new Client(env).post('/api/auth/invite/accept', { token: mailToken(mailer), method: 'password', password: NEW_PASSWORD })), ({ s }) => ok(s.admin.post(`${user(s)}/invite`))],
    ['the first sign-in of an invited account through the sign-in server', async () => finishProviderSignIn(env.deps, sso, { sub: 'sso-1', email: 'ayse@school.example' }), ({ s }) => setAyse(s, { passwordHash: '' })],
    ['a passkey removed in Profile', ({ phone }) => ok(phone.del('/api/auth/passkeys/key-1')), ({ s }) => passkey(s)],
    ['passkeys removed by the administrator', ({ s }) => ok(s.admin.post(`${user(s)}/passkeys/remove`)), ({ s }) => passkey(s)],
    ['deactivated and activated again', async ({ s }) => {
      await ok(s.admin.post(`${user(s)}/deactivate`));
      await ok(s.admin.post(`${user(s)}/reactivate`));
    }],
  ];
  it.each(paths)('%s', async (_name, recover, before) => {
    const mailer = new FakeMailer();
    const { s, phone } = await setup(SMTP, mailer);
    await ok(s.admin.patch(`/api/admin/users/${s.adminUser.id}`, { email: 'root@school.example' }));
    await ok(s.admin.patch(`/api/admin/users/${s.mehmet.id}`, { email: 'mehmet@school.example' }));
    await ok(s.admin.patch(user(s), { email: 'ayse@school.example' }));
    const x = { s, phone, mailer };
    await before?.(x);
    // Another teacher's yes at the same moment is not touched.
    await ok(s.teacherB.post('/api/auth/pin', { currentPassword: PASSWORD, pin: PIN }));
    const others = await screen();
    await ok(approve(s.teacherB, others));
    const sc = await screen();
    await ok(approve(phone, sc));
    await recover(x);
    // Whatever became of the phone's own session: the yes itself is spent.
    expect(rows().find((r) => r.id === sc.requestId)!.status).toBe('used');
    expect(reason(await collect(sc))).toBe('PHONE_SIGN_IN_INVALID');
    expect(env.db.select().from(sessions).where(eq(sessions.authMethod, 'phone')).all()).toHaveLength(0);
    if (_name !== 'passwords switched off for the school') expect((await collect(others)).body.status).toBe('signed_in');
  });
});

describe('after the yes: did the screen sign in, and "Not my screen"', () => {
  it('the phone sees it wait, sign in and be signed out, and ends exactly that session', async () => {
    const { s, phone } = await setup();
    const kept = await screen();
    await ok(approve(phone, kept));
    await ok(collect(kept));
    const sc = await screen();
    await ok(approve(phone, sc));
    expect((await outcome(phone, sc)).body).toEqual({ outcome: 'waiting' });
    await ok(collect(sc));
    expect((await outcome(phone, sc)).body).toEqual({ outcome: 'signed_in' });
    expect((await undo(phone, sc)).body).toEqual({ outcome: 'signed_out' });
    expect((await sc.c.get('/api/auth/me')).status).toBe(401);
    // Every other session of the account, also the one made the same way, stays.
    for (const c of [phone, kept.c, s.teacherA]) expect((await c.get('/api/auth/me')).status).toBe(200);
    expect((await undo(phone, sc)).body).toEqual({ outcome: 'signed_out' });
    expect(audits('auth.phone_undo').map((a) => JSON.parse(a.afterJson!))).toEqual([{ browser: 'chrome', os: 'windows', by: 'phone', signedIn: true }]);
  });

  it('before the screen has collected, it takes the yes back', async () => {
    const { phone } = await setup();
    const sc = await screen();
    await ok(approve(phone, sc));
    expect((await undo(phone, sc)).body).toEqual({ outcome: 'not_signed_in' });
    expect(reason(await collect(sc))).toBe('PHONE_SIGN_IN_INVALID');
    expect(audits('auth.phone_undo').map((a) => JSON.parse(a.afterJson!).signedIn)).toEqual([false]);
  });

  it('is no way to learn about or end a session for anybody else: another device of the same person, another teacher, the screen, a pupil, an unanswered code', async () => {
    const { s, phone } = await setup();
    const sc = await screen();
    const open = await screen();
    await ok(approve(phone, sc));
    await ok(collect(sc));
    const unknown = JSON.stringify((await outcome(phone, { token: 'x'.repeat(22) })).body);
    for (const c of [s.teacherA, s.teacherB, sc.c]) for (const r of [await outcome(c, sc), await undo(c, sc)]) expect([r.status, JSON.stringify(r.body)]).toEqual([401, unknown]);
    for (const r of [await outcome(phone, open), await undo(phone, open)]) expect([r.status, JSON.stringify(r.body)]).toEqual([401, unknown]);
    for (const r of [await outcome(new Client(env), sc), await undo(new Client(env), sc)]) expect(r.status).toBe(401);
    expect((await undo(s.admin, sc)).status).toBe(403);
    expect((await sc.c.get('/api/auth/me')).status).toBe(200);
    expect((await collect(open)).body).toEqual({ status: 'waiting' });
  });
});

describe('the rechecks in the transaction of the yes', () => {
  /**
   * Runs `change` when the slow check of the PIN or password is over and the yes is about to be written. The
   * PIN has its own rechecks before that, the password has none, so both ways are tried.
   */
  async function during(proof: 'pin' | 'password', change: (s: School, phoneSession: string) => void) {
    const { s, phone } = await setup();
    if (proof === 'password') setAyse(s, { pinHash: null });
    const own = env.db.select().from(sessions).where(eq(sessions.deviceBrowser, 'safari')).get()!.id;
    const sc = await screen();
    const sqlite = env.db.$client;
    let done = false;
    const once = () => {
      if (done) return;
      done = true;
      change(s, own);
    };
    if (proof === 'password') afterPassword.run = once;
    else {
      // The PIN is unlocked in a transaction of its own; the next look at the clock is the one of the yes.
      const at = env.clock.t;
      const unlocked = () => (sqlite.prepare('select pin_unlocked_until u from sessions where id = ?').get(own) as { u: number | null }).u !== null;
      Object.defineProperty(env.clock, 't', {
        configurable: true,
        get() {
          if (!done && !sqlite.inTransaction && unlocked()) once();
          return at;
        },
      });
    }
    const answer = await approve(phone, sc, proof === 'pin' ? { pin: PIN } : { currentPassword: PASSWORD });
    expect(done, 'the change happened in between').toBe(true);
    expect(rows().find((r) => r.id === sc.requestId)!.status).toBe('pending');
    return answer;
  }
  const cases: Array<[string, number, string | undefined, (s: School, own: string) => void]> = [
    ['the phone’s session ended', 401, undefined, (_s, own) => env.db.update(sessions).set({ revokedAt: 1 }).where(eq(sessions.id, own)).run()],
    ['the account was deactivated', 401, undefined, (s) => setAyse(s, { disabledAt: 1 })],
    ['the account is an administrator’s now', 401, undefined, (s) => setAyse(s, { role: 'admin' })],
    ['the account must change its password', 401, undefined, (s) => setAyse(s, { mustChangePassword: true })],
    ['the PIN was changed', 409, 'ACCOUNT_CHANGED', (s) => setAyse(s, { pinHash: 'another-hash' })],
    ['the password was changed', 409, 'ACCOUNT_CHANGED', (s) => setAyse(s, { passwordHash: 'another-hash' })],
    ['the phone went into classroom mode', 403, 'PHONE_IN_CLASSROOM_MODE', (_s, own) => env.db.update(sessions).set({ classroomMode: true }).where(eq(sessions.id, own)).run()],
    ['the account’s limit was reached', 429, undefined, (s) => {
      for (let i = 0; i < PHONE_APPROVALS_PER_ACCOUNT; i++) env.db.insert(phoneSignIns).values({ id: `r${i}`, approveHash: `a${i}`, screenHash: `s${i}`, code: `-${i}`, addressHash: 'x', status: 'used', approvedBy: s.ayse.id, approverSessionId: 'x', approvedAt: Date.UTC(2026, 10, 9, 7), createdAt: 1, expiresAt: 1 }).run();
    }],
    ['the school switched it off', 404, undefined, () => void env.db.$client.prepare('update school_settings set phone_sign_in = 0').run()],
  ];
  for (const proof of ['pin', 'password'] as const)
    it.each(cases)(`with the ${proof}: %s`, async (_name, status, why, change) => {
      const r = await during(proof, change);
      expect([r.status, reason(r)]).toEqual([status, why]);
    });
});

describe('addresses', () => {
  it('counts an IPv6 address as its /64 and leaves IPv4 alone, however it is written', () => {
    const same = ['2001:db8:1:2:3:4:5:6', '2001:DB8:1:2::9', '2001:0db8:0001:0002:ffff::', '2001:db8:1:2::192.0.2.7', '2001:db8:1:2::1%eth0'];
    expect(new Set(same.map(addressKey))).toEqual(new Set(['2001:db8:1:2::/64']));
    expect(addressKey('2001:db8:1:3::1')).toBe('2001:db8:1:3::/64');
    expect(addressKey('2001:db8::1')).toBe('2001:db8:0:0::/64');
    // A dual-stack socket reports IPv4 like this: never one group for the whole of IPv4.
    expect(['::ffff:192.0.2.1', '::ffff:c000:201', '192.0.2.1'].map(addressKey)).toEqual(['192.0.2.1', '192.0.2.1', '192.0.2.1']);
    expect(addressKey('::ffff:192.0.2.2')).toBe('192.0.2.2');
    expect(['::1', '::', 'unknown', 'system', ''].map(addressKey)).toEqual(['0:0:0:0::/64', '0:0:0:0::/64', 'unknown', 'system', '']);
  });

  it('one phone cannot use up the school’s open requests, by new browsers or new IPv6 addresses; other addresses go on', async () => {
    await setup();
    for (let i = 0; i < PHONE_MAX_OPEN_PER_ADDRESS + 5; i++) {
      const c = new Client(env);
      c.ip = `2001:db8:1:2::${(i + 1).toString(16)}`;
      expect((await c.post('/api/auth/phone/start')).status).toBe(i < PHONE_MAX_OPEN_PER_ADDRESS ? 200 : 429);
    }
    expect(rows()).toHaveLength(PHONE_MAX_OPEN_PER_ADDRESS);
    // No address is kept, only a keyed hash of its group.
    expect(JSON.stringify(rows())).not.toContain('2001');
    for (const ip of ['2001:db8:1:3::1', '192.0.2.8']) {
      const c = new Client(env);
      c.ip = ip;
      expect((await c.post('/api/auth/phone/start')).status).toBe(200);
    }
  });

  it('forty boards behind one address work at the same time, each polling for the whole two minutes', async () => {
    const { phone } = await setup();
    const boards: Screen[] = [];
    for (let i = 0; i < PHONE_MAX_OPEN_PER_ADDRESS; i++) boards.push(await screen());
    for (const b of boards) expect((await collect(b)).body).toEqual({ status: 'waiting' });
    await ok(approve(phone, boards[39]!));
    expect((await collect(boards[39]!)).body.status).toBe('signed_in');
    // Thirty polls a minute from each of them stay below the limit, and each may show three codes in 15 minutes.
    expect(PHONE_POLLS_PER_ADDRESS).toBeGreaterThanOrEqual(PHONE_MAX_OPEN_PER_ADDRESS * 30);
    expect(PHONE_STARTS_PER_ADDRESS).toBeGreaterThanOrEqual(PHONE_MAX_OPEN_PER_ADDRESS * 3);
    expect(PHONE_MAX_OPEN).toBeGreaterThanOrEqual(5 * PHONE_MAX_OPEN_PER_ADDRESS);
  });
});
