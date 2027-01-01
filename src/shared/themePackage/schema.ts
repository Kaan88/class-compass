/**
 * Theme package schema (S14g, D-158): the JSON file an administrator imports on Admin → Themes (and
 * that an AI tool may write). One source for the server, the admin preview, the MCP tools (S14h) and
 * `docs/theme-package.schema.json`, which `scripts/theme-docs.ts` generates from it (drift-tested).
 *
 * A package recolours one of the built-in themes (S58a, D-338): it brings colours as hex, typography, shadows
 * and motions as named presets, numbers inside fixed ranges, sound as `makeSoundPack` parameters and an outline
 * frame from presets; without a picture map, the pictures are the base theme's. Bundles may use slot-named
 * files or built-in references. No CSS, markup or remote URLs. Objects are
 * strict: an unknown or misspelt field is an error rather than silently ignored. The fields older packages had
 * (`art`, `scene`, `frame` …) are not part of the schema: the validator drops them with a warning first.
 */
import { z } from 'zod';
import { THEME_KEYS } from '../themes.ts';
import { ThemeSlug } from './contractParts.ts';
import { CREATURE_FAMILY_KEYS, type CreatureFamily } from '../avatars.ts';
import { ACHIEVEMENT_FRAMES } from './engine.ts';
import { ThemeOutlineSchema } from './frame.ts';
import { MOTION_LIMITS, PACKAGE_LIMITS, PATTERN_LIMITS, SETS_LIMITS, SOUND_LIMITS, SOUND_PARAM_LIMITS, STYLE_LIMITS } from './limits.ts';
import { EASINGS, MOTION_PRESETS } from './motion.ts';
import { FONT_PRESETS, SHADOW_PRESETS } from './presets.ts';
import { DECO_LEVELS, SLOTS } from './slots.ts';
import { PictureManifest } from './bundle.ts';
import { SOUND_SCALES, SOUND_WAVES } from './sound.ts';
import { COLOR_TOKENS, ILLUSTRATIONS, MASCOT_POSES, isDerivedPackageToken, isTranslucentToken, PACKAGE_COLOR_TOKENS, SOUND_EVENTS, SOUND_STYLES, type PackageColorToken } from './tokens.ts';

export const THEME_PACKAGE_FORMAT = 'class-compass-theme';
export const THEME_PACKAGE_VERSION = 2;

const range = (lo: number, hi: number) => z.number().min(lo).max(hi);
const intRange = (lo: number, hi: number) => z.number().int().min(lo).max(hi);
const keysOf = <T extends Record<string, unknown>>(o: T) => Object.keys(o) as [keyof T & string, ...Array<keyof T & string>];

/** Printable text without control characters. */
const plainText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}\p{Cf}]*$/u, 'no control or format characters');
const Labels = (max: number) => z.strictObject({ en: plainText(max), tr: plainText(max) });

export { ThemeSlug };
export const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/u, '#rrggbb or #rrggbbaa');
/** An opaque colour: every token except the translucent layers (`TRANSLUCENT_COLOR_TOKENS`). */
export const OpaqueHexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/u, '#rrggbb (opaque; only overlay, shadow-color and avatar-outline may be translucent)');
const colorSchemaOf = (t: PackageColorToken) => (isTranslucentToken(t) ? HexColor : OpaqueHexColor);

export const PackageColors = z
  .strictObject(
    Object.fromEntries(PACKAGE_COLOR_TOKENS.map((t) => [t, isDerivedPackageToken(t) ? colorSchemaOf(t).optional() : colorSchemaOf(t)])) as Record<PackageColorToken, typeof HexColor>,
  )
  .describe(
    'Every colour token except print-ink and print-paper (always black on white). Opaque #rrggbb, except overlay, shadow-color and avatar-outline (#rrggbb or #rrggbbaa). scene-scrim may be left out (it is then the package surface). See the token table in docs/THEMING.md.',
  );

export const Typography = z.strictObject({
  body: z.enum(keysOf(FONT_PRESETS)).describe('Font preset of body text.'),
  display: z.enum(keysOf(FONT_PRESETS)).describe('Font preset of headings and big classroom text.'),
  weightBody: intRange(...STYLE_LIMITS.weight),
  weightStrong: intRange(...STYLE_LIMITS.weight),
  weightHeading: intRange(...STYLE_LIMITS.weight),
  weightDisplay: intRange(...STYLE_LIMITS.weight),
  trackingBody: range(...STYLE_LIMITS.trackingEm).describe('Letter-spacing of body text in em (0 = normal).'),
  trackingDisplay: range(...STYLE_LIMITS.trackingEm).describe('Letter-spacing of headings in em (0 = normal).'),
});

export const Shape = z.strictObject({
  radiusRem: range(...STYLE_LIMITS.radiusRem),
  radiusSmRem: range(...STYLE_LIMITS.radiusSmRem),
  borderPx: range(...STYLE_LIMITS.borderPx),
  borderStrongPx: range(...STYLE_LIMITS.borderStrongPx),
  shadow: z.enum(keysOf(SHADOW_PRESETS)).describe('Card elevation preset.'),
  shadowRaised: z.enum(keysOf(SHADOW_PRESETS)).describe('Dialog elevation preset.'),
  borrowCorners: z.literal(true).optional().describe('Keep the base theme’s separate button and student card corners.'),
});

