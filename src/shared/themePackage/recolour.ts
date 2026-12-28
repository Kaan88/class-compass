/**
 * Recolour packages (S58a, THM-7, brief choice 4): a package on a picture theme that brings no v1 art is that
 * theme in other colours. It draws the base's pictures, decoration level and outline frame (its own `level` and
 * `outline` when it sets them) with its own colours, shapes, motion and sounds.
 *
 * Two of the base's pictures lie under text: the surface texture on cards and the pattern on the page. They were
 * measured with the base's colours, so a recolour gets each only while its own text still passes on it; otherwise
 * the slot stays empty, which is plain (D-320). The client draws by this rule and the validator reports it.
 *
 * A third picture, the top bar's band, is painted on a ground of its own: the bar has to have that colour, or the
 * picture is a block in it. A package whose cards look like the base's keeps both, the picture and the base's bar
 * colour; any other gets neither, and its bar has its own surface colour.
 */
import type { BuiltinThemeKey } from '../themes.ts';
import { blendHex, colorDistance } from './oklch.ts';
import type { ColorToken, ThemeColors } from './tokens.ts';
import { pairContrast } from './wcag.ts';

/**
 * How much of a card's surface colour lies over the theme's texture tile at Full (the art notes ask for
 * 40 to 50 % texture). `styles/themes/surfaces.css` draws the same number; a test keeps the two equal.
 */
export const TEXTURE_SURFACE_SHARE = 0.55;

export const RECOLOUR_TILES = ['pattern', 'texture'] as const;
export type RecolourTile = (typeof RECOLOUR_TILES)[number];

/** How far (OKLab) a package's `surface` may be from the base's for the base's top bar to go with it: hardly visible. */
export const BAR_SURFACE_DISTANCE = 0.022;
/** What stands on the top bar's `band` and needs: `DERIVED_CONTRAST_PAIRS` on `band` (tested equal). */
export const ON_BAR: ReadonlyArray<readonly [ColorToken, number]> = [['text', 7], ['text-muted', 4.5]];

/**
 * The picture themes a package may recolour, with the darkest and the lightest value each colour channel has in
 * their two tiles. No pixel lies outside these, so text that passes on both ends passes everywhere. `bar`: the
 * theme's own `surface` and its `band`, the ground its band picture is painted on.
 * `tests/client/theme-recolour.test.tsx` measures the committed files.
 */
export const PICTURE_BASES = {
  explorer: { pattern: ['#9b8a76', '#fffff2'], texture: ['#ece9df', '#fffff6'], bar: { surface: '#fffaf0', band: '#f9f1e1' } },
  deepsea: { pattern: ['#80abb4', '#eef9fa'], texture: ['#eff4f4', '#fbffff'], bar: { surface: '#fafdfd', band: '#e3f3f2' } },
  football: { pattern: ['#b1cca9', '#f2f7e8'], texture: ['#f9f9f3', '#fffef8'], bar: { surface: '#fffef8', band: '#fff3cb' } },
  arena: { pattern: ['#d6def3', '#eff3ff'], texture: ['#faf8f4', '#fffef9'], bar: { surface: '#fffcf5', band: '#fff3db' } },
  popstage: { pattern: ['#d9ced2', '#f7f2f6'], texture: ['#f2edee', '#fffcfa'], bar: { surface: '#fffcf7', band: '#fff3df' } },
  'strawberry-milk': { pattern: ['#edd6e2', '#fff5fd'], texture: ['#fbf7f8', '#fefcfd'], bar: { surface: '#ffffff', band: '#fff0f6' } },
} as const satisfies Partial<Record<BuiltinThemeKey, Record<RecolourTile, readonly [string, string]> & { bar: { surface: string; band: string } }>>;
export type PictureBase = keyof typeof PICTURE_BASES;

/** The colours that stand on each tile and what they need: `CONTRAST_PAIRS` on `bg` and on `surface` (tested equal). */
export const ON_TILE: Record<RecolourTile, { under: 'bg' | 'surface'; tokens: ReadonlyArray<readonly [ColorToken, number]> }> = {
  pattern: { under: 'bg', tokens: [['text', 7], ['text-muted', 4.5], ['accent-strong', 4.5], ['focus', 3]] },
  texture: {
    under: 'surface',
    tokens: [
      ['text', 7],
      ['text-muted', 4.5],
      ['accent-strong', 4.5],
      ['success', 4.5],
      ['warning', 4.5],
      ['danger', 4.5],
      ['border-strong', 3],
      ['focus', 3],
      ['icon-accent', 3],
      ['segment-on', 3],
      ['counter-teal', 3],
      ['counter-plum', 3],
      ['counter-rust', 3],
      ['counter-leaf', 3],
      ['counter-berry', 3],
    ],
  },
};

interface RecolourFields {
  base?: unknown;
  art?: unknown;
  scene?: unknown;
  frame?: unknown;
  ambient?: unknown;
  sets?: unknown;
}

/**
 * The picture theme a package recolours, or null for one that is still drawn the v1 way: another base, or any
 * field of the SVG art path (`art`, `scene`, the v1 `frame`, `ambient`, `sets.mascotFrom`). S58a drops those
 * fields when it deletes that path.
 */
export function recolourBase(pkg: RecolourFields): PictureBase | null {
  if (typeof pkg.base !== 'string' || !Object.hasOwn(PICTURE_BASES, pkg.base)) return null;
  if ([pkg.art, pkg.scene, pkg.frame, pkg.ambient].some((v) => v !== undefined)) return null;
  const sets = pkg.sets as { mascotFrom?: unknown } | null | undefined;
  return sets?.mascotFrom === undefined ? (pkg.base as PictureBase) : null;
}

/** The tiles of `base` on which text in `colors` would not pass; `patternOpacity` is the package's own. */
export function tilesLeftOut(base: PictureBase, colors: ThemeColors, patternOpacity: number): RecolourTile[] {
  return RECOLOUR_TILES.filter((tile) => {
    const { under, tokens } = ON_TILE[tile];
    return PICTURE_BASES[base][tile].some((end) => {
      const ground = tile === 'texture' ? blendHex(colors.surface, TEXTURE_SURFACE_SHARE, end) : blendHex(end, patternOpacity, colors[under]);
      return tokens.some(([fg, min]) => pairContrast(colors[fg], ground) < min);
    });
  });
}

/** The base's top bar colour when a package in `colors` keeps the base's band picture, else null (neither is drawn). */
export function barOf(base: PictureBase, colors: ThemeColors): string | null {
  const { surface, band } = PICTURE_BASES[base].bar;
  if (colorDistance(colors.surface, surface).all > BAR_SURFACE_DISTANCE) return null;
  return ON_BAR.every(([fg, min]) => pairContrast(colors[fg], band) >= min) ? band : null;
}
