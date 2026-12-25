/**
 * Strawberry Milk's pictures (S57f, D-336): one WebP per slot, made from the owner's art by
 * `npm run gen:theme-pictures -- --theme strawberry-milk --from <art folder>` (never edited by hand). Vite hashes and
 * serves them; a file is fetched only when its slot is drawn. Origin: docs/ASSETS.md.
 */
import type { ThemePictures } from '../../../shared/themePackage/slots.ts';
import type { MascotPictures } from '../mascots/index.tsx';
import ambientDaisy from './pictures/ambient.sprites.0.webp';
import ambientHeart from './pictures/ambient.sprites.1.webp';
import ambientSparkle from './pictures/ambient.sprites.2.webp';
import celebrationBow from './pictures/celebration.sprites.0.webp';
import celebrationRibbon from './pictures/celebration.sprites.1.webp';
import celebrationStar from './pictures/celebration.sprites.2.webp';
import celebrationStrawberries from './pictures/celebration.sprites.3.webp';
import counterEmpty from './pictures/counter.empty.webp';
import counterFilled from './pictures/counter.filled.webp';
import cornerAccent from './pictures/frame.cornerAccent.webp';
import allDone from './pictures/illustration.celebration.webp';
import emptyState from './pictures/illustration.emptyState.webp';
import endLesson from './pictures/illustration.endLesson.webp';
import pamukCelebrate from './pictures/mascot.celebrate.webp';
import pamukCheer from './pictures/mascot.cheer.webp';
import pamukIdle from './pictures/mascot.idle.webp';
import pamukSleepy from './pictures/mascot.sleepy.webp';
import pamukThinking from './pictures/mascot.thinking.webp';
import pattern from './pictures/pattern.webp';
import sceneBack from './pictures/scene.back.webp';
import sceneStrip from './pictures/scene.strip.webp';
import texture from './pictures/texture.webp';
import topBand from './pictures/topBand.webp';

/** Pamuk the bunny, by pose. */
export const PAMUK_PICTURES: MascotPictures = { idle: pamukIdle, cheer: pamukCheer, thinking: pamukThinking, celebrate: pamukCelebrate, sleepy: pamukSleepy };

export const pictures = {
  'mascot.idle': pamukIdle,
  'mascot.cheer': pamukCheer,
  'mascot.thinking': pamukThinking,
  'mascot.celebrate': pamukCelebrate,
  'mascot.sleepy': pamukSleepy,
  // Lock screen, threshold and start lesson have no art: the engine draws Pamuk's own pose there (D-320).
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
  'ambient.sprites': [ambientDaisy, ambientHeart, ambientSparkle],
  'celebration.sprites': [celebrationBow, celebrationRibbon, celebrationStar, celebrationStrawberries],
} as const satisfies ThemePictures;
