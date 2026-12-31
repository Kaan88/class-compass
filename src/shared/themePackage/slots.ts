/**
 * Picture slots of a theme (S56a, D-320; THM-7): the slot table of the Theming 2 brief (section 4.2).
 * One shared list for the built-in picture themes (code-defined, `src/client/themes/<key>/pictures.ts`),
 * the art pipeline (`scripts/theme-pictures.ts`, S56e), format v2 bundles (S59) and generation (S61).
 * Slot names are the final v2 names: a built-in fills them with exactly these keys, so S59 can re-express
 * it as a bundle with no visible change.
 *
 * - `kind`: `cutout` (transparent picture drawn on its own), `cover` (fills a box, cropped), `tile`
 *   (repeats; `pattern` is a full-colour tile, `texture` a near-white one).
 * - `size`: the stored size in pixels (what the pipeline writes); `accept` lists other stored sizes that
 *   are allowed (the built-ins' 96×96 corner accents, the 800×560 generated illustrations).
 * - `maxBytes`: the most one stored picture of the slot may weigh (WebP).
 * - `level`: the lowest decoration level that draws the slot (D-323). Calm < Balanced < Full.
 * - `count`: sprite slots hold a list of up to `count` pictures; the others hold one.
 *
 * An empty slot is plain: it is never filled from another theme's art (D-320). Mascot poses come all
 * five or none, with one shared crop box.
 */
import { MASCOT_POSES, type MascotPose } from './tokens.ts';

export const DECO_LEVELS = ['calm', 'balanced', 'full'] as const;
export type DecoLevel = (typeof DECO_LEVELS)[number];
/** Order of the levels: a slot of level L draws at L and above. */
export const decoRank = (level: DecoLevel): number => DECO_LEVELS.indexOf(level);
/** Whether a slot of level `slot` draws at decoration level `at`. */
export const drawsAt = (slot: DecoLevel, at: DecoLevel): boolean => decoRank(at) >= decoRank(slot);
/**
 * The lower of two levels: Simple look lowers any level to Calm. (A forced review level is not a minimum:
 * it replaces the theme's own level, so it can raise a Calm or Balanced theme; `decoLevelOf`, D-323.)
 */
export const minLevel = (a: DecoLevel, b: DecoLevel): DecoLevel => (decoRank(a) <= decoRank(b) ? a : b);

export type SlotKind = 'cutout' | 'cover' | 'tile';

export interface SlotSpec {
  kind: SlotKind;
  size: { w: number; h: number };
  /** Other stored sizes that are accepted. */
  accept?: ReadonlyArray<{ w: number; h: number }>;
  maxBytes: number;
  level: DecoLevel;
  /** Sprite lists: at most this many pictures. */
  count?: number;
  /** What the slot is for (docs, review tool, generation templates later). */
  use: string;
}

const KB = 1024;

/** The illustration slots (the same names as `ILLUSTRATIONS`). */
export const ILLUSTRATION_SLOTS = ['illustration.lockScreen', 'illustration.emptyState', 'illustration.threshold', 'illustration.startLesson', 'illustration.endLesson', 'illustration.celebration'] as const;
export const MASCOT_SLOTS = MASCOT_POSES.map((p) => `mascot.${p}` as const);
export type MascotSlot = `mascot.${MascotPose}`;

const mascot: SlotSpec = { kind: 'cutout', size: { w: 512, h: 512 }, maxBytes: 64 * KB, level: 'balanced', use: 'The mascot in one pose (all five when using own files, one shared crop box). Balanced: board celebrations and empty states; Full adds the idle pose on the student page.' };
const illustration: SlotSpec = { kind: 'cutout', size: { w: 560, h: 560 }, accept: [{ w: 800, h: 560 }], maxBytes: 96 * KB, level: 'balanced', use: 'An illustration, sized by the app (560×560 for the built-ins, 800×560 for generated ones).' };

