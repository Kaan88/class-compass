/**
 * Theme registry (SX, D-070; imported themes S14g, D-158).
 * - Built-in themes: one line per theme folder. It must define exactly the keys of the shared
 *   THEME_KEYS list (type-checked by `Record<BuiltinThemeKey, …>`), which the server accepts for
 *   `classes.theme`, so a new theme is selectable everywhere once it is listed in both. Everything that
 *   iterates the built-in themes (catalogue, contrast test, e2e axe loop) uses `THEME_LIST`.
 * - Imported themes (packages) are added at run time by `themes/custom.tsx` (`registerThemePackage`):
 *   an enabled package the screen needs, or a preview on Admin → Themes. `themeOf` finds both; an
 *   unknown key (also one of a removed theme) falls back to the default theme. Pickers list `pickerThemes()`.
 *   While the loader fetches a package for the first time the fallback has no pictures (S58a review).
 * See docs/EXTENDING.md "Add a theme" and docs/THEMING.md.
 */
import { DEFAULT_THEME, isThemeKey, THEME_KEYS, type BuiltinThemeKey } from '../../shared/themes.ts';
import { arenaTheme } from './arena/index.ts';
import { deepseaTheme } from './deepsea/index.ts';
import { explorerTheme } from './explorer/index.ts';
import { footballTheme } from './football/index.ts';
import { popstageTheme } from './popstage/index.ts';
import { withReviewPatch } from './reviewState.ts';
import { strawberryMilkTheme } from './strawberry-milk/index.ts';
import type { ThemeDefinition } from './types.ts';

export const THEMES: Record<BuiltinThemeKey, ThemeDefinition> = {
  explorer: explorerTheme,
  deepsea: deepseaTheme,
  football: footballTheme,
  arena: arenaTheme,
  popstage: popstageTheme,
  'strawberry-milk': strawberryMilkTheme,
};

/** Built-in themes in the shared order (THEME_KEYS). */
export const THEME_LIST: readonly ThemeDefinition[] = THEME_KEYS.map((k) => THEMES[k]);

// ---------------------------------------------------------------- imported themes (S14g)
const custom = new Map<string, ThemeDefinition>();
/** Keys whose package is being fetched for the first time (`customLoader.ts`). */
const waiting = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
const changed = () => {
  version += 1;
  listeners.forEach((l) => l());
};

/** Adds or replaces an imported theme (built from a validated package by `themes/custom.tsx`). */
export function setCustomTheme(def: ThemeDefinition): void {
  if (isThemeKey(def.key)) throw new Error(`${def.key} is a built-in theme`);
  custom.set(def.key, def);
  changed();
}

export function removeCustomTheme(key: string): void {
  if (!custom.delete(key)) return;
  changed();
}

/** Is the package of this key on its way, so that nobody knows yet which pictures the page will have? */
export const isThemeWaiting = (key: string | null | undefined): boolean => Boolean(key) && waiting.has(key!) && !custom.has(key!);
/** Called by the loader only: before a package's first request, and when its answer (or none) is there. */
export function setThemeWaiting(key: string, on: boolean): void {
  if (waiting.has(key) === on) return;
  const before = isThemeWaiting(key);
  if (on) waiting.add(key);
  else waiting.delete(key);
  if (isThemeWaiting(key) !== before) changed();
}

export const getCustomTheme = (key: string): ThemeDefinition | undefined => custom.get(key);
/** Imported themes currently known on this page (enabled ones and previews). */
export const customThemeList = (): ThemeDefinition[] => [...custom.values()];
/** Changes whenever an imported theme is added or removed, or starts or stops being waited for (for `useSyncExternalStore`). */
export const customThemesVersion = () => version;
export function subscribeCustomThemes(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Every theme with CSS on this page: the built-in ones, then the imported ones (a review patch applied, S56a: test hooks only). */
export const allThemeDefinitions = (): ThemeDefinition[] => [...THEME_LIST, ...custom.values()].map(withReviewPatch);

/** Themes a teacher or administrator may choose: built-in plus enabled imported themes (never previews or drafts). */
export const pickerThemes = (): ThemeDefinition[] => [...THEME_LIST, ...[...custom.values()].filter((d) => d.custom?.status === 'enabled')];

/** The default theme without its pictures: what a page draws while an imported theme is on its way, so it never loads the default's for nothing. */
const WAITING_THEME: ThemeDefinition = { ...THEMES[DEFAULT_THEME], pictures: {} };

/** The definition for a key: a built-in, imported, else the default theme (D-158: reads fall back), plain while the package is on its way. */
export function themeOf(key: string | null | undefined): ThemeDefinition {
  if (isThemeWaiting(key)) return WAITING_THEME;
  return withReviewPatch(key ? (isThemeKey(key) ? THEMES[key] : (custom.get(key) ?? THEMES[DEFAULT_THEME])) : THEMES[DEFAULT_THEME]);
}
