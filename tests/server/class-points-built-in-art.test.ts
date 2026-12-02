/**
 * S51 (D-302) and S46 (D-243, CPT-12): the bundled character pictures. Pictures are shown as circles everywhere, so
 * every picture keeps its drawing inside the circle inscribed in its square: outside the circle every pixel is the
 * flat background (the colour of the corners). Every picture of the catalogue is there as a 512 × 512 WebP without
 * metadata, and nothing else is in the folder.
 */
import { readdirSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { ART_DIR, BUILT_IN_PICTURES, STAGED_CHARACTERS, STARTING_CHARACTERS, builtInArt } from '../../src/server/modules/classPoints/builtInArt.ts';

/** The largest difference of one colour channel that still counts as background (lossy WebP; measured at most 5). */
const TOLERANCE = 12;
const keys = BUILT_IN_PICTURES.map((p) => p.key);

describe('built-in character pictures (S51, D-302)', () => {
  it('the catalogue: 24 starting singles, 12 characters in 3 stages, unique keys, and one WebP per key in the art folder', () => {
    expect(STARTING_CHARACTERS).toHaveLength(24);
    expect(STAGED_CHARACTERS).toHaveLength(12);
    for (const g of STAGED_CHARACTERS) expect(g.stages).toHaveLength(3);
    expect(new Set(keys).size).toBe(60);
    expect(new Set([...keys, ...STAGED_CHARACTERS.map((g) => g.key)]).size).toBe(72);
    // The keys of the code-drawn pictures before S51 stay, so library rows, choices and backups keep working.
    expect(keys).toEqual(expect.arrayContaining(['pebble', 'puff', 'fern', 'moon-moth']));
    for (const p of BUILT_IN_PICTURES) expect(p.name.en && p.name.tr, p.key).toBeTruthy();
    expect(readdirSync(ART_DIR).sort()).toEqual(keys.map((k) => `${k}.webp`).sort());
    expect(builtInArt('../package')).toBeNull();
    expect(builtInArt('nobody')).toBeNull();
  });

  it.each(keys)('%s: a 512 × 512 WebP without metadata, drawn only inside the inscribed circle', async (key) => {
    const bytes = await builtInArt(key)!;
    const meta = await sharp(bytes).metadata();
    expect([meta.format, meta.width, meta.height, meta.exif, meta.icc, meta.xmp]).toEqual(['webp', 512, 512, undefined, undefined, undefined]);
    const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width: size, channels } = info;
    const pixel = (x: number, y: number) => [0, 1, 2].map((c) => data[(y * size + x) * channels + c]!);
    const corners = [pixel(1, 1), pixel(size - 2, 1), pixel(1, size - 2), pixel(size - 2, size - 2)];
    const background = [0, 1, 2].map((c) => corners.reduce((sum, p) => sum + p[c]!, 0) / corners.length);
    const off = (p: number[]) => Math.max(...p.map((v, c) => Math.abs(v - background[c]!)));
    expect(Math.max(...corners.map(off)), 'the corners share one flat background').toBeLessThanOrEqual(TOLERANCE);
    const r = size / 2;
    const outside: string[] = [];
    let drawn = 0;
    for (let y = 0; y < size; y += 1)
      for (let x = 0; x < size; x += 1) {
        const away = off(pixel(x, y)) > TOLERANCE;
        if ((x + 0.5 - r) ** 2 + (y + 0.5 - r) ** 2 > r * r) {
          if (away) outside.push(`${x},${y}`);
        } else if (away) drawn += 1;
      }
    expect(outside.slice(0, 5)).toEqual([]);
    expect(drawn, 'something is drawn').toBeGreaterThan(size * size * 0.05);
  });
});
