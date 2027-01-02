/**
 * `npm run gen:theme-pictures` (S56e, D-329): turns a built-in theme's art into the slot pictures the client ships.
 *
 *   node scripts/theme-pictures.ts --theme <key> --from <art folder> [--strip top|center|bottom] [--out <dir>]
 *
 * - `--from` is the folder that holds the art rounds (`explorer/`, `explorer2/`, `deepsea/` …). Which file
 *   fills which slot is `THEME_ART` (section 4.1 of the Theming 2 brief); a new theme adds its entry there.
 *   The art stays outside the repository; only the WebP files written here are committed.
 * - Output: `src/client/themes/<key>/pictures/<slot>.webp` (`<slot>.<n>.webp` for sprites), or `--out`
 *   (a trial run). Sizes and byte limits come from the slot table (`src/shared/themePackage/slots.ts`).
 * - Encoding: lossy WebP at `SLOT_QUALITY`, or lossless where that file is smaller (flat icons). Tiles are
 *   stored exactly when that fits their limit (`encodeSlot`).
 * - The five mascot poses share one crop box, so changing pose never makes the figure jump. Poses that
 *   already are stored pictures (Compy, S52) are taken over byte for byte, never encoded twice.
 * - Nothing is scaled up, a tile must arrive at its stored size (resizing breaks its seam), and proofs and
 *   frame pieces (`REFUSED_NAMES`) are never shipped: frames are drawn by the engine.
 * - Everything is encoded and checked in memory first: on any problem nothing is written. The files are then
 *   written under temporary names, renamed, and stale ones deleted last, so a failed write (a full disk)
 *   leaves the old set as it was. Only a rename that fails halfway (a file open elsewhere) can leave old and
 *   new pictures mixed: run it again.
 *
 * `pictureProblems` is the same check `tests/scripts/theme-pictures.test.ts` runs on the committed files; there
 * `entryProblems` also compares their names with the theme's `THEME_ART` entry (no art folder needed).
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { PICTURE_BUDGETS, SLOTS, type PictureSlot, type SlotSpec } from '../src/shared/themePackage/slots.ts';
import { MASCOT_POSES, type MascotPose } from '../src/shared/themePackage/tokens.ts';
import { slotFileName, slotOfFile, type SlotFile } from './themePictureFiles.ts';

// libvips keeps files it has read open, and Windows then refuses to replace or delete them.
sharp.cache(false);

const ROOT = path.join(import.meta.dirname, '..');
export const THEMES_DIR = path.join(ROOT, 'src', 'client', 'themes');
export const pictureDir = (theme: string) => path.join(THEMES_DIR, theme, 'pictures');

/** Files of the art folders that are never shipped: proofs, and frame pieces the engine draws. */
export const REFUSED_NAMES = /^(?:_|frame-edge|frame-corner|header-strip|edge-mask|inset-trim)/u;

export const STRIP_CROPS = ['top', 'center', 'bottom'] as const;
/** The part of the scene the strip keeps when their shapes differ. */
export type StripCrop = (typeof STRIP_CROPS)[number];

/** A part of the scene in the strip's own shape: its left and top corner and its width, as shares of the scene's width and height. */
export interface StripPart {
  left: number;
  top: number;
  width: number;
}

/** Where a theme's art is, relative to the art folder (`repo:` paths: relative to this repository). */
export interface ThemeArt {
  /** The path of a pose, with `*` for its name. */
  mascot: string;
  single: Partial<Record<Exclude<PictureSlot, `mascot.${MascotPose}` | 'scene.strip' | 'ambient.sprites' | 'celebration.sprites'>, string>>;
  /** Default of `--strip`. */
  strip: StripCrop;
  /** Cut the strip from this part of the scene only, so that a phone sees its detail larger (D-334); `--strip` then changes nothing. */
  stripPart?: StripPart;
  /** Store a texture too big to keep exactly in four dithered colours instead of lossy (chosen by eye, D-329). */
  fourColourTexture?: boolean;
  ambient: readonly string[];
  celebration: readonly string[];
}

