/**
 * Football (S57c, D-333; THM-2, THM-7): a school pitch on a sunny day with Bramble the hedgehog in goalkeeper's
 * gloves. A picture theme at Full: a soft wave and a stitched seam on the lesson card with a daisy at its corner,
 * footballs that land in a goal as counter pieces, bunting in the top bar where there is room, and a butterfly, a
 * daisy and a leaf that drift by.
 */
import { presetMotion } from '../motion.ts';
import { themeSounds } from '../soundPack.ts';
import type { ThemeDefinition } from '../types.ts';
import { pictures } from './pictures.ts';
import { sceneEdges } from './sceneEdges.ts';
import { avatar, colors, derivedTokens, icons, outline, shape, typography } from './tokens.ts';

export const footballTheme: ThemeDefinition = {
  key: 'football',
  labelKey: 'theme.football',
  descriptionKey: 'theme.football.description',
  mascotNameKey: 'theme.football.mascot',
  level: 'full',
  pictures,
  outline,
  colors,
  derivedTokens,
  typography,
  shape,
  avatar,
  icons,
  // The tile lies over the scene: the pitch then shows at 72 %, the strength of the art notes.
  patternOpacity: 0.28,
  // On a wide screen the strip shows only a third of the scene's height: here the trees, the hills and a whole goal.
  stripPosition: 40,
  // Both goals, the trees and the bunting stay on a 16:9 screen.
  sceneEdges,
  // The butterfly, the daisy and the leaf are all carried across by the wind (the order of `ambient.sprites`).
  ambientPaths: ['drift', 'drift', 'drift'],
  motion: {
    // A hop on the spot, like a goalkeeper who saved the ball.
    celebrate: presetMotion('celebrate', { preset: 'hop', durationMs: 900, easing: 'ease-in-out' }),
    threshold: presetMotion('threshold', { preset: 'slideIn', durationMs: 600, easing: 'ease-out' }),
  },
  // A quick wooden marimba in a pentatonic scale, like a clapping song from the side line.
  ...themeSounds({ root: 440, wave: 'triangle', style: 'marimba', scale: 'pentatonic', gain: 0.11, tempo: 1.1 }),
  celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3'] },
  sets: { achievementFrame: 'shield', avatarFamiliesFirst: ['animals', 'robots'] },
};
