/**
 * Football: the palette of a hidden skeleton (S56g, D-321). The 13 colours of the art folder's
 * `football2/tokens.json` and the tokens derived from them (borders, soft fills, levels, counters, art).
 * Every WCAG pair and the accent hue rule (D-322) are tested. Colour literals live only here.
 */
import { FONT_PRESETS } from '../../../shared/themePackage/presets.ts';
import { baseAvatar, baseIcons, baseShape, baseTypography, themeColors } from '../base.ts';
import type { ThemeAvatar, ThemeIcons, ThemeShape, ThemeTypography } from '../types.ts';

export const colors = themeColors({
  bg: '#eff7e8',
  surface: '#fffef8',
  'surface-2': '#dceed8',
  text: '#173d36',
  'text-muted': '#3f564e',
  border: '#b5cbb4',
  'border-strong': '#557a63',
  accent: '#1855a1',
  'accent-strong': '#123d78',
  'accent-soft': '#dce8f7',
  success: '#276345',
  'success-soft': '#d9f0df',
  warning: '#855114',
  'warning-soft': '#fff0cd',
  'deco-1': '#69b66d',
  'deco-2': '#ffd065',
  'deco-3': '#58c4bc',
  'art-sky': '#d9eef5',
  'art-ground': '#bfe0b4',
  danger: '#a13649',
  'danger-strong': '#7e2a39',
  'danger-soft': '#fbe3e6',
  overlay: '#173d368c',
  'shadow-color': '#173d3624',
  'display-banner-text': '#173d36',
  'level-0': '#dceed8',
  'level-3': '#fbe3e6',
  'level-edge-0': '#b5cbb4',
  'level-edge-3': '#a13649',
  'mascot-ink': '#173d36',
});

/** The plain part of the art folder's top band (D-322: a built-in may set the derived token). */
export const derivedTokens = { band: '#fff3cb' };

export const typography: ThemeTypography = {
  ...baseTypography,
  body: FONT_PRESETS.friendly,
  display: FONT_PRESETS.friendly,
  weightHeading: 650,
  weightDisplay: 650,
};

export const shape: ThemeShape = {
  ...baseShape,
  radius: '0.875rem',
  radiusSm: '0.6875rem',
  radiusStudent: '0.875rem',
  radiusButton: '0.6875rem',
  borderWidth: '1px',
  borderWidthStrong: '2px',
};

export const avatar: ThemeAvatar = { ...baseAvatar, saturation: 50, lightness: 36 };
export const icons: ThemeIcons = { ...baseIcons, strokeWidth: 2.4 };