/** `one`: scene, pattern, illustrations, sprites; `two`: the second-pass band, texture, counters and corner. */
function themeArt(one: string, two: string, o: { mascot: string; ambient: readonly string[]; celebration: readonly string[]; corner?: string; scene?: string; illustrations?: 'png' | 'webp'; strip?: StripCrop; stripPart?: StripPart; fourColourTexture?: boolean }): ThemeArt {
  const ext = o.illustrations ?? 'webp';
  return {
    mascot: o.mascot,
    single: {
      'illustration.emptyState': `${one}/nothing-here-yet.${ext}`,
      'illustration.endLesson': `${one}/all-done.${ext}`,
      'illustration.celebration': `${one}/all-done.${ext}`,
      'scene.back': `${one}/${o.scene ?? 'scene-wide.webp'}`,
      pattern: `${one}/pattern-tile.png`,
      texture: `${two}/surface-texture.png`,
      topBand: `${two}/top-band.png`,
      'counter.empty': `${two}/counter-empty.png`,
      'counter.filled': `${two}/counter-filled.png`,
      'frame.cornerAccent': `${two}/${o.corner ?? 'corner-accent'}.png`,
    },
    strip: o.strip ?? 'center',
    stripPart: o.stripPart,
    fourColourTexture: o.fourColourTexture ?? false,
    ambient: o.ambient.map((n) => `${one}/ambient-${n}.png`),
    celebration: o.celebration.map((n) => `${one}/celebration-${n}.png`),
  };
}

/** Theming 2 brief, section 4.1. Lock screen, threshold and start lesson have no art (choice 6). */
export const THEME_ART: Readonly<Record<string, ThemeArt>> = {
  // Compy's S52 pictures, already stored in the theme's own folder (S57a): taken over byte for byte.
  explorer: themeArt('explorer', 'explorer2', { mascot: 'repo:src/client/themes/explorer/pictures/mascot.*.webp', corner: 'corner-soft', illustrations: 'png', ambient: ['plane', 'leaf', 'bird'], celebration: ['star', 'map-pin', 'compass', 'confetti'] }),
  deepsea: themeArt('deepsea', 'deepsea2', { mascot: 'deepsea/deniz-*.webp', corner: 'corner-soft', ambient: ['bubbles', 'fish', 'jellyfish'], celebration: ['starfish', 'shell', 'pearl', 'bubble-burst'] }),
  football: themeArt('football2', 'football2', { mascot: 'football2/bramble-*.webp', scene: 'scene-goals.png', ambient: ['butterfly', 'daisy', 'leaf'], celebration: ['ball', 'glove', 'rosette', 'streamer'] }),
  arena: themeArt('arena2', 'arena2', { mascot: 'arena2/tavi-*.webp', scene: 'scene-court.png', stripPart: { left: 0, top: 0.39, width: 0.6 }, fourColourTexture: true, ambient: ['samara', 'skip-ball', 'slipstream'], celebration: ['bank-cup', 'streamer', 'spin-wheel', 'springboard'] }),
  popstage: themeArt('popstage2', 'popstage2', { mascot: 'popstage2/luma-*.webp', ambient: ['bow', 'heart', 'twinkle'], celebration: ['star', 'heart', 'light-stick', 'confetti'] }),
  'strawberry-milk': themeArt('strawberry', 'strawberry', { mascot: 'strawberry/pamuk-*.webp', stripPart: { left: 0, top: 0.547, width: 0.45 }, fourColourTexture: true, ambient: ['daisy', 'heart', 'sparkle'], celebration: ['bow', 'ribbon', 'star', 'strawberries'] }),
};

/** Lossy WebP quality per slot, chosen by eye at 1:1 on the six themes (D-329 has the measurements). */
export const SLOT_QUALITY: Readonly<Record<PictureSlot, number>> = {
  'mascot.idle': 88,
  'mascot.cheer': 88,
  'mascot.thinking': 88,
  'mascot.celebrate': 88,
  'mascot.sleepy': 88,
  'illustration.lockScreen': 88,
  'illustration.emptyState': 88,
  'illustration.threshold': 88,
  'illustration.startLesson': 88,
  'illustration.endLesson': 88,
  'illustration.celebration': 88,
  'scene.back': 90,
  'scene.strip': 85,
  pattern: 100,
  texture: 100,
  topBand: 95,
  'counter.empty': 90,
  'counter.filled': 90,
  'frame.cornerAccent': 90,
  'ambient.sprites': 90,
  'celebration.sprites': 90,
};

