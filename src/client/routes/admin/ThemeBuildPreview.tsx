import { useLayoutEffect, useState } from 'react';
import { BUILD_PICTURES, buildMascotPlan, themeBuildPicture, type BuildPicture, type ThemeBuild } from '../../../shared/contracts/themeBuilds.ts';
import { SHA256 } from '../../../shared/themePackage/bundle.ts';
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
  const suffix = /\.([0-2])$/u.exec(id);
  const slot = suffix ? id.slice(0, -2) : id;
  return isPictureSlot(slot) ? { slot, index: suffix ? Number(suffix[1]) : 0 } : undefined;
}

export function borrowedPicture(base: ThemeDefinition | null, id: string, fallback?: ThemeDefinition | null): string | undefined {
  const info = pictureSlot(id);
  if (!info) return undefined;
  const source = base?.pictures[info.slot];
  const other = fallback?.pictures[info.slot];
  return (typeof source === 'string' ? source : source?.[info.index]) ?? (typeof other === 'string' ? other : other?.[info.index]);
}

type PreviewPicture = Pick<BuildPicture, 'id' | 'choice' | 'sha' | 'autoFlap'>;
export function buildPreview(base: ThemeDefinition, id: string, work: PreviewPicture[], bandColor: string | null,
  fallback?: ThemeDefinition | null, resolve = ownPicture, fillUnmade = false, copyMotion?: ThemeBuild['copyMotion']): ThemeDefinition {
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
    return picture?.choice === 'base' || fillUnmade && picture?.choice !== 'none' ? borrowedPicture(borrowed, key, fallback) : undefined;
  };
  const ambientPaths: NonNullable<ThemeDefinition['ambientPaths']>[number][] = [];
  const ambientArt: NonNullable<ThemeDefinition['ambientArt']>[number][] = [];
  for (const slot of PICTURE_SLOTS) {
    if (slot === 'ambient.sprites' || slot === 'celebration.sprites') {
      const keys = BUILD_PICTURES.filter((key) => key.startsWith(`${slot}.`));
      if (copyMotion && keys.every((key) => chosen.get(key)?.choice === 'base')) {
        pictures[slot] = borrowed.pictures[slot];
        if (slot === 'ambient.sprites') {
          ambientPaths.push(...(borrowed.ambientPaths ?? []));
          ambientArt.push(...(borrowed.ambientArt ?? []));
        }
        continue;
      }
      pictures[slot] = keys.flatMap((key, i) => {
        const url = choose(key);
        if (!url) return [];
        if (slot === 'ambient.sprites') {
          const ownFloat = own.has(url);
          const source = ownFloat ? undefined : copyMotion && base.custom ? themeOf(base.custom.base) :
            [borrowed, fallback].find((theme) => theme?.pictures[slot]?.[i] === url);
          const move = floatMove(base.ambientPackage, i, ownFloat, copyMotion?.original, copyMotion?.pins);
          const ownFlap = ownFloat && chosen.get(key)?.autoFlap ? 'flap' : undefined;
          ambientPaths.push(move && move !== 'automatic' ? move : ownFlap ?? source?.ambientPaths?.[i] ?? 'automatic');
          ambientArt.push(source?.ambientArt?.[i] ?? null);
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
