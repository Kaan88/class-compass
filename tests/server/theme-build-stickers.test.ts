/** THM-10 D-373: dense stickers retain their palest ground and the intended design. */
import sharp from 'sharp';
import { expect, it } from 'vitest';
import { makeTile, reduceTileColours, seamsMatch, tileGround } from '../../src/server/modules/themes/builds/picturePixels.ts';
import { finishPicture } from '../../src/server/modules/themes/builds/pictures.ts';
import { SLOTS } from '../../src/shared/themePackage/slots.ts';

/** A sheet of small outlined stickers on pink-white stock, with detail inside each motif. */
function stickerSource(seed: number) {
  let state = seed;
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const colours = ['#eb3f92', '#21b5dd', '#ffcb39', '#8846da', '#32b67b', '#ee7241'];
  const defs = colours.map((c, i) =>
    `<linearGradient id="paint${i}" x2="0.8" y2="1"><stop stop-color="#ffe6bc"/><stop offset=".38" stop-color="${c}"/><stop offset="1" stop-color="#513047"/></linearGradient>`).join('');
  const motifs = [
    '<path d="M-32 8Q-36-45 0-44T32 8L21 8Q24-29 0-29T-21 8Z"/><rect x="-36" y="-4" width="18" height="29" rx="6"/><rect x="18" y="-4" width="18" height="29" rx="6"/>',
    '<rect x="-15" y="-35" width="30" height="46" rx="15"/><path d="M-23-3v6a23 23 0 0 0 46 0v-6M0 26v14m-16 0h32M-9-18h18m-18 8h18" fill="none"/>',
    '<path d="m0-34 10 22 24 3-18 16 5 24L0 19-21 31l5-24-18-16 24-3Z"/><path d="m-22 28-10 10m57-11 10 10M-23-24l-12-9m59 10 12-10" fill="none"/>',
    '<path d="M-32-21h64v32l-12 20h-40l-12-20Z"/><path d="M-32-12h-11v12l11 13m64-25h11v12L32 13M0 31v11m-16 0h32M-17-8h34M-17 1h34" fill="none"/>',
  ];
  const art = [];
  for (let i = 0; i < 11 * 11; i++) {
    const x = (i % 11 + 0.5) * 1024 / 11 + (random() - 0.5) * 121;
    const y = (Math.floor(i / 11) + 0.5) * 1024 / 11 + (random() - 0.5) * 121;
    const scale = 0.65 + 0.85 * random(), angle = (random() - 0.5) * 90;
    const motif = motifs[Math.floor(random() * motifs.length)]!;
    art.push(`<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})" stroke="#4a3149" stroke-width="3.5" stroke-linecap="round" fill="url(#paint${Math.floor(random() * colours.length)})">${motif}</g>`);
  }
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><defs>${defs}</defs><rect width="1024" height="1024" fill="#fdfbfd"/>${art.join('')}</svg>`));
}

// All three used to fall back to colour steps that turned the pink-white ground flat pink-grey.
const cases = [
  { seed: 3, width: 1536, sharpen: { sigma: 1 } },
  { seed: 7, width: 2048 },
  { seed: 20, width: 2048, sharpen: { sigma: 1.5, m1: 2, m2: 4 } },
];

it.each(cases)('preserves the pale ground and detail at $width px ($sharpen)', async ({ seed, width, sharpen }) => {
  const drawing = stickerSource(seed).resize(width, width);
  const source = await (sharpen ? drawing.sharpen(sharpen) : drawing).png().toBuffer();
  const { size } = SLOTS.pattern;
  const ideal = await makeTile(sharp(source).resize(size.w, size.h).flatten({ background: '#fff' }), size, false);
  const want = await ideal.raw().toBuffer();
  const finished = await finishPicture('pattern', source);
  const stored = await sharp(finished).removeAlpha().raw().toBuffer();
  const ground = tileGround(want);
  expect(ground).toEqual([249, 247, 247]);
  tileGround(stored).forEach((value, i) => expect(Math.abs(value - ground[i]!)).toBeLessThanOrEqual(3));
  const mse = want.reduce((sum, v, i) => sum + (v - stored[i]!) ** 2, 0) / want.length;
  expect(10 * Math.log10(255 ** 2 / mse)).toBeGreaterThan(24);
  expect(finished.length).toBeLessThanOrEqual(65_536);
  expect(await seamsMatch(finished, size)).toBe(true);
});

it('keeps the exact RGB ground in every fallback colour step', () => {
  const ground = [249, 247, 247] as const;
  const tile = Buffer.from([...ground, 250, 245, 250, 202, 179, 155, ...ground]);
  expect(tileGround(tile)).toEqual(ground);
  for (const step of [8, 16, 24]) {
    const reduced = reduceTileColours(tile, ground, step);
    expect([...reduced.subarray(0, 6)]).toEqual([...ground, ...ground]);
    expect([...reduced.subarray(9)]).toEqual([...ground]);
    expect(reduced.subarray(6, 9)).not.toEqual(tile.subarray(6, 9));
  }
});
