/** Deep Sea: what the Theming 2 brief fixed for it (section 4.1; S57b, D-332), checked against the definition. */
import { SLOTS, type PictureSlot } from '../../../shared/themePackage/slots.ts';
import type { ThemeAcceptance } from '../acceptance.ts';

/** No theme has art for these three: Deniz's own pose stands in (D-320). */
const WITHOUT_ART: readonly PictureSlot[] = ['illustration.lockScreen', 'illustration.threshold', 'illustration.startLesson'];

export const acceptance: ThemeAcceptance = {
  key: 'deepsea',
  level: 'full',
  accent: '#14647b',
  slots: (Object.keys(SLOTS) as PictureSlot[]).filter((s) => !WITHOUT_ART.includes(s)),
  outline: {
    edge: 'softWave',
    amp: 5,
    ampSmall: 2,
    radius: 19,
    trim: 'solid',
    trimStyle: { token: 'level-edge-0', weight: 1.5, opacity: 0.55, offset: 6 },
    trimOn: ['routine', 'core.timer', 'counters', 'classPointsBoard'],
    border: { weight: 1, token: 'border' },
    cornerBoxes: ['core.timer'],
    cornerDialogs: [],
    corner: { side: 'right', size: [40, 44] },
    shadow: 'cushion',
    shadowDialog: 'floating',
  },
  counterPieces: true,
  shape: { radiusStudent: '1.1875rem', radiusButton: '999px' },
  fonts: { body: 'rounded', display: 'rounded' },
  typography: { weightBody: 400, weightStrong: 700, weightHeading: 650, weightDisplay: 650, trackingDisplay: 'normal' },
  avatar: { saturation: 50, lightness: 36, lightnessSmall: 28 },
  icons: { strokeWidth: 2.4, linecap: 'round', linejoin: 'round' },
  sets: { achievementFrame: 'classic', avatarFamiliesFirst: ['sea', 'animals'] },
  celebrationColors: ['accent', 'deco-1', 'deco-2', 'deco-3'],
  motion: { celebrate: { preset: 'wiggle', durationMs: 900, easing: 'ease-in-out' }, threshold: { durationMs: 600, easing: 'ease-out' } },
  patternOpacity: 0.28,
  ambientPaths: ['rise', 'swim', 'pulse'],
  ambientArt: [null, { facing: 'right' }],
};
