/**
 * A picture theme for the e2e suite before (and beside) the committed art (S56d, D-328): the review fixtures'
 * values with generated pictures, one per slot at its stored size, each padded to the most bytes the slot may
 * weigh, so a budget measured with them is the worst case. The patch travels like the review tool's (S56a,
 * D-323): `review` is added to the first response of the staff app, the student page, the hall board and the
 * scorer, which the client honours only because the test server says `testHooks: true`. The pictures are plain
 * shapes made here; no art is needed.
 */
import sharp from 'sharp';
import type { BrowserContext } from '@playwright/test';
import { drawsAt, PICTURE_SLOTS, SLOTS, SPRITE_SLOTS, type DecoLevel, type PictureSlot } from '../src/shared/themePackage/slots.ts';
import { FIXTURES, type ReviewPatchJson } from './review/fixtures.ts';

const BASE = '/__review-art/e2e/';
/** The slot of a requested picture, or null for any other address. */
export const slotOfUrl = (url: string): PictureSlot | null => {
  const m = /\/__review-art\/e2e\/([A-Za-z.]+?)(?:\.\d)?\.webp$/u.exec(new URL(url).pathname);
  return m && (PICTURE_SLOTS as readonly string[]).includes(m[1]!) ? (m[1] as PictureSlot) : null;
};

/** The slot of a built theme picture (`<slot>-<hash>.webp`, `<slot>.<n>-<hash>.webp`), or null for any other file. */
export const slotOfBuiltFile = (url: string): PictureSlot | null => {
  const m = /\/([A-Za-z]+(?:\.[A-Za-z]+)?)(?:\.\d+)?-[\w-]{8}\.webp$/u.exec(new URL(url).pathname);
  return m && (PICTURE_SLOTS as readonly string[]).includes(m[1]!) ? (m[1] as PictureSlot) : null;
};

/** Everything the student's home may ask for (D-328): these slots, where the level draws them and the theme has them. */
export const homeSlots = (level: DecoLevel, has: (slot: PictureSlot) => boolean = () => true): PictureSlot[] =>
  (['mascot.idle', 'pattern', 'scene.strip'] as const).filter((slot) => has(slot) && (slot === 'mascot.idle' ? level === 'full' : drawsAt(SLOTS[slot].level, level)));

/** What the home asks for later, while idle: the two poses of the animated celebration, at Full only (D-370). */
export const idlePair = (level: DecoLevel, has: (slot: PictureSlot) => boolean = () => true): PictureSlot[] =>
  (level === 'full' && has('mascot.cheer') && has('mascot.celebrate') ? ['mascot.celebrate', 'mascot.cheer'] : []);

const SPRITES: readonly string[] = SPRITE_SLOTS;
const pictures = Object.fromEntries(PICTURE_SLOTS.map((slot) => [slot, SPRITES.includes(slot) ? [`${BASE}${slot}.0.webp`] : `${BASE}${slot}.webp`]));

/** What each slot's generated picture looks like: a dark scene (the hardest one for text), a near-white texture. */
function drawing(slot: PictureSlot): string {
  const { w, h } = SLOTS[slot].size;
  const svg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${inner}</svg>`;
  if (slot === 'scene.back' || slot === 'scene.strip') return svg(`<rect width="${w}" height="${h}" fill="#123a5c"/><circle cx="${w * 0.2}" cy="${h * 0.5}" r="${h * 0.2}" fill="#ffd34d"/>`);
  if (slot === 'texture') return svg(`<rect width="${w}" height="${h}" fill="#f6f8f8"/><circle cx="128" cy="128" r="60" fill="#ece8de"/>`);
  if (slot === 'pattern') return svg(`<rect width="${w}" height="${h}" fill="#ffffff"/><circle cx="128" cy="128" r="40" fill="#7dcbc9"/>`);
  if (slot === 'topBand') return svg(`<rect width="${w}" height="${h}" fill="#f7fbfb"/>`);
  if (slot === 'counter.empty') return svg(`<rect x="24" y="24" width="80" height="80" fill="none" stroke="#123440" stroke-width="8"/>`);
  return svg(`<circle cx="${w / 2}" cy="${h / 2}" r="${h * 0.4}" fill="#2c7a5b"/>`);
}

const made = new Map<PictureSlot, Promise<Buffer>>();
/** The slot's picture, padded after the end of its WebP data (a decoder stops there) to the slot's limit. */
function picture(slot: PictureSlot): Promise<Buffer> {
  let p = made.get(slot);
  if (!p) {
    p = sharp(Buffer.from(drawing(slot))).webp().toBuffer().then((b) => Buffer.concat([b, Buffer.alloc(Math.max(0, SLOTS[slot].maxBytes - b.length))]));
    made.set(slot, p);
  }
  return p;
}

/** The first responses that carry the review signal. */
const SIGNAL_URL = /\/api\/(?:auth\/me|student\/page|board|scorer\/me)$/u;

/**
 * Draws `keys` (built-in keys that classes and pages use now) as the picture theme `fixture` at `level` in every
 * page of `ctx`. Call it before a page opens. The database is not touched.
 */
export async function drawPictureTheme(ctx: BrowserContext, { fixture = 'deepsea', level, keys = ['explorer'] }: { fixture?: string; level: 'calm' | 'balanced' | 'full'; keys?: readonly string[] }): Promise<void> {
  const patch: ReviewPatchJson = { ...FIXTURES[fixture]!, level, pictures };
  const review = { patches: Object.fromEntries(keys.map((k) => [k, patch])) };
  await ctx.route(SIGNAL_URL, async (route) => {
    try {
      const res = await route.fetch();
      const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (body?.testHooks !== true) return await route.fulfill({ response: res });
      return await route.fulfill({ response: res, json: { ...body, review } });
    } catch {
      // The page closed while the response was on its way.
    }
  });
  await ctx.route('**/__review-art/e2e/**', async (route) => {
    const slot = slotOfUrl(route.request().url());
    if (!slot) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ body: await picture(slot), contentType: 'image/webp' });
  });
}
