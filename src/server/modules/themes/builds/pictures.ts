/**
 * The picture side of a theme build (S61, D-345): what is asked for each picture, and how the provider's answer
 * becomes a stored slot picture. No database and no network here.
 */
import sharp from 'sharp';
import type { Sharp } from 'sharp';
import { BUILD_PICTURES, DERIVED_PICTURES } from '../../../../shared/contracts/themeBuilds.ts';
import type { BuildTexts } from '../../../../shared/contracts/themeBuilds.ts';
import type { ThemePackage } from '../../../../shared/themePackage/schema.ts';
import { parseHex } from '../../../../shared/themePackage/wcag.ts';
import { buildPictureMinimum, isPictureSlot, SLOTS } from '../../../../shared/themePackage/slots.ts';
import type { PictureSlot } from '../../../../shared/themePackage/slots.ts';
import { encodeThemePicture, ThemePictureFault } from '../../files/themePicture.ts';
import type { ImageRequest } from '../../aiConnections/adapters/types.ts';
import { fitCutout, makeTile, seamsMatch, makeBand, stripCrop } from './picturePixels.ts';

export interface BuildPrompt {
  prompt: string;
  shape: NonNullable<ImageRequest['shape']>;
  background: NonNullable<ImageRequest['background']>;
  quality: NonNullable<ImageRequest['quality']>;
  /** Pictures of the same build to send along when they exist (generated ones only, never an upload). */
  references: string[];
}

/** The provider's picture cannot become this slot's picture (empty, no cut-out possible, too heavy). */
export class UnusablePicture extends Error {}

export class CutOffPicture extends UnusablePicture {}

const pose = 'One pose.';
const wholeFigure = 'Show the full figure from the top of the head or hat to the soles of the feet. Centre it at about three quarters of the picture’s height, with clear empty space on all four sides.';
const directions = {
  'mascot.idle': 'One mascot standing at rest, facing forward.',
  'mascot.cheer': `${pose} Standing and cheering with both arms up.`,
  'mascot.thinking': `${pose} Standing with one hand at the chin, thinking.`,
  'mascot.celebrate': `${pose} Jumping in celebration, feet visible, no confetti.`,
  'mascot.sleepy': `${pose} Drowsy with eyes closed and head tilted, no sleep symbols.`,
  'illustration.lockScreen': 'The mascot resting with eyes closed on a small cushion.',
  'illustration.emptyState': 'The curious mascot looking through a little telescope for something not yet there.',
  'illustration.threshold': 'The mascot cheering with a single small star held overhead.',
  'illustration.startLesson': 'The mascot welcoming the class with a wave beside one closed book.',
  'illustration.endLesson': 'The mascot putting away a book, pleased with a lesson well done.',
  'illustration.celebration': 'The joyful mascot with a few small party streamers close around it.',
  'scene.back': 'Wide landscape backdrop. Only the left, right and bottom edges carry detail. Keep the middle and top calm and open. Keep all key details in the bottom two thirds. No characters.',
  pattern: 'Square seamless repeat. Small, sparse, evenly spaced motifs from the scene on a warm near-white ground. Low contrast; no central focal point.',
  texture: 'Square seamless repeat of near-white paper or fabric grain. Use visible, soft, low-contrast grain, with no motifs, folds, shadows or vignette.',
  topBand: 'Wide quiet top bar band. Fill the left three quarters with one flat ground colour. Place one small, shallow scene detail in the right quarter, in a thin horizontal strip at mid-height. No decoration elsewhere.',
  'counter.empty': 'One small counter piece drawn as an empty outline with a visible open space. Straight-on, centred and fully in frame.',
  'counter.filled': 'One filled counter piece, straight-on, centred and fully in frame. Add a bold raised shape inside, so it reads as full even in grayscale.',
  'frame.cornerAccent': 'One simple compact scene object suitable for tucking behind a card corner. No frame and no little objects around it.',
} satisfies Record<Exclude<PictureSlot, 'scene.strip' | 'ambient.sprites' | 'celebration.sprites'>, string>;

const spriteDirections = {
  'ambient.sprites': [
    'One simple leaf-like object from this setting, with a broad silhouette.',
    'One simple winged motif from this setting, with an open V silhouette.',
    'One simple rounded floating object from this setting, with a nearly circular silhouette.',
  ],
  'celebration.sprites': [
    'One simple star-like object from this setting, with a pointed silhouette.',
    'One simple curled streamer from this setting, with a long narrow silhouette.',
    'One simple celebratory rosette from this setting, with a round scalloped silhouette.',
  ],
} as const;

