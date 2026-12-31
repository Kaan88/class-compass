/**
 * The v2 frame vocabulary (S56a, D-320; drawn by S56b, D-324): engine-drawn outline frames. One outline
 * path per big box and per dialog gives the clip, the border, the shadow and, moved inward, the trim; the
 * corner accent (the picture slot `frame.cornerAccent`) is the only frame picture. Student cards, the top
 * bar and the dock get no frame.
 *
 * Types and limits only: nothing here draws. A theme names presets and numbers within the limits, never
 * CSS. The field on a theme and in a package is `outline`.
 */
import { z } from 'zod';
import { BOX_KEYS, type BoxKey } from '../classroomLayout.ts';
import { SHADOW_PRESET_NAMES, type ShadowPreset } from './presets.ts';
import { COLOR_TOKENS, type ColorToken } from './tokens.ts';

/** The top edge's shape: straight, a soft wave, uneven paper teeth, or round icing lobes (Strawberry Milk). */
export const OUTLINE_EDGES = ['straight', 'softWave', 'deckled', 'scallop'] as const;
export type OutlineEdge = (typeof OUTLINE_EDGES)[number];
/** A stroke along the outline, moved inward; `candyStripe` is a diagonal two-colour stripe, straight along a shaped edge. */
export const OUTLINE_TRIMS = ['none', 'solid', 'dashed', 'stitched', 'dotted', 'candyStripe'] as const;
export type OutlineTrim = (typeof OUTLINE_TRIMS)[number];
/** Dialog sizes that may carry a corner accent (the `size` of `ui/Dialog.tsx`). */
export const OUTLINE_DIALOG_SIZES = ['normal', 'wide'] as const;
export type OutlineDialogSize = (typeof OUTLINE_DIALOG_SIZES)[number];

/**
 * Numeric limits (addendum section 2, measured in round 3; final in D-324). A theme's values must stay
 * inside them (tested).
 */
export const OUTLINE_LIMITS = {
  /** Top edge amplitude in px: under 3 px is invisible at classroom distance, above 5 px looks ragged. */
  amp: { min: 3, max: 5 },
  /** The small boxes' amplitude (below a box-height threshold): 0 (straight) or 2 px. */
  ampSmall: { min: 0, max: 2 },
  /** Border weight in px. */
  border: { min: 1, max: 3 },
  /** Trim stroke weight in px. */
  trimWeight: { min: 1.5, max: 2.5 },
  /** Trim opacity (of its token). The addendum measured 0.35–0.55; Strawberry Milk asks for 0.58. */
  trimOpacity: { min: 0.35, max: 0.6 },
  /** Trim offset from the outline, px. */
  trimOffset: { min: 5, max: 6 },
  /** Corner accent display size in CSS px (the stored picture is 192², 96² accepted). */
  cornerSize: { min: 24, max: 56 },
  /** Corner accent offset from the corner point, px (negative = above / outside the edge). */
  cornerOffset: { min: -12, max: 12 },
  /** Box radius in px. */
  radius: { min: 0, max: 28 },
} as const;

export interface OutlineTrimSpec {
  preset: OutlineTrim;
  /** Colour token of the stroke (`candyStripe`: the first stripe colour). */
  token: ColorToken;
  /** `candyStripe` only: the second stripe colour. */
  token2?: ColorToken;
  weight: number;
  opacity: number;
  offset: number;
}

export interface OutlineCornerAccent {
  /** Board boxes that carry the accent (none for a box in the dock or hidden; it never moves to another box). */
  boxes: readonly BoxKey[];
  /** Dialog sizes that carry it. */
  dialogs: readonly OutlineDialogSize[];
  side: 'left' | 'right';
  /** Display size in CSS px. */
  size: number;
  /** Offset from the corner point in px (half tucked behind the corner by default: 0, 0). */
  dx: number;
  dy: number;
}

/**
 * A theme's v2 frame (`ThemeDefinition.outline`). `radius` (px) is the radius of the outline path of big
 * boxes and dialogs; the student card and button radii are shape tokens (`ThemeShape.radiusStudent`,
 * `radiusButton`), because those surfaces get no frame.
 */
export interface ThemeOutline {
  radius: number;
  edge: OutlineEdge;
  /** Top edge amplitude in px (`OUTLINE_LIMITS.amp`; ignored for `straight`). */
  amp: number;
  /** Amplitude of shallow boxes below the height threshold S56b sets (0 = straight). */
  ampSmall: number;
  /** Border weight in px and its colour token; `strong` is the stronger border of dialogs and focus. */
  border: { weight: number; token: ColorToken; strongWeight?: number; strongToken?: ColorToken };
  /** Shadow preset of boxes and of dialogs. */
  shadow: ShadowPreset;
  shadowDialog: ShadowPreset;
  trim: OutlineTrimSpec | null;
  /** Board boxes that get the trim; a box in the dock or hidden gets none. */
  trimOn: readonly BoxKey[];
  cornerAccent: OutlineCornerAccent | null;
}

