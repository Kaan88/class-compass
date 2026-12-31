/**
 * WCAG 2.x contrast maths and the colour pairs every theme must pass (UX-6, THM-3; SX). Used by the
 * theme contrast unit test and, since S14g (D-158), by the theme package validator (server, admin
 * preview, MCP); pure functions, no DOM. `client/themes/contrast.ts` re-exports it.
 */
import type { ColorToken, DerivedOnlyColors, ThemeColors } from './tokens.ts';
import { AVATAR_COLOURS, SKIN_TONES } from '../avatars.ts';
import { blendHex, colorDistance, hueDistance, toOklch } from './oklch.ts';
import { TEXTURE_SURFACE_SHARE } from './recolour.ts';
import { AA, contrast, isOpaqueHex, pairContrast, type Rgb } from './wcag.ts';

export { blendHex, hueDistance, oklchToHex, toOklch, type Oklch } from './oklch.ts';
export { AA, contrast, isOpaqueHex, luminance, pairContrast, parseHex } from './wcag.ts';
export { TEXTURE_SURFACE_SHARE };

/** Avatar circles: hue from the student id, saturation/lightness from the theme (CRD-1). */
export interface AvatarTone {
  saturation: number;
  lightness: number;
  /** Small avatars carry small initials (not large text), so they need 4.5:1: darker. */
  lightnessSmall: number;
}

export function hslToRgb(h: number, s: number, l: number): Rgb {
  const S = s / 100;
  const L = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = S * Math.min(L, 1 - L);
  const f = (n: number) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)) as Rgb;
}

/** WCAG levels: normal text AA 4.5, large text / UI parts AA 3, normal text AAA 7. */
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

