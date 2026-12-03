/**
 * `npm run gen:flag-pictures` (S63a, D-349, THM-12): draws the app's flag pictures from the official
 * geometry and renders them as cloth, into `src/client/themes/flags/<key>-<look>-<height>.webp`.
 *
 * - The flat master is an exact vector from the table of the Turkish Flag Law (No. 2893) and its
 *   regulation: crescent, star and flag red (`TR_FLAG_TABLE`, `turkishFlagGeometry`, `turkishFlagSvg`).
 * - The cloth look is a fixed procedure, no randomness and no image model: a gentle wave warp that moves
 *   each column of the flag up or down as a whole (so the flag is never stretched or cropped), fold shading
 *   and highlight bands that only darken (towards black) or lighten (towards white), so no colour changes
 *   hue, and for the `pole` look a neutral grey pole with a finial and the white sleeve (the law's M).
 * - Every pixel is sampled 4 × 4 and box-filtered, then encoded as lossless WebP.
 *
 * Nothing is copied from a third-party file: the geometry is public law and the render is our own work
 * (docs/ASSETS.md). Rerunnable: it overwrites the files. Options:
 *   --out <dir>      write the pictures somewhere else (the test uses it)
 *   --review <dir>   also write review sheets (flat master beside the cloth looks, and the flags on the
 *                    Explorer and Strawberry Milk mockups at 1536×703 CSS px and 1.25 DPR, drawn by
 *                    Chromium as `<img>` with the file `flagPicture()` would serve). The folder must be
 *                    outside the repository and outside the main checkout.
 *   --mockups <dir>  the mockup root for `--review` (or CC_MOCKUP_DIR); required with `--review`.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import sharp, { type OverlayOptions } from 'sharp';
import {
  FLAG_HEIGHTS, FLAG_KEYS, FLAG_LOOKS, FLAG_MAX_BYTES, FLAG_POLE, FLAG_SLEEVE, FLAG_WAVE_AMPLITUDE,
  flagBox, flagFileName, flagHeightFor, flagPictureSize,
  type FlagHeight, type FlagKey, type FlagLook,
} from '../src/client/themes/flags/catalogue.ts';

const ROOT = path.join(import.meta.dirname, '..');
export const FLAG_DIR = path.join(ROOT, 'src', 'client', 'themes', 'flags');

/**
 * The construction table of the Turkish flag (Turkish Flag Law No. 2893, its annex table, repeated in the
 * Turkish Flag Regulation), in units of G, the flag's width (its height when it flies).
 */
export const TR_FLAG_TABLE = {
  /** Distance of the outer crescent circle's centre from the seam of the sleeve. */
  A: 1 / 2,
  /** Diameter of the outer crescent circle. */
  B: 0.5,
  /** Distance between the centres of the outer and the inner circle. */
  C: 1 / 16,
  /** Diameter of the inner circle. */
  D: 0.4,
  /** Distance from the inner circle to the star's circumscribed circle (from their hoist-side points). */
  E: 1 / 3,
  /** Diameter of the star's circumscribed circle. */
  F: 1 / 4,
  /** Length of the flag. */
  L: 1.5,
  /** Width of the white sleeve at the hoist. */
  M: 1 / 30,
} as const;

/** The flag red as sRGB (#E30A17, the value in common use for the regulation's red; D-349 says how it is checked). */
export const TR_FLAG_RED: readonly [number, number, number] = [0xe3, 0x0a, 0x17];
export const FLAG_WHITE: readonly [number, number, number] = [255, 255, 255];

export interface Circle { cx: number; cy: number; r: number }
export interface FlagGeometry {
  length: number;
  height: number;
  sleeve: number;
  outer: Circle;
  inner: Circle;
  /** The star's circumscribed circle and its ten outline points (one point faces the hoist). */
  star: Circle & { rInner: number; points: Array<[number, number]> };
}

