/** Deep Sea: acceptance data of a hidden skeleton (S56g). S57 fills in the level, slots and outline and drops the flag. */
import type { ThemeAcceptance } from '../acceptance.ts';

export const acceptance: ThemeAcceptance = {
  key: 'deepsea',
  skeleton: true,
  level: 'calm',
  accent: '#14647b',
  slots: [],
  outline: null,
  counterPieces: false,
  shape: { radiusStudent: '1.1875rem', radiusButton: '999px' },
  fonts: { body: 'rounded', display: 'rounded' },
  typography: { weightBody: 400, weightStrong: 700, weightHeading: 650, weightDisplay: 650, trackingDisplay: 'normal' },
  avatar: { saturation: 50, lightness: 36, lightnessSmall: 28 },
  icons: { strokeWidth: 2.4, linecap: 'round', linejoin: 'round' },
  sets: { achievementFrame: 'classic', avatarFamiliesFirst: ['sea', 'animals'] },
  celebrationColors: ['accent', 'deco-1', 'deco-2', 'deco-3'],
  motion: { celebrate: { durationMs: 900, easing: 'ease-in-out' }, threshold: { durationMs: 600, easing: 'ease-out' } },
  patternOpacity: 0.08,
};
