/**
 * Arena: the palette of a hidden skeleton (S56g, D-321). The 13 colours of the art folder's
 * `arena2/tokens.json` and the tokens derived from them (borders, soft fills, levels, counters, art).
 * Every WCAG pair and the accent hue rule (D-322) are tested. Colour literals live only here.
 */
import { FONT_PRESETS } from '../../../shared/themePackage/presets.ts';
import { baseAvatar, baseIcons, baseShape, baseTypography, themeColors } from '../base.ts';
import type { ThemeAvatar, ThemeIcons, ThemeShape, ThemeTypography } from '../types.ts';

export const colors = themeColors({
  bg: '#edf1ff',
  surface: '#fffcf5',
  'surface-2': '#dfe7ff',
  text: '#182440',
  'text-muted': '#43516f',
  border: '#c5cce2',
  'border-strong': '#5d6b93',
  accent: '#3045b8',
  'accent-strong': '#25358d',
  'accent-soft': '#dde3fb',
  success: '#176346',
  'success-soft': '#d8f0e4',
  warning: '#805015',
  'warning-soft': '#fff0d2',
  'deco-1': '#7950ce',
  'deco-2': '#ff842f',
  'deco-3': '#ffce46',
  'art-sky': '#dfe7ff',
  'art-ground': '#ffe0b8',
  danger: '#a13649',
  'danger-strong': '#7e2a39',
  'danger-soft': '#fbe3e6',
  overlay: '#1824408c',
  'shadow-color': '#18244024',
  'display-banner-text': '#182440',
  'level-0': '#dfe7ff',
  'level-3': '#fbe3e6',
  'level-edge-0': '#c5cce2',
  'level-edge-3': '#a13649',
  'mascot-ink': '#182440',
});

/** The plain part of the art folder's top band (D-322: a built-in may set the derived token). */
export const derivedTokens = { band: '#fff3db' };

export const typography: ThemeTypography = {
  ...baseTypography,
  body: FONT_PRESETS.clean,
  display: FONT_PRESETS.clean,
  weightHeading: 750,
  weightDisplay: 750,
};

export const shape: ThemeShape = {
  ...baseShape,
  radius: '1rem',
  radiusSm: '0.625rem',
  radiusStudent: '0.625rem',
  radiusButton: '0.625rem',
  borderWidth: '1px',
  borderWidthStrong: '2px',
};

export const avatar: ThemeAvatar = { ...baseAvatar, saturation: 50, lightness: 36 };
export const icons: ThemeIcons = { ...baseIcons, strokeWidth: 2.4 };
