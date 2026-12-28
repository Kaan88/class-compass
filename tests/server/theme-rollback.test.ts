/**
 * Going back to an older build after the theme purge (S58a, D-337, THM-2). The supported way back is the snapshot the
 * migration made (OPERATIONS, "Upgrade and rollback"). This checks the other case, an older build started on the
 * purged database: a class or the board on a theme that build does not have shows its default theme, never an error.
 * The rules below are copied from the two builds that can be meant, with their key lists; nothing of the present
 * code decides here. Fictional data only.
 */
import { and, eq } from 'drizzle-orm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../../src/server/db/client.ts';
import { classes, customThemes, superSpeakersSettings } from '../../src/server/db/schema.ts';
import { THEME_KEYS } from '../../src/shared/themes.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { buildSchool, ok } from '../school-fixture.ts';

const SQL = readFileSync(join(import.meta.dirname, '..', '..', 'drizzle', '0056_s58_theme_purge.sql'), 'utf8');

/** `THEME_KEYS` and `DEFAULT_THEME` of `src/shared/themes.ts` in each build (0ee2e16a had no hidden skeleton left). */
const BUILDS = {
  'production before the picture themes (74067ee)': { keys: ['explorer', 'animals', 'classroom'], fallback: 'classroom' },
  'the last build before the purge (0ee2e16a)': { keys: ['explorer', 'animals', 'classroom', 'deepsea', 'football', 'arena', 'popstage', 'strawberry-milk'], fallback: 'classroom' },
} as const;

/** `isThemeUsable` and `effectiveTheme` of `src/server/modules/themes/service.ts` in both builds. */
function oldServer({ keys, fallback }: (typeof BUILDS)[keyof typeof BUILDS]) {
  const isThemeUsable = (db: Db, key: string): boolean => {
    if ((keys as readonly string[]).includes(key)) return true;
    return db.select({ key: customThemes.key }).from(customThemes).where(and(eq(customThemes.key, key), eq(customThemes.status, 'enabled'))).get() !== undefined;
  };
  return (db: Db, key: string): string => (isThemeUsable(db, key) ? key : fallback);
}
/** The shape both builds ask of a stored key before they send it (`THEME_SLUG`). */
const OLD_SLUG = /^[a-z](?:[a-z0-9]|-(?=[a-z0-9])){2,31}$/u;

let env: TestEnv;
beforeEach(async () => {
  env = await makeEnv();
});
afterEach(async () => env.app.close());

describe.each(Object.entries(BUILDS))('%s on a purged database', (_name, build) => {
  it('draws every class and the board: a theme it has, or its default for one it does not know', async () => {
    const s = await buildSchool(env);
    const ids = [s.c3a.id as string, s.c3b.id as string];
    for (const name of ['4-A', '4-B', '4-C', '4-D', '4-E']) ids.push((await ok(s.admin.post('/api/admin/classes', { schoolYearId: s.year.id, name, grade: 4 }))).id as string);
    // One class on each of the six themes and one on a removed one; the board on a new theme.
    [...THEME_KEYS, 'animals'].forEach((theme, i) => env.db.update(classes).set({ theme }).where(eq(classes.id, ids[i]!)).run());
    env.db.insert(superSpeakersSettings).values({ id: 1, boardTitle: { en: 'Stars' }, theme: 'arena', updatedAt: 5 }).onConflictDoUpdate({ target: superSpeakersSettings.id, set: { theme: 'arena' } }).run();
    env.db.$client.exec(SQL);

    const effective = oldServer(build);
    const shown = (key: string) => ((build.keys as readonly string[]).includes(key) ? key : build.fallback);
    const stored = env.db.select().from(classes).all().map((c) => c.theme);
    expect(stored.toSorted()).toEqual([...THEME_KEYS, 'explorer'].toSorted());
    for (const key of [...stored, env.db.select().from(superSpeakersSettings).get()!.theme]) {
      expect(key).toMatch(OLD_SLUG);
      expect(effective(env.db, key), key).toBe(shown(key));
      expect(build.keys).toContain(effective(env.db, key));
    }
  });
});
