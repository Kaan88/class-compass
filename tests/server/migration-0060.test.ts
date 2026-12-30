/** THM-9 / THM-10: migrate the old allowance once without losing builds or jobs. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { expect, it } from 'vitest';
import { MIGRATIONS_DIR, openDatabase } from '../../src/server/db/client.ts';
import { connectionSettings } from '../../src/server/modules/aiConnections/service.ts';

it.each(['new', '0051', '0059 default', '0059 custom'])('sets the default to 60 on %s and preserves non-default limits', (scenario) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-mig-0060-'));
  const db = openDatabase(path.join(folder, 'throwaway.sqlite'));
  const sqlite = db.$client;
  try {
    const journalPath = path.join('meta', '_journal.json');
    const journal = JSON.parse(fs.readFileSync(path.join(MIGRATIONS_DIR, journalPath), 'utf8')) as { entries: Array<{ idx: number; tag: string }> };
    const through = (last: number) => {
      const entries = journal.entries.filter(({ idx }) => idx <= last);
      fs.mkdirSync(path.join(folder, 'meta'), { recursive: true });
      for (const { tag } of entries) fs.copyFileSync(path.join(MIGRATIONS_DIR, `${tag}.sql`), path.join(folder, `${tag}.sql`));
      fs.writeFileSync(path.join(folder, journalPath), JSON.stringify({ ...journal, entries }));
      migrate(db, { migrationsFolder: folder });
    };
    const builds = scenario.startsWith('0059');
    if (scenario !== 'new') {
      through(builds ? 59 : 51);
      sqlite.exec('insert into ai_connection_settings (id, updated_at) values (1, 7)');
    }
    const limit = () => sqlite.prepare('select picture_daily_limit from ai_connection_settings').pluck().get();
    const tables = ['theme_builds', 'theme_build_pictures', 'theme_build_jobs'];
    const rows = () => tables.map((table) => sqlite.prepare(`select * from ${table}`).get() as Record<string, unknown>);
    if (builds) {
      expect(limit()).toBe(20);
      if (scenario === '0059 custom') sqlite.exec('update ai_connection_settings set picture_daily_limit = 150');
      sqlite.exec(`
        insert into theme_builds (id, key, package_json, texts_json, created_at, updated_at) values ('build', 'plain', '{}', '{}', 1, 1);
        insert into theme_build_pictures (build_id, picture, note) values ('build', 'counter.empty', 'a wooden shape');
        insert into theme_build_jobs (build_id, picture, request_id, op_id, state, reserved_day)
          values ('build', 'counter.empty', 'op', 'op', 'ready', '2026-12-30');
      `);
    }
    const previous = builds ? rows() : [];
    through(60);
    if (scenario === 'new') {
      expect(connectionSettings(db).pictureDailyLimit).toBe(60);
      sqlite.exec('insert into ai_connection_settings (id, updated_at) values (1, 7)');
    }
    expect(limit()).toBe(scenario === '0059 custom' ? 150 : 60);
    if (builds) {
      expect(rows()).toEqual(previous.map((row, i) =>
        i === 1 ? { ...row, refused_file: null } : i === 2 ? { ...row, maker_identity: null, after_seq: null } : row));
    }
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
    // An administrator may deliberately set it to 20 after the upgrade.
    sqlite.exec('update ai_connection_settings set picture_daily_limit = 20');
    through(60);
    expect(limit()).toBe(20);
  } finally {
    sqlite.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
