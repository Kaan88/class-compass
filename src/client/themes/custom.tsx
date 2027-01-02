/**
 * Imported themes on the client (S14g, D-158).
 * - `definitionFromPackage` builds a complete `ThemeDefinition` from a stored package: it parses the
 *   package again (`StoredThemePackage`: hex colours, numbers in range, preset names only, so nothing
 *   in it can become arbitrary CSS), maps presets to values and builds the sound pack with `makeSoundPack`.
 *   A recolour keeps its base pictures (S58a, D-338); a picture bundle names its own slots (S59).
 *   Any colour token added after it was made comes from the base. One that does not parse (its base was removed, or it still has the
 *   drawings of the old format, in a copy cached by an older build) is not registered: the default is drawn.
 * - `loadThemePackage(key)` (in `customLoader.ts` since S26c, D-191, re-exported here) fetches an enabled
 *   package the page needs (`GET /api/themes/custom/:key`, public, also allowed on the Super Speakers
 *   host) and registers it, and later re-checks it (ETag) so a replaced package appears without a
 *   reload; `installThemeStyles` calls it whenever the display changes, when the page becomes visible
 *   and every few minutes, so every entry (classroom, student page, board, scorer) works. It loads this
 *   file as a lazy chunk, so a page that shows only built-in themes never downloads it.
 * - `useAvailableThemes()` registers the enabled packages for the theme pickers.
 * - `packageFromDefinition` exports a built-in theme as a package (Admin → Themes → Export).
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { availableThemes } from '../../shared/contracts/themes.ts';
import { translate, type Locale } from '../../shared/i18n/index.ts';
import { isThemeKey, type BuiltinThemeKey } from '../../shared/themes.ts';
import { presetMotion, presetOf, EASINGS, motionPresetNames, type Easing } from '../../shared/themePackage/motion.ts';
import { FONT_PRESETS, presetName, SHADOW_PRESETS, type FontPreset, type ShadowPreset } from '../../shared/themePackage/presets.ts';
import { StoredThemePackage, THEME_PACKAGE_FORMAT, THEME_PACKAGE_VERSION, type ThemePackage, type ThemePackageSounds } from '../../shared/themePackage/schema.ts';
import { SHA256, type PictureRef } from '../../shared/themePackage/bundle.ts';
import { PICTURE_SLOTS, type ThemePictures } from '../../shared/themePackage/slots.ts';
import { PATTERN_LIMITS } from '../../shared/themePackage/limits.ts';
import { makeSoundPack, muteCues } from '../../shared/themePackage/sound.ts';
import { PACKAGE_COLOR_TOKENS, type ThemeColors } from '../../shared/themePackage/tokens.ts';
import { derivedColors, FIXED_COLORS } from '../../shared/themePackage/art.ts';
import type { ThemeOutline } from '../../shared/themePackage/frame.ts';
import { barOf, tilesLeftOut } from '../../shared/themePackage/recolour.ts';
import { call } from '../lib/api.ts';
import { noteAvailableTheme, pruneUnavailableThemePictures } from './customLoader.ts';
import { setCustomTheme, THEMES } from './registry.ts';
import { MOTIONS, type ThemeDefinition } from './types.ts';

export { loadThemePackage, resetThemeLoader, THEME_RECHECK_MS } from './customLoader.ts';

export type CustomStatus = NonNullable<ThemeDefinition['custom']>['status'];

const PREVIEW_PREFIX = 'cc-preview--';
/**
 * The key a preview of package `key` is drawn under, so it never replaces the live theme on the page.
 * The double hyphen is refused by the key slug (`THEME_SLUG`), so a preview can never share a key with
 * an imported theme (audit: a package keyed `cc-preview-harbour` was replaced by the preview of `harbour`).
 */
