/** D-372 / THM-10 / THM-15: a free copy uses the ordinary private look and review paths. */
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { definitionFromPackage } from '../../src/client/themes/custom.tsx';
import { THEMES } from '../../src/client/themes/registry.ts';
import type { ThemeDefinition } from '../../src/client/themes/types.ts';
import { aiConnections, aiConnectionUsage, auditEvents, customThemes, sessions, themeAssets, themeBuildJobs, themeBuilds, users } from '../../src/server/db/schema.ts';
import { purgeThemeBuilds } from '../../src/server/modules/themes/builds/service.ts';
import { generateImage, streamChat } from '../../src/server/modules/aiConnections/provider.ts';
import { PATTERN_LIMITS } from '../../src/shared/themePackage/limits.ts';
import { THEME_KEYS } from '../../src/shared/themes.ts';
import { Client, makeEnv, seedUser, type TestEnv } from '../helpers.ts';
import { buildSchool, ok, type School } from '../school-fixture.ts';

vi.mock('../../src/server/modules/aiConnections/provider.ts', async (original) => ({
  ...await original<typeof import('../../src/server/modules/aiConnections/provider.ts')>(),
  generateImage: vi.fn(() => { throw new Error('Unexpected picture call'); }),
  streamChat: vi.fn(() => { throw new Error('Unexpected chat call'); }),
}));

const ADMIN = '/api/admin/theme-builds';
const TEACHER = '/api/teacher/theme-builds';
const SETTINGS = '/api/admin/ai-connection-settings';
let env: TestEnv, school: School, dir: string;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cc-builtin-copy-'));
  env = await makeEnv({ DATA_DIR: dir });
  school = await buildSchool(env);
});

