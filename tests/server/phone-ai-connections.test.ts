/**
 * D-357 and D-179: a screen that a yes on a phone signed in changes a teacher's own AI connections only with a
 * fresh proof (ACC-2, SEC-3, AI-1). Whoever won it with a relayed code could otherwise leave a connection to
 * their own account with a provider, which would outlive the session and receive the teacher's chats. Every
 * path (add, change, thinking level, test, sign-in with the provider): refused without the proof, accepted with
 * it, and an ordinary session as before. Local fake provider and fictional data only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { aiConnections, aiOauthStates, auditEvents, sessions, users } from '../../src/server/db/schema.ts';
import { FAKE_KEYS, FakeProvider } from '../ai-fake.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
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

const OWN = '/api/teacher/ai-connections';
const PASSWORD = 'correct-horse-battery';
const PIN = '482913';
const MODEL = 'fake-model';
let env: TestEnv;
let fake: FakeProvider;
afterEach(async () => {
  afterPassword.run = null;
  await env.app.close();
  await fake.close();
});

type Reply = Awaited<ReturnType<Client['post']>>;
const reason = (r: Reply) => r.body?.error?.details?.reason;
const rowOf = (id: string) => env.db.select().from(aiConnections).where(eq(aiConnections.id, id)).get()!;
const audits = () => env.db.select().from(auditEvents).where(eq(auditEvents.entity, 'ai_connection')).all().length;

/** Ayşe has two connections of her own (one tested), and her phone said yes to somebody else's screen. */
async function relayed() {
  fake = new FakeProvider();
  const base = await fake.start();
  env = await makeEnv({}, { aiProviderUrls: { anthropic: base, openai: `${base}/v1`, gemini: base, openrouter: `${base}/api/v1`, chatgpt: `${base}/chatgpt`, chatgptToken: `${base}/chatgpt/token` } });
  const s = await buildSchool(env);
  await ok(s.admin.put('/api/admin/sign-in-policy/phone', { enabled: true }));
  await ok(s.admin.put('/api/admin/ai-connection-settings', { teacherConnectionsAllowed: true }));
  await ok(s.teacherA.post('/api/auth/pin', { currentPassword: PASSWORD, pin: PIN }));
  const add = async (c: Client, type: 'openai' | 'openrouter'): Promise<string> => (await ok(c.post(OWN, { type, name: `Own ${type}`, models: [MODEL], apiKey: FAKE_KEYS[type], kvkkConfirmed: true }))).id;
  const id = await add(s.teacherA, 'openai');
  const router = await add(s.teacherA, 'openrouter');
  await ok(s.teacherA.post(`${OWN}/${id}/test`, { model: MODEL }));

  const screen = new Client(env);
  const shown = await ok(screen.post('/api/auth/phone/start'));
  await ok(s.teacherA.post('/api/auth/phone/approve', { token: new URL(shown.link).hash.replace('#t=', ''), code: shown.code, pin: PIN }));
  await ok(screen.post('/api/auth/phone/collect', { requestId: shown.requestId }));
  const sessionId: string = (await ok(screen.get('/api/auth/sessions'))).sessions.find((r: { current: boolean }) => r.current).id;
  return { s, id, router, screen, sessionId };
}
const session = (id: string) => env.db.select().from(sessions).where(eq(sessions.id, id)).get()!;
const setAyse = (s: School, patch: Partial<typeof users.$inferInsert>) => env.db.update(users).set(patch).where(eq(users.id, s.ayse.id)).run();

/** Every path that adds, changes or uses the keys of a teacher's own connection. A new one gets a line here. */
const ways = (c: Client, x: { id: string; router: string }, given: object = {}): Array<[string, () => Promise<Reply>]> => [
  ['add', () => c.post(OWN, { type: 'openai', name: 'Somebody else’s', models: [MODEL], apiKey: FAKE_KEYS.openai, kvkkConfirmed: true, ...given })],
  ['another key', () => c.patch(`${OWN}/${x.id}`, { apiKey: 'sk-fake-somebody-else', ...given })],
  ['name, models and limit', () => c.patch(`${OWN}/${x.id}`, { name: 'Renamed', models: [MODEL, 'other-model'], dailyMessageLimit: 500, ...given })],
  ['thinking level', () => c.patch(`${OWN}/${x.id}`, { effort: { model: MODEL, level: 'high' }, ...given })],
  ['pause', () => c.patch(`${OWN}/${x.id}`, { enabled: false, ...given })],
  ['test', () => c.post(`${OWN}/${x.router}/test`, { model: MODEL, ...given })],
  ['sign in with the provider', () => c.post(`${OWN}/${x.router}/oauth`, { ...given })],
];
/** What a refused try must leave as it is. */
const state = () => ({ rows: env.db.select().from(aiConnections).all(), signIns: env.db.select().from(aiOauthStates).all(), asked: fake.requests.length, audits: audits() });

