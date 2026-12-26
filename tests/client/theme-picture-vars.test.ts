/**
 * The trusted picture emitter (S56a, D-320; THM-3): picture URLs reach the theme stylesheet only as
 * `--cc-pic-<slot>: url("…")` from `pictureVars`, only for allow-listed URLs (the built-ins' hashed
 * `/assets/…webp`, `/theme-assets/…webp` from S59; review fixtures only while the server allowed test
 * hooks), `none` for every other slot. `safeValue` stays closed: a package value with `url(` is still
 * refused. Fictional data only.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { acceptTestHooks } from '../../src/client/lib/testHooks.ts';
import { isTrustedPictureUrl, pictureVar, pictureVars, safeValue, themeCss, themeTokens } from '../../src/client/themes/css.ts';
import { setReviewState } from '../../src/client/themes/reviewState.ts';
import { THEMES } from '../../src/client/themes/registry.ts';
import { ILLUSTRATION_SLOTS, SINGLE_PICTURE_SLOTS } from '../../src/shared/themePackage/slots.ts';
import type { ThemeDefinition } from '../../src/client/themes/types.ts';

afterEach(() => setReviewState({ on: false, level: null, patches: new Map() }));

const withPictures = (pictures: ThemeDefinition['pictures']): ThemeDefinition => ({ ...THEMES.animals, key: 'picture-test', pictures });

describe('pictureVars (S56a, D-320)', () => {
  it('emits one custom property per single-picture slot, `none` when empty', () => {
    const vars = pictureVars(THEMES.animals);
    expect(vars.map(([k]) => k)).toEqual(SINGLE_PICTURE_SLOTS.map(pictureVar));
    expect(vars.every(([, v]) => v === 'none')).toBe(true);
    expect(pictureVar('mascot.idle')).toBe('--cc-pic-mascot-idle');
    expect(pictureVar('frame.cornerAccent')).toBe('--cc-pic-frame-cornerAccent');
  });

  it('emits only allow-listed URLs', () => {
    const vars = new Map(
      pictureVars(
        withPictures({
          'scene.back': '/assets/scene-back-AbC123_x.webp',
          pattern: '/theme-assets/0193f7c2-pattern.webp',
          texture: 'https://evil.example.org/x.webp',
          topBand: '/assets/../secret.webp',
          'counter.empty': '/assets/x.png',
          'counter.filled': '/assets/a");background:url(https://evil.example.org/b.webp',
          'mascot.idle': 'data:image/webp;base64,AAAA',
          'mascot.cheer': '/assets/.hidden.webp',
          'mascot.sleepy': '//evil.example.org/assets/x.webp',
          'illustration.emptyState': '/__review-art/deepsea/nothing-here-yet.webp',
        }),
      ),
    );
    expect(vars.get('--cc-pic-scene-back')).toBe('url("/assets/scene-back-AbC123_x.webp")');
    expect(vars.get('--cc-pic-pattern')).toBe('url("/theme-assets/0193f7c2-pattern.webp")');
    for (const k of ['texture', 'topBand', 'counter-empty', 'counter-filled', 'mascot-idle', 'mascot-cheer', 'mascot-sleepy', 'illustration-emptyState']) expect(vars.get(`--cc-pic-${k}`), k).toBe('none');
  });

  it('accepts review pictures only while the server allowed test hooks', () => {
    const url = '/__review-art/deepsea/scene-wide.webp';
    expect(isTrustedPictureUrl(url)).toBe(false);
    acceptTestHooks({ testHooks: true });
    expect(isTrustedPictureUrl(url)).toBe(true);
    expect(isTrustedPictureUrl('/__review-art/../x.webp')).toBe(false);
    expect(isTrustedPictureUrl('/__review-art/a/b/c.webp')).toBe(false);
  });

  it('writes the variables into the theme sheet, and a package value with url( is still refused', () => {
    const css = themeCss(withPictures({ 'scene.back': '/assets/scene-back-1.webp' }));
    expect(css).toContain('--cc-pic-scene-back: url("/assets/scene-back-1.webp");');
    expect(css).toContain('--cc-pic-pattern: none;');
    expect(safeValue('url("/assets/scene-back-1.webp")')).toBe(false);
    expect(safeValue('image-set("/assets/a.webp" 1x)')).toBe(false);
    // A package colour smuggling a URL is dropped from the sheet (the token inherits the default theme).
    const evil = { ...THEMES.explorer, key: 'evil-test', colors: { ...THEMES.explorer.colors, accent: 'red; background: url(https://evil.example.org/x)' } } as ThemeDefinition;
    const sheet = themeCss(evil);
    expect(sheet).not.toContain('evil.example.org');
    expect(sheet).not.toMatch(/--cc-accent:/u);
    // The only url( in a sheet comes from the picture emitter.
    expect([...themeCss(withPictures({ pattern: '/assets/p.webp' })).matchAll(/url\(/gu)]).toHaveLength(1);
  });

  it('wires each painted illustration to its own theme and slot (THM-7)', () => {
    for (const def of Object.values(THEMES)) {
      for (const slot of ILLUSTRATION_SLOTS) {
        const src = def.pictures?.[slot];
        if (src) expect(src, `${def.key}: ${slot}`).toContain(`/${def.key}/pictures/${slot}.webp`);
      }
    }
  });

  it('Pop Stage’s top bar matches the plain field of its band (S57e, D-335)', async () => {
    const token = new Map(themeTokens(THEMES.popstage)).get('--cc-band')!;
    const rgb = [1, 3, 5].map((offset) => Number.parseInt(token.slice(offset, offset + 2), 16));
    const band = join(import.meta.dirname, '../../src/client/themes/popstage/pictures/topBand.webp');
    const pixels = await sharp(band).removeAlpha().extract({ left: 256, top: 90, width: 1, height: 1 }).raw().toBuffer();
    // Lossy WebP moves the cream by a level; the bar must still blend into the art.
    expect(Math.max(...rgb.map((value, channel) => Math.abs(value - pixels[channel]!)))).toBeLessThanOrEqual(3);
  });

  it('never emits a picture for a v1 theme (no pictures field)', () => {
    // A picture theme (S57) has `pictures.ts` in its folder; every other built-in is still a v1 theme or a skeleton.
    const isPictureTheme = (key: string) => existsSync(join(import.meta.dirname, '../../src/client/themes', key, 'pictures.ts'));
    const v1 = Object.values(THEMES).filter((def) => !isPictureTheme(def.key));
    expect(v1.map((def) => def.key)).toContain('animals');
    for (const def of v1) {
      expect(def.pictures, def.key).toBeUndefined();
      expect(themeCss(def), def.key).not.toContain('url(');
    }
  });
});
