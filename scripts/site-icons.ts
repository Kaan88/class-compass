/**
 * The website's own icons: the compass from the Explorer mascot, drawn simply enough to read at 16 px in a browser tab.
 * Writes public/favicon.svg, public/favicon.ico (16, 32 and 48 px) and public/apple-touch-icon.png (180 px).
 * Run `node scripts/site-icons.ts` after changing the drawing; the files are committed. The Super Speakers pages use
 * icons of their own (`scripts/speakers-icons.ts`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');

/** `corner` rounds the tile; a phone's home screen rounds the icon itself, so it gets a full square. */
const svg = (corner: number): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="${corner}" fill="#21695a"/>
  <circle cx="32" cy="32" r="25" fill="#fdf6e6"/>
  <g transform="rotate(35 32 32)">
    <path d="M32 10l8 22h-16z" fill="#d9601f"/>
    <path d="M32 54l8-22h-16z" fill="#22383f"/>
  </g>
  <circle cx="32" cy="32" r="3.5" fill="#fdf6e6"/>
</svg>
`;

const png = (corner: number, size: number): Promise<Buffer> =>
  sharp(Buffer.from(svg(corner)), { density: 72 * 8 }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();

/** An .ico file is a small table of sizes followed by the pictures themselves, here as PNGs. */
function ico(pictures: ReadonlyArray<{ size: number; data: Buffer }>): Buffer {
  const head = Buffer.alloc(6 + 16 * pictures.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pictures.length, 4);
  let offset = head.length;
  pictures.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size, at);
    head.writeUInt8(size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pictures.map((p) => p.data)]);
}

fs.writeFileSync(path.join(OUT, 'favicon.svg'), svg(14));
fs.writeFileSync(path.join(OUT, 'favicon.ico'), ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(14, size) })))));
fs.writeFileSync(path.join(OUT, 'apple-touch-icon.png'), await png(0, 180));
for (const name of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png']) console.log(`wrote ${name}: ${fs.statSync(path.join(OUT, name)).size} bytes`);