export const OUTLINE_FLAT_EDGE = 'straight';
export const OUTLINE_TWO_TOKEN_TRIM = 'candyStripe';

/** Every problem of an outline against the limits and the vocabulary (empty = within them). */
export function outlineProblems(o: ThemeOutline): string[] {
  const out: string[] = [];
  const within = (name: string, v: number, r: { min: number; max: number }) => {
    if (!(Number.isFinite(v) && v >= r.min && v <= r.max)) out.push(`${name} ${v} is outside ${r.min}..${r.max}`);
  };
  if (!(OUTLINE_EDGES as readonly string[]).includes(o.edge)) out.push(`edge ${o.edge} is not a preset`);
  within('radius', o.radius, OUTLINE_LIMITS.radius);
  if (o.edge !== OUTLINE_FLAT_EDGE) within('amp', o.amp, OUTLINE_LIMITS.amp);
  within('ampSmall', o.ampSmall, OUTLINE_LIMITS.ampSmall);
  within('border', o.border.weight, OUTLINE_LIMITS.border);
  if (o.border.strongWeight !== undefined) within('border strong', o.border.strongWeight, OUTLINE_LIMITS.border);
  if (o.trim) {
    if (!(OUTLINE_TRIMS as readonly string[]).includes(o.trim.preset)) out.push(`trim ${o.trim.preset} is not a preset`);
    if (o.trim.preset !== 'none') {
      within('trim weight', o.trim.weight, OUTLINE_LIMITS.trimWeight);
      within('trim opacity', o.trim.opacity, OUTLINE_LIMITS.trimOpacity);
      within('trim offset', o.trim.offset, OUTLINE_LIMITS.trimOffset);
      if (o.trim.preset === OUTLINE_TWO_TOKEN_TRIM && !o.trim.token2) out.push('candyStripe needs token2');
    }
  }
  if (o.cornerAccent) {
    within('corner size', o.cornerAccent.size, OUTLINE_LIMITS.cornerSize);
    within('corner dx', o.cornerAccent.dx, OUTLINE_LIMITS.cornerOffset);
    within('corner dy', o.cornerAccent.dy, OUTLINE_LIMITS.cornerOffset);
    for (const d of o.cornerAccent.dialogs) if (!(OUTLINE_DIALOG_SIZES as readonly string[]).includes(d)) out.push(`corner dialog size ${d} is not allowed`);
  }
  return out;
}

/**
 * The outline as a strict schema (S56a): the review tool's fixtures are parsed with it, and S58a's
 * recolour packages take their optional `outline` field from it. Box keys, dialog sizes, colour tokens
 * and shadow presets are names from the app's lists; numbers stay inside `OUTLINE_LIMITS`.
 */
const num = (r: { min: number; max: number }) => z.number().min(r.min).max(r.max);
const Token = z.enum(COLOR_TOKENS);
const Box = z.enum(BOX_KEYS);
const Shadow = z.enum(SHADOW_PRESET_NAMES as [ShadowPreset, ...ShadowPreset[]]);
export const ThemeOutlineFields = z
  .object({
    radius: num(OUTLINE_LIMITS.radius),
    edge: z.enum(OUTLINE_EDGES),
    amp: z.number().min(0).max(OUTLINE_LIMITS.amp.max),
    ampSmall: num(OUTLINE_LIMITS.ampSmall),
    border: z.object({ weight: num(OUTLINE_LIMITS.border), token: Token, strongWeight: num(OUTLINE_LIMITS.border).optional(), strongToken: Token.optional() }).strict(),
    shadow: Shadow,
    shadowDialog: Shadow,
    trim: z
      .object({ preset: z.enum(OUTLINE_TRIMS), token: Token, token2: Token.optional(), weight: num(OUTLINE_LIMITS.trimWeight), opacity: num(OUTLINE_LIMITS.trimOpacity), offset: num(OUTLINE_LIMITS.trimOffset) })
      .strict()
      .nullable(),
    trimOn: z.array(Box).max(BOX_KEYS.length),
    cornerAccent: z
      .object({ boxes: z.array(Box).max(BOX_KEYS.length), dialogs: z.array(z.enum(OUTLINE_DIALOG_SIZES)).max(2), side: z.enum(['left', 'right']), size: num(OUTLINE_LIMITS.cornerSize), dx: num(OUTLINE_LIMITS.cornerOffset), dy: num(OUTLINE_LIMITS.cornerOffset) })
      .strict()
      .nullable(),
  })
  .strict();
export const ThemeOutlineSchema = ThemeOutlineFields.refine((o) => outlineProblems(o).length === 0, { message: 'outline outside the limits' });
