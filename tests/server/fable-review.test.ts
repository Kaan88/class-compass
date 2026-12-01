/**
 * Fable review of 2026-12-01 (S38 to S45): what the review changed, each with the case that failed before.
 * ACC-2 (accounts, sign-in). Fictional people only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { tx } from '../../src/server/db/client.ts';
import { authAttempts } from '../../src/server/db/schema.ts';
import { hashPassword } from '../../src/server/lib/crypto.ts';
import { applyAdminPasswordReset } from '../../src/server/modules/auth/passwordReset.ts';
import { Client, makeEnv, seedUser, type TestEnv } from '../helpers.ts';

const SYSTEM = { type: 'system', id: null } as const;
const TEMPORARY = 'temporary-password-after-reset';
let env: TestEnv;
afterEach(async () => env.app.close());

describe('an administrator reset lets the account in at once (ACC-2)', () => {
  it('clears the sign-in lock of the account, like the emailed reset does', async () => {
    env = await makeEnv({});
    const teacher = await seedUser(env, 'teacher', 'ayse.teacher');
    const anon = new Client(env);
    // Wrong passwords until the account's own sign-in lock stands.
    for (let i = 0; i < 6; i++) await anon.post('/api/auth/login', { login: 'ayse.teacher', password: 'wrong-test-password' });
    const key = `login:user:${teacher.id}`;
    expect(env.db.select().from(authAttempts).where(eq(authAttempts.key, key)).get()?.lockedUntil ?? 0).toBeGreaterThan(env.clock.now());

    const hash = await hashPassword(TEMPORARY);
    tx(env.db, () => applyAdminPasswordReset(env.db, SYSTEM, teacher.id, hash, env.clock.now(), 'auth.password_reset_admin'));

    // The person the administrator just handed a temporary password to is not told to wait.
    expect(env.db.select().from(authAttempts).where(eq(authAttempts.key, key)).get()).toBeUndefined();
    expect((await anon.post('/api/auth/login', { login: 'ayse.teacher', password: TEMPORARY })).status).toBe(200);
  });
});
