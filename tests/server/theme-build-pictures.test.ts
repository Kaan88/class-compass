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
import { buildPrompt, CutOffPicture, deriveStrip, finishPicture, isWingedRequest, picturePalette, UnusablePicture, WINGED_AMBIENT_DIRECTION } from '../../src/server/modules/themes/builds/pictures.ts';

import { softenTileWrap } from '../../src/server/modules/themes/builds/picturePixels.ts';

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
    expect(req.prompt.includes(texts.style)).toBe(slot !== 'texture');
    expect(req.prompt.includes(note)).toBe(slot !== 'texture');
    for (const color of artPalette) expect(req.prompt).toContain(color);
    expect(req.prompt.includes(bandColor)).toBe(id === 'topBand');
    const isPose = slot.startsWith('mascot.');
    const isIllustration = slot.startsWith('illustration.');
    expect(req.prompt.includes(texts.mascot)).toBe(isPose || isIllustration);
    expect(req.prompt.includes(texts.scene)).toBe(!isPose && slot !== 'texture');
    for (const privateText of [markers.key, ...Object.values(markers.name), ...Object.values(markers.description)]) {
      expect(req.prompt).not.toContain(privateText);
    }
    expect(req.shape).toBe(['scene.back', 'topBand'].includes(id) ? 'landscape' : 'square');
    expect(req.background).toBe(SLOTS[slot].kind === 'cutout' ? 'transparent' : 'opaque');
    if (req.background === 'transparent') {
      expect(req.prompt).toContain('Use real transparency for the entire background and every hole.');
      expect(req.prompt).toMatch(/to every edge and every hole with exactly pure (green \(#00FF00\)|magenta \(#FF00FF\))/u);
      expect(req.prompt).toContain('No gradient, vignette, cast shadow, or background texture.');
    }
    if (isPose || isIllustration) {
      expect(req.prompt).toContain('from the top of the head or hat to the soles of the feet');
      expect(req.prompt).toContain('about three quarters of the picture’s height, with clear empty space on all four sides');
    }
    expect(req.quality).toBe(['scene.back', 'mascot.idle'].includes(id) ? 'high' : /counter|sprites/u.test(id) ? 'low' : 'medium');
    expect(req.references).toEqual(id === 'counter.filled' ? ['counter.empty'] : (isIllustration || (isPose && id !== 'mascot.idle')) ? ['mascot.idle'] : []);
    const longest = buildPrompt(id, pkg, {
      mascot: 'm'.repeat(BUILD_TEXT_LIMITS.mascot),
      scene: 's'.repeat(BUILD_TEXT_LIMITS.scene),
      style: 't'.repeat(BUILD_TEXT_LIMITS.style),
    }, 'n'.repeat(BUILD_TEXT_LIMITS.note), { cutOff: true });
    expect(longest.prompt.length).toBeLessThan(2500);
  });

  it('THM-10 D-373: asks for wings with broad margins only for the unmodified winged float', () => {
    const winged = buildPrompt('ambient.sprites.1', pkg, texts, '');
    expect(winged.shape).toBe('landscape');
    expect(winged.prompt).toContain(WINGED_AMBIENT_DIRECTION);
    expect(winged.prompt).toContain('middle half of the width');
    const mic = buildPrompt('ambient.sprites.1', pkg, texts, 'a mic', { cutOff: true });
    expect(mic.shape).toBe('square');
    expect(mic.prompt).toMatch(/classroom. Draw the single object named in these extra words: a mic/u);
    expect(mic.prompt).not.toContain(WINGED_AMBIENT_DIRECTION);
    expect(mic.prompt).toContain('much smaller this time');
    const vague = buildPrompt('ambient.sprites.1', pkg, texts, 'rounder, please');
    expect(vague.prompt).toContain('If they only describe how to draw it');
    expect(vague.prompt).toContain('wing-shaped ornament');
    expect(vague.prompt).not.toContain(WINGED_AMBIENT_DIRECTION);
  });

  it('D-373: recognises a legacy winged job only when its frozen request had no extra words', () => {
    const legacy = (extra: string) => `Friendly art for a primary school classroom. ${WINGED_AMBIENT_DIRECTION} Motif inspiration only: a meadow. Palette: #123456, #234567.${extra} Use the setting only as inspiration for the object’s motif. Draw no landscape, building backdrop or horizon.`;
    expect(isWingedRequest(legacy(''))).toBe(true);
    expect(isWingedRequest(legacy(' Extra art direction: a mic.'))).toBe(false);
    expect(isWingedRequest(buildPrompt('ambient.sprites.1', pkg, { ...texts, style: 'Extra art direction: blue ink' }, '').prompt)).toBe(true);
  });

  it('D-373: reads the app palette, not colours written in supplied words', () => {
    const palette = ['#123456', '#234567', '#345678'];
    const withNote = (id: string) => buildPrompt(id, { ...pkg, artPalette: palette }, texts, 'Palette: #112233, #445566').prompt;
    for (const id of ['ambient.sprites.0', 'pattern']) {
      expect(picturePalette(withNote(id))).toBe('Palette: #123456, #234567, #345678.');
    }
    const band = buildPrompt('topBand', { ...pkg, artPalette: palette, bandColor: '#f6e9d1' }, texts, '').prompt;
    expect(picturePalette(band)).toContain('Use #f6e9d1 as the flat ground colour.');
  });

  it('D-373: reads the palette from the earliest stored cut-out request', () => {
    const prompt = 'Friendly art for a primary school classroom. One mascot standing at rest, facing forward. Mascot: a fox. '
      + 'Palette: #123456, #234567, #345678. Isolate on a transparent background, with no backdrop or cast shadow. '
      + 'If transparency is not possible, use one plain, flat colour far from all subject colours. No text, letters, numbers, logos, flags, or real people.';
    expect(picturePalette(prompt)).toBe('Palette: #123456, #234567, #345678.');
  });

  it.each(['celebration.sprites.1', 'frame.cornerAccent'])('lets a named object lead for %s', (id) => {
    const { prompt } = buildPrompt(id, pkg, texts, 'bir mikrofon');
    expect(prompt.indexOf('bir mikrofon')).toBeGreaterThan(0);
    expect(prompt.indexOf('bir mikrofon')).toBeLessThan(prompt.indexOf(texts.scene));
    expect(prompt).toContain('If they only describe how to draw it, use this default');
    expect(prompt).toContain('readable at 96 px');
  });

  it('separates small pattern objects from plain grain, even with figurative style or words', () => {
    const stage = { ...texts, scene: 'neon stage with dancers', style: 'detailed figurative illustration' };
    const pattern = buildPrompt('pattern', pkg, stage, '');
    expect(pattern.prompt).toContain('small, separate, simple everyday objects on an almost white ground');
    expect(pattern.prompt).toContain('no people, mascots, buildings or little scenes');
    const texture = buildPrompt('texture', pkg, stage, 'stage with a microphone');
    expect(texture.prompt).toContain('plain near-white paper or fabric grain');
    expect(texture.prompt).not.toMatch(/stage|microphone|figurative|dancers/u);
  });

  it.each(['mascot.cheer', 'illustration.startLesson', 'counter.filled'])('only mentions matching the reference for %s if it goes along', (id) => {
    const yes = buildPrompt(id, pkg, texts, '');
    const no = buildPrompt(id, pkg, texts, '', { reference: false });
    expect(yes.prompt).toMatch(/Match the (idle mascot|empty counter)’s design, drawn size/u);
    expect(no.prompt).not.toMatch(/idle mascot|empty counter|reference/u);
    expect(no.references).toEqual([]);
    const retry = buildPrompt(id, pkg, texts, '', { cutOff: true });
    expect(retry.references).toEqual(yes.references);
    expect(retry.prompt).toContain('much smaller this time');
    expect(retry.prompt).toContain('but use the smaller size above');
    expect(retry.prompt).not.toContain('drawn size');
  });

  it.each([
    ['#00ff00', 'pure magenta (#FF00FF)', '#00FF00'],
    ['#ff00ff', 'pure green (#00FF00)', '#FF00FF'],
  ])('chooses only one fallback key away from %s', (color, chosen, other) => {
    const { prompt } = buildPrompt('mascot.idle', { ...pkg, artPalette: [color, '#abcdef', '#123456', '#000000', '#ffffff'] }, texts, '');
    expect(prompt).toContain(chosen);
    expect(prompt).not.toContain(other);
  });

  it('limits cut-out style to the drawing and routes labelled wishes to the relevant slots only', () => {
    const look = { ...texts, style: 'bold shapes on paper; Sprites: little blue leaves; Counter: wooden rings' };
    const mascot = buildPrompt('mascot.idle', pkg, look, '').prompt;
    expect(mascot).toContain('Style for the drawing only (never the background');
    expect(mascot).not.toContain('little blue leaves');
    expect(mascot).not.toContain('wooden rings');
    expect(buildPrompt('ambient.sprites.0', pkg, look, '').prompt).toContain('little blue leaves');
    expect(buildPrompt('counter.filled', pkg, look, '').prompt).toContain('wooden rings');
    expect(buildPrompt('scene.back', pkg, look, '').prompt).not.toMatch(/little blue leaves|wooden rings/u);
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

describe('THM-10 D-373: bold tile encoding', () => {
  it('keeps a motif just inside the wrap untouched by edge repair', async () => {
    const { size } = SLOTS.pattern;
    const input = sharp(svg(size.w, size.h,
      '<rect width="512" height="512" fill="#fafafa"/><rect x="10" y="180" width="12" height="80" fill="#a99a88"/>')).removeAlpha();
    const repaired = await softenTileWrap(input, size);
    expect(await repaired.extract({ left: 10, top: 180, width: 12, height: 80 }).raw().toBuffer())
      .toEqual(await input.extract({ left: 10, top: 180, width: 12, height: 80 }).raw().toBuffer());
  });

  it('preserves the midpoint wrap for quiet stock', async () => {
    const { size, maxBytes } = SLOTS.pattern;
    const input = await sharp(svg(size.w, size.h,
      '<rect width="512" height="512" fill="#fff"/><circle cx="96" cy="128" r="24" fill="#999"/>')).png().toBuffer();
    const bytes = await finishPicture('pattern', input);
    expect(bytes.length).toBeLessThanOrEqual(maxBytes);
    const image = sharp(bytes);
    const red = async (left: number, top: number) => (await image.clone().extract({ left, top, width: 1, height: 1 }).raw().toBuffer())[0]!;
    expect(await red(352, 384)).toBeLessThan(220);
    expect(await red(96, 128)).toBeGreaterThan(240);
    expect(await finishPicture('pattern', input)).toEqual(bytes);
  });

});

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

it('D-373: crops an alpha cut-out before shrinking, retaining fine lines in a wide retry canvas', async () => {
  const stripes = Array.from({ length: 24 }, (_, i) => `<rect x="${576 + i * 16}" y="416" width="16" height="192" fill="${i % 2 ? '#fff' : '#161616'}"/>`).join('');
  const input = await sharp(svg(1536, 1024, stripes)).png().toBuffer();
  const bytes = await finishPicture('ambient.sprites.1', input);
  const row = await sharp(bytes).extract({ left: 4, top: 48, width: 88, height: 1 }).ensureAlpha().raw().toBuffer();
  // Check the center of each line, well away from the anti-aliased transitions.
  for (let i = 0; i < 24; i++) {
    const x = Math.floor((i + 0.5) * 88 / 24) * 4;
    if (i % 2) expect(row[x]).toBeGreaterThan(200);
    else expect(row[x]).toBeLessThan(65);
  }
});

const simpleSprite = (index: number) => sharp(svg(360, 360, [
  '<path d="M 186 93 Q 87 122 98 214 Q 211 303 247 84 Q 231 99 186 93 Z" fill="#508779"/>',
  '<path d="M 184 186 Q 104 70 73 119 Q 50 178 196 248 Q 304 166 287 107 Q 240 69 184 186 Z" fill="#826a9f"/>',
  '<circle cx="175" cy="182" r="95" fill="#c66072"/><circle cx="150" cy="145" r="25" fill="#f2c1be"/>',
][index]!)).png().toBuffer();

const grounds = [
  { name: 'white', color: '#ffffff', shade: '#cccccc' },
  { name: 'green', color: '#39dc39', shade: '#259025' },
  { name: 'magenta', color: '#ff00ff', shade: '#990099' },
  { name: 'true alpha', color: null, shade: '#627180' },
] as const;
const subjects = ['flat', 'vignette', 'soft shadow', 'ring', 'arm gap', 'watercolour'] as const;
const cutoutCases = subjects.flatMap((subject) => grounds.map((ground) => ({ subject, ground, label: `${subject} / ${ground.name}` })));
const cutoutSheet = new Map<string, { bytes: Buffer; rejected: boolean }>();

function cutoutSource(subject: typeof subjects[number], { color, shade }: typeof grounds[number]) {
  const body = `<ellipse cx="256" cy="243" rx="100" ry="118" fill="#d87634"/>
    <path d="M164 188 L163 96 L222 142 H290 L349 96 L348 188Z" fill="#d87634"/>
    <circle cx="217" cy="187" r="9" fill="#3b3048"/><circle cx="295" cy="187" r="9" fill="#3b3048"/>
    <ellipse cx="256" cy="268" rx="56" ry="57" fill="#ffffff"/>`;
  const ring = '<circle cx="256" cy="256" r="135" fill="none" stroke="#775036" stroke-width="55"/>';
  const arms = '<rect x="108" y="104" width="147" height="304" rx="38" fill="#d87634"/><path d="M237 160 Q515 230 236 352" fill="none" stroke="#d87634" stroke-width="34"/>';
  const wash = `<radialGradient id="wash">
    <stop offset=".93" stop-color="#496aa6"/><stop offset="1" stop-color="#496aa6" stop-opacity="0"/>
    </radialGradient><circle cx="256" cy="256" r="154" fill="url(#wash)"/>`;
  const shadow = '<filter id="soft"><feGaussianBlur stdDeviation="17"/></filter><ellipse cx="256" cy="400" rx="147" ry="32" fill="#000" opacity=".39" filter="url(#soft)"/>';
  const vignette = `<radialGradient id="ground" r=".60"><stop stop-color="${color ?? shade}" stop-opacity="${color ? 1 : .45}"/><stop offset="1" stop-color="${shade}" stop-opacity="${color ? 1 : 0}"/></radialGradient><rect width="512" height="512" fill="url(#ground)"/>`;
  const art = { flat: body, vignette: vignette + body, 'soft shadow': shadow + body, ring, 'arm gap': arms, watercolour: wash }[subject];
  const picture = sharp(svg(512, 512, art));
  return (color ? picture.flatten({ background: color }) : picture).png().toBuffer();
}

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
    // The solid painted ground inside the ring must become an actual hole.
    const pixels = await sharp(empty.bytes).raw().toBuffer();
    expect(pixels[(64 * 128 + 64) * 4 + 3]).toBe(0);
    expect(pixels[3]).toBe(0);
  });

  it('preserves a painted white centre of a filled counter but clears the opening of an empty one', async () => {
    const source = await sharp(svg(512, 512, `
      <rect width="512" height="512" fill="white"/>
      <circle cx="256" cy="256" r="150" fill="#3b3761"/>
      <circle cx="256" cy="256" r="105" fill="white"/>`)).png().toBuffer();
    for (const [id, expectedAlpha] of [['counter.filled', 255], ['counter.empty', 0]] as const) {
      const { data, info } = await sharp(await finishPicture(id, source)).raw().toBuffer({ resolveWithObject: true });
      const centre = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * 4;
      expect(data[centre + 3], id).toBe(expectedAlpha);
      if (expectedAlpha) expect(data.subarray(centre, centre + 3)).toEqual(Buffer.from([255, 255, 255]));
      expect(data[3]).toBe(0);
    }
  });

  it.each(cutoutCases)('keys only the painted ground: $label', async ({ subject, ground, label }) => {
    const source = await cutoutSource(subject, ground);
    const request = finishPicture(subject === 'ring' ? 'counter.empty' : 'mascot.idle', source);
    // Neutral illumination changes are not reliably distinguishable from paint; do not keep their halos.
    if (ground.name === 'white' && (subject === 'vignette' || subject === 'soft shadow')) {
      await expect(request).rejects.toMatchObject({ reason: 'BUILD_PICTURE_BACKGROUND' });
      cutoutSheet.set(label, { bytes: source, rejected: true });
      return;
    }
    const bytes = await request;
    cutoutSheet.set(label, { bytes, rejected: false });
    const { data, info: { width, height } } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
    const p = (x: number, y: number) => (Math.floor(y * height) * width + Math.floor(x * width)) * 4;
    const alpha = (x: number, y: number) => data[p(x, y) + 3];
    expect(alpha(0.01, 0.01)).toBe(0);
    if (subject === 'ring') {
      expect(alpha(0.5, 0.5)).toBe(0);
      expect(alpha(0.5, 0.17)).toBe(255);
    } else if (subject === 'arm gap') {
      expect(alpha(0.65, 0.54)).toBe(ground.name === 'white' ? 255 : 0);
    } else if (subject === 'flat') {
      // White belly: the original paint is NOT a hole, even on an opaque white background.
      expect(alpha(0.5, 0.63)).toBe(255);
      expect(data[p(0.5, 0.63)]).toBeGreaterThan(245);
    } else if (subject === 'watercolour') {
      const sourceAlpha = (await sharp(source).ensureAlpha().raw().toBuffer()).filter((a, i) => i % 4 === 3 && a >= 9 && a < 248);
      if (!ground.color) {
        expect(sourceAlpha.length / (512 * 512)).toBeGreaterThan(0.01);
        expect(sourceAlpha.length / (512 * 512)).toBeLessThan(0.05);
      }
      const semi = data.filter((a, i) => i % 4 === 3 && a >= 9 && a < 248).length / (width * height);
      expect(semi).toBeGreaterThan(0.006);
      let fringe = 0, count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]! < 64 || data[i + 3]! > 191) continue;
        fringe += Math.max(Math.abs(data[i]! - 73), Math.abs(data[i + 1]! - 106), Math.abs(data[i + 2]! - 166));
        count++;
      }
      expect(count).toBeGreaterThan(0);
      expect(fringe / count).toBeLessThan(5);
    } else if (ground.color) {
      // Neither the vignette nor the cast shadow should affect the rendered silhouette.
      const flat = await finishPicture('mascot.idle', await cutoutSource('flat', ground));
      const flatMask = (await sharp(flat).raw().toBuffer()).filter((_, i) => i % 4 === 3);
      const mask = data.filter((_, i) => i % 4 === 3);
      const deviation = mask.reduce((sum, a, i) => sum + Math.abs(a - flatMask[i]!), 0) / (mask.length * 255);
      expect(deviation).toBeLessThan(0.006);
    }
  });

  it('refuses a painted ground with too many thin translucent stripes, even without any broad haze', async () => {
    const stripes = Array.from({ length: 26 }, (_, i) => `<rect x="${32 + i * 17}" y="32" width="6" height="448" fill="#e2e2e2"/>`).join('');
    const source = await sharp(svg(512, 512, `<rect width="512" height="512" fill="white"/>${stripes}
      <circle cx="256" cy="256" r="95" fill="#aa4836"/>`)).png().toBuffer();
    await expect(finishPicture('mascot.idle', source)).rejects.toMatchObject({ reason: 'BUILD_PICTURE_BACKGROUND' });
  });

  it.each(['mascot.idle', 'illustration.lockScreen', 'ambient.sprites.0', 'celebration.sprites.0', 'counter.empty', 'frame.cornerAccent'])(
    'rejects a source cut at the top and bottom or one side, but keeps tips and the whole subject: %s',
    async (id) => {
      const vertical = '<path d="M191 -25 H320 L312 535 H199Z" fill="#a85031"/>';
      const horizontal = '<rect x="-31" y="200" width="352" height="125" fill="#a85031"/>';
      const onlyTips = '<path d="M256 0 L325 141 L306 512 L195 410 L181 140Z" fill="#a85031"/>';
      const rounded = '<circle cx="256" cy="256" r="256" fill="#a85031"/>';
      const whole = '<rect x="191" y="45" width="129" height="420" fill="#a85031"/>';
      for (const color of ['#ffffff', '#00ff00', null]) {
        const source = (art: string) => sharp(svg(1024, 1024, `<g transform="scale(2)">${color ? `<rect width="512" height="512" fill="${color}"/>` : ''}${art}</g>`)).png().toBuffer();
        for (const art of [vertical, horizontal]) await expect(finishPicture(id, await source(art))).rejects.toBeInstanceOf(CutOffPicture);
        for (const art of [onlyTips, rounded, whole]) {
          // The round figure nearly fills the canvas but contacts each side at just a small arc.
          const result = await finishPicture(id, await source(art));
          expect((await sharp(result).metadata()).hasAlpha).toBe(true);
        }
      }
    },
  );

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
    // No matching local hashes: an exported tile must not be changed by another server.
    for (const asset of bundle.assets) expect(asset.bytes).toEqual(results.get(asset.id));
  });

  it('still strips metadata from an unknown tile even when it has no seam', async () => {
    const { size } = SLOTS.pattern;
    const source = await sharp({ create: { width: size.w, height: size.h, channels: 3, background: '#fefdfa' } })
      .withMetadata({ orientation: 1 }).webp().toBuffer();
    const checked = await encodeThemePicture('pattern', source, false);
    expect((await sharp(source).metadata()).exif).toBeDefined();
    expect((await sharp(checked.bytes).metadata()).exif).toBeUndefined();
  });

  it('keeps near-white paper grain visible while staying on pale text-safe stock', async () => {
    const paper = await sharp(svg(512, 512, `<defs><pattern id="grain" width="32" height="32" patternUnits="userSpaceOnUse">
      <rect width="32" height="32" fill="#fbf7ee"/>
      <path d="M0 4 Q8 0 16 4 T32 4 V9 Q24 5 16 9 T0 9Z M0 21 Q8 17 16 21 T32 21 V25 Q24 21 16 25 T0 25Z" fill="#e3d6bd"/>
      </pattern></defs><rect width="512" height="512" fill="url(#grain)"/>`)).png().toBuffer();
    const bytes = await finishPicture('texture', paper);
    const { channels } = await sharp(bytes).stats();
    expect(channels[0]!.stdev).toBeGreaterThan(2);
    expect(Math.min(...channels.map((c) => c.min))).toBeGreaterThanOrEqual(238);
    cutoutSheet.set('card texture', { bytes, rejected: false });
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

  it.each([100, 250, 400])('does not crop a band decoration %i source pixels tall', async (height) => {
    const top = 512 - height / 2;
    const source = await sharp(svg(1536, 1024, `
      <rect width="1536" height="1024" fill="#f6e9d1"/>
      <rect x="1200" y="${top}" width="220" height="${height}" fill="#437362"/>
      <rect x="1200" y="${top}" width="220" height="12" fill="#c60000"/>
      <rect x="1200" y="${top + height - 12}" width="220" height="12" fill="#0000c6"/>`)).png().toBuffer();
    const pixels = await sharp(await finishPicture('topBand', source)).raw().toBuffer();
    let red = 0, blue = 0;
    for (let p = 0; p < pixels.length; p += 3) {
      if (pixels[p]! > 150 && pixels[p + 1]! < 60 && pixels[p + 2]! < 60) red++;
      if (pixels[p + 2]! > 150 && pixels[p + 1]! < 60 && pixels[p]! < 60) blue++;
    }
    expect(red).toBeGreaterThan(100);
    expect(blue).toBeGreaterThan(100);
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
    const cellW = 230, cellH = 138, cols = 4;
    const path = sheet;
    expect(results.size).toBe(BUILD_PICTURES.length);
    expect(cutoutSheet.size).toBe(cutoutCases.length + 1);
    const entries = [
      ...cutoutSheet.entries(),
      ...[...results.entries()].map(([id, bytes]) => [id, { bytes, rejected: false }] as const),
    ];
    const cells = await Promise.all(entries.map(async ([id, { bytes, rejected }], i) => {
      const left = (i % cols) * cellW, top = Math.floor(i / cols) * cellH;
      const artwork = await sharp(bytes).resize(cellW - 16, cellH - 27, {
        fit: 'contain', background: '#00000000',
      }).png().toBuffer();
      return [
        { input: artwork, left: left + 8, top: top + 6 },
        { input: svg(cellW, 17, `<text x="9" y="13" fill="#141d24" font-size="13" font-family="sans-serif">${id}${rejected ? ' (refused)' : ''}</text>`), left, top: top + cellH - 19 },
      ];
    }));
    await mkdir(dirname(path), { recursive: true });
    await sharp({ create: { width: cols * cellW, height: Math.ceil(entries.length / cols) * cellH, channels: 3, background: '#8795a0' } })
      .composite(cells.flat()).png().toFile(path);
  });
}
