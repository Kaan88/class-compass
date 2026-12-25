/**
 * Text on a textured card (S56d, D-328; THM-3, THM-7): the texture is the one theme picture under text. Every
 * committed `src/client/themes/<key>/pictures/texture.webp` is read here and each colour used on a card is
 * measured on the tile's darkest pixel under the surface colour, as `styles/themes/surfaces.css` draws it. No
 * theme has a committed texture before S57; the measuring itself is proved on tiles made here.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { THEMES } from '../../src/client/themes/registry.ts';
import { luminance, textureContrastFailures } from '../../src/shared/themePackage/contrast.ts';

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
