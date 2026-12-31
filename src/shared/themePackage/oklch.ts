/**
 * OKLCH maths (S56a, D-322), small and pure so the theme stylesheet (`client/themes/css.ts`, on every
 * page including the student page) can compute the derived-only tokens without loading the contrast
 * checks: the accent hue rule (`contrast.ts`) and the celebration scrim (`derivedOnlyColors`).
 */
import { CELEBRATION_SCRIM, COUNTER_FILLS, type DerivedOnlyColors, type ThemeColors } from './tokens.ts';
import { AA_LARGE, pairContrast, readableInk } from './wcag.ts';

/** `#rgb`, `#rrggbb` or `#rrggbbaa` → [r, g, b] 0..255 (alpha ignored). */
function rgbOf(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 || h.length === 4 ? h.slice(0, 3).split('').map((c) => c + c).join('') : h.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

export interface Oklch {
  /** Lightness 0..1. */
  l: number;
  /** Chroma (0 = grey; sRGB colours stay under about 0.33). */
  c: number;
  /** Hue in degrees 0..360 (meaningless when the chroma is near 0). */
  h: number;
}

const toLinear = (v: number) => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

/** `#rrggbb` (alpha ignored) → OKLCH (Björn Ottosson's OKLab, D65). */
export function toOklch(hex: string): Oklch {
  const [r, g, b] = rgbOf(hex).map(toLinear) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const h = (Math.atan2(B, A) * 180) / Math.PI;
  return { l: L, c: Math.hypot(A, B), h: h < 0 ? h + 360 : h };
}

/** OKLCH → `#rrggbb`. Out-of-gamut colours lose chroma (same lightness and hue) until they fit. */
export function oklchToHex({ l, c, h }: Oklch): string {
  // A colour that did not parse (NaN) must never spin the loop below: it becomes black.
  if (![l, c, h].every(Number.isFinite)) return '#000000';
  for (let chroma = Math.max(0, c); ; chroma = Math.max(0, chroma - 0.002)) {
    const a = chroma * Math.cos((h * Math.PI) / 180);
    const b = chroma * Math.sin((h * Math.PI) / 180);
    const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S];
    if (chroma === 0 || rgb.every((v) => v >= -0.0005 && v <= 1.0005))
      return `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, fromLinear(Math.max(0, v)))) * 255).toString(16).padStart(2, '0')).join('')}`;
  }
}

/** The smaller angle between two hues, in degrees (0..180). */
export function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** How far apart two colours are in OKLab: `all` with their lightness, `tint` without it (0 for two greys). */
export function colorDistance(a: string, b: string): { all: number; tint: number } {
  const [x, y] = [toOklch(a), toOklch(b)];
  const angle = ((x.h - y.h) * Math.PI) / 180;
  const tint = Math.sqrt(Math.max(0, x.c ** 2 + y.c ** 2 - 2 * x.c * y.c * Math.cos(angle)));
  return { all: Math.hypot(x.l - y.l, tint), tint };
}

/** `fg` drawn at `alpha` over `bg` (sRGB, as the browser blends), as `#rrggbb`. */
export function blendHex(fg: string, alpha: number, bg: string): string {
  const f = rgbOf(fg);
  const b = rgbOf(bg);
  return `#${f.map((v, i) => Math.round(v * alpha + b[i]! * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`;
}


/**
 * The derived-only tokens of a theme (D-322), from its own colours: `band` = its surface, and
 * `celebration-scrim` = its `bg` at OKLCH lightness 0.22, hue kept, chroma at most 0.04, at 0.55
 * opacity (`#rrggbbaa`). A built-in may override either (`ThemeDefinition.derivedTokens`); a package
 * cannot (it never lists them).
 */
export function derivedOnlyColors(colors: Pick<ThemeColors, 'bg' | 'surface' | 'accent-text' | 'accent-strong' | 'on-strong' | typeof COUNTER_FILLS[number]>,
  overrides: Partial<Pick<DerivedOnlyColors, 'band' | 'celebration-scrim'>> = {}): DerivedOnlyColors {
  const bg = toOklch(colors.bg);
  const shade = oklchToHex({ l: CELEBRATION_SCRIM.lightness, c: Math.min(bg.c, CELEBRATION_SCRIM.maxChroma), h: bg.h });
  const alpha = Math.round(CELEBRATION_SCRIM.opacity * 255)
    .toString(16)
    .padStart(2, '0');
  return { band: overrides.band ?? colors.surface, 'celebration-scrim': overrides['celebration-scrim'] ?? `${shade}${alpha}`,
    'accent-strong-text': readableInk(colors['accent-text'], colors['accent-strong']),
    // The package already checks the five fills against surface at 3:1.
    'counter-icon-ink': COUNTER_FILLS.every((fill) => pairContrast(colors['on-strong'], colors[fill]) >= AA_LARGE)
      ? colors['on-strong'] : colors.surface };

}