/** The flat master in flag units (x from the sleeve seam towards the fly, y down; G = `height`). */
export function turkishFlagGeometry(G = 1): FlagGeometry {
  const t = TR_FLAG_TABLE;
  const outer = { cx: t.A * G, cy: G / 2, r: (t.B * G) / 2 };
  const inner = { cx: outer.cx + t.C * G, cy: G / 2, r: (t.D * G) / 2 };
  const r = (t.F * G) / 2;
  // E is measured from the inner circle's hoist-side point to the star circle's hoist-side point.
  const cx = inner.cx - inner.r + t.E * G + r;
  // A regular five-pointed star: the inner radius of a pentagram is r·cos 72° / cos 36°.
  const rInner = (r * Math.cos((2 * Math.PI) / 5)) / Math.cos(Math.PI / 5);
  const points: Array<[number, number]> = [];
  for (let k = 0; k < 10; k++) {
    const a = Math.PI + (k * Math.PI) / 5;
    const rr = k % 2 === 0 ? r : rInner;
    points.push([cx + rr * Math.cos(a), G / 2 + rr * Math.sin(a)]);
  }
  return { length: t.L * G, height: G, sleeve: t.M * G, outer, inner, star: { cx, cy: G / 2, r, rInner, points } };
}

const hex = (c: readonly number[]) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const n = (v: number) => Number(v.toFixed(4));

/** The flat master as an SVG (review sheets and tests only: a flat flag is never shipped, D-349). */
export function turkishFlagSvg(heightPx: number): string {
  const g = turkishFlagGeometry(1);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${g.length} 1" width="${Math.round(g.length * heightPx)}" height="${heightPx}">`,
    `<rect width="${g.length}" height="1" fill="${hex(TR_FLAG_RED)}"/>`,
    `<circle cx="${n(g.outer.cx)}" cy="${n(g.outer.cy)}" r="${n(g.outer.r)}" fill="#ffffff"/>`,
    `<circle cx="${n(g.inner.cx)}" cy="${n(g.inner.cy)}" r="${n(g.inner.r)}" fill="${hex(TR_FLAG_RED)}"/>`,
    `<polygon points="${g.star.points.map(([x, y]) => `${n(x)},${n(y)}`).join(' ')}" fill="#ffffff"/>`,
    '</svg>',
  ].join('');
}

