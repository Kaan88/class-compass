/**
 * S43 (D-231, ACC-2): upgrading a pre-S43 database keeps existing notifications and only adds
 * the sign-in counter and summary tables and their index. Fictional data only.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { expect, it } from 'vitest';
import { MIGRATIONS_DIR, openDatabase } from '../../src/server/db/client.ts';

const BEFORE = '0039_s39_session_device';
const TAG = '0040_s43_signin_alerts';

it('upgrades 0039 to 0040 without changing existing schema or notifications', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-mig-0040-'));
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

    sqlite.prepare('insert into users (id, login, display_name, role, password_hash, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?)')
      .run('fixture-admin', 'migration.admin', 'Test Administrator', 'admin', 'fixture-not-a-hash', 1, 1);
    sqlite.prepare('insert into notifications (id, user_id, category, entity, entity_id, local_date, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('fixture-notice', 'fixture-admin', 'emailChanged', 'user', 'fixture-admin', '2026-11-30', 2, 2);
    const notices = () => sqlite.prepare('select * from notifications order by id').all();
    const schema = () => sqlite.prepare("select type, name, sql from sqlite_schema where name not glob 'sqlite_*' order by name").all() as { type: string; name: string; sql: string }[];
    const before = schema();
    const originalNotices = notices();

    through(at + 1);
    const newObjects = new Set(['sign_in_events', 'sign_in_summaries', 'sign_in_summaries_date_uq']);
    const after = schema();
    expect(after.filter(({ name }) => !newObjects.has(name))).toEqual(before);
    expect(after.filter(({ name }) => newObjects.has(name)).map(({ name, type }) => ({ name, type }))).toEqual([
      { name: 'sign_in_events', type: 'table' },
      { name: 'sign_in_summaries', type: 'table' },
      { name: 'sign_in_summaries_date_uq', type: 'index' },
    ]);
    expect(notices()).toEqual(originalNotices);
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
  } finally {
    sqlite.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
