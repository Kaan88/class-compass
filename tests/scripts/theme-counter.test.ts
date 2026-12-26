/**
 * The counter pieces on the card (S56d, D-328; THM-3, THM-7): a child at the back must see how many steps are
 * left, so the outline of the empty and of the filled piece reaches 3:1 on the textured card at every size it is
 * drawn (28 to 36 px), for at least 90 % of the way round. `scripts/pieceContrast.ts` says what counts as the
 * outline; the engine's own thin line is part of the drawn piece. Every committed `src/client/themes/<key>/
 * pictures/counter.*.webp` is measured (none before S57); the measuring itself is proved on pieces made here.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { darkestPixel, pieceOutline } from '../../scripts/pieceContrast.ts';
import { THEMES } from '../../src/client/themes/registry.ts';
import { PIECE_OUTLINE, PIECE_OUTLINE_SHARE } from '../../src/shared/themePackage/contrast.ts';

const CLIENT = join(import.meta.dirname, '../../src/client');
const SIZES = [28, 32, 36];
/** Fixed colours for the pieces made here, so a theme's own palette (S57) never moves what these tests prove. */
const colors = { surface: '#fafdfd', 'border-strong': '#4d7581' };
const NEAR_WHITE: [number, number, number] = [239, 244, 244];

const ring = (stroke: string, width = 8) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><circle cx="64" cy="64" r="48" fill="none" stroke="${stroke}" stroke-width="${width}"/></svg>`)).png().toBuffer();

describe('counter pieces on the card (S56d, D-328)', () => {
  it('a dark ring is seen without help, a light one only with the engine’s line, a very pale one not at all', async () => {
    for (const size of SIZES) {
      expect((await pieceOutline(await ring('#123440'), colors, NEAR_WHITE, size, false)).share).toBe(1);
      const light = await ring('#7da3ab', 4);
      expect((await pieceOutline(light, colors, NEAR_WHITE, size, false)).share).toBe(0);
      expect((await pieceOutline(light, colors, NEAR_WHITE, size)).share).toBeGreaterThanOrEqual(PIECE_OUTLINE_SHARE);
      expect((await pieceOutline(await ring('#b9d8dd'), colors, NEAR_WHITE, size)).share).toBeLessThan(PIECE_OUTLINE_SHARE);
    }
  });

  it('dark colour in the middle of a pale piece does not count as its outline', async () => {
    const dot = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><circle cx="64" cy="64" r="52" fill="#eef4f4"/><circle cx="64" cy="64" r="20" fill="#000000"/></svg>')).png().toBuffer();
    expect((await pieceOutline(dot, colors, NEAR_WHITE, 32, false)).share).toBe(0);
  });

  it('the stylesheet draws the line that is measured', () => {
    const css = readFileSync(join(CLIENT, 'styles/themes/surfaces.css'), 'utf8');
    const drawn = /\.cc-counterbar__piece \{[^}]*filter: ([^;]+);/u.exec(css)?.[1];
    expect(drawn).toBe(Array(PIECE_OUTLINE.layers).fill(`drop-shadow(0 0 ${PIECE_OUTLINE.radius}px var(--cc-${PIECE_OUTLINE.token}))`).join(' '));
  });

  it('the filled piece of every theme has much more colour than the empty one: the files are not swapped (S57f review)', async () => {
    // Colour (how far a pixel is from grey) over the whole picture, not the area: Pop Stage's lamp and star are equally big.
    const colour = async (file: string) => {
      const px = await sharp(file).ensureAlpha().raw().toBuffer();
      let sum = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i + 3]! >= 128) sum += Math.max(px[i]!, px[i + 1]!, px[i + 2]!) - Math.min(px[i]!, px[i + 1]!, px[i + 2]!);
      return sum / (px.length / 4);
    };
    let themes = 0;
    for (const { key } of Object.values(THEMES)) {
      const [empty, filled] = (['counter.empty', 'counter.filled'] as const).map((slot) => join(CLIENT, 'themes', key, 'pictures', `${slot}.webp`)) as [string, string];
      if (!existsSync(empty) && !existsSync(filled)) continue;
      themes += 1;
      expect(await colour(filled), key).toBeGreaterThan(1.5 * (await colour(empty)));
    }
    expect(themes).toBeGreaterThanOrEqual(5);
  });

  it('every committed piece passes with its theme’s colours', async () => {
    for (const def of Object.values(THEMES))
      for (const slot of ['counter.empty', 'counter.filled'] as const) {
        const pictures = join(CLIENT, 'themes', def.key, 'pictures');
        const file = join(pictures, `${slot}.webp`);
        if (!existsSync(file)) continue;
        const tile = join(pictures, 'texture.webp');
        const texture = existsSync(tile) ? await darkestPixel(tile) : ([255, 255, 255] as [number, number, number]);
        for (const size of SIZES) expect((await pieceOutline(file, def.colors, texture, size)).share, `${def.key} ${slot} at ${size} px`).toBeGreaterThanOrEqual(PIECE_OUTLINE_SHARE);
      }
  });
});
