/**
 * WCAG 2.x contrast maths and the colour pairs every theme must pass (UX-6, THM-3; SX). Used by the
 * theme contrast unit test and, since S14g (D-158), by the theme package validator (server, admin
 * preview, MCP); pure functions, no DOM. `client/themes/contrast.ts` re-exports it.
 */
import type { ColorToken, ThemeColors } from './tokens.ts';
import { AVATAR_COLOURS, SKIN_TONES } from '../avatars.ts';
import { blendHex, hueDistance, toOklch } from './oklch.ts';

export { blendHex, hueDistance, oklchToHex, toOklch, type Oklch } from './oklch.ts';

/** Avatar circles: hue from the student id, saturation/lightness from the theme (CRD-1). */
export interface AvatarTone {
  saturation: number;
  lightness: number;
  /** Small avatars carry small initials (not large text), so they need 4.5:1: darker. */
  lightnessSmall: number;
}

type Rgb = [number, number, number];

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

export function hslToRgb(h: number, s: number, l: number): Rgb {
  const S = s / 100;
  const L = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = S * Math.min(L, 1 - L);
  const f = (n: number) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)) as Rgb;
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

/** WCAG levels: normal text AA 4.5, large text / UI parts AA 3, normal text AAA 7. */
export const AA = 4.5;
export const AA_LARGE = 3;
export const AAA = 7;

export interface ContrastPair {
  fg: ColorToken;
  bg: ColorToken;
  min: number;
  why: string;
}

/**
 * Pairs that appear on screen in every theme. AA for body text, AA-large/UI 3:1 for borders, icons
 * and focus rings, AAA (7:1) for the big classroom text on the page and card backgrounds.
 */
export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  { fg: 'print-ink', bg: 'print-paper', min: AAA, why: 'printed link cards and QR codes' },
  { fg: 'text', bg: 'bg', min: AAA, why: 'classroom text on the page (AAA)' },
  { fg: 'text', bg: 'surface', min: AAA, why: 'classroom text on cards (AAA)' },
  { fg: 'text', bg: 'scene-scrim', min: AAA, why: 'classroom headings on a scene (AAA, S17a)' },
  { fg: 'text', bg: 'surface-2', min: AA, why: 'text on secondary surfaces' },
  { fg: 'text', bg: 'accent-soft', min: AA, why: 'active nav / selected rows' },
  { fg: 'text-muted', bg: 'bg', min: AA, why: 'hints on the page' },
  { fg: 'text-muted', bg: 'surface', min: AA, why: 'hints on cards' },
  { fg: 'text-muted', bg: 'surface-2', min: AA, why: 'hints on secondary surfaces' },
  { fg: 'accent-text', bg: 'accent', min: AA, why: 'primary button label' },
  { fg: 'accent-text', bg: 'accent-strong', min: AA, why: 'pressed primary button' },
  { fg: 'accent-strong', bg: 'surface', min: AA, why: 'links on cards' },
  { fg: 'accent-strong', bg: 'bg', min: AA, why: 'links on the page' },
  { fg: 'accent-strong', bg: 'accent-soft', min: AA, why: 'accent text on soft accent' },
  { fg: 'success', bg: 'surface', min: AA, why: 'success text' },
  { fg: 'success', bg: 'success-soft', min: AA, why: 'success alert' },
  { fg: 'warning', bg: 'surface', min: AA, why: 'warning text' },
  { fg: 'warning', bg: 'warning-soft', min: AA, why: 'warning alert' },
  { fg: 'danger', bg: 'surface', min: AA, why: 'error text' },
  { fg: 'danger', bg: 'danger-soft', min: AA, why: 'error alert' },
  { fg: 'on-strong', bg: 'danger', min: AA, why: 'destructive button label' },
  { fg: 'on-strong', bg: 'success', min: AA, why: 'success chip label' },
  { fg: 'display-banner-text', bg: 'display-banner-bg', min: AA, why: 'display banner (PIN-5)' },
  { fg: 'text', bg: 'level-0', min: AA, why: 'card level chip 0' },
  { fg: 'text', bg: 'level-1', min: AA, why: 'card level chip 1' },
  { fg: 'text', bg: 'level-2', min: AA, why: 'card level chip 2' },
  { fg: 'text', bg: 'level-3', min: AA, why: 'card level chip 3' },
  { fg: 'border-strong', bg: 'surface', min: AA_LARGE, why: 'control borders (UI 3:1)' },
  { fg: 'focus', bg: 'bg', min: AA_LARGE, why: 'focus ring on the page' },
  { fg: 'focus', bg: 'surface', min: AA_LARGE, why: 'focus ring on cards' },
  { fg: 'icon-accent', bg: 'surface', min: AA_LARGE, why: 'menu icons' },
  { fg: 'segment-on', bg: 'surface', min: AA_LARGE, why: 'counter bar segment' },
  { fg: 'counter-teal', bg: 'surface', min: AA_LARGE, why: 'counter colour teal' },
  { fg: 'counter-plum', bg: 'surface', min: AA_LARGE, why: 'counter colour plum' },
  { fg: 'counter-rust', bg: 'surface', min: AA_LARGE, why: 'counter colour rust' },
  { fg: 'counter-leaf', bg: 'surface', min: AA_LARGE, why: 'counter colour leaf' },
  { fg: 'counter-berry', bg: 'surface', min: AA_LARGE, why: 'counter colour berry' },
];