export const Avatar = z.strictObject({
  saturation: range(...STYLE_LIMITS.avatarSaturation),
  lightness: range(...STYLE_LIMITS.avatarLightness),
  lightnessSmall: range(...STYLE_LIMITS.avatarLightness),
});

export const Icons = z.strictObject({
  strokeWidth: range(...STYLE_LIMITS.iconStroke),
  linecap: z.enum(['round', 'square', 'butt']),
  linejoin: z.enum(['round', 'miter', 'bevel']),
});

const motionChoice = <P extends Record<string, string>>(presets: P) =>
  z.strictObject({
    preset: z.enum(keysOf(presets)),
    durationMs: intRange(MOTION_LIMITS.minMs, MOTION_LIMITS.maxMs),
    easing: z.enum(EASINGS),
  });
export const Motion = z.strictObject({
  celebrate: motionChoice(MOTION_PRESETS.celebrate).describe('Plays once on the mascot when the class celebrates.'),
  threshold: motionChoice(MOTION_PRESETS.threshold).describe('Plays once when the class counter bar fills.'),
});

export const ToneNoteSchema = z.strictObject({
  freq: range(1, 20000),
  to: range(1, 20000).optional(),
  at: intRange(0, 10000),
  dur: intRange(1, 10000),
  type: z.enum(['sine', 'triangle', 'square', 'noise']),
  gain: range(0, 1),
});

export const Sounds = z
  .strictObject({
    root: range(...SOUND_PARAM_LIMITS.rootHz).describe('Root note in Hz (523 = C5).'),
    wave: z.enum(SOUND_WAVES).describe('Oscillator of the plain tones style (sine soft, triangle warm, square buzzy).'),
    style: z
      .enum(SOUND_STYLES)
      .optional()
      .describe('Instrument style of every tone note (S17b): tones (the plain wave, the default when absent), bells, marimba, chimes or musicBox. App-defined synthesis; every limit still applies.'),
    scale: z.enum(SOUND_SCALES),
    gain: range(...SOUND_PARAM_LIMITS.gain).describe('Peak gain of the main voice; the tap must still peak between -12 and -6 dBFS at volume 80.'),
    tempo: range(...SOUND_PARAM_LIMITS.tempo).describe('Speed: above 1 is snappier, below 1 calmer.'),
    muted: z.array(z.enum(SOUND_EVENTS)).max(SOUND_EVENTS.length).optional()
      .describe('Events that play no sound. Their underlying cues still have to pass every sound limit.'),
    // The note count is capped here, before the loudness checks run (audit: an uncapped cue made the
    // overlap check block the server).
    overrides: z
      .partialRecord(z.enum(SOUND_EVENTS), z.array(ToneNoteSchema).min(1).max(SOUND_LIMITS.maxNotesPerCue))
      .optional()
      .describe(`Hand-made cues for single events (at most ${SOUND_LIMITS.maxNotesPerCue} notes each); every limit still applies.`),
  })
  .nullable()
  .describe('null keeps the theme silent (every visual signal stays).');

const families = CREATURE_FAMILY_KEYS as [CreatureFamily, ...CreatureFamily[]];
export const Sets = z
  .strictObject({
    achievementFrame: z.enum(ACHIEVEMENT_FRAMES).describe('A frame around the badge art; the tier keeps its shape, colour token and word.'),
    avatarFamiliesFirst: z
      .array(z.enum(families))
      .min(SETS_LIMITS.avatarFamiliesFirst[0])
      .max(SETS_LIMITS.avatarFamiliesFirst[1])
      .describe('Creature families shown first in the avatar picker; nothing is hidden and saved avatars never change.'),
  })
  .describe('Choose and recolour built-in sets (no custom avatar or badge art).');

const sceneX = range(0, 1920);
const sceneStops = z.array(z.tuple([range(0, 960), sceneX])).min(2).max(32)
  .refine((stops) => stops.every(([shift], i) => i === 0 || shift > stops[i - 1]![0]), 'Scene shifts must increase');
const sceneEdge = z.array(z.tuple([z.union([sceneX, sceneStops]), range(0, 879)])).min(2).max(128)
  .refine((edge) => edge[0]?.[1] === 0 && edge.at(-1)?.[1] === 879, 'Scene edges run from top to bottom');

const AmbientMove = z.enum(['automatic', 'drift', 'rise', 'fall', 'twinkle', 'flap', 'swim', 'pulse', 'sway', 'spin', 'bob']);
const AmbientDensity = z.enum(['few', 'normal', 'many']);
export type AmbientMove = z.infer<typeof AmbientMove>;
export type AmbientDensity = z.infer<typeof AmbientDensity>;

