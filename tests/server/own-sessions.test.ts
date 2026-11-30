/**
 * S39 (D-227): a person's own signed-in sessions in Profile (ACC-4: only their own; ACC-9: who ended
 * what is recorded; PIN-1: behind the PIN gate like the rest of Profile). The list describes each
 * session coarsely (browser and system family from the User-Agent when it was made), marks the
 * current one and never carries a cookie value, a hash, an IP address or the User-Agent; "Sign out"
 * ends one other session and "Sign out everywhere else" all of them but this one; AI tool tokens are
 * left alone. Fictional people only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { mcpTokens, sessions } from '../../src/server/db/schema.ts';
import { describeDevice } from '../../src/server/lib/device.ts';
import { SESSION_IDLE_MS } from '../../src/server/lib/http.ts';
import { Client, FakeMailer, makeEnv, type TestEnv } from '../helpers.ts';
import { makeToken, PASSWORD, setAi } from '../mcp-helpers.ts';
import { buildSchool, ok } from '../school-fixture.ts';

let env: TestEnv;
afterEach(async () => {
  await env?.app.close();
  env = undefined as never;
});

const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0';
const EDGE_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0';
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';

const reason = (r: { body: any }) => r.body?.error?.details?.reason;
const audits = (action: string) => (env.db.$client.prepare('select count(*) n from audit_events where action = ?').get(action) as { n: number }).n;
const list = async (c: Client) => (await ok(c.get('/api/auth/sessions'))).sessions as Array<Record<string, any>>;
/** "Sign out everywhere else", as the page sends it: with the id of the session the list showed as this device. */
const endOthers = async (c: Client) => c.post('/api/auth/sessions/end-others', { currentSessionId: (await list(c)).find((x) => x.current)!.id });
async function signedIn(login: string, userAgent?: string) {
  const c = new Client(env);
  c.userAgent = userAgent;
  await c.login(login);
  return c;
}
async function school() {
  env = await makeEnv();
  return buildSchool(env);
}

describe('the coarse device description (D-227)', () => {
  it('names a browser and a system family, nothing finer', () => {
    expect(describeDevice(CHROME_WIN)).toEqual({ browser: 'chrome', os: 'windows' });
    expect(describeDevice(SAFARI_IPHONE)).toEqual({ browser: 'safari', os: 'ios' });
    expect(describeDevice(FIREFOX_LINUX)).toEqual({ browser: 'firefox', os: 'linux' });
    expect(describeDevice(EDGE_MAC)).toEqual({ browser: 'edge', os: 'macos' });
    expect(describeDevice(CHROME_ANDROID)).toEqual({ browser: 'chrome', os: 'android' });
    // A headless Chrome names itself in one word, and it is still Chrome, not Safari.
    expect(describeDevice('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/130.0.0.0 Safari/537.36')).toEqual({ browser: 'chrome', os: 'linux' });
    expect(describeDevice('curl/8.0')).toEqual({ browser: 'other', os: 'other' });
    expect(describeDevice('')).toEqual({ browser: null, os: null });
    expect(describeDevice(null)).toEqual({ browser: null, os: null });
  });
});