export interface ContrastFailure {
  pair: string;
  /**
   * The two tokens. For the avatar initials sweep `fg` is `avatar-text` and `bg` an identifier made of
   * token-like words only (`avatar-hue-120`, `avatar-small-hue-120`, `avatar-circles`); `avatar` then
   * carries the size and hue so Admin → Themes words it in the admin's language (S21 verification).
   */
  fg: string;
  bg: string;
  /** The avatar initials sweep: which circles (`big`, `small`, or `all` when avatar-text is translucent) and the hue. */
  avatar?: { size: 'big' | 'small' | 'all'; hue?: number };
  /**
   * A second foreground that would do as well (the avatar features: `fg` is `avatar-ink`, `or` is
   * `avatar-white`, either of which may carry the face): neither reaches `min` on `bg`. Only token
   * names, so Admin → Themes words it in the admin's language (S21a review, D-173).
   */
  or?: string;
  ratio: number;
  min: number;
}

/**
 * Avatar faces (S17c, D-169; in the package validator since S21a, D-173): every eye and mouth is drawn
 * in `avatar-ink` on a thin `avatar-white` rim (before S53, D-312: the picture art draws its own faces; the rule stays as the package contract), so a
 * feature reads when the ink or its rim reaches 3:1 against the body under it, on every catalogue
 * colour and skin tone; and the ink must stand out from its own rim.
 */
export const AVATAR_FEATURE_INK = 'avatar-ink' satisfies ColorToken;
export const AVATAR_FEATURE_RIM = 'avatar-white' satisfies ColorToken;
export const AVATAR_FEATURE_MIN = AA_LARGE;
/** The colours a face can sit on: the 12 catalogue colours and the 12 skin tones (from the catalogue). */
export const AVATAR_BODY_TOKENS: readonly ColorToken[] = [...AVATAR_COLOURS.map((c) => `avatar-${c}` as const), ...SKIN_TONES.map((_, i) => `avatar-skin-${i + 1}` as ColorToken)];

/** Every avatar body or skin tone on which neither the ink nor its rim reaches 3:1, and ink vs rim. */
export function avatarFeatureFailures(colors: Pick<ThemeColors, ColorToken>): ContrastFailure[] {
  const out: ContrastFailure[] = [];
  const ink = colors[AVATAR_FEATURE_INK];
  const rim = colors[AVATAR_FEATURE_RIM];
  const round = (x: number) => Math.round(x * 100) / 100;
  const own = pairContrast(ink, rim);
  if (own < AVATAR_FEATURE_MIN)
    out.push({ pair: `${AVATAR_FEATURE_INK} on ${AVATAR_FEATURE_RIM} (avatar eyes and mouths on their light rim)`, fg: AVATAR_FEATURE_INK, bg: AVATAR_FEATURE_RIM, ratio: round(own), min: AVATAR_FEATURE_MIN });
  for (const body of AVATAR_BODY_TOKENS) {
    const best = Math.max(pairContrast(ink, colors[body]), pairContrast(rim, colors[body]));
    if (best < AVATAR_FEATURE_MIN)
      out.push({ pair: `${AVATAR_FEATURE_INK} or ${AVATAR_FEATURE_RIM} on ${body} (avatar eyes and mouths)`, fg: AVATAR_FEATURE_INK, or: AVATAR_FEATURE_RIM, bg: body, ratio: round(best), min: AVATAR_FEATURE_MIN });
  }
  return out;
}

