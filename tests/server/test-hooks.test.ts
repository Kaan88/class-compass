/**
 * The test-only signal of the theme review tool (S56a, D-323; THM-7): `GET /api/auth/me` carries
 * `testHooks: true` only when the server runs under NODE_ENV=test, and never in development or
 * production. The client honours a forced decoration level and review patches only when it is present.
 * Fictional accounts only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { Me } from '../../src/shared/contracts/auth.ts';
import { Client, makeEnv, seedUser, type TestEnv } from '../helpers.ts';

describe('testHooks on the boot response (S56a, D-323)', () => {
  let env: TestEnv | null = null;
  afterEach(async () => {
    await env?.app.close();
    env = null;
  });

  async function meUnder(nodeEnv: 'test' | 'development' | 'production') {
    env = await makeEnv(nodeEnv === 'test' ? {} : { NODE_ENV: nodeEnv });
    await seedUser(env, 'teacher', 'ayse.teacher');
    const c = new Client(env);
    await c.login('ayse.teacher');
    const r = await c.get('/api/auth/me');
    expect(r.status).toBe(200);
    return r.body as Record<string, unknown>;
  }

  it('is true under NODE_ENV=test', async () => {
    const me = await meUnder('test');
    expect(me.testHooks).toBe(true);
    expect(Me.parse(me).testHooks).toBe(true);
  });

  it.each(['development', 'production'] as const)('is absent under NODE_ENV=%s', async (nodeEnv) => {
    const me = await meUnder(nodeEnv);
    expect(Object.hasOwn(me, 'testHooks')).toBe(false);
  });

  it('is a literal true in the contract (no other value can switch the hooks on)', () => {
    expect(Me.shape.testHooks.safeParse(false).success).toBe(false);
    expect(Me.shape.testHooks.safeParse('yes').success).toBe(false);
    expect(Me.shape.testHooks.safeParse(undefined).success).toBe(true);
  });
});
