/**
 * React side of the theme registry (SX, D-070). Components use these instead of branching on a theme
 * key: the slot comes from the active theme (the class theme on the classroom display, a ThemeScope
 * for previews and the catalogue).
 */
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import type { ThemeKey } from '../../shared/themes.ts';
import { getDisplay, motionAllowed, soundsAllowed, useDisplay, type DisplayState } from '../lib/display.ts';
import { useI18n } from '../lib/i18n.tsx';
import { whenIdle } from '../lib/whenIdle.ts';
import { isCelebrationBeat } from '../../shared/themePackage/motion.ts';
import { drawsAt, ILLUSTRATION_POSE_FALLBACK, minLevel, SLOTS, type DecoLevel, type PictureSlot } from '../../shared/themePackage/slots.ts';
import { MASCOT_POSES } from '../../shared/themePackage/tokens.ts';
import { animationName, isThemePictureUrl } from './css.ts';
import { customThemesVersion, isThemeWaiting, subscribeCustomThemes, themeOf } from './registry.ts';
import { forcedDecoLevel, reviewVersion, subscribeReview } from './reviewState.ts';
import { SOUND_PRIORITY, soundStatus, sounds, type SoundSnapshot, type SoundStatus } from './soundManager.ts';
import type { IllustrationName, MascotPose, MotionName, SoundEvent, ThemeDefinition } from './types.ts';

export { THEME_LIST, THEMES, themeOf, pickerThemes, allThemeDefinitions } from './registry.ts';
// S26c (D-191): only the loader; the package code (`custom.tsx`) is a lazy chunk for the pages that only show themes.
export { loadThemePackage } from './customLoader.ts';
export { installThemeStyles } from './css.ts';
export type { DecoLevel, IllustrationName, MascotPose, MotionName, SoundEvent, SoundName, ThemeDefinition } from './types.ts';
export { sounds, installSoundUnlock, SELF_UNLOCK_ATTR, type SoundSnapshot, type SoundStatus } from './soundManager.ts';

/** Overrides the document theme for a subtree (previews, the component catalogue). */
export const ThemeScope = createContext<ThemeKey | null>(null);

/**
 * A decoration level for a subtree (S56a, D-323): previews and the review tool show a theme at a level
 * other than its own. Beside `ThemeScope`, which stays a context of the theme key.
 */
export const DecoLevelScope = createContext<DecoLevel | { preview: DecoLevel } | null>(null);

/** The theme that applies here: explicit > nearest ThemeScope > the document (class) theme. */
export function useTheme(explicit?: ThemeKey): ThemeDefinition {
  const display = useDisplay();
  // Re-render when an imported theme (S14g) arrives: until then `themeOf` gives the default theme, without its pictures.
  useSyncExternalStore(subscribeCustomThemes, customThemesVersion, customThemesVersion);
  // And when the review tool patches a definition (test hooks only, S56a).
  useSyncExternalStore(subscribeReview, reviewVersion, reviewVersion);
  const scoped = useContext(ThemeScope);
  return themeOf(explicit ?? scoped ?? display.theme);
}

/** Whether the document's theme is an imported one that is still on its way (S58a): no picture is drawn yet. */
export function useThemeWaiting(): boolean {
  const { theme } = useDisplay();
  useSyncExternalStore(subscribeCustomThemes, customThemesVersion, customThemesVersion);
  return isThemeWaiting(theme);
}

/**
 * Renders `children` in a theme: sets `data-theme` (so the generated token rules apply to the
 * subtree) and the ThemeScope (so mascots and illustrations follow). Used by previews and the catalogue.
 */
export function ThemeProvider({ theme, children, className, testId }: { theme: ThemeKey; children: ReactNode; className?: string; testId?: string }) {
  return (
    <ThemeScope.Provider value={theme}>
      <div data-theme={theme} className={className} data-testid={testId}>
        {children}
      </div>
    </ThemeScope.Provider>
  );
}

/**
 * The decoration level a theme draws at (S56a, D-323; THM-7): `min(own level, Calm when Simple look is
 * on)`. The own level is the nearest `DecoLevelScope` (previews), else the review tool's forced level
 * (test hooks only), else the theme's `level`.
 */
export function decoLevelOf(def: Pick<ThemeDefinition, 'level'>, simpleLook: boolean, override: DecoLevel | null = null): DecoLevel {
  const own = override ?? def.level;
  return simpleLook ? minLevel(own, 'calm') : own;
}

export function useDecoLevel(explicit?: ThemeKey): DecoLevel {
  const def = useTheme(explicit);
  const display = useDisplay();
  const scoped = useContext(DecoLevelScope);
  return scoped && typeof scoped === 'object' ? scoped.preview : decoLevelOf(def, display.simpleLook, scoped ?? forcedDecoLevel());
}

/**
 * The URL of a picture slot when the theme has a trusted one and the slot draws at the current level;
 * otherwise null (an empty slot is plain: never another theme's picture). Every slot component gates
 * itself with this, never a blanket CSS hide.
 */
