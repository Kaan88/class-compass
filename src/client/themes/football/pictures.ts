/**
 * Football's pictures (S57c, D-333): one WebP per slot, made from the owner's art by
 * `npm run gen:theme-pictures -- --theme football --from <art folder>` (never edited by hand). Vite hashes and
 * serves them; a file is fetched only when its slot is drawn. Origin: docs/ASSETS.md.
 */
import type { ThemePictures } from '../../../shared/themePackage/slots.ts';
import type { MascotPictures } from '../mascots/index.tsx';
import ambientButterfly from './pictures/ambient.sprites.0.webp';
import ambientDaisy from './pictures/ambient.sprites.1.webp';
import ambientLeaf from './pictures/ambient.sprites.2.webp';
import celebrationBall from './pictures/celebration.sprites.0.webp';
import celebrationGlove from './pictures/celebration.sprites.1.webp';
import celebrationRosette from './pictures/celebration.sprites.2.webp';
import celebrationStreamer from './pictures/celebration.sprites.3.webp';
import counterEmpty from './pictures/counter.empty.webp';
import counterFilled from './pictures/counter.filled.webp';
import cornerAccent from './pictures/frame.cornerAccent.webp';
import allDone from './pictures/illustration.celebration.webp';
import emptyState from './pictures/illustration.emptyState.webp';
import endLesson from './pictures/illustration.endLesson.webp';
import brambleCelebrate from './pictures/mascot.celebrate.webp';
import brambleCheer from './pictures/mascot.cheer.webp';
import brambleIdle from './pictures/mascot.idle.webp';
import brambleSleepy from './pictures/mascot.sleepy.webp';
import brambleThinking from './pictures/mascot.thinking.webp';
import pattern from './pictures/pattern.webp';
import sceneBack from './pictures/scene.back.webp';
import sceneStrip from './pictures/scene.strip.webp';
import texture from './pictures/texture.webp';
import topBand from './pictures/topBand.webp';

/** Bramble the hedgehog, by pose. */
export const BRAMBLE_PICTURES: MascotPictures = { idle: brambleIdle, cheer: brambleCheer, thinking: brambleThinking, celebrate: brambleCelebrate, sleepy: brambleSleepy };

export const pictures = {
  'mascot.idle': brambleIdle,
  'mascot.cheer': brambleCheer,
  'mascot.thinking': brambleThinking,
  'mascot.celebrate': brambleCelebrate,
  'mascot.sleepy': brambleSleepy,
  // Lock screen, threshold and start lesson have no art: the engine draws Bramble's own pose there (D-320).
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
  'ambient.sprites': [ambientButterfly, ambientDaisy, ambientLeaf],
  'celebration.sprites': [celebrationBall, celebrationGlove, celebrationRosette, celebrationStreamer],
} as const satisfies ThemePictures;
