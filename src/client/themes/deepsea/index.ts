/** Deep Sea: a hidden skeleton (S56g, D-321) until its S57 stage adds the pictures and the frame. */
import { presetMotion } from '../motion.ts';
import { skeletonTheme } from '../skeleton.ts';
import { themeSounds } from '../soundPack.ts';
import { avatar, colors, icons, shape, typography } from './tokens.ts';

export const deepseaTheme = skeletonTheme('deepsea', {
  colors,
  typography,
  shape,
  avatar,
  icons,
  patternOpacity: 0.08,
  motion: {
    celebrate: presetMotion('celebrate', { preset: 'hop', durationMs: 900, easing: 'ease-in-out' }),
    threshold: presetMotion('threshold', { preset: 'slideIn', durationMs: 600, easing: 'ease-out' }),
  },
  ...themeSounds({ root: 392, wave: 'sine', style: 'chimes', scale: 'pentatonic', gain: 0.1, tempo: 0.85 }),
  celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3'] },
  sets: { achievementFrame: 'classic', avatarFamiliesFirst: ['sea', 'animals'] },
});
