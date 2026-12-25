/** Arena: acceptance data of a hidden skeleton (S56g). S57 fills in the level, slots and outline and drops the flag. */
import type { ThemeAcceptance } from '../acceptance.ts';

export const acceptance: ThemeAcceptance = {
  key: 'arena',
  skeleton: true,
  level: 'calm',
  accent: '#3045b8',
  slots: [],
  outline: null,
  counterPieces: false,
  shape: { radiusStudent: '0.625rem', radiusButton: '0.625rem' },
  fonts: { body: 'clean', display: 'clean' },
  typography: { weightBody: 400, weightStrong: 700, weightHeading: 750, weightDisplay: 750, trackingDisplay: 'normal' },
  avatar: { saturation: 50, lightness: 36, lightnessSmall: 28 },
  icons: { strokeWidth: 2.4, linecap: 'round', linejoin: 'round' },
  sets: { achievementFrame: 'star', avatarFamiliesFirst: ['robots', 'space'] },
  celebrationColors: ['accent', 'deco-1', 'deco-2', 'deco-3'],
  motion: { celebrate: { durationMs: 900, easing: 'ease-in-out' }, threshold: { durationMs: 600, easing: 'ease-out' } },
  patternOpacity: 0.08,
};
