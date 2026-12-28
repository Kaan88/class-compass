/**
 * THM-12 (S63a, D-349): the app's flags are real flags from the official geometry, never generated, drawn
 * as cloth by a fixed procedure. The flat master follows the table of the Turkish Flag Law (No. 2893); the
 * cloth look only darkens and lightens (no hue shift), moves each column as a whole (never stretched) by a
 * few percent, and every stored file stays inside its byte limit.
 */
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  CLOTH, FLAG_DIR, REVIEW_BOARDS, SLEEVE, TR_FLAG_RED, TR_FLAG_TABLE, clothAmplitude, clothLight, clothOffset, clothSource,
  flagColourAt, inPolygon, parseFlagArgs, renderFlag, renderFlagRaw, repositoryRoots, reviewFolder, shade, turkishFlagGeometry,
  turkishFlagSvg,
} from '../../scripts/flag-pictures.ts';
import {
  FLAG_HEIGHTS, FLAG_KEYS, FLAG_LOOKS, FLAG_MAX_BYTES, FLAG_WAVE_AMPLITUDE, flagBox, flagFileName, flagHeightFor,
  flagPictureSize,
} from '../../src/client/themes/flags/catalogue.ts';
import { FLAG_PICTURES, flagPicture } from '../../src/client/themes/flags/index.ts';

function hue([r, g, b]: readonly number[]): number {
  const max = Math.max(r!, g!, b!), min = Math.min(r!, g!, b!), d = max - min;
  if (d === 0) return NaN;
  let h = max === r ? ((g! - b!) / d) % 6 : max === g ? (b! - r!) / d + 2 : (r! - g!) / d + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}
const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
const RED_HUE = hue(TR_FLAG_RED);

async function decode(file: string) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

describe('THM-12 flat master: the Turkish Flag Law table', () => {
  it('uses the law\'s proportions (in units of the flag width G)', () => {
    expect(TR_FLAG_TABLE).toEqual({ A: 0.5, B: 0.5, C: 1 / 16, D: 0.4, E: 1 / 3, F: 0.25, L: 1.5, M: 1 / 30 });
  });

  it('places crescent and star where the table says', () => {
    const G = 600;
    const g = turkishFlagGeometry(G);
    expect(g.length).toBeCloseTo(1.5 * G, 9);
    expect(g.sleeve).toBeCloseTo(G / 30, 9);
    // A: outer centre half a width from the sleeve seam; B: outer diameter.
    expect(g.outer).toEqual({ cx: 0.5 * G, cy: G / 2, r: 0.25 * G });
    // C: inner centre 1/16 G further towards the fly; D: inner diameter.
    expect(g.inner.cx - g.outer.cx).toBeCloseTo(G / 16, 9);
    expect(2 * g.inner.r).toBeCloseTo(0.4 * G, 9);
    // E: from the inner circle to the star's circumscribed circle; F: its diameter.
    expect(g.star.cx - g.star.r - (g.inner.cx - g.inner.r)).toBeCloseTo(G / 3, 9);
    expect(2 * g.star.r).toBeCloseTo(0.25 * G, 9);
    expect(g.star.cy).toBe(G / 2);
    // Everything sits on the horizontal centre line.
    expect([g.outer.cy, g.inner.cy]).toEqual([G / 2, G / 2]);
    // The star centre is at 0.8208 G (= 0.5 + 1/16 - 0.2 + 1/3 + 0.125).
    expect(g.star.cx / G).toBeCloseTo(0.5 + 1 / 16 - 0.2 + 1 / 3 + 0.125, 9);
  });

  it('draws a regular five-pointed star with one point towards the hoist', () => {
    const g = turkishFlagGeometry(1);
    const pts = g.star.points;
    expect(pts).toHaveLength(10);
    expect(pts[0]![0]).toBeCloseTo(g.star.cx - g.star.r, 12);
    expect(pts[0]![1]).toBeCloseTo(0.5, 12);
    pts.forEach(([x, y], i) => {
      expect(Math.hypot(x - g.star.cx, y - g.star.cy)).toBeCloseTo(i % 2 === 0 ? g.star.r : g.star.rInner, 12);
    });
    // The inner points lie on the lines between outer points (a pentagram outline, not a fat star).
    const [a, , , , c] = [pts[0]!, pts[1]!, pts[2]!, pts[3]!, pts[4]!];
    const inner = pts[1]!;
    const along = (inner[0] - a[0]) * (c[1] - a[1]) - (inner[1] - a[1]) * (c[0] - a[0]);
    expect(Math.abs(along)).toBeLessThan(1e-12);
  });

  it('colours the field: crescent and star white, the rest red', () => {
    const g = turkishFlagGeometry(1);
    expect(flagColourAt(g, 0.27, 0.5)).toBe('white'); // crescent body on the hoist side
    expect(flagColourAt(g, 0.5625, 0.5)).toBe('red'); // inside the inner circle
    expect(flagColourAt(g, g.star.cx, 0.5)).toBe('white'); // star centre
    expect(flagColourAt(g, 1.4, 0.5)).toBe('red'); // fly
    expect(flagColourAt(g, 0.1, 0.1)).toBe('red');
    expect(flagColourAt(g, -0.01, 0.5)).toBeNull();
    expect(flagColourAt(g, 0.5, 1.01)).toBeNull();
  });

  it('the flat SVG master renders the same picture (sampled pixels)', async () => {
    const { data, info } = await sharp(Buffer.from(turkishFlagSvg(200))).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([300, 200]);
    const at = (u: number, v: number) => {
      const i = (Math.floor(v * 200) * info.width + Math.floor(u * 200)) * 4;
      return [data[i], data[i + 1], data[i + 2]];
    };
    expect(at(0.27, 0.5)).toEqual([255, 255, 255]);
    expect(at(0.5625, 0.5)).toEqual([...TR_FLAG_RED]);
    expect(at(turkishFlagGeometry(1).star.cx, 0.5)).toEqual([255, 255, 255]);
    expect(at(1.4, 0.2)).toEqual([...TR_FLAG_RED]);
  });
});

