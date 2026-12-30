/** Pixel work for theme builds. JS only sees fitted pixels or small previews; decoding and resampling stay in sharp. */
import sharp from 'sharp';
import type { Sharp } from 'sharp';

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

/** Key out a flat background only where connected to the image border. Interior matches are left alone. */
function removeGround(data: Buffer, { width, height }: Dimensions): boolean {
  const border = [];
  for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y++) border.push(y * width, y * width + width - 1);
  const ground = medianRgb(data, border.map((i) => i * 4));
  const hard = 16, soft = 52;
  if (border.filter((i) => colorDistance(data, i * 4, ground) <= hard).length < border.length * 0.9) return false;

  const seen = new Uint8Array(width * height);
  const queue = new Uint32Array(seen.length);
  let tail = 0, cleared = 0;
  const visit = (i: number) => {
    if (seen[i]) return;
    seen[i] = 1;
    const p = i * 4;
    const distance = colorDistance(data, p, ground);
    if (distance >= soft) return;
    queue[tail++] = i;
    const opacity = smoothstep((distance - hard) / (soft - hard));
    data[p + 3] = Math.round(opacity * 255);
    if (opacity === 0) cleared++;
    else for (let c = 0; c < 3; c++) {
      // Unmix the old background color from the partially keyed edge to avoid a colored halo.
      data[p + c] = Math.round(255 * clamp((data[p + c]! - ground[c]! * (1 - opacity)) / opacity / 255));
    }
  };
  for (const i of border) visit(i);
  for (let head = 0; head < tail; head++) {
    const i = queue[head]!;
    const x = i % width;
    if (x > 0) visit(i - 1);
    if (x < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i < width * (height - 1)) visit(i + width);
  }
  return cleared >= width * height * 0.05;
}

function subjectBounds(data: Buffer, { width, height }: Dimensions): Crop | undefined {
  let left = width, right = -1, top = height, bottom = -1, solid = 0;
  for (let i = 0; i < width * height; i++) {
    const a = data[i * 4 + 3]!;
    if (a < 9) continue;
    if (a >= 128) solid++;
    const x = i % width, y = Math.floor(i / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (solid < width * height * 0.005) return undefined;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

export async function fitCutout(image: Sharp, { w, h }: Size, mascot: boolean, counter: boolean): Promise<Sharp | undefined> {
  const { data, info } = await image.resize(w, h, { fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (!data.some((v, i) => i % 4 === 3 && v < 255) && !removeGround(data, info)) return undefined;
  const bounds = subjectBounds(data, info);
  if (!bounds) return undefined;

  const margin = Math.round(Math.min(w, h) * (counter ? 0.075 : 0.045));
  const height = h - 2 * margin;
  const width = w - 2 * margin;
  const trimmed = sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).extract(bounds);
  // Hold the baseline for every pose. Preserve proportions if a very wide pose cannot fill the height.
  const { data: sprite, info: fitted } = await trimmed.resize(width, height, { fit: 'inside' }).raw().toBuffer({ resolveWithObject: true });
  const left = Math.floor((w - fitted.width) / 2);
  const top = mascot ? h - margin - fitted.height : Math.floor((h - fitted.height) / 2);
  return sharp(sprite, { raw: { width: fitted.width, height: fitted.height, channels: 4 } }).extend({
    left, right: w - fitted.width - left, top, bottom: h - fitted.height - top,
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  });
}

function feather(data: Buffer, { w, h }: Size, radius: number, vertical: boolean) {
  const length = vertical ? h : w, lines = vertical ? w : h;
  const stride = vertical ? w : 1, lineStride = vertical ? 1 : w;
  for (let n = 0; n < radius; n++) {
    const mix = 0.5 * (1 - smoothstep(n / radius));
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

export async function makeTile(fitted: Sharp, size: Size, texture: boolean): Promise<Sharp> {
  const { w, h } = size;
  // Pale opaque stock: under normal light palettes only the low-contrast motifs/grain show through.
  const pixels = await fitted.removeAlpha().linear(texture ? 0.065 : [0.44, 0.44, 0.44], texture ? 238 : [138, 137, 136]).raw().toBuffer();
  feather(pixels, size, 32, false);
  feather(pixels, size, 32, true);
  // Move the repaired joins to the center. The new wrap meets already-adjacent source pixels.
  const offset = Buffer.allocUnsafe(pixels.length);
  for (let y = 0; y < h; y++) {
    const row = ((y + Math.floor(h / 2)) % h) * w * 3;
    const middle = Math.floor(w / 2) * 3;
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
  const pixels = await sharp(bytes).removeAlpha().raw().toBuffer();
  let total = 0;
  const check = (a: number, b: number) => {
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(pixels[a * 3 + c]! - pixels[b * 3 + c]!);
      total += d;
      if (d > 12) return false;
    }
    return true;
  };
  for (let x = 0; x < w; x++) if (!check(x, (h - 1) * w + x)) return false;
  for (let y = 0; y < h; y++) if (!check(y * w, y * w + w - 1)) return false;
  return total / ((w + h) * 3) <= 3;
}

export async function makeBand(image: Sharp, { width, height }: Dimensions, { w, h }: Size): Promise<Sharp> {
  const panelWidth = w / 4;
  const preview = await image.clone().resize(160, 100, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  // The background requested in the prompt is all we have: use the dominant colour in the quiet left.
  const ground = medianRgb(preview, Array.from({ length: 40 * 60 }, (_, i) => ((20 + Math.floor(i / 40)) * 160 + i % 40) * 3));
  const finished = width === w && height === h;
  const cropWidth = finished ? panelWidth : Math.max(1, Math.round(width * 0.33));
  const cropHeight = Math.min(height, Math.max(1, Math.round(cropWidth * h / panelWidth)));
  const rows = Math.max(1, Math.round(cropHeight / height * 100));
  let top = 0;
  if (!finished) {
    // Select the narrow slice near mid-height with the most decoration on the far right.
    const scores = new Float64Array(101);
    for (let y = 0; y < 100; y++) {
      let detail = 0;
      for (let x = 120; x < 160; x++) detail += Math.max(0, colorDistance(preview, (y * 160 + x) * 3, ground) - 12);
      scores[y + 1] = scores[y]! + detail;
    }
    let best = -Infinity;
    for (let y = 0; y + rows <= 100; y++) {
      const distance = Math.abs(y + rows / 2 - 50);
      if (distance > 26) continue;
      const weight = (scores[y + rows]! - scores[y]!) / (rows * 40) - distance * 0.2;
      if (weight > best) { best = weight; top = y; }
    }
    top = Math.min(height - cropHeight, Math.round(top / 100 * height));
  }
  const panel = await image.clone().extract({ left: width - cropWidth, top, width: cropWidth, height: cropHeight })
    .resize(panelWidth, h, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  const fade = Math.round(panelWidth / 5);
  for (let x = 0; x < fade; x++) {
    const weight = smoothstep(x / fade);
    for (let y = 0; y < h; y++) for (let c = 0; c < 3; c++) {
      const p = (y * panelWidth + x) * 3 + c;
      panel[p] = Math.round(ground[c]! + (panel[p]! - ground[c]!) * weight);
    }
  }
  return sharp(panel, { raw: { width: panelWidth, height: h, channels: 3 } }).extend({
    left: w - panelWidth, right: 0, top: 0, bottom: 0,
    background: { r: ground[0]!, g: ground[1]!, b: ground[2]! },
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
