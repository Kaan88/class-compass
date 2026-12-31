/** Strawberry Milk: what the Theming 2 brief fixed for it (section 4.1; S57f, D-336), checked against the definition. */
import { SLOTS, type PictureSlot } from '../../../shared/themePackage/slots.ts';
import type { ThemeAcceptance } from '../acceptance.ts';

/** No theme has art for these three: Pamuk's own pose stands in (D-320). */
const WITHOUT_ART: readonly PictureSlot[] = ['illustration.lockScreen', 'illustration.threshold', 'illustration.startLesson'];

export const acceptance: ThemeAcceptance = {
  key: 'strawberry-milk',
  level: 'full',
  accent: '#b52488',
  slots: (Object.keys(SLOTS) as PictureSlot[]).filter((s) => !WITHOUT_ART.includes(s)),
  outline: {
    edge: 'scallop',
    amp: 3,
    ampSmall: 2,
    radius: 22,
    trim: 'candyStripe',
    trimStyle: { token: 'accent', token2: 'surface', weight: 2.5, opacity: 0.58, offset: 6 },
    trimOn: ['routine', 'core.timer'],
    border: { weight: 2, token: 'border', strongWeight: 3, strongToken: 'border-strong' },
    cornerBoxes: ['routine', 'core.timer', 'counters'],
    cornerDialogs: ['normal', 'wide'],
    corner: { side: 'right', size: [24, 30], offset: [-6, -6] },
    shadow: 'cushion',
    shadowDialog: 'floating',
  },
  counterPieces: true,
  shape: { radiusStudent: '0.9rem', radiusButton: '0.9rem' },
  fonts: { body: 'friendly', display: 'rounded' },
  typography: { weightBody: 400, weightStrong: 700, weightHeading: 750, weightDisplay: 800, trackingDisplay: '-0.005em' },
  avatar: { saturation: 55, lightness: 38, lightnessSmall: 28 },
  icons: { strokeWidth: 2.2, linecap: 'round', linejoin: 'round' },
  sets: { achievementFrame: 'ornament', avatarFamiliesFirst: ['animals', 'mythical'] },
  celebrationColors: ['accent', 'deco-1', 'deco-2', 'deco-3'],
  motion: { celebrate: { preset: 'wiggle', durationMs: 900, easing: 'ease-out' }, threshold: { durationMs: 600, easing: 'ease-out' } },
  patternOpacity: 0.2,
  ambientPaths: ['fall', 'bob', 'twinkle'],
  ambientArt: [null, { priority: 1 }, { priority: 2 }],
  strip: { strength: 1, position: 85 },
};