describe('THM-12 cloth procedure', () => {
  it('shading changes lightness only: the red keeps its hue, white stays neutral', () => {
    for (const dark of [0, 0.1, 0.3, 0.5])
      for (const light of [0, 0.1, 0.25, 0.4]) {
        const red = shade(TR_FLAG_RED, dark, light);
        expect(hueGap(hue(red), RED_HUE), `${dark} ${light}`).toBeLessThan(0.01);
        const white = shade([255, 255, 255], dark, light);
        expect(white[0]).toBe(white[1]);
        expect(white[1]).toBe(white[2]);
      }
    // Darker and lighter, really.
    expect(shade(TR_FLAG_RED, 0.3, 0)[0]).toBeLessThan(TR_FLAG_RED[0]);
    expect(shade(TR_FLAG_RED, 0, 0.3)[1]).toBeGreaterThan(TR_FLAG_RED[1]);
  });

  it('the wave moves the cloth by a few percent at most and the pole holds the hoist still', () => {
    expect(FLAG_WAVE_AMPLITUDE).toBeLessThanOrEqual(0.05);
    for (const look of FLAG_LOOKS)
      for (let u = 0; u <= 1.5; u += 0.01) expect(Math.abs(clothOffset(look, u, 1.5))).toBeLessThanOrEqual(FLAG_WAVE_AMPLITUDE + 1e-12);
    expect(clothAmplitude('pole', 0, 1.5)).toBe(0);
    expect(clothAmplitude('wave', 1.5, 1.5)).toBeCloseTo(FLAG_WAVE_AMPLITUDE, 12);
  });

  it('the warp moves whole columns (never stretches) and its inverse finds the cloth point a pixel shows', () => {
    for (const look of FLAG_LOOKS)
      for (let u = 0; u <= 1.5; u += 0.07) {
        const top = clothSource(look, u, 0.1, 1.5);
        expect(clothSource(look, u, 0.9, 1.5) - top).toBeCloseTo(0.8, 12);
        expect(top + clothOffset(look, u, 1.5)).toBeCloseTo(0.1, 12);
      }
  });
});

describe('THM-12 the emblem keeps its form', () => {
  it('the cloth tilts the star by at most about 12 degrees (D-349 states it), in both looks', () => {
    const g = turkishFlagGeometry(1);
    const du = 1e-4;
    let worst = 0;
    for (const look of FLAG_LOOKS)
      for (let u = g.star.cx - g.star.r; u <= g.star.cx + g.star.r; u += 0.002) {
        const slope = (clothOffset(look, u + du, g.length) - clothOffset(look, u - du, g.length)) / (2 * du);
        worst = Math.max(worst, Math.abs(slope));
      }
    expect((Math.atan(worst) * 180) / Math.PI).toBeLessThanOrEqual(12);
  });
});