describe('a teacher’s own AI connections from a screen that a phone signed in (D-357)', () => {
  it('without the PIN, or with a wrong one, nothing is added, changed, tested or started', async () => {
    const x = await relayed();
    expect((await ok(x.screen.get(OWN))).proof).toBe('pin');
    const before = state();
    for (const [given, why] of [[{}, 'PHONE_PIN_NEEDED'], [{ currentPassword: PASSWORD }, 'PHONE_PIN_NEEDED'], [{ pin: '0000' }, 'WRONG_PIN']] as const)
      for (const [name, run] of ways(x.screen, x, given)) {
        expect([name, reason(await run())]).toEqual([name, why]);
        // The pause after five wrong ones has its own test (PIN-7).
        env.db.update(sessions).set({ pinFailures: 0 }).where(eq(sessions.id, x.sessionId)).run();
      }
    expect(state()).toEqual(before);
  });

  it('with the PIN each of them works, and the PIN is needed again for the next', async () => {
    const x = await relayed();
    for (const [name, run] of ways(x.screen, x, { pin: PIN })) {
      const r = await run();
      expect([name, r.status, reason(r)]).toEqual([name, 200, undefined]);
      expect(JSON.stringify(r.body)).not.toContain(PIN);
    }
    expect(rowOf(x.id)).toMatchObject({ name: 'Renamed', enabled: false, dailyMessageLimit: 500 });
    expect(rowOf(x.id).modelsJson.map((m) => [m.name, m.effort ?? null])).toEqual([[MODEL, 'high'], ['other-model', null]]);
    expect(env.db.select().from(aiOauthStates).all()).toHaveLength(1);
    expect(reason(await ways(x.screen, x)[0]![1]())).toBe('PHONE_PIN_NEEDED');
    expect(JSON.stringify(env.db.select().from(auditEvents).all())).not.toContain(PIN);
  });

  it('an ordinary session does all of it as before, without any proof', async () => {
    const x = await relayed();
    expect((await ok(x.s.teacherA.get(OWN))).proof).toBe('none');
    for (const [name, run] of ways(x.s.teacherA, x)) expect([name, (await run()).status]).toEqual([name, 200]);
  });

  it('deleting one stays free: it erases the key and only takes away', async () => {
    const x = await relayed();
    await ok(x.screen.del(`${OWN}/${x.id}`));
    expect(rowOf(x.id)).toMatchObject({ secretCipher: null, enabled: false });
  });

  it('what would be refused anyway is refused before the PIN is looked at', async () => {
    const x = await relayed();
    const none = { id: 'no-such-connection', router: 'no-such-connection' };
    for (const [name, run] of ways(x.screen, none, { pin: '0000' }).slice(1)) expect([name, (await run()).status]).toEqual([name, 404]);
    await ok(x.s.admin.put('/api/admin/ai-connection-settings', { teacherConnectionsAllowed: false }));
    for (const [name, run] of ways(x.screen, x, { pin: '0000' })) expect([name, reason(await run())]).toEqual([name, 'AI_OWN_CONNECTIONS_OFF']);
    expect(session(x.sessionId).pinFailures).toBe(0);
  });

  it('without a PIN it is the password; with neither, only a new sign-in', async () => {
    const x = await relayed();
    setAyse(x.s, { pinHash: null });
    expect((await ok(x.screen.get(OWN))).proof).toBe('password');
    const before = state();
    for (const [name, run] of ways(x.screen, x)) expect([name, reason(await run())]).toEqual([name, 'WRONG_PASSWORD']);
    expect(state()).toEqual(before);
    for (const [name, run] of ways(x.screen, x, { currentPassword: PASSWORD })) expect([name, (await run()).status]).toEqual([name, 200]);
    setAyse(x.s, { signInMethod: 'email_link', passwordHash: '' });
    expect((await ok(x.screen.get(OWN))).proof).toBe('signin');
    for (const [name, run] of ways(x.screen, x, { pin: PIN, currentPassword: PASSWORD })) expect([name, reason(await run())]).toEqual([name, 'REAUTH_REQUIRED']);
  });

  it('a session that the owner ends while its password is being checked changes nothing any more', async () => {
    const x = await relayed();
    setAyse(x.s, { pinHash: null });
    const before = state();
    for (const [name, run] of ways(x.screen, x, { currentPassword: PASSWORD })) {
      env.db.update(sessions).set({ revokedAt: null }).where(eq(sessions.id, x.sessionId)).run();
      afterPassword.run = () => env.db.update(sessions).set({ revokedAt: 1 }).where(eq(sessions.id, x.sessionId)).run();
      expect([name, (await run()).status]).toEqual([name, 401]);
      afterPassword.run = null;
    }
    expect(state()).toEqual(before);
  });
});
