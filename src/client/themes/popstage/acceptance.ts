/** Pop Stage: what the Theming 2 brief fixed for it (section 4.1; S57e, D-335), checked against the definition. */
import { SLOTS, type PictureSlot } from '../../../shared/themePackage/slots.ts';
import type { ThemeAcceptance } from '../acceptance.ts';

/** No theme has art for these three: Luma's own pose stands in (D-320). */
const WITHOUT_ART: readonly PictureSlot[] = ['illustration.lockScreen', 'illustration.threshold', 'illustration.startLesson'];

export const acceptance: ThemeAcceptance = {
  key: 'popstage',
  skeleton: false,
  level: 'full',
  accent: '#5044a4',
  slots: (Object.keys(SLOTS) as PictureSlot[]).filter((s) => !WITHOUT_ART.includes(s)),
  outline: {
    edge: 'straight',
    amp: 0,
    ampSmall: 0,
    radius: 18,
    trim: 'solid',
    trimStyle: { token: 'deco-1', weight: 1.5, opacity: 0.55, offset: 5 },
    trimOn: ['core.timer'],
    border: { weight: 1, token: 'border' },
    cornerBoxes: ['routine'],
    cornerDialogs: [],
    corner: { side: 'right', size: [46, 46], offset: [0, -5] },
    shadow: 'cushion',
    shadowDialog: 'floating',
  },
  counterPieces: true,
  shape: { radiusStudent: '0.6875rem', radiusButton: '0.75rem' },
  fonts: { body: 'rounded', display: 'rounded' },
  typography: { weightBody: 400, weightStrong: 700, weightHeading: 700, weightDisplay: 700, trackingDisplay: 'normal' },
  avatar: { saturation: 50, lightness: 36, lightnessSmall: 28 },
  icons: { strokeWidth: 2.4, linecap: 'round', linejoin: 'round' },
  sets: { achievementFrame: 'star', avatarFamiliesFirst: ['animals', 'mythical'] },
  celebrationColors: ['accent', 'deco-1', 'deco-2', 'deco-3'],
  motion: { celebrate: { durationMs: 900, easing: 'ease-in-out' }, threshold: { durationMs: 600, easing: 'ease-out' } },
  patternOpacity: 0.3,
  ambientPaths: ['drift', 'rise', 'drift'],
  strip: { strength: 1, position: 75 },
};
