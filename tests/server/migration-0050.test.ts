/** CPT-12 / S51 (D-303): the built-in group key upgrades an existing S50 database in place, without a table rebuild. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { expect, it } from 'vitest';
import { MIGRATIONS_DIR, openDatabase } from '../../src/server/db/client.ts';

const BEFORE = '0049_s47_student_page';
const TAG = '0050_s51_character_art';

it('upgrades 0049 to 0050 without changing existing groups, pictures, links or choices', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-mig-0050-'));
  const db = openDatabase(':memory:');
  const sqlite = db.$client;
  try {
    const journalPath = path.join('meta', '_journal.json');
    const journal = JSON.parse(fs.readFileSync(path.join(MIGRATIONS_DIR, journalPath), 'utf8')) as { entries: Array<{ tag: string }> };
    const at = journal.entries.findIndex(({ tag }) => tag === TAG);
    expect(at).toBeGreaterThan(0);
    expect(journal.entries[at - 1]?.tag).toBe(BEFORE);
    fs.mkdirSync(path.join(folder, 'meta'));
    for (const { tag } of journal.entries.slice(0, at + 1)) fs.copyFileSync(path.join(MIGRATIONS_DIR, `${tag}.sql`), path.join(folder, `${tag}.sql`));
    const through = (end: number) => {
      fs.writeFileSync(path.join(folder, journalPath), JSON.stringify({ ...journal, entries: journal.entries.slice(0, end) }));
      migrate(db, { migrationsFolder: folder });
    };
    through(at);

    sqlite.exec(`
      insert into users (id, login, display_name, role, password_hash, created_at, updated_at)
        values ('teacher', 'test.teacher', 'Test Teacher', 'teacher', 'fixture-not-a-hash', 1, 1);
      insert into school_years (id, name, starts_on, ends_on, created_at, updated_at)
        values ('year', 'Test year', '2026-09-01', '2027-06-30', 1, 1);
      insert into classes (id, school_year_id, name, created_at, updated_at) values ('class', 'year', '3-Q', 1, 1);
      insert into subjects (id, name, created_at, updated_at) values ('subject', '{"en":"English"}', 1, 1);
      insert into teaching_contexts (id, teacher_id, class_id, subject_id, active_from, created_at)
        values ('context', 'teacher', 'class', 'subject', 1, 1);
      insert into students (id, full_name, name_fold, avatar_hue, created_at, updated_at)
        values ('student', 'Ada Kurgu', 'ada kurgu', 180, 1, 1);
      insert into class_point_characters (id, owner_user_id, name_json) values ('group', 'teacher', '{"en":"Garden friends"}');
      insert into class_point_pictures (id, owner_user_id, starter_key, name_json, character_id, stage, starting)
        values ('picture', 'teacher', 'pebble', '{"en":"Pebble Bot"}', 'group', 1, 1);
      insert into class_point_steps (id, context_id, threshold, kind, label_json, created_by, created_at, updated_at)
        values ('step', 'context', 6, 'character', '{}', 'teacher', 1, 1);
      insert into class_point_step_pictures values ('step', 'picture');
      insert into class_point_choices (context_id, student_id, picture_id, chosen_at) values ('context', 'student', 'picture', 2);
    `);
    const data = () => ['class_point_pictures', 'class_point_step_pictures', 'class_point_choices'].map((table) => sqlite.prepare(`select * from ${table}`).all());
    const schemaOthers = () => sqlite.prepare("select type, name, sql from sqlite_schema where name not glob 'sqlite_*' and tbl_name != 'class_point_characters' order by name").all();
    const original = data();
    const schema = schemaOthers();
    const columns = sqlite.pragma('table_info(class_point_characters)') as object[];

    through(at + 1);
    expect(data()).toEqual(original);
    expect(schemaOthers()).toEqual(schema);
    expect(sqlite.pragma('table_info(class_point_characters)')).toEqual([...columns, expect.objectContaining({ name: 'starter_key', type: 'TEXT', notnull: 0 })]);
    expect(sqlite.prepare('select * from class_point_characters').all()).toEqual([{ id: 'group', owner_user_id: 'teacher', name_json: '{"en":"Garden friends"}', starter_key: null }]);
    // One built-in group per key and teacher; groups the teacher made (null key) are not limited.
    sqlite.exec(`insert into class_point_characters (id, owner_user_id, name_json, starter_key) values ('built-in', 'teacher', '{}', 'ember-dragon')`);
    sqlite.exec(`insert into class_point_characters (id, owner_user_id, name_json) values ('own-2', 'teacher', '{}')`);
    expect(() => sqlite.exec(`insert into class_point_characters (id, owner_user_id, name_json, starter_key) values ('twice', 'teacher', '{}', 'ember-dragon')`)).toThrow(/UNIQUE/u);
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
  } finally {
    sqlite.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