function slotOf(picture: string): PictureSlot {
  const slot = picture.replace(/\.\d+$/u, '');
  if (!BUILD_PICTURES.includes(picture) || !isPictureSlot(slot)) throw new UnusablePicture('Unknown picture slot');
  return slot;
}

/** Pick the key with the greatest distance to its nearest palette colour. */
function keyColour(palette: string[]) {
  const colors = palette.map(parseHex);
  const separation = (key: string) => {
    const rgb = parseHex(key);
    return Math.min(...colors.map((c) => c.reduce((sum, v, i) => sum + (v - rgb[i]!) ** 2, 0)));
  };
  return separation('#00ff00') >= separation('#ff00ff') ? 'pure green (#00FF00)' : 'pure magenta (#FF00FF)';
}

/** The exact request for one picture (an id of `BUILD_PICTURES`, not a derived one). */
export function buildPrompt(picture: string, pkg: ThemePackage, texts: BuildTexts, note: string, { reference = true }: { reference?: boolean } = {}): BuildPrompt {
  const slot = slotOf(picture);
  if (DERIVED_PICTURES.includes(picture) || slot === 'scene.strip') throw new UnusablePicture('The scene strip is derived');
  const cutout = SLOTS[slot].kind === 'cutout';
  const small = slot in spriteDirections || slot.startsWith('counter.');
  const mascot = slot.startsWith('mascot.') || slot.startsWith('illustration.');
  const instruction = slot === 'ambient.sprites' || slot === 'celebration.sprites'
    ? spriteDirections[slot][Number(picture.at(-1))]!
    : directions[slot];
  const palette = pkg.artPalette ?? [pkg.colors.accent, pkg.colors['deco-1'], pkg.colors['deco-2'], pkg.colors['deco-3'], pkg.colors.surface];
  const references = !reference ? [] : slot === 'counter.filled' ? ['counter.empty'] : mascot && slot !== 'mascot.idle' ? ['mascot.idle'] : [];
  return {
    prompt: [
      'Friendly art for a primary school classroom.',
      instruction,
      mascot ? wholeFigure : cutout ? 'Leave clear empty space on every side of the object.' : '',
      references.includes('counter.empty') ? 'Match the empty counter’s design, drawn size, angle and position.' : '',
      references.includes('mascot.idle') ? 'Match the idle mascot’s design, drawn size and view.' : '',
      mascot ? `Mascot: ${texts.mascot}.` : '',
      slot.startsWith('mascot.') ? '' : `Setting: ${texts.scene}.`,
      `Style: ${texts.style}.`,
      `Palette: ${palette.join(', ')}.`,
      slot === 'topBand' ? `Use ${pkg.bandColor ?? pkg.colors.surface} as the flat ground colour.` : '',
      note ? `Extra art direction: ${note}.` : '',
      cutout ? `Use real transparency for the entire background and every hole. If transparency is not possible, fill the background to every edge and every hole with exactly ${keyColour(palette)}. Keep that colour out of the subject. No gradient, vignette, cast shadow, or background texture.` : '',
      'No text, letters, numbers, logos, flags, or real people.',
    ].filter(Boolean).join(' '),
    shape: slot === 'scene.back' || slot === 'topBand' ? 'landscape' : 'square',
    background: cutout ? 'transparent' : 'opaque',
    quality: slot === 'scene.back' || slot === 'mascot.idle' ? 'high' : small ? 'low' : 'medium',
    references,
  };
}

const MAX_SOURCE_BYTES = 24 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 12 * 1024 * 1024;

/** Some PNG decoders expose only the default frame of an APNG. acTL must precede IDAT. */
function checkPngStill(source: Buffer) {
  let offset = 8;
  for (let chunks = 0; chunks < 2048 && offset + 12 <= source.length; chunks++) {
    const type = source.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') return;
    if (type === 'acTL') throw new UnusablePicture('Animated pictures are not accepted');
    offset += source.readUInt32BE(offset) + 12;
  }
  throw new UnusablePicture('Invalid PNG header');
}

