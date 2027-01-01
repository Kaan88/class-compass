/**
 * Arena (S57d, D-334): palette, typography, shape and frame. The 13 colours of the art folder's
 * `arena2/tokens.json` and the tokens derived from them (borders, soft fills, levels, counters, art).
 * Every WCAG pair and the accent hue rule (D-322) are tested. Colour literals live only here.
 */
import type { ThemeOutline } from '../../../shared/themePackage/frame.ts';
import { FONT_PRESETS, SHADOW_PRESETS } from '../../../shared/themePackage/presets.ts';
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
  // The dark line of the text: the app's orange ring is lost on the court's padding.
  focus: '#182440',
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
  'shadow-color': '#18244029',
  'display-banner-text': '#182440',
  'level-0': '#dfe7ff',
  'level-3': '#fbe3e6',
  'level-edge-0': '#c5cce2',
  'level-edge-3': '#a13649',
  'mascot-ink': '#182440',
});

/** The top bar takes the band picture's own ground, so the picture's fades have nothing to hide. */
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
  shadow: SHADOW_PRESETS.soft,
  shadowRaised: SHADOW_PRESETS.raised,
};

export const avatar: ThemeAvatar = { ...baseAvatar, saturation: 50, lightness: 36 };
export const icons: ThemeIcons = { ...baseIcons, strokeWidth: 2.4 };

/** Dashed court lines on the routine, clear of the shallow Class Points strip and the timer's bumper beside the counters (D-374). */
export const outline: ThemeOutline = {
  radius: 16,
  edge: 'straight',
  amp: 0,
  ampSmall: 0,
  border: { weight: 1, token: 'border' },
  shadow: 'soft',
  shadowDialog: 'raised',
  trim: { preset: 'dashed', token: 'deco-1', weight: 1.5, opacity: 0.35, offset: 6 },
  trimOn: ['routine'],
  cornerAccent: { boxes: ['core.timer'], dialogs: [], side: 'right', size: 47, dx: 2, dy: 0 },
};
