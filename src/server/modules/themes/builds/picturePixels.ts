/** Pixel work for theme builds. JS only sees fitted pixels or small previews; decoding and resampling stay in sharp. */
import sharp from 'sharp';
import type { Sharp } from 'sharp';
import { tileEdgesMatch } from '../../files/themePicture.ts';

type Size = { w: number; h: number };
type Dimensions = { width: number; height: number };
type Crop = Dimensions & { left: number; top: number };

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const smoothstep = (v: number) => {
  const t = clamp(v);
  return t * t * (3 - 2 * t);
};

function medianRgb(pixels: Buffer, offsets: number[]) {
  return [0, 1, 2].map((c) => {
    const values = offsets.map((p) => pixels[p + c]!).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)]!;
  });
}

function colorDistance(pixels: Buffer, p: number, rgb: number[]) {
  return Math.max(Math.abs(pixels[p]! - rgb[0]!), Math.abs(pixels[p + 1]! - rgb[1]!), Math.abs(pixels[p + 2]! - rgb[2]!));
}

/** Painted backgrounds use exact RGB near a neutral key and also follow a strong key's hue into shade. */
function groundKey(data: Buffer, ground: number[]) {
  const peak = Math.max(...ground);
  const strongest = ground.indexOf(peak);
  const strong = peak - Math.min(...ground) >= 80;
  return {
    strong,
    distance(p: number) {
      const exact = colorDistance(data, p, ground);
      if (!strong || data[p + strongest]! < 48) return exact;
      // Compare with the key at this pixel's brightness. White/grey and other hues stay foreground.
      const gain = data[p + strongest]! / peak;
      const shade = Math.max(
        Math.abs(data[p]! - ground[0]! * gain),
        Math.abs(data[p + 1]! - ground[1]! * gain),
        Math.abs(data[p + 2]! - ground[2]! * gain),
      );
      return Math.min(exact, shade / gain);
    },
  };
}

function removeGround(data: Buffer, { width, height }: Dimensions, clearHoles: boolean) {
  const border = [];
  for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y++) border.push(y * width, y * width + width - 1);
  const ground = medianRgb(data, border.map((i) => i * 4));
  const key = groundKey(data, ground);
  const hard = 16, soft = 52;
  const uniform = border.filter((i) => key.distance(i * 4) <= hard).length / border.length;
  if (uniform < 0.75) return false;

  const seen = new Uint8Array(width * height);
  const queue = new Uint32Array(seen.length);
  let tail = 0, cleared = 0;
  const around = (i: number, visit: (n: number) => void) => {
    const x = i % width;
    if (x > 0) visit(i - 1);
    if (x < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i < width * (height - 1)) visit(i + width);
  };
  const visit = (i: number) => {
    if (seen[i]) return;
    seen[i] = 1;
    const p = i * 4;
    const distance = key.distance(p);
    if (distance >= soft) return;
    queue[tail++] = i;
    const opacity = smoothstep((distance - hard) / (soft - hard));
    data[p + 3] = Math.round(opacity * 255);
    if (opacity === 0) cleared++;
  };
  for (const i of border) visit(i);
  for (let head = 0; head < tail; head++) around(queue[head]!, visit);
  // On an opaque source this can be the subject OR leftover painted ground.
  // Keep the same rejection threshold; the review message names both possibilities.
  if (edgeIsCutOff(data, { width, height })) return 'cutOff';
  if (uniform < 0.9) return false;

  if (clearHoles || key.strong) {
    // Do not pick out neutral features (e.g. white eyes or a belly) in ordinary artwork.
    // Solid colour pockets need a small hard-key core before we feather their edges as well.
    const checked = seen.slice();
    const minimum = Math.ceil(seen.length * 0.0005);
    const pocket = (i: number) => {
      if (checked[i] || seen[i]) return;
      checked[i] = 1;
      if (key.distance(i * 4) <= hard) queue[tail++] = i;
    };
    for (let i = 0; i < seen.length; i++) {
      tail = 0;
      pocket(i);
      for (let head = 0; head < tail; head++) around(queue[head]!, pocket);
      if (tail < minimum) continue;
      tail = 0;
      visit(i);
      for (let head = 0; head < tail; head++) around(queue[head]!, visit);
    }
  }
  if (cleared < seen.length * 0.05 || diffuseEdge(data, { width, height })) return false;
  unmixEdge(data, { width, height }, ground);
  return !tooMuchPartial(data);
}

