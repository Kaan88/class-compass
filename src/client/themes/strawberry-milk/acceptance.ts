/** Strawberry Milk: acceptance data of a hidden skeleton (S56g). S57f fills in the level, slots and outline and drops the flag. */
import type { ThemeAcceptance } from '../acceptance.ts';

export const acceptance: ThemeAcceptance = {
  key: 'strawberry-milk',
  skeleton: true,
  level: 'calm',
  accent: '#b52488',
  slots: [],
  outline: null,
  counterPieces: false,
  shape: { radiusStudent: '0.9rem', radiusButton: '0.9rem' },
  fonts: { body: 'friendly', display: 'rounded' },
  typography: { weightBody: 400, weightStrong: 700, weightHeading: 750, weightDisplay: 800, trackingDisplay: '-0.005em' },
  avatar: { saturation: 55, lightness: 38, lightnessSmall: 28 },
  icons: { strokeWidth: 2.2, linecap: 'round', linejoin: 'round' },
  sets: { achievementFrame: 'ornament', avatarFamiliesFirst: ['animals', 'mythical'] },
  celebrationColors: ['accent', 'deco-1', 'deco-2', 'deco-3'],
  motion: { celebrate: { durationMs: 900, easing: 'ease-out' }, threshold: { durationMs: 600, easing: 'ease-out' } },
  patternOpacity: 0.08,
};
