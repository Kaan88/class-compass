/**
 * Football (S57c, D-333): palette, typography, shape and frame. The 13 colours of the art folder's
 * `football2/tokens.json` and the tokens derived from them (borders, soft fills, levels, counters, art). The
 * accent is the blue of the notes, far from the red End lesson button and from the green of the pitch. Every WCAG
 * pair and the accent hue rule (D-322) are tested. Colour literals live only here.
 */
import type { ThemeOutline } from '../../../shared/themePackage/frame.ts';
import { FONT_PRESETS, SHADOW_PRESETS } from '../../../shared/themePackage/presets.ts';
import type { DerivedOnlyColors } from '../../../shared/themePackage/tokens.ts';
import { baseAvatar, baseIcons, baseShape, baseTypography, themeColors } from '../base.ts';
import type { ThemeAvatar, ThemeIcons, ThemeShape, ThemeTypography } from '../types.ts';

export const colors = themeColors({
  bg: '#eff7e8',
  surface: '#fffef8',
  'surface-2': '#dceed8',
  text: '#173d36',
  'text-muted': '#3f564e',
  // The sage border of the art notes, and the dark line of the mockups' buttons.
  border: '#b5cbb4',
  'border-strong': '#3f564e',
  accent: '#1855a1',
  'accent-strong': '#123d78',
  'accent-soft': '#dce8f7',
  // The dark line of the text: the app's orange ring is under 3:1 on the grass.
  focus: '#173d36',
  success: '#276345',
  'success-soft': '#d9f0df',
  warning: '#855114',
  'warning-soft': '#fff0cd',
  // Also the seam of the lesson card (`outline.trim`).
  'deco-1': '#69b66d',
  'deco-2': '#ffd065',
  'deco-3': '#58c4bc',
  'art-sky': '#d9eef5',
  'art-ground': '#bfe0b4',
  danger: '#a13649',
  'danger-strong': '#7e2a39',
  'danger-soft': '#fbe3e6',
  overlay: '#173d368c',
  // The notes' shadow, rgb(34 76 55 / 14%).
  'shadow-color': '#224c3724',
  'display-banner-text': '#173d36',
  'level-0': '#dceed8',
  'level-3': '#fbe3e6',
  'level-edge-0': '#b5cbb4',
  'level-edge-3': '#a13649',
  'mascot-ink': '#173d36',
});

/** The top bar takes the band picture's own ground, so the picture's fades have nothing to hide. */
export const derivedTokens: Partial<DerivedOnlyColors> = { band: '#fff3cb' };

/** Headings in the friendly face, the rest in the system face, as in the mockups. */
export const typography: ThemeTypography = {
  ...baseTypography,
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
  shadow: SHADOW_PRESETS.soft,
};

export const avatar: ThemeAvatar = { ...baseAvatar, saturation: 50, lightness: 36 };
export const icons: ThemeIcons = { ...baseIcons, strokeWidth: 2.4 };

/** A soft wave on the big boxes, a stitched seam and a daisy on the lesson card only (D-324). */
export const outline: ThemeOutline = {
  radius: 14,
  edge: 'softWave',
  amp: 3,
  ampSmall: 2,
  border: { weight: 1, token: 'border' },
  shadow: 'soft',
  shadowDialog: 'raised',
  trim: { preset: 'stitched', token: 'deco-1', weight: 1.5, opacity: 0.35, offset: 6 },
  trimOn: ['routine'],
  // The flower fills only the outer top corner of its canvas: moved in, so that it stands half behind the card.
  cornerAccent: { boxes: ['routine'], dialogs: [], side: 'right', size: 56, dx: 12, dy: 12 },
};
