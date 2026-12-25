/** Arena: a hidden skeleton (S56g, D-321) until its S57 stage adds the pictures and the frame. */
import { presetMotion } from '../motion.ts';
import { skeletonTheme } from '../skeleton.ts';
import { themeSounds } from '../soundPack.ts';
import { avatar, colors, derivedTokens, icons, shape, typography } from './tokens.ts';

export const arenaTheme = skeletonTheme('arena', {
  colors,
  derivedTokens,
  typography,
  shape,
  avatar,
  icons,
  patternOpacity: 0.08,
  motion: {
    celebrate: presetMotion('celebrate', { preset: 'hop', durationMs: 900, easing: 'ease-in-out' }),
    threshold: presetMotion('threshold', { preset: 'slideIn', durationMs: 600, easing: 'ease-out' }),
  },
  ...themeSounds({ root: 523, wave: 'triangle', scale: 'major', gain: 0.11, tempo: 1.2 }),
  celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3'] },
  sets: { achievementFrame: 'star', avatarFamiliesFirst: ['robots', 'space'] },
});