export const previewKey = (key: string, scope?: 'import' | 'catalogue') => `${PREVIEW_PREFIX}${scope ? `${scope}--` : ''}${key}`;
const SLUG = '[a-z](?:[a-z0-9]|-(?=[a-z0-9])){2,31}';
/** Keys that may reach a CSS selector or keyframe name: a theme slug (enabled themes), or a preview of one (previews only). */
const SLUG_KEY = new RegExp(`^${SLUG}$`, 'u');
const PREVIEW_KEY = new RegExp(`^${PREVIEW_PREFIX}(?:(?:import|catalogue)--)?${SLUG}$`, 'u');

const em = (n: number) => (n === 0 ? 'normal' : `${n}em`);

/** A complete theme definition from a stored package, or null when it does not parse. */
export function definitionFromPackage(raw: unknown, status: CustomStatus, key?: string): ThemeDefinition | null {
  const { assetHashes, revision, idleCelebrationPair: _idlePair, ...manifest } = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const parsed = StoredThemePackage.safeParse({ ...manifest, ...(manifest.version === 1 ? { version: 2 } : {}) });
  // A built-in wins over a package of its key (S56g, D-321); an administrator may still preview the package.
  if (!parsed.success || (status !== 'preview' && isThemeKey(parsed.data.key))) return null;
  const pkg = parsed.data;
  const themeKey = key ?? (status === 'preview' ? previewKey(pkg.key) : pkg.key);
  // A preview is drawn only under a preview key, and anything else never under one.
  if (!(status === 'preview' ? PREVIEW_KEY : SLUG_KEY).test(themeKey) || isThemeKey(themeKey)) return null;
  const base = THEMES[pkg.base];
  const own = Object.fromEntries(PACKAGE_COLOR_TOKENS.flatMap((t) => (pkg.colors[t] ? [[t, pkg.colors[t]]] : [])));
  // Optional tokens the package left out follow its own colours (S17a: scene-scrim = its surface).
  const colors = { ...base.colors, ...derivedColors(pkg.colors), ...own, ...FIXED_COLORS } as ThemeColors;
  const t = pkg.typography;
  const s = pkg.shape;
  const sounds = pkg.sounds;
  const ownMascot = Object.entries(pkg.pictures ?? {}).some(([slot, ref]) =>
    slot.startsWith('mascot.') && ref && !Array.isArray(ref) && 'file' in ref,
  );
  return {
    key: themeKey,
    labelKey: 'themes.imported.name',
    descriptionKey: 'themes.imported.description',
    mascotNameKey: ownMascot ? 'themes.imported.mascot' : base.mascotNameKey,
    colors,
    typography: {
      body: FONT_PRESETS[t.body],
      display: FONT_PRESETS[t.display],
      weightBody: t.weightBody,
      weightStrong: t.weightStrong,
      weightHeading: t.weightHeading,
      weightDisplay: t.weightDisplay,
      trackingBody: em(t.trackingBody),
      trackingDisplay: em(t.trackingDisplay),
    },
    shape: {
      radius: `${s.radiusRem}rem`,
      radiusSm: `${s.radiusSmRem}rem`,
      borderWidth: `${s.borderPx}px`,
      borderWidthStrong: `${s.borderStrongPx}px`,
      shadow: SHADOW_PRESETS[s.shadow],
      shadowRaised: SHADOW_PRESETS[s.shadowRaised],
      ...(s.borrowCorners && base.shape.radiusButton !== undefined ? { radiusButton: base.shape.radiusButton } : {}),
      ...(s.borrowCorners && base.shape.radiusStudent !== undefined ? { radiusStudent: base.shape.radiusStudent } : {}),
    },
    avatar: { ...pkg.avatar },
    icons: { ...pkg.icons },
    patternOpacity: pkg.patternOpacity,
    motion: { celebrate: presetMotion('celebrate', pkg.motion.celebrate), threshold: presetMotion('threshold', pkg.motion.threshold) },
    sounds: sounds === null ? null : muteCues(makeSoundPack(sounds, sounds.overrides ?? {}), sounds.muted),
    soundParams: sounds,
    celebration: { colors: [...pkg.celebration.colors], ...(pkg.celebration.style ? { style: pkg.celebration.style } : {}) },
    ...(pkg.scheme ? { scheme: pkg.scheme } : {}),
    ...(pkg.scheme === 'dark' && pkg.stickerRim === 'auto' ? { borrowedRim: true } : {}),
    ...(pkg.illustrationMascots ? { illustrationMascots: pkg.illustrationMascots } : {}),
    ...(pkg.sets ? { sets: { achievementFrame: pkg.sets.achievementFrame, avatarFamiliesFirst: [...pkg.sets.avatarFamiliesFirst] } } : {}),
    ...picturesOf(pkg, base, colors, assetHashes, revision, status),
    custom: { base: pkg.base, status, labels: { name: pkg.name, description: pkg.description } },
  };
}

