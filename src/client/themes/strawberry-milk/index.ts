/** Strawberry Milk: a hidden skeleton (S56g, D-321) until S57f adds the pictures and the frame. */
import { presetMotion } from '../motion.ts';
import { skeletonTheme } from '../skeleton.ts';
import { themeSounds } from '../soundPack.ts';
import { avatar, colors, derivedTokens, icons, shape, typography } from './tokens.ts';

export const strawberryMilkTheme = skeletonTheme('strawberry-milk', {
  colors,
  derivedTokens,
  typography,
  shape,
  avatar,
  icons,
  patternOpacity: 0.08,
  // Motion, sounds, celebration colours and sets of the teacher's own package.
  motion: {
    celebrate: presetMotion('celebrate', { preset: 'hop', durationMs: 900, easing: 'ease-out' }),
    threshold: presetMotion('threshold', { preset: 'rise', durationMs: 600, easing: 'ease-out' }),
  },
  ...themeSounds({ root: 523, wave: 'sine', style: 'musicBox', scale: 'pentatonic', gain: 0.09, tempo: 0.9 }),
  celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3'] },
  sets: { achievementFrame: 'ornament', avatarFamiliesFirst: ['animals', 'mythical'] },
});