function inPolygon(points: ReadonlyArray<readonly [number, number]>, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]!;
    const [xj, yj] = points[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const inCircle = (c: Circle, x: number, y: number) => (x - c.cx) ** 2 + (y - c.cy) ** 2 <= c.r * c.r;

/** Which colour of the flat flag is at (x, y), or null outside the field. */
export function flagColourAt(g: FlagGeometry, x: number, y: number): 'red' | 'white' | null {
  if (x < 0 || x > g.length || y < 0 || y > g.height) return null;
  if (inPolygon(g.star.points, x, y)) return 'white';
  return inCircle(g.outer, x, y) && !inCircle(g.inner, x, y) ? 'white' : 'red';
}

/** The fixed cloth procedure (D-349). Lengths in G. */
export const CLOTH = {
  /** One wave every 0.75 G: two waves over the length. */
  wavelength: 0.75,
  /**
   * The folds' light leans a little (0.12 of a wavelength from top to bottom). Only the light leans: the
   * cloth itself moves each column as a whole, so no part of the flag is stretched or squeezed.
   */
  slant: 0.12,
  /**
   * Where the folds fall: chosen so the star sits wholly on the lit side of a fold (no fold shadow on any
   * part of it in either look) and the crescent only in a soft one, so both white parts read as one white.
   */
  phase: 2.7,
  /** Strongest darkening of a fold facing away from the light (multiplies the colour). */
  dark: 0.3,
  /**
   * The emblem's white takes this share of the fold shadow: at full strength a fold turned white into a
   * mid grey at classroom sizes and the star read as recoloured (S63a review).
   */
  whiteFold: 0.5,
  /** Strongest lightening of a fold facing the light (mixes towards white). */
  light: 0.22,
  /** A narrow highlight band on each crest (mixes towards white). */
  highlight: 0.18,
  /** The bottom edge of the cloth is this much darker than the top. */
  fall: 0.05,
} as const;

/** How far the cloth can travel at `u` (0 at the pole for the `pole` look; the free flag moves everywhere). */
export function clothAmplitude(look: FlagLook, u: number, length: number): number {
  const t = Math.min(1, Math.max(0, u / length));
  return FLAG_WAVE_AMPLITUDE * (look === 'pole' ? t ** 0.85 : 0.35 + 0.65 * t);
}

const wavePhase = (u: number, v: number) => 2 * Math.PI * (u / CLOTH.wavelength - CLOTH.slant * v) + CLOTH.phase;

/** Vertical travel of the column `u` of the flat flag (the whole column moves: the flag keeps its height). */
export function clothOffset(look: FlagLook, u: number, length: number): number {
  return clothAmplitude(look, u, length) * Math.sin(wavePhase(u, 0));
}

/** The flat flag's v that the wave moved to height `y` in column `u` (the inverse of the warp). */
export function clothSource(look: FlagLook, u: number, y: number, length: number): number {
  return y - clothOffset(look, u, length);
}

/**
 * The light on the cloth at (u, v): `dark` 0..1 (a fold facing away), `light` 0..1 (a fold facing the
 * light, plus the crest highlight).
 */
export function clothLight(look: FlagLook, u: number, v: number, length: number): { dark: number; light: number } {
  const p = wavePhase(u, v);
  const max = (FLAG_WAVE_AMPLITUDE * 2 * Math.PI) / CLOTH.wavelength;
  const slope = Math.max(-1, Math.min(1, (clothAmplitude(look, u, length) * (2 * Math.PI) * Math.cos(p)) / CLOTH.wavelength / max));
  const crest = Math.max(0, Math.cos(p + 0.9)) ** 8 * (clothAmplitude(look, u, length) / FLAG_WAVE_AMPLITUDE);
  return {
    dark: Math.min(1, Math.max(0, slope) * CLOTH.dark + CLOTH.fall * v),
    light: Math.min(1, Math.max(0, -slope) ** 1.5 * CLOTH.light + crest * CLOTH.highlight),
  };
}

/**
 * Shades one colour: darkens by multiplying (towards black), lightens by mixing towards white. Both keep
 * the hue exactly (up to rounding), so the flag is never recoloured.
 */
export function shade(rgb: readonly number[], dark: number, light: number): [number, number, number] {
  const k = 1 - dark;
  const out = rgb.map((c) => {
    const d = c * k;
    return d + (255 - d) * light;
  });
  return [out[0]!, out[1]!, out[2]!];
}

const SS = 4;

/** One flag picture as raw RGBA (straight alpha) at its stored size. */
export function renderFlagRaw(key: FlagKey, look: FlagLook, height: FlagHeight): { data: Buffer; width: number; height: number } {
  if (key !== 'tr') throw new Error(`no geometry for flag ${key}`);
  const g = turkishFlagGeometry(1);
  const box = flagBox(key, look);
  const { width: W, height: H } = flagPictureSize(key, look, height);
  const unit = height * SS;
  const acc = new Float64Array(W * H * 4);
  const poleRight = -FLAG_SLEEVE;
  const poleLeft = poleRight - FLAG_POLE.width;
  const poleCx = (poleLeft + poleRight) / 2;
  const finial = { cx: poleCx, cy: -FLAG_POLE.finial, r: FLAG_POLE.finial };
  const add = (x: number, y: number, rgb: readonly number[]) => {
    const i = ((y / SS) | 0) * W * 4 + ((x / SS) | 0) * 4;
    acc[i] = acc[i]! + rgb[0]!;
    acc[i + 1] = acc[i + 1]! + rgb[1]!;
    acc[i + 2] = acc[i + 2]! + rgb[2]!;
    acc[i + 3] = acc[i + 3]! + 1;
  };
  for (let Y = 0; Y < H * SS; Y++) {
    const y = box.top + (Y + 0.5) / unit;
    for (let X = 0; X < W * SS; X++) {
      const u = box.left + (X + 0.5) / unit;
      if (u >= 0 && u <= g.length) {
        const v = clothSource(look, u, y, g.length);
        const c = flagColourAt(g, u, v);
        if (c) {
          const l = clothLight(look, u, v, g.length);
          add(X, Y, c === 'red' ? shade(TR_FLAG_RED, l.dark, l.light) : shade(FLAG_WHITE, l.dark * CLOTH.whiteFold, l.light));
          continue;
        }
      }
      if (look !== 'pole') continue;
      if (u > poleRight && u < 0 && y >= 0 && y <= 1) {
        // The sleeve: a white tube, a little darker at its edges.
        const p = (u - poleRight) / FLAG_SLEEVE;
        add(X, Y, shade(FLAG_WHITE, 0.16 * Math.abs(2 * p - 1) ** 2 + CLOTH.fall * y, 0));
      } else if (u >= poleLeft && u <= poleRight && y >= finial.cy && y <= FLAG_POLE.length) {
        const p = (u - poleLeft) / FLAG_POLE.width;
        const lum = 112 + 116 * (1 - ((p - 0.35) / 0.65) ** 2);
        add(X, Y, [lum, lum, lum]);
      } else if (inCircle(finial, u, y)) {
        const d = Math.hypot(u - (finial.cx - 0.35 * finial.r), y - (finial.cy - 0.35 * finial.r)) / (1.6 * finial.r);
        const lum = 104 + 140 * Math.max(0, 1 - d);
        add(X, Y, [lum, lum, lum]);
      }
    }
  }
  const data = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const cov = acc[i * 4 + 3]!;
    if (!cov) continue;
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(acc[i * 4 + c]! / cov);
    data[i * 4 + 3] = Math.round((cov / (SS * SS)) * 255);
  }
  return { data, width: W, height: H };
}

