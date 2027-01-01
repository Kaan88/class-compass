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
import { fitCutout, makeTile, seamsMatch, makeBand, stripCrop, simplifyTile, softenTileWrap, tileGround, reduceTileColours } from './picturePixels.ts';

export interface BuildPrompt {
  prompt: string;
  shape: NonNullable<ImageRequest['shape']>;
  background: NonNullable<ImageRequest['background']>;
  quality: NonNullable<ImageRequest['quality']>;
  /** Pictures of the same build to send along when they exist (generated ones only, never an upload). */
  references: string[];
  /** Only the supplied words as they actually appear in this prompt, for the name guard. */
  words: [mascot: string, scene: string, style: string, note: string];
}

/** The provider's picture cannot become this slot's picture (empty, no cut-out possible, too heavy). */
export class UnusablePicture extends Error {}

export class CutOffPicture extends UnusablePicture {}

export class PictureInputFault extends UnusablePicture {
  reason: 'BUILD_PICTURE_SIZE' | 'BUILD_PICTURE_FORMAT' | 'BUILD_PICTURE_BACKGROUND';
  constructor(reason: PictureInputFault['reason']) {
    super(reason);
    this.reason = reason;
  }
}

const pose = 'One pose.';
const wholeFigure = 'Show the full figure from the top of the head or hat to the soles of the feet. Centre it at about three quarters of the picture’s height, with clear empty space on all four sides.';
const smallObject = 'Draw one single everyday object, not a little scene, stage, building or collection. Use a bold, simple shape readable at 96 px.';
const smaller = 'Draw it much smaller this time: keep the entire subject in the middle third, with wide empty margins on all four sides.';
const grain = 'Square seamless repeat of plain near-white paper or fabric grain. Only fine, soft, low-contrast grain. No motifs, figures, folds, shadows or vignette.';
const intro = 'Friendly art for a primary school classroom.';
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
  pattern: 'Square seamless repeat of small, separate, simple everyday objects on an almost white ground. Low contrast, evenly spaced, with no people, mascots, buildings or little scenes.',
  texture: grain,
  topBand: 'Wide quiet top bar band. Fill the left three quarters with one flat ground colour. Place one small, shallow scene detail in the right quarter, in a thin horizontal strip at mid-height. No decoration elsewhere.',
  'counter.empty': 'One small counter piece drawn as an empty outline with a visible open space. Straight-on, centred and fully in frame.',
  'counter.filled': 'One filled counter piece, straight-on, centred and fully in frame. Add a bold raised shape inside, so it reads as full even in grayscale.',
  'frame.cornerAccent': 'A compact object suitable for tucking behind a card corner. No frame.',
} satisfies Record<Exclude<PictureSlot, 'scene.strip' | 'ambient.sprites' | 'celebration.sprites'>, string>;

// The saved build checks the actual accepted job, not an uploaded or older picture in the same slot.
export const WINGED_AMBIENT_DIRECTION = 'One simple winged motif with both wings equally spread to the left and right, seen from above or straight on. Centre the body on the vertical middle line; no three-quarter view, tilted body or overlapped wings.';