export interface CropBox {
  left: number;
  top: number;
  side: number;
}
const MARGIN = 0.04; // of the figure, on every side

/** One square box for all poses: the union of their visible parts plus a margin, the ground line kept (as S52). */
export async function sharedCropBox(poses: ReadonlyArray<string | Buffer>): Promise<CropBox> {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1, w = 0, h = 0;
  for (const pose of poses) {
    const { data, info } = await sharp(pose).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (w && (info.width !== w || info.height !== h)) throw new Error('the mascot poses must share one canvas size');
    ({ width: w, height: h } = info);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (data[(y * w + x) * 4 + 3]! > 8) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
  }
  if (x1 < 0) throw new Error('the mascot poses are empty');
  const need = Math.max(x1 - x0, y1 - y0) + 1;
  if (need > Math.min(w, h)) throw new Error('the mascot poses do not fit one square box on their canvas');
  const side = Math.min(w, h, Math.round(need * (1 + 2 * MARGIN)));
  // The margin gives way at the canvas edge; a visible pixel never does.
  const within = (v: number, lo: number, hi: number, max: number) => Math.max(0, Math.min(max, Math.max(hi + 1 - side, Math.min(lo, v))));
  return {
    side,
    left: within(Math.round((x0 + x1 + 1) / 2 - side / 2), x0, x1, w - side),
    top: within(Math.round(y1 + 1 + need * MARGIN - side), y0, y1, h - side),
  };
}

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
const dims = (s: { w: number; h: number }) => `${s.w}×${s.h}`;

/** The pixels of a strip part; refuses one that leaves the scene. */
export function stripPartBox(scene: { w: number; h: number }, part: StripPart): { left: number; top: number; width: number; height: number } {
  const { w, h } = SLOTS['scene.strip'].size;
  const width = Math.round(scene.w * part.width);
  const box = { left: Math.round(scene.w * part.left), top: Math.round(scene.h * part.top), width, height: Math.round((width * h) / w) };
  if (width < 1 || box.left < 0 || box.top < 0 || box.left + box.width > scene.w || box.top + box.height > scene.h) throw new Error('scene.strip: the strip part leaves the scene');
  return box;
}

/** Encodes one source for a slot: stored size, the slot's quality. Throws when the source cannot fill it. */
export async function encodeSlot(slot: PictureSlot, source: string | Buffer, o: { crop?: CropBox; strip?: StripCrop; quality?: number; fourColours?: boolean } = {}): Promise<Buffer> {
  const spec: SlotSpec = SLOTS[slot];
  const meta = await sharp(source).metadata();
  const src = o.crop ? { w: o.crop.side, h: o.crop.side } : { w: meta.width, h: meta.height };
  const fits = (s: { w: number; h: number }) => src.w >= s.w && src.h >= s.h;
  const exact = (s: { w: number; h: number }) => src.w === s.w && src.h === s.h;
  const size = spec.accept?.find(exact) ?? spec.size;
  if (!fits(size)) throw new Error(`${slot}: the source is ${dims(src)}, smaller than ${dims(size)} (nothing is scaled up)`);
  if (spec.kind === 'tile' && !exact(size)) throw new Error(`${slot}: a tile must be exactly ${dims(size)}, this one is ${dims(src)} (resizing breaks its seam)`);
  if (spec.kind === 'cutout' && Math.abs(src.w / src.h - size.w / size.h) > 0.005) throw new Error(`${slot}: the source is ${dims(src)}, not the shape of ${dims(size)}`);
  const opaque = (await sharp(source).stats()).isOpaque;
  if (spec.kind === 'cutout' && opaque) throw new Error(`${slot}: a cut-out needs a transparent background`);
  if (spec.kind !== 'cutout' && !opaque) throw new Error(`${slot}: this picture must be opaque`);
  let img = sharp(source);
  if (o.crop) img = img.extract({ left: o.crop.left, top: o.crop.top, width: o.crop.side, height: o.crop.side });
  if (!exact(size)) img = img.resize(size.w, size.h, spec.kind === 'cover' ? { fit: 'cover', position: o.strip === 'bottom' ? 'bottom' : o.strip === 'top' ? 'top' : 'centre' } : { fit: 'fill' });
  if (spec.kind !== 'cutout') img = img.removeAlpha();
  const png = await img.png().toBuffer();
  const lossless = await sharp(png).webp({ lossless: true, effort: 6 }).toBuffer();
  if (spec.kind === 'tile') {
    // Lossy WebP keeps colour in whole steps, which turns a pale tile's soft shading into patches: a tile is
    // stored exactly when that fits its limit. Four dithered colours keep the shading even but drop rare
    // details (Explorer's paper fibres), so a theme asks for them.
    if (lossless.length <= spec.maxBytes) return lossless;
    if (o.fourColours) {
      const four = await sharp(await sharp(png).png({ palette: true, colours: 4, dither: 1, effort: 10 }).toBuffer()).webp({ lossless: true, effort: 6 }).toBuffer();
      if (four.length <= spec.maxBytes) return four;
    }
  }
  const lossy = await sharp(png).webp({ quality: o.quality ?? SLOT_QUALITY[slot], alphaQuality: 90, smartSubsample: true, effort: 6 }).toBuffer();
  return lossless.length <= lossy.length ? lossless : lossy;
}

