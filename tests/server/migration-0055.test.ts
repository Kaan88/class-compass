/** D-359: links opened before 0055 count as visited, so no child who already uses the page is offered the tour. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { expect, it } from 'vitest';
import { MIGRATIONS_DIR, openDatabase } from '../../src/server/db/client.ts';

const TAG = '0055_first_visit';

it('upgrades to 0055: a used link keeps its time as the first visit, an unused one stays new', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-mig-0055-'));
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
      insert into students (id, full_name, name_fold, avatar_hue, created_at, updated_at)
        values ('ada', 'Ada Kurgu', 'ada kurgu', 180, 1, 1), ('can', 'Can Kurgu', 'can kurgu', 90, 1, 1);
      insert into student_links (id, student_id, token_hash, generation, created_at, last_used_at)
        values ('used', 'ada', 'hash-a', 1, 1, 7), ('unused', 'can', 'hash-b', 1, 1, null);
    `);
    const before = sqlite.prepare('select * from student_links order by id').all() as object[];
    through(at + 1);
    expect(sqlite.prepare('select * from student_links order by id').all()).toEqual([
      { ...before[0], first_visit_at: null },
      { ...before[1], first_visit_at: 7 },
    ]);
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
  } finally {
    sqlite.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