/** Every failing pair of a theme's colours (empty = all pass). */
export function contrastFailures(colors: ThemeColors, avatar: AvatarTone, token?: ColorToken): ContrastFailure[] {
  const out: ContrastFailure[] = [];
  for (const p of CONTRAST_PAIRS) {
    if (token && p.fg !== token && p.bg !== token && !(token === 'surface' && p.bg === 'scene-scrim')) continue;
    const ratio = pairContrast(colors[p.fg], colors[p.bg]);
    if (ratio < p.min) out.push({ pair: `${p.fg} on ${p.bg} (${p.why})`, fg: p.fg, bg: p.bg, ratio: Math.round(ratio * 100) / 100, min: p.min });
  }
  if (!token || token === AVATAR_FEATURE_INK || token === AVATAR_FEATURE_RIM || AVATAR_BODY_TOKENS.includes(token)) {
    out.push(...avatarFeatureFailures(colors));
  }
  if (token && token !== 'avatar-text') return out;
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
/**
 * Below this chroma a colour is grey to the eye and its hue is chance (S58a; `#505052` against `#525050` measures
 * far apart). A pair with such a colour is judged by its tint instead: the other colour must be at least
 * `ACCENT_TINT_MIN` away in OKLab without the lightness. So a grey is apart from a clear red or amber, two greys
 * never are, however light or dark. The six themes' accents, dangers and warnings have a chroma of 0.05 or more.
 */
export const GREY_CHROMA = 0.03;
export const ACCENT_TINT_MIN = 0.06;

export const HUE_PAIRS: ReadonlyArray<{ a: ColorToken; b: ColorToken; why: string }> = [
  { a: 'accent', b: 'danger', why: 'primary buttons apart from destructive ones' },
  { a: 'accent', b: 'warning', why: 'primary buttons apart from warnings' },
  { a: 'accent-strong', b: 'danger-strong', why: 'pressed primary apart from pressed destructive' },
];

export interface HueFailure {
  a: ColorToken;
  b: ColorToken;
  /** Hue distance in degrees (one decimal); says nothing when `grey`. */
  degrees: number;
  /** One of the two is grey and the other hardly has a colour either: judged by `ACCENT_TINT_MIN`. */
  grey: boolean;
  min: number;
  why: string;
}

/**
 * Every accent pair whose hues are closer than `ACCENT_HUE_MIN`, or that is as good as grey (empty = all apart). Checked for the
 * built-in themes (tested) and, in the package validator, for imported ones (S58a, D-322).
 */
export function hueFailures(colors: Pick<ThemeColors, 'accent' | 'accent-strong' | 'danger' | 'danger-strong' | 'warning'>): HueFailure[] {
  const out: HueFailure[] = [];
  for (const p of HUE_PAIRS) {
    const [a, b] = [colors[p.a as keyof typeof colors], colors[p.b as keyof typeof colors]];
    const [x, y] = [toOklch(a), toOklch(b)];
    const grey = Math.min(x.c, y.c) < GREY_CHROMA;
    const degrees = Math.round(hueDistance(x.h, y.h) * 10) / 10;
    if (grey ? colorDistance(a, b).tint < ACCENT_TINT_MIN : degrees < ACCENT_HUE_MIN) out.push({ a: p.a, b: p.b, degrees, grey, min: ACCENT_HUE_MIN, why: p.why });
  }
  return out;
}

// ---------------------------------------------------------------- the surface texture (S56d, D-328)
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
export const ACCENT_STRONG_CONTRAST =
  { fg: 'accent-strong-text', bg: 'accent-strong', min: AA, why: 'pressed primary buttons and hall board text' } as const;

/**
 * Pairs of the derived-only tokens (computed, never listed in a package): the top bar text on `band`,
 * and the celebration banner (`surface`) standing out from the board dimmed by `celebration-scrim`.
 */
export const DERIVED_CONTRAST_PAIRS: ReadonlyArray<{ fg: ColorToken | 'accent-strong-text'; bg: 'band' | 'celebration-scrim' | 'accent-strong'; min: number; why: string }> = [
  ACCENT_STRONG_CONTRAST,
  { fg: 'text', bg: 'band', min: AAA, why: 'class name and clock on the top bar (AAA)' },
  { fg: 'text-muted', bg: 'band', min: AA, why: 'quiet text on the top bar' },
  { fg: 'accent-strong', bg: 'band', min: AA, why: 'subject on the top bar' },
  { fg: 'surface', bg: 'celebration-scrim', min: AA_LARGE, why: 'celebration banner on the dimmed board (scrim over bg)' },
];

/**
 * Failures of the derived pairs; the scrim is measured blended over the theme's `bg`. `bannerBorder` (recolour
 * packages, S58a): the banner also stands out when its `border-strong` border does (`.cc-celebration__message`
 * always draws one). The scrim is a dark shade, so dark cards never reach 3:1 on it; their light border does.
 */
export function derivedContrastFailures(colors: ThemeColors, derived: DerivedOnlyColors, bannerBorder = false): ContrastFailure[] {
  const out: ContrastFailure[] = [];
  for (const p of DERIVED_CONTRAST_PAIRS) {
    let bg = p.bg === 'accent-strong' ? colors['accent-strong'] : derived[p.bg];
    if (p.bg === 'celebration-scrim') {
      const h = bg.replace('#', '');
      const alpha = h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1;
      bg = blendHex(`#${h.slice(0, 6)}`, alpha, colors.bg);
    }
    const or = bannerBorder && p.bg === 'celebration-scrim' ? ('border-strong' as const) : undefined;
    const fg = p.fg === 'accent-strong-text' ? derived[p.fg] : colors[p.fg];
    const ratio = Math.max(pairContrast(fg, bg), or ? pairContrast(colors[or], bg) : 0);
    if (ratio < p.min) out.push({ pair: `${p.fg}${or ? ` or ${or}` : ''} on ${p.bg} (${p.why})`, fg: p.fg, ...(or ? { or } : {}), bg: p.bg, ratio: Math.round(ratio * 100) / 100, min: p.min });
  }
  return out;
}