/** A long solid run flush with the source boundary is a cut, not a tip touching it. */
function edgeIsCutOff(data: Buffer, { width, height }: Dimensions) {
  const runOn = (first: number, step: number, count: number) => {
    let run = 0;
    for (let i = 0; i < count; i++) {
      run = data[(first + i * step) * 4 + 3]! >= 224 ? run + 1 : 0;
      if (run >= Math.ceil(count * 0.1)) return true;
    }
    return false;
  };
  return runOn(0, 1, width) || runOn((height - 1) * width, 1, width)
    || runOn(0, width, height) || runOn(width - 1, width, height);
}

/** Do not keep a hazy backdrop or a soft cast shadow as a translucent patch. True alpha bypasses this. */
function diffuseEdge(data: Buffer, { width, height }: Dimensions) {
  const semi = (i: number) => {
    const a = data[i * 4 + 3]!;
    return a >= 9 && a < 248;
  };
  const step = Math.max(2, Math.round(Math.min(width, height) * 0.009));
  let broad = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (!semi(i)) continue;
    if (x >= step && x < width - step && y >= step && y < height - step
      && semi(i - step) && semi(i + step) && semi(i - step * width) && semi(i + step * width)) broad++;
  }
  return broad > width * height * 0.005 || tooMuchPartial(data);
}

function tooMuchPartial(data: Buffer) {
  let partial = 0;
  for (let p = 3; p < data.length; p += 4) if (data[p]! > 0 && data[p]! < 255) partial++;
  return partial > data.length / 4 * 0.1;
}

/** Recover the edge's coverage from nearby paint where it explains the pixel as paint over the key. */
function unmixEdge(data: Buffer, { width, height }: Dimensions, ground: number[]) {
  const keyed = Buffer.from(data);
  const { distance } = groundKey(keyed, ground);
  const alpha = (x: number, y: number) => x >= 0 && x < width && y >= 0 && y < height ? keyed[(y * width + x) * 4 + 3]! : 255;
  const rays = [[-1, 0], [0, -1], [1, 0], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]] as const;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = (y * width + x) * 4;
    const mask = keyed[p + 3]!;
    if (!mask) continue;
    // The first few solid pixels of a soft edge can also carry background colour.
    if (mask === 255 && !rays.some(([dx, dy]) => alpha(x + dx * 8, y + dy * 8) < 248)) continue;

    const painted = distance(p);
    let best = painted + 8;
    let coverage = 0;
    let foreground = -1;
    for (const [dx, dy] of rays) for (const step of [4, 8, 12, 16]) {
      const qx = x + dx * step, qy = y + dy * step;
      if (qx < 0 || qx >= width || qy < 0 || qy >= height || alpha(qx, qy) !== 255) continue;
      const q = (qy * width + qx) * 4;
      const score = distance(q) - step * 0.4;
      if (score <= best) continue;
      let dot = 0, length = 0;
      for (let c = 0; c < 3; c++) {
        const ink = keyed[q + c]! - ground[c]!;
        dot += (keyed[p + c]! - ground[c]!) * ink;
        length += ink * ink;
      }
      const a = dot / length;
      if (!Number.isFinite(a) || a <= 0 || a >= 1) continue;
      if (ground.some((g, c) => Math.abs(g + a * (keyed[q + c]! - g) - keyed[p + c]!) > 10)) continue;
      best = score;
      foreground = q;
      coverage = a;
    }
    if (foreground >= 0) {
      data[p + 3] = Math.round(coverage * 255);
      for (let c = 0; c < 3; c++) data[p + c] = keyed[foreground + c]!;
    } else if (mask < 255) {
      const a = mask / 255;
      for (let c = 0; c < 3; c++) data[p + c] = Math.round(255 * clamp((keyed[p + c]! - ground[c]! * (1 - a)) / a / 255));
    }
  }
}

