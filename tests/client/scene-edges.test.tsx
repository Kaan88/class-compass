// @vitest-environment jsdom
/**
 * Scene edges (S57c, D-333; THM-2, THM-7): a picture theme may keep the outer parts of its scene on screen when the
 * screen is taller than the picture's own ratio. The same file is drawn again at each side and cut by a `clip-path`;
 * a theme without the value draws exactly one picture, as before, and a package never brings or inherits it.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setDisplay } from '../../src/client/lib/display.ts';
import { definitionFromPackage } from '../../src/client/themes/custom.tsx';
import { DecoLevelScope } from '../../src/client/themes/index.tsx';
import { removeCustomTheme, setCustomTheme, themeOf, THEMES } from '../../src/client/themes/registry.ts';
import { setReviewState } from '../../src/client/themes/reviewState.ts';
import { sceneEdgeClip, ThemeScene } from '../../src/client/themes/Scene.tsx';
import type { SceneEdgePoint } from '../../src/client/themes/types.ts';
import type { DecoLevel } from '../../src/shared/themePackage/slots.ts';
import type { ThemeKey } from '../../src/shared/themes.ts';

const html = (theme: ThemeKey, props: { contained?: boolean } = {}, level?: DecoLevel) => {
  const scene = createElement(ThemeScene, { theme, ...props });
  // React's static renderer puts a preload hint before the markup of a page with pictures; the app never does.
  return renderToStaticMarkup(level ? createElement(DecoLevelScope.Provider, { value: level }, scene) : scene).replace(/^<link rel="preload"[^>]*>/u, '');
};
const sceneOf = (key: ThemeKey) => themeOf(key).pictures!['scene.back']!;
const picture = (src: string) => `<img class="cc-scene__picture" src="${src}" width="1920" height="879" alt="" decoding="async" draggable="false"/>`;
/** Where an outline point stands when the screen cuts `shift` picture pixels off on each side. */
function xAt(x: SceneEdgePoint[0], shift: number): number {
  if (typeof x === 'number') return x;
  const next = x.findIndex(([s]) => s >= shift);
  if (next <= 0) return next === 0 ? x[0]![1] : x.at(-1)![1];
  const [s0, a] = x[next - 1]!;
  const [s1, b] = x[next]!;
  return a + ((b - a) * (shift - s0)) / (s1 - s0);
}

beforeEach(() => setDisplay({ theme: 'classroom', simpleLook: false }));
afterEach(() => {
  setReviewState({ on: false, level: null, patches: new Map() });
  setDisplay({ simpleLook: false });
});

