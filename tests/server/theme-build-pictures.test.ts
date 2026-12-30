/** S61, THM-10: test the local picture pipeline, with no provider calls or real data. */
import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { BUILD_PICTURES, BUILD_TEXT_LIMITS, DERIVED_PICTURES } from '../../src/shared/contracts/themeBuilds.ts';
import { pictureFile } from '../../src/shared/themePackage/bundle.ts';
import { ThemePackage } from '../../src/shared/themePackage/schema.ts';
import { MASCOT_SLOTS, PICTURE_BUDGETS, SLOTS } from '../../src/shared/themePackage/slots.ts';
import type { PictureSlot } from '../../src/shared/themePackage/slots.ts';
import { encodeThemePicture } from '../../src/server/modules/files/themePicture.ts';
import { validateThemeBundle } from '../../src/server/modules/themes/bundle.ts';
import { buildPrompt, deriveStrip, finishPicture, UnusablePicture } from '../../src/server/modules/themes/builds/pictures.ts';

const pkg = ThemePackage.parse(JSON.parse(await readFile(new URL('../../docs/examples/harbour.theme.json', import.meta.url), 'utf8')));
const markers = {
  key: 'private-key-marker',
  name: { en: 'Internal name marker', tr: 'İç ad işareti' },
  description: { en: 'Private description marker', tr: 'Özel açıklama işareti' },
};
const texts = { mascot: 'a small red fox with a blue scarf', scene: 'a meadow full of oaks', style: 'soft colored pencil' };
const note = 'Keep edges round';
const slotOf = (id: string) => id.replace(/\.\d+$/u, '') as PictureSlot;
const fromProvider = BUILD_PICTURES.filter((id) => !DERIVED_PICTURES.includes(id));

describe('THM-10 picture prompts', () => {
  it.each(fromProvider)('uses only the allowed prompt fields for %s', (id) => {
    const slot = slotOf(id);
    const bandColor = '#f6e9d1';
    const artPalette = ['#123456', '#234567', '#345678', '#456789', '#56789a'];
    const req = buildPrompt(id, { ...pkg, ...markers, bandColor, artPalette }, texts, note);
    expect(req.prompt.length).toBeLessThan(2500);
    expect(req.prompt).toContain('Friendly art for a primary school classroom');
    expect(req.prompt).toContain('No text, letters, numbers, logos, flags, or real people');
    expect(req.prompt).toContain(texts.style);
    expect(req.prompt).toContain(note);
    for (const color of artPalette) expect(req.prompt).toContain(color);
    expect(req.prompt.includes(bandColor)).toBe(id === 'topBand');
    const isPose = slot.startsWith('mascot.');
    const isIllustration = slot.startsWith('illustration.');
    expect(req.prompt.includes(texts.mascot)).toBe(isPose || isIllustration);
    expect(req.prompt.includes(texts.scene)).toBe(!isPose);
    for (const privateText of [markers.key, ...Object.values(markers.name), ...Object.values(markers.description)]) {
      expect(req.prompt).not.toContain(privateText);
    }
    expect(req.shape).toBe(['scene.back', 'topBand'].includes(id) ? 'landscape' : 'square');
    expect(req.background).toBe(SLOTS[slot].kind === 'cutout' ? 'transparent' : 'opaque');
    if (req.background === 'transparent') expect(req.prompt).toContain('one plain, flat colour far from all subject colours');
    expect(req.quality).toBe(['scene.back', 'mascot.idle'].includes(id) ? 'high' : /counter|sprites/u.test(id) ? 'low' : 'medium');
    expect(req.references).toEqual(id === 'counter.filled' ? ['counter.empty'] : (isIllustration || (isPose && id !== 'mascot.idle')) ? ['mascot.idle'] : []);
    const longest = buildPrompt(id, pkg, {
      mascot: 'm'.repeat(BUILD_TEXT_LIMITS.mascot),
      scene: 's'.repeat(BUILD_TEXT_LIMITS.scene),
      style: 't'.repeat(BUILD_TEXT_LIMITS.style),
    }, 'n'.repeat(BUILD_TEXT_LIMITS.note));
    expect(longest.prompt.length).toBeLessThan(2500);
  });

  it('uses distinct prompts for the sprites and will not request the derived strip', () => {
    for (const list of ['ambient.sprites', 'celebration.sprites']) {
      const sprites = fromProvider.filter((id) => id.startsWith(list)).map((id) => buildPrompt(id, pkg, texts, ''));
      expect(new Set(sprites.map(({ prompt }) => prompt)).size).toBe(3);
    }
    expect(() => buildPrompt('scene.strip', pkg, texts, '')).toThrow(UnusablePicture);
    expect(() => buildPrompt('ambient.sprites.3', pkg, texts, '')).toThrow(UnusablePicture);
  });
});

