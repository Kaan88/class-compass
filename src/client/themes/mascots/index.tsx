/**
 * Picture mascots of the v1 built-in themes (S52, D-305; Explorer's Compy lives in explorer/pictures/ since S57a): one transparent WebP per pose, 512×512, in the
 * same crop for all five poses of a mascot (`scripts/mascot-pictures.ts`). Vite hashes and serves them;
 * a file is fetched only when a pose is drawn. Original art (docs/ASSETS.md).
 */
import type { ComponentType } from 'react';
import type { MascotPose, MascotProps } from '../types.ts';
import findikIdle from './findik-idle.webp';
import findikCheer from './findik-cheer.webp';
import findikThinking from './findik-thinking.webp';
import findikCelebrate from './findik-celebrate.webp';
import findikSleepy from './findik-sleepy.webp';
import yildizIdle from './yildiz-idle.webp';
import yildizCheer from './yildiz-cheer.webp';
import yildizThinking from './yildiz-thinking.webp';
import yildizCelebrate from './yildiz-celebrate.webp';
import yildizSleepy from './yildiz-sleepy.webp';

/** The pictures of one mascot, by pose. */
export type MascotPictures = Readonly<Record<MascotPose, string>>;

export const FINDIK_PICTURES: MascotPictures = { idle: findikIdle, cheer: findikCheer, thinking: findikThinking, celebrate: findikCelebrate, sleepy: findikSleepy };
export const YILDIZ_PICTURES: MascotPictures = { idle: yildizIdle, cheer: yildizCheer, thinking: yildizThinking, celebrate: yildizCelebrate, sleepy: yildizSleepy };

/** Intrinsic size of every mascot picture (explicit width and height: no layout shift). */
export const MASCOT_PICTURE_SIZE = 512;

/**
 * The mascot body for an illustration (a `<g>` in the 100×100 box every mascot is drawn in): the
 * picture as an SVG `<image>`, so illustrations and `<Mascot>` keep one component type per theme.
 */
export function pictureMascot(pictures: MascotPictures): ComponentType<MascotProps> {
  return function PictureMascotBody({ pose }: MascotProps) {
    return <image href={pictures[pose]} x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid meet" />;
  };
}
