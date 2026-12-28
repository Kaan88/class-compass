/**
 * The complete colour set of a stored theme package (S26c, D-191). Split from `validate.ts` so the pages
 * that only show an imported theme (the student page, the board, the scorer, the classroom) do not load the
 * validation report, the contrast checks and the sound limits; `validate.ts` re-exports everything here.
 * A package has no pictures of its own (S58a, D-338): it draws those of its base theme (`recolour.ts`).
 */
import type { ThemePackage } from './schema.ts';
import { DERIVED_PACKAGE_TOKENS, FIXED_COLOR_TOKENS, type ThemeColors } from './tokens.ts';

/** The fixed print colours (D-120), the same in every theme. */
export const FIXED_COLORS: Record<(typeof FIXED_COLOR_TOKENS)[number], string> = { 'print-ink': '#000000', 'print-paper': '#ffffff' };

/** A package's complete colour set (the fixed print colours added). */
export const packageColors = (pkg: Pick<ThemePackage, 'colors'>): ThemeColors => ({ ...derivedColors(pkg.colors), ...pkg.colors, ...FIXED_COLORS }) as ThemeColors;

/**
 * Values of the optional package tokens a package left out (S17a: `scene-scrim` = its own `surface`).
 * Only tokens whose source colour the package has are returned.
 */
export function derivedColors(colors: Partial<Record<string, string | undefined>>): Partial<ThemeColors> {
  const out: Partial<Record<string, string>> = {};
  for (const [token, from] of Object.entries(DERIVED_PACKAGE_TOKENS)) {
    const v = colors[from];
    if (colors[token] === undefined && v !== undefined) out[token] = v;
  }
  return out as Partial<ThemeColors>;
}

/** The derived-only tokens (S56a, D-322): `band` and `celebration-scrim`, computed for every built-in and package. */
export { derivedOnlyColors } from './oklch.ts';
