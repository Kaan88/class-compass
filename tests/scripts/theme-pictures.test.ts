/**
 * The art pipeline of the built-in picture themes (S56e, D-329; THM-7): every committed slot picture keeps
 * the slot table's size and byte limit (D-320) and its theme's budgets, the script writes only such pictures
 * from an art folder, and the built client never carries one as a data URI. The art itself is not in the
 * repository: every source here is drawn by the test. With no theme pictures committed yet the first check
 * has nothing to read, so the checker is proven on wrong pictures too.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp, { type Sharp } from 'sharp';
import { build } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import {
  artPath, buildThemePictures, committedPictures, encodeSlot, entryFileNames, entryProblems, parsePictureArgs, pictureProblems, REFUSED_NAMES,
  runThemePictures, sharedCropBox, SLOT_QUALITY, slotBytes, stripPartBox, THEME_ART, writePictures, type PictureFile, type StripCrop, type ThemeArt,
} from '../../scripts/theme-pictures.ts';
import { isThemeWebp, slotFileName, slotOfFile, themePictureOf } from '../../scripts/themePictureFiles.ts';
import { appWorkerPlugin, THEME_PRECACHE_LIMIT } from '../../scripts/appWorker.ts';
import { THEMES } from '../../src/client/themes/registry.ts';
import { isSkeletonTheme } from '../../src/shared/themes.ts';
import { PICTURE_BUDGETS, PICTURE_SLOTS, SLOTS, type PictureSlot, type SlotSpec } from '../../src/shared/themePackage/slots.ts';
import { MASCOT_POSES } from '../../src/shared/themePackage/tokens.ts';
import viteConfig from '../../vite.config.ts';

const dirs: string[] = [];
const tempDir = () => {
  // The real path: Windows may give the temporary folder by its short name (RUNNER~1), which Vite cannot match with its root.
  const dir = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'cc-theme-pictures-')));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Rgb = { r: number; g: number; b: number };
const RED: Rgb = { r: 200, g: 40, b: 40 };
const solid = (w: number, h: number, c: Rgb = RED) => sharp({ create: { width: w, height: h, channels: 3, background: c } });
/** A transparent canvas with one filled rectangle. */
const figure = (w: number, h: number, box: { left: number; top: number; w: number; h: number }, c: Rgb = RED) =>
  sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: { create: { width: box.w, height: box.h, channels: 3, background: c } }, left: box.left, top: box.top }]);
const noise = (w: number, h: number) => sharp(randomBytes(w * h * 3), { raw: { width: w, height: h, channels: 3 } });
const webp = (img: Sharp) => img.webp({ quality: 80 }).toBuffer();
/** Soft random blotches, as drawn art has: lossy is the smaller encoding and every quality step changes the bytes. */
const blotches = async (w: number, h: number) => sharp(await noise(Math.ceil(w / 8), Math.ceil(h / 8)).png().toBuffer()).resize(w, h, { fit: 'fill', kernel: 'cubic' });
/** The same with a transparent rim. */
const blotchCutout = async (size: number) =>
  sharp(await (await blotches(size, size)).ensureAlpha().png().toBuffer()).composite([{ input: await cutout(size).png().toBuffer(), blend: 'dest-in' }]);
/** Pale paper: mostly one tone, a quarter of the pixels in 64 others (a fixed sequence, so always the same size). */
const paper = () => {
  let seed = 1;
  const next = () => (seed = (seed * 48271) % 2147483647);
  const px = Buffer.alloc(512 * 512 * 3);
  for (let i = 0; i < px.length; i += 3) px.fill(next() % 4 === 0 ? 190 + (next() % 64) : 250, i, i + 3);
  return sharp(px, { raw: { width: 512, height: 512, channels: 3 } });
};
const colours = async (buf: Buffer) => {
  const raw = await sharp(buf).removeAlpha().raw().toBuffer();
  const seen = new Set<number>();
  for (let i = 0; i < raw.length; i += 3) seen.add((raw[i]! << 16) | (raw[i + 1]! << 8) | raw[i + 2]!);
  return seen.size;
};
const cutout = (size: number) => figure(size, size, { left: size / 4, top: size / 4, w: size / 2, h: size / 2 });

/** The figure of each pose on its 1024² canvas: each in another place and of another height. */
const POSE_BOXES = MASCOT_POSES.map((_, i) => ({ left: 250 + i * 60, top: 200 + i * 20, w: 300, h: 600 - i * 25 }));
/** The scene in three bands, as rows of its 1200: red above, green, blue below. */
const SCENE_BANDS = { red: 100, blue: 1100 };

