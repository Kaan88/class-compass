import sharp from 'sharp';

/**
 * Original fictional garden companions, drawn for Class Compass (D-223). This is trusted,
 * release-bundled SVG, not a public asset or a user upload; only a raster leaves the server.
 * Keys are stable: library rows and backups refer to them.
 */
export const STARTER_CHARACTERS = [
  { key: 'pebble', name: { en: 'Pebble Bot', tr: 'Çakıl Robot' } },
  { key: 'puff', name: { en: 'Puff Cloud', tr: 'Pofuduk Bulut' } },
  { key: 'fern', name: { en: 'Fern Snail', tr: 'Eğrelti Salyangozu' } },
] as const;
type ArtKey = (typeof STARTER_CHARACTERS)[number]['key'];
const art: Record<ArtKey, string> = {
  pebble: `<rect width="100" height="100" rx="20" fill="#f4e3bb"/>
    <path d="M31 63v12m37-12v12M49 31V21" stroke-width="5"/>
    <circle cx="49" cy="19" r="4" fill="#f3af72"/>
    <path d="M23 45c-5 0-8 3-8 9s3 8 9 8m52-17c5 0 8 3 8 9s-3 8-9 8" fill="#f3af72"/>
    <path d="M24 44c0-8 6-13 14-13h24c8 0 14 5 14 13v13c0 8-6 14-14 14H38c-8 0-14-6-14-14z" fill="#78b9ae"/>
    <path d="M36 48h1m26 0h1m-22 9q8 7 16 0" stroke-width="4"/>`,
  puff: `<rect width="100" height="100" rx="20" fill="#dcebf8"/>
    <path d="M28 54c0-8 7-14 15-14 3-9 10-14 20-12 8 2 12 8 13 15 8 2 11 8 10 14-1 8-6 13-15 13H31c-10 0-15-6-15-13 0-6 4-10 9-11" fill="#faf7ec"/>
    <path d="M39 54h1m21 0h1m-17 7q5 5 11 0" stroke-width="4"/>
    <path d="M17 26v14m-7-7h14m62 42v12m-6-6h12" stroke="#91689e" stroke-width="3"/>`,
  fern: `<rect width="100" height="100" rx="20" fill="#eddfef"/>
    <path d="M19 68c10 0 11-12 12-17s8-12 16-12c9 0 18 8 18 19h9c10 0 14 5 14 12H23z" fill="#9bc98c"/>
    <circle cx="57" cy="50" r="21" fill="#f5bf82"/>
    <path d="M57 41c9-2 14 11 6 16-5 3-12 0-13-6m-23-3-5-10m13 7 2-11m-9 21h1m8 0h1m-9 6q4 4 8 0" stroke-width="3"/>
    <path d="M76 31q5-9 12-7-1 8-11 10" fill="#9bc98c"/>`,
};

const encoded = new Map<ArtKey, Promise<Buffer>>();
export function starterRaster(key: string): Promise<Buffer> | null {
  const found = STARTER_CHARACTERS.find((s) => s.key === key);
  if (!found) return null;
  let raster = encoded.get(found.key);
  if (!raster) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 100 100"><g fill="none" stroke="#283e45" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${art[found.key]}</g></svg>`;
    raster = sharp(Buffer.from(svg)).webp({ quality: 85 }).toBuffer().catch((err: unknown) => {
      encoded.delete(found.key);
      throw err;
    });
    encoded.set(found.key, raster);
  }
  return raster;
}
