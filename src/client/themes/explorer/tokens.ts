/**
 * Explorer: warm map paper, pine green, parchment gold, rust trail markers. Colours of the art folder's
 * `explorer/tokens.json` with the second round's accent, borders and selected fill (brief 4.1, D-331), and
 * the tokens derived from them. Every WCAG pair and the accent hue rule (D-322) are tested. Colour literals
 * live only here.
 */
import { FONT_PRESETS, SHADOW_PRESETS } from '../../../shared/themePackage/presets.ts';
import type { DerivedOnlyColors } from '../../../shared/themePackage/tokens.ts';
import { baseAvatar, baseIcons, baseShape, baseTypography, themeColors } from '../base.ts';
import type { ThemeAvatar, ThemeIcons, ThemeShape, ThemeTypography } from '../types.ts';

export const colors = themeColors({
  bg: '#f4efe3',
  surface: '#fffaf0',
  'surface-2': '#efe4cc',
  border: '#c3b49c',
  'border-strong': '#5b5140',
  'text-muted': '#4f4a3d',
  accent: '#305f4d',
  'accent-strong': '#244a3c',
  'accent-soft': '#ebddab',
  // The dark line of the text: the app's orange ring is under 3:1 on the lower scene (the hills, the trees and the tent).
  focus: '#14182b',
  'icon-accent': '#a8480f',
  'shadow-color': '#51493829',
  'level-0': '#efe4cc',
  'level-edge-0': '#8d7a58',
  'deco-1': '#1f6f5c',
  'deco-2': '#c8642c',
  'deco-3': '#cdbf9f',
  pattern: '#8a6d3b',
  'mascot-body': '#1f6f5c',
  'mascot-belly': '#fffaf0',
  'mascot-accent': '#c8642c',
  'mascot-cheek': '#e2557a',
  'art-sky': '#e3efe9',
  'art-ground': '#e6d6b0',
  'art-light': '#fff3cf',
});

/** The top bar has the ground colour of the band picture, so the picture fades into it without an edge. */
export const derivedTokens: Partial<DerivedOnlyColors> = { band: '#f9f1e1' };

export const typography: ThemeTypography = {
  ...baseTypography,
  display: FONT_PRESETS.friendly,
  weightHeading: 700,
  weightDisplay: 700,
  trackingDisplay: '0.01em',
};

export const shape: ThemeShape = {
  ...baseShape,
  radius: '0.6875rem',
  radiusSm: '0.5625rem',
  radiusStudent: '0.6875rem',
  radiusButton: '0.5625rem',
  borderWidth: '1px',
  borderWidthStrong: '2px',
  shadow: SHADOW_PRESETS.soft,
};

export const avatar: ThemeAvatar = { ...baseAvatar, saturation: 50, lightness: 36 };
export const icons: ThemeIcons = { ...baseIcons, strokeWidth: 2.4 };