/** One flag picture, encoded as the stored WebP. */
export async function renderFlag(key: FlagKey, look: FlagLook, height: FlagHeight): Promise<Buffer> {
  const raw = renderFlagRaw(key, look, height);
  return sharp(raw.data, { raw: { width: raw.width, height: raw.height, channels: 4 } })
    // Lossless: every pixel keeps exactly the colour the procedure drew (lossy WebP shifts the hue at the
    // crescent's edges), and every file stays over Vite's 4 KB inlining limit.
    .webp({ lossless: true, effort: 6 })
    .toBuffer();
}

/** Writes every flag picture; refuses (writes nothing) if one is over its byte limit. */
export async function writeFlagPictures(out = FLAG_DIR): Promise<Array<{ file: string; bytes: number }>> {
  const made: Array<{ file: string; bytes: Buffer }> = [];
  for (const key of FLAG_KEYS)
    for (const look of FLAG_LOOKS)
      for (const height of FLAG_HEIGHTS) {
        const bytes = await renderFlag(key, look, height);
        const file = flagFileName(key, look, height);
        if (bytes.length > FLAG_MAX_BYTES[height]) throw new Error(`${file} is ${bytes.length} bytes, over its limit of ${FLAG_MAX_BYTES[height]}`);
        made.push({ file, bytes });
      }
  await mkdir(out, { recursive: true });
  for (const m of made) await writeFile(path.join(out, m.file), m.bytes);
  return made.map((m) => ({ file: m.file, bytes: m.bytes.length }));
}

// ---------------------------------------------------------------------------------------------------
// Review sheets (never committed): `--review <dir>`.

async function label(text: string, width: number, colour: string): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="28"><text x="8" y="20" font-family="Segoe UI, sans-serif" font-size="16" fill="${colour}">${text}</text></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** Folders a review sheet may never be written into: this checkout and, from a worktree, the main checkout. */
export function repositoryRoots(): string[] {
  const roots = [ROOT];
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8' }).trim();
    roots.push(path.dirname(path.resolve(common)));
  } catch {
    // No git (an unpacked copy): the checkout itself is the only root.
  }
  return roots;
}

