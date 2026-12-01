/**
 * S46 (D-243, CPT-12): character pictures are shown as circles everywhere, so every built-in drawing stays inside the
 * circle inscribed in its square (nothing is cut off at the edge). The drawings are rendered without their background
 * and no drawn pixel may lie outside the circle.
 */
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { STARTER_ART } from '../../src/server/modules/classPoints/starterArt.ts';

const SIZE = 200;

describe('built-in characters fit a circle (S46, D-243)', () => {
  it.each(Object.keys(STARTER_ART))('%s: nothing is drawn outside the inscribed circle', async (key) => {
    const body = STARTER_ART[key as keyof typeof STARTER_ART].replace(/^\s*<rect [^>]*\/>/u, '');
    expect(body).not.toBe(STARTER_ART[key as keyof typeof STARTER_ART]); // the background was there and is left out
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 100 100"><g fill="none" stroke="#283e45" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
    const { data, info } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const outside: string[] = [];
    const r = SIZE / 2;
    for (let y = 0; y < info.height; y += 1)
      for (let x = 0; x < info.width; x += 1) {
        const alpha = data[(y * info.width + x) * info.channels + 3]!;
        if (alpha > 16 && (x + 0.5 - r) ** 2 + (y + 0.5 - r) ** 2 > r * r) outside.push(`${x},${y}`);
      }
    expect(outside.slice(0, 5)).toEqual([]);
  });
});
