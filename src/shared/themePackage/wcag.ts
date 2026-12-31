/**
 * WCAG 2.x contrast maths alone (split from `contrast.ts` in S58a): drawing a recolour package needs it
 * (`recolour.ts`), and the pages that only show an imported theme never load the checks of `contrast.ts`.
 * `contrast.ts` re-exports everything here.
 */
export type Rgb = [number, number, number];
export const AA = 4.5;
export const AA_LARGE = 3;

/**
 * `#rgb`, `#rrggbb` or `#rrggbbaa` → [r, g, b] 0..255. The alpha channel is not part of the result:
 * `contrastFailures` refuses a translucent colour in a pair instead (packages may use alpha only on
 * `TRANSLUCENT_COLOR_TOKENS`, which are in no pair).
 */
export function parseHex(hex: string): Rgb {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
}

/** True unless the colour is `#rrggbbaa` / `#rgba` with an alpha below `ff`. */
export function isOpaqueHex(hex: string): boolean {
  const h = hex.replace('#', '');
  if (h.length === 8) return h.slice(6).toLowerCase() === 'ff';
  if (h.length === 4) return h[3]!.toLowerCase() === 'f';
  return true;
}

const channel = (c: number) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
export const luminance = ([r, g, b]: Rgb) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

export function contrast(a: Rgb | string, b: Rgb | string): number {
  const la = luminance(typeof a === 'string' ? parseHex(a) : a);
  const lb = luminance(typeof b === 'string' ? parseHex(b) : b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Contrast of a pair as the checks count it: a translucent colour shows whatever is under it, so its
 * contrast cannot be guaranteed and counts as 1:1 (a failure).
 */
export const pairContrast = (fg: string, bg: string): number => (isOpaqueHex(fg) && isOpaqueHex(bg) ? contrast(fg, bg) : 1);

/** Keep the theme's ink if it is readable on this opaque fill. Black or white always reaches AA. */
export function readableInk(preferred: string, fill: string): string {
  if (pairContrast(preferred, fill) >= AA) return preferred;
  return pairContrast('#000000', fill) >= pairContrast('#ffffff', fill) ? '#000000' : '#ffffff';
}