/**
 * What a package takes from its base (S58a, `recolour.ts`): the pictures without the tiles its text would not read
 * on, the top bar's picture only together with the bar colour it is painted on, the level and frame unless the
 * package has its own, and how the base places its pictures.
 */
function picturesOf(pkg: StoredThemePackage, base: ThemeDefinition, colors: ThemeColors, hashes: unknown, revision: unknown, status: CustomStatus): Pick<ThemeDefinition, 'pictures' | 'level'> & Partial<ThemeDefinition> {
  const pictures: ThemePictures = pkg.pictures ? {} : { ...base.pictures };
  let band = pkg.pictures ? null : barOf(pkg.base, colors);
  let ambientIndices = pkg.pictures ? [] : base.pictures['ambient.sprites']?.map((_, i) => i) ?? [];
  if (pkg.pictures) {
    for (const slot of PICTURE_SLOTS) {
      const entry = pkg.pictures[slot];
      if (!entry) continue;
      const list = Array.isArray(entry);
      const resolved = ((list ? entry : [entry]) as PictureRef[]).map((ref, i) => {
        if ('from' in ref) {
          if ((slot === 'pattern' || slot === 'texture') && tilesLeftOut(ref.from, colors, pkg.patternOpacity).includes(slot)) return [];
          if (slot === 'topBand' && !(band = barOf(ref.from, colors))) return [];
          const source = THEMES[ref.from].pictures[slot];
          const url = typeof source === 'string' ? source : source?.[ref.spriteIndex ?? i];
          return url ? [url] : [];
        }
        // Asset IDs follow the compact file order, not the drawing's original card.
        const id = list ? `${slot}.${i}` : slot;
        const sha = hashes && typeof hashes === 'object' ? (hashes as Record<string, unknown>)[id] : null;
        if (typeof sha !== 'string' || !SHA256.test(sha)) return [];
        if (slot === 'topBand') band = pkg.bandColor ?? colors.surface;
        if (status === 'preview') {
          return typeof revision === 'number' && Number.isSafeInteger(revision) && revision > 0
            ? [`/api/admin/themes/${pkg.key}/revisions/${revision}/pictures/${sha}.webp`] : [];
        }
        return [`/theme-assets/${pkg.key}/${sha}.webp`];
      });
      const urls = resolved.flat();
      if (slot === 'ambient.sprites') ambientIndices = resolved.flatMap((r, i) => r.length ? [i] : []);
      if (slot === 'ambient.sprites' || slot === 'celebration.sprites') pictures[slot] = urls;
      else if (urls[0]) pictures[slot] = urls[0];
    }
  } else {
    for (const tile of tilesLeftOut(pkg.base, colors, pkg.patternOpacity)) delete pictures[tile];
    if (!band) delete pictures.topBand;
  }
  const cheer = pkg.pictures?.['mascot.cheer'];
  const celebrate = pkg.pictures?.['mascot.celebrate'];
  const mascotPair = !pkg.pictures || Boolean(cheer && celebrate && (
    'from' in cheer ? 'from' in celebrate && cheer.from === celebrate.from : 'file' in celebrate
  ));
  const outline = pkg.outline ?? base.outline;
  const ambientRefs = pkg.pictures?.['ambient.sprites'];
  const sourceAt = (i: number) => {
    if (!pkg.pictures) return base;
    const ref = Array.isArray(ambientRefs) ? ambientRefs[i] : undefined;
    return ref && 'from' in ref ? THEMES[ref.from] : undefined;
  };
  const ambientRef = (i: number): PictureRef | undefined => Array.isArray(ambientRefs) ? ambientRefs[i] : undefined;
  const ambientPaths = ambientIndices.map((i) => {
    const move = pkg.ambient?.moves?.[i] ?? pkg.ambient?.behaviour;
    const ref = ambientRef(i);
    return move && move !== 'automatic' ? move :
      (ref && 'file' in ref ? ref.autoMove : sourceAt(i)?.ambientPaths?.[ref?.spriteIndex ?? i]) ?? 'automatic';
  });
  const ambientArt = ambientIndices.map((i) => sourceAt(i)?.ambientArt?.[ambientRef(i)?.spriteIndex ?? i] ?? null);
  const scene = pkg.pictures?.['scene.back'];
  const strip = pkg.pictures?.['scene.strip'];
  // The generated strip is already a crop of this scene. Built-in alignment is art-specific.
  const ownScene = (scene && !Array.isArray(scene) && 'file' in scene) || (strip && !Array.isArray(strip) && 'file' in strip);
  const stripSource = strip && !Array.isArray(strip) && 'from' in strip ? THEMES[strip.from] : base;
  const { stripStrength, stripPosition } = ownScene ? {} : stripSource;
  const sceneEdges = pkg.sceneEdges ?? (!pkg.pictures ? base.sceneEdges : scene && !Array.isArray(scene) && 'from' in scene ? THEMES[scene.from].sceneEdges : undefined);
  return {
    pictures,
    ...(band && pictures.topBand ? { derivedTokens: { band } } : {}),
    level: pkg.level ?? base.level,
    ...(outline ? { outline: outline as ThemeOutline } : {}),
    ...(stripStrength === undefined ? {} : { stripStrength }),
    ...(stripPosition === undefined ? {} : { stripPosition }),
    ...(sceneEdges && pictures['scene.back'] ? { sceneEdges } : {}),
    ambientPaths,
    ambientArt,
    mascotPair,
    ...(pkg.ambient ? { ambientPackage: pkg.ambient, ...(pkg.ambient.density ? { ambientDensity: pkg.ambient.density } : {}) } : {}),
  };
}