function subjectBounds(data: Buffer, { width, height }: Dimensions, mask = false): Crop | undefined {
  let left = width, right = -1, top = height, bottom = -1, solid = 0;
  for (let i = 0; i < width * height; i++) {
    const a = data[mask ? i : i * 4 + 3]!;
    if (a < (mask ? 1 : 9)) continue;
    if (a >= 128) solid++;
    const x = i % width, y = Math.floor(i / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (mask ? right < left : solid < width * height * 0.005) return undefined;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

export async function fitCutout(image: Sharp, source: Dimensions, { w, h }: Size, { mascot, counter, clearHoles }: {
  mascot: boolean; counter: boolean; clearHoles: boolean;
}): Promise<Sharp | 'cutOff' | undefined> {
  // Inspect the whole oriented source before trimming. Even a tiny slot needs enough edge detail to tell a tip from a cut.
  const { data, info } = await image.clone().resize(Math.max(512, w), Math.max(512, h), { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let clear = 0;
  for (let p = 3; p < data.length; p += 4) if (data[p]! < 9) clear++;
  const hasTransparency = clear >= data.length / 4 * 0.005;
  if (hasTransparency) {
    if (edgeIsCutOff(data, info)) return 'cutOff';
  } else {
    const keyed = removeGround(data, info, clearHoles);
    if (keyed === 'cutOff') return keyed;
    if (!keyed) return undefined;
  }
  const bounds = subjectBounds(data, info);
  if (!bounds) return undefined;

  const margin = Math.round(Math.min(w, h) * (counter ? 0.075 : 0.045));
  const height = h - 2 * margin;
  const width = w - 2 * margin;
  // Project the preview bounds outward onto the original. Shrinking the full canvas first
  // would throw away the subject's detail, especially with the wide margins of a retry.
  let trimmed: Sharp;
  if (hasTransparency) {
    const scaleX = source.width / info.width, scaleY = source.height / info.height;
    const left = Math.floor(bounds.left * scaleX), top = Math.floor(bounds.top * scaleY);
    const width = Math.min(source.width, Math.ceil((bounds.left + bounds.width) * scaleX)) - left;
    const height = Math.min(source.height, Math.ceil((bounds.top + bounds.height) * scaleY)) - top;
    // Preview resampling can extend the bounds by a few pixels. Refine using only
    // the original alpha plane, so the fitted art still reaches the same baseline.
    const mask = await image.clone().extract({ left, top, width, height }).extractChannel('alpha').raw().toBuffer();
    const exact = subjectBounds(mask, { width, height }, true);
    if (!exact) return undefined;
    trimmed = image.ensureAlpha().extract({ ...exact, left: left + exact.left, top: top + exact.top });
  } else {
    trimmed = sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).extract(bounds);
  }
  // Hold the baseline for every pose. Preserve proportions if a very wide pose cannot fill the height.
  const { data: sprite, info: fitted } = await trimmed.resize(width, height, { fit: 'inside' }).raw().toBuffer({ resolveWithObject: true });
  const left = Math.floor((w - fitted.width) / 2);
  const top = mascot ? h - margin - fitted.height : Math.floor((h - fitted.height) / 2);
  return sharp(sprite, { raw: { width: fitted.width, height: fitted.height, channels: 4 } }).extend({
    left, right: w - fitted.width - left, top, bottom: h - fitted.height - top,
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  });
}

function feather(data: Buffer, { w, h }: Size, radius: number, vertical: boolean, flat = 0) {
  const length = vertical ? h : w, lines = vertical ? w : h;
  const stride = vertical ? w : 1, lineStride = vertical ? 1 : w;
  for (let n = 0; n < radius; n++) {
    const mix = 0.5 * (1 - smoothstep((n - flat) / (radius - flat)));
    for (let line = 0; line < lines; line++) {
      const a = (line * lineStride + n * stride) * 3;
      const b = (line * lineStride + (length - 1 - n) * stride) * 3;
      for (let c = 0; c < 3; c++) {
        const x = data[a + c]!, y = data[b + c]!;
        data[a + c] = Math.round(x + (y - x) * mix);
        data[b + c] = Math.round(y + (x - y) * mix);
      }
    }
  }
}

/** Prefer the old midpoint for quiet stock. Otherwise find the lowest-detail join
 * outside the first repair, including the pixels WebP sees around the boundary. */
function quietWrap(data: Buffer, { w, h }: Size, vertical: boolean) {
  const length = vertical ? h : w, lines = vertical ? w : h;
  const stride = vertical ? w : 1, lineStride = vertical ? 1 : w;
  const score = (join: number) => {
    let change = 0;
    for (let line = 0; line < lines; line++) {
      const start = (line * lineStride + (join - 4) * stride) * 3;
      for (let n = 0; n < 7; n++) for (let c = 0; c < 3; c++) {
        const p = start + n * stride * 3 + c;
        change += Math.abs(data[p]! - data[p + stride * 3]!);
      }
    }
    return change / (lines * 7 * 3);
  };
  let best = Math.floor(length / 2), detail = score(best);
  if (detail <= 2) return best;
  for (let join = 36; join <= length - 36; join += 2) {
    const next = score(join);
    if (next < detail) { best = join; detail = next; }
  }
  return best;
}

/** Give lossy WebP calmer neighbourhoods on both sides without changing the interior. */
export async function softenTileWrap(image: Sharp, size: Size) {
  const pixels = await image.clone().raw().toBuffer();
  feather(pixels, size, 8, false, 4);
  feather(pixels, size, 8, true, 4);
  return sharp(pixels, { raw: { width: size.w, height: size.h, channels: 3 } });
}

/** The tile's ground is its most frequent exact RGB colour, before any extra blur. */
export function tileGround(pixels: Buffer): [number, number, number] {
  const counts = new Map<number, number>();
  let mode = 0, highest = 0;
  for (let p = 0; p < pixels.length; p += 3) {
    const rgb = (pixels[p]! << 16) | (pixels[p + 1]! << 8) | pixels[p + 2]!;
    const count = (counts.get(rgb) ?? 0) + 1;
    counts.set(rgb, count);
    if (count > highest) { mode = rgb; highest = count; }
  }
  return [mode >> 16, (mode >> 8) & 255, mode & 255];
}

/** Keep the ground in the palette, even when it is between two ordinary quantization steps. */
export function reduceTileColours(pixels: Buffer, ground: readonly [number, number, number], step: number) {
  return pixels.map((channel, p) => {
    const anchor = ground[p % 3]!;
    return Math.max(0, Math.min(255, anchor + Math.round((channel - anchor) / step) * step));
  });
}

/** Refit wrap pixels after simplifying the tile, then use a lossless encode.
 * Progressively smaller colour fields keep the design even when fine noise won't fit. */
export async function simplifyTile(image: Sharp, size: Size, detail: number) {
  const { w, h } = size;
  // Materialise the reduction before enlarging; Sharp only applies one resize per pipeline.
  const small = await image.clone().resize(detail, detail, { fit: 'fill' }).raw().toBuffer();
  const pixels = await sharp(small, { raw: { width: detail, height: detail, channels: 3 } })
    .resize(w, h, { fit: 'fill', kernel: detail === 32 ? 'nearest' : 'linear' }).raw().toBuffer();
  const radius = detail === 32 ? w / detail : 16;
  feather(pixels, size, radius, false);
  feather(pixels, size, radius, true);
  return sharp(pixels, { raw: { width: w, height: h, channels: 3 } });
}

export async function makeTile(fitted: Sharp, size: Size, texture: boolean): Promise<Sharp> {
  const { w, h } = size;
  // Pale opaque stock: under normal light palettes only the low-contrast motifs/grain show through.
  const opaque = fitted.removeAlpha();
  const pixels = await (texture ? opaque : opaque.linear([0.44, 0.44, 0.44], [138, 137, 136])).raw().toBuffer();
  if (texture) {
    const mean = pixels.reduce((sum, value) => sum + value, 0) / pixels.length;
    for (let p = 0; p < pixels.length; p++) {
      pixels[p] = Math.max(238, Math.min(255, Math.round(248 + (pixels[p]! - mean) * 0.25)));
    }
  }
  feather(pixels, size, 32, false);
  feather(pixels, size, 32, true);
  // Move the original repaired joins inward and wrap at quiet, adjacent source pixels.
  const offset = Buffer.allocUnsafe(pixels.length);
  const top = quietWrap(pixels, size, true), middle = quietWrap(pixels, size, false) * 3;
  for (let y = 0; y < h; y++) {
    const row = ((y + top) % h) * w * 3;
    pixels.copy(offset, y * w * 3, row + middle, row + w * 3);
    pixels.copy(offset, (y + 1) * w * 3 - middle, row, row + middle);
  }
  // Even noisy source pixels at the new wrap should meet continuously.
  feather(offset, size, 8, false);
  feather(offset, size, 8, true);
  return sharp(offset, { raw: { width: w, height: h, channels: 3 } });
}

/** Check the decoded tile: WebP may quantize the two sides of a join differently. */
export async function seamsMatch(bytes: Buffer, { w, h }: Size): Promise<boolean> {
  return tileEdgesMatch(await sharp(bytes).toColourspace('srgb').ensureAlpha().raw().toBuffer(), w, h);
}

export async function makeBand(image: Sharp, { width, height }: Dimensions, { w, h }: Size): Promise<Sharp> {
  const panelWidth = w / 4;
  const preview = await image.clone().resize(160, 100, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  // The background requested in the prompt is all we have: use the dominant colour in the quiet left.
  const ground = medianRgb(preview, Array.from({ length: 40 * 60 }, (_, i) => ((20 + Math.floor(i / 40)) * 160 + i % 40) * 3));
  const fade = Math.round(panelWidth / 5);
  const background = { r: ground[0]!, g: ground[1]!, b: ground[2]! };
  let panel: Buffer;
  if (width === w && height === h) {
    panel = await image.clone().extract({ left: width - panelWidth, top: 0, width: panelWidth, height: h })
      .removeAlpha().raw().toBuffer();
  } else {
    // Find the whole decoration in the right third, rather than selecting a slice through it.
    let l = 160, r = -1, t = 100, b = -1;
    for (let y = 0; y < 100; y++) for (let x = 107; x < 160; x++) {
      if (colorDistance(preview, (y * 160 + x) * 3, ground) <= 16) continue;
      l = Math.min(l, x);
      r = Math.max(r, x);
      t = Math.min(t, y);
      b = Math.max(b, y);
    }
    if (r < 0) return sharp({ create: { width: w, height: h, channels: 3, background } });
    const left = Math.floor(Math.max(106, l - 1) * width / 160);
    const top = Math.floor(Math.max(0, t - 1) * height / 100);
    const crop = {
      left, top,
      width: Math.ceil(Math.min(160, r + 2) * width / 160) - left,
      height: Math.ceil(Math.min(100, b + 2) * height / 100) - top,
    };
    const nominal = panelWidth / (width * 0.33);
    const scale = Math.min(nominal, (panelWidth - fade) / crop.width, h / crop.height);
    const dw = Math.max(1, Math.round(crop.width * scale));
    const dh = Math.max(1, Math.round(crop.height * scale));
    const x = Math.max(fade, Math.min(panelWidth - dw, Math.round((left + crop.width / 2 - width * 0.67) * nominal - dw / 2)));
    const y = Math.floor((h - dh) / 2);
    const detail = image.clone().extract(crop).resize(dw, dh, { fit: 'fill' }).removeAlpha();
    // Materialize the crop before padding; the quiet part of the bar is the same ground throughout.
    panel = await sharp(await detail.raw().toBuffer(), { raw: { width: dw, height: dh, channels: 3 } })
      .extend({ left: x, right: panelWidth - dw - x, top: y, bottom: h - dh - y, background }).raw().toBuffer();
  }
  for (let x = 0; x < fade; x++) {
    const weight = smoothstep(x / fade);
    for (let y = 0; y < h; y++) for (let c = 0; c < 3; c++) {
      const p = (y * panelWidth + x) * 3 + c;
      panel[p] = Math.round(ground[c]! + (panel[p]! - ground[c]!) * weight);
    }
  }
  return sharp(panel, { raw: { width: panelWidth, height: h, channels: 3 } }).extend({
    left: w - panelWidth, right: 0, top: 0, bottom: 0,
    background,
  });
}

/** Keep the bottom of the landscape. On a tiny preview, pick the wide window with the most edge detail. */
export async function stripCrop(image: Sharp, { width, height }: Dimensions, size: Size): Promise<Crop> {
  const w = 192, h = 88;
  const preview = await image.clone().resize(w, h, { fit: 'fill' }).toColourspace('b-w').raw().toBuffer();
  const cropWidth = Math.floor(width * 0.8);
  const cropHeight = Math.round(cropWidth * size.h / size.w);
  const columns = Math.floor(cropWidth * w / width);
  const scores = new Float64Array(w + 1);
  for (let x = 1; x < w; x++) {
    let detail = 0;
    for (let y = Math.max(1, h - Math.floor(cropHeight * h / height)); y < h; y++) {
      const p = y * w + x;
      detail += Math.abs(preview[p]! - preview[p - 1]!) + Math.abs(preview[p]! - preview[p - w]!);
    }
    scores[x + 1] = scores[x]! + detail;
  }
  let best = -Infinity, left = 0;
  for (let x = 0; x + columns <= w; x++) {
    const score = scores[x + columns]! - scores[x]! - Math.abs(x - (w - columns) / 2) * 4;
    if (score > best) { best = score; left = x; }
  }
  return { left: Math.min(width - cropWidth, Math.round(left * width / w)), top: height - cropHeight, width: cropWidth, height: cropHeight };
}
