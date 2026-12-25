/**
 * Arena's pictures (S57d, D-334): one WebP per slot, made from the owner's art by
 * `npm run gen:theme-pictures -- --theme arena --from <art folder>` (never edited by hand). Vite hashes and
 * serves them; a file is fetched only when its slot is drawn. Origin: docs/ASSETS.md.
 */
import type { ThemePictures } from '../../../shared/themePackage/slots.ts';
import type { MascotPictures } from '../mascots/index.tsx';
import ambientSamara from './pictures/ambient.sprites.0.webp';
import ambientSkipBall from './pictures/ambient.sprites.1.webp';
import ambientSlipstream from './pictures/ambient.sprites.2.webp';
import celebrationBankCup from './pictures/celebration.sprites.0.webp';
import celebrationStreamer from './pictures/celebration.sprites.1.webp';
import celebrationSpinWheel from './pictures/celebration.sprites.2.webp';
import celebrationSpringboard from './pictures/celebration.sprites.3.webp';
import counterEmpty from './pictures/counter.empty.webp';
import counterFilled from './pictures/counter.filled.webp';
import cornerAccent from './pictures/frame.cornerAccent.webp';
import allDone from './pictures/illustration.celebration.webp';
import emptyState from './pictures/illustration.emptyState.webp';
import endLesson from './pictures/illustration.endLesson.webp';
import taviCelebrate from './pictures/mascot.celebrate.webp';
import taviCheer from './pictures/mascot.cheer.webp';
import taviIdle from './pictures/mascot.idle.webp';
import taviSleepy from './pictures/mascot.sleepy.webp';
import taviThinking from './pictures/mascot.thinking.webp';
import pattern from './pictures/pattern.webp';
import sceneBack from './pictures/scene.back.webp';
import sceneStrip from './pictures/scene.strip.webp';
import texture from './pictures/texture.webp';
import topBand from './pictures/topBand.webp';

/** Tavi the court runner, by pose. */
export const TAVI_PICTURES: MascotPictures = { idle: taviIdle, cheer: taviCheer, thinking: taviThinking, celebrate: taviCelebrate, sleepy: taviSleepy };

export const pictures = {
  'mascot.idle': taviIdle,
  'mascot.cheer': taviCheer,
  'mascot.thinking': taviThinking,
  'mascot.celebrate': taviCelebrate,
  'mascot.sleepy': taviSleepy,
  // Lock screen, threshold and start lesson have no art: the engine draws Tavi's own pose there (D-320).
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
  'ambient.sprites': [ambientSamara, ambientSkipBall, ambientSlipstream],
  'celebration.sprites': [celebrationBankCup, celebrationStreamer, celebrationSpinWheel, celebrationSpringboard],
} as const satisfies ThemePictures;