/** Resolves the review folder; throws if it lies inside the repository or the main checkout (sheets are never committed). */
export function reviewFolder(dir: string, roots = repositoryRoots()): string {
  const resolved = path.resolve(dir);
  for (const root of roots) {
    const rel = path.relative(root, resolved);
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error(`The review folder must be outside the repository and the main checkout (${root})`);
  }
  return resolved;
}

/** The classroom reference of the Theming 2 brief (section 6.1): 1536×703 CSS px at 1.25 DPR. */
const REVIEW_VIEWPORT = { width: 1536, height: 703, dpr: 1.25 } as const;

/** A flag placed on a mockup: the picture's top-left corner and the flag field's height, in CSS px. */
interface Spot { look: FlagLook; left: number; top: number; flagCss: number }

/** The `<img>` a page would draw for this spot at `dpr`: the file `flagPicture()` serves, at its CSS size. */
function spotImage(spot: Spot, dpr: number): { height: FlagHeight; width: number; cssWidth: number; cssHeight: number } {
  const height = flagHeightFor(Math.ceil(spot.flagCss * dpr));
  const size = flagPictureSize('tr', spot.look, height);
  return { height, width: size.width, cssWidth: (size.width * spot.flagCss) / height, cssHeight: (size.height * spot.flagCss) / height };
}

