/**
 * The theme purge (S58a, D-337, D-338): what was removed stays removed. Looks in the sources of the app and in the
 * generated package schema. The built client is checked by `npm run build` itself (`scripts/removed-names.ts`, the
 * same list of names): a test here would read whatever build happens to lie in `dist/`. That check is tested here.
 * Two names cannot be searched for as plain words: `animals` is also a family of avatars and `classroom` an access
 * class, so those are checked as theme keys; `peppermint` is an ordinary word of the spelling lists.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { REMOVED_NAMES as REMOVED, removedNamesIn } from '../../scripts/removed-names.ts';
import { THEMES } from '../../src/client/themes/registry.ts';
import { DEFAULT_THEME, isThemeKey, THEME_KEYS } from '../../src/shared/themes.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const SCHEMA = readFileSync(join(ROOT, 'docs', 'theme-package.schema.json'), 'utf8');

describe('what the theme purge removed', () => {
  it('no source file names it', () => {
    const files = ['src', 'scripts'].flatMap((d) => readdirSync(join(ROOT, d), { recursive: true, encoding: 'utf8' }).map((f) => join(ROOT, d, f))).filter((f) => /\.(?:tsx?|css|html|json)$/u.test(f) && !/wordsLarge|removed-names/u.test(f));
    expect(files.length).toBeGreaterThan(300);
    expect(files.filter((f) => REMOVED.test(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f))).toEqual([]);
  });

  it('the v2 package schema has no legacy drawing fields, and its bases are the six themes', () => {
    expect(SCHEMA).not.toMatch(REMOVED);
    const { properties } = JSON.parse(SCHEMA) as { properties: Record<string, { enum?: string[] }> };
    expect(properties.base!.enum).toEqual([...THEME_KEYS]);
    for (const field of ['art', 'scene', 'frame', 'mascotName', 'decoOpacity']) expect(properties, field).not.toHaveProperty(field);
    // V2 accepts bounded preset names and density only, never a path or inline drawing.
    expect(properties.ambient).toEqual({
      type: 'object',
      properties: {
        behaviour: { description: expect.any(String), type: 'string', enum: ['fall', 'rise', 'drift', 'twinkle'] },
        density: { description: expect.any(String), type: 'string', enum: ['few', 'normal', 'many'] },
        moves: {
          description: expect.any(String), maxItems: 4, type: 'array',
          items: { type: 'string', enum: ['automatic', 'drift', 'rise', 'fall', 'twinkle', 'flap', 'swim', 'pulse', 'sway', 'spin', 'bob'] },
        },
      },
      additionalProperties: false,
    });
  });

  it('animals and classroom are no theme keys, and only the six themes have a folder', () => {
    for (const key of ['animals', 'classroom']) {
      expect(isThemeKey(key), key).toBe(false);
      expect(THEMES, key).not.toHaveProperty(key);
      expect(existsSync(join(ROOT, 'src', 'client', 'themes', key)), key).toBe(false);
    }
    expect(Object.keys(THEMES)).toEqual([...THEME_KEYS]);
    expect(DEFAULT_THEME).toBe('explorer');
  });
});

describe('the check of the built client (npm run build)', () => {
  let dir = '';
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const build = (files: Record<string, string>) => {
    dir = mkdtempSync(join(tmpdir(), 'cc-removed-'));
    mkdirSync(join(dir, 'assets'));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    return removedNamesIn(dir);
  };

  it('is part of the build', () => {
    expect((JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts.build).toMatch(/vite build && .*node scripts\/removed-names\.ts/u);
  });

  it('finds a removed name, a removed theme key, an old frame class and a removed mascot’s picture', () => {
    expect(build({ 'assets/app-1.js': 'const a={"theme.animals":"Animals"}', 'assets/app-1.css': '.cc-frame__edge{}', 'assets/x-1.js': 'throw Error("MASCOT_FROM_UNUSED")', 'assets/old-1.css': '[data-theme="classroom"]{}', 'assets/findik-idle-1.webp': '' })).toEqual([
      'assets/app-1.css: cc-frame',
      'assets/app-1.js: theme.animals',
      'assets/findik-idle-1.webp: a picture of a removed mascot',
      'assets/old-1.css: data-theme="classroom',
      'assets/x-1.js: MASCOT_FROM_UNUSED',
    ]);
  });

  it('leaves the avatar family, the access class, today’s frames and the spelling lists alone', () => {
    expect(build({ 'index.html': '<div data-cc-framed></div>', 'assets/app-1.js': 'f={family:"animals",access:"classroom",sel:"[data-cc-framed]"}', 'assets/largeWords-CAxdv9T4.js': 'peppermint' })).toEqual([]);
  });
});