/** Resolves an art path; refuses proofs and frame pieces, whatever the table says. */
export function artPath(from: string, rel: string): string {
  if (REFUSED_NAMES.test(path.basename(rel))) throw new Error(`${rel}: proofs and frame pieces are never shipped`);
  const file = rel.startsWith('repo:') ? path.join(ROOT, rel.slice('repo:'.length)) : path.join(from, rel);
  if (!existsSync(file)) throw new Error(`missing art: ${file}`);
  return file;
}

export interface ThemePicture extends SlotFile {
  name: string;
  data: Buffer;
}

/** Every slot picture of a theme, in memory. */
export async function buildThemePictures(art: ThemeArt, from: string, strip: StripCrop = art.strip): Promise<ThemePicture[]> {
  const out: ThemePicture[] = [];
  const add = (file: SlotFile, data: Buffer) => out.push({ ...file, name: slotFileName(file), data });

  const poses = MASCOT_POSES.map((p) => artPath(from, art.mascot.replace('*', p)));
  const stored = await Promise.all(poses.map(async (f) => ({ data: await readFile(f), meta: await sharp(f).metadata() })));
  const spec = SLOTS['mascot.idle'];
  const ready = stored.every((s) => s.meta.format === 'webp' && s.meta.width === spec.size.w && s.meta.height === spec.size.h && s.data.length <= spec.maxBytes);
  const crop = ready ? undefined : await sharedCropBox(poses);
  for (const [i, pose] of MASCOT_POSES.entries()) add({ slot: `mascot.${pose}` }, ready ? stored[i]!.data : await encodeSlot(`mascot.${pose}`, poses[i]!, { crop }));

  for (const [slot, rel] of Object.entries(art.single) as Array<[PictureSlot, string]>) add({ slot }, await encodeSlot(slot, artPath(from, rel), { fourColours: slot === 'texture' && art.fourColourTexture }));
  const scene = art.single['scene.back'];
  if (scene) {
    const file = artPath(from, scene);
    const meta = await sharp(file).metadata();
    const source = art.stripPart ? await sharp(file).extract(stripPartBox({ w: meta.width, h: meta.height }, art.stripPart)).png().toBuffer() : file;
    add({ slot: 'scene.strip' }, await encodeSlot('scene.strip', source, { strip }));
  }
  for (const [slot, list] of [['ambient.sprites', art.ambient], ['celebration.sprites', art.celebration]] as const)
    for (const [index, rel] of list.entries()) add({ slot, index }, await encodeSlot(slot, artPath(from, rel)));
  return out;
}