describe('THM-12 stored flag pictures', () => {
  const expected = FLAG_KEYS.flatMap((k) => FLAG_LOOKS.flatMap((l) => FLAG_HEIGHTS.map((h) => ({ k, l, h, file: flagFileName(k, l, h) }))));

  it('ships exactly the catalogue\'s pictures, each a transparent WebP at its size and inside its byte limit', async () => {
    const files = readdirSync(FLAG_DIR).filter((f) => f.endsWith('.webp')).sort();
    expect(files).toEqual(expected.map((e) => e.file).sort());
    for (const { k, l, h, file } of expected) {
      const size = statSync(path.join(FLAG_DIR, file)).size;
      expect(size, file).toBeLessThanOrEqual(FLAG_MAX_BYTES[h]);
      const meta = await sharp(path.join(FLAG_DIR, file)).metadata();
      expect([meta.format, meta.width, meta.height, meta.hasAlpha], file).toEqual(['webp', flagPictureSize(k, l, h).width, flagPictureSize(k, l, h).height, true]);
    }
  });

  it('every visible pixel is the flag red (lighter or darker) or a neutral grey or white: never recoloured', async () => {
    for (const { file } of expected) {
      const { data } = await decode(path.join(FLAG_DIR, file));
      let red = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]! < 250) continue;
        const px = [data[i]!, data[i + 1]!, data[i + 2]!];
        const chroma = Math.max(...px) - Math.min(...px);
        if (chroma < 24) continue; // neutral: white, the shaded white, the pole
        red++;
        expect(hueGap(hue(px), RED_HUE), `${file} pixel ${i / 4}: ${px.join(',')}`).toBeLessThan(2);
      }
      expect(red, file).toBeGreaterThan(0);
    }
  });

  it('is cloth, not a flat flag: each column keeps the full flag height, the columns move, and the red has folds', async () => {
    for (const { k, l, h, file } of expected) {
      const { data, width } = await decode(path.join(FLAG_DIR, file));
      const box = flagBox(k, l);
      const tops: number[] = [];
      const lums: number[] = [];
      // Columns inside the flag field (away from its two ends, where the edge is anti-aliased).
      for (let u = 0.05; u <= 1.45; u += 0.05) {
        const x = Math.round((u - box.left) * h);
        let top = -1, bottom = -1;
        for (let y = 0; y < data.length / 4 / width; y++) {
          const i = (y * width + x) * 4;
          if (data[i + 3]! >= 128) {
            if (top < 0) top = y;
            bottom = y;
            const px = [data[i]!, data[i + 1]!, data[i + 2]!];
            if (Math.max(...px) - Math.min(...px) >= 24) lums.push((px[0]! + px[1]! + px[2]!) / 3);
          }
        }
        // Never stretched: the column is as tall as the flag (±2 px of anti-aliasing).
        expect(Math.abs(bottom - top + 1 - h), `${file} u=${u.toFixed(2)}`).toBeLessThanOrEqual(2);
        tops.push(top);
      }
      const travel = Math.max(...tops) - Math.min(...tops);
      // The wave is visible but stays within a few percent of the flag height.
      expect(travel, file).toBeGreaterThanOrEqual(Math.floor(0.02 * h));
      expect(travel, file).toBeLessThanOrEqual(Math.ceil(2 * FLAG_WAVE_AMPLITUDE * h) + 2);
      const mean = lums.reduce((s, x) => s + x, 0) / lums.length;
      const sd = Math.sqrt(lums.reduce((s, x) => s + (x - mean) ** 2, 0) / lums.length);
      expect(sd, `${file} fold shading`).toBeGreaterThan(4);
    }
  });

  it('places the emblem as the law does, through the wave: crescent at the hoist, star towards the fly, never mirrored', async () => {
    const g = turkishFlagGeometry(1);
    // Points of the flat flag (u, v in G) and the colour the stored picture must show there.
    const points: Array<[string, number, number, 'red' | 'white']> = [
      ['crescent body', 0.27, 0.5, 'white'],
      ['star centre', g.star.cx, 0.5, 'white'],
      ['inner circle centre', 0.5625, 0.5, 'red'],
      ['hoist field', 0.1, 0.5, 'red'],
      ['fly', 1.4, 0.5, 'red'],
      // Where a mirrored flag would have its crescent and its star.
      ['mirrored crescent', g.length - 0.27, 0.5, 'red'],
      ['mirrored star', g.length - g.star.cx, 0.5, 'red'],
    ];
    for (const { k, l, h, file } of expected) {
      const { data, width } = await decode(path.join(FLAG_DIR, file));
      const box = flagBox(k, l);
      for (const [name, u, v, colour] of points) {
        // The picture shows the flat point (u, v) at height v + offset in column u (the inverse of clothSource).
        const x = Math.floor((u - box.left) * h);
        const y = Math.floor((v + clothOffset(l, u, g.length) - box.top) * h);
        const i = (y * width + x) * 4;
        const px = [data[i]!, data[i + 1]!, data[i + 2]!];
        const chroma = Math.max(...px) - Math.min(...px);
        expect(data[i + 3], `${file} ${name}`).toBe(255);
        if (colour === 'white') {
          expect(chroma, `${file} ${name}: ${px.join(',')}`).toBeLessThan(4);
          expect(Math.min(...px), `${file} ${name}: ${px.join(',')}`).toBeGreaterThanOrEqual(230);
        } else {
          expect(chroma, `${file} ${name}: ${px.join(',')}`).toBeGreaterThan(100);
          expect(hueGap(hue(px), RED_HUE), `${file} ${name}: ${px.join(',')}`).toBeLessThan(2);
        }
      }
    }
  });

  it('the emblem reads as one white: no fold shadow on the star, only a soft one on the crescent', () => {
    const g = turkishFlagGeometry(1);
    for (const look of FLAG_LOOKS)
      for (let u = 0; u <= g.length; u += 0.004)
        for (let v = 0; v <= 1; v += 0.004) {
          if (flagColourAt(g, u, v) !== 'white') continue;
          const { dark } = clothLight(look, u, v, g.length);
          const grey = shade([255, 255, 255], dark * CLOTH.whiteFold, 0)[0];
          // The star (every pixel of it, from its hoist point on) gets no fold shadow at all, only the bottom edge's fall.
          if (inPolygon(g.star.points, u, v)) expect(dark - CLOTH.fall * v, `${look} star ${u.toFixed(3)},${v.toFixed(3)}`).toBeLessThan(1e-9);
          expect(grey, `${look} ${u.toFixed(3)},${v.toFixed(3)}`).toBeGreaterThanOrEqual(225);
        }
  });

  it("the pole look's white sleeve has a visible edge on a light surface, and stays white in its middle", () => {
    for (const h of FLAG_HEIGHTS) {
      const raw = renderFlagRaw('tr', 'pole', h);
      const box = flagBox('tr', 'pole');
      const at = (u: number, v: number) => {
        const i = (Math.floor((v - box.top) * h) * raw.width + Math.floor((u - box.left) * h)) * 4;
        return [raw.data[i]!, raw.data[i + 1]!, raw.data[i + 2]!, raw.data[i + 3]!];
      };
      const mid = -1 / 60;
      // Middle of the sleeve: white.
      expect(Math.min(...at(mid, 0.5).slice(0, 3)), `${h} middle`).toBeGreaterThanOrEqual(245);
      // Its top and bottom rim: a neutral hairline, darker than a cream surface (#f7f3ea).
      for (const v of [0.5 / h, 1 - 0.5 / h]) {
        const px = at(mid, v);
        expect(Math.max(...px.slice(0, 3)) - Math.min(...px.slice(0, 3)), `${h} rim ${v}`).toBeLessThanOrEqual(1);
        expect(px[0]!, `${h} rim ${v}`).toBeLessThanOrEqual(225);
      }
    }
    expect(SLEEVE.rimDark).toBeLessThan(0.5);
  });

  it('the files are what the script draws today (no hand edits), at every size', { timeout: 120_000 }, async () => {
    for (const { k, l, h, file: name } of expected) {
      const file = path.join(FLAG_DIR, name);
      const committed = await decode(file);
      const fresh = await sharp(await renderFlag(k, l, h)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      expect([fresh.info.width, fresh.info.height]).toEqual([committed.width, committed.height]);
      let diff = 0;
      for (let i = 0; i < committed.data.length; i++) diff += Math.abs(committed.data[i]! - fresh.data[i]!);
      expect(diff / committed.data.length, file).toBeLessThan(0.05);
    }
  });

  it('the client catalogue hands out every picture with its own size, and picks the smallest sharp one', () => {
    for (const { k, l, h } of expected) {
      const p = FLAG_PICTURES[k][l][h];
      expect(p.src).toMatch(/\.webp$/u);
      expect({ width: p.width, height: p.height }).toEqual(flagPictureSize(k, l, h));
    }
    expect(flagPicture('tr', 'wave', 60)).toBe(FLAG_PICTURES.tr.wave[96]);
    expect(flagPicture('tr', 'wave', 150)).toBe(FLAG_PICTURES.tr.wave[192]);
    expect(flagPicture('tr', 'pole', 1000)).toBe(FLAG_PICTURES.tr.pole[384]);
    expect([flagHeightFor(60), flagHeightFor(96), flagHeightFor(97), flagHeightFor(384), flagHeightFor(500)]).toEqual([96, 96, 192, 384, 384]);
  });
});

