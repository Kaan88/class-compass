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
import { packageFromDefinition } from '../../src/client/themes/custom.tsx';
import { THEMES } from '../../src/client/themes/registry.ts';
import { translate } from '../../src/shared/i18n/index.ts';
import { THEME_KEYS } from '../../src/shared/themes.ts';
import { validateThemePackage } from '../../src/shared/themePackage/validate.ts';
import { type PictureManifest, pictureFile } from '../../src/shared/themePackage/bundle.ts';
import { PICTURE_SLOTS } from '../../src/shared/themePackage/slots.ts';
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
    // Built-in art ships byte-for-byte. A separately imported copy takes the upload encoder.
    for (const key of THEME_KEYS) {
      const folder = join(import.meta.dirname, '../../src/client/themes', key);
      const pictures: PictureManifest = {};
      const contents = new Map<string, Buffer>();
      for (const slot of PICTURE_SLOTS) {
        const url = THEMES[key].pictures[slot];
        if (!url) continue;
        const ref = (src: string, id: string) => {
          const file = pictureFile(id);
          contents.set(file, readFileSync(join(folder, 'pictures', src.split('/').at(-1)!)));
          return { file };
        };
        pictures[slot] = typeof url === 'string' ? ref(url, slot) : url.map((src, i) => ref(src, `${slot}.${i}`));
      }
      const pkg = { ...JSON.parse(render(key)) as Record<string, unknown>, pictures };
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
      const result = await validateThemeBundle(contents, true);
      expect(result.pkg, JSON.stringify(result.report.errors)).not.toBeNull();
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