/** One small art folder: a whole theme, drawn here. */
async function artFolder(): Promise<{ from: string; art: ThemeArt }> {
  const from = tempDir();
  const put = async (name: string, img: Sharp) => writeFileSync(path.join(from, name), await img.png().toBuffer());
  for (const [i, pose] of MASCOT_POSES.entries()) await put(`bo-${pose}.png`, figure(1024, 1024, POSE_BOXES[i]!, { r: 40 * i, g: 90, b: 120 }));
  await put('empty.png', cutout(768));
  await put('done.png', cutout(768));
  // Taller than the strip's shape (880 of its 1200 rows fit), so every crop shows other bands.
  const band = (top: number, height: number, background: Rgb) => ({ input: { create: { width: 1920, height, channels: 3 as const, background } }, left: 0, top });
  await put('scene.png', solid(1920, 1200, { r: 0, g: 160, b: 0 }).composite([band(0, SCENE_BANDS.red, { r: 200, g: 0, b: 0 }), band(SCENE_BANDS.blue, 1200 - SCENE_BANDS.blue, { r: 0, g: 0, b: 200 })]));
  await put('pattern.png', solid(512, 512));
  await put('texture.png', solid(512, 512, { r: 250, g: 248, b: 245 }));
  await put('band.png', solid(3072, 180));
  await put('counter-empty.png', cutout(128));
  await put('counter-filled.png', cutout(128));
  await put('corner.png', cutout(96));
  for (const n of ['a', 'b']) await put(`sprite-${n}.png`, cutout(256));
  return {
    from,
    art: {
      mascot: 'bo-*.png',
      single: { 'illustration.emptyState': 'empty.png', 'illustration.endLesson': 'done.png', 'illustration.celebration': 'done.png', 'scene.back': 'scene.png', pattern: 'pattern.png', texture: 'texture.png', topBand: 'band.png', 'counter.empty': 'counter-empty.png', 'counter.filled': 'counter-filled.png', 'frame.cornerAccent': 'corner.png' },
      strip: 'center',
      ambient: ['sprite-a.png', 'sprite-b.png'],
      celebration: ['sprite-b.png'],
    },
  };
}

describe('committed theme pictures (S56e, D-329, D-320)', () => {
  it('every theme’s pictures keep the slot sizes, byte limits and budgets', async () => {
    const problems: string[] = [];
    for (const [theme, files] of await committedPictures()) problems.push(...(await pictureProblems(theme, files)));
    expect(problems).toEqual([]);
  });

  it('every theme’s pictures are exactly those its THEME_ART entry produces', async () => {
    const problems: string[] = [];
    for (const [theme, files] of await committedPictures()) problems.push(...entryProblems(theme, files));
    expect(problems).toEqual([]);
  });

  it('every finished picture theme draws each of its files in the slot the file is named for, and leaves none out (S57f review)', async () => {
    // Swapped counter pieces would show the class a wrong count; a sprite left out of `pictures.ts` would never be seen.
    const committed = await committedPictures();
    const finished = Object.values(THEMES).filter((d) => d.pictures && !isSkeletonTheme(d.key));
    expect(finished.length).toBeGreaterThanOrEqual(5);
    for (const def of finished) {
      for (const [slot, src] of Object.entries(def.pictures!)) {
        const list = typeof src === 'string' ? [src] : src!;
        const own = list.map((_, index) => ({ theme: def.key, slot, ...(typeof src === 'string' ? {} : { index }) }));
        expect(list.map((url) => themePictureOf(url)), `${def.key} ${slot}`).toEqual(own);
      }
      // The strip is drawn by the student page, everything else by the classroom: all through `pictures`.
      expect(Object.values(def.pictures!).flat(), def.key).toHaveLength(committed.get(def.key)!.length);
    }
  });

  it('a forgotten last sprite, a picture of no entry and a theme of no entry are reported, without the art', () => {
    const { arena } = THEME_ART;
    const names = entryFileNames(arena!);
    expect(names).toHaveLength(23);
    const files = names.map((name) => ({ name }));
    expect(entryProblems('arena', files)).toEqual([]);
    expect(entryProblems('arena', files.filter((f) => f.name !== 'celebration.sprites.3.webp'))).toEqual(['arena: celebration.sprites.3.webp is missing']);
    expect(entryProblems('arena', [...files, { name: 'illustration.lockScreen.webp' }])).toEqual(['arena: illustration.lockScreen.webp is not in its THEME_ART entry']);
    expect(entryProblems('toString', files)).toEqual(['toString: has pictures but no entry in THEME_ART']);
  });

  it('the critical sets of all themes fit the worker’s precache together', async () => {
    let bytes = 0;
    for (const files of (await committedPictures()).values()) bytes += slotBytes(files, PICTURE_BUDGETS.criticalSlots);
    expect(bytes).toBeLessThanOrEqual(THEME_PRECACHE_LIMIT);
  });

  it('reads every theme folder that has pictures, wrong files included', async () => {
    const themes = tempDir();
    mkdirSync(path.join(themes, 'one', 'pictures'), { recursive: true });
    mkdirSync(path.join(themes, 'none'));
    writeFileSync(path.join(themes, 'one', 'pictures', 'pattern.webp'), await webp(solid(100, 100)));
    writeFileSync(path.join(themes, 'one', 'pictures', '_sheet.png'), 'x');
    const found = await committedPictures(themes);
    expect([...found.keys()]).toEqual(['one']);
    expect(await pictureProblems('one', found.get('one')!)).toEqual(['one: _sheet.png is not a slot picture (proofs and frame pieces are never shipped)', 'one: pattern.webp is 100×100, the slot stores 512×512']);
  });
});

