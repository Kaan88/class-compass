import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authAttempts, signInEvents } from '../../src/server/db/schema.ts';
import { AppError } from '../../src/server/lib/errors.ts';
import { verifyPassword } from '../../src/server/lib/crypto.ts';
import { login, pruneLoginAttempts } from '../../src/server/modules/auth/service.ts';
import { Client, makeEnv, seedUser, type TestEnv } from '../helpers.ts';

vi.mock(import('../../src/server/lib/crypto.ts'), async (original) => ({
  ...await original(),
  verifyPassword: vi.fn(async (_hash: string, password: string) => password === 'correct-horse-battery'),
}));

const MIN = 60_000;
let env: TestEnv;
beforeEach(async () => {
  vi.clearAllMocks();
  env = await makeEnv();
});
afterEach(async () => env.app.close());

const guess = async (name: string, ip = '192.0.2.1') => {
  try {
    await login({ ...env.deps, ip }, name, 'a-fictional-wrong-password');
    throw new Error('Wrong password succeeded');
  } catch (err) {
    if (!(err instanceof AppError)) throw err;
    return err;
  }
};
const names = (count: number) => Array.from({ length: count }, (_, i) => `fictional.teacher-${i}`);

describe('ACC-2: password sign-in reservations and shared address budget', () => {
  it.each([
    { accounts: 1, wave: false, min: 57, max: 57 },
    { accounts: 12, wave: false, min: 82, max: 90 },
    { accounts: 12, wave: true, min: 82, max: 90 },
  ])('bounds 24 hours of password checks: $accounts accounts, wave=$wave', async ({ accounts, wave, min, max }) => {
    const logins = names(accounts);
    for (const name of logins) await seedUser(env, 'teacher', name);
    // Test the service's password budget independently of the unchanged per-minute request limit.
    // Each minute try all the names until no more guesses reach a hash.
    for (let minute = 0; minute < 24 * 60; minute++) {
      for (;;) {
        const start = vi.mocked(verifyPassword).mock.calls.length;
        if (wave) await Promise.all(Array.from({ length: 20 }, (_, i) => guess(logins[i % accounts]!)));
        else for (const name of logins) await guess(name);
        if (vi.mocked(verifyPassword).mock.calls.length === start) break;
      }
      env.clock.advance(MIN);
    }
    const checked = vi.mocked(verifyPassword).mock.calls.length;
    console.info(`24 h, ${accounts} accounts, ${wave ? 'waves of 20' : 'sequential'}: ${checked} checks`);
    expect(checked).toBeGreaterThanOrEqual(min);
    expect(checked).toBeLessThanOrEqual(max);
  });

  it('gives known and unknown names the same 40 replies and hash checks, even during an address lock', async () => {
    const c = await seedUser(env, 'teacher', 'fictional.known');
    const real = c.login;
    const unknown = 'fictional.misplaced-password';
    const ip1 = '192.0.2.1';
    const ip2 = '192.0.2.2';
    for (let i = 0; i < 40; i++) {
      if (i === 10) {
        for (const name of names(31)) {
          await guess(name, ip1);
          await guess(name, ip2);
        }
      }
      const start = vi.mocked(verifyPassword).mock.calls.length;
      const a = await guess(real, ip1);
      const middle = vi.mocked(verifyPassword).mock.calls.length;
      const b = await guess(unknown, ip2);
      expect(a).toMatchObject({ code: b.code, message: b.message, details: b.details });
      expect(middle - start).toBe(vi.mocked(verifyPassword).mock.calls.length - middle);
      if (i === 0) expect(a.code).toBe('UNAUTHENTICATED');
      if (i === 6 || i === 10) expect(a.code).toBe('RATE_LIMITED');
      env.clock.advance(i < 12 ? 0 : 30 * MIN);
    }
    expect(JSON.stringify(env.db.select().from(authAttempts).all())).not.toContain(unknown);
  });

  it('lets an untried teacher sign in at the locked address and clears its address count', async () => {
    await seedUser(env, 'teacher', 'fictional.fresh');
    const ip = '192.0.2.1';
    for (const name of names(31)) expect((await guess(name, ip)).code).toBe('UNAUTHENTICATED');
    const seen = names(1)[0]!;
    expect((await guess(seen, ip)).code).toBe('RATE_LIMITED');
    const client = new Client(env);
    client.ip = ip;
    await client.login('fictional.fresh');
    expect((await guess(seen, ip)).code).toBe('UNAUTHENTICATED');
  });

  it('checks six of 30 simultaneous guesses and never spends or alerts on the correct password', async () => {
    await seedUser(env, 'teacher', 'fictional.burst');
    const client = new Client(env);
    client.ip = '192.0.2.1';
    const call = (password: string) => client.post('/api/auth/login', { login: 'fictional.burst', password });
    const replies = await Promise.all(Array.from({ length: 30 }, () => call('fictional-wrong')));
    expect(replies.map(r => r.status).sort()).toEqual([...Array(6).fill(401), ...Array(24).fill(429)]);
    expect(verifyPassword).toHaveBeenCalledTimes(6);
    expect(env.db.select().from(signInEvents).all()).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'password', count: 6 }),
      expect.objectContaining({ kind: 'passwordLockout', count: 1 }),
    ]));

    const name = 'fictional.correct';
    await seedUser(env, 'teacher', name);
    for (let i = 0; i < 5; i++) await guess(name, client.ip);
    await client.login(name); // Correct at the threshold, so it must not raise a second lockout.
    expect(env.db.select().from(authAttempts).all().map(row => row.failures)).toEqual([6]);
    expect(env.db.select().from(signInEvents).all().find(row => row.kind === 'passwordLockout')?.count).toBe(1);
  });

  it('expires and caps password-attempt rows without touching other attempt families', async () => {
    env.db.insert(authAttempts).values({ key: 'reauth:user:fictional', failures: 1, updatedAt: env.clock.now() }).run();
    await guess('fictional.expiring');
    env.clock.advance(48 * 60 * MIN + 1);
    pruneLoginAttempts(env.db, env.clock.now());
    expect(env.db.select().from(authAttempts).all().map(row => row.key)).toEqual(['reauth:user:fictional']);
    const at = env.clock.now();
    const lock = { key: 'login:user:fictional', failures: 6, lockedUntil: at + MIN, updatedAt: at - 1 };
    env.db.insert(authAttempts).values(lock).run();
    for (let i = 0; i < 10_001; i++) {
      env.db.insert(authAttempts).values({ key: `login:name:${i}`, failures: 1, updatedAt: env.clock.now() }).run();
    }
    pruneLoginAttempts(env.db, env.clock.now());
    const remaining = env.db.select().from(authAttempts).all();
    expect(remaining).toHaveLength(10_002);
    expect(remaining).toContainEqual(lock);
  });
});
