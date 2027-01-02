import { useLayoutEffect, useState } from 'react';
import { BUILD_PICTURES, BUILD_SPRITES, buildMascotPlan, savedPictureRef, themeBuildPicture, type BuildPicture, type ThemeBuild } from '../../../shared/contracts/themeBuilds.ts';
import { SHA256, type PictureManifest, type PictureRef } from '../../../shared/themePackage/bundle.ts';
import { floatMove } from '../../../shared/themePackage/customLook.ts';
import { isPictureSlot, PICTURE_SLOTS, type PictureSlot, type ThemePictures } from '../../../shared/themePackage/slots.ts';
import { urlFor } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { definitionFromPackage } from '../../themes/custom.tsx';
import { themeOf } from '../../themes/index.tsx';
import { removeCustomTheme, setCustomTheme } from '../../themes/registry.ts';
import type { ThemeDefinition } from '../../themes/types.ts';
import { ThemePackagePreview } from './Themes.tsx';

export function ownPicture(id: string, picture: Pick<BuildPicture, 'id' | 'sha'>): string | undefined {
  // Only an ID path segment, a known picture and a verified digest can reach img or CSS.
  if (!id || id.length > 64 || id === '.' || id === '..' || !id.isWellFormed() ||
      !BUILD_PICTURES.includes(picture.id) || picture.sha?.length !== 64 || !SHA256.test(picture.sha)) return undefined;
  return urlFor(themeBuildPicture, { id, picture: picture.id, sha: picture.sha });
}

export function pictureSlot(id: string): { slot: PictureSlot; index: number } | undefined {
  const suffix = /\.(\d+)$/u.exec(id);
  const slot = suffix ? id.slice(0, suffix.index) : id;
  return isPictureSlot(slot) ? { slot, index: suffix ? Number(suffix[1]) : 0 } : undefined;
}

export function borrowedPicture(base: ThemeDefinition | null, id: string, fallback?: ThemeDefinition | null): string | undefined {
  const info = pictureSlot(id);
  if (!info) return undefined;
  const source = base?.pictures[info.slot];
  const other = fallback?.pictures[info.slot];
  return (typeof source === 'string' ? source : source?.[info.index]) ?? (typeof other === 'string' ? other : other?.[info.index]);
}

const spriteBase = (base: ThemeDefinition | null) => base?.custom ? themeOf(base.custom.base) : base;

function spriteSource(base: ThemeDefinition | null, id: string, restored?: PictureManifest) {
  const ref = savedPictureRef(restored, id);
  return ref && 'from' in ref ? themeOf(ref.from) : spriteBase(base);
}

export function borrowedBuildPicture(base: ThemeDefinition | null, id: string, fallback?: ThemeDefinition | null, restored?: PictureManifest) {
  const slot = pictureSlot(id)?.slot;
  // A rendered saved definition has compact lists and may omit own asset URLs. It isn't a card-to-picture map.
  return slot === 'ambient.sprites' || slot === 'celebration.sprites'
    ? borrowedPicture(spriteSource(base, id, restored), id) : borrowedPicture(base, id, fallback);
}