describe('the picture check refuses what breaks the slot table', () => {
  const problems = async (...files: PictureFile[]) => pictureProblems('t', files);

  it('accepts a right picture, both accepted corner sizes and an empty theme', async () => {
    expect(await problems()).toEqual([]);
    expect(await problems({ name: 'pattern.webp', data: await webp(solid(512, 512)) })).toEqual([]);
    for (const size of [192, 96]) expect(await problems({ name: 'frame.cornerAccent.webp', data: await webp(cutout(size)) })).toEqual([]);
  });

  it('a picture over its byte limit', async () => {
    const data = await noise(512, 512).webp({ quality: 100 }).toBuffer();
    expect(data.length).toBeGreaterThan(SLOTS.texture.maxBytes);
    expect(await problems({ name: 'texture.webp', data })).toEqual([expect.stringMatching(/texture\.webp is [\d.]+ KB, over the limit of 64\.0 KB/u)]);
  });

  it('a picture of the wrong size, for every slot', async () => {
    for (const slot of PICTURE_SLOTS) {
      const name = slotFileName({ slot, index: 'count' in SLOTS[slot] ? 0 : undefined });
      const img = SLOTS[slot].kind === 'cutout' ? cutout(64) : solid(64, 64);
      expect(await problems({ name, data: await webp(img) }), slot).toContainEqual(expect.stringMatching(/is 64×64, the slot stores/u));
    }
  });

  it('another format, an opaque cut-out, a see-through tile, metadata, an animation, a broken file', async () => {
    expect(await problems({ name: 'pattern.webp', data: await solid(512, 512).png().toBuffer() })).toEqual(['t: pattern.webp is png, not WebP']);
    expect(await problems({ name: 'frame.cornerAccent.webp', data: await webp(solid(192, 192)) })).toEqual(['t: frame.cornerAccent.webp has no transparency, wrong for a cutout']);
    expect(await problems({ name: 'pattern.webp', data: await webp(cutout(512)) })).toEqual(['t: pattern.webp has transparency, wrong for a tile']);
    expect(await problems({ name: 'pattern.webp', data: await solid(512, 512).withExif({ IFD0: { Artist: 'Example' } }).webp().toBuffer() })).toEqual(['t: pattern.webp carries metadata']);
    const frames = await sharp([await solid(512, 512).png().toBuffer(), await solid(512, 512, { r: 0, g: 0, b: 9 }).png().toBuffer()], { join: { animated: true } }).webp().toBuffer();
    expect(await problems({ name: 'pattern.webp', data: frames })).toContain('t: pattern.webp is animated');
    expect(await problems({ name: 'pattern.webp', data: Buffer.from('nope') })).toEqual(['t: pattern.webp cannot be read as a picture']);
  });

  it('an incomplete mascot, one counter piece, a gap in the sprites', async () => {
    const mascot = await webp(cutout(512));
    expect(await problems({ name: 'mascot.idle.webp', data: mascot }, { name: 'mascot.cheer.webp', data: mascot })).toEqual(['t: only idle, cheer of the five mascot poses (all or none)']);
    expect(await problems({ name: 'counter.empty.webp', data: await webp(cutout(128)) })).toEqual(['t: one counter piece without the other']);
    expect(await problems({ name: 'ambient.sprites.1.webp', data: await webp(cutout(96)) })).toEqual(['t: ambient.sprites is not numbered 0, 1, 2 …']);
  });

  it('a critical set, a student home and a whole theme over their budgets', async () => {
    const file = (name: string, bytes: number) => ({ name, data: Buffer.alloc(bytes) });
    const over = /over the budget of/u;
    const said = async (...files: PictureFile[]) => (await problems(...files)).filter((p) => over.test(p)).map((p) => p.replace(/ is .*/u, ''));
    expect(await said(file('scene.back.webp', PICTURE_BUDGETS.critical))).toEqual([]);
    expect(await said(file('scene.back.webp', PICTURE_BUDGETS.critical), file('pattern.webp', 1))).toEqual(['t: the critical set']);
    expect(await said(file('scene.strip.webp', PICTURE_BUDGETS.studentHome + 1))).toEqual(['t: the student home set']);
    expect(await said(file('texture.webp', PICTURE_BUDGETS.theme), file('topBand.webp', 1))).toEqual(['t: the whole theme']);
  });
});