describe('GET /api/auth/sessions (ACC-4)', () => {
  it("lists the person's own live sessions, this one first and marked, described coarsely", async () => {
    const s = await school();
    const phone = await signedIn('ayse.teacher', SAFARI_IPHONE);
    env.clock.advance(60 * 60_000);
    const laptop = await signedIn('ayse.teacher', CHROME_WIN);
    // The fixture's own browser (teacherA) is the third.
    const mine = await list(laptop);
    expect(mine).toHaveLength(3);
    expect(mine[0]).toMatchObject({ current: true, browser: 'chrome', os: 'windows', method: 'password' });
    expect(mine.filter((x) => x.current)).toHaveLength(1);
    const iphone = mine.find((x) => x.browser === 'safari')!;
    expect(iphone).toMatchObject({ current: false, os: 'ios' });
    expect(iphone.createdAt).toBeLessThan(mine[0]!.createdAt);
    // Seen from the phone, the phone is the current one.
    expect((await list(phone))[0]).toMatchObject({ current: true, browser: 'safari' });
    // Somebody else's sessions are never in it.
    const theirs = await list(s.teacherB);
    expect(theirs).toHaveLength(1);
    expect(theirs[0]!.id).not.toBe(mine[0]!.id);
  });

  it('carries no token, hash, address or User-Agent: an allow-list of fields, and nothing stored beyond the families', async () => {
    await school();
    const c = await signedIn('ayse.teacher', CHROME_WIN);
    c.ip = '203.0.113.7';
    const r = await c.get('/api/auth/sessions');
    expect(r.status).toBe(200);
    for (const row of r.body.sessions) expect(Object.keys(row).sort()).toEqual(['browser', 'classroomScreen', 'createdAt', 'current', 'id', 'lastSeenAt', 'method', 'os']);
    const text = JSON.stringify(r.body);
    for (const stored of env.db.select().from(sessions).all()) {
      expect(text).not.toContain(stored.tokenHash);
      // The header is described, never kept: no column holds it or an address.
      expect(JSON.stringify(stored)).not.toMatch(/Mozilla|203\.0\.113/u);
    }
    expect(text).not.toMatch(/Mozilla|203\.0\.113|token/iu);
  });

  it('leaves out ended and idle sessions, and a session from before devices were recorded reads as unknown', async () => {
    const s = await school();
    const current = await signedIn('ayse.teacher', FIREFOX_LINUX);
    const ended = await signedIn('ayse.teacher', CHROME_WIN);
    await ok(ended.post('/api/auth/logout'));
    const idle = await signedIn('ayse.teacher', SAFARI_IPHONE);
    const live = () => env.db.select().from(sessions).where(and(eq(sessions.userId, s.ayse.id), eq(sessions.kind, 'user'))).all();
    const idleRow = live().find((x) => x.deviceBrowser === 'safari')!;
    env.db
      .update(sessions)
      .set({ lastSeenAt: env.clock.now() - SESSION_IDLE_MS - 1 })
      .where(eq(sessions.id, idleRow.id))
      .run();
    void idle;
    const shown = await list(current);
    // The current browser and the fixture's own one (no User-Agent worth naming): not the ended, not the idle.
    expect(shown).toHaveLength(2);
    expect(shown.map((x) => x.id)).not.toContain(idleRow.id);
    expect(shown.some((x) => x.browser === 'chrome')).toBe(false);
    // Make the fixture's session look like one from before this feature.
    const fixture = shown.find((x) => !x.current)!;
    env.db.update(sessions).set({ deviceBrowser: null, deviceOs: null }).where(eq(sessions.id, fixture.id)).run();
    expect((await list(current)).find((x) => x.id === fixture.id)).toMatchObject({ browser: null, os: null });
  });

  it('needs a signed-in person, and is behind the PIN gate in classroom mode (PIN-1)', async () => {
    await school();
    expect((await new Client(env).get('/api/auth/sessions')).status).toBe(401);
    const c = await signedIn('ayse.teacher');
    await ok(c.post('/api/auth/pin', { currentPassword: PASSWORD, pin: '2468' }));
    await ok(c.post('/api/classroom/enter'));
    const locked = await c.get('/api/auth/sessions');
    expect(locked.status).toBe(423);
    expect(locked.body.error.code).toBe('PIN_REQUIRED');
    expect((await c.post('/api/auth/sessions/end-others', { currentSessionId: 'x' })).status).toBe(423);
    await ok(c.post('/api/auth/pin/unlock', { pin: '2468' }));
    expect((await c.get('/api/auth/sessions')).status).toBe(200);
  });
});

