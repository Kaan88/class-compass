/**
 * Deep Sea: the palette of a hidden skeleton (S56g, D-321). The 13 colours of the art folder's
 * `deepsea/tokens.json` and the tokens derived from them (borders, soft fills, levels, counters, art).
 * The accent is the blue-green of the second art round (brief 4.1), not the coral of the art folder's first palette.
 * Every WCAG pair and the accent hue rule (D-322) are tested. Colour literals live only here.
 */
import { FONT_PRESETS } from '../../../shared/themePackage/presets.ts';
import { baseAvatar, baseIcons, baseShape, baseTypography, themeColors } from '../base.ts';
import type { ThemeAvatar, ThemeIcons, ThemeShape, ThemeTypography } from '../types.ts';

export const colors = themeColors({
  bg: '#eaf6f8',
  surface: '#fafdfd',
  'surface-2': '#d8ecef',
  text: '#123440',
  'text-muted': '#405f6a',
  border: '#b5d5da',
  'border-strong': '#4d7581',
  accent: '#14647b',
  'accent-strong': '#0e4b5d',
  'accent-soft': '#d3eaf0',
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
  'shadow-color': '#12344024',
  'display-banner-text': '#123440',
  'level-0': '#d8ecef',
  'level-3': '#fbe3e6',
  'level-edge-0': '#b5d5da',
  'level-edge-3': '#a13649',
  'mascot-ink': '#123440',
});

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
};

export const avatar: ThemeAvatar = { ...baseAvatar, saturation: 50, lightness: 36 };
export const icons: ThemeIcons = { ...baseIcons, strokeWidth: 2.4 };