async function openPicture(source: Buffer) {
  if (!source.length || source.length > MAX_SOURCE_BYTES) throw new UnusablePicture('Picture exceeds the input byte limit or is empty');
  const image = sharp(source, { limitInputPixels: MAX_SOURCE_PIXELS, failOn: 'warning' });
  const { format, pages, autoOrient: { width, height } } = await image.metadata();
  if (format !== 'png' && format !== 'jpeg' && format !== 'webp') throw new UnusablePicture('Expected PNG, JPEG or WebP');
  if ((pages ?? 1) !== 1 || width * height > MAX_SOURCE_PIXELS) throw new UnusablePicture('Expected a bounded still picture');
  if (format === 'png') checkPngStill(source);
  return { image: image.autoOrient().toColourspace('srgb'), width, height };
}

async function asPicture(work: () => Promise<Buffer>): Promise<Buffer> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof UnusablePicture) throw error;
    throw new UnusablePicture('Could not process picture', { cause: error });
  }
}

async function encode(slot: PictureSlot, image: Sharp): Promise<Buffer> {
  const spec = SLOTS[slot];
  const tile = spec.kind === 'tile';
  // Leave headroom for the stored encoder and for the sets: even the slot ceilings together
  // are below the critical, student home and whole-theme budgets.
  const target = Math.floor(spec.maxBytes * 0.8);
  for (const softened of [false, true]) {
    const prepared = softened ? image.clone().blur(0.8) : image;
    let best: Buffer | undefined;
    for (const q of tile ? [null, 98, 92, 82, 70, 55] : [88, 80, 72, 62, 52, 42]) {
      // Lossless tiles retain subtle grain and exact seams when their weight permits it.
      const bytes = await prepared.clone().webp(q === null
        ? { lossless: true }
        : { quality: q, alphaQuality: 100, smartSubsample: true }).toBuffer();
      if (bytes.length > spec.maxBytes || (best && bytes.length > target)) continue;
      if (tile && !(await seamsMatch(bytes, spec.size))) continue;
      try {
        await encodeThemePicture(slot, bytes, false);
      } catch (error) {
        if (error instanceof ThemePictureFault && error.reason === 'pictureBytes') continue;
        throw error;
      }
      if (bytes.length <= target) return bytes;
      best = bytes;
    }
    if (best) return best;
  }
  throw new UnusablePicture('Picture does not fit the slot’s byte or seam limits');
}

/** Turns provider or uploaded bytes (PNG, JPEG, WebP) into the slot's WebP: size, cut-out, tile seams, byte limit. */
export function finishPicture(picture: string, source: Buffer): Promise<Buffer> {
  return asPicture(async () => {
    const slot = slotOf(picture);
    const { kind, size } = SLOTS[slot];
    const { image, width, height } = await openPicture(source);
    const minimum = buildPictureMinimum(slot);
    if (width < minimum.w || height < minimum.h) throw new UnusablePicture('Source picture is too small');
    if (kind === 'cutout') {
      const cutout = await fitCutout(image, size, {
        mascot: slot.startsWith('mascot.'), counter: slot.startsWith('counter.'), clearHoles: slot === 'counter.empty',
      });
      if (cutout === 'cutOff') throw new CutOffPicture('Subject is cut off at the source picture edge');
      if (!cutout) throw new UnusablePicture('No usable cut-out found');
      return encode(slot, cutout);
    }
    const opaque = image.flatten({ background: '#ffffff' });
    if (slot === 'topBand') return encode(slot, await makeBand(opaque, { width, height }, size));
    const fitted = opaque.resize(size.w, size.h, { fit: 'cover', position: slot === 'scene.back' || slot === 'scene.strip' ? 'bottom' : 'centre' });
    if (kind === 'tile') return encode(slot, await makeTile(fitted, size, slot === 'texture'));
    return encode(slot, fitted);
  });
}

/** `scene.strip` cut from the finished `scene.back`. */
export function deriveStrip(scene: Buffer): Promise<Buffer> {
  return asPicture(async () => {
    const { image, width, height } = await openPicture(scene);
    const back = SLOTS['scene.back'].size;
    if (width !== back.w || height !== back.h) throw new UnusablePicture('Expected a finished scene');
    const size = SLOTS['scene.strip'].size;
    const crop = await stripCrop(image, { width, height }, size);
    return encode('scene.strip', image.extract(crop).flatten({ background: '#ffffff' }).resize(size.w, size.h));
  });
}