export function slotPicture(def: ThemeDefinition, slot: Exclude<PictureSlot, 'ambient.sprites' | 'celebration.sprites'>, level: DecoLevel): string | null {
  const url = def.pictures[slot];
  if (!url || !isThemePictureUrl(def, url) || !drawsAt(SLOTS[slot].level, level)) return null;
  return url;
}

export type MotionMode = 'full' | 'reduced' | 'none';

/** Which variant of a theme animation may play: none when the class switched animations off. */
export function motionMode(d: DisplayState): MotionMode {
  if (!d.classAnimations) return 'none';
  return motionAllowed(d) ? 'full' : 'reduced';
}

/** Inline style that plays a theme motion once (or its reduced variant, or nothing). */
export function useThemeMotion(name: MotionName, play: boolean, explicit?: ThemeKey): { style: CSSProperties; className: string | undefined } {
  const theme = useTheme(explicit);
  const display = useDisplay();
  const mode = play ? motionMode(display) : 'none';
  if (mode === 'none') return { style: {}, className: undefined };
  const reduced = mode === 'reduced';
  const a = reduced ? theme.motion[name].reduced : theme.motion[name].full;
  return {
    style: { animation: `${name === 'celebrate' && isCelebrationBeat(a.keyframes) ? 'cc-celebration-original-hop' : animationName(theme.key, name, reduced)} ${a.durationMs}ms ${a.easing} 1 both` },
    // The reduced variant only fades; it is exempt from the global "stop all animation" rule.
    className: reduced ? 'cc-motion-reduced' : undefined,
  };
}

/**
 * Play the theme's cue for a classroom event when the class and this device allow sounds (THM-5), at
 * the class volume and the event's priority (SoundManager). Returns whether it played.
 */
export function playThemeSound(display: DisplayState, theme: ThemeDefinition, name: SoundEvent): boolean {
  syncSoundSwitches(display);
  if (!soundsAllowed(display) || !theme.sounds) return false;
  return sounds.play(theme.sounds[name], SOUND_PRIORITY[name], name);
}

/** Tells the SoundManager the class volume and the class and device switches (status and mute). */
export function syncSoundSwitches(display: DisplayState) {
  sounds.setSwitches(display.classSounds, display.deviceSounds);
  sounds.setVolume(display.soundVolume);
}

/**
 * Sound status for this screen (S14a, D-145): `running`, `locked` (waiting for a tap), `unavailable`,
 * `mutedClass`, `mutedDevice` or `volumeZero`, with the manager's snapshot (context state, last cue)
 * for the Sound check.
 */
export function useSoundStatus(): { status: SoundStatus; snapshot: SoundSnapshot } {
  const display = useDisplay();
  useEffect(() => syncSoundSwitches(display), [display]);
  const snapshot = useSyncExternalStore(sounds.subscribe, sounds.snapshot, sounds.snapshot);
  const status = soundStatus(snapshot.audio, { classSounds: display.classSounds, deviceSounds: display.deviceSounds, volume: display.soundVolume });
  return { status, snapshot };
}

/** For code outside components (command senders): the cue of the document (class) theme. */
export function playEvent(name: SoundEvent): boolean {
  const d = getDisplay();
  return playThemeSound(d, themeOf(d.theme), name);
}

/** Hook form of playThemeSound for the current theme. */
export function useThemeSound(): (name: SoundEvent) => boolean {
  const theme = useTheme();
  const display = useDisplay();
  return (name) => playThemeSound(display, theme, name);
}

/**
 * The theme mascot in a pose: the pose's slot, drawn from Balanced, labelled or not (S56a, D-320, D-323; Calm and
 * Simple look promise no mascot, the caller's words carry the meaning). No picture: nothing (plain). Decorative (aria-hidden) unless `label` is given. `motion` plays a theme
 * animation once (respecting the class switch and reduced motion).
 */
export function Mascot({
  theme,
  pose = 'idle',
  size = 120,
  motion,
  label,
  lazy = false,
}: {
  theme?: ThemeKey;
  pose?: MascotPose;
  size?: number;
  motion?: MotionName;
  label?: string;
  /** Load the picture only when it scrolls near (below the fold, e.g. a grid of poses). */
  lazy?: boolean;
}) {
  const def = useTheme(theme);
  const level = useDecoLevel(theme);
  const anim = useThemeMotion(motion ?? 'celebrate', Boolean(motion), def.key);
  const src = slotPicture(def, `mascot.${pose}`, level);
  const [failed, onError] = usePictureError(src);
  if (!src || failed) return null;
  return (
    <img
      className={['cc-mascot', anim.className].filter(Boolean).join(' ')}
      data-pose={pose}
      data-rim={def.borrowedRim && !src.startsWith('/theme-assets/') && !src.startsWith('/api/') ? '' : undefined}
      data-animate={anim.style.animation ? 'true' : 'false'}
      style={anim.style}
      src={src}
      onError={onError}
      width={size}
      height={size}
      alt={label ?? ''}
      aria-hidden={label ? undefined : 'true'}
      decoding="async"
      loading={lazy ? 'lazy' : undefined}
      draggable={false}
    />
  );
}