/** The files a theme's entry produces, by name: what `buildThemePictures` writes, told without the art. */
export function entryFileNames(art: ThemeArt): string[] {
  const files: SlotFile[] = [
    ...MASCOT_POSES.map((p) => ({ slot: `mascot.${p}` as const })),
    ...(Object.keys(art.single) as PictureSlot[]).map((slot) => ({ slot })),
    ...(art.single['scene.back'] ? [{ slot: 'scene.strip' as const }] : []),
    ...art.ambient.map((_, index) => ({ slot: 'ambient.sprites' as const, index })),
    ...art.celebration.map((_, index) => ({ slot: 'celebration.sprites' as const, index })),
  ];
  return files.map(slotFileName);
}

/** Pictures a theme's entry produces that are not there, and pictures it does not produce. */
export function entryProblems(theme: string, files: readonly { name: string }[], table: Readonly<Record<string, ThemeArt>> = THEME_ART): string[] {
  if (!Object.hasOwn(table, theme)) return [`${theme}: has pictures but no entry in THEME_ART`];
  const expected = entryFileNames(table[theme]!);
  const names = files.map((f) => f.name);
  return [...expected.filter((n) => !names.includes(n)).map((n) => `${theme}: ${n} is missing`), ...names.filter((n) => !expected.includes(n)).map((n) => `${theme}: ${n} is not in its THEME_ART entry`)];
}

export interface PictureFile {
  name: string;
  data: Buffer;
}

/** Everything in a theme's `pictures/` folder (a wrong file is a problem to report, not one to skip). */
export async function readPictures(dir: string): Promise<PictureFile[]> {
  if (!existsSync(dir)) return [];
  const names = (await readdir(dir)).sort();
  return Promise.all(names.map(async (name) => ({ name, data: await readFile(path.join(dir, name)) })));
}