function svg(width: number, height: number, shapes: string): Buffer {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${shapes}</svg>`);
}

function pose(offset: number) {
  const tall = 300 + offset * 25;
  const x = 210 + offset * 33;
  const y = 95 + offset * 28;
  return sharp(svg(720, 720, `
    <g transform="translate(${x} ${y})">
      <ellipse cx="110" cy="${tall * 0.66}" rx="112" ry="${tall * 0.34}" fill="#e37c55"/>
      <path d="M 27 95 L 40 5 L 99 59 L 156 59 L 192 2 L 202 95" fill="#dc623d"/>
      <ellipse cx="116" cy="118" rx="87" ry="66" fill="#e9895b"/>
      <circle cx="87" cy="122" r="8" fill="#51333d"/><circle cx="145" cy="122" r="8" fill="#51333d"/>
      <ellipse cx="117" cy="149" rx="30" ry="13" fill="#f9e3cf"/>
      <path d="M 55 163 Q 112 196 175 163 L 180 184 Q 116 222 57 181 Z" fill="#426f9e"/>
    </g>`)).png().toBuffer();
}

async function scenery() {
  const width = 1536, height = 1024;
  const { data } = await sharp(svg(width, height, `
    <rect width="1536" height="1024" fill="#e4f4e7"/>
    <path d="M 0 856 Q 253 752 516 887 Q 912 940 1536 796 L 1536 1024 H 0 Z" fill="#87b38b"/>
    <path d="M 0 983 Q 510 923 1050 1001 Q 1290 1008 1536 931 V 1024 H 0 Z" fill="#f1c497"/>
    <path d="M 14 969 L 148 801 L 279 969 Z" fill="#c6603f"/>
    <path d="M 1170 1017 L 1174 754 L 1219 751 L 1244 1024 Z" fill="#6c4943"/>
    <circle cx="1200" cy="748" r="156" fill="#316d60"/>
    <circle cx="1340" cy="795" r="125" fill="#2b605c"/>`)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let state = 12345;
  for (let i = 0; i < data.length; i += 3) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const noise = (state >>> 24) - 128;
    for (let c = 0; c < 3; c++) data[i + c] = Math.min(255, Math.max(0, data[i + c]! + noise * 0.44));
  }
  return sharp(data, { raw: { width, height, channels: 3 } }).jpeg({ quality: 93 }).toBuffer();
}

const band = () => sharp(svg(1536, 1024, `
  <rect width="1536" height="1024" fill="#f6e9d1"/>
  <path d="M 1160 535 Q 1320 565 1536 530" fill="none" stroke="#c6a478" stroke-width="5"/>
  <path d="M 1240 538 L 1300 475 L 1360 538 Z" fill="#c6603f"/>
  <circle cx="1430" cy="500" r="29" fill="#437362"/>
  <path d="M 1430 513 V 540" stroke="#745549" stroke-width="10"/>`)).png().toBuffer();

const tile = () => sharp(svg(540, 540, `
  <defs>
    <linearGradient id="g" x2="1" y2="1">
      <stop stop-color="#766282"/><stop offset="1" stop-color="#fdf7dd"/>
    </linearGradient>
    <pattern id="p" width="71" height="59" patternUnits="userSpaceOnUse">
      <path d="M 44 9 Q 11 14 30 35 Q 52 34 44 9 Z" fill="#527b72" fill-opacity=".6"/>
    </pattern>
  </defs>
  <rect width="540" height="540" fill="url(#g)"/>
  <rect width="540" height="540" fill="url(#p)"/>`)).png().toBuffer();

const keyedCounter = (filled: boolean) => sharp(svg(512, 512, `
  <rect width="512" height="512" fill="#39dc39"/>
  <circle cx="256" cy="251" r="158" fill="#3b3761"/>
  <circle cx="256" cy="251" r="119" fill="${filled ? '#ebc078' : '#39dc39'}"/>
  ${filled ? '<path d="M256 126 L283 222 L376 251 L283 279 L256 375 L229 279 L135 251 L229 222 Z" fill="#c96362"/>' : ''}
`)).jpeg({ quality: 95 }).toBuffer();

const simpleSprite = (index: number) => sharp(svg(360, 360, [
  '<path d="M 186 93 Q 87 122 98 214 Q 211 303 247 84 Q 231 99 186 93 Z" fill="#508779"/>',
  '<path d="M 184 186 Q 104 70 73 119 Q 50 178 196 248 Q 304 166 287 107 Q 240 69 184 186 Z" fill="#826a9f"/>',
  '<circle cx="175" cy="182" r="95" fill="#c66072"/><circle cx="150" cy="145" r="25" fill="#f2c1be"/>',
][index]!)).png().toBuffer();

const sources = new Map<string, Buffer>();
const results = new Map<string, Buffer>();

beforeAll(async () => {
  const [scene, topBand, paper, idle, empty, full, ...sprites] = await Promise.all([
    scenery(), band(), tile(), pose(0), keyedCounter(false), keyedCounter(true), simpleSprite(0), simpleSprite(1), simpleSprite(2),
  ]);
  for (const [i, id] of MASCOT_SLOTS.entries()) sources.set(id, i === 0 ? idle : await pose(i));
  for (const id of fromProvider) {
    if (id.startsWith('illustration.')) sources.set(id, idle);
    if (id.includes('.sprites.') || id === 'frame.cornerAccent') sources.set(id, sprites[Number(id.at(-1)) || 0]!);
  }
  for (const [id, bytes] of Object.entries({ 'scene.back': scene, topBand, texture: paper, pattern: paper, 'counter.empty': empty, 'counter.filled': full })) {
    sources.set(id, bytes);
  }
});

describe('THM-10 picture finishing', () => {
  it.each(fromProvider)('stores %s at the slot size with valid WebP, alpha and bytes', async (id) => {
    const slot = slotOf(id);
    const bytes = await finishPicture(id, sources.get(id)!);
    const spec = SLOTS[slot];
    const meta = await sharp(bytes).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: spec.size.w, height: spec.size.h, hasAlpha: spec.kind === 'cutout' });
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(bytes.length).toBeLessThanOrEqual(spec.maxBytes);
    const stored = await encodeThemePicture(slot, bytes, false);
    expect(stored.bytes.length).toBeLessThanOrEqual(spec.maxBytes);
    results.set(id, bytes);
  });

  it('holds the bottom line and height for poses, and the scale for counters', async () => {
    const boxes = [];
    for (const id of MASCOT_SLOTS) {
      const { lock } = await encodeThemePicture(id, results.get(id)!, false);
      boxes.push(lock.alphaBox);
    }
    expect(boxes[0]![3]).toBe(489);
    for (const box of boxes) expect(box.slice(1).filter((_, i) => i !== 1)).toEqual([boxes[0]![1], boxes[0]![3]]);
    const empty = await encodeThemePicture('counter.empty', results.get('counter.empty')!, false);
    const full = await encodeThemePicture('counter.filled', results.get('counter.filled')!, false);
    expect(empty.lock.alphaBox).toEqual(full.lock.alphaBox);
    // The center matches the background colour in the opaque source, but was enclosed by the subject.
    const pixels = await sharp(empty.bytes).raw().toBuffer();
    expect(pixels[(64 * 128 + 64) * 4 + 3]).toBe(255);
    expect(pixels[3]).toBe(0);
  });

  it('honours EXIF orientation before cutting out and drops the tag', async () => {
    const input = await sharp(svg(720, 720, '<rect width="720" height="720" fill="#1f72bc"/><rect x="235" y="120" width="240" height="480" fill="#ee843f"/>'))
      .withMetadata({ orientation: 6 }).jpeg().toBuffer();
    expect((await sharp(input).metadata()).orientation).toBe(6);
    const bytes = await finishPicture('mascot.idle', input);
    const { lock } = await encodeThemePicture('mascot.idle', bytes, false);
    const [left, top, right, bottom] = lock.alphaBox;
    expect(right! - left!).toBeGreaterThan((bottom! - top!) * 1.8);
    expect((await sharp(bytes).metadata()).orientation).toBeUndefined();
  });

  it('repairs both tile seams, softens the texture and passes the real light-package contrast check', async () => {
    for (const id of ['pattern', 'texture'] as const) {
      const pixels = await sharp(results.get(id)!).raw().toBuffer();
      const { w, h } = SLOTS[id].size;
      for (let x = 0; x < w; x++) expect(pixels.subarray(x * 3, x * 3 + 3)).toEqual(pixels.subarray(((h - 1) * w + x) * 3, ((h - 1) * w + x) * 3 + 3));
      for (let y = 0; y < h; y++) expect(pixels.subarray(y * w * 3, y * w * 3 + 3)).toEqual(pixels.subarray(((y + 1) * w - 1) * 3, ((y + 1) * w - 1) * 3 + 3));
    }
    const { channels } = await sharp(results.get('texture')!).stats();
    for (const channel of channels) {
      expect(channel.min).toBeGreaterThanOrEqual(238);
      expect(channel.max - channel.min).toBeLessThanOrEqual(18);
      expect(channel.stdev).toBeGreaterThan(0.3);
    }
    const manifest = { ...pkg, pictures: { pattern: { file: pictureFile('pattern') }, texture: { file: pictureFile('texture') } } };
    const bundle = await validateThemeBundle(new Map([
      ['theme.json', Buffer.from(JSON.stringify(manifest))],
      ...(['pattern', 'texture'].map((id) => [pictureFile(id), results.get(id)!] as const)),
    ]));
    expect(bundle.report.errors).toEqual([]);
    expect(bundle.assets.map(({ lock }) => lock.checks.includes('contrast'))).toEqual([true, true]);
  });

  it('keeps the left three quarters of the band flat and decoration visible on the right', async () => {
    const { data, info } = await sharp(results.get('topBand')!).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => (y * info.width + x) * 3;
    const rgb = (x: number, y: number) => [...data.subarray(at(x, y), at(x, y) + 3)];
    const distance = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
    const ground = rgb(2, 2);
    expect(distance(ground, [246, 233, 209])).toBeLessThan(5);
    for (const x of [100, 1152, 2000, 2302]) {
      for (const y of [6, 90, 173]) expect(distance(rgb(x, y), ground)).toBeLessThan(5);
    }
    expect(distance(rgb(2710, 118), ground)).toBeGreaterThan(40);
  });

  it('derives a light strip keeping bottom detail and stays within both set budgets', async () => {
    const strip = await deriveStrip(results.get('scene.back')!);
    results.set('scene.strip', strip);
    const { lock } = await encodeThemePicture('scene.strip', strip, false);
    expect(lock).toMatchObject({ width: 960, height: 440 });
    expect(strip.length).toBeLessThan(SLOTS['scene.strip'].maxBytes);
    // stats() reads its input, not pending Sharp operations.
    const stats = async (top: number, height: number) => {
      const pixels = await sharp(strip).extract({ left: 0, top, width: 960, height }).png().toBuffer();
      return sharp(pixels).stats();
    };
    const detail = await stats(310, 130);
    const sky = await stats(0, 60);
    expect(detail.channels[0]!.stdev).toBeGreaterThan(sky.channels[0]!.stdev * 2);
    const sum = (ids: readonly PictureSlot[]) => ids.reduce((total, id) => total + results.get(id)!.length, 0);
    expect(sum(PICTURE_BUDGETS.criticalSlots)).toBeLessThan(PICTURE_BUDGETS.critical);
    expect(sum(PICTURE_BUDGETS.studentHomeSlots)).toBeLessThan(PICTURE_BUDGETS.studentHome);
    expect([...results.values()].reduce((total, bytes) => total + bytes.length, 0)).toBeLessThan(PICTURE_BUDGETS.theme);
  });

  it('refuses undersized, oversized, corrupt, unsupported, animated, empty and unkeyable inputs', async () => {
    const blank = { r: 170, g: 90, b: 20 };
    const solid = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: blank } });
    const twoFrames = Buffer.concat([Buffer.alloc(512 * 512 * 3, 20), Buffer.alloc(512 * 512 * 3, 140)]);
    const animated = await sharp(twoFrames, { raw: { width: 512, height: 1024, pageHeight: 512, channels: 3 } }).webp({ delay: [80, 90] }).toBuffer();
    expect((await sharp(animated).metadata()).pages).toBe(2);
    const transparent = await sharp({ create: { width: 512, height: 512, channels: 4, background: '#00000000' } }).png().toBuffer();
    const invalid = [
      Buffer.from('broken'),
      Buffer.alloc(24 * 1024 * 1024 + 1),
      (await solid(512, 512).png().toBuffer()).subarray(0, 70),
      await solid(32, 32).png().toBuffer(),
      await solid(4096, 4096).png().toBuffer(),
      await solid(512, 512).gif().toBuffer(),
      await solid(512, 512).png().toBuffer(),
      transparent,
      animated,
      sources.get('scene.back')!,
    ];
    for (const input of invalid) await expect(finishPicture('mascot.idle', input)).rejects.toBeInstanceOf(UnusablePicture);
    await expect(deriveStrip(sources.get('scene.back')!)).rejects.toBeInstanceOf(UnusablePicture);
  });
});

const sheet = process.env.CC_THEME_PICTURE_SHEET;
if (sheet) {
  it('writes the optional contact sheet of synthetic results', async () => {
    const cellW = 230, cellH = 138, cols = 5;
    const path = sheet;
    const entries = [...results.entries()];
    expect(entries).toHaveLength(BUILD_PICTURES.length);
    const cells = await Promise.all(entries.map(async ([id, bytes], i) => {
      const left = (i % cols) * cellW, top = Math.floor(i / cols) * cellH;
      const artwork = await sharp(bytes).resize(cellW - 16, cellH - 27, {
        fit: 'contain', background: '#00000000',
      }).png().toBuffer();
      return [
        { input: artwork, left: left + 8, top: top + 6 },
        { input: svg(cellW, 17, `<text x="9" y="13" fill="#304751" font-size="13" font-family="sans-serif">${id}</text>`), left, top: top + cellH - 19 },
      ];
    }));
    await mkdir(dirname(path), { recursive: true });
    await sharp({ create: { width: cols * cellW, height: Math.ceil(entries.length / cols) * cellH, channels: 3, background: '#faf6ec' } })
      .composite(cells.flat()).png().toFile(path);
  });
}
