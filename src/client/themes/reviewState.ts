/**
 * Test-only theme review hooks (S56a, D-323): the theme review tool (`npm run theme:review`,
 * `e2e/review/`) shows a board at a forced decoration level and with a patched definition (outline,
 * level, pictures served from the mockup folder, colours), so the engine stages can be compared with the
 * mockups before any art is committed.
 *
 * The state is set only by `acceptTestHooks` (`client/lib/testHooks.ts`), and only when the server said
 * `testHooks: true` in the signed-in account's boot response (`GET /api/auth/me`), which it does only
 * under `NODE_ENV=test`. There is no localStorage switch and no window global. Tiny and free of zod, so
 * the student page's bundle carries only this store.
 */
import type { ColorToken, DecoLevel, ThemeDefinition, ThemeOutline, ThemePictures, ThemeShape, ThemeTypography } from './types.ts';

export interface ReviewPatch {
  level?: DecoLevel;
  outline?: ThemeOutline;
  pictures?: ThemePictures;
  colors?: Partial<Record<ColorToken, string>>;
  shape?: Partial<Pick<ThemeShape, 'radius' | 'radiusSm' | 'radiusButton' | 'radiusStudent' | 'shadow' | 'shadowRaised'>>;
  typography?: Partial<Pick<ThemeTypography, 'body' | 'display' | 'weightHeading' | 'weightDisplay'>>;
  patternOpacity?: number;
  stripStrength?: number;
  stripPosition?: number;
}

interface ReviewState {
  /** The server allowed test hooks (NODE_ENV=test). */
  on: boolean;
  /** A decoration level forced on every board (the review override), or null. */
  level: DecoLevel | null;
  patches: ReadonlyMap<string, ReviewPatch>;
}

let state: ReviewState = { on: false, level: null, patches: new Map() };
let version = 0;
const listeners = new Set<() => void>();
const cache = new Map<string, { base: ThemeDefinition; patch: ReviewPatch; out: ThemeDefinition }>();

/** Called by `acceptTestHooks` only, with an already validated state. */
export function setReviewState(next: ReviewState): void {
  state = next;
  cache.clear();
  version += 1;
  listeners.forEach((l) => l());
}

export const testHooksOn = (): boolean => state.on;
/** The forced decoration level, or null (never without test hooks). */
export const forcedDecoLevel = (): DecoLevel | null => (state.on ? state.level : null);
export const reviewVersion = (): number => version;
export function subscribeReview(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** The definition with its review patch applied (the same object while nothing changes), or the definition itself. */
export function withReviewPatch(def: ThemeDefinition): ThemeDefinition {
  if (!state.on) return def;
  const patch = state.patches.get(def.key);
  if (!patch) return def;
  const hit = cache.get(def.key);
  if (hit && hit.base === def && hit.patch === patch) return hit.out;
  // A fixture that brings pictures stands for a picture theme, which has no v1 frame, SVG scene or
  // canvas ambient: drop the host key's (and its scene edges, cut for its own picture), so the sheet shows only what the v2 engine draws.
  const { frame: _frame, scene: _scene, ambient: _ambient, sceneEdges: _edges, ...rest } = def;
  const out: ThemeDefinition = {
    ...(patch.pictures ? rest : def),
    ...(patch.level ? { level: patch.level } : {}),
    ...(patch.outline ? { outline: patch.outline } : {}),
    ...(patch.pictures ? { pictures: patch.pictures } : {}),
    ...(patch.colors ? { colors: { ...def.colors, ...patch.colors } } : {}),
    ...(patch.shape ? { shape: { ...def.shape, ...patch.shape } } : {}),
    ...(patch.typography ? { typography: { ...def.typography, ...patch.typography } } : {}),
    ...(patch.patternOpacity !== undefined ? { patternOpacity: patch.patternOpacity } : {}),
    ...(patch.stripStrength !== undefined ? { stripStrength: patch.stripStrength } : {}),
    ...(patch.stripPosition !== undefined ? { stripPosition: patch.stripPosition } : {}),
  };
  cache.set(def.key, { base: def, patch, out });
  return out;
}