type PreviewPicture = Pick<BuildPicture, 'id' | 'choice' | 'sha' | 'autoFlap'>;
export function buildPreview(base: ThemeDefinition, id: string, work: PreviewPicture[], bandColor: string | null,
  fallback?: ThemeDefinition | null, resolve = ownPicture, fillUnmade = false, copyMotion?: ThemeBuild['copyMotion'], restored?: PictureManifest): ThemeDefinition {
  const borrowed = copyMotion ? fallback ?? base : base;
  if (copyMotion && work.every((p) => p.choice === 'base')) return borrowed;
  const chosen = new Map(work.map((picture) => [picture.id, picture]));
  const own = new Set<string>();
  const pictures: ThemePictures = {};
  const isOwn = (key: string) => {
    const picture = chosen.get(key);
    return picture?.choice === 'own' && Boolean(resolve(id, picture));
  };
  const mascot = buildMascotPlan(isOwn);
  const choose = (key: string) => {
    const source = key.startsWith('mascot.') ? mascot.source(key) : key;
    if (source === null) return borrowedPicture(fallback ?? base, key);
    const picture = chosen.get(source);
    if (picture?.choice === 'own') {
      const url = resolve(id, picture);
      if (url) own.add(url);
      if (url || !fillUnmade) return url;
    }
    return picture?.choice === 'base' || fillUnmade && picture?.choice !== 'none' ? borrowedBuildPicture(borrowed, key, fallback, restored) : undefined;
  };
  const ambientPaths: NonNullable<ThemeDefinition['ambientPaths']>[number][] = [];
  const ambientArt: NonNullable<ThemeDefinition['ambientArt']>[number][] = [];
  for (const slot of PICTURE_SLOTS) {
    if (slot === 'ambient.sprites' || slot === 'celebration.sprites') {
      const keys = BUILD_PICTURES.filter((key) => key.startsWith(`${slot}.`));
      const wholeSlot = keys.every((key) => chosen.get(key)?.choice === 'base');
      const nativeExtras = wholeSlot && (copyMotion || slot === 'celebration.sprites' && !restored);
      const native = spriteBase(base)?.pictures[slot];
      const saved = restored?.[slot];
      const extras = nativeExtras ? (native ?? []).slice(BUILD_SPRITES).map((_, i) => i + BUILD_SPRITES)
        : slot === 'ambient.sprites' || wholeSlot ? (Array.isArray(saved) ? saved : [])
          .flatMap((ref: PictureRef, i) => 'from' in ref && (ref.spriteIndex ?? i) >= BUILD_SPRITES ? [ref.spriteIndex ?? i] : [])
          .sort((a, b) => a - b) : [];
      pictures[slot] = [...keys, ...extras.map((i) => `${slot}.${i}`)].flatMap((key, i) => {
        const extra = i >= BUILD_SPRITES;
        const index = pictureSlot(key)!.index;
        const source = nativeExtras && extra ? spriteBase(base) : spriteSource(base, key, restored);
        const url = extra ? borrowedPicture(source, key) : choose(key);
        if (!url) return [];
        if (slot === 'ambient.sprites') {
          const ownFloat = own.has(url);
          const move = floatMove(base.ambientPackage, index, ownFloat, copyMotion?.original, copyMotion?.pins);
          const ownFlap = ownFloat && chosen.get(key)?.autoFlap ? 'flap' : undefined;
          ambientPaths.push(move && move !== 'automatic' ? move : ownFlap ?? (!ownFloat ? source?.ambientPaths?.[index] : undefined) ?? 'automatic');
          ambientArt.push(!ownFloat ? source?.ambientArt?.[index] ?? null : null);
        }
        return [url];
      });
    } else {
      const url = choose(slot);
      if (url) pictures[slot] = url;
    }
  }
  const custom = base.custom!;
  const { sceneEdges, derivedTokens, stripStrength, stripPosition, ...def } = base;
  const hasOwnScene = own.has(pictures['scene.back'] ?? '') || own.has(pictures['scene.strip'] ?? '');
  const band = chosen.get('topBand')?.choice === 'own' ? bandColor : derivedTokens?.band;
  const cheer = pictures['mascot.cheer'], celebrate = pictures['mascot.celebrate'];
  const mascotPair = Boolean(cheer && celebrate && (
    own.has(cheer) && own.has(celebrate) || [base, fallback].some((theme) => theme &&
      (!theme.custom || theme.mascotPair) && theme.pictures['mascot.cheer'] === cheer && theme.pictures['mascot.celebrate'] === celebrate)
  ));
  return {
    ...def, pictures, mascotPair, ambientPaths, ambientArt,
    ...(!hasOwnScene && stripStrength !== undefined ? { stripStrength } : {}),
    ...(!hasOwnScene && stripPosition !== undefined ? { stripPosition } : {}),
    ...(sceneEdges && pictures['scene.back'] && chosen.get('scene.back')?.choice === 'base' ? { sceneEdges } : {}),
    ...(band && pictures.topBand ? { derivedTokens: { band } } : {}),
    ...(Object.entries(pictures).some(([slot, url]) => slot.startsWith('mascot.') && typeof url === 'string' && own.has(url))
      ? { mascotNameKey: 'themes.imported.mascot' as const } : {}),
    custom: { ...custom, buildPictures: own },
  };
}

export const buildBase = (pkg: ThemeBuild['package']): ThemeDefinition | null => definitionFromPackage(pkg, 'preview');

export function BuildPreview({ definition }: { definition: ThemeDefinition | null }) {
  const { t } = useI18n();
  const [registered, setRegistered] = useState<string | null>(null);
  const key = definition?.key;
  useLayoutEffect(() => () => { if (key) removeCustomTheme(key); }, [key]);
  useLayoutEffect(() => {
    if (definition) setCustomTheme(definition);
    setRegistered(definition?.key ?? null);
  }, [definition]);
  return definition && registered === definition.key
    ? <ThemePackagePreview themeKey={registered} />
    : definition ? null : <p role="status">{t('themes.build.previewUnavailable')}</p>;
}
