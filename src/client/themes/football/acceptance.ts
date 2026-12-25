/** Football: acceptance data of a hidden skeleton (S56g). S57 fills in the level, slots and outline and drops the flag. */
import type { ThemeAcceptance } from '../acceptance.ts';

export const acceptance: ThemeAcceptance = {
  key: 'football',
  skeleton: true,
  level: 'calm',
  accent: '#1855a1',
  slots: [],
  outline: null,
  counterPieces: false,
  shape: { radiusStudent: '0.875rem', radiusButton: '0.6875rem' },
  fonts: { body: 'friendly', display: 'friendly' },
  typography: { weightBody: 400, weightStrong: 700, weightHeading: 650, weightDisplay: 650, trackingDisplay: 'normal' },
  avatar: { saturation: 50, lightness: 36, lightnessSmall: 28 },
  icons: { strokeWidth: 2.4, linecap: 'round', linejoin: 'round' },
  sets: { achievementFrame: 'shield', avatarFamiliesFirst: ['animals', 'robots'] },
  celebrationColors: ['accent', 'deco-1', 'deco-2', 'deco-3'],
  motion: { celebrate: { durationMs: 900, easing: 'ease-in-out' }, threshold: { durationMs: 600, easing: 'ease-out' } },
  patternOpacity: 0.08,
};