/**
 * Contrast of a pair as the checks count it: a translucent colour shows whatever is under it, so its
 * contrast cannot be guaranteed and counts as 1:1 (a failure).
 */
export const pairContrast = (fg: string, bg: string): number => (isOpaqueHex(fg) && isOpaqueHex(bg) ? contrast(fg, bg) : 1);

/** Every failing pair of a theme's colours (empty = all pass). */
export function contrastFailures(colors: ThemeColors, avatar: AvatarTone): ContrastFailure[] {
  const out: ContrastFailure[] = [];
  for (const p of CONTRAST_PAIRS) {
    const ratio = pairContrast(colors[p.fg], colors[p.bg]);
    if (ratio < p.min) out.push({ pair: `${p.fg} on ${p.bg} (${p.why})`, fg: p.fg, bg: p.bg, ratio: Math.round(ratio * 100) / 100, min: p.min });
  }
  out.push(...avatarFeatureFailures(colors));
  // Avatars: initials on every hue. Big avatars carry large bold initials (3:1), small ones 4.5:1.
  if (!isOpaqueHex(colors['avatar-text'])) {
    out.push({ pair: 'avatar-text on avatar circles (translucent)', fg: 'avatar-text', bg: 'avatar-circles', avatar: { size: 'all' }, ratio: 1, min: AA });
    return out;
  }
  for (let hue = 0; hue < 360; hue += 5) {
    const big = contrast(colors['avatar-text'], hslToRgb(hue, avatar.saturation, avatar.lightness));
    if (big < AA_LARGE) out.push({ pair: `avatar-text on avatar hue ${hue}`, fg: 'avatar-text', bg: `avatar-hue-${hue}`, avatar: { size: 'big', hue }, ratio: Math.round(big * 100) / 100, min: AA_LARGE });
    const small = contrast(colors['avatar-text'], hslToRgb(hue, avatar.saturation, avatar.lightnessSmall));
    if (small < AA) out.push({ pair: `avatar-text on small avatar hue ${hue}`, fg: 'avatar-text', bg: `avatar-small-hue-${hue}`, avatar: { size: 'small', hue }, ratio: Math.round(small * 100) / 100, min: AA });
  }
  return out;
}

// ---------------------------------------------------------------- the accent hue rule (S56a, D-322)
/**
 * The accent must differ clearly in hue from danger (End lesson, destructive buttons) and from warning
 * (addendum 4.6): at least this many OKLCH degrees, for the accent and for the pressed pair
 * (accent-strong against danger-strong). The five art-folder palettes are 89° or more apart; Strawberry
 * Milk's source pair was 23° and moves (D-322).
 */
export const ACCENT_HUE_MIN = 50;

export const HUE_PAIRS: ReadonlyArray<{ a: ColorToken; b: ColorToken; why: string }> = [
  { a: 'accent', b: 'danger', why: 'primary buttons apart from destructive ones' },
  { a: 'accent', b: 'warning', why: 'primary buttons apart from warnings' },
  { a: 'accent-strong', b: 'danger-strong', why: 'pressed primary apart from pressed destructive' },
];

export interface HueFailure {
  a: ColorToken;
  b: ColorToken;
  /** Hue distance in degrees (one decimal). */
  degrees: number;
  min: number;
  why: string;
}

/**
 * Every accent pair whose hues are closer than `ACCENT_HUE_MIN` (empty = all apart). Checked for the
 * picture themes (built-ins, tested); the package validator adopts it with the recolour packages (S58a),
 * because a stored v1 example (Snow Day, accent 20° from danger) would otherwise turn invalid (D-322).
 */
export function hueFailures(colors: Pick<ThemeColors, 'accent' | 'accent-strong' | 'danger' | 'danger-strong' | 'warning'>): HueFailure[] {
  const out: HueFailure[] = [];
  for (const p of HUE_PAIRS) {
    const degrees = Math.round(hueDistance(toOklch(colors[p.a as keyof typeof colors]).h, toOklch(colors[p.b as keyof typeof colors]).h) * 10) / 10;
    if (degrees < ACCENT_HUE_MIN) out.push({ a: p.a, b: p.b, degrees, min: ACCENT_HUE_MIN, why: p.why });
  }
  return out;
}

