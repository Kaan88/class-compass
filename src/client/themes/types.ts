/**
 * Theme definition (SX, D-070; THM-1..5). A theme is ONE TypeScript object (`src/client/themes/<key>/`)
 * that fills every slot below. Components never branch on the theme key: they use semantic CSS tokens
 * (`var(--cc-*)`, generated from `colors`, `typography`, `shape`, `icons`) and theme slots through
 * `useTheme()` / `<Mascot>` / `<ThemeIllustration>` / `<ThemeBackdrop>` (`src/client/themes/index.tsx`).
 * Meanings (icons, labels, positions, controls) are identical in every theme (THM-3): a theme only
 * changes how things look and sound, never what they mean.
 */
import type { MessageKey } from '../../shared/i18n/index.ts';
import type { BuiltinThemeKey, ThemeKey } from '../../shared/themes.ts';
import type { ThemeSetsSpec } from '../../shared/themePackage/engine.ts';
import type { Animation } from '../../shared/themePackage/motion.ts';
import type { AmbientDensity, AmbientMove, ThemePackage, ThemePackageSounds } from '../../shared/themePackage/schema.ts';
import type { ThemeOutline } from '../../shared/themePackage/frame.ts';
import type { DecoLevel, ThemePictures } from '../../shared/themePackage/slots.ts';
import type { DerivedOnlyColors } from '../../shared/themePackage/tokens.ts';
import { SOUND_EVENTS, type ColorToken, type MotionName, type SoundEvent, type ThemeColors, type ThemeSoundPack } from '../../shared/themePackage/tokens.ts';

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

export interface AmbientArt {
  facing?: 'left' | 'right';
  hinge?: 'bird';
  /** Prefer a clearer authored cutout when choosing an unused picture. */
  priority?: number;
}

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
   * student card radius `radius` (what an imported theme draws).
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

/** Celebration colours as theme colour tokens (S13b): kept in the package format, nothing draws them since S58a (D-338). */
export interface ThemeCelebration {
  colors: readonly ColorToken[];
  style?: ThemePackage['celebration']['style'];
}

/** Names of an imported theme (S14g, D-158): its own text in both languages instead of i18n keys. Its mascot keeps the base theme's name. */
export interface ThemeLabels {
  name: { en: string; tr: string };
  description: { en: string; tr: string };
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
  /** How strongly the background pattern (the `pattern` slot) is drawn. */
  patternOpacity: number;
  /**
   * The pictures (Theming 2, S56a, D-320) by slot; an empty slot is plain, never another theme's art. The engine
   * draws them at the decoration `level`, lowered by the class's Simple look (D-323). An imported theme has those
   * of its base (S58a, D-338).
   */
  pictures: ThemePictures;
  level: DecoLevel;
  /** The engine-drawn frame of the big boxes and dialogs (S56b, D-324). Left out: no frame. */
  outline?: ThemeOutline;
  motion: Record<MotionName, MotionSpec>;
  /** The sound pack; null keeps the theme silent (the visual signal is always there). */
  sounds: ThemeSoundPack | null;
  /** The `makeSoundPack` parameters the pack was made from (S14g: exported into theme packages). */
  soundParams?: ThemePackageSounds | null;
  celebration: ThemeCelebration;
  /** The built-in sets the theme picks (S17a, D-166); components never read them to branch on a theme. */
  sets?: ThemeSetsSpec;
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
  /** Per-picture motion and trusted art traits, indexed with ambient.sprites (D-369). */
  ambientPaths?: readonly AmbientMove[];
  ambientArt?: readonly (AmbientArt | null)[];
  ambientDensity?: AmbientDensity;
  ambientPackage?: ThemePackage['ambient'];
  /** A custom theme's two celebration pose slots are known to come from the same art source. */
  mascotPair?: boolean;
  /** Server-verified idle picture budget for the published revision (small entries only). */
  idleCelebrationPair?: boolean;
  scheme?: 'light' | 'dark';
  borrowedRim?: boolean;
  illustrationMascots?: ThemePackage['illustrationMascots'];
  /** Overrides of the derived-only tokens (`band`, `celebration-scrim`); left out they are computed from `colors`. A recolour package has its base's `band` with the band picture (S58a). */
  derivedTokens?: Partial<DerivedOnlyColors>;
  /**
   * Set for an imported theme package (S14g): where it came from and its own names. Built-in themes
   * leave it out. Components never branch on it (use `useThemeLabels`).
   */
  custom?: {
    base: BuiltinThemeKey;
    labels: ThemeLabels;
    status: 'draft' | 'enabled' | 'disabled' | 'preview';
    /** Exact local image addresses constructed by the admin build preview, never from package JSON. */
    buildPictures?: ReadonlySet<string>;
  };
}
