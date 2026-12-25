/**
 * S33 (D-210): passkeys (ACC-2, ACC-3). A signed-in account adds a passkey after re-authentication and
 * signs in with it without a username, password or email. The authenticator here is a small software
 * one (a P-256 key, CBOR by hand), so the real WebAuthn checks of the server library run. Fictional
 * people only.
 */
import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { passkeys, phoneSignIns, sessions, users } from '../../src/server/db/schema.ts';
import { NEVER_EXPORTED } from '../../src/server/modules/maintenance/exports.ts';
import { PASSKEY_REG_COOKIE, PASSKEY_SIGNIN_COOKIE, PASSKEYS_PER_ACCOUNT } from '../../src/server/modules/auth/passkeys.ts';
import { Client, FakeMailer, makeEnv, TEST_ORIGIN, type TestEnv } from '../helpers.ts';
import { buildSchool, ok } from '../school-fixture.ts';

// A seam in the signature check: a test can act while a sign-in is "being verified" (the real library runs first).
const verifying = vi.hoisted(() => ({ after: null as null | (() => void), afterRegistration: null as null | (() => void | Promise<void>) }));
vi.mock('@simplewebauthn/server', async (importOriginal) => {
  const real = await importOriginal<typeof import('@simplewebauthn/server')>();
  return {
    ...real,
    verifyAuthenticationResponse: async (...args: Parameters<typeof real.verifyAuthenticationResponse>) => {
      const result = await real.verifyAuthenticationResponse(...args);
      verifying.after?.();
      return result;
    },
    verifyRegistrationResponse: async (...args: Parameters<typeof real.verifyRegistrationResponse>) => {
      const result = await real.verifyRegistrationResponse(...args);
      await verifying.afterRegistration?.();
      return result;
    },
  };
});

let env: TestEnv;
afterEach(async () => {
  verifying.after = null;
  verifying.afterRegistration = null;
  await env.app.close();
});

const SMTP = { SMTP_HOST: 'smtp.example.test', smtpEnabled: true, SMTP_FROM: 'noreply@example.test' };
const PASSWORD = 'correct-horse-battery';
const codeFrom = (text: string) => /\n(\d{6})\n/u.exec(text)![1]!;
const count = (sql: string, ...args: unknown[]) => (env.db.$client.prepare(sql).get(...args) as { n: number }).n;
const audits = (action: string) => count('select count(*) n from audit_events where action = ?', action);
const reason = (r: { body: any }) => r.body?.error?.details?.reason;
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const sha256 = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest();

// ---------------------------------------------------------------- a minimal CBOR encoder (what an authenticator writes)
function head(major: number, n: number): Buffer {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  return Buffer.from([(major << 5) | 25, n >> 8, n & 0xff]);
}
function cbor(v: unknown): Buffer {
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  if (typeof v === 'string') return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]);
  if (v instanceof Map) return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]);
  throw new Error('unsupported');
}

/** A software authenticator with one discoverable ES256 credential. */
class Authenticator {
  readonly key = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  readonly credId = crypto.randomBytes(16);
  counter = 0;
  userHandle = '';
  get id() {
    return b64(this.credId);
  }
  private authData(flags: number, withCredential: boolean) {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.counter);
    const parts: Buffer[] = [sha256('localhost'), Buffer.from([flags]), counter];
    if (withCredential) {
      const jwk = this.key.publicKey.export({ format: 'jwk' });
      const cose = cbor(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x!, 'base64url')], [-3, Buffer.from(jwk.y!, 'base64url')]]));
      const len = Buffer.alloc(2);
      len.writeUInt16BE(this.credId.length);
      parts.push(Buffer.alloc(16), len, this.credId, cose);
    }
    return Buffer.concat(parts);
  }
  /** `navigator.credentials.create` */
  create(options: any, origin = TEST_ORIGIN, crossOrigin = false) {
    this.userHandle = options.user.id;
    const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin, crossOrigin }));
    // UP | UV | AT
    const attestationObject = cbor(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', this.authData(0x45, true)]]));
    return { id: this.id, rawId: this.id, type: 'public-key', response: { clientDataJSON: b64(clientDataJSON), attestationObject: b64(attestationObject), transports: ['internal'] }, clientExtensionResults: {}, authenticatorAttachment: 'platform' };
  }
  /** `navigator.credentials.get` */
  get(options: any, over: { origin?: string; userVerified?: boolean; breakSignature?: boolean; crossOrigin?: boolean } = {}) {
    const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin: over.origin ?? TEST_ORIGIN, crossOrigin: over.crossOrigin ?? false }));
    const authenticatorData = this.authData(over.userVerified === false ? 0x01 : 0x05, false);
    const signature = crypto.sign('sha256', Buffer.concat([authenticatorData, sha256(clientDataJSON)]), this.key.privateKey);
    if (over.breakSignature) signature[signature.length - 1]! ^= 0xff;
    return { id: this.id, rawId: this.id, type: 'public-key', response: { clientDataJSON: b64(clientDataJSON), authenticatorData: b64(authenticatorData), signature: b64(signature), userHandle: this.userHandle }, clientExtensionResults: {}, authenticatorAttachment: 'platform' };
  }
}

async function school(config: Record<string, unknown> = {}) {
  const mailer = new FakeMailer();
  env = await makeEnv({ ...SMTP, ...config }, { mailer });
  return { mailer, s: await buildSchool(env) };
}

/** A signed-in account adds a passkey (re-authentication with the password). */
async function addPasskey(c: Client, device = new Authenticator(), name = 'My phone') {
  const started = await ok(c.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }));
  const made = await ok(c.post('/api/auth/passkeys/register/finish', { response: device.create(started.options), name }));
  return { device, made, options: started.options };
}

