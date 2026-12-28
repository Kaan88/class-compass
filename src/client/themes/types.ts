/**
 * Theme definition (SX, D-070; THM-1..5). A theme is ONE TypeScript object (`src/client/themes/<key>/`)
 * that fills every slot below. Components never branch on the theme key: they use semantic CSS tokens
 * (`var(--cc-*)`, generated from `colors`, `typography`, `shape`, `icons`) and theme slots through
 * `useTheme()` / `<Mascot>` / `<ThemeIllustration>` / `<ThemeBackdrop>` (`src/client/themes/index.tsx`).
 * Meanings (icons, labels, positions, controls) are identical in every theme (THM-3): a theme only
 * changes how things look and sound, never what they mean.
 */
import type { ComponentType } from 'react';
import type { MessageKey } from '../../shared/i18n/index.ts';
import type { ThemeKey } from '../../shared/themes.ts';
import type { AmbientSpec, ResolvedFrame, SceneAnchor, SceneFit, SceneSmallScreens, ThemeSetsSpec } from '../../shared/themePackage/engine.ts';
import type { Animation } from '../../shared/themePackage/motion.ts';
import type { ThemePackageSounds } from '../../shared/themePackage/schema.ts';
import type { ThemeOutline } from '../../shared/themePackage/frame.ts';
import type { DecoLevel, ThemePictures } from '../../shared/themePackage/slots.ts';
import type { DerivedOnlyColors } from '../../shared/themePackage/tokens.ts';
import type { MascotPictures } from './mascots/index.tsx';
import { SOUND_EVENTS, type ColorToken, type IllustrationName, type MascotPose, type MotionName, type SoundEvent, type ThemeColors, type ThemeSoundPack } from '../../shared/themePackage/tokens.ts';

/*
 * The theme vocabulary (colour tokens, poses, illustrations, motions, sound events and notes) lives in
 * `src/shared/themePackage/tokens.ts` since S14g (D-158), so the theme package validator on the server
 * uses the same lists. It is re-exported here for every existing import.
 */
export {
  COLOR_TOKENS,
  ILLUSTRATIONS,
  MASCOT_POSES,
  MOTIONS,
  SOUND_EVENTS,
  type ColorToken,
  type IllustrationName,
  type MascotPose,
  type MotionName,
  type SoundEvent,
  type SoundSpec,
  type ThemeColors,
  type ThemeSoundPack,
  type ToneNote,
} from '../../shared/themePackage/tokens.ts';
export type { Animation } from '../../shared/themePackage/motion.ts';
export type { DecoLevel, ThemePictures } from '../../shared/themePackage/slots.ts';
export type { ThemeOutline } from '../../shared/themePackage/frame.ts';

/** @deprecated name kept for older call sites: a sound is named by its event. */
export type SoundName = SoundEvent;
export const SOUNDS = SOUND_EVENTS;

export interface ThemeTypography {
  /** Font stack for body text (system fonts only: nothing is downloaded, CSP font-src 'self'). */
  body: string;
  /** Font stack for headings and big classroom text. */
  display: string;
  weightBody: number;
  weightStrong: number;
  weightHeading: number;
  weightDisplay: number;
  /** CSS letter-spacing values. */
  trackingBody: string;
  trackingDisplay: string;
}

export interface ThemeShape {
  radius: string;
  radiusSm: string;
  borderWidth: string;
  borderWidthStrong: string;
  /** Elevation of cards and toasts (uses var(--cc-shadow-color)). */
  shadow: string;
  /** Elevation of dialogs and overlays. */
  shadowRaised: string;
  /**
   * S56a (D-322): radius of buttons (`999px` is a pill) and of the plain student cards, emitted as
   * `--cc-radius-button` and `--cc-radius-student`. Left out: the button radius is `radiusSm` and the
   * student card radius `radius` (what every v1 theme draws).
   */
  radiusButton?: string;
  radiusStudent?: string;
}

/** Avatar circles: hue from the student id, saturation/lightness from the theme (CRD-1). */
export interface ThemeAvatar {
  saturation: number;
  lightness: number;
  /** Small avatars carry small initials (not large text), so they need 4.5:1: darker. */
  lightnessSmall: number;
}

export interface ThemeIcons {
  strokeWidth: number;
  linecap: 'round' | 'square' | 'butt';
  linejoin: 'round' | 'miter' | 'bevel';
}

export interface MotionSpec {
  full: Animation;
  /** Used under `prefers-reduced-motion`: opacity only, no movement. */
  reduced: Animation;
}

/** Full-screen celebration (S13b): firework colours are theme colour tokens, never raw colours in components. */
export interface ThemeCelebration {
  colors: readonly ColorToken[];
}

export interface MascotProps {
  pose: MascotPose;
}

/** Names of an imported theme (S14g, D-158): its own text in both languages instead of i18n keys. */
export interface ThemeLabels {
  name: { en: string; tr: string };
  description: { en: string; tr: string };
  mascot: { en: string; tr: string };
}

/** One layer of a theme scene (S17a): art in its own coordinate box, placed by fit and anchor. */
export interface ThemeSceneLayer {
  /** SVG content (no <svg> wrapper) in the `viewBox`, coloured only with var(--cc-*) tokens. */
  Art: ComponentType;
  viewBox: string;
  fit: SceneFit;
  anchor: SceneAnchor;
  maxHeightVh?: number;
}

