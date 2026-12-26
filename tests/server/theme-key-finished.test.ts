/**
 * S56g (D-321; THM-2, THM-3): what S57f brings when it deletes `strawberry-milk` from `SKELETON_KEYS`. The
 * finished built-in wins over the package a school stored under its key: classes and the board keep their
 * choice and show the built-in, and nothing done to the package moves them. The same key while the built-in
 * is a hidden skeleton: theme-key-skeleton.test.ts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditEvents, classes, customThemes, superSpeakersSettings } from '../../src/server/db/schema.ts';
import { buildBoard } from '../../src/server/modules/superSpeakers/service.ts';
import { DEFAULT_THEME, isSelectableTheme } from '../../src/shared/themes.ts';
import { validateThemePackage } from '../../src/shared/themePackage/validate.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';
import { linkUrl, openLink } from '../student-helpers.ts';

vi.mock('../../src/shared/themes.ts', async (load) => (await import('../theme-state.ts')).themeState(await load(), 'strawberry-milk', 'finished'));

const KEY = 'strawberry-milk';
const OCEAN = readFileSync(join(import.meta.dirname, '..', '..', 'docs', 'examples', 'ocean.theme.json'), 'utf8');
/** The school's own package under the key (fictional: the worked example renamed). */
const pkg = (name = 'Our milk') => ({ ...(JSON.parse(OCEAN) as Record<string, any>), key: KEY, name: { en: name, tr: name } });
const source = (name?: string) => JSON.stringify(pkg(name));

let env: TestEnv;
let s: School;
beforeEach(async () => {
  env = await makeEnv();
  s = await buildSchool(env);
  await ok(s.admin.put('/api/admin/module-policies/superSpeakers', { availability: 'enabled' }));
  await ok(s.admin.put('/api/admin/speakers/settings', { theme: 'animals' }));
});
afterEach(async () => env.app.close());

/** A row stored before the key became a built-in's: the API no longer lets a new package take it. */
const store = (status: 'draft' | 'enabled' | 'disabled') => {
  const now = env.clock.now();
  env.db.insert(customThemes).values({ key: KEY, packageJson: pkg(), reportJson: { ...validateThemePackage(OCEAN).report, key: KEY }, status, bytes: 100, createdAt: now, updatedAt: now }).run();
};
/** Class 3-A and the board had chosen it. */
const choose = () => {
  env.db.update(classes).set({ theme: KEY }).where(eq(classes.id, s.c3a.id)).run();
  env.db.update(superSpeakersSettings).set({ theme: KEY }).run();
};
const stored = () => [env.db.select().from(classes).where(eq(classes.id, s.c3a.id)).get()!.theme, env.db.select().from(superSpeakersSettings).get()!.theme];
const context = async () => (await ok(s.teacherA.get('/api/teacher/contexts'))).contexts.find((c: any) => c.classId === s.c3a.id);
const studentTheme = async () => {
  const kid = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Ece Deniz Kaya' });
  const phone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, kid.id));
  return (await ok(phone.get('/api/student/page'))).theme;
};
const publicStatus = async () => (await new Client(env).get(`/api/themes/custom/${KEY}`)).status;
const offered = async () => (await ok(s.teacherA.get('/api/themes/available'))).themes.map((x: any) => x.key);
const reason = (r: { body: any }) => r.body.error.details.reason;
const actions = () => env.db.select().from(auditEvents).where(eq(auditEvents.entityId, KEY)).all().map((a) => a.action);
const rollover = { name: '2027–2028', startsOn: '2027-09-01', endsOn: '2028-06-30', copyClasses: true, copyAssignments: true, promote: true, archiveOld: true, confirm: '2026–2027' };
const themesOfNewYear = () => env.db.$client.prepare('select c.name, c.theme from classes c join school_years y on y.id = c.school_year_id where y.name = ? order by c.name').all('2027–2028');

describe('a finished built-in theme wins over a stored package of its key (S56g, D-321)', () => {
  it('every screen gets the built-in key, also while the package is disabled; the package is not public, not offered and not counted', async () => {
    expect(isSelectableTheme(KEY)).toBe(true);
    store('disabled');
    choose();
    expect(await context()).toMatchObject({ theme: KEY, chosenTheme: KEY });
    expect(await studentTheme()).toBe(KEY);
    const board = buildBoard(env.db, env.clock.now());
    expect(board.theme).toBe(KEY);
    env.db.update(customThemes).set({ status: 'enabled', updatedAt: env.clock.now() + 5 }).run();
    expect([await publicStatus(), await offered()]).toEqual([404, []]);
    // The package has no part in the board's version either.
    expect(buildBoard(env.db, env.clock.now()).version).toBe(board.version);
    expect((await ok(s.admin.get('/api/admin/themes'))).themes[0]).toMatchObject({ key: KEY, classCount: 0, board: false });
    expect((await ok(s.admin.get('/api/admin/classes'))).classes.find((c: any) => c.id === s.c3a.id)).toMatchObject({ theme: KEY, themeAvailable: true });
  });

  it('the built-in can be chosen and goes through the year rollover', async () => {
    store('disabled');
    expect((await ok(s.admin.patch(`/api/admin/classes/${s.c3a.id}`, { theme: KEY }))).theme).toBe(KEY);
    await ok(s.admin.post('/api/admin/rollover/apply', { fromYearId: s.year.id, ...rollover }));
    expect(themesOfNewYear()).toEqual([{ name: '4-A', theme: KEY }, { name: '4-B', theme: DEFAULT_THEME }]);
  });

  it('enable, disable and replace are refused with a reason; delete works; none of them moves the class or the board', async () => {
    store('enabled');
    choose();
    const refused = [
      await s.admin.post(`/api/admin/themes/${KEY}/disable`),
      await s.admin.post(`/api/admin/themes/${KEY}/enable`),
      await s.admin.put(`/api/admin/themes/${KEY}`, { source: source() }),
    ];
    for (const r of refused) expect([r.status, reason(r)]).toEqual([409, 'THEME_KEY_BUILTIN']);
    expect(env.db.select().from(customThemes).get()!.status).toBe('enabled');
    // Checking the package says why it cannot be saved.
    expect((await ok(s.admin.post('/api/admin/themes/validate', { source: source() }))).report.errors.map((e: any) => e.code)).toEqual(['KEY_BUILTIN']);
    // The package can still be read, so an administrator can export it.
    expect((await ok(s.admin.get(`/api/admin/themes/${KEY}`))).package.key).toBe(KEY);
    expect(await ok(s.admin.req('DELETE', `/api/admin/themes/${KEY}`, { confirm: KEY }))).toEqual({ ok: true, movedClasses: 0, movedBoard: false });
    expect(env.db.select().from(customThemes).all()).toEqual([]);
    expect(stored()).toEqual([KEY, KEY]);
    expect((await context()).theme).toBe(KEY);
    expect(actions()).toEqual(['theme.delete']);
  });

  it('a waiting draft of the key cannot be enabled', async () => {
    store('draft');
    expect(reason(await s.admin.post(`/api/admin/themes/${KEY}/enable`))).toBe('THEME_KEY_BUILTIN');
  });
});