afterEach(async () => {
  await env.app.close();
  env.db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

function expectNoPictureWork() {
  expect(generateImage).not.toHaveBeenCalled();
  expect(streamChat).not.toHaveBeenCalled();
  expect(env.db.select().from(aiConnections).all()).toEqual([]);
  expect(env.db.select().from(themeBuildJobs).all()).toEqual([]);
  expect(env.db.select().from(themeAssets).all()).toEqual([]);
  expect(env.db.select().from(aiConnectionUsage).all()).toEqual([]);
}

/** Compare the actual browser definition, excluding only identity and explicit/implicit defaults. */
function visibleDefinition(def: ThemeDefinition) {
  const { ambientArt, mascotPair, shape } = def;
  return {
    ...def, key: undefined, labelKey: undefined, descriptionKey: undefined, custom: undefined,
    ambientPackage: undefined, idleCelebrationPair: undefined,
    shape: { ...shape, radiusButton: shape.radiusButton ?? shape.radiusSm, radiusStudent: shape.radiusStudent ?? shape.radius },
    mascotPair: mascotPair ?? true,
    ambientArt: (def.pictures['ambient.sprites'] ?? []).map((_, i) => ambientArt?.[i] ?? null),
  };
}

it('recreates all six starting looks in the editor and the saved manifest, without copying any assets', async () => {
  for (const key of THEME_KEYS) {
    const input = { key, opId: randomUUID() };
    const { id } = await ok(school.admin.post(ADMIN + '/copy', input));
    expect(await ok(school.admin.post(ADMIN + '/copy', input))).toEqual({ id });
    const build = await ok(school.admin.get(`${ADMIN}/${id}`));
    const state = await ok(school.admin.get(`${ADMIN}/${id}/look`));
    expect(state.original).toEqual(state.look);
    expect(build.pictures.every((p: { choice: string; sha: unknown }) => p.choice === 'base' && p.sha === null)).toBe(true);
    expect(build).toMatchObject({ builtinCopy: true, ready: 0, total: 0, working: 0, used: 0, maker: null });
    const original = THEMES[key];
    const expected = visibleDefinition({ ...original, patternOpacity: Math.min(original.patternOpacity, PATTERN_LIMITS.opacityMax) });
    const check = (def: ThemeDefinition | null, where: string) => {
      expect(def, where).not.toBeNull();
      const seen = visibleDefinition(def!);
      const fields = new Set([...Object.keys(expected), ...Object.keys(seen)] as (keyof typeof expected)[]);
      for (const field of fields) {
        expect.soft(seen[field], `${where}: ${field}`).toEqual(expected[field]);
      }
    };
    check(definitionFromPackage(build.package, 'preview'), key + ' working copy');
    const saved = await ok(school.admin.post(`${ADMIN}/${id}/save`, { version: build.version }));
    expect(saved.report.ok, JSON.stringify(saved.report.errors)).toBe(true);
    const draft = await ok(school.admin.get('/api/admin/themes/' + build.key));
    check(definitionFromPackage(draft.package, 'preview'), key + ' saved draft');
    expect(draft.package.pictures).toBeUndefined();
    expect(draft.summary.status).toBe('draft');
  }
  expectNoPictureWork();
});

it.each([false, true])('keeps teacher copies private, editable and sendable without a connection (pictures allowed: %s)', async (allowed) => {
  await ok(school.admin.put(SETTINGS, { teacherPicturesAllowed: allowed }));
  const key = THEME_KEYS[0];
  const opId = randomUUID();
  const input = { key, opId };
  expect((await new Client(env).post(TEACHER + '/copy', input)).status).toBe(401);
  expect((await school.teacherA.post(ADMIN + '/copy', input)).status).toBe(403);
  expect((await school.teacherA.post(TEACHER + '/copy', { ...input, package: { key: 'fictional' } })).status).toBe(400);
  expect((await school.teacherA.post(TEACHER + '/copy', { ...input, key: 'fictional' })).status).toBe(400);
  const [first, repeat] = await Promise.all([ok(school.teacherA.post(TEACHER + '/copy', input)), ok(school.teacherA.post(TEACHER + '/copy', input))]);
  expect(first).toEqual(repeat);
  expect((await school.teacherA.post(TEACHER + '/copy', { ...input, key: THEME_KEYS[1] })).status).toBe(409);
  const otherAccount = await ok(school.teacherB.post(TEACHER + '/copy', input));
  const later = await ok(school.teacherA.post(TEACHER + '/copy', { key, opId: randomUUID() }));
  expect(new Set([first.id, later.id, otherAccount.id]).size).toBe(3);
  const list = await ok(school.teacherA.get(TEACHER));
  expect(list.builds).toHaveLength(2);
  expect(list.builds).toEqual(expect.arrayContaining([expect.objectContaining({ id: first.id, builtinCopy: true, readyToSend: true }),
    expect.objectContaining({ id: later.id, builtinCopy: true, readyToSend: true })]));
  expect(new Set(list.builds.map((b: { name: { en: string } }) => b.name.en)).size).toBe(2);
  expect(new Set(list.builds.map((b: { name: { tr: string } }) => b.name.tr)).size).toBe(2);
  expect(env.db.select().from(customThemes).all()).toEqual([]);
  const url = `${TEACHER}/${first.id}`;
  const lookUrl = url + '/look';
  expect((await school.teacherB.get(url)).status).toBe(404);
  expect((await school.teacherB.get(lookUrl)).status).toBe(404);
  expect((await school.teacherB.patch(lookUrl, { version: 1, edit: { kind: 'reset' } })).status).toBe(404);
  expect((await school.teacherB.post(url + '/save', { version: 1 })).status).toBe(404);
  expect((await school.admin.post(`${ADMIN}/${first.id}/save`, {})).status).toBe(403);
  const initial = await ok(school.teacherA.get(lookUrl));
  expect(initial.editable).toBe(true);
  const changed = await ok(school.teacherA.patch(lookUrl, { version: initial.version, edit: {
    kind: 'set', look: { ...initial.look, patternOpacity: 0 }, pins: ['patternOpacity'],
  } }));
  expect(changed.look.patternOpacity).toBe(0);
  const reset = await ok(school.teacherA.patch(lookUrl, { version: changed.version, edit: { kind: 'reset' } }));
  expect(reset.look).toEqual(initial.original);
  const build = await ok(school.teacherA.get(url));
  expect(build).not.toHaveProperty('package');
  expect(build).not.toHaveProperty('texts');
  expect(build.pictures.every((p: object) => !('prompt' in p))).toBe(true);
  expect(build).toMatchObject({ review: { state: 'making' }, maker: null, total: 0, used: 0 });
  expect(env.db.select().from(customThemes).all()).toEqual([]);
  const submitted = await ok(school.teacherA.post(url + '/save', { version: build.version }));
  expect(submitted).toMatchObject({ saved: true, build: { review: { state: 'waiting' } } });
  const savedKey = (await ok(school.admin.get(`${ADMIN}/${first.id}`))).key;
  expect((await school.teacherA.get(lookUrl)).body.editable).toBe(false);
  expect((await school.teacherA.patch(lookUrl, { version: reset.version, edit: { kind: 'reset' } })).status).toBe(409);
  const publicUrl = '/api/themes/custom/' + savedKey;
  expect((await school.teacherA.get(publicUrl)).status).toBe(404);
  const draft = '/api/admin/themes/' + savedKey;
  const review = await ok(school.admin.get(draft));
  const approval = { revision: review.selectedRevision, reviewed: true, reviewDigest: review.reviewDigest };
  expect((await school.teacherA.post(draft + '/publish', approval)).status).toBe(403);
  await ok(school.admin.post(draft + '/publish', approval));
  expect((await school.teacherA.get(publicUrl)).status).toBe(200);
  expect(await ok(school.teacherA.post(TEACHER + '/copy', input))).toEqual(first);
  const events = env.db.select().from(auditEvents).where(eq(auditEvents.entityId, first.id)).all();
  expect(events.filter((event) => event.action === 'themeBuild.create')).toHaveLength(1);
  expectNoPictureWork();
});

it('keeps the erased owner tombstone and purges the free working copy like any other teacher work', async () => {
  const input = { key: THEME_KEYS[0], opId: randomUUID() };
  const owner = await seedUser(env, 'teacher', 'retired-teacher');
  const teacher = new Client(env);
  await teacher.login('retired-teacher');
  const { id } = await ok(teacher.post(TEACHER + '/copy', input));
  // Remove the account's live sessions first, as required by the user foreign key.
  env.db.delete(sessions).where(eq(sessions.userId, owner.id)).run();
  env.db.delete(users).where(eq(users.id, owner.id)).run();
  expect((await teacher.get(`${TEACHER}/${id}`)).status).toBe(401);
  expect(env.db.select().from(themeBuilds).where(eq(themeBuilds.id, id)).get()?.ownerUserId).toBe(owner.id);
  expect((await school.admin.post(`${ADMIN}/${id}/save`, {})).status).toBe(403);
  env.clock.t += 31 * 86_400_000;
  purgeThemeBuilds(env.deps);
  expect(env.db.select().from(themeBuilds).where(eq(themeBuilds.id, id)).get()).toBeUndefined();
  expectNoPictureWork();
});
