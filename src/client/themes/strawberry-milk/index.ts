/**
 * Strawberry Milk (S57f, D-336; THM-2, THM-7): a pink meadow with Pamuk the bunny, made again from a teacher's own
 * theme package. A picture theme at Full: icing lobes on the boxes, a candy stripe on the lesson card and the timer,
 * a star at their corner, strawberries that ripen from blossoms as counter pieces, and a daisy, a heart and a sparkle
 * that drift by. The student cards and the top bar stay plain.
 */
import { presetMotion } from '../motion.ts';
import { themeSounds } from '../soundPack.ts';
import type { ThemeDefinition } from '../types.ts';
import { pictures } from './pictures.ts';
import { sceneEdges } from './sceneEdges.ts';
import { avatar, colors, derivedTokens, icons, outline, shape, typography } from './tokens.ts';

export const strawberryMilkTheme: ThemeDefinition = {
  key: 'strawberry-milk',
  labelKey: 'theme.strawberry-milk',
  descriptionKey: 'theme.strawberry-milk.description',
  mascotNameKey: 'theme.strawberry-milk.mascot',
  level: 'full',
  pictures,
  outline,
  colors,
  derivedTokens,
  typography,
  shape,
  avatar,
  icons,
  // The tile is opaque and lies over the scene too: stronger, and the leaves and berries turn pale (D-336).
  patternOpacity: 0.2,
  // A pale scene: at full strength. The strip is the berry plant at the bottom left (`stripPart` in THEME_ART); a wide, low
  // one keeps its lowest berry whole. The rainbow and the sun are left out on purpose (D-336).
  stripStrength: 1,
  stripPosition: 85,
  // The rainbow, the sun and the berry plants stay on a 16:9 screen.
  sceneEdges,
  // The daisy and the sparkle are carried across; the heart floats up (the order of `ambient.sprites`).
  ambientPaths: ['fall', 'bob', 'twinkle'],
  ambientArt: [null, { priority: 1 }, { priority: 2 }],
  // Motion, sounds, celebration colours and sets of the teacher's own package.
  motion: {
    celebrate: presetMotion('celebrate', { preset: 'wiggle', durationMs: 900, easing: 'ease-out' }),
    threshold: presetMotion('threshold', { preset: 'rise', durationMs: 600, easing: 'ease-out' }),
  },
  ...themeSounds({ root: 523, wave: 'sine', style: 'musicBox', scale: 'pentatonic', gain: 0.09, tempo: 0.9 }),
  celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3'] },
  sets: { achievementFrame: 'ornament', avatarFamiliesFirst: ['animals', 'mythical'] },
};