/** Builds and registers a package (an enabled theme under its own key, or a preview under `previewKey`). */
export function registerThemePackage(raw: unknown, status: CustomStatus, key?: string): ThemeDefinition | null {
  const def = definitionFromPackage(raw, status, key);
  if (def) setCustomTheme(def);
  return def;
}

export const AVAILABLE_THEMES_KEY = ['themes', 'available', 'motion'] as const;

/** Publicly visible manifests only; this result is also allow-listed in the classroom's offline store. */
export function useThemeManifestList(enabled = true, watch = false) {
  return useQuery({ queryKey: AVAILABLE_THEMES_KEY, queryFn: async () => {
    const data = await call(availableThemes, { motion: '2' });
    pruneUnavailableThemePictures(data.themes.map(({ key }) => key));
    return data;
  }, enabled, staleTime: 60_000, refetchInterval: watch ? 60_000 : false });
}

/** Registers the enabled imported themes (signed-in pages: the theme pickers). */
export function useAvailableThemes(watch = false) {
  const q = useThemeManifestList(true, watch);
  useEffect(() => {
    for (const pkg of q.data?.themes ?? []) {
      if (Date.now() - q.dataUpdatedAt <= 7 * 86_400_000 && registerThemePackage(pkg, 'enabled')) noteAvailableTheme(pkg.key, q.dataUpdatedAt);
    }
  }, [q.data, q.dataUpdatedAt]);
  return new Set(Date.now() - q.dataUpdatedAt <= 7 * 86_400_000 ? q.data?.themes.map(({ key }) => key) : []);
}