describe('THM-12 review sheets stay out of the repository', () => {
  // The first lookup asks git; a loaded machine needs more than the default 5 s.
  it('refuses a review folder inside the checkout or the main checkout, and accepts one outside', { timeout: 30_000 }, () => {
    const roots = repositoryRoots();
    expect(roots[0]).toBe(path.resolve(FLAG_DIR, '..', '..', '..', '..'));
    expect(repositoryRoots() === roots).toBe(roots.length > 1); // Only a successful lookup is cached.
    for (const root of roots) {
      expect(() => reviewFolder(path.join(root, 'review'))).toThrow(/outside the repository/u);
      expect(() => reviewFolder(root)).toThrow(/outside the repository/u);
    }
    // A worktree under .claude/worktrees/ of a main checkout: the main checkout is refused too.
    const main = path.resolve(os.tmpdir(), 'cc-main');
    const worktree = path.join(main, '.claude', 'worktrees', 'stage');
    expect(() => reviewFolder(path.join(main, 'sheets'), [worktree, main])).toThrow(/outside the repository/u);
    expect(reviewFolder(path.join(os.tmpdir(), 'cc-review-S63a'), [worktree, main])).toBe(path.join(os.tmpdir(), 'cc-review-S63a'));
    expect(reviewFolder(path.join(os.tmpdir(), 'cc-review-S63a'))).toBe(path.join(os.tmpdir(), 'cc-review-S63a'));
    // A folder inside whose name starts with two dots is still inside.
    for (const root of roots) expect(() => reviewFolder(path.join(root, '..sheets'), roots)).toThrow(/outside the repository/u);
    expect(() => reviewFolder(path.join(main, '..sheets'), [worktree, main])).toThrow(/outside the repository/u);
    // The parent folder itself is outside.
    expect(reviewFolder(path.dirname(main), [main])).toBe(path.dirname(main));
  });

  it('the command line refuses a missing value, an unknown option and a review without its mockups', { timeout: 30_000 }, () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'cc-flag-args-'));
    try {
      const sheets = path.join(tmp, 'sheets');
      expect(parseFlagArgs([], {})).toEqual({ out: undefined, review: undefined, mockups: undefined });
      expect(() => parseFlagArgs(['--review'], {})).toThrow();
      expect(() => parseFlagArgs(['--out'], {})).toThrow();
      expect(() => parseFlagArgs(['--review', '--mockups', tmp], {})).toThrow();
      expect(() => parseFlagArgs(['--review='], {})).toThrow(/needs a value/u);
      expect(() => parseFlagArgs(['--sheets', sheets], {})).toThrow();
      expect(() => parseFlagArgs(['--review', sheets], {})).toThrow(/mockup root/u);
      // An empty mockup root: every missing mockup is an error before anything is written.
      expect(() => parseFlagArgs(['--review', sheets, '--mockups', tmp], {})).toThrow(/mockup missing/u);
      expect(() => parseFlagArgs(['--review', sheets], { CC_MOCKUP_DIR: tmp })).toThrow(/mockup missing/u);
      // Inside the checkout: refused.
      expect(() => parseFlagArgs(['--review', path.join(FLAG_DIR, 'sheets'), '--mockups', tmp], {})).toThrow(/outside the repository/u);
      expect(REVIEW_BOARDS.map((b) => b.name)).toEqual(['explorer', 'strawberry-milk']);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
