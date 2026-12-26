/**
 * Text on a textured card (S56d, D-328; THM-3, THM-7): the texture is the one theme picture under text. Every
 * committed `src/client/themes/<key>/pictures/texture.webp` is read here and each colour used on a card is
 * measured on the tile's darkest pixel under the surface colour, as `styles/themes/surfaces.css` draws it. No
 * theme has a committed texture before S57; the measuring itself is proved on tiles made here. The pattern tile lies
 * under text that stands on the page: it is measured the same way at the theme's own strength (S57b, D-332).
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { THEMES } from '../../src/client/themes/registry.ts';
import { AA, luminance, pairContrast, patternContrastFailures, textureContrastFailures } from '../../src/shared/themePackage/contrast.ts';

/** The darkest pixel of a picture as `#rrggbb`. */
async function darkest(input: string | Buffer): Promise<string> {
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let best: [number, number, number] = [255, 255, 255];
  for (let i = 0; i < data.length; i += info.channels) {
    const px: [number, number, number] = [data[i]!, data[i + 1]!, data[i + 2]!];
    if (luminance(px) < luminance(best)) best = px;
  }
  return `#${best.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

const tile = (fleck: string) =>
  sharp({ create: { width: 64, height: 64, channels: 3, background: '#f6f8f8' } })
    .composite([{ input: { create: { width: 2, height: 2, channels: 3, background: fleck } }, left: 10, top: 10 }])
    .png()
    .toBuffer();

describe('text on the surface texture (S56d, D-328)', () => {
  it('one dark fleck is enough to fail a tile', async () => {
    expect(await darkest(await tile('#ece8de'))).toBe('#ece8de');
    expect(textureContrastFailures(THEMES.explorer.colors, await darkest(await tile('#ece8de')))).toEqual([]);
    expect(textureContrastFailures(THEMES.explorer.colors, await darkest(await tile('#202020'))).length).toBeGreaterThan(0);
  });

  it('every committed texture passes with its theme’s colours', async () => {
    for (const def of Object.values(THEMES)) {
      const file = join(import.meta.dirname, '../../src/client/themes', def.key, 'pictures', 'texture.webp');
      if (existsSync(file)) expect(textureContrastFailures(def.colors, await darkest(file)), def.key).toEqual([]);
    }
  });
});

describe('text on the pattern tile (S57b, D-332; THM-3)', () => {
  /** Every colour of the tile with its own alpha, once each. */
  async function pixels(file: string): Promise<Array<{ hex: string; alpha: number }>> {
    const { data } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const seen = new Set<number>();
    for (let i = 0; i < data.length; i += 4) seen.add(data[i]! * 2 ** 24 + data[i + 1]! * 2 ** 16 + data[i + 2]! * 2 ** 8 + data[i + 3]!);
    return [...seen].map((k) => ({ hex: `#${Math.floor(k / 256).toString(16).padStart(6, '0')}`, alpha: (k % 256) / 255 }));
  }

  it('every committed pattern passes with its theme’s colours and strength, on every pixel', async () => {
    let checked = 0;
    for (const def of Object.values(THEMES)) {
      if (!def.pictures) continue;
      const file = join(import.meta.dirname, '../../src/client/themes', def.key, 'pictures', 'pattern.webp');
      if (!existsSync(file)) continue;
      const failures = new Map<string, number>();
      for (const { hex, alpha } of await pixels(file)) for (const f of patternContrastFailures(def.colors, hex, alpha * def.patternOpacity)) failures.set(f.pair, Math.min(f.ratio, failures.get(f.pair) ?? 99));
      expect([...failures], def.key).toEqual([]);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('a pattern that is too strong is refused', () => {
    const { colors } = THEMES.deepsea;
    expect(pairContrast(colors['text-muted'], colors.bg)).toBeGreaterThanOrEqual(AA);
    expect(patternContrastFailures(colors, '#202020', 0.1).map((f) => f.fg)).toEqual([]);
    expect(patternContrastFailures(colors, '#202020', 0.6).map((f) => f.fg)).toContain('text-muted');
  });
});
