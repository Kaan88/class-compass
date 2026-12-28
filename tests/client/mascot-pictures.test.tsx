/**
 * Picture mascots of the built-in themes (S52, D-305): one transparent WebP per pose, drawn as an <img>
 * by <Mascot> and as an SVG <image> inside illustrations; a package's own SVG mascot art still wins.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import sharp from 'sharp';
import { join } from 'node:path';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MascotContext } from '../../src/client/themes/art.tsx';
import { Mascot, ThemeIllustration } from '../../src/client/themes/index.tsx';
import { THEMES } from '../../src/client/themes/registry.ts';
import { ILLUSTRATIONS, MASCOT_POSES } from '../../src/client/themes/types.ts';
import { definitionFromPackage } from '../../src/client/themes/custom.tsx';
import { SELECTABLE_THEME_KEYS } from '../../src/shared/themes.ts';
import { ILLUSTRATION_POSE_FALLBACK } from '../../src/shared/themePackage/slots.ts';

const oceanPackage = () => JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'docs', 'examples', 'ocean.theme.json'), 'utf8')) as Record<string, any>;
const THEMES_DIR = join(import.meta.dirname, '..', '..', 'src', 'client', 'themes');
/** Findik and Yildiz, and Compy's five poses in Explorer's own folder (S57a, D-331). */
const files = [
  ...readdirSync(join(THEMES_DIR, 'mascots')).filter((f) => f.endsWith('.webp')).map((f) => join(THEMES_DIR, 'mascots', f)),
  ...readdirSync(join(THEMES_DIR, 'explorer', 'pictures')).filter((f) => f.startsWith('mascot.')).map((f) => join(THEMES_DIR, 'explorer', 'pictures', f)),
];

