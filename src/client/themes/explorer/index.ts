/** Explorer (THM-2; S57a, D-331): maps, a compass and warm paper, drawn with pictures and an engine frame. */
import { presetMotion } from '../motion.ts';
import { themeSounds } from '../soundPack.ts';
import type { ThemeDefinition } from '../types.ts';
import { LENT_PATTERN_SIZE, LentDecoration, lentIllustrations, LentMascot, LentPattern } from './lent.tsx';
import { COMPY_PICTURES, explorerPictures } from './pictures.ts';
import { avatar, colors, derivedTokens, icons, shape, typography } from './tokens.ts';

export const explorerTheme: ThemeDefinition = {
  key: 'explorer',
  labelKey: 'theme.explorer',
  descriptionKey: 'theme.explorer.description',
  mascotNameKey: 'theme.explorer.mascot',
  colors,
  derivedTokens,
  typography,
  shape,
  avatar,
  icons,
  level: 'full',
  pictures: explorerPictures,
  patternOpacity: 0.3,
  // On a wide screen the strip shows only a third of the scene's height: here the tree crowns are whole, the tent
  // stands in the sand, and the rocks at the very foot stay out.
  stripPosition: 76,
  // Torn paper tops with a stitched seam on the four big boxes; the compass sits behind the lesson card.
  outline: {
    radius: 11,
    edge: 'deckled',
    amp: 5,
    ampSmall: 2,
    border: { weight: 1, token: 'border' },
    shadow: 'soft',
    shadowDialog: 'raised',
    trim: { preset: 'stitched', token: 'border-strong', weight: 1.5, opacity: 0.55, offset: 6 },
    trimOn: ['routine', 'core.timer', 'counters', 'classPointsBoard'],
    cornerAccent: { boxes: ['routine'], dialogs: [], side: 'left', size: 44, dx: 0, dy: 0 },
  },
  // The paper plane, the leaf and the bird all cross the sky.
  ambientPaths: ['drift', 'drift', 'drift'],
  motion: {
    // A hop with a little wobble, like reaching the top of a hill.
    celebrate: presetMotion('celebrate', { preset: 'hop', durationMs: 900, easing: 'ease-in-out' }),
    // Slides in from the side like a map being unrolled.
    threshold: presetMotion('threshold', { preset: 'slideIn', durationMs: 600, easing: 'ease-out' }),
  },
  // Wooden marimba fanfares in C major, like a camp-fire song at the summit (S17b style).
  ...themeSounds({ root: 523, wave: 'triangle', style: 'marimba', scale: 'major', gain: 0.11 }, {
    timeUp: [
      { freq: 523, at: 0, dur: 450, type: 'triangle', gain: 0.12 },
      { freq: 659, at: 380, dur: 600, type: 'triangle', gain: 0.1 },
      { freq: 784, at: 760, dur: 700, type: 'triangle', gain: 0.1 },
    ],
  }),
  celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3'] },
  sets: { achievementFrame: 'shield', avatarFamiliesFirst: ['space', 'animals'] },
  // The v1 slots, only for imported themes based on Explorer (until S58a).
  Mascot: LentMascot,
  mascotPictures: COMPY_PICTURES,
  Decoration: LentDecoration,
  decoOpacity: 0.22,
  Pattern: LentPattern,
  patternSize: LENT_PATTERN_SIZE,
  illustrations: lentIllustrations,
};