describe('slot file names', () => {
  it('go both ways for every slot, sprites numbered within their count', () => {
    for (const slot of PICTURE_SLOTS) {
      const count = (SLOTS[slot] as SlotSpec).count;
      for (const file of count ? Array.from({ length: count }, (_, index) => ({ slot, index })) : [{ slot }]) expect(slotOfFile(slotFileName(file))).toEqual(file);
      if (count) expect(slotOfFile(slotFileName({ slot, index: count }))).toBeNull();
    }
    for (const bad of ['pattern.png', 'pattern.0.webp', 'ambient.sprites.webp', 'ambient.sprites.01.webp', 'compy-idle.webp', '_sheet.webp', 'toString.webp']) expect(slotOfFile(bad), bad).toBeNull();
  });

  it('a source path names its theme and slot, on Windows and Linux paths', () => {
    expect(themePictureOf('src/client/themes/arena/pictures/ambient.sprites.2.webp')).toEqual({ theme: 'arena', slot: 'ambient.sprites', index: 2 });
    expect(themePictureOf('C:\\repo\\src\\client\\themes\\strawberry-milk\\pictures\\pattern.webp')).toEqual({ theme: 'strawberry-milk', slot: 'pattern' });
    expect(themePictureOf('src/client/themes/mascots/compy-idle.webp')).toBeNull();
    expect(isThemeWebp('C:\\repo\\src\\client\\themes\\arena\\pictures\\pattern.webp')).toBe(true);
    expect(isThemeWebp('/repo/src/client/assets/google-g.svg')).toBe(false);
  });
});

describe('the art table (Theming 2 brief, section 4.1)', () => {
  const sources = (art: ThemeArt) => [...MASCOT_POSES.map((p) => art.mascot.replace('*', p)), ...Object.values(art.single), ...art.ambient, ...art.celebration];

  it('lists the six built-ins, each inside the sprite counts, never a proof or a frame piece', () => {
    expect(Object.keys(THEME_ART)).toEqual(['explorer', 'deepsea', 'football', 'arena', 'popstage', 'strawberry-milk']);
    for (const [theme, art] of Object.entries(THEME_ART)) {
      expect(art.ambient.length, theme).toBeLessThanOrEqual(SLOTS['ambient.sprites'].count);
      expect(art.celebration.length, theme).toBeLessThanOrEqual(SLOTS['celebration.sprites'].count);
      for (const s of sources(art)) expect(REFUSED_NAMES.test(path.posix.basename(s)), s).toBe(false);
    }
    for (const slot of PICTURE_SLOTS) expect(SLOT_QUALITY[slot], slot).toBeGreaterThanOrEqual(80);
  });

  it('refuses the names of proofs and frame pieces, even when they exist', () => {
    const from = tempDir();
    for (const name of ['_sheet.png', '_mascot.png', 'frame-edge.png', 'frame-edge-bottom.png', 'frame-corner.png', 'header-strip.png', 'edge-mask.png', 'edge-mask-bottom.png', 'inset-trim.png', 'inset-trim-corner.png']) {
      writeFileSync(path.join(from, name), 'x');
      expect(() => artPath(from, name), name).toThrow(/never shipped/u);
    }
    expect(() => artPath(from, 'top-band.png')).toThrow(/missing art/u);
  });
});