async function writeReviewSheets(dir: string, mockups: string): Promise<string[]> {
  const resolved = reviewFolder(dir);
  await mkdir(resolved, { recursive: true });
  const written: string[] = [];

  // 1. Flat master beside both looks, at 1:1 on a light and a dark surface.
  const cells: OverlayOptions[] = [];
  let y = 0;
  for (const bg of ['#f7f3ea', '#1e2a3a'] as const) {
    for (const height of FLAG_HEIGHTS) {
      let x = 16;
      const items: Array<{ name: string; png: Buffer; w: number; h: number }> = [];
      const flat = await sharp(Buffer.from(turkishFlagSvg(height))).png().toBuffer();
      items.push({ name: `flat master (not shipped) ${height}`, png: flat, w: Math.round(1.5 * height), h: height });
      for (const look of FLAG_LOOKS) {
        const s = flagPictureSize('tr', look, height);
        items.push({ name: `${look} ${height}`, png: await sharp(await renderFlag('tr', look, height)).png().toBuffer(), w: s.width, h: s.height });
      }
      const rowH = Math.max(...items.map((i) => i.h)) + 44;
      cells.push({ input: { create: { width: 2000, height: rowH, channels: 4, background: bg } }, left: 0, top: y });
      for (const it of items) {
        cells.push({ input: await label(it.name, Math.max(it.w, 200), bg === '#1e2a3a' ? '#f4f6fa' : '#1d2433'), left: x, top: y + 4 });
        cells.push({ input: it.png, left: x, top: y + 36 });
        x += Math.max(it.w, 200) + 24;
      }
      y += rowH;
    }
  }
  const sheet1 = path.join(resolved, 'flags-1to1.png');
  await sharp({ create: { width: 2000, height: y, channels: 4, background: '#ffffff' } }).composite(cells).png().toFile(sheet1);
  written.push(sheet1);

  // 2. The flags on the Explorer and Strawberry Milk mockups, drawn by Chromium at the brief's classroom
  //    reference (1536×703 CSS px, 1.25 DPR, files 1920×879) as `<img>` elements with the stored file
  //    `flagPicture()` picks for that size, so the browser scales them as the app would. Each spot is free
  //    on its mockup (the top bar's gap, the scene's bottom-left corner beside the dock); where a flag really
  //    goes is S63b's placement (free zones only, measured). Close-ups: the same spots at 2 DPR.
  const boards: Array<{ name: string; file: string; spots: Spot[] }> = [
    { name: 'explorer', file: 'shots3/explorer-pictures-classroom-full.png', spots: [{ look: 'wave', left: 612, top: 9, flagCss: 48 }, { look: 'pole', left: 34, top: 588, flagCss: 48 }] },
    { name: 'strawberry-milk', file: 'strawberry/_board-preview.png', spots: [{ look: 'wave', left: 1100, top: 14, flagCss: 53 }, { look: 'pole', left: 24, top: 596, flagCss: 45 }] },
  ];
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    for (const b of boards) {
      const src = path.join(mockups, b.file);
      if (!existsSync(src)) {
        console.warn(`mockup missing: ${src}`);
        continue;
      }
      const dataUrl = (bytes: Buffer, type: string) => `data:${type};base64,${bytes.toString('base64')}`;
      const mockup = dataUrl(readFileSync(src), 'image/png');
      const page = async (dpr: number) => {
        const imgs: string[] = [];
        for (const spot of b.spots) {
          const im = spotImage(spot, dpr);
          const file = dataUrl(await renderFlag('tr', spot.look, im.height), 'image/webp');
          imgs.push(`<img alt="" src="${file}" width="${im.width}" style="position:absolute;left:${spot.left}px;top:${spot.top}px;width:${im.cssWidth}px;height:${im.cssHeight}px">`);
        }
        return `<!doctype html><html><body style="margin:0;overflow:hidden"><img alt="" src="${mockup}" style="position:absolute;left:0;top:0;width:${REVIEW_VIEWPORT.width}px;height:${REVIEW_VIEWPORT.height}px">${imgs.join('')}</body></html>`;
      };
      const ctx = await browser.newContext({ viewport: { width: REVIEW_VIEWPORT.width, height: REVIEW_VIEWPORT.height }, deviceScaleFactor: REVIEW_VIEWPORT.dpr });
      const p = await ctx.newPage();
      await p.setContent(await page(REVIEW_VIEWPORT.dpr), { waitUntil: 'load' });
      const out = path.join(resolved, `flags-in-${b.name}-1536x703@1.25.png`);
      await p.screenshot({ path: out });
      written.push(out);
      await ctx.close();
      // Close-ups at 2 DPR (the brief's close-up scale): the browser again picks and scales the file.
      const ctx2 = await browser.newContext({ viewport: { width: REVIEW_VIEWPORT.width, height: REVIEW_VIEWPORT.height }, deviceScaleFactor: 2 });
      const p2 = await ctx2.newPage();
      await p2.setContent(await page(2), { waitUntil: 'load' });
      for (const spot of b.spots) {
        const im = spotImage(spot, 2);
        const clip = { x: Math.max(0, spot.left - 12), y: Math.max(0, spot.top - 8), width: Math.ceil(im.cssWidth) + 24, height: Math.min(REVIEW_VIEWPORT.height - Math.max(0, spot.top - 8), Math.ceil(im.cssHeight) + 16) };
        const close = path.join(resolved, `flags-in-${b.name}-${spot.look}-closeup@2.png`);
        await p2.screenshot({ path: close, clip });
        written.push(close);
      }
      await ctx2.close();
    }
  } finally {
    await browser.close();
  }
  return written;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const arg = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const out = arg('--out');
  const review = arg('--review');
  const mockups = arg('--mockups') ?? process.env.CC_MOCKUP_DIR;
  // Check the review options before anything is written.
  if (review && !mockups) throw new Error('--review needs the mockup root: pass --mockups <dir> or set CC_MOCKUP_DIR');
  if (review) reviewFolder(review);
  const written = await writeFlagPictures(out ? path.resolve(out) : FLAG_DIR);
  for (const w of written) console.log(`${w.file} ${(w.bytes / 1024).toFixed(1)} KB`);
  if (review && mockups) for (const f of await writeReviewSheets(review, mockups)) console.log(`review: ${f}`);
}
