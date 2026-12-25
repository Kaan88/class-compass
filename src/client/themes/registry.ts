/**
 * Theme registry (SX, D-070; imported themes S14g, D-158).
 * - Built-in themes: one line per theme folder. It must define exactly the keys of the shared
 *   THEME_KEYS list (type-checked by `Record<BuiltinThemeKey, …>`), which the server accepts for
 *   `classes.theme`, so a new theme is selectable everywhere once it is listed in both. Everything that
 *   iterates the built-in themes (catalogue, contrast test, e2e axe loop) uses `THEME_LIST`.
 * - Imported themes (packages) are added at run time by `themes/custom.tsx` (`registerThemePackage`):
 *   an enabled package the screen needs, or a preview on Admin → Themes. `themeOf` finds both; an
 *   unknown key falls back to the default theme. Pickers list `pickerThemes()`.
 * - Hidden skeletons (S56g, D-321) are drawn only under a key of their own (`drawnKey`). Under its plain
 *   key a screen gets the imported theme stored under it, else the default theme.
 * See docs/EXTENDING.md "Add a theme" and docs/THEMING.md.
 */
import { builtinWins, DEFAULT_THEME, drawnKey, isSkeletonTheme, THEME_KEYS, type BuiltinThemeKey } from '../../shared/themes.ts';
import { animalsTheme } from './animals/index.ts';
import { arenaTheme } from './arena/index.ts';
import { classroomTheme } from './classroom/index.ts';
import { deepseaTheme } from './deepsea/index.ts';
import { explorerTheme } from './explorer/index.ts';
import { footballTheme } from './football/index.ts';
import { popstageTheme } from './popstage/index.ts';
import { withReviewPatch } from './reviewState.ts';
import { strawberryMilkTheme } from './strawberry-milk/index.ts';
import type { ThemeDefinition } from './types.ts';

export const THEMES: Record<BuiltinThemeKey, ThemeDefinition> = {
  explorer: explorerTheme,
  animals: animalsTheme,
  classroom: classroomTheme,
  // The Theming 2 themes; `SKELETON_KEYS` says which are still hidden skeletons (S56g, D-321).
  deepsea: deepseaTheme,
  football: footballTheme,
  arena: arenaTheme,
  popstage: popstageTheme,
  'strawberry-milk': strawberryMilkTheme,
};

/** Built-in themes in the shared order (THEME_KEYS). */
export const THEME_LIST: readonly ThemeDefinition[] = THEME_KEYS.map((k) => THEMES[k]);
/** The built-in themes people may see and choose: without the hidden skeletons (S56g, D-321). */
export const SELECTABLE_THEMES: readonly ThemeDefinition[] = THEME_LIST.filter((d) => !isSkeletonTheme(d.key));
/** The hidden skeletons under the keys they are drawn with (the catalogue, the review tool and the tests). */
const skeletons = new Map<string, ThemeDefinition>(THEME_LIST.filter((d) => isSkeletonTheme(d.key)).map((d) => [drawnKey(d.key), { ...d, key: drawnKey(d.key) }]));

// ---------------------------------------------------------------- imported themes (S14g)
const custom = new Map<string, ThemeDefinition>();
const listeners = new Set<() => void>();
let version = 0;

/** Adds or replaces an imported theme (built from a validated package by `themes/custom.tsx`). */
export function setCustomTheme(def: ThemeDefinition): void {
  if (builtinWins(def.key)) throw new Error(`${def.key} is a built-in theme`);
  custom.set(def.key, def);
  version += 1;
  listeners.forEach((l) => l());
}

export function removeCustomTheme(key: string): void {
  if (!custom.delete(key)) return;
  version += 1;
  listeners.forEach((l) => l());
}

export const getCustomTheme = (key: string): ThemeDefinition | undefined => custom.get(key);
/** Imported themes currently known on this page (enabled ones and previews). */
export const customThemeList = (): ThemeDefinition[] => [...custom.values()];
/** Changes whenever an imported theme is added or removed (for `useSyncExternalStore`). */
export const customThemesVersion = () => version;
export function subscribeCustomThemes(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Every theme with CSS on this page: the built-in ones, then the imported ones (a review patch applied, S56a: test hooks only). */
export const allThemeDefinitions = (): ThemeDefinition[] => [...SELECTABLE_THEMES, ...skeletons.values(), ...custom.values()].map(withReviewPatch);

/** Themes a teacher or administrator may choose: built-in plus enabled imported themes (never skeletons, previews or drafts). */
export const pickerThemes = (): ThemeDefinition[] => [...SELECTABLE_THEMES, ...[...custom.values()].filter((d) => d.custom?.status === 'enabled')];

/**
 * The definition for a key: a finished built-in, imported, else the default theme (D-158: reads fall back).
 * A skeleton's plain key is the imported theme stored under it, also before that has loaded (the default
 * theme until then, never the skeleton: S56g, D-321); the skeleton itself answers to `drawnKey`.
 */
export const themeOf = (key: string | null | undefined): ThemeDefinition => {
  if (!key) return withReviewPatch(THEMES[DEFAULT_THEME]);
  if (builtinWins(key)) return withReviewPatch(THEMES[key]);
  return withReviewPatch(custom.get(key) ?? skeletons.get(key) ?? THEMES[DEFAULT_THEME]);
};