// ---------------------------------------------------------------- the surface texture (S56d, D-328)
/**
 * How much of a card's surface colour lies over the theme's texture tile at Full (the art notes ask for
 * 40 to 50 % texture). `styles/themes/surfaces.css` draws the same number; a test keeps the two equal.
 */
export const TEXTURE_SURFACE_SHARE = 0.55;

/**
 * Every colour pair on `surface` that fails once the surface is a textured card, measured on the tile's
 * least helpful pixel (`texture`: its darkest for dark text): the texture is the one picture under text.
 */
export function textureContrastFailures(colors: ThemeColors, texture: string): ContrastFailure[] {
  const card = blendHex(colors.surface, TEXTURE_SURFACE_SHARE, texture);
  return CONTRAST_PAIRS.filter((p) => p.bg === 'surface').flatMap((p) => {
    const ratio = pairContrast(colors[p.fg], card);
    return ratio < p.min ? [{ pair: `${p.fg} on a textured card (${p.why})`, fg: p.fg, bg: p.bg, ratio: Math.round(ratio * 100) / 100, min: p.min }] : [];
  });
}

/**
 * Every colour pair on the page colour that fails where the pattern tile lies under the text (S57b), measured on the
 * tile's least helpful pixel (`pixel`, its colour; `opacity`, the theme's patternOpacity times the pixel's own alpha).
 */
export function patternContrastFailures(colors: ThemeColors, pixel: string, opacity: number): ContrastFailure[] {
  const page = blendHex(pixel, opacity, colors.bg);
  return CONTRAST_PAIRS.filter((p) => p.bg === 'bg').flatMap((p) => {
    const ratio = pairContrast(colors[p.fg], page);
    return ratio < p.min ? [{ pair: `${p.fg} on the pattern (${p.why})`, fg: p.fg, bg: p.bg, ratio: Math.round(ratio * 100) / 100, min: p.min }] : [];
  });
}

/**
 * The thin line the engine draws round a counter piece at Full: `layers` drop shadows of `radius` px in `token`,
 * on top of each other. Pale art reaches 3:1 on the card with it, and dark art hardly changes.
 * `styles/themes/surfaces.css` draws the same; a test keeps the two equal, and `scripts/pieceContrast.ts`
 * measures the drawn piece.
 */
export const PIECE_OUTLINE = { token: 'border-strong' as const satisfies ColorToken, radius: 0.5, layers: 3 };
/** At least this share of the way round a piece must reach `AA_LARGE` (3:1) on the textured card. */
export const PIECE_OUTLINE_SHARE = 0.9;

// ---------------------------------------------------------------- derived-only tokens (S56a, D-322)
/**
 * Pairs of the derived-only tokens (computed, never listed in a package): the top bar text on `band`,
 * and the celebration banner (`surface`) standing out from the board dimmed by `celebration-scrim`.
 */
export const DERIVED_CONTRAST_PAIRS: ReadonlyArray<{ fg: ColorToken; bg: 'band' | 'celebration-scrim'; min: number; why: string }> = [
  { fg: 'text', bg: 'band', min: AAA, why: 'class name and clock on the top bar (AAA)' },
  { fg: 'text-muted', bg: 'band', min: AA, why: 'subject and date on the top bar' },
  { fg: 'surface', bg: 'celebration-scrim', min: AA_LARGE, why: 'celebration banner on the dimmed board (scrim over bg)' },
];

/** Failures of the derived pairs; the scrim is measured blended over the theme's `bg`. */
export function derivedContrastFailures(colors: ThemeColors, derived: { band: string; 'celebration-scrim': string }): ContrastFailure[] {
  const out: ContrastFailure[] = [];
  for (const p of DERIVED_CONTRAST_PAIRS) {
    let bg = derived[p.bg];
    if (p.bg === 'celebration-scrim') {
      const h = bg.replace('#', '');
      const alpha = h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1;
      bg = blendHex(`#${h.slice(0, 6)}`, alpha, colors.bg);
    }
    const ratio = pairContrast(colors[p.fg], bg);
    if (ratio < p.min) out.push({ pair: `${p.fg} on ${p.bg} (${p.why})`, fg: p.fg, bg: p.bg, ratio: Math.round(ratio * 100) / 100, min: p.min });
  }
  return out;
}