describe('the pipeline on a generated art folder', () => {
  it('writes every slot at its stored size, inside the limits, and clears slot pictures it no longer makes', async () => {
    const { from, art } = await artFolder();
    const dir = path.join(tempDir(), 'pictures');
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'celebration.sprites.4.webp'), 'old');
    writeFileSync(path.join(dir, 'notes.txt'), 'kept');
    await runThemePictures({ theme: 't', art, from, dir });
    const names = readdirSync(dir).filter((n) => n !== 'notes.txt');
    expect(names.sort()).toEqual([
      ...MASCOT_POSES.map((p) => `mascot.${p}.webp`), 'illustration.emptyState.webp', 'illustration.endLesson.webp', 'illustration.celebration.webp', 'scene.back.webp', 'scene.strip.webp', 'pattern.webp',
      'texture.webp', 'topBand.webp', 'counter.empty.webp', 'counter.filled.webp', 'frame.cornerAccent.webp', 'ambient.sprites.0.webp', 'ambient.sprites.1.webp', 'celebration.sprites.0.webp',
    ].sort());
    // What the entry is said to produce (the committed-picture check) is what the run writes.
    expect(names).toEqual(entryFileNames(art).sort());
    expect(existsSync(path.join(dir, 'notes.txt'))).toBe(true);
    expect(await pictureProblems('t', names.map((name) => ({ name, data: readFileSync(path.join(dir, name)) })))).toEqual([]);
    // The delivered 96² corner stays 96², never scaled up.
    expect((await sharp(path.join(dir, 'frame.cornerAccent.webp')).metadata()).width).toBe(96);
  });

  it('writes nothing when one picture is over its limit', async () => {
    const { from, art } = await artFolder();
    writeFileSync(path.join(from, 'pattern.png'), await noise(512, 512).png().toBuffer());
    const dir = path.join(tempDir(), 'pictures');
    await expect(runThemePictures({ theme: 't', art, from, dir })).rejects.toThrow(/nothing written:\nt: pattern\.webp is [\d.]+ KB, over the limit/u);
    expect(existsSync(dir)).toBe(false);
  });

  it('a write that fails leaves the old set as it was, and no temporary file', async () => {
    const dir = tempDir();
    writeFileSync(path.join(dir, 'pattern.webp'), 'old');
    writeFileSync(path.join(dir, 'celebration.sprites.4.webp'), 'old');
    // The last picture cannot be written (not bytes at all).
    await expect(writePictures(dir, [{ name: 'pattern.webp', data: Buffer.from('new') }, { name: 'texture.webp', data: null as unknown as Buffer }])).rejects.toThrow();
    expect(readdirSync(dir).sort()).toEqual(['celebration.sprites.4.webp', 'pattern.webp']);
    expect(readFileSync(path.join(dir, 'pattern.webp'), 'utf8')).toBe('old');
    await writePictures(dir, [{ name: 'pattern.webp', data: Buffer.from('new') }]);
    expect(readdirSync(dir)).toEqual(['pattern.webp']);
    expect(readFileSync(path.join(dir, 'pattern.webp'), 'utf8')).toBe('new');
  });

  it('a full run cuts all five poses with the same box, so no pose moves or changes size', async () => {
    const { from, art } = await artFolder();
    const dir = path.join(tempDir(), 'pictures');
    await runThemePictures({ theme: 't', art, from, dir });
    // The union of POSE_BOXES is 540 × 600 at (250, 200); with 4 % margin a 648 square, its ground line kept.
    const crop = { side: 648, left: 196, top: 176 };
    const at = (v: number, origin: number) => ((v - origin) / crop.side) * 512;
    for (const [i, pose] of MASCOT_POSES.entries()) {
      const { data, info } = await sharp(path.join(dir, `mascot.${pose}.webp`)).raw().toBuffer({ resolveWithObject: true });
      let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
      for (let y = 0; y < info.height; y++)
        for (let x = 0; x < info.width; x++)
          if (data[(y * info.width + x) * 4 + 3]! > 127) {
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x + 1);
            y1 = Math.max(y1, y + 1);
          }
      const b = POSE_BOXES[i]!;
      const expected = { left: at(b.left, crop.left), top: at(b.top, crop.top), right: at(b.left + b.w, crop.left), bottom: at(b.top + b.h, crop.top) };
      for (const [side, v] of Object.entries({ left: x0, top: y0, right: x1, bottom: y1 })) expect(Math.abs(v - expected[side as keyof typeof expected]), `${pose} ${side}`).toBeLessThanOrEqual(1.5);
    }
  });

  it('crops the five poses with one box that holds every visible pixel', async () => {
    const boxes = [{ left: 300, top: 200, w: 300, h: 600 }, { left: 420, top: 260, w: 300, h: 540 }];
    const poses = await Promise.all(boxes.map((b) => figure(1024, 1024, b).png().toBuffer()));
    const crop = await sharedCropBox(poses);
    expect(crop).toEqual({ side: 648, left: 186, top: 176 });
    // The same point of the canvas lands on the same point of each picture: the pose moves, the crop does not.
    for (const [i, pose] of poses.entries()) {
      const { data, info } = await sharp(await encodeSlot('mascot.idle', pose, { crop })).raw().toBuffer({ resolveWithObject: true });
      const alphaAt = (x: number, y: number) => data[(Math.round(((y - crop.top) / crop.side) * 512) * info.width + Math.round(((x - crop.left) / crop.side) * 512)) * 4 + 3]!;
      const b = boxes[i]!;
      expect(alphaAt(b.left + 6, b.top + 6)).toBeGreaterThan(250);
      expect(alphaAt(b.left + b.w - 6, b.top + b.h - 6)).toBeGreaterThan(250);
      expect(alphaAt(b.left - 6, b.top + 6)).toBeLessThan(5);
    }
    // A figure that reaches the canvas edge keeps its pixels and loses margin only.
    expect(await sharedCropBox([await figure(400, 400, { left: 0, top: 0, w: 390, h: 400 }).png().toBuffer()])).toEqual({ side: 400, left: 0, top: 0 });
    await expect(sharedCropBox([poses[0]!, await cutout(512).png().toBuffer()])).rejects.toThrow(/one canvas size/u);
  });

  it('takes mascot poses that already are stored pictures over byte for byte', async () => {
    const { from, art } = await artFolder();
    for (const pose of MASCOT_POSES) writeFileSync(path.join(from, `done-${pose}.webp`), await webp(cutout(512)));
    const pictures = await buildThemePictures({ ...art, mascot: 'done-*.webp' }, from);
    for (const pose of MASCOT_POSES) expect(pictures.find((p) => p.slot === `mascot.${pose}`)!.data.equals(readFileSync(path.join(from, `done-${pose}.webp`))), pose).toBe(true);
  });

  it('cuts the strip from the asked part of a scene that is taller than the strip', { timeout: 60_000 }, async () => {
    const { from, art } = await artFolder();
    const strips = async (strip?: StripCrop, entry: ThemeArt = art) => {
      const dir = path.join(tempDir(), 'pictures');
      await runThemePictures({ theme: 't', art: entry, from, strip, dir });
      const { data, info } = await sharp(path.join(dir, 'scene.strip.webp')).raw().toBuffer({ resolveWithObject: true });
      const band = (row: number) => {
        const i = row * info.width * info.channels;
        const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
        return r > g && r > b ? 'red' : g > b ? 'green' : 'blue';
      };
      return [band(4), band(info.height - 5)];
    };
    expect(await strips('top')).toEqual(['red', 'green']);
    expect(await strips('bottom')).toEqual(['green', 'blue']);
    // Without --strip, the entry's own choice (this one's is the centre).
    expect(await strips()).toEqual(['green', 'green']);
    expect(await strips(undefined, { ...art, strip: 'bottom' })).toEqual(['green', 'blue']);
  });

  it('cuts the strip from the entry’s part of the scene, at the strip’s size, and changes no other picture (S57d, D-334)', { timeout: 60_000 }, async () => {
    const { from, art } = await artFolder();
    // Left half red, right half blue.
    writeFileSync(path.join(from, 'scene.png'), await solid(1920, 1200).composite([{ input: { create: { width: 960, height: 1200, channels: 3, background: { r: 0, g: 0, b: 200 } } }, left: 960, top: 0 }]).png().toBuffer());
    const whole = await buildThemePictures(art, from);
    const part = await buildThemePictures({ ...art, stripPart: { left: 0.4, top: 0.3, width: 0.6 } }, from);
    const strip = (list: typeof whole) => list.find((p) => p.slot === 'scene.strip')!.data;
    const edge = async (data: Buffer) => {
      const { data: px, info } = await sharp(data).raw().toBuffer({ resolveWithObject: true });
      expect([info.width, info.height]).toEqual([960, 440]);
      let x = 0;
      while (px[x * info.channels]! > px[x * info.channels + 2]!) x++;
      return x;
    };
    expect(Math.abs((await edge(strip(whole))) - 480)).toBeLessThanOrEqual(2);
    // The part starts at 768 px and is 1152 px wide, so the middle of the scene lies at a sixth of the strip.
    expect(Math.abs((await edge(strip(part))) - 160)).toBeLessThanOrEqual(2);
    for (const p of whole.filter((x) => x.slot !== 'scene.strip')) expect(part.find((x) => x.name === p.name)!.data.equals(p.data), p.name).toBe(true);
  });

  it('refuses a strip part that leaves the scene or is smaller than the strip, and every theme’s own part fits', async () => {
    const scene = { w: 3072, h: 1406 };
    expect(stripPartBox(scene, { left: 0, top: 0.39, width: 0.6 })).toEqual({ left: 0, top: 548, width: 1843, height: 845 });
    for (const bad of [{ left: 0.5, top: 0, width: 0.6 }, { left: 0, top: 0.5, width: 0.6 }, { left: -0.1, top: 0, width: 0.6 }, { left: 0, top: 0, width: 0 }]) expect(() => stripPartBox(scene, bad)).toThrow(/leaves the scene/u);
    for (const art of Object.values(THEME_ART)) if (art.stripPart) expect(() => stripPartBox(scene, art.stripPart!)).not.toThrow();
    const { from, art } = await artFolder();
    await expect(buildThemePictures({ ...art, stripPart: { left: 0, top: 0, width: 0.4 } }, from)).rejects.toThrow(/nothing is scaled up/u);
  });

  it('stores a flat tile exactly', async () => {
    const flat = await solid(512, 512, { r: 239, g: 247, b: 232 }).png().toBuffer();
    const { data } = await sharp(await encodeSlot('pattern', flat)).raw().toBuffer({ resolveWithObject: true });
    expect([...data.subarray(0, 3)]).toEqual([239, 247, 232]);
  });

  it('stores a texture too big to keep exactly in four colours only when the theme asks, and never its pattern', { timeout: 60_000 }, async () => {
    const { from, art } = await artFolder();
    const png = await paper().png().toBuffer();
    expect((await sharp(png).webp({ lossless: true, effort: 6 }).toBuffer()).length).toBeGreaterThan(SLOTS.texture.maxBytes);
    for (const name of ['texture.png', 'pattern.png']) writeFileSync(path.join(from, name), png);
    const built = async (fourColourTexture?: boolean) => {
      const pictures = await buildThemePictures({ ...art, fourColourTexture }, from);
      return { texture: await colours(pictures.find((p) => p.slot === 'texture')!.data), pattern: await colours(pictures.find((p) => p.slot === 'pattern')!.data) };
    };
    const asked = await built(true);
    expect(asked.texture).toBeLessThanOrEqual(4);
    expect(asked.pattern).toBeGreaterThan(4);
    expect((await built()).texture).toBeGreaterThan(4);
  });

  it('encodes every slot at the quality D-329 records for it', { timeout: 120_000 }, async () => {
    const recorded: Partial<Record<PictureSlot, number>> = {
      'illustration.emptyState': 88, 'illustration.endLesson': 88, 'illustration.celebration': 88, 'scene.back': 90, 'scene.strip': 85, pattern: 100, texture: 100, topBand: 95,
      'counter.empty': 90, 'counter.filled': 90, 'frame.cornerAccent': 90, 'ambient.sprites': 90, 'celebration.sprites': 90,
      ...Object.fromEntries(MASCOT_POSES.map((p) => [`mascot.${p}`, 88])),
    };
    const { from, art } = await artFolder();
    const put = async (name: string, img: Sharp) => writeFileSync(path.join(from, name), await img.png().toBuffer());
    for (const p of MASCOT_POSES) await put(`bo-${p}.png`, await blotchCutout(1024));
    for (const [name, size] of [['empty', 768], ['done', 768], ['counter-empty', 256], ['counter-filled', 256], ['corner', 192], ['sprite-a', 256], ['sprite-b', 256]] as const) await put(`${name}.png`, await blotchCutout(size));
    for (const [name, w, h] of [['scene', 1920, 1200], ['pattern', 512, 512], ['texture', 512, 512], ['band', 3072, 180]] as const) await put(`${name}.png`, await blotches(w, h));
    const pictures = await buildThemePictures(art, from);
    const crop = await sharedCropBox(MASCOT_POSES.map((p) => path.join(from, `bo-${p}.png`)));
    const source = ({ slot, index }: (typeof pictures)[number]) =>
      slot.startsWith('mascot.') ? art.mascot.replace('*', slot.slice('mascot.'.length))
      : slot === 'scene.strip' ? 'scene.png'
      : slot === 'ambient.sprites' ? art.ambient[index!]!
      : slot === 'celebration.sprites' ? art.celebration[index!]!
      : (art.single as Partial<Record<PictureSlot, string>>)[slot]!;
    expect(new Set(pictures.map((p) => p.slot))).toEqual(new Set(Object.keys(recorded)));
    for (const p of pictures) {
      const quality = recorded[p.slot]!;
      expect(p.data.subarray(12, 16).toString('latin1'), `${p.name} is lossy`).not.toBe('VP8L');
      expect(p.data.equals(await encodeSlot(p.slot, path.join(from, source(p)), { quality, strip: art.strip, crop: p.slot.startsWith('mascot.') ? crop : undefined })), `${p.name} at q${quality}`).toBe(true);
    }
  });
  it('refuses art that cannot fill its slot: too small, a tile of another size, a wrong shape, wrong transparency', async () => {
    await expect(encodeSlot('scene.back', await solid(1600, 733).png().toBuffer())).rejects.toThrow(/nothing is scaled up/u);
    await expect(encodeSlot('pattern', await solid(1024, 1024).png().toBuffer())).rejects.toThrow(/breaks its seam/u);
    await expect(encodeSlot('counter.empty', await figure(300, 200, { left: 9, top: 9, w: 50, h: 50 }).png().toBuffer())).rejects.toThrow(/not the shape/u);
    await expect(encodeSlot('counter.empty', await solid(256, 256).png().toBuffer())).rejects.toThrow(/transparent background/u);
    await expect(encodeSlot('texture', await cutout(512).png().toBuffer())).rejects.toThrow(/must be opaque/u);
  });

  it('checks its command line', () => {
    expect(parsePictureArgs(['--theme', 'arena', '--from', 'x'])).toEqual({ theme: 'arena', from: 'x', strip: undefined, out: undefined });
    expect(parsePictureArgs(['--theme', 'strawberry-milk', '--from', 'x', '--strip', 'bottom', '--out', 'y'])).toMatchObject({ strip: 'bottom', out: 'y' });
    for (const bad of [[], ['--theme', 'arena'], ['--theme', 'toString', '--from', 'x'], ['--theme', 'arena', '--from', 'x', '--strip', 'left'], ['--theme', 'arena', '--from', 'x', '--frm', 'y'], ['--theme', 'arena', '--from', 'x', '--out', '']]) expect(() => parsePictureArgs(bad), bad.join(' ')).toThrow();
  });
});

