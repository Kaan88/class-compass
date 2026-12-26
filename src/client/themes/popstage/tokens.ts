/**
 * Pop Stage (S57e, D-335): palette, typography, shape and frame. The 13 colours of the art folder's
 * `popstage2/tokens.json` and the tokens derived from them (borders, soft fills, levels, counters, art).
 * Every WCAG pair and the accent hue rule (D-322) are tested. Colour literals live only here.
 */
import type { ThemeOutline } from '../../../shared/themePackage/frame.ts';
import { FONT_PRESETS, SHADOW_PRESETS } from '../../../shared/themePackage/presets.ts';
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
  // The dark plum of the text: the app's orange ring is lost on the lights and the stage floor.
  focus: '#271e3b',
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
  // The notes' shadow, rgb(52 36 78 / 15%).
  'shadow-color': '#34244e26',
  'display-banner-text': '#271e3b',
  'level-0': '#ede8fa',
  'level-3': '#fbe3e6',
  'level-edge-0': '#d1c6d3',
  'level-edge-3': '#a13649',
  'mascot-ink': '#271e3b',
});

/** The top bar takes the band picture's own ground, so the picture's fades have nothing to hide. */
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
  shadow: SHADOW_PRESETS.cushion,
  shadowRaised: SHADOW_PRESETS.floating,
};

export const avatar: ThemeAvatar = { ...baseAvatar, saturation: 50, lightness: 36 };
export const icons: ThemeIcons = { ...baseIcons, strokeWidth: 2.4 };

/** Plain straight cards; a thin line inside the timer only, and a glint at the top right corner of the lesson card (D-324). */
export const outline: ThemeOutline = {
  radius: 18,
  edge: 'straight',
  amp: 0,
  ampSmall: 0,
  border: { weight: 1, token: 'border' },
  shadow: 'cushion',
  shadowDialog: 'floating',
  trim: { preset: 'solid', token: 'deco-1', weight: 1.5, opacity: 0.55, offset: 5 },
  trimOn: ['core.timer'],
  // 5 px up, so that the gold star clears the card's corner.
  cornerAccent: { boxes: ['routine'], dialogs: [], side: 'right', size: 46, dx: 0, dy: -5 },
};
