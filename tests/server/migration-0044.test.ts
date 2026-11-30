/** CPT-12 / D-223: the earned-character snapshot column upgrades an existing S38b database in place. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { expect, it } from 'vitest';
import { MIGRATIONS_DIR, openDatabase } from '../../src/server/db/client.ts';

const BEFORE = '0043_s38b_reward_steps';
const TAG = '0044_s38c_earned_characters';

it('upgrades 0043 to 0044 without changing existing rewards, pictures, links or choices', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-mig-0044-'));
  const db = openDatabase(':memory:');
  const sqlite = db.$client;
  try {
    const journalPath = path.join('meta', '_journal.json');
    const journal = JSON.parse(fs.readFileSync(path.join(MIGRATIONS_DIR, journalPath), 'utf8')) as { entries: Array<{ tag: string }> };
    const at = journal.entries.findIndex(({ tag }) => tag === TAG);
    expect(at).toBeGreaterThan(0);
    expect(journal.entries[at - 1]?.tag).toBe(BEFORE);
    fs.mkdirSync(path.join(folder, 'meta'));
    for (const { tag } of journal.entries.slice(0, at + 1)) {
      fs.copyFileSync(path.join(MIGRATIONS_DIR, `${tag}.sql`), path.join(folder, `${tag}.sql`));
    }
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
      insert into class_point_steps (id, context_id, threshold, kind, label_json, created_by, created_at, updated_at)
        values ('step', 'context', 6, 'character', '{}', 'teacher', 1, 1);
      insert into class_point_reached (id, context_id, student_id, step_id, reached_at, kind_snapshot, threshold_snapshot, label_snapshot_json)
        values ('reach', 'context', 'student', 'step', 2, 'character', 6, '{}');
      insert into class_point_pictures (id, owner_user_id, starter_key, name_json, starting)
        values ('picture', 'teacher', 'pebble', '{"en":"Pebble Bot"}', 1);
      insert into class_point_step_pictures values ('step', 'picture');
      insert into class_point_choices (context_id, student_id, picture_id, chosen_at) values ('context', 'student', 'picture', 2);
    `);
    const data = () => ['class_point_steps', 'class_point_pictures', 'class_point_step_pictures', 'class_point_choices']
      .map((table) => sqlite.prepare(`select * from ${table}`).all());
    const schemaWithoutReached = () => sqlite.prepare("select type, name, sql from sqlite_schema where name not glob 'sqlite_*' and name != 'class_point_reached' order by name").all();
    const original = data();
    const schema = schemaWithoutReached();
    const columns = sqlite.pragma('table_info(class_point_reached)') as object[];
    const reached = sqlite.prepare('select * from class_point_reached').get() as Record<string, unknown>;

    through(at + 1);
    expect(data()).toEqual(original);
    expect(schemaWithoutReached()).toEqual(schema);
    expect(sqlite.pragma('table_info(class_point_reached)')).toEqual([
      ...columns, expect.objectContaining({ name: 'picture_ids_snapshot_json', type: 'TEXT', notnull: 0 }),
    ]);
    expect(sqlite.prepare('select * from class_point_reached').all()).toEqual([{ ...reached, picture_ids_snapshot_json: null }]);
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
  } finally {
    sqlite.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
