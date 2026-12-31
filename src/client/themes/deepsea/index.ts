/**
 * Deep Sea (S57b, D-332; THM-2, THM-7): a painted reef with Deniz the turtle. A picture theme at Full: soft
 * waves on the big boxes with a thin line inside them, a shell behind the timer's corner, shells that open on a
 * pearl as counter pieces, pill buttons, bubbles and a jellyfish that rise while a fish swims by.
 */
import { presetMotion } from '../motion.ts';
import { themeSounds } from '../soundPack.ts';
import type { ThemeDefinition } from '../types.ts';
import { pictures } from './pictures.ts';
import { avatar, colors, derivedTokens, icons, outline, shape, typography } from './tokens.ts';

export const deepseaTheme: ThemeDefinition = {
  key: 'deepsea',
  labelKey: 'theme.deepsea',
  descriptionKey: 'theme.deepsea.description',
  mascotNameKey: 'theme.deepsea.mascot',
  level: 'full',
  pictures,
  outline,
  colors,
  derivedTokens,
  typography,
  shape,
  avatar,
  icons,
  patternOpacity: 0.28,
  // Bubbles and the jellyfish rise, the fish swims across (the order of `ambient.sprites`).
  ambientPaths: ['rise', 'swim', 'pulse'],
  ambientArt: [null, { facing: 'right' }],
  motion: {
    // A hop with a slow start and end, like a push off the sea floor.
    celebrate: presetMotion('celebrate', { preset: 'wiggle', durationMs: 900, easing: 'ease-in-out' }),
    threshold: presetMotion('threshold', { preset: 'slideIn', durationMs: 600, easing: 'ease-out' }),
  },
  // Low, slow chimes in a pentatonic scale, like a buoy bell under water.
  ...themeSounds({ root: 392, wave: 'sine', style: 'chimes', scale: 'pentatonic', gain: 0.1, tempo: 0.85 }),
  celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3'] },
  sets: { achievementFrame: 'classic', avatarFamiliesFirst: ['sea', 'animals'] },
};