/** Sign in on a fresh browser with the device's passkey. */
async function passkeySignIn(device: Authenticator, over: Parameters<Authenticator['get']>[1] = {}, userAgent?: string) {
  const c = new Client(env);
  c.userAgent = userAgent;
  const started = await ok(c.post('/api/auth/passkeys/signin/start'));
  const r = await c.post('/api/auth/passkeys/signin/finish', { response: device.get(started.options, over) });
  return { c, r, options: started.options };
}

describe('passkeys (S33, D-210)', () => {
  it('are offered on a named address and not on a bare IP address', async () => {
    await school();
    expect((await ok(new Client(env).get('/api/auth/password-reset'))).passkeysEnabled).toBe(true);
    await env.app.close();
    await school({ PUBLIC_ORIGIN: 'http://127.0.0.1:5173' });
    expect((await ok(new Client(env).get('/api/auth/password-reset'))).passkeysEnabled).toBe(false);
    expect(reason(await new Client(env).post('/api/auth/passkeys/signin/start'))).toBe('PASSKEY_NOT_AVAILABLE');
  });

  it('adding one ends a yes on the phone that no screen has collected (D-357), and nobody else’s', async () => {
    const { s } = await school();
    const now = env.clock.now();
    for (const u of [s.ayse, s.mehmet]) env.db.insert(phoneSignIns).values({ id: `yes-${u.id}`, approveHash: `a-${u.id}`, screenHash: `s-${u.id}`, code: u.id.slice(-4), addressHash: 'x', status: 'approved', approvedBy: u.id, approverSessionId: 'x', approvedAt: now, createdAt: now, expiresAt: now + 60_000 }).run();
    await addPasskey(s.teacherA);
    const status = (id: string) => env.db.select().from(phoneSignIns).where(eq(phoneSignIns.id, `yes-${id}`)).get()!.status;
    expect([status(s.ayse.id), status(s.mehmet.id)]).toEqual(['used', 'approved']);
  });
  it('adding one needs re-authentication and asks for a discoverable key with user verification; only the public key is stored', async () => {
    const { s } = await school();
    expect((await new Client(env).post('/api/auth/passkeys/register/start', {})).status).toBe(401);
    expect(reason(await s.teacherA.post('/api/auth/passkeys/register/start', {}))).toBe('WRONG_PASSWORD');
    expect(reason(await s.teacherA.post('/api/auth/passkeys/register/start', { currentPassword: 'not-the-password' }))).toBe('WRONG_PASSWORD');

    const { device, made, options } = await addPasskey(s.teacherA);
    expect(options).toMatchObject({ rp: { id: 'localhost', name: 'Class Compass' }, user: { name: 'ayse.teacher' }, attestation: 'none', authenticatorSelection: { residentKey: 'required', userVerification: 'required' } });
    expect(made).toMatchObject({ name: 'My phone', lastUsedAt: null });
    expect((await ok(s.teacherA.get('/api/auth/passkeys'))).passkeys).toEqual([made]);
    expect(s.teacherA.cookies.has(PASSKEY_REG_COOKIE)).toBe(false);
    expect(audits('auth.passkey_add')).toBe(1);
    const row = env.db.select().from(passkeys).where(eq(passkeys.id, made.id)).get()!;
    expect(row).toMatchObject({ userId: s.ayse.id, credentialId: device.id, counter: 0 });
    // What is stored is the public key: nothing of the private key, and nothing of it in any answer.
    const privateD = device.key.privateKey.export({ format: 'jwk' }).d!;
    expect(JSON.stringify(row)).not.toContain(privateD);
    const listed = (await ok(s.admin.get('/api/admin/users'))).users.find((u: any) => u.id === s.ayse.id);
    expect(listed.passkeys).toBe(1);
    expect(JSON.stringify(listed)).not.toContain(row.publicKey);
    expect(NEVER_EXPORTED).toContain('passkeys');

    // The options name the passkeys the account has, so a browser does not add the same one twice; the server refuses it too.
    const again = await ok(s.teacherA.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }));
    expect(again.options.excludeCredentials).toEqual([expect.objectContaining({ id: device.id })]);
    expect(reason(await s.teacherA.post('/api/auth/passkeys/register/finish', { response: device.create(again.options) }))).toBe('PASSKEY_EXISTS');
  });

  it('signs in without a username, password or email, for teachers and administrators', async () => {
    const { s } = await school();
    const { device } = await addPasskey(s.teacherA);
    const { c, r, options } = await passkeySignIn(device);
    expect(options).toMatchObject({ rpId: 'localhost', userVerification: 'required' });
    expect(options.allowCredentials ?? []).toEqual([]);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: s.ayse.id, role: 'teacher' });
    expect((await c.get('/api/auth/me')).status).toBe(200);
    expect(c.cookies.has(PASSKEY_SIGNIN_COOKIE)).toBe(false);
    expect((await ok(c.get('/api/auth/passkeys'))).passkeys[0].lastUsedAt).not.toBeNull();
    expect(count("select count(*) n from audit_events where action = 'auth.login' and after_json like '%passkey%'")).toBe(1);

    const boss = await addPasskey(s.admin, new Authenticator(), 'Office laptop');
    const asBoss = await passkeySignIn(boss.device);
    expect(asBoss.r.body).toMatchObject({ id: s.adminUser.id, role: 'admin' });
    expect((await asBoss.c.get('/api/admin/users')).status).toBe(200);
  });

  it('a passkey sign-in records the browser and system family of its session, never the header (S39, D-227)', async () => {
    const { s } = await school();
    const { device } = await addPasskey(s.teacherA);
    const { c, r } = await passkeySignIn(device, {}, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15');
    expect(r.status).toBe(200);
    const mine = (await ok(c.get('/api/auth/sessions'))).sessions;
    expect(mine[0]).toMatchObject({ current: true, method: 'passkey', browser: 'safari', os: 'macos' });
  });

  it('refuses a wrong site, a missing fingerprint check, a broken signature, an unknown key, a replay and a deactivated account, all with one answer', async () => {
    const { s } = await school();
    const { device } = await addPasskey(s.teacherA);
    for (const over of [{ origin: 'https://sareteacher.example.org' }, { userVerified: false }, { breakSignature: true }]) expect(reason((await passkeySignIn(device, over)).r), JSON.stringify(over)).toBe('PASSKEY_SIGNIN_FAILED');
    expect(reason((await passkeySignIn(new Authenticator())).r)).toBe('PASSKEY_SIGNIN_FAILED');

    // The answer to one browser's challenge does not work in another browser, and works once.
    const a = new Client(env);
    const first = await ok(a.post('/api/auth/passkeys/signin/start'));
    const answer = device.get(first.options);
    const b = new Client(env);
    await ok(b.post('/api/auth/passkeys/signin/start'));
    expect(reason(await b.post('/api/auth/passkeys/signin/finish', { response: answer }))).toBe('PASSKEY_SIGNIN_FAILED');
    expect(reason(await new Client(env).post('/api/auth/passkeys/signin/finish', { response: answer }))).toBe('PASSKEY_SIGNIN_FAILED');
    expect((await a.post('/api/auth/passkeys/signin/finish', { response: answer })).status).toBe(200);
    expect(reason(await a.post('/api/auth/passkeys/signin/finish', { response: answer }))).toBe('PASSKEY_SIGNIN_FAILED');
    // Five minutes are the limit.
    const slow = new Client(env);
    const late = await ok(slow.post('/api/auth/passkeys/signin/start'));
    env.clock.advance(6 * 60_000);
    expect(reason(await slow.post('/api/auth/passkeys/signin/finish', { response: device.get(late.options) }))).toBe('PASSKEY_SIGNIN_FAILED');

    // An authenticator that counts: a lower count than the last one is a copied key.
    device.counter = 7;
    expect((await passkeySignIn(device)).r.status).toBe(200);
    device.counter = 3;
    expect(reason((await passkeySignIn(device)).r)).toBe('PASSKEY_SIGNIN_FAILED');
    device.counter = 8;

    await ok(s.admin.post(`/api/admin/users/${s.ayse.id}/deactivate`));
    expect(reason((await passkeySignIn(device)).r)).toBe('PASSKEY_SIGNIN_FAILED');
  });

  it('serves passkey autofill (S44, D-232): the same start without a username, a challenge that outlasts the page sitting there, many starts, a tight limit on finishing', async () => {
    const { s } = await school();
    const { device } = await addPasskey(s.teacherA);
    // Conditional mediation uses the ordinary start: no credential list (so nothing about any account), user verification required.
    const c = new Client(env);
    const started = await ok(c.post('/api/auth/passkeys/signin/start'));
    expect(started.options.allowCredentials ?? []).toEqual([]);
    expect(started.options.userVerification).toBe('required');
    // The page waits for a choice in the field's dropdown: a choice made after almost five minutes still works (the page starts a new one every four).
    env.clock.advance(4 * 60_000 + 30_000);
    const r = await c.post('/api/auth/passkeys/signin/finish', { response: device.get(started.options) });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: s.ayse.id });

    // Every visit to the sign-in page starts one: a school behind one address does not run out...
    const many = new Client(env);
    for (let i = 0; i < 60; i++) expect((await many.post('/api/auth/passkeys/signin/start')).status).toBe(200);
    // ...while guessing at the answer stays limited to 30 in 15 minutes.
    const statuses: number[] = [];
    for (let i = 0; i < 32; i++) statuses.push((await new Client(env).post('/api/auth/passkeys/signin/finish', { response: { id: 'x' } })).status);
    expect(statuses.slice(0, 29)).toEqual(Array(29).fill(401)); // the sign-in above was the first of the 30
    expect(statuses.slice(29)).toEqual([429, 429, 429]);
  });

  it('a discoverable sign-in must name its owner: the user handle is required and has to be the registered owner (S44 review)', async () => {
    const { s } = await school();
    const { device } = await addPasskey(s.teacherA);
    const handle = device.userHandle;
    const other = Buffer.from(s.mehmet.id).toString('base64url');
    for (const bad of [undefined, '', other, 'not base64 !!']) {
      device.userHandle = bad as string;
      expect(reason((await passkeySignIn(device)).r), String(bad)).toBe('PASSKEY_SIGNIN_FAILED');
    }
    device.userHandle = handle;
    expect((await passkeySignIn(device)).r.status).toBe(200);
  });

  it('refuses a ceremony that ran inside a frame of another site (crossOrigin), separately from a wrong origin (S44 review)', async () => {
    const { s } = await school();
    const { device } = await addPasskey(s.teacherA);
    expect(reason((await passkeySignIn(device, { crossOrigin: true })).r)).toBe('PASSKEY_SIGNIN_FAILED');
    expect((await passkeySignIn(device)).r.status).toBe(200);
    const started = await ok(s.teacherA.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }));
    const second = new Authenticator();
    expect(reason(await s.teacherA.post('/api/auth/passkeys/register/finish', { response: second.create(started.options, TEST_ORIGIN, true) }))).toBe('PASSKEY_ADD_FAILED');
    expect(count('select count(*) n from passkeys')).toBe(1);
  });

  it('a challenge works once on the server, whatever the browser does with the cookie: a replay fails, a failed try is spent too (S44 review, D-232)', async () => {
    const { s } = await school();
    const { device } = await addPasskey(s.teacherA);
    // The exact same cookie and the exact same accepted proof, sent again (a zero-counter key would verify twice).
    const c = new Client(env);
    const started = await ok(c.post('/api/auth/passkeys/signin/start'));
    const cookie = c.cookies.get(PASSKEY_SIGNIN_COOKIE)!;
    const answer = device.get(started.options);
    expect((await c.post('/api/auth/passkeys/signin/finish', { response: answer })).status).toBe(200);
    const replay = new Client(env);
    replay.cookies.set(PASSKEY_SIGNIN_COOKIE, cookie);
    expect(reason(await replay.post('/api/auth/passkeys/signin/finish', { response: answer }))).toBe('PASSKEY_SIGNIN_FAILED');
    expect((await replay.get('/api/auth/me')).status).toBe(401);
    expect(count("select count(*) n from audit_events where action = 'auth.login' and after_json like '%passkey%'")).toBe(1);

    // One try: a wrong answer spends the challenge, the right one after it (same cookie put back) is refused.
    const d = new Client(env);
    const second = await ok(d.post('/api/auth/passkeys/signin/start'));
    const dCookie = d.cookies.get(PASSKEY_SIGNIN_COOKIE)!;
    expect(reason(await d.post('/api/auth/passkeys/signin/finish', { response: device.get(second.options, { breakSignature: true }) }))).toBe('PASSKEY_SIGNIN_FAILED');
    d.cookies.set(PASSKEY_SIGNIN_COOKIE, dCookie);
    expect(reason(await d.post('/api/auth/passkeys/signin/finish', { response: device.get(second.options) }))).toBe('PASSKEY_SIGNIN_FAILED');

    // A registration challenge too.
    const reg = await ok(s.teacherA.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }));
    const regCookie = s.teacherA.cookies.get(PASSKEY_REG_COOKIE)!;
    const phone = new Authenticator();
    await ok(s.teacherA.post('/api/auth/passkeys/register/finish', { response: phone.create(reg.options) }));
    s.teacherA.cookies.set(PASSKEY_REG_COOKIE, regCookie);
    expect(reason(await s.teacherA.post('/api/auth/passkeys/register/finish', { response: new Authenticator().create(reg.options) }))).toBe('PASSKEY_ADD_FAILED');
    expect(count('select count(*) n from passkeys')).toBe(2);
  });

  it('two finishes in flight with one cookie create one session, and one registration (S44 review, D-232)', async () => {
    const { s } = await school();
    const { device } = await addPasskey(s.teacherA);
    const one = new Client(env);
    const started = await ok(one.post('/api/auth/passkeys/signin/start'));
    const two = new Client(env);
    two.cookies.set(PASSKEY_SIGNIN_COOKIE, one.cookies.get(PASSKEY_SIGNIN_COOKIE)!);
    const answer = device.get(started.options);
    const before = count('select count(*) n from sessions where user_id = ?', s.ayse.id);
    const both = await Promise.all([one.post('/api/auth/passkeys/signin/finish', { response: answer }), two.post('/api/auth/passkeys/signin/finish', { response: answer })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 401]);
    expect(count('select count(*) n from sessions where user_id = ?', s.ayse.id)).toBe(before + 1);

    const reg = await ok(s.teacherB.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }));
    const twin = new Client(env);
    twin.cookies = new Map(s.teacherB.cookies);
    const results = await Promise.all([
      s.teacherB.post('/api/auth/passkeys/register/finish', { response: new Authenticator().create(reg.options) }),
      twin.post('/api/auth/passkeys/register/finish', { response: new Authenticator().create(reg.options) }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(count('select count(*) n from passkeys where user_id = ?', s.mehmet.id)).toBe(1);
  });

  it('keeps used-challenge markers only while the challenge could still be used (S44 review, D-232)', async () => {
    const { s } = await school();
    const { device } = await addPasskey(s.teacherA);
    const markers = () => count("select count(*) n from auth_attempts where key like 'passkey_challenge:%'");
    for (let i = 0; i < 3; i++) await passkeySignIn(device);
    expect(markers()).toBeGreaterThanOrEqual(3);
    env.clock.advance(6 * 60_000);
    await passkeySignIn(device);
    expect(markers()).toBe(1);
  });

  it('a passkey removed while its signature is being checked opens no session, and a counter that moved meanwhile is not overwritten (S44 review, D-232)', async () => {
    const { s } = await school();
    const { device, made } = await addPasskey(s.teacherA);
    const sessionsOf = () => count('select count(*) n from sessions where user_id = ?', s.ayse.id);
    const before = sessionsOf();
    const c = new Client(env);
    const started = await ok(c.post('/api/auth/passkeys/signin/start'));
    // An administrator removes the lost device's passkeys while the browser's answer is being verified.
    verifying.after = () => {
      env.db.delete(passkeys).where(eq(passkeys.id, made.id)).run();
    };
    expect(reason(await c.post('/api/auth/passkeys/signin/finish', { response: device.get(started.options) }))).toBe('PASSKEY_SIGNIN_FAILED');
    verifying.after = null;
    expect(sessionsOf()).toBe(before);
    expect((await c.get('/api/auth/me')).status).toBe(401);
    expect(count("select count(*) n from audit_events where action = 'auth.login' and after_json like '%passkey%'")).toBe(0);

    // Two answers for the same key, both counting past the stored value: the second finds the counter moved and gets nothing.
    const again = await addPasskey(s.teacherB, new Authenticator(), 'Counting key');
    env.db.update(passkeys).set({ counter: 3 }).where(eq(passkeys.id, again.made.id)).run();
    again.device.counter = 5;
    const x = new Client(env);
    const y = new Client(env);
    const xs = await ok(x.post('/api/auth/passkeys/signin/start'));
    const ys = await ok(y.post('/api/auth/passkeys/signin/start'));
    const answers = [again.device.get(xs.options), again.device.get(ys.options)];
    const both = await Promise.all([x.post('/api/auth/passkeys/signin/finish', { response: answers[0] }), y.post('/api/auth/passkeys/signin/finish', { response: answers[1] })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 401]);
    expect(env.db.select().from(passkeys).where(eq(passkeys.id, again.made.id)).get()!.counter).toBe(5);
  });

  it('a registration in flight does not survive lost-device recovery: the new key is refused and nothing is added (third pass, D-210)', async () => {
    const { s } = await school();
    await addPasskey(s.teacherA); // the lost device's key: recovery removes it and ends the sessions
    const started = await ok(s.teacherA.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }));
    const keysOf = () => count('select count(*) n from passkeys where user_id = ?', s.ayse.id);
    // The administrator's recovery lands while the browser's answer is being verified.
    verifying.afterRegistration = async () => {
      await ok(s.admin.post(`/api/admin/users/${s.ayse.id}/passkeys/remove`));
    };
    const r = await s.teacherA.post('/api/auth/passkeys/register/finish', { response: new Authenticator().create(started.options) });
    verifying.afterRegistration = null;
    expect(r.status).toBe(401);
    expect(keysOf()).toBe(0);
    expect(audits('auth.passkey_add')).toBe(1); // only the first, original key
  });

  it('recovery also voids a registration of an account that had no key yet, and a registration whose session ended opens nothing (third pass, D-210)', async () => {
    const { s } = await school();
    const started = await ok(s.teacherA.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }));
    // No key and so no session to end: only the pending registration is voided.
    await ok(s.admin.post(`/api/admin/users/${s.ayse.id}/passkeys/remove`));
    expect(reason(await s.teacherA.post('/api/auth/passkeys/register/finish', { response: new Authenticator().create(started.options) }))).toBe('PASSKEY_ADD_FAILED');
    expect(count('select count(*) n from passkeys where user_id = ?', s.ayse.id)).toBe(0);
    // A registration started after the recovery works.
    expect((await addPasskey(s.teacherA)).made.name).toBe('My phone');

    // The session that asked ends while the answer is verified (signed out elsewhere, deactivated, idle).
    const again = await ok(s.teacherB.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }));
    verifying.afterRegistration = () => {
      env.db.update(sessions).set({ revokedAt: env.clock.now() }).where(eq(sessions.userId, s.mehmet.id)).run();
    };
    expect((await s.teacherB.post('/api/auth/passkeys/register/finish', { response: new Authenticator().create(again.options) })).status).toBe(401);
    expect(count('select count(*) n from passkeys where user_id = ?', s.mehmet.id)).toBe(0);
  });

  it('a registration challenge belongs to the session that re-authenticated, not to any session of the account (third pass, D-210)', async () => {
    const { s } = await school();
    const started = await ok(s.teacherA.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }));
    const other = new Client(env);
    await other.login('ayse.teacher', PASSWORD); // the same person, another browser, no re-authentication here
    other.cookies.set(PASSKEY_REG_COOKIE, s.teacherA.cookies.get(PASSKEY_REG_COOKIE)!);
    expect(reason(await other.post('/api/auth/passkeys/register/finish', { response: new Authenticator().create(started.options) }))).toBe('PASSKEY_ADD_FAILED');
    expect(count('select count(*) n from passkeys')).toBe(0);
  });

  it('a malformed finish spends the challenge like any other try: one try per challenge, literally (third pass, D-232)', async () => {
    const { s } = await school();
    const { device } = await addPasskey(s.teacherA);
    const c = new Client(env);
    const started = await ok(c.post('/api/auth/passkeys/signin/start'));
    const cookie = c.cookies.get(PASSKEY_SIGNIN_COOKIE)!;
    expect(reason(await c.post('/api/auth/passkeys/signin/finish', { response: { type: 'public-key' } }))).toBe('PASSKEY_SIGNIN_FAILED'); // no credential id
    c.cookies.set(PASSKEY_SIGNIN_COOKIE, cookie);
    expect(reason(await c.post('/api/auth/passkeys/signin/finish', { response: device.get(started.options) }))).toBe('PASSKEY_SIGNIN_FAILED');
    expect((await c.get('/api/auth/me')).status).toBe(401);
  });

  it('a sign-in started in the background never replaces the challenge of a passkey being added, and the other way round (S44, D-232)', async () => {
    const { s } = await school();
    const device = new Authenticator();
    const reg = await ok(s.teacherA.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }));
    expect(s.teacherA.cookies.has(PASSKEY_REG_COOKIE)).toBe(true);
    // The same browser starts sign-ins (a sign-in tab with autofill, in the same browser) before the passkey is added.
    for (let i = 0; i < 3; i++) await ok(s.teacherA.post('/api/auth/passkeys/signin/start'));
    expect(s.teacherA.cookies.has(PASSKEY_SIGNIN_COOKIE)).toBe(true);
    const made = await ok(s.teacherA.post('/api/auth/passkeys/register/finish', { response: device.create(reg.options), name: 'My phone' }));
    expect(made.name).toBe('My phone');
    // And a registration started after a sign-in does not break that sign-in.
    const signin = await ok(s.teacherA.post('/api/auth/passkeys/signin/start'));
    await ok(s.teacherA.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }));
    expect((await s.teacherA.post('/api/auth/passkeys/signin/finish', { response: device.get(signin.options) })).status).toBe(200);
    // A challenge of one step is not accepted in the other, even when its answer is correct for the challenge inside it.
    const reg2 = await ok(s.teacherA.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }));
    const registrationValue = s.teacherA.cookies.get(PASSKEY_REG_COOKIE)!;
    const other = new Client(env);
    const started = await ok(other.post('/api/auth/passkeys/signin/start'));
    const signInValue = other.cookies.get(PASSKEY_SIGNIN_COOKIE)!;
    // The sign-in value under the registration cookie, with a new key's registration answer for exactly that challenge.
    s.teacherA.cookies.set(PASSKEY_REG_COOKIE, signInValue);
    const second = new Authenticator();
    expect(reason(await s.teacherA.post('/api/auth/passkeys/register/finish', { response: second.create({ ...started.options, user: reg2.options.user }) }))).toBe('PASSKEY_ADD_FAILED');
    expect(count('select count(*) n from passkeys where credential_id = ?', second.id)).toBe(0);
    // The registration value under the sign-in cookie, with the registered key's sign-in answer for exactly that challenge.
    const third = new Client(env);
    third.cookies.set(PASSKEY_SIGNIN_COOKIE, registrationValue);
    expect(reason(await third.post('/api/auth/passkeys/signin/finish', { response: device.get(reg2.options) }))).toBe('PASSKEY_SIGNIN_FAILED');
    // Control: each value under its own cookie works.
    s.teacherA.cookies.set(PASSKEY_REG_COOKIE, registrationValue);
    expect((await ok(s.teacherA.post('/api/auth/passkeys/register/finish', { response: second.create(reg2.options) }))).name).toMatch(/^Passkey /u);
    expect((await other.post('/api/auth/passkeys/signin/finish', { response: device.get(started.options) })).status).toBe(200);
  });

  it('starting a sign-in is limited, but far above the limit on finishing (S44, D-232)', async () => {
    await school();
    const c = new Client(env);
    for (let i = 0; i < 300; i++) expect((await c.post('/api/auth/passkeys/signin/start')).status, `start ${i + 1}`).toBe(200);
    expect((await c.post('/api/auth/passkeys/signin/start')).status).toBe(429);
  });

  it('a registration answer belongs to the account and the browser that asked', async () => {
    const { s } = await school();
    const device = new Authenticator();
    const forAyse = await ok(s.teacherA.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }));
    // Mehmet's browser has its own challenge: Ayşe's answer is not accepted there.
    await ok(s.teacherB.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }));
    expect(reason(await s.teacherB.post('/api/auth/passkeys/register/finish', { response: device.create(forAyse.options) }))).toBe('PASSKEY_ADD_FAILED');
    // A wrong site in the answer is refused.
    const fresh = await ok(s.teacherA.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }));
    expect(reason(await s.teacherA.post('/api/auth/passkeys/register/finish', { response: device.create(fresh.options, 'https://sareteacher.example.org') }))).toBe('PASSKEY_ADD_FAILED');
    expect(count('select count(*) n from passkeys')).toBe(0);
  });

  it('is removed by its owner or, for a lost device, by an administrator; an account holds a limited number', async () => {
    const { s } = await school();
    const { device, made } = await addPasskey(s.teacherA);
    const second = await addPasskey(s.teacherA, new Authenticator(), 'Tablet');
    // Nobody removes somebody else's passkey.
    expect((await s.teacherB.del(`/api/auth/passkeys/${made.id}`)).status).toBe(404);
    await ok(s.teacherA.del(`/api/auth/passkeys/${made.id}`));
    expect(audits('auth.passkey_remove')).toBe(1);
    expect(reason((await passkeySignIn(device)).r)).toBe('PASSKEY_SIGNIN_FAILED');
    expect((await passkeySignIn(second.device)).r.status).toBe(200);

    // A lost tablet: the administrator removes the passkeys, and the account's sessions end.
    expect((await s.teacherB.post(`/api/admin/users/${s.ayse.id}/passkeys/remove`)).status).toBe(403);
    const after = await ok(s.admin.post(`/api/admin/users/${s.ayse.id}/passkeys/remove`));
    expect(after.passkeys).toBe(0);
    expect(audits('auth.passkey_remove_admin')).toBe(1);
    expect((await s.teacherA.get('/api/auth/me')).status).toBe(401);
    expect(reason((await passkeySignIn(second.device)).r)).toBe('PASSKEY_SIGNIN_FAILED');

    for (let i = 0; i < PASSKEYS_PER_ACCOUNT; i++) await addPasskey(s.teacherB, new Authenticator(), `Device ${i + 1}`);
    expect(reason(await s.teacherB.post('/api/auth/passkeys/register/start', { currentPassword: PASSWORD }))).toBe('PASSKEY_LIMIT');
  });

  it('works while passwords are off (D-207), and a passkey sign-in counts as re-authentication', async () => {
    const { s, mailer } = await school();
    const admins = await addPasskey(s.admin);
    const teachers = await addPasskey(s.teacherA);
    for (const [id, email] of [[s.adminUser.id, 'root@school.example'], [s.ayse.id, 'ayse@school.example'], [s.mehmet.id, 'mehmet@school.example']] as const) await ok(s.admin.patch(`/api/admin/users/${id}`, { email }));
    await ok(s.admin.post('/api/admin/sign-in-policy/code'));
    await ok(s.admin.put('/api/admin/sign-in-policy', { passwordsOff: true, code: codeFrom(mailer.sent.at(-1)!.text) }));
    expect(env.db.select().from(users).all().every((u) => u.passwordHash === '')).toBe(true);

    expect((await passkeySignIn(admins.device)).r.body).toMatchObject({ role: 'admin', signInMethod: 'email_link', reauthFresh: true });
    const { c, r } = await passkeySignIn(teachers.device);
    expect(r.body).toMatchObject({ role: 'teacher', signInMethod: 'email_link', reauthFresh: true });
    // No password exists; the fresh passkey sign-in is the re-authentication for a new PIN and another passkey.
    expect((await c.post('/api/auth/pin', { pin: '2468' })).status).toBe(200);
    const started = await ok(c.post('/api/auth/passkeys/register/start', {}));
    await ok(c.post('/api/auth/passkeys/register/finish', { response: new Authenticator().create(started.options), name: 'Second device' }));
    env.clock.advance(16 * 60_000);
    expect(reason(await c.post('/api/auth/passkeys/register/start', {}))).toBe('REAUTH_REQUIRED');
  });

  it('a fresh passkey sign-in is the re-authentication for changing the own address (S35, D-214)', async () => {
    const { s, mailer } = await school();
    const teachers = await addPasskey(s.teacherA);
    for (const [id, email] of [[s.adminUser.id, 'root@school.example'], [s.ayse.id, 'ayse@school.example'], [s.mehmet.id, 'mehmet@school.example']] as const) await ok(s.admin.patch(`/api/admin/users/${id}`, { email }));
    await ok(s.admin.post('/api/admin/sign-in-policy/code'));
    await ok(s.admin.put('/api/admin/sign-in-policy', { passwordsOff: true, code: codeFrom(mailer.sent.at(-1)!.text) }));
    // The old password session is not fresh; a passkey sign-in a moment ago is.
    expect(reason(await s.teacherA.post('/api/auth/email/start', { email: 'ayse.new@school.example' }))).toBe('REAUTH_REQUIRED');
    const { c } = await passkeySignIn(teachers.device);
    await ok(c.post('/api/auth/email/start', { email: 'ayse.new@school.example' }));
    expect(mailer.sent.at(-1)!.to).toBe('ayse.new@school.example');
    await ok(c.post('/api/auth/email/confirm', { code: codeFrom(mailer.sent.at(-1)!.text) }));
    expect((await ok(c.get('/api/auth/email'))).email).toBe('ayse.new@school.example');
    expect(audits('auth.email_change')).toBe(1);
    // Fifteen minutes later the same session is not fresh any more.
    env.clock.advance(16 * 60_000);
    expect(reason(await c.post('/api/auth/email/start', { email: 'ayse.other@school.example' }))).toBe('REAUTH_REQUIRED');
  });

  it('is offered once right after an email sign-in, until the account has one or says "Don’t ask again"', async () => {
    const { s, mailer } = await school();
    await ok(s.admin.patch(`/api/admin/users/${s.ayse.id}`, { email: 'ayse@school.example' }));
    const OFFER = '/api/auth/passkeys/offer';
    expect((await new Client(env).get(OFFER)).status).toBe(401);
    // A password sign-in is not offered one: adding would ask for the password again, in Profile.
    expect(await ok(s.teacherA.get(OFFER))).toEqual({ offer: false });

    // The teacher moves to email links and signs in with a code: the offer appears, and adding needs nothing more.
    await ok(s.teacherA.post('/api/auth/sign-in-method/email-link/start', { currentPassword: PASSWORD }));
    await ok(s.teacherA.post('/api/auth/sign-in-method/email-link/confirm', { code: codeFrom(mailer.sent.at(-1)!.text) }));
    const signIn = async () => {
      const c = new Client(env);
      const asked = await ok(c.post('/api/auth/email-link/request', { email: 'ayse@school.example' }));
      await ok(c.post('/api/auth/email-link/code', { requestId: asked.requestId, code: codeFrom(mailer.sent.at(-1)!.text) }));
      return c;
    };
    const c = await signIn();
    expect(await ok(c.get(OFFER))).toEqual({ offer: true });
    // Fifteen minutes later the sign-in is no longer fresh, so nothing is offered.
    env.clock.advance(16 * 60_000);
    expect(await ok(c.get(OFFER))).toEqual({ offer: false });

    const again = await signIn();
    expect(await ok(again.get(OFFER))).toEqual({ offer: true });
    const started = await ok(again.post('/api/auth/passkeys/register/start', {}));
    await ok(again.post('/api/auth/passkeys/register/finish', { response: new Authenticator().create(started.options) }));
    expect(await ok(again.get(OFFER))).toEqual({ offer: false });

    // "Don't ask again" is for the account, on every device, also once it has no passkey any more.
    await ok(s.admin.patch(`/api/admin/users/${s.mehmet.id}`, { email: 'mehmet@school.example' }));
    await ok(s.teacherB.post('/api/auth/sign-in-method/email-link/start', { currentPassword: PASSWORD }));
    await ok(s.teacherB.post('/api/auth/sign-in-method/email-link/confirm', { code: codeFrom(mailer.sent.at(-1)!.text) }));
    const m = new Client(env);
    const asked = await ok(m.post('/api/auth/email-link/request', { email: 'mehmet@school.example' }));
    await ok(m.post('/api/auth/email-link/code', { requestId: asked.requestId, code: codeFrom(mailer.sent.at(-1)!.text) }));
    expect(await ok(m.get(OFFER))).toEqual({ offer: true });
    await ok(m.post(`${OFFER}/dismiss`));
    expect(await ok(m.get(OFFER))).toEqual({ offer: false });
    const other = new Client(env);
    const asked2 = await ok(other.post('/api/auth/email-link/request', { email: 'mehmet@school.example' }));
    await ok(other.post('/api/auth/email-link/code', { requestId: asked2.requestId, code: codeFrom(mailer.sent.at(-1)!.text) }));
    expect(await ok(other.get(OFFER))).toEqual({ offer: false });
  });
});

