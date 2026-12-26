/**
 * Pop Stage's pictures (S57e, D-335): one WebP per slot, made from the owner's art by
 * `npm run gen:theme-pictures -- --theme popstage --from <theme-spike folder>` (the parent of `popstage2`).
 * Never edited by hand. Vite serves hashed files, and the classroom worker caches them for offline use.
 * Origin: docs/ASSETS.md.
 */
import type { ThemePictures } from '../../../shared/themePackage/slots.ts';
import type { MascotPictures } from '../mascots/index.tsx';
import ambientBow from './pictures/ambient.sprites.0.webp';
import ambientHeart from './pictures/ambient.sprites.1.webp';
import ambientTwinkle from './pictures/ambient.sprites.2.webp';
import celebrationStar from './pictures/celebration.sprites.0.webp';
import celebrationHeart from './pictures/celebration.sprites.1.webp';
import celebrationLightStick from './pictures/celebration.sprites.2.webp';
import celebrationConfetti from './pictures/celebration.sprites.3.webp';
import counterEmpty from './pictures/counter.empty.webp';
import counterFilled from './pictures/counter.filled.webp';
import cornerAccent from './pictures/frame.cornerAccent.webp';
import allDone from './pictures/illustration.celebration.webp';
import emptyState from './pictures/illustration.emptyState.webp';
import endLesson from './pictures/illustration.endLesson.webp';
import lumaCelebrate from './pictures/mascot.celebrate.webp';
import lumaCheer from './pictures/mascot.cheer.webp';
import lumaIdle from './pictures/mascot.idle.webp';
import lumaSleepy from './pictures/mascot.sleepy.webp';
import lumaThinking from './pictures/mascot.thinking.webp';
import pattern from './pictures/pattern.webp';
import sceneBack from './pictures/scene.back.webp';
import sceneStrip from './pictures/scene.strip.webp';
import texture from './pictures/texture.webp';
import topBand from './pictures/topBand.webp';

/** Luma the rabbit singer, by pose. */
export const LUMA_PICTURES: MascotPictures = { idle: lumaIdle, cheer: lumaCheer, thinking: lumaThinking, celebrate: lumaCelebrate, sleepy: lumaSleepy };

export const pictures = {
  'mascot.idle': lumaIdle,
  'mascot.cheer': lumaCheer,
  'mascot.thinking': lumaThinking,
  'mascot.celebrate': lumaCelebrate,
  'mascot.sleepy': lumaSleepy,
  // Lock screen, threshold and start lesson have no art: the engine draws Luma's own pose there (D-320).
  'illustration.emptyState': emptyState,
  'illustration.endLesson': endLesson,
  'illustration.celebration': allDone,
  'scene.back': sceneBack,
  'scene.strip': sceneStrip,
  pattern,
  texture,
  topBand,
  'counter.empty': counterEmpty,
  'counter.filled': counterFilled,
  'frame.cornerAccent': cornerAccent,
  'ambient.sprites': [ambientBow, ambientHeart, ambientTwinkle],
  'celebration.sprites': [celebrationStar, celebrationHeart, celebrationLightStick, celebrationConfetti],
} as const satisfies ThemePictures;
