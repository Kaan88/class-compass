/**
 * Imported themes on every screen and in every write (D-158, S56g; THM-2, THM-3): an enabled package is served to every
 * screen, offered, counted, managed, and usable for class writes and the year rollover. A package stored under a
 * built-in's key: theme-key-builtin.test.ts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditEvents, classes, customThemes, superSpeakersSettings } from '../../src/server/db/schema.ts';
import { buildBoard } from '../../src/server/modules/superSpeakers/service.ts';
import { DEFAULT_THEME } from '../../src/shared/themes.ts';
import { validateThemePackage } from '../../src/shared/themePackage/validate.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { Mcp, makeToken, setAi } from '../mcp-helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';
import { linkUrl, openLink } from '../student-helpers.ts';

const KEY = 'our-milk';
const HARBOUR = readFileSync(join(import.meta.dirname, '..', '..', 'docs', 'examples', 'harbour.theme.json'), 'utf8');
/** The school's own package under the key (fictional: the worked example renamed). */
const pkg = (name = 'Our milk') => ({ ...(JSON.parse(HARBOUR) as Record<string, any>), key: KEY, name: { en: name, tr: name } });
const source = (name?: string) => JSON.stringify(pkg(name));

let env: TestEnv;
let s: School;
beforeEach(async () => {
  env = await makeEnv();
  s = await buildSchool(env);
  await ok(s.admin.put('/api/admin/module-policies/superSpeakers', { availability: 'enabled' }));
  await ok(s.admin.put('/api/admin/speakers/settings', { theme: 'deepsea' }));
});
afterEach(async () => env.app.close());

