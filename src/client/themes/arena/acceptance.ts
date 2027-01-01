/** Arena: the Theming 2 brief (section 4.1; D-334), with the court-line trim from D-374. */
import { SLOTS, type PictureSlot } from '../../../shared/themePackage/slots.ts';
import type { ThemeAcceptance } from '../acceptance.ts';

/** No theme has art for these three: Tavi's own pose stands in (D-320). */
const WITHOUT_ART: readonly PictureSlot[] = ['illustration.lockScreen', 'illustration.threshold', 'illustration.startLesson'];

export const acceptance: ThemeAcceptance = {
  key: 'arena',
  level: 'full',
  accent: '#3045b8',
  slots: (Object.keys(SLOTS) as PictureSlot[]).filter((s) => !WITHOUT_ART.includes(s)),
  outline: {
    edge: 'straight',
    amp: 0,
    ampSmall: 0,
    radius: 16,
    trim: 'dashed',
    trimStyle: { token: 'deco-1', weight: 1.5, opacity: 0.35, offset: 6 },
    trimOn: ['routine'],
    border: { weight: 1, token: 'border' },
    // The brief's lesson card has the timer 8 px beside it, which cut the bumper's leg (D-334, 2026-12-26).
    cornerBoxes: ['core.timer'],
    cornerDialogs: [],
    corner: { side: 'right', size: [44, 48], offset: [2, 0] },
    shadow: 'soft',
    shadowDialog: 'raised',
  },
  counterPieces: true,
  shape: { radiusStudent: '0.625rem', radiusButton: '0.625rem' },
  fonts: { body: 'clean', display: 'clean' },
  typography: { weightBody: 400, weightStrong: 700, weightHeading: 750, weightDisplay: 750, trackingDisplay: 'normal' },
  avatar: { saturation: 50, lightness: 36, lightnessSmall: 28 },
  icons: { strokeWidth: 2.4, linecap: 'round', linejoin: 'round' },
  sets: { achievementFrame: 'star', avatarFamiliesFirst: ['robots', 'space'] },
  celebrationColors: ['accent', 'deco-1', 'deco-2', 'deco-3'],
  motion: { celebrate: { preset: 'doubleJump', durationMs: 900, easing: 'ease-in-out' }, threshold: { durationMs: 600, easing: 'ease-out' } },
  patternOpacity: 0.2,
  ambientPaths: ['flap', 'spin', 'drift'],
  strip: { position: 92 },
};
