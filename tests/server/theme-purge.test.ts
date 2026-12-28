/**
 * The S58a theme purge (THM-2, D-337): what migration 0056 does to a school's data, run again here on a filled
 * database. What it means for a theme card waiting in an
 * Assistant chat is tested in `assistant-chat-themes.test.ts`. Fictional data only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { auditEvents, classes, customThemes, notifications, superSpeakersSettings } from '../../src/server/db/schema.ts';
import { buildBoard } from '../../src/server/modules/superSpeakers/service.ts';
import { beforeThemePurge, THEME_PURGE_ACTION } from '../../src/server/modules/themes/service.ts';
import { THEME_KEYS } from '../../src/shared/themes.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { buildSchool, ok, type School } from '../school-fixture.ts';

const SQL = readFileSync(join(import.meta.dirname, '..', '..', 'drizzle', '0056_s58_theme_purge.sql'), 'utf8');

let env: TestEnv;
let s: School;
beforeEach(async () => {
  env = await makeEnv();
});
afterEach(async () => {
  await env.app.close();
});

const purge = () => env.db.$client.exec(SQL);
/** The clock the migration uses. On Windows SQLite's clock is up to 1 ms behind `Date.now()`, so the two are never compared. */
const sqlNow = () => env.db.$client.prepare("SELECT CAST(round(unixepoch('subsec') * 1000) AS INTEGER)").pluck().get() as number;
const purgeRows = () => env.db.select().from(auditEvents).where(eq(auditEvents.action, THEME_PURGE_ACTION)).all();
const setTheme = (id: string, theme: string, archivedAt: number | null = null) => env.db.update(classes).set({ theme, updatedAt: 5, archivedAt }).where(eq(classes.id, id)).run();
const classOf = (id: string) => env.db.select().from(classes).where(eq(classes.id, id)).get()!;
const addPackage = (key: string, status: 'draft' | 'enabled' | 'disabled') =>
  env.db.insert(customThemes).values({ key, packageJson: { key }, reportJson: {}, status, bytes: 10, createdBy: s.ayse.id, updatedBy: s.ayse.id, createdAt: 1, updatedAt: 1 }).run();
const setBoard = (theme: string) =>
  env.db.insert(superSpeakersSettings).values({ id: 1, boardTitle: { en: 'Stars', tr: 'Yıldızlar' }, theme, updatedAt: 5 }).onConflictDoUpdate({ target: superSpeakersSettings.id, set: { theme, updatedAt: 5 } }).run();

it('names exactly the six themes that stay, in every list', () => {
  const lists = [...SQL.matchAll(/NOT IN \(([^)]*)\)/gu)].map((m) => m[1]!.split(',').map((k) => k.trim().slice(1, -1)));
  expect(lists.length).toBeGreaterThan(0);
  for (const keys of lists) expect(keys.toSorted()).toEqual([...THEME_KEYS].toSorted());
  expect(THEME_KEYS).toHaveLength(6);
});

it('changes rows only: no table is created, altered, renamed or dropped', () => {
  expect(SQL.replace(/^--.*$/gmu, '')).not.toMatch(/\b(?:CREATE|ALTER|DROP|RENAME|PRAGMA)\b/iu);
});