/**
 * One point of a scene edge, in pixels of the 1920×879 scene picture. An x that depends on the screen is a list of
 * `[shift, x]` stops, in rising order: `shift` is how much of the picture the screen cuts off on each side (0 at the
 * picture's own ratio, 179 at 16:9, 374 at 4:3), and between two stops x moves evenly.
 */
export type SceneEdgePoint = readonly [x: number | readonly (readonly [shift: number, x: number])[], y: number];
/**
 * The inner outline of the scene's left and right part, from the top of the picture to its bottom. Each part is the
 * same picture again, held at its side of the screen and cut along this line; the middle shows between them. The cut
 * is sharp, so it follows the outline of an object in front, or lies where both sides look alike.
 */
export interface SceneEdges {
  left: readonly SceneEdgePoint[];
  right: readonly SceneEdgePoint[];
}

export interface ThemeScene {
  /** Back to front. */
  layers: readonly ThemeSceneLayer[];
  opacity: number;
  smallScreens: SceneSmallScreens;
}

export interface ThemeDefinition {
  /** A built-in key (`THEME_KEYS`) or the slug of an imported theme package. */
  key: ThemeKey;
  /** `theme.<key>` */
  labelKey: MessageKey;
  /** One-line description shown in the theme picker. */
  descriptionKey: MessageKey;
  /** Name of the mascot (i18n), used as the accessible name where the mascot is labelled. */
  mascotNameKey: MessageKey;
  colors: ThemeColors;
  typography: ThemeTypography;
  shape: ThemeShape;
  avatar: ThemeAvatar;
  icons: ThemeIcons;
  /** Opacity of the corner decoration and of the background pattern. */
  decoOpacity: number;
  patternOpacity: number;
  /**
   * The mascot as content for a 100×100 SVG box (no <svg> wrapper): the theme's pictures (an SVG
   * `<image>`) or, for a package with its own mascot art, SVG coloured only with var(--cc-*) tokens.
   */
  Mascot: ComponentType<MascotProps>;
  /**
   * Set when `Mascot` is a picture (S52, D-305): `<Mascot>` then draws a plain `<img>` of the pose in
   * HTML contexts. Unset for SVG mascot art, which `<Mascot>` draws inside an <svg>.
   */
  mascotPictures?: MascotPictures;
  /** Corner decoration, 100×100 box. */
  Decoration: ComponentType;
  /** Repeating background tile (`<pattern>` content) and its size in px. */
  Pattern: ComponentType;
  patternSize: number;
  /** Illustrations, each in a 200×140 box. */
  illustrations: Record<IllustrationName, ComponentType>;
  motion: Record<MotionName, MotionSpec>;
  /** The sound pack; null keeps the theme silent (the visual signal is always there). */
  sounds: ThemeSoundPack | null;
  /** The `makeSoundPack` parameters the pack was made from (S14g: exported into theme packages). */
  soundParams?: ThemePackageSounds | null;
  celebration: ThemeCelebration;
  /**
   * S17a (D-166), all optional: a viewport-scale scene behind the app, app-drawn frames around cards,
   * a silent ambient animation and the built-in sets the theme picks. Rendered by `ThemeScene`,
   * `ThemeAmbient` (`themes/Scene.tsx`, `themes/Ambient.tsx`) and `FrameOverlay` (`ui/Frame.tsx`);
   * components never read them to branch on a theme.
   */
  scene?: ThemeScene;
  frame?: ResolvedFrame;
  ambient?: AmbientSpec;
  sets?: ThemeSetsSpec;
  /**
   * Theming 2 (S56a, D-320). A definition WITH `pictures` is a picture theme: the v2 engine draws its
   * slots at its decoration `level` (lowered by the class's Simple look, D-323) and frames its big boxes
   * with `outline` (S56b). A definition WITHOUT `pictures` (every v1 theme and every package until S58a)
   * draws exactly as before: `useDecoLevel()` reports `calm` for it, so no new slot draws, and the v1
   * `frame` keeps its meaning until S58a deletes it. An empty slot is plain, never another theme's art.
   */
  level?: DecoLevel;
  pictures?: ThemePictures;
  outline?: ThemeOutline;
  /**
   * S56d (D-328): how strongly the student page draws the theme's scene strip (its opacity, 0 to 1; a pale
   * scene needs more) and which part of the strip its low box shows (0 the top, 100 the bottom). Left out:
   * `STRIP_DEFAULTS` in `css.ts`.
   */
  stripStrength?: number;
  stripPosition?: number;
  /**
   * S57c (D-333): keeps the outer parts of the `scene.back` picture on screen when the screen is taller than the
   * picture's own ratio, where covering it would cut them off. Left out: one picture, as before.
   */
  sceneEdges?: SceneEdges;
  /** How each `ambient.sprites` picture moves, by its index (S56c, D-327): across the screen, or slowly up. Left out: across. */
  ambientPaths?: readonly ('drift' | 'rise')[];
  /** Overrides of the derived-only tokens (`band`, `celebration-scrim`); left out they are computed from `colors`. A recolour package has its base's `band` with the band picture (S58a). */
  derivedTokens?: Partial<DerivedOnlyColors>;
  /**
   * Set for an imported theme package (S14g): where it came from and its own names. Built-in themes
   * leave it out. Components never branch on it (use `useThemeLabels`).
   */
  custom?: { base: ThemeKey; labels: ThemeLabels; status: 'draft' | 'enabled' | 'disabled' | 'preview' };
}
