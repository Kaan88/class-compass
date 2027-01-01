import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { SLOTS, type PictureSlot, type SlotSpec } from '../../../shared/themePackage/slots.ts';

export const hashThemeAsset = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** A 3 px light outline composited below the existing alpha, not inside the cut-out. */
function rimmed(pixels: Buffer, width: number, height: number): Buffer {
  const result = Buffer.from(pixels);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      const alpha = pixels[at + 3]!;
      if (alpha === 255) continue;
      let edge = alpha;
      for (let dy = -3; dy <= 3 && edge < 255; dy++) {
        if (y + dy < 0 || y + dy >= height) continue;
        const dxMax = Math.floor(Math.sqrt(9 - dy * dy));
        for (let dx = -dxMax; dx <= dxMax; dx++) {
          if (x + dx < 0 || x + dx >= width) continue;
          edge = Math.max(edge, pixels[((y + dy) * width + x + dx) * 4 + 3]!);
        }
      }
      const behind = edge * (255 - alpha) / 255;
      const combined = alpha + behind;
      if (!combined) continue;
      for (let channel = 0; channel < 3; channel++) result[at + channel] = Math.round((pixels[at + channel]! * alpha + 255 * behind) / combined);
      result[at + 3] = Math.round(combined);
    }
  }
  return result;
}

export class ThemePictureFault extends Error {
  readonly reason: 'pictureFormat' | 'pictureAlpha' | 'pictureBytes';
  constructor(reason: ThemePictureFault['reason']) {
    super(reason);
    this.reason = reason;
  }
}

/** Decoded sRGB RGBA must meet the same seam limits on both axes. */
export function tileEdgesMatch(pixels: Buffer, width: number, height: number) {
  let total = 0;
  const check = (a: number, b: number) => {
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(pixels[a * 4 + c]! - pixels[b * 4 + c]!);
      total += d;
      if (d > 12) return false;
    }
    return true;
  };
  for (let x = 0; x < width; x++) if (!check(x, (height - 1) * width + x)) return false;
  for (let y = 0; y < height; y++) if (!check(y * width, y * width + width - 1)) return false;
  return total / ((width + height) * 3) <= 3;
}

// Check the container only: no profiles, metadata, animation or bytes after the image chunk.
// The decoder does not report how many bytes it used inside that chunk.
function simpleWebp(source: Buffer) {
  if (source.length < 20 || source.toString('latin1', 0, 4) !== 'RIFF' || source.toString('latin1', 8, 12) !== 'WEBP' ||
    !['VP8 ', 'VP8L'].includes(source.toString('latin1', 12, 16))) return false;
  const size = source.readUInt32LE(16);
  return source.readUInt32LE(4) + 8 === source.length && 20 + size + size % 2 === source.length;
}

/** Decode and check bounded still WebP. Keep seam-safe tiles without extra chunks intact across servers. */
export async function encodeThemePicture(slot: PictureSlot, source: Buffer, knownBytes: boolean, ground?: { base: string; opacity: number }, rim = false) {
  const spec: SlotSpec = SLOTS[slot];
  const input = sharp(source, { limitInputPixels: spec.size.w * spec.size.h + 800 * 560, failOn: 'warning' });
  const { width, height, format, pages } = await input.metadata();
  if (format !== 'webp' || (pages ?? 1) !== 1 || ![spec.size, ...(spec.accept ?? [])].some(({ w, h }) => width === w && height === h)) throw new ThemePictureFault('pictureFormat');
  const quality = slot === 'texture' || slot === 'pattern' ? 95 : 85;
  const applyRim = rim && spec.kind === 'cutout';
  const decode = (image: ReturnType<typeof sharp>) => image.toColourspace('srgb').ensureAlpha().raw().toBuffer();
  const eligible = !applyRim && source.length <= spec.maxBytes;
  const candidate = eligible && !knownBytes && spec.kind === 'tile' && simpleWebp(source) ? await decode(input.clone()) : undefined;
  const preserve = eligible && (knownBytes || (candidate && tileEdgesMatch(candidate, width, height)));
  const prepared = applyRim
    ? sharp(rimmed(await decode(input.clone()), width, height), { raw: { channels: 4, width, height } })
    : input.clone();
  const encode = (q: number) => prepared.clone().webp({ quality: q, alphaQuality: 100 }).toBuffer();
  let bytes = preserve ? source : await encode(quality);
  // Encoding a compressed picture again can make it bigger: one that arrived inside the limit is not refused for that.
  for (let less = 10; less <= 30 && source.length <= spec.maxBytes && bytes.length > spec.maxBytes; less += 10) bytes = await encode(quality - less);
  if (bytes.length > spec.maxBytes) throw new ThemePictureFault('pictureBytes');
  const pixels = bytes === source && candidate ? candidate : await decode(bytes === source ? input : sharp(bytes, { failOn: 'warning' }));
  let left = width, right = -1, top = height, bottom = -1;
  let visible = 0;
  let transparent = 0;
  const hist = new Uint32Array(256);
  const minimum = [255, 255, 255], maximum = [0, 0, 0];
  const rgb = ground ? [1, 3, 5].map((i) => Number.parseInt(ground.base.slice(i, i + 2), 16)) : [];
  for (let i = 0; i < width * height; i++) {
    const p = i * 4;
    const alpha = pixels[p + 3]!;
    if (alpha < 255) transparent++;
    if (ground) {
      const opacity = ground.opacity * alpha / 255;
      for (const [channel, base] of rgb.entries()) {
        const value = pixels[p + channel]! * opacity + base * (1 - opacity);
        minimum[channel] = Math.min(minimum[channel]!, Math.floor(value));
        maximum[channel] = Math.max(maximum[channel]!, Math.ceil(value));
      }
    }
    if (alpha === 0) continue;
    visible++;
    const x = i % width, y = Math.floor(i / width);
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    const luma = Math.round(0.2126 * pixels[p]! + 0.7152 * pixels[p + 1]! + 0.0722 * pixels[p + 2]!);
    hist[luma] = (hist[luma] ?? 0) + 1;
  }
  if (!visible || (spec.kind === 'cover' && transparent) || (spec.kind === 'cutout' && !transparent)) throw new ThemePictureFault('pictureAlpha');
  const percentile = (fraction: number) => {
    let sum = 0;
    return hist.findIndex((count) => (sum += count) >= visible * fraction);
  };
  const sha256 = hashThemeAsset(bytes);
  const hex = (channels: number[]) => '#' + channels.map((c) => c.toString(16).padStart(2, '0')).join('');
  return { bytes, appliedRim: applyRim, grounds: ground ? [hex(minimum), hex(maximum)] : [], lock: { sha256, width, height, bytes: bytes.length, alphaBox: [left, top, right + 1, bottom + 1], luminance: [percentile(0.05), percentile(0.5), percentile(0.95)], checks: ['webp', 'still', 'size', 'alpha', 'bytes'] } };
}
