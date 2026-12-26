/**
 * The test-only signal (S56a, D-323). `GET /api/auth/me` carries `testHooks: true` only when the server
 * runs under `NODE_ENV=test`. Only then does the client honour a `review` object on that response: the
 * theme review tool (`e2e/review/`) adds it with `page.route` to force a decoration level on the board
 * and to patch theme definitions (outline, level, pictures under `/__review-art/`, colours). Anything
 * else, or anything that does not parse, is ignored. No localStorage switch, no window global.
 * S56d (D-328): the student page, the hall board and the scorer have no account, so their first response
 * carries the same signal; they load this file only then (`testSignal.ts`).
 */
import { z } from 'zod';
import { ThemeOutlineSchema } from '../../shared/themePackage/frame.ts';
import { FONT_PRESET_NAMES, FONT_PRESETS, SHADOW_PRESET_NAMES, SHADOW_PRESETS, type FontPreset, type ShadowPreset } from '../../shared/themePackage/presets.ts';
import { DECO_LEVELS, PICTURE_SLOTS, SPRITE_SLOTS, type ThemePictures } from '../../shared/themePackage/slots.ts';
import { COLOR_TOKENS } from '../../shared/themePackage/tokens.ts';
import { setReviewState, type ReviewPatch } from '../themes/reviewState.ts';

const ReviewUrl = z.string().regex(/^\/__review-art\/(?!\.)[A-Za-z0-9._-]+(?:\/(?!\.)[A-Za-z0-9._-]+)?\.(?:webp|png)$/u);
const Pictures = z
  .record(z.string(), z.union([ReviewUrl, z.array(ReviewUrl).max(6)]))
  .refine((p) => Object.entries(p).every(([slot, v]) => (PICTURE_SLOTS as readonly string[]).includes(slot) && Array.isArray(v) === (SPRITE_SLOTS as readonly string[]).includes(slot)), { message: 'unknown slot or wrong shape' });
const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/u);
/** Lengths only (`12px`, `1.2rem`; `999px` is a pill): never free CSS. */
const Length = z.string().regex(/^\d{1,3}(?:\.\d{1,2})?(?:px|rem)$/u);
const Font = z.enum(FONT_PRESET_NAMES as [FontPreset, ...FontPreset[]]);
const Shadow = z.enum(SHADOW_PRESET_NAMES as [ShadowPreset, ...ShadowPreset[]]);
const Weight = z.number().int().min(300).max(900);
const Patch = z
  .object({
    level: z.enum(DECO_LEVELS).optional(),
    outline: ThemeOutlineSchema.optional(),
    pictures: Pictures.optional(),
    colors: z.partialRecord(z.enum(COLOR_TOKENS), Hex).optional(),
    shape: z.object({ radius: Length, radiusSm: Length, radiusButton: Length, radiusStudent: Length, shadow: Shadow, shadowRaised: Shadow }).partial().strict().optional(),
    typography: z.object({ body: Font, display: Font, weightHeading: Weight, weightDisplay: Weight }).partial().strict().optional(),
    patternOpacity: z.number().min(0).max(0.5).optional(),
    stripStrength: z.number().min(0).max(1).optional(),
    stripPosition: z.number().min(0).max(100).optional(),
  })
  .strict();
export const ReviewHooks = z
  .object({
    level: z.enum(DECO_LEVELS).nullable().optional(),
    patches: z.record(z.string().regex(/^[a-z][a-z0-9-]{0,39}$/u), Patch).optional(),
  })
  .strict();

let last: string | null = null;

/** Reads a boot response: honours `review` only when the server said `testHooks: true`. */
export function acceptTestHooks(me: unknown): void {
  if (!me || typeof me !== 'object' || (me as { testHooks?: unknown }).testHooks !== true) return;
  const raw = (me as { review?: unknown }).review ?? {};
  // Every `me` re-check carries the same object: apply it once.
  const text = JSON.stringify(raw);
  if (text === last) return;
  last = text;
  const parsed = ReviewHooks.safeParse(raw);
  if (!parsed.success) {
    setReviewState({ on: true, level: null, patches: new Map() });
    return;
  }
  const patches = new Map<string, ReviewPatch>();
  for (const [key, p] of Object.entries(parsed.data.patches ?? {})) {
    patches.set(key, {
      ...(p.level ? { level: p.level } : {}),
      ...(p.outline ? { outline: p.outline } : {}),
      ...(p.pictures ? { pictures: p.pictures as ThemePictures } : {}),
      ...(p.colors ? { colors: p.colors } : {}),
      ...(p.shape ? { shape: { ...p.shape, ...(p.shape.shadow ? { shadow: SHADOW_PRESETS[p.shape.shadow] } : {}), ...(p.shape.shadowRaised ? { shadowRaised: SHADOW_PRESETS[p.shape.shadowRaised] } : {}) } } : {}),
      ...(p.typography ? { typography: { ...p.typography, ...(p.typography.body ? { body: FONT_PRESETS[p.typography.body] } : {}), ...(p.typography.display ? { display: FONT_PRESETS[p.typography.display] } : {}) } } : {}),
      ...(p.patternOpacity !== undefined ? { patternOpacity: p.patternOpacity } : {}),
      ...(p.stripStrength !== undefined ? { stripStrength: p.stripStrength } : {}),
      ...(p.stripPosition !== undefined ? { stripPosition: p.stripPosition } : {}),
    });
  }
  setReviewState({ on: true, level: parsed.data.level ?? null, patches });
}
