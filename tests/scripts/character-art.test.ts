/** S51 (D-302): `npm run gen:character-art` turns the owner's originals into the bundled 512 × 512 WebP pictures. */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { convertCharacterArt, sourcePictures } from '../../scripts/character-art.ts';

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-character-art-'));
});
afterEach(() => fs.rm(dir, { recursive: true, force: true }));

const source = async (skip?: string) => {
  const src = path.join(dir, 'src');
  for (const sub of ['singles', 'staged']) await fs.mkdir(path.join(src, sub), { recursive: true });
  const png = await sharp({ create: { width: 96, height: 96, channels: 3, background: '#f4e3bb' } }).withMetadata({ exif: { IFD0: { Copyright: 'Fictional test' } } }).png().toBuffer();
  for (const { file } of sourcePictures()) if (file !== skip) await fs.writeFile(path.join(src, file), png);
  await fs.writeFile(path.join(src, 'singles', 'draft-idea.png'), png);
  return src;
};

it('writes one 512 × 512 WebP without metadata per catalogue key and leaves out files it does not know', async () => {
  const out = path.join(dir, 'out');
  const { written, ignored } = await convertCharacterArt(await source(), out);
  expect(written).toHaveLength(60);
  expect(ignored).toEqual([path.join('singles', 'draft-idea.png')]);
  expect((await fs.readdir(out)).sort()).toEqual(sourcePictures().map((p) => `${p.key}.webp`).sort());
  const meta = await sharp(await fs.readFile(path.join(out, 'ember-dragon-2.webp'))).metadata();
  expect([meta.format, meta.width, meta.height, meta.exif, meta.icc, meta.xmp]).toEqual(['webp', 512, 512, undefined, undefined, undefined]);
});

it('stops before writing anything when a picture is missing', async () => {
  const out = path.join(dir, 'out');
  await expect(convertCharacterArt(await source(path.join('staged', 'snowy-3.png')), out)).rejects.toThrow(/snowy-3\.png/u);
  await expect(fs.access(out)).rejects.toThrow();
});
