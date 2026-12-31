/**
 * Single-owner tables (CONVENTIONS; audit finding 3): only `avatars/pictures.ts` reads or writes
 * `avatar_pictures` (S24, D-184) and only `school/closures.ts` reads or writes `school_closures`
 * (S25b, D-186), and only `classPoints/service.ts` and `ledger.ts` the ledger tables, `classPoints/steps.ts` the reward step tables (S38a/b, D-219, D-221).
 * Other modules ask the owner's exported helpers. The generic erasure, exports and the
 * import revert may name a table as a string; none may use its Drizzle table object.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(import.meta.dirname, '../../src/server');
const OWNERS: Record<string, string[]> = {
  avatarPictures: ['modules/avatars/pictures.ts'],
  schoolClosures: ['modules/school/closures.ts'],
  classPointRules: ['modules/classPoints/service.ts'],
  // The ledger is written in service.ts and read (totals, peaks) in ledger.ts.
  classPointEvents: ['modules/classPoints/service.ts', 'modules/classPoints/ledger.ts'],
  classPointResets: ['modules/classPoints/service.ts', 'modules/classPoints/ledger.ts'],
  // The durable seq counter (Astra review 2026-11-30): handed out in ledger.ts only.
  classPointSeq: ['modules/classPoints/ledger.ts'],
  // S38b: the reward steps and what children reached.
  classPointSteps: ['modules/classPoints/steps.ts'],
  classPointReached: ['modules/classPoints/steps.ts'],
  // S38c: the character library, the pictures a step offers and the children's choices.
  classPointCharacters: ['modules/classPoints/characters.ts'],
  classPointPictures: ['modules/classPoints/characters.ts'],
  classPointStepPictures: ['modules/classPoints/characters.ts'],
  classPointChoices: ['modules/classPoints/characters.ts'],
  themeAssets: ['modules/themes/assets.ts'],
  themeBuilds: ['modules/themes/builds/service.ts'],
  themeBuildPictures: ['modules/themes/builds/service.ts'],
  themeBuildJobs: ['modules/themes/builds/service.ts'],
  themeDesigns: ['modules/themes/builds/design.ts'],
  themeRevisions: ['modules/themes/assets.ts', 'modules/themes/service.ts'],
};

function serverFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? serverFiles(p) : /\.tsx?$/u.test(e.name) ? [p] : [];
  });
}

describe('single-owner tables (audit finding 3: these tables are read only by their owners)', () => {
  it('no server file other than the owner (and the schema) imports the table object', () => {
    const offenders: string[] = [];
    for (const file of serverFiles(SRC)) {
      const rel = path.relative(SRC, file).split(path.sep).join('/');
      if (rel === 'db/schema.ts') continue;
      const text = fs.readFileSync(file, 'utf8');
      // The names a file imports from the schema (multi-line import lists included).
      const imported = [...text.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*'[^']*db\/schema\.ts'/gu)].flatMap((m) => m[1]!.split(',').map((n) => n.trim().replace(/^type\s+/u, '')));
      for (const [table, owner] of Object.entries(OWNERS)) if (!owner.includes(rel) && imported.includes(table)) offenders.push(`${rel} uses ${table}`);
    }
    expect(offenders).toEqual([]);
  });
});
