/**
 * Deep Sea (S57b, D-332): palette, typography, shape and frame. The 13 colours of the art folder's
 * `deepsea/tokens.json` and the tokens derived from them (borders, soft fills, levels, counters, art), with the
 * blue-green accent of the second art round: the first palette's coral read as the red End lesson button, so
 * coral stays inside the pictures. Every WCAG pair and the accent hue rule (D-322) are tested. Colour literals
 * live only here.
 */
import type { ThemeOutline } from '../../../shared/themePackage/frame.ts';
import { FONT_PRESETS, SHADOW_PRESETS } from '../../../shared/themePackage/presets.ts';
import type { DerivedOnlyColors } from '../../../shared/themePackage/tokens.ts';
import { baseAvatar, baseIcons, baseShape, baseTypography, themeColors } from '../base.ts';
import type { ThemeAvatar, ThemeIcons, ThemeShape, ThemeTypography } from '../types.ts';

export const colors = themeColors({
  bg: '#eaf6f8',
  surface: '#fafdfd',
  'surface-2': '#d8ecef',
  text: '#123440',
  'text-muted': '#405f6a',
  // The mist border of the art notes, and the dark line of the mockups' buttons.
  border: '#bbd5d7',
  'border-strong': '#405f6a',
  accent: '#14647b',
  'accent-strong': '#0e4b5d',
  'accent-soft': '#d3eaf0',
  // The dark line of the text: the app's orange ring is under 3:1 on most of the reef.
  focus: '#123440',
  success: '#23664e',
  'success-soft': '#dbf0e6',
  warning: '#80571b',
  'warning-soft': '#fcf0d3',
  'deco-1': '#7dcbc9',
  'deco-2': '#ffa58a',
  'deco-3': '#e9c876',
  'art-sky': '#d3eef2',
  'art-ground': '#f0dfb5',
  danger: '#a13649',
  'danger-strong': '#7e2a39',
  'danger-soft': '#fbe3e6',
  overlay: '#1234408c',
  'shadow-color': '#244b5429',
  'display-banner-text': '#123440',
  'level-0': '#d8ecef',
  'level-3': '#fbe3e6',
  // Also the line inside the big boxes (`outline.trim`).
  'level-edge-0': '#4a9ea5',
  'level-edge-3': '#a13649',
  'mascot-ink': '#123440',
});

/** The top bar takes the band picture's own ground, so the picture's fades have nothing to hide. */
export const derivedTokens: Partial<DerivedOnlyColors> = { band: '#e3f3f2' };

export const typography: ThemeTypography = {
  ...baseTypography,
  body: FONT_PRESETS.rounded,
  display: FONT_PRESETS.rounded,
  weightHeading: 650,
  weightDisplay: 650,
};

export const shape: ThemeShape = {
  ...baseShape,
  radius: '1.1875rem',
  radiusSm: '0.75rem',
  radiusStudent: '1.1875rem',
  radiusButton: '999px',
  borderWidth: '1px',
  borderWidthStrong: '2px',
  shadow: SHADOW_PRESETS.cushion,
  shadowRaised: SHADOW_PRESETS.floating,
};

export const avatar: ThemeAvatar = { ...baseAvatar, saturation: 50, lightness: 36 };
export const icons: ThemeIcons = { ...baseIcons, strokeWidth: 2.4 };

/** Soft waves and a thin line on the four big boxes of the board, a shell behind the timer's corner (D-324). */
export const outline: ThemeOutline = {
  radius: 19,
  edge: 'softWave',
  amp: 5,
  ampSmall: 2,
  border: { weight: 1, token: 'border' },
  shadow: 'cushion',
  shadowDialog: 'floating',
  trim: { preset: 'solid', token: 'level-edge-0', weight: 1.5, opacity: 0.55, offset: 6 },
  // The fourth box is the Class Points line the class reads, not the give screen.
  trimOn: ['routine', 'core.timer', 'counters', 'classPointsBoard'],
  cornerAccent: { boxes: ['core.timer'], dialogs: [], side: 'right', size: 44, dx: 0, dy: 0 },
};
