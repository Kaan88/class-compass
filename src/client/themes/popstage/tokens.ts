/**
 * Pop Stage: the palette of a hidden skeleton (S56g, D-321). The 13 colours of the art folder's
 * `popstage2/tokens.json` and the tokens derived from them (borders, soft fills, levels, counters, art).
 * Every WCAG pair and the accent hue rule (D-322) are tested. Colour literals live only here.
 */
import { FONT_PRESETS } from '../../../shared/themePackage/presets.ts';
import { baseAvatar, baseIcons, baseShape, baseTypography, themeColors } from '../base.ts';
import type { ThemeAvatar, ThemeIcons, ThemeShape, ThemeTypography } from '../types.ts';

export const colors = themeColors({
  bg: '#fbf5ef',
  surface: '#fffcf7',
  'surface-2': '#ede8fa',
  text: '#271e3b',
  'text-muted': '#594c68',
  border: '#d1c6d3',
  'border-strong': '#7b6a8c',
  accent: '#5044a4',
  'accent-strong': '#37307a',
  'accent-soft': '#e6e1f8',
  success: '#14675c',
  'success-soft': '#d6f1ea',
  warning: '#805311',
  'warning-soft': '#fff0d4',
  'deco-1': '#c1b4d1',
  'deco-2': '#73d7c5',
  'deco-3': '#ffc46c',
  'art-sky': '#ede8fa',
  'art-ground': '#f6dcc8',
  danger: '#a13649',
  'danger-strong': '#7e2a39',
  'danger-soft': '#fbe3e6',
  overlay: '#271e3b8c',
  'shadow-color': '#271e3b24',
  'display-banner-text': '#271e3b',
  'level-0': '#ede8fa',
  'level-3': '#fbe3e6',
  'level-edge-0': '#d1c6d3',
  'level-edge-3': '#a13649',
  'mascot-ink': '#271e3b',
});

/** The plain part of the art folder's top band (D-322: a built-in may set the derived token). */
export const derivedTokens = { band: '#fff3df' };

export const typography: ThemeTypography = {
  ...baseTypography,
  body: FONT_PRESETS.rounded,
  display: FONT_PRESETS.rounded,
  weightHeading: 700,
  weightDisplay: 700,
};

export const shape: ThemeShape = {
  ...baseShape,
  radius: '1.125rem',
  radiusSm: '0.75rem',
  radiusStudent: '0.6875rem',
  radiusButton: '0.75rem',
  borderWidth: '1px',
  borderWidthStrong: '2px',
};

export const avatar: ThemeAvatar = { ...baseAvatar, saturation: 50, lightness: 36 };
export const icons: ThemeIcons = { ...baseIcons, strokeWidth: 2.4 };
