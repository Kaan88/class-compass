/**
 * The test-only signal of the theme review tool (S56a, D-323; THM-7): `GET /api/auth/me` carries
 * `testHooks: true` only when the server runs under NODE_ENV=test, and never in development or
 * production. The client honours a forced decoration level and review patches only when it is present.
 * S56d (D-328): the same on the first response of the student page, the hall board and the scorer.
 * Fictional accounts only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { Me } from '../../src/shared/contracts/auth.ts';
import { Client, makeEnv, seedUser, type TestEnv } from '../helpers.ts';
import { addStudent, buildSchool, ok } from '../school-fixture.ts';
import { linkUrl, openLink, tokenOf } from '../student-helpers.ts';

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

  it.each(['test', 'development', 'production'] as const)('the student page, the hall board and the scorer under NODE_ENV=%s (S56d, D-328)', async (nodeEnv) => {
    env = await makeEnv(nodeEnv === 'test' ? {} : { NODE_ENV: nodeEnv });
    const s = await buildSchool(env);
    const ada = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Ada Kurgu' });
    await ok(s.admin.put('/api/admin/module-policies/superSpeakers', { availability: 'enabled' }));
    const phone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, ada.id));
    const board = new Client(env);
    await ok(board.post('/api/board/session', { token: tokenOf((await ok(s.admin.post('/api/admin/speakers/displays', { label: 'Hall' }))).url) }));
    const scorer = new Client(env);
    await ok(scorer.post('/api/scorer/session', { token: tokenOf((await ok(s.admin.post('/api/admin/speakers/scorers', { label: 'Ms Deniz' }))).url) }));
    for (const [who, path] of [[phone, '/api/student/page'], [board, '/api/board'], [scorer, '/api/scorer/me']] as const) {
      const body = await ok(who.get(path));
      expect(Object.hasOwn(body, 'testHooks'), path).toBe(nodeEnv === 'test');
      if (nodeEnv === 'test') expect(body.testHooks, path).toBe(true);
    }
  });

  it('is a literal true in the contract (no other value can switch the hooks on)', () => {
    expect(Me.shape.testHooks.safeParse(false).success).toBe(false);
    expect(Me.shape.testHooks.safeParse('yes').success).toBe(false);
    expect(Me.shape.testHooks.safeParse(undefined).success).toBe(true);
  });
});
