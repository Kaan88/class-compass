/** D-373: shared dense tile fixtures, split into batches for Vitest workers. */
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import { pictureFile } from '../../src/shared/themePackage/bundle.ts';
import { ThemePackage } from '../../src/shared/themePackage/schema.ts';
import { SLOTS } from '../../src/shared/themePackage/slots.ts';
import { validateThemeBundle } from '../../src/server/modules/themes/bundle.ts';
import { makeTile } from '../../src/server/modules/themes/builds/picturePixels.ts';
import { finishPicture } from '../../src/server/modules/themes/builds/pictures.ts';

const pkg = ThemePackage.parse(JSON.parse(await readFile(new URL('../../docs/examples/harbour.theme.json', import.meta.url), 'utf8')));

async function tiledSeams(bytes: Buffer, size: { w: number; h: number }) {
  const { w, h } = size;
  const pixels = await sharp({ create: { width: w * 3, height: h * 3, channels: 3, background: 'white' } })
    .composite([{ input: bytes, tile: true }]).removeAlpha().raw().toBuffer();
  let max = 0, sum = 0, count = 0;
  const compare = (x: number, y: number, dx: number, dy: number) => {
    const a = (y * w * 3 + x) * 3, b = ((y + dy) * w * 3 + x + dx) * 3;
    for (let c = 0; c < 3; c++) {
      const step = Math.abs(pixels[a + c]! - pixels[b + c]!);
      max = Math.max(max, step); sum += step; count++;
    }
  };
  for (let y = 0; y < h * 3; y++) for (const x of [w, 2 * w]) compare(x, y, -1, 0);
  for (let x = 0; x < w * 3; x++) for (const y of [h, 2 * h]) compare(x, y, 0, -1);
  return { max, mean: sum / count };
}

function denseTile(kind: number, seed: number) {
  const size = 544;
  const pixels = Buffer.alloc(size * size * 3);
  let random = seed;
  const next = () => (random = (Math.imul(random, 1664525) + 1013904223) >>> 0) >>> 24;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const s = seed % 9 + 4;
    const value = [
      ((x + y * 2) % s) < s / 2 ? 255 : 0, // diagonal stripes
      ((Math.floor(x / s) + Math.floor(y / s)) % 2) * 255, // checks
      ((x % s - s / 2) ** 2 + (y % s - s / 2) ** 2) < s * s / 6 ? 230 : 15, // dots
      Math.round(128 + 123 * Math.sin(x / s + 3 * Math.cos(y / s))), // waves
      (x * y * s) % 256, // dense interference
      next(), // full-colour white noise
    ][kind]!;
    const p = (y * size + x) * 3;
    pixels[p] = value;
    pixels[p + 1] = kind === 5 ? next() : 255 - value;
    pixels[p + 2] = kind === 5 ? next() : (value + s * 24 + next() % 48) % 256;
  }
  return sharp(pixels, { raw: { width: size, height: size, channels: 3 } }).png().toBuffer();
}

export function testDenseTiles(firstSeed: number) {
  it.each(Array.from({ length: 12 }, (_, i) => [i % 6, i + firstSeed] as const))(
    'finishes family %i, seed %i and checks the stored tile across a 3×3 repeat', async (kind, seed) => {
      const input = await denseTile(kind, seed);
      const slot = seed <= 30 ? 'pattern' : 'texture';
      const { size, maxBytes } = SLOTS[slot];
      const bytes = await finishPicture(slot, input);
      expect(bytes.length).toBeLessThanOrEqual(maxBytes);
      if (seed <= 6) expect(await finishPicture(slot, input)).toEqual(bytes);
      const file = pictureFile(slot);
      const manifest = { ...pkg, pictures: { [slot]: { file } } };
      const bundle = await validateThemeBundle(new Map([
        ['theme.json', Buffer.from(JSON.stringify(manifest))], [file, bytes],
      ]), () => true); // Same checked bytes as the build's save path.
      expect(bundle.report.errors).toEqual([]);
      expect(bundle.assets[0]?.lock.checks).toContain('contrast');
      expect(bundle.assets[0]?.bytes).toEqual(bytes);
      if (slot === 'pattern' && kind === 3) {
        // Compare the recovered motif to the intended pale, wrapped pixels, not to the
        // saturated source. These five waves previously fell back to 32×32 at below 19 dB.
        const wanted = await makeTile(sharp(input).resize(size.w, size.h), size, false);
        const ideal = await wanted.raw().toBuffer();
        const decoded = await sharp(bytes).removeAlpha().raw().toBuffer();
        const mse = ideal.reduce((sum, value, i) => sum + (value - decoded[i]!) ** 2, 0) / ideal.length;
        expect(10 * Math.log10(255 ** 2 / mse)).toBeGreaterThan(24);
      }
      const { max, mean } = await tiledSeams(bundle.assets[0]!.bytes, size);
      expect(max).toBeLessThanOrEqual(12);
      expect(mean).toBeLessThanOrEqual(3);
    }, 15_000,
  );
}
