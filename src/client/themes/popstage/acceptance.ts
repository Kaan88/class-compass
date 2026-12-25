/** Pop Stage: acceptance data of a hidden skeleton (S56g). S57 fills in the level, slots and outline and drops the flag. */
import type { ThemeAcceptance } from '../acceptance.ts';

export const acceptance: ThemeAcceptance = {
  key: 'popstage',
  skeleton: true,
  level: 'calm',
  accent: '#5044a4',
  slots: [],
  outline: null,
  counterPieces: false,
  shape: { radiusStudent: '0.6875rem', radiusButton: '0.75rem' },
  fonts: { body: 'rounded', display: 'rounded' },
  typography: { weightBody: 400, weightStrong: 700, weightHeading: 700, weightDisplay: 700, trackingDisplay: 'normal' },
  avatar: { saturation: 50, lightness: 36, lightnessSmall: 28 },
  icons: { strokeWidth: 2.4, linecap: 'round', linejoin: 'round' },
  sets: { achievementFrame: 'star', avatarFamiliesFirst: ['animals', 'mythical'] },
  celebrationColors: ['accent', 'deco-1', 'deco-2', 'deco-3'],
  motion: { celebrate: { durationMs: 900, easing: 'ease-in-out' }, threshold: { durationMs: 600, easing: 'ease-out' } },
  patternOpacity: 0.08,
};
