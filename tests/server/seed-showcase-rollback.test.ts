/**
 * seed:showcase (S50, D-300) is one transaction: a failure part-way (here in its last step, after the
 * accounts, the classes and the whole history were written) leaves no new row in any table, and a
 * later run on the same database succeeds. Fictional data only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { seedDemo } from '../../src/server/seed/demo.ts';
import { seedShowcase } from '../../src/server/seed/showcase.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';

const failure = vi.hoisted(() => ({ on: true }));
vi.mock('../../src/server/modules/goals/teacher.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/server/modules/goals/teacher.ts')>();
  return {
    ...real,
    pinGoal: (...args: Parameters<typeof real.pinGoal>) => {
      if (failure.on) throw new Error('injected failure in the showcase');
      return real.pinGoal(...args);
    },
  };
});

let env: TestEnv;
afterEach(async () => env?.app.close());

const tableCounts = () =>
  Object.fromEntries(
    (env.db.$client.prepare(`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '%drizzle%'`).all() as Array<{ name: string }>).map((t) => [
      t.name,
      (env.db.$client.prepare(`select count(*) n from "${t.name}"`).get() as { n: number }).n,
    ]),
  );

describe('seed:showcase roll-back', () => {
  it('writes nothing when it fails part-way, and runs cleanly afterwards', async () => {
    env = await makeEnv();
    env.clock.t = Date.parse('2026-12-02T14:00:00+03:00');
    await seedDemo(env.deps);
    const origin = new URL(env.config.origins.main).host;
    const before = tableCounts();
    await expect(seedShowcase(env.deps, { origin, weeks: 1 })).rejects.toThrow(/injected failure/u);
    expect(tableCounts()).toEqual(before);

    failure.on = false;
    const r = await seedShowcase(env.deps, { origin, weeks: 1 });
    expect(r.status).toBe('created');
  }, 120_000);
});