// ---------------------------------------------------------------- export (built-in → package)
const fontOf = (stack: string): FontPreset => presetName(FONT_PRESETS, stack) ?? 'system';
const shadowOf = (v: string): ShadowPreset => presetName(SHADOW_PRESETS, v) ?? 'soft';
const emOf = (v: string) => (v === 'normal' ? 0 : Number.parseFloat(v) || 0);
/** A CSS length in rem (a picture theme may write its radii in px; a package holds rem). */
const remOf = (v: string) => (v.endsWith('px') ? Number.parseFloat(v) / 16 : Number.parseFloat(v));
const easingOf = (v: string): Easing => ((EASINGS as readonly string[]).includes(v) ? (v as Easing) : 'ease-out');

/**
 * A package that recreates a theme (Admin → Themes → Export). A built-in theme gets a new key and
 * "(copy)" names, since a package may not reuse a built-in key.
 * An imported theme is exported from its stored package instead (the server's copy).
 *
 * A built-in exports as a recolour of itself (S58a) with its `level` and `outline`; the
 * pictures stay with the base. The button and student card radii have no package field.
 */
export function packageFromDefinition(def: ThemeDefinition, opts: { key: string; copyOf: (locale: Locale, name: string) => string }): ThemePackage {
  const name = (l: Locale) => opts.copyOf(l, def.custom ? def.custom.labels.name[l] : translate(l, def.labelKey));
  const text = (l: Locale, k: string, own?: { en: string; tr: string }) => (own ? own[l] : translate(l, k));
  const base = def.custom?.base ?? (def.key as BuiltinThemeKey);
  const motion = <M extends (typeof MOTIONS)[number]>(m: M) => {
    const full = def.motion[m].full;
    const preset = presetOf(m, full.keyframes) ?? motionPresetNames(m)[0]!;
    return { preset, durationMs: full.durationMs, easing: easingOf(full.easing) } as ThemePackage['motion'][M];
  };
  const colors = Object.fromEntries(PACKAGE_COLOR_TOKENS.map((t) => [t, def.colors[t]])) as ThemePackage['colors'];
  return {
    format: THEME_PACKAGE_FORMAT,
    version: THEME_PACKAGE_VERSION,
    key: opts.key,
    name: { en: name('en'), tr: name('tr') },
    description: { en: text('en', def.descriptionKey, def.custom?.labels.description), tr: text('tr', def.descriptionKey, def.custom?.labels.description) },
    base,
    colors,
    typography: {
      body: fontOf(def.typography.body),
      display: fontOf(def.typography.display),
      weightBody: def.typography.weightBody,
      weightStrong: def.typography.weightStrong,
      weightHeading: def.typography.weightHeading,
      weightDisplay: def.typography.weightDisplay,
      trackingBody: emOf(def.typography.trackingBody),
      trackingDisplay: emOf(def.typography.trackingDisplay),
    },
    shape: {
      radiusRem: remOf(def.shape.radius),
      radiusSmRem: remOf(def.shape.radiusSm),
      borderPx: Number.parseFloat(def.shape.borderWidth),
      borderStrongPx: Number.parseFloat(def.shape.borderWidthStrong),
      shadow: shadowOf(def.shape.shadow),
      shadowRaised: shadowOf(def.shape.shadowRaised),
    },
    avatar: { ...def.avatar },
    icons: { ...def.icons },
    // A built-in's tile may be stronger than a package's (S57b).
    patternOpacity: Math.min(def.patternOpacity, PATTERN_LIMITS.opacityMax),
    motion: { celebrate: motion('celebrate'), threshold: motion('threshold') },
    sounds: def.sounds === null ? null : ((def.soundParams ?? null) as ThemePackageSounds | null),
    celebration: { colors: [...def.celebration.colors] },
    ...(def.sets ? { sets: { achievementFrame: def.sets.achievementFrame, avatarFamiliesFirst: [...def.sets.avatarFamiliesFirst] } } : {}),
    level: def.level,
    ...(def.ambientPackage ? { ambient: structuredClone(def.ambientPackage) } :
      !def.custom && def.ambientPaths ? { ambient: { moves: [...def.ambientPaths] } } : {}),
    ...(def.outline ? { outline: structuredClone(def.outline) as NonNullable<ThemePackage['outline']> } : {}),
  };
}
