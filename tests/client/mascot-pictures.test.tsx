/**
 * Mascot pictures (S52, D-305; S57, D-320): one transparent WebP per pose in each theme's own folder, drawn as an
 * <img> by <Mascot> and by the illustrations that have no picture of their own; an imported theme has its base's.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import sharp from 'sharp';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { Mascot, ThemeIllustration } from '../../src/client/themes/index.tsx';
import { removeCustomTheme, THEMES } from '../../src/client/themes/registry.ts';
import { ILLUSTRATIONS, MASCOT_POSES } from '../../src/client/themes/types.ts';
import { registerThemePackage } from '../../src/client/themes/custom.tsx';
import { THEME_KEYS } from '../../src/shared/themes.ts';
import { ILLUSTRATION_POSE_FALLBACK, SLOTS } from '../../src/shared/themePackage/slots.ts';

const harbour = (over: object = {}) => ({ ...(JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'docs', 'examples', 'harbour.theme.json'), 'utf8')) as Record<string, any>), ...over });
const THEMES_DIR = join(import.meta.dirname, '..', '..', 'src', 'client', 'themes');

afterEach(() => removeCustomTheme('harbour'));

describe('picture mascots', () => {
  it('each theme ships its five poses as small transparent WebP files, 512 x 512', async () => {
    for (const key of THEME_KEYS) {
      const dir = join(THEMES_DIR, key, 'pictures');
      const files = readdirSync(dir).filter((f) => f.startsWith('mascot.')).map((f) => join(dir, f));
      expect(files, key).toHaveLength(MASCOT_POSES.length);
      for (const f of files) {
        expect(statSync(f).size, f).toBeLessThanOrEqual(SLOTS['mascot.idle'].maxBytes);
        const meta = await sharp(f).metadata();
        expect([meta.format, meta.width, meta.height, meta.hasAlpha], f).toEqual(['webp', 512, 512, true]);
      }
    }
  });

  it('no two poses and no two themes share a mascot picture', () => {
    const all = THEME_KEYS.flatMap((key) => MASCOT_POSES.map((p) => THEMES[key].pictures[`mascot.${p}`]));
    expect(all.every(Boolean)).toBe(true);
    expect(new Set(all).size).toBe(THEME_KEYS.length * MASCOT_POSES.length);
  });

  it('<Mascot> draws an <img> of the pose, decorative unless labelled, with an explicit size', () => {
    for (const key of THEME_KEYS) {
      for (const pose of MASCOT_POSES) {
        const html = renderToStaticMarkup(createElement(Mascot, { theme: key, pose, size: 72 }));
        expect(html, `${key} ${pose}`).toContain('<img ');
        expect(html).toContain('width="72"');
        expect(html).toContain('height="72"');
        expect(html).toContain('alt=""');
        expect(html).toContain('aria-hidden="true"');
        expect(html).toContain(`data-pose="${pose}"`);
      }
    }
    const labelled = renderToStaticMarkup(createElement(Mascot, { theme: 'explorer', label: 'Compy', lazy: true }));
    expect(labelled).toContain('alt="Compy"');
    expect(labelled).not.toContain('aria-hidden');
    expect(labelled).toContain('loading="lazy"');
  });

  it.each(THEME_KEYS)('a package on %s draws its mascot and illustrations, never another theme’s (S58a, D-338)', (base) => {
    const def = registerThemePackage(harbour({ base }), 'enabled')!;
    const { pictures } = THEMES[base];
    for (const pose of MASCOT_POSES) expect(renderToStaticMarkup(createElement(Mascot, { theme: 'harbour', pose })), pose).toContain(`src="${pictures[`mascot.${pose}`]!}"`);
    for (const name of ILLUSTRATIONS) {
      const src = pictures[`illustration.${name}`] ?? pictures[`mascot.${ILLUSTRATION_POSE_FALLBACK[`illustration.${name}`]!}`];
      expect(src, name).toBeTruthy();
      expect(renderToStaticMarkup(createElement(ThemeIllustration, { theme: 'harbour', name })), name).toContain(`src="${src!}"`);
    }
    expect(def.sceneEdges).toEqual(THEMES[base].sceneEdges);
    expect(def.mascotNameKey).toBe(THEMES[base].mascotNameKey);
  });
});