describe('picture mascots', () => {
  it('ship 15 transparent WebP files, 512 x 512, all small', async () => {
    expect(files).toHaveLength(15);
    for (const f of files) {
      expect(statSync(f).size, f).toBeLessThan(60_000);
      const meta = await sharp(f).metadata();
      expect([meta.format, meta.width, meta.height, meta.hasAlpha], f).toEqual(['webp', 512, 512, true]);
    }
  });

  it('the three built-in mascot themes have a picture for each pose and no two poses share a file', () => {
    for (const key of ['explorer', 'animals', 'classroom'] as const) {
      const pics = THEMES[key].mascotPictures!;
      expect(new Set(MASCOT_POSES.map((p) => pics[p])).size, key).toBe(MASCOT_POSES.length);
    }
    expect(new Set(['explorer', 'animals', 'classroom'].map((k) => THEMES[k as 'explorer'].mascotPictures!.idle)).size).toBe(3);
  });

  it('<Mascot> draws an <img> of the pose, decorative unless labelled, with an explicit size', () => {
    // A hidden skeleton has no mascot yet (S56g).
    for (const key of SELECTABLE_THEME_KEYS) {
      for (const pose of MASCOT_POSES) {
        const html = renderToStaticMarkup(createElement(Mascot, { theme: key, pose, size: 72 }));
        expect(html, `${key} ${pose}`).toContain("<img ");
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

  it('illustrations draw the picture as an SVG <image> in the same 100x100 box', () => {
    const html = renderToStaticMarkup(createElement(ThemeIllustration, { name: 'lockScreen', theme: 'animals' }));
    expect(html).toContain('<image');
    expect(html).toContain(THEMES.animals.mascotPictures!.sleepy);
  });

  it('a package with its own SVG mascot art keeps drawing it; one without borrows the picture of its base or mascotFrom', () => {
    const own = definitionFromPackage(oceanPackage() as never, 'enabled')!;
    expect(own.mascotPictures).toBeUndefined();
    expect(renderToStaticMarkup(createElement('svg', null, createElement(own.Mascot, { pose: 'idle' })))).toContain('var(--cc-mascot-body)');
    const p = oceanPackage();
    delete p.art.mascot;
    p.sets = { achievementFrame: 'classic', avatarFamiliesFirst: [], mascotFrom: 'animals' };
    expect(definitionFromPackage(p as never, 'enabled')!.mascotPictures).toBe(THEMES.animals.mascotPictures);
  });
  it('a package whose base is a picture theme gets that theme\'s mascot, illustrations and pattern (S57b, D-332)', () => {
    const p = oceanPackage();
    p.base = 'deepsea';
    delete p.art;
    const def = definitionFromPackage(p as never, 'enabled')!;
    const { pictures } = THEMES.deepsea;
    const svg = (C: ComponentType) => renderToStaticMarkup(createElement('svg', null, createElement(C)));
    // S58a: a recolour package is drawn as its picture theme.
    expect(def.pictures).toEqual(pictures);
    for (const pose of MASCOT_POSES) expect(def.mascotPictures![pose], pose).toBe(pictures![`mascot.${pose}`]);
    for (const name of ILLUSTRATIONS) {
      const src = pictures![`illustration.${name}`] ?? pictures![`mascot.${ILLUSTRATION_POSE_FALLBACK[`illustration.${name}`]!}`];
      expect(src, name).toBeTruthy();
      expect(svg(def.illustrations[name]), name).toContain(src!);
    }
    expect(svg(def.Pattern)).toContain(pictures!.pattern!);
  });

  it('a recolour package on Pop Stage gets its drawn slots, picture scene and frame (S57e, D-335; S58a)', () => {
    const p = oceanPackage();
    p.base = 'popstage';
    delete p.art;
    const def = definitionFromPackage(p, 'enabled')!;
    const pop = THEMES.popstage;
    const svg = (C: ComponentType) => renderToStaticMarkup(createElement('svg', null, createElement(C)));
    expect(def.pictures).toEqual(pop.pictures);
    expect(def.sceneEdges).toEqual(pop.sceneEdges);
    expect(def.outline).toEqual(pop.outline);
    expect(def.mascotPictures).toBe(pop.mascotPictures);
    expect(svg(def.Pattern)).toContain(pop.pictures!.pattern);
    for (const name of ILLUSTRATIONS) {
      const slot = `illustration.${name}` as const;
      const src = pop.pictures![slot] ?? pop.mascotPictures![ILLUSTRATION_POSE_FALLBACK[slot]!];
      expect(src, name).toBeTruthy();
      expect(svg(def.illustrations[name]), name).toContain(src!);
    }
  });

  it('a package can borrow Luma without taking Pop Stage as its base (S57e, D-335)', () => {
    const p = oceanPackage();
    delete p.art;
    p.sets = { achievementFrame: 'classic', avatarFamiliesFirst: [], mascotFrom: 'popstage' };
    const def = definitionFromPackage(p, 'enabled')!;
    for (const pose of MASCOT_POSES) {
      const svg = renderToStaticMarkup(createElement('svg', null, createElement(def.Mascot, { pose })));
      expect(svg, pose).toContain(THEMES.popstage.pictures![`mascot.${pose}`]!);
    }
  });

  it.each(['explorer', 'deepsea', 'football', 'arena', 'popstage', 'strawberry-milk'] as const)('a package on %s with another mascot shows that one in every illustration, never the base\'s (S57, D-166)', (base) => {
    // The base's mascot, alone and painted into its illustrations.
    const painted = Object.entries(THEMES[base].pictures!).flatMap(([slot, src]) => (/^(mascot|illustration)\./u.test(slot) ? [src as string] : []));
    const drawn = (def: NonNullable<ReturnType<typeof definitionFromPackage>>, name: (typeof ILLUSTRATIONS)[number]) =>
      renderToStaticMarkup(createElement('svg', null, createElement(MascotContext.Provider, { value: def.Mascot }, createElement(def.illustrations[name]))));

    const borrowed = oceanPackage();
    borrowed.base = base;
    delete borrowed.art;
    borrowed.sets = { achievementFrame: 'classic', avatarFamiliesFirst: [], mascotFrom: 'animals' };
    const from = definitionFromPackage(borrowed as never, 'enabled')!;
    const own = oceanPackage();
    own.base = base;
    expect(own.art.mascot).toBeTruthy();
    delete own.art.illustrations;
    const drawnOwn = definitionFromPackage(own as never, 'enabled')!;
    expect(painted.length).toBeGreaterThan(MASCOT_POSES.length);
    expect(from.mascotPictures).toBe(THEMES.animals.mascotPictures);
    expect(drawnOwn.mascotPictures).toBeUndefined();
    for (const name of ILLUSTRATIONS) {
      const a = drawn(from, name);
      expect(Object.values(THEMES.animals.mascotPictures!).some((src) => a.includes(src)), name).toBe(true);
      const b = drawn(drawnOwn, name);
      expect(MASCOT_POSES.some((pose) => b.includes(renderToStaticMarkup(createElement(drawnOwn.Mascot, { pose })))), name).toBe(true);
      for (const src of painted) for (const html of [a, b]) expect(html, name).not.toContain(src);
    }
  });
});
