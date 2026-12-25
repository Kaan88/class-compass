/**
 * Converts the source PNGs of the built-in theme mascots (S52) into the WebP files the client ships.
 *
 *   node scripts/mascot-pictures.ts <folder with {compy,findik,yildiz}-{idle,cheer,thinking,celebrate,sleepy}.png>
 *
 * Per mascot, all five poses are cropped with ONE box (the union of their visible parts plus a margin,
 * made square), so the poses keep the same scale and baseline and switching pose never makes the figure
 * jump. Output: 512×512 transparent WebP (the largest place a mascot is drawn is the celebration at 260 CSS
 * px, so 512 stays sharp at 2x) in src/client/themes/mascots/; Compy's go to
 * src/client/themes/explorer/pictures/mascot.<pose>.webp, with Explorer's other pictures (S57a, D-331). The
 * PNG sources are not kept in the repository (docs/ASSETS.md says where they came from).
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import sharp from 'sharp';

const MASCOTS = ['compy', 'findik', 'yildiz'] as const;
const POSES = ['idle', 'cheer', 'thinking', 'celebrate', 'sleepy'] as const;
const SIZE = 512;
const MARGIN = 0.04; // of the cropped box, on every side

const src = process.argv[2];
if (!src) throw new Error('usage: node scripts/mascot-pictures.ts <png folder>');
const themes = join(import.meta.dirname, '..', 'src', 'client', 'themes');
/** Where a pose goes: Compy belongs to a picture theme, whose files are named by slot. */
const target = (mascot: string, pose: string) => (mascot === 'compy' ? join(themes, 'explorer', 'pictures', `mascot.${pose}.webp`) : join(themes, 'mascots', `${mascot}-${pose}.webp`));
for (const m of MASCOTS) await mkdir(dirname(target(m, 'idle')), { recursive: true });

async function bounds(file: string) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let x0 = info.width, y0 = info.height, x1 = 0, y1 = 0;
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++)
      if (data[(y * info.width + x) * 4 + 3]! > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return { x0, y0, x1, y1, w: info.width, h: info.height };
}

let total = 0;
for (const m of MASCOTS) {
  const all = await Promise.all(POSES.map((p) => bounds(join(src, `${m}-${p}.png`))));
  const x0 = Math.min(...all.map((b) => b.x0)), x1 = Math.max(...all.map((b) => b.x1));
  const y0 = Math.min(...all.map((b) => b.y0)), y1 = Math.max(...all.map((b) => b.y1));
  const { w, h } = all[0]!;
  const side = Math.round(Math.max(x1 - x0, y1 - y0) * (1 + 2 * MARGIN));
  // Centre horizontally; keep the bottom edge (the ground line) at the same margin from the bottom.
  const left = Math.max(0, Math.min(w - side, Math.round((x0 + x1) / 2 - side / 2)));
  const top = Math.max(0, Math.min(h - side, Math.round(y1 + side * MARGIN - side)));
  for (const p of POSES) {
    const buf = await sharp(join(src, `${m}-${p}.png`))
      .extract({ left, top, width: side, height: side })
      .resize(SIZE, SIZE)
      .webp({ quality: 82, alphaQuality: 90, effort: 6 })
      .toBuffer();
    await sharp(buf).toFile(target(m, p));
    total += buf.length;
    console.log(`${m}-${p}.webp ${(buf.length / 1024).toFixed(1)} KB`);
  }
}
console.log(`total ${(total / 1024).toFixed(1)} KB`);