describe('sceneEdges (S57c, D-333)', () => {
  it('a theme without the value keeps exactly its markup', () => {
    for (const key of ['explorer', 'deepsea'] as const)
      expect(html(key), key).toBe(`<div class="cc-scene cc-scene--picture" aria-hidden="true" data-testid="theme-scene" data-layers="1">${picture(sceneOf(key))}</div>`);
    for (const key of ['animals', 'classroom'] as const) {
      expect(html(key), key).toContain('cc-scene__layer');
      expect(html(key), key).not.toMatch(/cc-scene--edges|cc-scene__edge|<img/u);
    }
  });

  it('draws the same picture again at each side, never another file and never mirrored', () => {
    const out = html('football');
    expect(out).toContain('class="cc-scene cc-scene--picture cc-scene--edges"');
    expect(out).toContain(picture(sceneOf('football')));
    expect([...out.matchAll(/src="([^"]+)"/gu)].map((m) => m[1])).toEqual([sceneOf('football'), sceneOf('football'), sceneOf('football')]);
    expect([...out.matchAll(/data-side="(\w+)" style="clip-path:polygon\(/gu)].map((m) => m[1])).toEqual(['left', 'right']);
    expect(out).not.toMatch(/scale|transform/u);
    expect(html('football', { contained: true })).toContain('class="cc-scene cc-scene--picture cc-scene--edges cc-scene--contained"');
  });

  it('follows the level: with the scene at Balanced, nothing at Calm or under Simple look', () => {
    expect(html('football', {}, 'balanced')).toContain('cc-scene__edge');
    expect(html('football', {}, 'calm')).toBe('');
    setDisplay({ simpleLook: true });
    expect(html('football')).toBe('');
  });

  it('closes the outline along the outer edge and moves a point with the screen', () => {
    expect(sceneEdgeClip('left', [[192, 0], [96, 879]])).toBe('polygon(0% 0%, 10% 0%, 5% 100%, 0% 100%)');
    expect(sceneEdgeClip('right', [[1728, 0], [1728, 879]])).toBe('polygon(100% 0%, 90% 0%, 90% 100%, 100% 100%)');
    expect(sceneEdgeClip('left', [[[[0, 192], [96, 192], [192, 96]], 0], [192, 879]])).toBe(
      'polygon(0% 0%, calc(10% + clamp(-5%, ((50% - 50cqw) - 5%) * -1, 0%)) 0%, 10% 100%, 0% 100%)',
    );
  });

  it('every outline goes from the top to the bottom and the two sides never meet down to 13:10', () => {
    const themes = Object.values(THEMES).filter((d) => d.sceneEdges);
    expect(themes.map((d) => d.key)).toEqual(['football', 'popstage', 'strawberry-milk']);
    const narrowest = (1920 - 879 * 1.3) / 2;
    for (const def of themes) {
      const { left, right } = def.sceneEdges!;
      for (const line of [left, right]) {
        expect(line[0]![1]).toBe(0);
        expect(line.at(-1)![1]).toBe(879);
        for (const [x] of line) {
          if (typeof x === 'number') continue;
          expect(x[0]![0]).toBe(0);
          for (let i = 1; i < x.length; i++) expect(x[i]![0]).toBeGreaterThan(x[i - 1]![0]);
        }
      }
      for (const shift of [0, 100, 179, 257, 374, narrowest]) {
        const inner = Math.max(...left.map(([x]) => xAt(x, shift)));
        const outer = Math.min(...right.map(([x]) => xAt(x, shift)));
        expect(outer - 2 * shift - inner, `${def.key} at a shift of ${shift}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('Pop Stage’s two outlines do not cross between the sampled widths (S57e, D-335)', () => {
    const { left, right } = THEMES.popstage.sceneEdges!;
    expect(left.map(([, y]) => y)).toEqual(right.map(([, y]) => y));
    for (const [i, [lx, y]] of left.entries()) {
      const rx = right[i]![0];
      // At equal heights both x positions are piecewise linear in the cut. Checking their combined
      // knots covers widths in between too; the horizontal segment at the stage line is intentional.
      const cutsOf = (x: SceneEdgePoint[0]) => typeof x === 'number' ? [] : x.map(([cut]) => cut);
      const cuts = [0, ...cutsOf(lx), ...cutsOf(rx)];
      for (const cut of cuts)
        expect(xAt(rx, cut) - 2 * cut - xAt(lx, cut), `cut ${cut}, y=${y}`).toBeGreaterThanOrEqual(-1e-9);
    }
  });

  it('Pop Stage joins similar floor colours at the chosen cuts (S57e, D-335)', async () => {
    const { left, right } = THEMES.popstage.sceneEdges!;
    const path = join(import.meta.dirname, '../../src/client/themes/popstage/pictures/scene.back.webp');
    const { data, info } = await sharp(path).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const [floorLeft, floor] = left.at(-2)!;
    const [floorRight] = right.at(-2)!;
    const meanStep = (a: number, b: number) => {
      let sum = 0;
      for (let y = floor; y < info.height; y++) {
        const from = (y * info.width + Math.round(a - 0.5)) * info.channels;
        const to = (y * info.width + Math.round(b + 0.5)) * info.channels;
        for (let c = 0; c < info.channels; c++) sum += Math.abs(data[from + c]! - data[to + c]!);
      }
      return sum / ((info.height - floor) * info.channels);
    };
    for (const cut of [116, 140, 156, 169, 179, 220, 257, 374]) {
      const a = xAt(floorLeft, cut);
      const b = xAt(floorRight, cut);
      const seams = b - 2 * cut - a < 1 ? [meanStep(a, b)] : [meanStep(a, a + cut), meanStep(b - cut, b)];
      // Measured across the whole floor on either side of each join, in 8-bit RGB levels.
      expect(Math.max(...seams), `cut ${cut}`).toBeLessThanOrEqual(22);
    }
  });

  it('is not part of a package, and another theme’s pictures over Football drop it', () => {
    const ocean = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'docs', 'examples', 'ocean.theme.json'), 'utf8')) as Record<string, unknown>;
    const def = definitionFromPackage({ ...ocean, base: 'football' }, 'enabled', 'edges-test')!;
    expect(def.sceneEdges).toBeUndefined();
    setCustomTheme(def);
    try {
      expect(html('edges-test' as ThemeKey)).not.toMatch(/cc-scene--edges|cc-scene__edge/u);
    } finally {
      removeCustomTheme('edges-test' as ThemeKey);
    }
    setReviewState({ on: true, level: null, patches: new Map([['football', { pictures: { 'scene.back': '/__review-art/x.webp' } }]]) });
    expect(html('football')).toContain('/__review-art/x.webp');
    expect(html('football')).not.toContain('cc-scene__edge');
  });
});