it('moves classes (archived too) and the board, deletes every package, closes the notices and writes one audit row; a second run changes nothing', async () => {
  s = await buildSchool(env);
  const year = s.year.id as string;
  const more = await Promise.all(['4-A', '4-B', '4-C'].map((name) => ok(s.admin.post('/api/admin/classes', { schoolYearId: year, name, grade: 4 }))));
  const [milk, own, archived] = more.map((c) => c.id as string) as [string, string, string];
  setTheme(s.c3a.id, 'explorer');
  setTheme(s.c3b.id, 'animals');
  setTheme(milk, 'strawberry-milk');
  setTheme(own, 'own-theme');
  setTheme(archived, 'classroom', 4);
  setBoard('classroom');
  addPackage('own-theme', 'enabled');
  addPackage('old-off', 'disabled');
  addPackage('waiting', 'draft');
  addPackage('strawberry-milk', 'enabled');
  const notice = { userId: s.adminUser.id, category: 'themeApproval' as const, entity: 'custom_theme' as const, localDate: '2026-11-09', createdAt: 1, updatedAt: 1 };
  env.db.insert(notifications).values([{ ...notice, id: 'open', entityId: 'waiting' }, { ...notice, id: 'read', entityId: 'own-theme', readAt: 3 }]).run();

  const from = sqlNow();
  purge();
  const now = env.db.select().from(classes).all();
  expect(now.every((c) => (THEME_KEYS as readonly string[]).includes(c.theme))).toBe(true);
  for (const id of [s.c3b.id, own, archived]) {
    expect(classOf(id).theme).toBe('explorer');
    expect(classOf(id).updatedAt).toBeGreaterThanOrEqual(from);
  }
  expect(classOf(archived).archivedAt).toBe(4);
  expect([classOf(s.c3a.id), classOf(milk)].map((c) => [c.theme, c.updatedAt])).toEqual([['explorer', 5], ['strawberry-milk', 5]]);
  expect(env.db.select().from(superSpeakersSettings).get()).toMatchObject({ theme: 'explorer' });
  expect(env.db.select().from(customThemes).all()).toEqual([]);
  expect(env.db.select().from(notifications).where(eq(notifications.id, 'open')).get()!.readAt).toBeGreaterThanOrEqual(from);
  expect(env.db.select().from(notifications).where(eq(notifications.id, 'read')).get()!.readAt).toBe(3);

  const rows = purgeRows();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ actorType: 'system', actorId: null, entity: 'custom_theme' });
  expect(rows[0]!.at).toBeGreaterThanOrEqual(from);
  expect(rows[0]!.at).toBeLessThanOrEqual(sqlNow());
  expect(JSON.parse(rows[0]!.afterJson!)).toEqual({
    to: 'explorer',
    movedClassIds: [s.c3b.id, own, archived].toSorted(),
    movedBoard: true,
    deletedThemes: [{ key: 'old-off', status: 'disabled' }, { key: 'own-theme', status: 'enabled' }, { key: 'strawberry-milk', status: 'enabled' }, { key: 'waiting', status: 'draft' }],
  });
  expect(beforeThemePurge(env.db, from - 1)).toBe(true);
  expect(beforeThemePurge(env.db, rows[0]!.at)).toBe(false);

  const all = () => [classes, superSpeakersSettings, notifications, auditEvents].map((t) => env.db.select().from(t).all());
  const after = all();
  purge();
  expect(all()).toEqual(after);
  expect(env.db.$client.pragma('foreign_key_check')).toEqual([]);
});

it('a new database, and a school already on the six themes, get no audit row', async () => {
  purge();
  expect(purgeRows()).toEqual([]);
  s = await buildSchool(env);
  for (const c of [s.c3a, s.c3b]) setTheme(c.id, 'deepsea');
  setBoard('arena');
  purge();
  expect(purgeRows()).toEqual([]);
  expect([classOf(s.c3a.id), classOf(s.c3b.id)].map((c) => [c.theme, c.updatedAt])).toEqual([['deepsea', 5], ['deepsea', 5]]);
});

it('an open hall board fetches itself again: its version is another one after the purge, and it then shows Explorer', async () => {
  s = await buildSchool(env);
  await ok(s.admin.put('/api/admin/module-policies/superSpeakers', { availability: 'enabled' }));
  addPackage('own-theme', 'enabled');
  setBoard('own-theme');
  // What a screen holds from before (the stream sends the version again on every connection, so also after the restart).
  const before = buildBoard(env.db, env.clock.now());
  expect(before.theme).toBe('own-theme');
  purge();
  const after = buildBoard(env.db, env.clock.now());
  expect(after.theme).toBe('explorer');
  expect(after.version).not.toBe(before.version);
});