export const ThemePackage = z.strictObject({
  format: z.literal(THEME_PACKAGE_FORMAT),
  version: z.literal(THEME_PACKAGE_VERSION),
  key: ThemeSlug.describe('The theme key classes store. Not a built-in key; unique in the school.'),
  name: Labels(PACKAGE_LIMITS.nameMax),
  description: Labels(PACKAGE_LIMITS.descriptionMax),
  base: z.enum(THEME_KEYS).describe('The built-in theme this package recolours: its pictures (scene, mascot with its name, illustrations, pattern) and any colour token added after this package was made come from it.'),
  pictures: PictureManifest.optional(),
  bandColor: OpaqueHexColor.optional().describe('The ground for an uploaded topBand picture (default: surface).'),
  sceneEdges: z.strictObject({ left: sceneEdge, right: sceneEdge }).optional().describe('Bounded scene.back clipping points in 1920 × 879 picture pixels.'),
  scheme: z.enum(['light', 'dark']).optional(),
  stickerRim: z.enum(['auto', 'none']).optional(),
  artPalette: z.array(OpaqueHexColor).min(5).max(7).optional(),
  ambient: z.strictObject({
    behaviour: z.enum(['fall', 'rise', 'drift', 'twinkle']).optional().describe('Legacy default move for sprites without an indexed override.'),
    density: AmbientDensity.optional().describe('Maximum presence in free space: few, normal (default), or many.'),
    moves: z.array(AmbientMove).max(SLOTS['ambient.sprites'].count).optional()
      .describe('Moves by ambient.sprites index; automatic uses the known built-in motion or a gentle, non-folding move for other art.'),
  }).optional(),
  illustrationMascots: z.partialRecord(z.enum(ILLUSTRATIONS), z.strictObject({
    placement: z.enum(['none', 'left', 'right', 'centre']),
    pose: z.enum(MASCOT_POSES),
  })).optional(),
  colors: PackageColors,
  typography: Typography,
  shape: Shape,
  avatar: Avatar,
  icons: Icons,
  patternOpacity: range(0, PATTERN_LIMITS.opacityMax).describe('How strongly the base theme’s background pattern is drawn.'),
  motion: Motion,
  sounds: Sounds,
  celebration: z.strictObject({
    style: z.enum(['fireworks', 'confetti', 'rise', 'burst']).optional(),
    colors: z
      .array(z.enum(COLOR_TOKENS))
      .min(PACKAGE_LIMITS.celebrationColors[0])
      .max(PACKAGE_LIMITS.celebrationColors[1])
      .describe('Colour tokens, kept in the format; nothing draws them now (a celebration shows the base theme’s mascot and pictures).'),
  }),
  sets: Sets.optional(),
  level: z
    .enum(DECO_LEVELS)
    .optional()
    .describe('How much of the base theme’s pictures is drawn: calm, balanced or full (default: the base’s level).'),
  outline: ThemeOutlineSchema.optional().describe('The app-drawn frame of the big boxes and dialogs, from presets and colour token names (default: the base’s).'),
});
export type ThemePackage = z.infer<typeof ThemePackage>;
export type ThemePackageSets = z.infer<typeof Sets>;
/** Keep the standalone validator, AI schema and bundle-to-recolour export in sync. */
const bundleOnly = { pictures: true, bandColor: true, sceneEdges: true } as const;
export const BUNDLE_ONLY_FIELDS = keysOf(bundleOnly);

/** Standalone JSON workflows stay picture-free until the tools also support bundles (S62). */
export const RecolourThemePackage = ThemePackage.omit({ ...bundleOnly, illustrationMascots: true, artPalette: true, stickerRim: true });

/**
 * A package as stored (it passed `ThemePackage` when imported). Read leniently on the client: colour
 * tokens added to the app after the package was made are missing from it, and tokens since removed
 * are ignored; the missing ones come from the base theme.
 */
export const StoredThemePackage = ThemePackage.extend({
  colors: z.object(Object.fromEntries(PACKAGE_COLOR_TOKENS.map((t) => [t, colorSchemaOf(t).optional()])) as Record<PackageColorToken, z.ZodOptional<typeof HexColor>>),
});
export type StoredThemePackage = z.infer<typeof StoredThemePackage>;
export type ThemePackageSounds = NonNullable<ThemePackage['sounds']>;

/** The JSON Schema of a package (docs/theme-package.schema.json and the MCP `theme_schema` tool). */
export function themePackageJsonSchema(recolour = false): Record<string, unknown> {
  const schema = z.toJSONSchema(recolour ? RecolourThemePackage : ThemePackage, { target: 'draft-2020-12', unrepresentable: 'any' }) as Record<string, unknown>;
  return {
    $schema: schema.$schema,
    $id: 'https://class-compass.invalid/theme-package.schema.json',
    title: 'Class Compass theme package',
    description: 'Version 2. Generated from src/shared/themePackage/schema.ts by scripts/theme-docs.ts; do not edit.',
    ...Object.fromEntries(Object.entries(schema).filter(([k]) => k !== '$schema')),
  };
}
