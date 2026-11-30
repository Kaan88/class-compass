/** CPT-1 / D-219 (Astra review 2026-11-30): the seq counter and `accepted_at` upgrade an existing ledger in place and backfill from what is there. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { expect, it } from 'vitest';
import { MIGRATIONS_DIR, openDatabase } from '../../src/server/db/client.ts';

const TAG = '0047_s38ab_review_fixes';

it('upgrades the ledger without losing a row: accepted_at comes from the command log (else the tap time), the counter starts at the highest number', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-mig-0046-'));
  const db = openDatabase(':memory:');
  const sqlite = db.$client;
  try {
    const journalPath = path.join('meta', '_journal.json');
    const journal = JSON.parse(fs.readFileSync(path.join(MIGRATIONS_DIR, journalPath), 'utf8')) as { entries: Array<{ tag: string }> };
    const at = journal.entries.findIndex(({ tag }) => tag === TAG);
    expect(at).toBeGreaterThan(0);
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
      insert into classes (id, school_year_id, name, created_at, updated_at) values ('class', 'year', '3-Q', 1, 1), ('class2', 'year', '3-R', 1, 1);
      insert into subjects (id, name, created_at, updated_at) values ('subject', '{"en":"English"}', 1, 1);
      insert into teaching_contexts (id, teacher_id, class_id, subject_id, active_from, created_at)
        values ('context', 'teacher', 'class', 'subject', 1, 1), ('empty', 'teacher', 'class2', 'subject', 1, 1);
      insert into students (id, full_name, name_fold, avatar_hue, created_at, updated_at)
        values ('s1', 'Ada Kurgu', 'ada kurgu', 180, 1, 1), ('s2', 'Bora Kurgu', 'bora kurgu', 90, 1, 1);
      insert into class_point_rules (id, context_id, label_json, icon, value, sort_order, created_by, created_at, updated_at)
        values ('rule', 'context', '{"en":"Raised hand"}', 'star', 1, 0, 'teacher', 1, 1);
      insert into command_log (op_id, actor_key, type, request_hash, result_json, created_at)
        values ('batch-logged', 'user:teacher', 'classPoints.give', 'h', '{}', 5000);
      insert into class_point_events (id, batch_id, context_id, student_id, rule_id, seq, value, label_snapshot_json, icon_snapshot, occurred_at, local_date, given_by)
        values ('e1', 'batch-logged', 'context', 's1', 'rule', 1, 1, '{}', 'star', 4000, '2026-11-09', 'teacher'),
               ('e2', 'batch-unlogged', 'context', 's2', 'rule', 2, 1, '{}', 'star', 6000, '2026-11-09', 'teacher');
      insert into class_point_resets (id, batch_id, context_id, student_id, after_seq, reset_at, reset_by)
        values ('r1', 'reset', 'context', 's1', 7, 7000, 'teacher');
    `);
    const before = sqlite.prepare('select id, batch_id, seq, value, occurred_at from class_point_events order by seq').all();

    through(at + 1);

    expect(sqlite.prepare('select id, batch_id, seq, value, occurred_at from class_point_events order by seq').all()).toEqual(before);
    expect(sqlite.prepare('select id, accepted_at from class_point_events order by seq').all()).toEqual([
      { id: 'e1', accepted_at: 5000 }, // the command log's arrival time
      { id: 'e2', accepted_at: 6000 }, // no log row: the tap time
    ]);
    // The highest number in use: the reset boundary 7 is above the events. A class+subject with no ledger gets no row.
    expect(sqlite.prepare('select context_id, last_seq from class_point_seq').all()).toEqual([{ context_id: 'context', last_seq: 7 }]);
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
  } finally {
    sqlite.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
