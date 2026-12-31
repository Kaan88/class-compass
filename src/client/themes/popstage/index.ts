/**
 * Pop Stage (S57e, D-335; THM-2, THM-7): a concert stage with velvet curtains and warm spotlights, and Luma the rabbit
 * singer. A picture theme at Full: plain straight cards, a thin line inside the timer, a glint at the lesson card's
 * corner, open lamps that turn into stars as counter pieces, spotlights in the top bar where there is room, and a bow,
 * a heart and a twinkle that pass slowly.
 */
import { presetMotion } from '../motion.ts';
import { themeSounds } from '../soundPack.ts';
import type { ThemeDefinition } from '../types.ts';
import { pictures } from './pictures.ts';
import { sceneEdges } from './sceneEdges.ts';
import { avatar, colors, derivedTokens, icons, outline, shape, typography } from './tokens.ts';

export const popstageTheme: ThemeDefinition = {
  key: 'popstage',
  labelKey: 'theme.popstage',
  descriptionKey: 'theme.popstage.description',
  mascotNameKey: 'theme.popstage.mascot',
  level: 'full',
  pictures,
  outline,
  colors,
  derivedTokens,
  typography,
  shape,
  avatar,
  icons,
  patternOpacity: 0.3,
  // The art's own colours: a paler strip lost the curtains on a phone.
  stripStrength: 1,
  stripPosition: 75,
  // The curtains, the spotlights and the speakers stay on a 16:9 screen.
  sceneEdges,
  // The bow and the twinkle cross, the heart floats up (the order of `ambient.sprites`).
  ambientPaths: ['sway', 'rise', 'twinkle'],
  motion: {
    // A dance step on the spot.
    celebrate: presetMotion('celebrate', { preset: 'dance', durationMs: 900, easing: 'ease-in-out' }),
    threshold: presetMotion('threshold', { preset: 'slideIn', durationMs: 600, easing: 'ease-out' }),
  },
  // Clear little bells in D major, like the start of a song.
  ...themeSounds({ root: 587, wave: 'sine', style: 'bells', scale: 'major', gain: 0.09, tempo: 1.1 }),
  celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3'] },
  sets: { achievementFrame: 'star', avatarFamiliesFirst: ['animals', 'mythical'] },
};
