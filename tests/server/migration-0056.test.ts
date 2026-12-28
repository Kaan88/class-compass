/**
 * S58a (THM-2, D-337): the theme purge as a pending migration over a school's data, from the two states a site can be
 * in (production is at 0051, the test site at 0055), and again on a restored older backup. What it does in detail:
 * theme-purge.test.ts. Fictional data only.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { expect, it } from 'vitest';
import { MIGRATIONS_DIR, openDatabase, runMigrations, type Db } from '../../src/server/db/client.ts';

const TAG = '0056_s58_theme_purge';
const journal = JSON.parse(fs.readFileSync(path.join(MIGRATIONS_DIR, 'meta', '_journal.json'), 'utf8')) as { entries: Array<{ tag: string }> };

/** Applies the migrations up to and including `tag`. */
function migrateTo(db: Db, dir: string, tag: string) {
  const at = journal.entries.findIndex((e) => e.tag === tag);
  expect(at).toBeGreaterThan(0);
  const folder = path.join(dir, 'migrations');
  fs.mkdirSync(path.join(folder, 'meta'), { recursive: true });
  const entries = journal.entries.slice(0, at + 1);
  for (const e of entries) fs.copyFileSync(path.join(MIGRATIONS_DIR, `${e.tag}.sql`), path.join(folder, `${e.tag}.sql`));
  fs.writeFileSync(path.join(folder, 'meta', '_journal.json'), JSON.stringify({ ...journal, entries }));
  migrate(db, { migrationsFolder: folder });
}

it.each(['0051_s54_lesson_emails', '0055_first_visit'])('a site at %s is purged at its first start, once; a restored older backup is purged again', (from) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-mig-0056-'));
  const file = path.join(dir, 'school.db');
  const backup = path.join(dir, 'backup.db');
  let db = openDatabase(file);
  const rows = (sql: string) => db.$client.prepare(sql).all() as Array<Record<string, unknown>>;
  try {
    expect(journal.entries.findIndex((e) => e.tag === from)).toBeLessThan(journal.entries.findIndex((e) => e.tag === TAG));
    migrateTo(db, dir, from);
    db.$client.exec(`
      insert into users (id, login, display_name, role, password_hash, created_at, updated_at) values ('admin', 'admin', 'Deniz Kurgu', 'admin', 'x', 1, 1);
      insert into school_years (id, name, starts_on, ends_on, created_at, updated_at) values ('y', '2026–2027', '2026-09-01', '2027-06-30', 1, 1);
      insert into classes (id, school_year_id, name, theme, archived_at, created_at, updated_at) values
        ('a', 'y', '3-A', 'animals', null, 1, 5), ('b', 'y', '3-B', 'explorer', null, 1, 5), ('c', 'y', '3-C', 'strawberry-milk', null, 1, 5),
        ('d', 'y', '3-D', 'own-theme', null, 1, 5), ('e', 'y', '3-E', 'classroom', 4, 1, 5);
      insert into super_speakers_settings (id, board_title, theme, updated_at) values (1, '{"en":"Stars"}', 'classroom', 5);
      insert into custom_themes (key, package_json, report_json, status, bytes, created_at, updated_at) values
        ('own-theme', '{}', '{}', 'enabled', 2, 1, 1), ('strawberry-milk', '{}', '{}', 'enabled', 2, 1, 1), ('waiting', '{}', '{}', 'draft', 2, 1, 1);
      insert into notifications (id, user_id, category, entity, entity_id, local_date, created_at, updated_at) values ('n', 'admin', 'themeApproval', 'custom_theme', 'waiting', '2026-11-09', 1, 1);
    `);
    db.$client.close();
    fs.copyFileSync(file, backup);

    for (const start of ['first start', 'after a restore']) {
      if (start === 'after a restore') {
        db.$client.close();
        for (const f of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(f, { force: true });
        fs.copyFileSync(backup, file);
      }
      db = openDatabase(file);
      expect(rows('select theme from classes order by id').map((c) => c.theme), start).toEqual(['animals', 'explorer', 'strawberry-milk', 'own-theme', 'classroom']);
      migrateTo(db, dir, TAG);
      expect(rows('select theme from classes order by id').map((c) => c.theme), start).toEqual(['explorer', 'explorer', 'strawberry-milk', 'explorer', 'explorer']);
      expect(rows('select id from classes where updated_at = 5 order by id').map((c) => c.id), start).toEqual(['b', 'c']);
      expect(rows('select theme from super_speakers_settings'), start).toEqual([{ theme: 'explorer' }]);
      expect(rows('select key from custom_themes'), start).toEqual([]);
      expect(rows('select id from notifications where read_at is null'), start).toEqual([]);
      const audit = rows("select actor_type, after_json from audit_events where action = 'theme.purge'");
      expect(audit, start).toHaveLength(1);
      expect(audit[0]!.actor_type).toBe('system');
      expect(JSON.parse(audit[0]!.after_json as string)).toEqual({
        to: 'explorer',
        movedClassIds: ['a', 'd', 'e'],
        movedBoard: true,
        deletedThemes: [{ key: 'own-theme', status: 'enabled' }, { key: 'strawberry-milk', status: 'enabled' }, { key: 'waiting', status: 'draft' }],
      });
      expect(db.$client.pragma('foreign_key_check'), start).toEqual([]);
      // The next start has nothing pending from here.
      const before = rows('select * from classes order by id');
      runMigrations(db);
      expect(rows('select * from classes order by id').map((c) => [c.theme, c.updated_at]), start).toEqual(before.map((c) => [c.theme, c.updated_at]));
      expect(rows("select id from audit_events where action = 'theme.purge'"), start).toHaveLength(1);
    }
  } finally {
    db.$client.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