const spriteDirections = {
  'ambient.sprites': [
    'Choose a leaf-shaped item with a broad silhouette.',
    'Choose a compact wing-shaped ornament with a clear body and two matching wings.',
    'Choose a round item with a nearly circular silhouette.',
  ],
  'celebration.sprites': [
    'Choose a star-shaped item with a pointed silhouette.',
    'Choose one loosely curled ribbon with a short spiral silhouette.',
    'Choose a party rosette with a round scalloped silhouette.',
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

// Labelled directions can go in the style or setting, but belong only to their named slots.
function slotWords(words: string, slot: PictureSlot): string {
  return words.split(/\s*(?:[;\n]|(?<=[.!?])\s)\s*/u).filter((part) => {
    const match = /^(sprites?|süzülen resimler|counters?|sayaç)\s*:/iu.exec(part.trim());
    if (!match) return true;
    return /^(?:counter|sayaç)/iu.test(match[1]!) ? slot.startsWith('counter.') : slot in spriteDirections;
  }).join(' ').trim();
}

// Strip only whole, generic layout instructions. Keep sentences containing actual motifs;
// motifOnly already tells the provider how to use the setting when in doubt.
const layoutOnly = /^(?:(?:(?:keep|leave) (?:the )?(?:middle|bottom|sides?|edges?) (?:calm|pale|open|empty|clear)(?:[, ]+(?:and )?(?:calm|pale|open|empty|clear))*|(?:keep|put|place) (?:the )?details? (?:at|along|on) (?:the )?(?:middle|bottom|sides?|edges?)(?: and (?:the )?(?:middle|bottom|sides?|edges?))?)|(?:(?:ayrıntıları|detayları) (?:kenarlara|yanlara|alta)(?: ve (?:kenarlara|yanlara|alta))? yerleştirin|(?:ortayı|kenarları) (?:açık|boş|sade|soluk)(?:[, ]+(?:ve )?(?:açık|boş|sade|soluk))* (?:bırakın|tutun)))[.!?]?$/iu;
function motifWords(setting: string) {
  return setting.split(/(?<=[.!?])\s+/u).filter((sentence) => !layoutOnly.test(sentence.trim())).join(' ').trim() || setting;
}

// The supplied fields can also contain “Palette:”. Require the fixed text after the app’s palette.
const promptPalette = /\bPalette: #[0-9a-f]{6}(?:, #[0-9a-f]{6})*\.(?: Use #[0-9a-f]{6} as the flat ground colour\.)?(?= (?:Extra art direction:|Use the setting only as inspiration|Draw it much smaller this time:|Use real transparency|Isolate on a transparent background|No text, letters))/giu;

function beforeExtraWords(prompt: string, palette: RegExpExecArray) {
  return prompt.startsWith(' Extra art direction:', palette.index + palette[0].length);
}

export function picturePalette(prompt: string) {
  const matches = [...prompt.matchAll(promptPalette)];
  // In prompts with a trailing note, don't read a second palette inside that note.
  return (matches.findLast((m) => beforeExtraWords(prompt, m)) ?? matches.at(-1))?.[0];
}

export function isWingedRequest(prompt: string) {
  const opening = `${intro} ${WINGED_AMBIENT_DIRECTION} `;
  if (!prompt.startsWith(opening)) return false;
  // New requests only use this opening when there is no note.
  if (prompt.startsWith(smallObject, opening.length)) return true;
  // The old composer added a note right after the palette but still requested wings.
  return ![...prompt.matchAll(promptPalette)].some((m) => beforeExtraWords(prompt, m));
}

/** Provider options are determined by the quoted prompt, not by later edits to the note. */
export function pictureRequest(picture: string, prompt: string): Pick<BuildPrompt, 'shape' | 'background' | 'quality'> {
  const slot = slotOf(picture);
  const minimum = buildPictureMinimum(slot);
  // Landscape sources keep the short side at least 1024 px in the image adapters.
  const wide = picture === 'ambient.sprites.1' && isWingedRequest(prompt) && minimum.kind === 'cutout' &&
    minimum.w <= 1024 && minimum.h <= 1024;
  return {
    shape: wide || slot === 'scene.back' || slot === 'topBand' ? 'landscape' : 'square',
    background: SLOTS[slot].kind === 'cutout' ? 'transparent' : 'opaque',
    quality: slot === 'scene.back' || slot === 'mascot.idle' ? 'high'
      : slot in spriteDirections || slot.startsWith('counter.') ? 'low' : 'medium',
  };
}

/** The exact request for one picture (an id of `BUILD_PICTURES`, not a derived one). */
export function buildPrompt(picture: string, pkg: ThemePackage, texts: BuildTexts, note: string, {
  reference = true, cutOff = false,
}: { reference?: boolean; cutOff?: boolean } = {}): BuildPrompt {
  const slot = slotOf(picture);
  if (DERIVED_PICTURES.includes(picture) || slot === 'scene.strip') throw new UnusablePicture('The scene strip is derived');
  const cutout = SLOTS[slot].kind === 'cutout';
  const override = slot in spriteDirections || slot === 'frame.cornerAccent';
  const smallCutout = override || slot.startsWith('counter.');
  const mascot = slot.startsWith('mascot.') || slot.startsWith('illustration.');
  const texture = slot === 'texture';
  const winged = picture === 'ambient.sprites.1' && !note;
  const fallback = slot === 'ambient.sprites' || slot === 'celebration.sprites'
    ? spriteDirections[slot][Number(picture.at(-1))]!
    : directions[slot];
  const instruction = winged ? WINGED_AMBIENT_DIRECTION : override && note
    ? `Draw the single object named in these extra words: ${note}. If they only describe how to draw it, use this default: ${fallback}`
    : fallback;
  const palette = pkg.artPalette ?? [pkg.colors.accent, pkg.colors['deco-1'], pkg.colors['deco-2'], pkg.colors['deco-3'], pkg.colors.surface];
  const style = texture ? '' : slotWords(texts.style, slot);
  const scene = texture ? '' : slotWords(texts.scene, slot);
  const setting = smallCutout || slot === 'pattern' ? motifWords(scene) : scene;
  const references = !reference ? [] : slot === 'counter.filled' ? ['counter.empty'] : mascot && slot !== 'mascot.idle' ? ['mascot.idle'] : [];
  const words: BuildPrompt['words'] = [mascot ? texts.mascot : '', slot.startsWith('mascot.') ? '' : setting, style, texture ? '' : note];
  const prompt = [
      intro,
      instruction,
      smallCutout ? smallObject : '',
      cutOff && cutout ? smaller : mascot ? wholeFigure : smallCutout
        ? winged ? 'Show both wing tips. Fit the whole ornament within the middle half of the width. Leave the outer quarter on each side completely empty, with clear space above and below.'
          : 'Centre the whole object. Leave the outer fifth on every side completely empty.'
        : '',
      references.includes('counter.empty') ? cutOff
        ? 'Match the empty counter’s design and angle, but use the smaller size above.'
        : 'Match the empty counter’s design, drawn size, angle and position.' : '',
      references.includes('mascot.idle') ? cutOff
        ? 'Match the idle mascot’s design and view, but use the smaller size above.'
        : 'Match the idle mascot’s design, drawn size and view.' : '',
      mascot ? `Mascot: ${texts.mascot}.` : '',
      setting && !slot.startsWith('mascot.') ? `${smallCutout || slot === 'pattern' ? 'Choose everyday objects from this setting; do not draw the setting itself' : 'Setting'}: ${setting}.` : '',
      style ? `${cutout ? 'Style for the drawing only (never the background, ground, or space around it)' : 'Style'}: ${style}.` : '',
      `Palette: ${palette.join(', ')}.`,
      slot === 'topBand' ? `Use ${pkg.bandColor ?? pkg.colors.surface} as the flat ground colour.` : '',
      note && !override && !texture ? `Extra art direction: ${note}.` : '',
      cutOff && !cutout ? smaller : '',
      cutout ? `Use real transparency for the entire background and every hole. If transparency is not possible, fill the background to every edge and every hole with exactly ${keyColour(palette)}. Keep that colour out of the subject. No gradient, vignette, cast shadow, or background texture.` : '',
      'No text, letters, numbers, logos, flags, or real people.',
  ].filter(Boolean).join(' ').toWellFormed();
  return { prompt, ...pictureRequest(picture, prompt), references, words };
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
  if (source.length > MAX_SOURCE_BYTES) throw new PictureInputFault('BUILD_PICTURE_SIZE');
  const image = sharp(source, { limitInputPixels: MAX_SOURCE_PIXELS, failOn: 'warning' });
  const meta = await image.metadata().catch((error: unknown) => {
    throw new PictureInputFault(error instanceof Error && /pixel limit/iu.test(error.message) ? 'BUILD_PICTURE_SIZE' : 'BUILD_PICTURE_FORMAT');
  });
  const { format, pages, autoOrient: { width, height } } = meta;
  if (width * height > MAX_SOURCE_PIXELS) throw new PictureInputFault('BUILD_PICTURE_SIZE');
  if ((format !== 'png' && format !== 'jpeg' && format !== 'webp') || (pages ?? 1) !== 1) throw new PictureInputFault('BUILD_PICTURE_FORMAT');
  if (format === 'png') {
    try { checkPngStill(source); } catch { throw new PictureInputFault('BUILD_PICTURE_FORMAT'); }
  }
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
  // Try the sharpest tile first, then stronger blur with narrow edge repair before changing colours.
  // Broad cross-fades can leave a second copy of a motif at the wrap.
  let colourFallback: Sharp | undefined;
  for (const blur of tile ? [0, 0.8, 1.2, 1.6, 2, 2.5] : [0, 0.8]) {
    // The integer filter at some sigmas shifts even a perfectly flat pale ground.
    const softened = blur ? image.clone().blur(blur > 1.2 ? { sigma: blur, precision: 'float' } : blur) : image;
    const prepared = tile && blur >= 1.2 ? await softenTileWrap(softened, spec.size) : softened;
    if (tile && blur === 1.2) colourFallback = prepared;
    let best: Buffer | undefined;
    const qualities = !tile ? [88, 80, 72, 62, 52, 42] : blur <= 0.8 ? [null, 98, 92, 82, 70, 55] : [92, 82, 70, 55];
    for (const q of qualities) {
      // Lossless tiles retain subtle grain and exact seams when their weight permits it.
      const bytes = await prepared.clone().webp(q === null
        ? { lossless: true }
        : { quality: q, alphaQuality: 100, smartSubsample: true }).toBuffer();
      if (bytes.length > spec.maxBytes || (best && bytes.length > target)) continue;
      if (tile && !(await seamsMatch(bytes, spec.size))) continue;
      try {
        await encodeThemePicture(slot, bytes, tile);
      } catch (error) {
        if (error instanceof ThemePictureFault && error.reason === 'pictureBytes') continue;
        throw error;
      }
      if (bytes.length <= target) return bytes;
      best = bytes;
    }
    if (best) return best;
  }
  if (tile && colourFallback) {
    const checkedLossless = async (prepared: Sharp) => {
      const bytes = await prepared.webp({ lossless: true }).toBuffer();
      if (bytes.length > spec.maxBytes || !(await seamsMatch(bytes, spec.size))) return undefined;
      await encodeThemePicture(slot, bytes, true);
      return bytes;
    };
    // Lossy colour changes can still reopen a join. Limit the number of colours
    // before limiting the number of pixels, so dense repeats keep their shapes.
    const ground = tileGround(await image.clone().raw().toBuffer());
    const { data, info } = await colourFallback.raw().toBuffer({ resolveWithObject: true });
    for (const step of [8, 16, 24]) {
      const colours = reduceTileColours(data, ground, step);
      const bytes = await checkedLossless(sharp(colours, { raw: { width: info.width, height: info.height, channels: 3 } }));
      if (bytes) return bytes;
    }
    for (const detail of [192, 96, 48, 32]) {
      const bytes = await checkedLossless(await simplifyTile(image, spec.size, detail));
      if (bytes) return bytes;
    }
  }
  throw new UnusablePicture('Picture does not fit the slot’s byte or seam limits');
}

/** A refused provider image is review-only, small, still and stripped of metadata. */
export async function refusedThumbnail(source: Buffer): Promise<Buffer | null> {
  try {
    const { image } = await openPicture(source);
    return await image.resize(320, 320, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 72 }).toBuffer();
  } catch {
    return null;
  }
}

/** Turns provider or uploaded bytes (PNG, JPEG, WebP) into the slot's WebP: size, cut-out, tile seams, byte limit. */
export function finishPicture(picture: string, source: Buffer): Promise<Buffer> {
  return asPicture(async () => {
    const slot = slotOf(picture);
    const { kind, size } = SLOTS[slot];
    const { image, width, height } = await openPicture(source);
    const minimum = buildPictureMinimum(slot);
    if (width < minimum.w || height < minimum.h) throw new PictureInputFault('BUILD_PICTURE_SIZE');
    if (kind === 'cutout') {
      const cutout = await fitCutout(image, { width, height }, size, {
        mascot: slot.startsWith('mascot.'), counter: slot.startsWith('counter.'), clearHoles: slot === 'counter.empty',
      });
      if (cutout === 'cutOff') throw new CutOffPicture('The subject or a painted background reaches the source picture edge');
      if (!cutout) throw new PictureInputFault('BUILD_PICTURE_BACKGROUND');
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