/** The stored row, as an import leaves it. */
const store = (status: 'draft' | 'enabled' | 'disabled') => {
  const now = env.clock.now();
  env.db.insert(customThemes).values({ key: KEY, packageJson: pkg(), reportJson: { ...validateThemePackage(HARBOUR).report, key: KEY }, status, bytes: 100, createdAt: now, updatedAt: now }).run();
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

describe('an imported theme (D-158, S56g)', () => {
  it('is served to the classroom, the student page, the hall board and the package endpoint, offered to pickers, and its use is counted', async () => {
    store('enabled');
    choose();
    expect(await context()).toMatchObject({ theme: KEY, chosenTheme: KEY });
    expect(await studentTheme()).toBe(KEY);
    expect(buildBoard(env.db, env.clock.now()).theme).toBe(KEY);
    const pub = await new Client(env).get(`/api/themes/custom/${KEY}`);
    expect([pub.status, pub.body.name.en]).toEqual([200, 'Our milk']);
    expect(await offered()).toEqual([KEY]);
    expect((await ok(s.admin.get('/api/admin/themes'))).themes).toMatchObject([{ key: KEY, status: 'enabled', classCount: 1, board: true }]);
    expect((await ok(s.admin.get('/api/admin/classes'))).classes.find((c: any) => c.id === s.c3a.id)).toMatchObject({ theme: KEY, themeAvailable: true });
    expect((await ok(s.admin.get('/api/admin/speakers'))).settings).toMatchObject({ theme: KEY, themeAvailable: true });
  });

  it('can be chosen for a new class, a class, the class display and the board', async () => {
    store('enabled');
    const year = (await ok(s.admin.get('/api/admin/classes'))).classes[0].schoolYearId;
    expect((await ok(s.admin.post('/api/admin/classes', { schoolYearId: year, name: '5-Z', theme: KEY }))).theme).toBe(KEY);
    expect((await ok(s.admin.patch(`/api/admin/classes/${s.c3b.id}`, { theme: KEY }))).theme).toBe(KEY);
    expect((await ok(s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/display`, { theme: KEY }))).theme).toBe(KEY);
    expect((await ok(s.admin.put('/api/admin/speakers/settings', { theme: KEY }))).theme).toBe(KEY);
  });

  it('the year rollover takes the class and its theme into the new year', async () => {
    store('enabled');
    choose();
    expect(await ok(s.admin.post('/api/admin/rollover/apply', { fromYearId: s.year.id, ...rollover }))).toMatchObject({ classesCreated: 2, archivedOld: true });
    expect(themesOfNewYear()).toEqual([{ name: '4-A', theme: KEY }, { name: '4-B', theme: DEFAULT_THEME }]);
  });

  it('one class on a theme that is switched off does not stop the year rollover: its choice goes along, shown as the default until the theme is enabled again (DAT-2)', async () => {
    store('disabled');
    choose();
    const { confirm, ...plan } = { fromYearId: s.year.id, ...rollover };
    expect((await ok(s.admin.post('/api/admin/rollover/preview', plan))).problems).toEqual([]);
    expect(await ok(s.admin.post('/api/admin/rollover/apply', { ...plan, confirm }))).toMatchObject({ classesCreated: 2, archivedOld: true });
    expect(themesOfNewYear()).toEqual([{ name: '4-A', theme: KEY }, { name: '4-B', theme: DEFAULT_THEME }]);
    const fourA = async () => (await ok(s.teacherA.get('/api/teacher/contexts'))).contexts.find((c: any) => c.className === '4-A');
    expect(await fourA()).toMatchObject({ theme: DEFAULT_THEME, chosenTheme: KEY });
    await ok(s.admin.post(`/api/admin/themes/${KEY}/enable`));
    expect((await fourA()).theme).toBe(KEY);
    // Choosing a theme that is switched off is refused as before.
    await ok(s.admin.post(`/api/admin/themes/${KEY}/disable`));
    const fourB = (await ok(s.admin.get('/api/admin/classes'))).classes.find((c: any) => c.name === '4-B');
    expect(reason(await s.admin.patch(`/api/admin/classes/${fourB.id}`, { theme: KEY }))).toBe('THEME_NOT_AVAILABLE');
    expect(reason(await s.admin.post('/api/admin/classes', { schoolYearId: fourB.schoolYearId, name: '5-Z', theme: KEY }))).toBe('THEME_NOT_AVAILABLE');
  });

  it('disable, enable and replace work as for any imported theme, and the choice is kept', async () => {
    store('enabled');
    choose();
    await ok(s.admin.post(`/api/admin/themes/${KEY}/disable`));
    expect(await context()).toMatchObject({ theme: DEFAULT_THEME, chosenTheme: KEY });
    expect(buildBoard(env.db, env.clock.now()).theme).toBe(DEFAULT_THEME);
    expect([await publicStatus(), await offered()]).toEqual([404, []]);
    // Enabling checks the package again: its own key is no error.
    expect(await ok(s.admin.post(`/api/admin/themes/${KEY}/enable`))).toMatchObject({ status: 'enabled', classCount: 1, board: true });
    expect((await context()).theme).toBe(KEY);
    // Replace: the check before it has no error and says the package would replace a stored one.
    const check = await ok(s.admin.post('/api/admin/themes/validate', { source: source('Our milk 2') }));
    expect([check.report.errors, check.exists, check.package.key]).toEqual([[], true, KEY]);
    const version = buildBoard(env.db, env.clock.now()).version;
    env.clock.advance(1000);
    expect(await ok(s.admin.put(`/api/admin/themes/${KEY}`, { source: source('Our milk 2'), revision: check.existingRevision }))).toMatchObject({ status: 'enabled', name: { en: 'Our milk 2' } });
    expect((await new Client(env).get(`/api/themes/custom/${KEY}`)).body.name.en).toBe('Our milk 2');
    expect(buildBoard(env.db, env.clock.now()).version).not.toBe(version);
    expect(reason(await s.admin.post('/api/admin/themes', { source: source() }))).toBe('THEME_KEY_TAKEN');
    expect(stored()).toEqual([KEY, KEY]);
    expect(actions()).toEqual(['theme.disable', 'theme.enable', 'theme.replace']);
  });

  it('a waiting draft can be enabled', async () => {
    store('draft');
    expect([await publicStatus(), await offered()]).toEqual([404, []]);
    await ok(s.admin.post(`/api/admin/themes/${KEY}/enable`));
    expect(await offered()).toEqual([KEY]);
  });

  it('delete moves its classes and the board to the default', async () => {
    store('enabled');
    choose();
    expect(await ok(s.admin.req('DELETE', `/api/admin/themes/${KEY}`, { confirm: KEY }))).toEqual({ ok: true, movedClasses: 1, movedBoard: true });
    expect(stored()).toEqual([DEFAULT_THEME, DEFAULT_THEME]);
    expect(reason(await s.admin.patch(`/api/admin/classes/${s.c3a.id}`, { theme: KEY }))).toBe('THEME_NOT_AVAILABLE');
    expect(env.db.select().from(customThemes).all()).toEqual([]);
  });

  it('a stored package lets no other built-in key in', async () => {
    store('enabled');
    for (const key of ['explorer', 'deepsea']) {
      const r = await s.admin.post('/api/admin/themes', { source: JSON.stringify({ ...pkg(), key }) });
      expect(r.body.error.details.errors[0].code, key).toBe('KEY_BUILTIN');
    }
  });

  it('the AI tools export the stored package, for teachers only while it is enabled', async () => {
    store('enabled');
    await setAi(s.admin, { mcpEnabled: true });
    const teacher = new Mcp(env, (await makeToken(s.teacherA, { scopes: ['classes:read'] })).secret);
    await teacher.init();
    expect((await teacher.call('export_theme', { key: KEY })).data.package).toMatchObject({ key: KEY, name: { en: 'Our milk' } });
    await ok(s.admin.post(`/api/admin/themes/${KEY}/disable`));
    expect((await teacher.call('export_theme', { key: KEY })).isError).toBe(true);
  });
});