describe('DELETE /api/auth/sessions/:id (ACC-4, ACC-9)', () => {
  it('signs one other session out, audited, and refuses the current one', async () => {
    const s = await school();
    const phone = await signedIn('ayse.teacher', SAFARI_IPHONE);
    const laptop = await signedIn('ayse.teacher', CHROME_WIN);
    const phoneId = (await list(laptop)).find((x) => x.browser === 'safari')!.id as string;
    const currentId = (await list(laptop))[0]!.id as string;

    expect(reason(await laptop.del(`/api/auth/sessions/${currentId}`))).toBe('CURRENT_SESSION');
    expect((await phone.get('/api/auth/me')).status).toBe(200);

    await ok(laptop.del(`/api/auth/sessions/${phoneId}`));
    expect((await phone.get('/api/auth/me')).status).toBe(401);
    expect((await laptop.get('/api/auth/me')).status).toBe(200);
    expect(await list(laptop)).toHaveLength(2); // the laptop and the fixture's own browser
    // The same session twice, and one that does not exist.
    expect((await laptop.del(`/api/auth/sessions/${phoneId}`)).status).toBe(404);
    expect((await laptop.del('/api/auth/sessions/does-not-exist')).status).toBe(404);

    expect(audits('auth.session_end')).toBe(1);
    const a = env.db.$client.prepare("select actor_id, before_json b from audit_events where action = 'auth.session_end'").get() as { actor_id: string; b: string };
    expect(a.actor_id).toBe(s.ayse.id);
    expect(JSON.parse(a.b)).toMatchObject({ browser: 'safari', os: 'ios' });
    expect(a.b).not.toContain(phoneId);
  });

  it("never ends somebody else's session, not even an administrator's call", async () => {
    const s = await school();
    const mehmetId = (await list(s.teacherB))[0]!.id as string;
    expect((await s.teacherA.del(`/api/auth/sessions/${mehmetId}`)).status).toBe(404);
    expect((await s.teacherB.get('/api/auth/me')).status).toBe(200);
    expect((await s.admin.del(`/api/auth/sessions/${mehmetId}`)).status).toBe(404);
    expect(audits('auth.session_end')).toBe(0);
  });
});