describe('a passkey when other accounts share its address (S48, D-283)', () => {
  const ADDRESS = 'ayse@school.example';
  /** Ayşe's teacher account has a passkey and a verified address; her office account is an email-link account with the same address. */
  async function twoAccounts(verified = true) {
    const { s, mailer } = await school();
    await ok(s.admin.patch(`/api/admin/users/${s.ayse.id}`, { email: ADDRESS }));
    env.db.update(users).set({ emailVerifiedAt: verified ? env.clock.now() : null }).where(eq(users.id, s.ayse.id)).run();
    const office = (await ok(s.admin.post('/api/admin/users', { login: 'ayse.office', displayName: 'Ayşe Office', role: 'admin', email: 'Ayse@School.example', setup: 'temporary_password' }))).user as { id: string };
    env.db.update(users).set({ signInMethod: 'email_link', passwordHash: '', mustChangePassword: false }).where(eq(users.id, office.id)).run();
    const { device } = await addPasskey(s.teacherA);
    mailer.sent.length = 0;
    return { s, mailer, office, device };
  }

  it('answers a choice that names no other account: the passkey account signs in at once, "another account" gets the address sign-in email (ACC-2, ACC-3, D-288)', async () => {
    const { s, mailer, office, device } = await twoAccounts();
    const { c, r } = await passkeySignIn(device);
    expect(r.status).toBe(200);
    // Only the passkey's own account is named; the others are "another account on this address".
    expect(r.body).toEqual({ choose: [{ id: s.ayse.id, displayName: s.ayse.displayName, role: 'teacher' }], otherAccounts: true });
    expect(JSON.stringify(r.body)).not.toContain('Office');
    expect(audits('auth.account_choice')).toBe(1);
    expect((await c.get('/api/auth/me')).status).toBe(401);
    // Another account by its id is not on the choice.
    expect(reason(await c.post('/api/auth/passkeys/signin/choose', { userId: office.id }))).toBe('PASSKEY_SIGNIN_FAILED');
    // Another account: no session, the address's ordinary sign-in email (it names nobody), and the request id for its code.
    const emailed = await ok(c.post('/api/auth/passkeys/signin/choose', { otherAccounts: true }));
    expect(Object.keys(emailed)).toEqual(['requestId']);
    expect(audits('auth.passkey_choice_email')).toBe(1);
    expect((await c.get('/api/auth/me')).status).toBe(401);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]!.to).toBe(ADDRESS);
    // Only the office account signs in by email (Ayşe's teacher account uses a password): the mail is the
    // ordinary one for one account, sent to its own mailbox, and the code opens it.
    expect(mailer.sent[0]!.text).toContain('Hello Ayşe Office,');
    const me = await ok(c.post('/api/auth/email-link/code', { requestId: emailed.requestId, code: codeFrom(mailer.sent[0]!.text) }));
    expect(me).toMatchObject({ id: office.id, role: 'admin' });
    // The passkey's own account from a new choice.
    const again = await passkeySignIn(device);
    const own = await ok(again.c.post('/api/auth/passkeys/signin/choose', { userId: s.ayse.id }));
    expect(own.id).toBe(s.ayse.id);
    expect(count("select count(*) n from sessions where user_id = ? and auth_method = 'passkey'", s.ayse.id)).toBe(1);
    expect(again.c.cookies.has('cc_passkey_choice')).toBe(false);
  });

  it('with two other accounts on the address the sign-in email lists them only after its code (D-282, D-288)', async () => {
    const { s, mailer, office, device } = await twoAccounts();
    const second = (await ok(s.admin.post('/api/admin/users', { login: 'ayse.second', displayName: 'Ayşe Second', role: 'teacher', email: ADDRESS, setup: 'temporary_password' }))).user as { id: string };
    env.db.update(users).set({ signInMethod: 'email_link', passwordHash: '', mustChangePassword: false }).where(eq(users.id, second.id)).run();
    mailer.sent.length = 0;
    const { c, r } = await passkeySignIn(device);
    expect(r.body.choose).toHaveLength(1);
    const emailed = await ok(c.post('/api/auth/passkeys/signin/choose', { otherAccounts: true }));
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]!.text).not.toMatch(/Ayşe (Office|Second)/u);
    const list = await ok(c.post('/api/auth/email-link/code', { requestId: emailed.requestId, code: codeFrom(mailer.sent[0]!.text) }));
    expect(list.choose.map((a: { id: string }) => a.id).sort()).toEqual([office.id, second.id].sort());
  });

  it('signs in at once while the address is not verified, or the other account is not an email-link account', async () => {
    const first = await twoAccounts(false);
    expect((await passkeySignIn(first.device)).r.body.id).toBe(first.s.ayse.id);
    await env.app.close();
    const second = await twoAccounts(true);
    env.db.update(users).set({ signInMethod: 'password', passwordHash: 'x' }).where(eq(users.id, second.office.id)).run();
    expect((await passkeySignIn(second.device)).r.body.id).toBe(second.s.ayse.id);
  });

  it('checks again at the choice: a removed passkey, a changed address, an id not on the list, a tampered list', async () => {
    const { s, office, device } = await twoAccounts();
    const { c } = await passkeySignIn(device);
    // The passkey's account's address changed meanwhile: the other accounts are not offered by email any more.
    env.db.update(users).set({ email: 'ayse.new@school.example' }).where(eq(users.id, s.ayse.id)).run();
    expect(reason(await c.post('/api/auth/passkeys/signin/choose', { otherAccounts: true }))).toBe('SIGNIN_ACCOUNT_UNAVAILABLE');
    env.db.update(users).set({ email: ADDRESS }).where(eq(users.id, s.ayse.id)).run();
    // The other account left the address meanwhile: nobody to mail.
    env.db.update(users).set({ email: 'office@school.example' }).where(eq(users.id, office.id)).run();
    expect(reason(await c.post('/api/auth/passkeys/signin/choose', { otherAccounts: true }))).toBe('SIGNIN_ACCOUNT_UNAVAILABLE');
    env.db.update(users).set({ email: ADDRESS }).where(eq(users.id, office.id)).run();
    // The passkey was removed meanwhile: its own account does not open.
    const key = env.db.select().from(passkeys).where(eq(passkeys.userId, s.ayse.id)).get()!;
    env.db.delete(passkeys).where(eq(passkeys.id, key.id)).run();
    expect(reason(await c.post('/api/auth/passkeys/signin/choose', { userId: s.ayse.id }))).toBe('SIGNIN_ACCOUNT_UNAVAILABLE');
    expect(reason(await c.post('/api/auth/passkeys/signin/choose', { userId: s.mehmet.id }))).toBe('PASSKEY_SIGNIN_FAILED');
    c.cookies.set('cc_passkey_choice', 'tampered');
    expect(reason(await c.post('/api/auth/passkeys/signin/choose', { userId: s.ayse.id }))).toBe('PASSKEY_SIGNIN_FAILED');
    expect(c.cookies.has('cc_passkey_choice')).toBe(false);
    expect(reason(await new Client(env).post('/api/auth/passkeys/signin/choose', { userId: office.id }))).toBe('PASSKEY_SIGNIN_FAILED');
  });
});
