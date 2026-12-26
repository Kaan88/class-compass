/**
 * Deep Sea's pictures (S57b, D-332): one WebP per slot, made from the owner's art by
 * `npm run gen:theme-pictures -- --theme deepsea --from <art folder>` (never edited by hand). Vite hashes and
 * serves them; a file is fetched only when its slot is drawn. Origin: docs/ASSETS.md.
 */
import type { ThemePictures } from '../../../shared/themePackage/slots.ts';
import type { MascotPictures } from '../mascots/index.tsx';
import ambientBubbles from './pictures/ambient.sprites.0.webp';
import ambientFish from './pictures/ambient.sprites.1.webp';
import ambientJellyfish from './pictures/ambient.sprites.2.webp';
import celebrationStarfish from './pictures/celebration.sprites.0.webp';
import celebrationShell from './pictures/celebration.sprites.1.webp';
import celebrationPearl from './pictures/celebration.sprites.2.webp';
import celebrationBubbleBurst from './pictures/celebration.sprites.3.webp';
import counterEmpty from './pictures/counter.empty.webp';
import counterFilled from './pictures/counter.filled.webp';
import cornerAccent from './pictures/frame.cornerAccent.webp';
import allDone from './pictures/illustration.celebration.webp';
import emptyState from './pictures/illustration.emptyState.webp';
import endLesson from './pictures/illustration.endLesson.webp';
import denizCelebrate from './pictures/mascot.celebrate.webp';
import denizCheer from './pictures/mascot.cheer.webp';
import denizIdle from './pictures/mascot.idle.webp';
import denizSleepy from './pictures/mascot.sleepy.webp';
import denizThinking from './pictures/mascot.thinking.webp';
import pattern from './pictures/pattern.webp';
import sceneBack from './pictures/scene.back.webp';
import sceneStrip from './pictures/scene.strip.webp';
import texture from './pictures/texture.webp';
import topBand from './pictures/topBand.webp';

/** Deniz the turtle, by pose. */
export const DENIZ_PICTURES: MascotPictures = { idle: denizIdle, cheer: denizCheer, thinking: denizThinking, celebrate: denizCelebrate, sleepy: denizSleepy };

export const pictures = {
  'mascot.idle': denizIdle,
  'mascot.cheer': denizCheer,
  'mascot.thinking': denizThinking,
  'mascot.celebrate': denizCelebrate,
  'mascot.sleepy': denizSleepy,
  // Lock screen, threshold and start lesson have no art: the engine draws Deniz's own pose there (D-320).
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
  'ambient.sprites': [ambientBubbles, ambientFish, ambientJellyfish],
  'celebration.sprites': [celebrationStarfish, celebrationShell, celebrationPearl, celebrationBubbleBurst],
} as const satisfies ThemePictures;