describe('POST /api/auth/sessions/end-others (ACC-9)', () => {
  it("signs every other session of the person out, keeps this one and everybody else's, audited with a count", async () => {
    const s = await school();
    const phone = await signedIn('ayse.teacher', SAFARI_IPHONE);
    const laptop = await signedIn('ayse.teacher', CHROME_WIN);
    const r = await ok(endOthers(laptop));
    expect(r).toEqual({ ended: 2 });
    expect((await phone.get('/api/auth/me')).status).toBe(401);
    expect((await s.teacherA.get('/api/auth/me')).status).toBe(401);
    expect((await laptop.get('/api/auth/me')).status).toBe(200);
    expect(await list(laptop)).toHaveLength(1);
    // Another person's sessions are untouched.
    expect((await s.teacherB.get('/api/auth/me')).status).toBe(200);
    expect((await s.admin.get('/api/auth/me')).status).toBe(200);
    expect(audits('auth.sessions_end_others')).toBe(1);
    const a = env.db.$client.prepare("select after_json a from audit_events where action = 'auth.sessions_end_others'").get() as { a: string };
    expect(JSON.parse(a.a)).toEqual({ count: 2 });
    // Nothing left to end: no empty audit row.
    expect(await ok(endOthers(laptop))).toEqual({ ended: 0 });
    expect(audits('auth.sessions_end_others')).toBe(1);
  });

  it('is bound to the session the person was shown: a cookie of another session ends nothing (S39 review)', async () => {
    const s = await school();
    const phone = await signedIn('ayse.teacher', SAFARI_IPHONE);
    const laptop = await signedIn('ayse.teacher', CHROME_WIN);
    const shown = (await list(laptop)).find((x) => x.current)!.id as string;
    // The same browser then signs in as somebody else (another tab): the old dialog still holds the first id.
    const other = await signedIn('mehmet.teacher', FIREFOX_LINUX);
    const old = await other.post('/api/auth/sessions/end-others', { currentSessionId: shown });
    expect(old.status).toBe(409);
    expect(reason(old)).toBe('WRONG_SESSION');
    expect(await list(other)).toHaveLength(2);
    expect((await s.teacherB.get('/api/auth/me')).status).toBe(200);
    expect((await phone.get('/api/auth/me')).status).toBe(200);
    expect(audits('auth.sessions_end_others')).toBe(0);
    // No id, or the id of a session that is not this request's: refused; the right id works.
    expect((await laptop.post('/api/auth/sessions/end-others', {})).status).toBe(400);
    expect(reason(await laptop.post('/api/auth/sessions/end-others', { currentSessionId: 'nope' }))).toBe('WRONG_SESSION');
    expect((await ok(laptop.post('/api/auth/sessions/end-others', { currentSessionId: shown }))).ended).toBe(2);
  });

  it('counts, ends and audits the same rows: an expired session that was never revoked is not "ended" (S39 review)', async () => {
    const s = await school();
    const old = await signedIn('ayse.teacher', SAFARI_IPHONE);
    const laptop = await signedIn('ayse.teacher', CHROME_WIN);
    const oldRow = env.db.select().from(sessions).where(and(eq(sessions.userId, s.ayse.id), eq(sessions.deviceBrowser, 'safari'))).get()!;
    env.db.update(sessions).set({ expiresAt: env.clock.now() - 1 }).where(eq(sessions.id, oldRow.id)).run();
    void old;
    const r = await ok(endOthers(laptop));
    expect(r.ended).toBe(1); // only the fixture's own browser is live
    expect(env.db.select().from(sessions).where(eq(sessions.id, oldRow.id)).get()!.revokedAt).toBeNull();
    const a = env.db.$client.prepare("select after_json a from audit_events where action = 'auth.sessions_end_others'").get() as { a: string };
    expect(JSON.parse(a.a)).toEqual({ count: 1 });
  });

  it('a session made without a User-Agent is stored as "a browser, system unknown", not as older than S39 (S39 review)', async () => {
    await school();
    const c = new Client(env);
    expect((await c.req('POST', '/api/auth/login', { login: 'ayse.teacher', password: PASSWORD }, { 'user-agent': '' })).status).toBe(200);
    const mine = (await list(c)).find((x) => x.current)!;
    expect(mine).toMatchObject({ browser: 'other', os: null });
    // A real header never gives a null system, so the pair cannot be mistaken for an older session (null, null).
    expect(describeDevice('curl/8.0').os).not.toBeNull();
  });

  it("leaves the person's AI tool tokens alone (a different list, D-227)", async () => {
    const s = await school();
    try {
      await setAi(s.admin, { mcpEnabled: true });
      const token = await makeToken(s.teacherA, { scopes: ['classes:read'] });
      const laptop = await signedIn('ayse.teacher', CHROME_WIN);
      await ok(endOthers(laptop));
      expect(env.db.select().from(mcpTokens).where(eq(mcpTokens.id, token.id)).get()!.revokedAt).toBeNull();
      expect(audits('mcp_token.revoke_all')).toBe(0);
    } finally {
      await setAi(s.admin, { mcpEnabled: false });
    }
  });
});

describe('every way of signing in records the device (D-227)', () => {
  it('an email-link code sign-in stores the browser and system family, so a new path cannot silently store none', async () => {
    const mailer = new FakeMailer();
    env = await makeEnv({ SMTP_HOST: 'smtp.example.test', smtpEnabled: true, SMTP_FROM: 'noreply@example.test' }, { mailer });
    const s = await buildSchool(env);
    for (const [id, email] of [[s.adminUser.id, 'root@school.example'], [s.ayse.id, 'ayse@school.example'], [s.mehmet.id, 'mehmet@school.example']] as const) await ok(s.admin.patch(`/api/admin/users/${id}`, { email }));
    await ok(s.admin.post('/api/admin/sign-in-policy/code'));
    const code = (text: string) => /\n(\d{6})\n/u.exec(text)![1]!;
    await ok(s.admin.put('/api/admin/sign-in-policy', { passwordsOff: true, code: code(mailer.sent.at(-1)!.text) }));
    const c = new Client(env);
    c.userAgent = FIREFOX_LINUX;
    const asked = await ok(c.post('/api/auth/email-link/request', { email: 'ayse@school.example' }));
    await ok(c.post('/api/auth/email-link/code', { requestId: asked.requestId, code: code(mailer.sent.at(-1)!.text) }));
    expect((await list(c))[0]).toMatchObject({ current: true, method: 'email_link', browser: 'firefox', os: 'linux' });
  });
});