/** The pictures of every theme folder that has some, by theme (empty until the first S57 stage). */
export async function committedPictures(themesDir = THEMES_DIR): Promise<Map<string, PictureFile[]>> {
  const out = new Map<string, PictureFile[]>();
  for (const e of await readdir(themesDir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const files = await readPictures(path.join(themesDir, e.name, 'pictures'));
    if (files.length) out.set(e.name, files);
  }
  return out;
}

/** The bytes of the pictures in `slots`. */
export const slotBytes = (files: readonly PictureFile[], slots: readonly PictureSlot[]): number => files.reduce((n, f) => (slots.includes(slotOfFile(f.name)?.slot as PictureSlot) ? n + f.data.length : n), 0);

/** Every way a theme's pictures break the slot table or a budget (empty = fine; no pictures = fine). */
export async function pictureProblems(theme: string, files: readonly PictureFile[]): Promise<string[]> {
  const out: string[] = [];
  const say = (what: string) => out.push(`${theme}: ${what}`);
  const found: SlotFile[] = [];
  for (const { name, data } of files) {
    const file = slotOfFile(name);
    if (!file) {
      say(`${name} is not a slot picture${REFUSED_NAMES.test(name) ? ' (proofs and frame pieces are never shipped)' : ''}`);
      continue;
    }
    found.push(file);
    const spec: SlotSpec = SLOTS[file.slot];
    if (data.length > spec.maxBytes) say(`${name} is ${kb(data.length)}, over the limit of ${kb(spec.maxBytes)}`);
    try {
      const m = await sharp(data).metadata();
      if (m.format !== 'webp') say(`${name} is ${m.format}, not WebP`);
      if ((m.pages ?? 1) > 1) say(`${name} is animated`);
      if (![spec.size, ...(spec.accept ?? [])].some((s) => s.w === m.width && s.h === m.height)) say(`${name} is ${m.width}×${m.height}, the slot stores ${dims(spec.size)}`);
      if (m.exif || m.xmp || m.icc) say(`${name} carries metadata`);
      if ((spec.kind === 'cutout') !== m.hasAlpha) say(`${name} ${m.hasAlpha ? 'has' : 'has no'} transparency, wrong for a ${spec.kind}`);
    } catch {
      say(`${name} cannot be read as a picture`);
    }
  }
  const has = (slot: PictureSlot) => found.some((f) => f.slot === slot);
  const poses = MASCOT_POSES.filter((p) => has(`mascot.${p}`));
  if (poses.length > 0 && poses.length < MASCOT_POSES.length) say(`only ${poses.join(', ')} of the five mascot poses (all or none)`);
  if (has('counter.empty') !== has('counter.filled')) say('one counter piece without the other');
  for (const slot of ['ambient.sprites', 'celebration.sprites'] as const) {
    const indexes = found.filter((f) => f.slot === slot).map((f) => f.index!).sort((a, b) => a - b);
    if (indexes.some((n, i) => n !== i)) say(`${slot} is not numbered 0, 1, 2 …`);
  }
  const budget = (what: string, bytes: number, max: number) => bytes > max && say(`${what} is ${kb(bytes)}, over the budget of ${kb(max)}`);
  budget('the critical set', slotBytes(files, PICTURE_BUDGETS.criticalSlots), PICTURE_BUDGETS.critical);
  budget('the student home set', slotBytes(files, PICTURE_BUDGETS.studentHomeSlots), PICTURE_BUDGETS.studentHome);
  budget('the whole theme', files.reduce((n, f) => n + f.data.length, 0), PICTURE_BUDGETS.theme);
  return out;
}

/** Writes the set, then removes slot pictures it no longer has (never any other file). A failed write changes no picture. */
export async function writePictures(dir: string, pictures: readonly PictureFile[]): Promise<void> {
  await mkdir(dir, { recursive: true });
  const temporary = (name: string) => path.join(dir, `.${name}.tmp`);
  try {
    for (const p of pictures) await writeFile(temporary(p.name), p.data);
    for (const p of pictures) await rename(temporary(p.name), path.join(dir, p.name));
  } catch (e) {
    for (const p of pictures) await rm(temporary(p.name), { force: true }).catch(() => undefined);
    throw e;
  }
  const names = new Set(pictures.map((p) => p.name));
  for (const old of await readdir(dir)) if (slotOfFile(old) && !names.has(old)) await rm(path.join(dir, old));
}

export function parsePictureArgs(argv: string[]): { theme: string; from: string; strip?: StripCrop; out?: string } {
  const { values } = parseArgs({ args: argv, options: { theme: { type: 'string' }, from: { type: 'string' }, strip: { type: 'string' }, out: { type: 'string' } }, strict: true, allowPositionals: false });
  if (!values.theme || !values.from) throw new Error('usage: node scripts/theme-pictures.ts --theme <key> --from <art folder> [--strip top|center|bottom] [--out <dir>]');
  if (!Object.hasOwn(THEME_ART, values.theme)) throw new Error(`no art listed for "${values.theme}" (THEME_ART has ${Object.keys(THEME_ART).join(', ')})`);
  if (values.strip !== undefined && !(STRIP_CROPS as readonly string[]).includes(values.strip)) throw new Error(`--strip is one of ${STRIP_CROPS.join(', ')}`);
  if (values.out === '') throw new Error('--out needs a value');
  return { theme: values.theme, from: values.from, strip: values.strip as StripCrop | undefined, out: values.out };
}

/** The whole run: build, check, then write. Returns what was written. */
export async function runThemePictures(o: { theme: string; art: ThemeArt; from: string; strip?: StripCrop; dir: string }): Promise<ThemePicture[]> {
  const pictures = await buildThemePictures(o.art, path.resolve(o.from), o.strip);
  const problems = await pictureProblems(o.theme, pictures);
  if (problems.length) throw new Error(`nothing written:\n${problems.join('\n')}`);
  await writePictures(o.dir, pictures);
  return pictures;
}

if (import.meta.main) {
  const a = parsePictureArgs(process.argv.slice(2));
  const dir = a.out ? path.resolve(a.out) : pictureDir(a.theme);
  const pictures = await runThemePictures({ theme: a.theme, art: THEME_ART[a.theme]!, from: a.from, strip: a.strip, dir });
  for (const p of pictures) console.log(`${p.name} ${kb(p.data.length)} of ${kb(SLOTS[p.slot].maxBytes)}`);
  console.log(`${a.theme}: ${pictures.length} pictures, ${kb(pictures.reduce((n, p) => n + p.data.length, 0))}; critical set ${kb(slotBytes(pictures, PICTURE_BUDGETS.criticalSlots))}, student home ${kb(slotBytes(pictures, PICTURE_BUDGETS.studentHomeSlots))}; written to ${dir}`);
}