describe('theme pictures in the built client (S56e, D-329)', () => {
  /** A small app with two themes whose pictures are far under Vite's 4 KB inlining limit, in a script and in a stylesheet. */
  async function app() {
    const root = tempDir();
    const put = (file: string, data: string | Buffer) => {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), data);
    };
    const imports: string[] = [];
    for (const [i, theme] of ['one', 'two'].entries())
      for (const [j, slot] of ['scene.back', 'mascot.idle', 'ambient.sprites.0'].entries()) {
        const data = await webp(solid(16, 16, { r: 100 * i, g: 60 * j, b: 30 }));
        expect(data.length).toBeLessThan(4096);
        put(`src/client/themes/${theme}/pictures/${slot}.webp`, data);
        imports.push(`import p${i}${j} from './client/themes/${theme}/pictures/${slot}.webp'; console.log(p${i}${j});`);
      }
    put('src/client/themes/one/pictures/pattern.webp', await webp(solid(16, 16, { r: 9, g: 9, b: 9 })));
    put('src/main.css', "body { background: url('./client/themes/one/pictures/pattern.webp'); }");
    put('src/main.js', `import './main.css';\n${imports.join('\n')}`);
    put('index.html', '<!doctype html><html><head><title>x</title></head><body><script type="module" src="/src/main.js"></script></body></html>');
    const run = (assetsInlineLimit?: NonNullable<typeof viteConfig.build>['assetsInlineLimit']) =>
      build({ root, configFile: false, envDir: false, logLevel: 'silent', plugins: [appWorkerPlugin()], build: { outDir: path.join(root, 'dist'), assetsInlineLimit, rolldownOptions: { input: { main: path.join(root, 'index.html') } } } });
    return { root, run };
  }

  it('are always files, however small, and the worker precaches each theme’s critical ones', { timeout: 60_000 }, async () => {
    const { root, run } = await app();
    await run(viteConfig.build?.assetsInlineLimit);
    const assets = readdirSync(path.join(root, 'dist', 'assets'));
    expect(assets.filter((f) => f.endsWith('.webp'))).toHaveLength(7);
    for (const f of assets.filter((n) => /\.(?:js|css)$/u.test(n))) expect(readFileSync(path.join(root, 'dist', 'assets', f), 'utf8'), f).not.toContain('data:');
    const worker = readFileSync(path.join(root, 'dist', 'app-sw.js'), 'utf8');
    const list = JSON.parse(/const CC_PRECACHE = (\[.*\]);/u.exec(worker)![1]!) as string[];
    const slots = list.filter((f) => f.endsWith('.webp')).map((f) => /\/assets\/(pattern|scene\.back|mascot\.idle|ambient\.sprites\.0)-/u.exec(f)?.[1]);
    expect(slots.sort()).toEqual(['mascot.idle', 'mascot.idle', 'pattern', 'scene.back', 'scene.back']);
    // And it knows every theme picture of the build, to keep them from an older cache.
    const known = JSON.parse(/const CC_THEME_PICTURES = (\[.*\]);/u.exec(worker)![1]!) as string[];
    expect(known).toEqual(assets.filter((f) => f.endsWith('.webp')).map((f) => `/assets/${f}`).sort());
  });

  it('fail the build when the inlining rule is missing', { timeout: 60_000 }, async () => {
    const { run } = await app();
    await expect(run(undefined)).rejects.toThrow(/inlined as a data URI/u);
  });
});