/**
 * Fetches the pictures of the theme's mascot once the browser is idle (S52, D-305), so the first celebration,
 * drumroll or lock screen does not draw an empty box: the poses its level draws (none at Calm or under Simple look,
 * only trusted URLs), and only in the staff app (`all`). In the student and hall entries the separate beat
 * loader may idle-decode the budgeted built-in pair; other art loads on demand. This is for the first draw only;
 * `useKeepPictures` keeps a theme's pictures for offline (S56e).
 */
export function useWarmMascot(which: 'all' | 'celebrate', pairHandled = false): void {
  const def = useTheme();
  const level = useDecoLevel();
  const srcs = which === 'all' ? MASCOT_POSES
    .filter((p) => !pairHandled || (p !== 'cheer' && p !== 'celebrate'))
    .map((p) => slotPicture(def, `mascot.${p}`, level)).filter((s): s is string => Boolean(s)) : [];
  const key = srcs.join(' ');
  useEffect(() => {
    if (!key || typeof window === 'undefined') return;
    return whenIdle(() => {
      for (const src of key.split(' ')) new Image().src = src;
    });
    // The URLs as one string, not an array (built on every render).
  }, [key]);
}

/** A failed decoration takes no space. A different address can be tried. */
export function usePictureError(src: string | null) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed !== null && failed !== src) setFailed(null);
  return [failed !== null && failed === src, () => setFailed(src)] as const;
}

/**
 * A theme illustration (lock screen, empty state, threshold, start/end lesson, celebration). Always decorative. The
 * slot at the app's size from Balanced (S56a, D-320); without art, the theme's own mascot pose (lock screen sleepy,
 * threshold cheer, start lesson idle; brief choice 6), else nothing. At Calm nothing: the caller's text says what the
 * picture would (an empty state stays text).
 */
export function ThemeIllustration({ name, theme, width = 200, motion }: { name: IllustrationName; theme?: ThemeKey; width?: number; motion?: MotionName }) {
  const def = useTheme(theme);
  const level = useDecoLevel(theme);
  const anim = useThemeMotion(motion ?? 'celebrate', Boolean(motion), def.key);
  const slot = `illustration.${name}` as const;
  const src = slotPicture(def, slot, level);
  const [failed, onError] = usePictureError(src);
  if (failed) return null;
  if (src) {
    const painted = (
      <img
        className={['cc-illustration', 'cc-illustration--picture', anim.className].filter(Boolean).join(' ')}
        data-illustration={name}
        data-rim={def.borrowedRim && !src.startsWith('/theme-assets/') && !src.startsWith('/api/') ? '' : undefined}
        data-animate={anim.style.animation ? 'true' : 'false'}
        style={anim.style}
        src={src}
        onError={onError}
        width={width}
        height={(width * 140) / 200}
        alt=""
        aria-hidden="true"
        decoding="async"
        draggable={false}
      />
    );
    const mascot = def.illustrationMascots?.[name];
    return mascot && mascot.placement !== 'none' ? (
      <span className="cc-illustration-pair" data-placement={mascot.placement}>
        {painted}
        <Mascot pose={mascot.pose} theme={theme} size={Math.round(width * 0.28)} />
      </span>
    ) : painted;
  }
  // A pose is square: it is as high as the illustration's 10:7 box (S56d, D-328), so the PIN pad stays in view.
  const pose = ILLUSTRATION_POSE_FALLBACK[slot];
  return pose ? <Mascot theme={theme} pose={pose} size={Math.round((width * 140) / 200)} motion={motion} /> : null;
}

/**
 * Faint repeating background pattern of the theme, behind the page content (pointer-events: none): the full-colour
 * tile from the stylesheet (S56a; `--cc-pic-pattern`, written only by the trusted emitter), at its 256 px repeat and
 * the theme's patternOpacity. Drawn at Calm too.
 */
export function ThemeBackdrop({ theme }: { theme?: ThemeKey }) {
  const def = useTheme(theme);
  const level = useDecoLevel(theme);
  return slotPicture(def, 'pattern', level) ? <div className="cc-backdrop cc-backdrop--picture" aria-hidden="true" data-testid="theme-pattern" /> : null;
}

/** Name + description of a theme, for pickers (an imported theme brings its own, S14g; its mascot is its base's). */
export function useThemeLabels(def: ThemeDefinition) {
  const { t, locale } = useI18n();
  const own = def.custom?.labels;
  return { name: own ? own.name[locale] : t(def.labelKey), description: own ? own.description[locale] : t(def.descriptionKey), mascot: t(def.mascotNameKey) };
}

/** The name of the theme stored under `key` (falls back like `themeOf`). */
export function useThemeName(key: ThemeKey): string {
  useSyncExternalStore(subscribeCustomThemes, customThemesVersion, customThemesVersion);
  return useThemeLabels(themeOf(key)).name;
}
