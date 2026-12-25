/**
 * Explorer's pictures (S57a, D-331): slot → file, made by `npm run gen:theme-pictures -- --theme explorer`
 * (docs/ASSETS.md says where the art comes from). Compy's five poses are the S52 files, moved here unchanged.
 * Lock screen, threshold and start lesson have no art: they draw Compy (brief choice 6).
 */
import type { ThemePictures } from '../../../shared/themePackage/slots.ts';
import type { MascotPictures } from '../mascots/index.tsx';
import ambientPlane from './pictures/ambient.sprites.0.webp';
import ambientLeaf from './pictures/ambient.sprites.1.webp';
import ambientBird from './pictures/ambient.sprites.2.webp';
import celebrationStar from './pictures/celebration.sprites.0.webp';
import celebrationMapPin from './pictures/celebration.sprites.1.webp';
import celebrationCompass from './pictures/celebration.sprites.2.webp';
import celebrationConfetti from './pictures/celebration.sprites.3.webp';
import counterEmpty from './pictures/counter.empty.webp';
import counterFilled from './pictures/counter.filled.webp';
import cornerAccent from './pictures/frame.cornerAccent.webp';
import allDoneCelebration from './pictures/illustration.celebration.webp';
import nothingHereYet from './pictures/illustration.emptyState.webp';
import allDoneEndLesson from './pictures/illustration.endLesson.webp';
import celebrate from './pictures/mascot.celebrate.webp';
import cheer from './pictures/mascot.cheer.webp';
import idle from './pictures/mascot.idle.webp';
import sleepy from './pictures/mascot.sleepy.webp';
import thinking from './pictures/mascot.thinking.webp';
import pattern from './pictures/pattern.webp';
import sceneBack from './pictures/scene.back.webp';
import sceneStrip from './pictures/scene.strip.webp';
import texture from './pictures/texture.webp';
import topBand from './pictures/topBand.webp';

/** Compy by pose, also for an imported theme that borrows the mascot (until S58a). */
export const COMPY_PICTURES: MascotPictures = { idle, cheer, thinking, celebrate, sleepy };

export const explorerPictures: ThemePictures = {
  'mascot.idle': idle,
  'mascot.cheer': cheer,
  'mascot.thinking': thinking,
  'mascot.celebrate': celebrate,
  'mascot.sleepy': sleepy,
  'illustration.emptyState': nothingHereYet,
  'illustration.endLesson': allDoneEndLesson,
  'illustration.celebration': allDoneCelebration,
  'scene.back': sceneBack,
  'scene.strip': sceneStrip,
  pattern,
  texture,
  topBand,
  'counter.empty': counterEmpty,
  'counter.filled': counterFilled,
  'frame.cornerAccent': cornerAccent,
  'ambient.sprites': [ambientPlane, ambientLeaf, ambientBird],
  'celebration.sprites': [celebrationStar, celebrationMapPin, celebrationCompass, celebrationConfetti],
};
