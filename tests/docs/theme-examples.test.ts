// @vitest-environment jsdom
/**
 * Built-in theme example packages (S16b, D-164): docs/examples/<key>.theme.json is exactly the package
 * Admin → Themes → Export downloads for each built-in theme (`packageFromDefinition`, key `<key>-copy`,
 * "(copy)" names), and every example passes `validateThemePackage`. The MCP server serves these files
 * as resources and export_theme returns them for built-in keys.
 *
 * `npm run docs:theme-examples` runs this file with CC_WRITE_THEME_EXAMPLES=1 to (re)write the files;
 * otherwise it fails when a built-in theme changed and the files were not regenerated. It runs under
 * jsdom because the client theme definitions import their pictures.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { definitionFromPackage, packageFromDefinition } from '../../src/client/themes/custom.tsx';
import { THEMES } from '../../src/client/themes/registry.ts';
import { translate } from '../../src/shared/i18n/index.ts';
import { THEME_KEYS } from '../../src/shared/themes.ts';
import { validateThemePackage } from '../../src/shared/themePackage/validate.ts';
import { type PictureManifest, pictureFile } from '../../src/shared/themePackage/bundle.ts';
import { PICTURE_SLOTS, SLOTS, type SlotSpec } from '../../src/shared/themePackage/slots.ts';
import { PICTURE_BASES } from '../../src/shared/themePackage/recolour.ts';
import { validateThemeBundle } from '../../src/server/modules/themes/bundle.ts';
import { writeBundleZip } from '../../src/server/modules/themes/bundleZip.ts';

const EXAMPLES = join(import.meta.dirname, '..', '..', 'docs', 'examples');
const lf = (s: string) => s.replace(/\r\n/gu, '\n');

/** The same key and names as the admin page's Export button (src/client/routes/admin/Themes.tsx). */
function render(key: (typeof THEME_KEYS)[number]): string {
  const pkg = packageFromDefinition(THEMES[key], { key: `${key}-copy`, copyOf: (l, name) => translate(l, 'themes.export.copyName', { name }) });
  return `${JSON.stringify(pkg, null, 2)}\n`;
}

describe('built-in theme examples (D-164)', () => {
  it('docs/examples/<key>.theme.json is current for every built-in theme (run npm run docs:theme-examples)', () => {
    for (const key of THEME_KEYS) {
      const file = join(EXAMPLES, `${key}.theme.json`);
      const want = render(key);
      if (process.env.CC_WRITE_THEME_EXAMPLES === '1') writeFileSync(file, want);
      expect(lf(readFileSync(file, 'utf8')), key).toBe(want);
    }
  });

  it('S59: built-in bundle manifests and examples drift with each slot', async () => {
    // Derive the manifest from the files, not THEMES[key].pictures (which already reads theme.json).
    for (const key of THEME_KEYS) {
      const folder = join(import.meta.dirname, '../../src/client/themes', key);
      const pictures: PictureManifest = {};
      const contents = new Map<string, Buffer>();
      const files = new Set(readdirSync(join(folder, 'pictures')).filter((name) => name.endsWith('.webp')));
      const ref = (id: string) => {
        const name = `${id}.webp`;
        if (!files.delete(name)) return null;
        const file = pictureFile(id);
        contents.set(file, readFileSync(join(folder, 'pictures', name)));
        return { file };
      };
      for (const slot of PICTURE_SLOTS) {
        const { count } = SLOTS[slot] as SlotSpec;
        if (count) {
          const refs = Array.from({ length: count }, (_, index) => ref(`${slot}.${index}`));
          const present = refs.filter((r) => r !== null);
          expect(refs.slice(0, present.length), `${key}: ${slot} has a gap`).toEqual(present);
          if (present.length) pictures[slot] = present;
        } else {
          const single = ref(slot);
          if (single) pictures[slot] = single;
        }
      }
      expect([...files], `${key}: unrecognised artwork`).toEqual([]);
      const { sceneEdges } = THEMES[key];
      const pkg = {
        ...JSON.parse(render(key)) as Record<string, unknown>,
        pictures,
        ...(pictures.topBand ? { bandColor: PICTURE_BASES[key].bar.band } : {}),
        ...(sceneEdges ? { sceneEdges } : {}),
      };
      const manifest = JSON.stringify(pkg, null, 2) + '\n';
      const manifestPath = join(folder, 'theme.json');
      const examplePath = join(EXAMPLES, `${key}.cctheme`);
      contents.set('theme.json', Buffer.from(manifest));
      const zip = writeBundleZip(contents);
      if (process.env.CC_WRITE_THEME_EXAMPLES === '1') {
        writeFileSync(manifestPath, manifest);
        writeFileSync(examplePath, zip);
      }
      expect(lf(readFileSync(manifestPath, 'utf8')), key).toBe(manifest);
      expect(readFileSync(examplePath).equals(zip), key).toBe(true);
      const uploaded = await validateThemeBundle(contents);
      expect(uploaded.pkg, JSON.stringify(uploaded.report.errors)).not.toBeNull();
      expect(uploaded.report.errors, key).toEqual([]);
      for (const picture of uploaded.assets) expect(picture.bytes.equals(contents.get(picture.file)!), picture.file).toBe(true);
      const assetHashes = Object.fromEntries(uploaded.assets.map((a) => [a.id, a.lock.sha256]));
      const copy = definitionFromPackage({ ...uploaded.pkg, assetHashes, revision: 1 }, 'preview');
      expect(copy?.derivedTokens?.band, key).toBe(PICTURE_BASES[key].bar.band);
      expect(copy?.sceneEdges, key).toEqual(THEMES[key].sceneEdges);
    }
  }, 30_000);

  it('every example package passes validateThemePackage', () => {
    const files = readdirSync(EXAMPLES).filter((f) => f.endsWith('.theme.json'));
    expect(files.length).toBeGreaterThanOrEqual(THEME_KEYS.length + 1);
    for (const f of files) {
      const { report } = validateThemePackage(readFileSync(join(EXAMPLES, f), 'utf8'));
      expect(report.errors, f).toEqual([]);
    }
  });
});
