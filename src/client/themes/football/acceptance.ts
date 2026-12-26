/** Football: what the Theming 2 brief fixed for it (section 4.1; S57c, D-333), checked against the definition. */
import { SLOTS, type PictureSlot } from '../../../shared/themePackage/slots.ts';
import type { ThemeAcceptance } from '../acceptance.ts';

/** No theme has art for these three: Bramble's own pose stands in (D-320). */
const WITHOUT_ART: readonly PictureSlot[] = ['illustration.lockScreen', 'illustration.threshold', 'illustration.startLesson'];

export const acceptance: ThemeAcceptance = {
  key: 'football',
  skeleton: false,
  level: 'full',
  accent: '#1855a1',
  slots: (Object.keys(SLOTS) as PictureSlot[]).filter((s) => !WITHOUT_ART.includes(s)),
  outline: {
    edge: 'softWave',
    amp: 3,
    ampSmall: 2,
    radius: 14,
    trim: 'stitched',
    trimStyle: { token: 'deco-1', weight: 1.5, opacity: 0.35, offset: 6 },
    trimOn: ['routine'],
    border: { weight: 1, token: 'border' },
    cornerBoxes: ['routine'],
    cornerDialogs: [],
    corner: { side: 'right', size: [48, 56], offset: [12, 12] },
    shadow: 'soft',
    shadowDialog: 'raised',
  },
  counterPieces: true,
  shape: { radiusStudent: '0.875rem', radiusButton: '0.6875rem' },
  fonts: { body: 'system', display: 'friendly' },
  typography: { weightBody: 400, weightStrong: 700, weightHeading: 650, weightDisplay: 650, trackingDisplay: 'normal' },
  avatar: { saturation: 50, lightness: 36, lightnessSmall: 28 },
  icons: { strokeWidth: 2.4, linecap: 'round', linejoin: 'round' },
  sets: { achievementFrame: 'shield', avatarFamiliesFirst: ['animals', 'robots'] },
  celebrationColors: ['accent', 'deco-1', 'deco-2', 'deco-3'],
  motion: { celebrate: { durationMs: 900, easing: 'ease-in-out' }, threshold: { durationMs: 600, easing: 'ease-out' } },
  patternOpacity: 0.28,
  ambientPaths: ['drift', 'drift', 'drift'],
  strip: { position: 40 },
};
