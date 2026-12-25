/**
 * Strawberry Milk: the palette of a hidden skeleton (S56g, D-321), the teacher's own theme package with
 * the accent and danger pair of D-322 (candidate D, a proposal the owner has not confirmed yet): the
 * source's raspberry was too close in hue to danger. Tokens not listed here equal the shared base, as in
 * the source. Every WCAG pair and the accent hue rule are tested. Colour literals live only here.
 */
import { FONT_PRESETS, SHADOW_PRESETS } from '../../../shared/themePackage/presets.ts';
import { baseAvatar, baseIcons, baseShape, baseTypography, themeColors } from '../base.ts';
import type { ThemeAvatar, ThemeIcons, ThemeShape, ThemeTypography } from '../types.ts';

export const colors = themeColors({
  bg: '#fff0f6',
  surface: '#ffffff',
  'surface-2': '#fce4ef',
  text: '#3a1f3c',
  'text-muted': '#6d3b63',
  border: '#f3c7dd',
  'border-strong': '#a35c8d',
  accent: '#b52488',
  'accent-strong': '#911c6d',
  'accent-soft': '#ffdfef',
  focus: '#0f7a6b',
  danger: '#ab3516',
  'danger-strong': '#892407',
  overlay: '#3a1f3c8c',
  'shadow-color': '#3a1f3c24',
  'scene-scrim': '#fff7fb',
  'display-banner-text': '#3a1f3c',
  'level-0': '#f7e6ee',
  'level-edge-0': '#f3c7dd',
  'level-edge-3': '#ab3516',
  'segment-off': '#f7e6ee',
  'icon-accent': '#8e4a86',
  'deco-1': '#ffb3d1',
  'deco-2': '#ffd166',
  'deco-3': '#b39ddb',
  pattern: '#d6689b',
  'mascot-body': '#f2a7c3',
  'mascot-belly': '#fff0f6',
  'mascot-ink': '#3a1f3c',
  'mascot-cheek': '#f0709b',
  'art-sky': '#ffe3f0',
  'art-ground': '#c9f0dd',
});

/** The plain part of the art folder's top band (D-322: a built-in may set the derived token). */
export const derivedTokens = { band: '#fff0f6' };

export const typography: ThemeTypography = {
  ...baseTypography,
  body: FONT_PRESETS.friendly,
  display: FONT_PRESETS.rounded,
  trackingDisplay: '-0.005em',
};

export const shape: ThemeShape = {
  ...baseShape,
  radius: '1.4rem',
  radiusSm: '0.9rem',
  radiusStudent: '0.9rem',
  radiusButton: '0.9rem',
  shadow: SHADOW_PRESETS.cushion,
  shadowRaised: SHADOW_PRESETS.floating,
};

export const avatar: ThemeAvatar = baseAvatar;
export const icons: ThemeIcons = baseIcons;