/** The slot table (brief section 4.2). A change needs a line in D-320. */
export const SLOTS = {
  'mascot.idle': mascot,
  'mascot.cheer': mascot,
  'mascot.thinking': mascot,
  'mascot.celebrate': mascot,
  'mascot.sleepy': mascot,
  'illustration.lockScreen': illustration,
  'illustration.emptyState': illustration,
  'illustration.threshold': illustration,
  'illustration.startLesson': illustration,
  'illustration.endLesson': illustration,
  'illustration.celebration': illustration,
  'scene.back': { kind: 'cover', size: { w: 1920, h: 879 }, maxBytes: 400 * KB, level: 'balanced', use: 'The scene behind the board (2.185:1); detail at the left, right and bottom, the middle quiet.' },
  'scene.strip': { kind: 'cover', size: { w: 960, h: 440 }, maxBytes: 60 * KB, level: 'balanced', use: 'The student page strip: a crop of the scene (derived or its own), never the desktop scene on a phone.' },
  pattern: { kind: 'tile', size: { w: 512, h: 512 }, maxBytes: 64 * KB, level: 'calm', use: 'Full-colour background tile, shown at a 256 px repeat and the theme patternOpacity.' },
  texture: { kind: 'tile', size: { w: 512, h: 512 }, maxBytes: 64 * KB, level: 'full', use: 'Near-white surface texture under cards and student cards.' },
  topBand: { kind: 'cover', size: { w: 3072, h: 180 }, maxBytes: 64 * KB, level: 'full', use: 'Top bar band; decoration only in the right quarter, drawn only in the measured free zone.' },
  'counter.empty': { kind: 'cutout', size: { w: 128, h: 128 }, maxBytes: 12 * KB, level: 'full', use: 'An empty counter piece (its shape differs from the filled one: status never by colour alone).' },
  'counter.filled': { kind: 'cutout', size: { w: 128, h: 128 }, maxBytes: 12 * KB, level: 'full', use: 'A filled counter piece.' },
  'frame.cornerAccent': { kind: 'cutout', size: { w: 192, h: 192 }, accept: [{ w: 96, h: 96 }], maxBytes: 24 * KB, level: 'balanced', use: 'The only frame picture: half tucked behind a corner of the boxes the theme names.' },
  'ambient.sprites': { kind: 'cutout', size: { w: 96, h: 96 }, maxBytes: 8 * KB, level: 'full', count: 4, use: 'Drifting ambient sprites (Full and full motion only).' },
  'celebration.sprites': { kind: 'cutout', size: { w: 128, h: 128 }, maxBytes: 12 * KB, level: 'balanced', count: 6, use: 'Celebration burst sprites, only on free spots.' },
} as const satisfies Record<string, SlotSpec>;

export type PictureSlot = keyof typeof SLOTS;

/** Smallest source a theme build can fit to this slot. */
export function buildPictureMinimum(slot: PictureSlot) {
  const { kind, size } = SLOTS[slot];
  const { w, h } = slot === 'scene.back' ? SLOTS['scene.strip'].size : slot === 'topBand' ? { w: size.w / 4, h: size.h } : size;
  return { kind, w, h };
}
export const PICTURE_SLOTS = Object.keys(SLOTS) as PictureSlot[];
/** Slots holding a list of pictures. */
export const SPRITE_SLOTS = ['ambient.sprites', 'celebration.sprites'] as const satisfies readonly PictureSlot[];
export type SpriteSlot = (typeof SPRITE_SLOTS)[number];
export type SinglePictureSlot = Exclude<PictureSlot, SpriteSlot>;
export const SINGLE_PICTURE_SLOTS = PICTURE_SLOTS.filter((s): s is SinglePictureSlot => !(SPRITE_SLOTS as readonly string[]).includes(s));
export const isPictureSlot = (s: string): s is PictureSlot => Object.hasOwn(SLOTS, s);

/**
 * A theme's pictures: slot → URL (sprite slots: a list of URLs). Built-ins hold hashed Vite URLs
 * (`/assets/…webp`), stored themes `/theme-assets/…` from S59. A missing slot is plain.
 */
export type ThemePictures = Partial<Record<SinglePictureSlot, string>> & Partial<Record<SpriteSlot, readonly string[]>>;

/** Budgets per theme (brief 4.2): the critical set and the whole theme, in bytes. */
export const PICTURE_BUDGETS = {
  /** Scene, pattern, corner accent and the idle mascot together. */
  critical: 900 * KB,
  criticalSlots: ['scene.back', 'pattern', 'frame.cornerAccent', 'mascot.idle'] as const satisfies readonly PictureSlot[],
  /** Every picture of one theme. */
  theme: 4 * 1024 * KB,
  /** Theme pictures the student home loads (strip, pattern, idle mascot); celebration pictures are not counted. */
  studentHome: 200 * KB,
  studentHomeSlots: ['scene.strip', 'pattern', 'mascot.idle'] as const satisfies readonly PictureSlot[],
} as const;

/**
 * Illustrations without art fall back to the theme's own mascot pose (brief choice 6): lock screen
 * sleepy, threshold cheer, start lesson idle. Never another theme's picture.
 */
export const ILLUSTRATION_POSE_FALLBACK: Partial<Record<(typeof ILLUSTRATION_SLOTS)[number], MascotPose>> = {
  'illustration.lockScreen': 'sleepy',
  'illustration.threshold': 'cheer',
  'illustration.startLesson': 'idle',
};
