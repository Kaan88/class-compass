/**
 * Deep Sea (S57b, D-332; THM-2, THM-7): a painted reef with Deniz the turtle. A picture theme at Full: soft
 * waves on the big boxes with a thin line inside them, a shell behind the timer's corner, shells that open on a
 * pearl as counter pieces, pill buttons, bubbles and a jellyfish that rise while a fish swims by.
 */
import { createElement } from 'react';
import { ILLUSTRATION_POSE_FALLBACK } from '../../../shared/themePackage/slots.ts';
import { pictureMascot } from '../mascots/index.tsx';
import { presetMotion } from '../motion.ts';
import { themeSounds } from '../soundPack.ts';
import type { IllustrationName, ThemeDefinition } from '../types.ts';
import { DENIZ_PICTURES, pictures } from './pictures.ts';
import { avatar, colors, derivedTokens, icons, outline, shape, typography } from './tokens.ts';

/*
 * The definition's drawn slots (`Mascot`, `illustrations`, `Pattern`): this theme never draws them itself, since it
 * has `pictures`. An imported package that takes Deep Sea as its `base` or `mascotFrom` does, so they hold the same
 * pictures as SVG images in the slots' own boxes (100×100, 200×140 and the 256 px tile).
 */
const TILE = 256;
const illustration = (name: IllustrationName) =>
  function DeepSeaIllustration() {
    const slot = `illustration.${name}` as const;
    const href = (pictures as Partial<Record<typeof slot, string>>)[slot] ?? DENIZ_PICTURES[ILLUSTRATION_POSE_FALLBACK[slot] ?? 'idle'];
    return createElement('image', { href, x: 30, y: 0, width: 140, height: 140 });
  };
const ShellPattern = () => createElement('image', { href: pictures.pattern, x: 0, y: 0, width: TILE, height: TILE });
const Nothing = () => null;

export const deepseaTheme: ThemeDefinition = {
  key: 'deepsea',
  labelKey: 'theme.deepsea',
  descriptionKey: 'theme.deepsea.description',
  mascotNameKey: 'theme.deepsea.mascot',
  level: 'full',
  pictures,
  outline,
  colors,
  derivedTokens,
  typography,
  shape,
  avatar,
  icons,
  decoOpacity: 0,
  patternOpacity: 0.15,
  Mascot: pictureMascot(DENIZ_PICTURES),
  mascotPictures: DENIZ_PICTURES,
  Decoration: Nothing,
  Pattern: ShellPattern,
  patternSize: TILE,
  illustrations: {
    lockScreen: illustration('lockScreen'),
    emptyState: illustration('emptyState'),
    threshold: illustration('threshold'),
    startLesson: illustration('startLesson'),
    endLesson: illustration('endLesson'),
    celebration: illustration('celebration'),
  },
  // Bubbles and the jellyfish rise, the fish swims across (the order of `ambient.sprites`).
  ambientPaths: ['rise', 'drift', 'rise'],
  motion: {
    // A hop with a slow start and end, like a push off the sea floor.
    celebrate: presetMotion('celebrate', { preset: 'hop', durationMs: 900, easing: 'ease-in-out' }),
    threshold: presetMotion('threshold', { preset: 'slideIn', durationMs: 600, easing: 'ease-out' }),
  },
  // Low, slow chimes in a pentatonic scale, like a buoy bell under water.
  ...themeSounds({ root: 392, wave: 'sine', style: 'chimes', scale: 'pentatonic', gain: 0.1, tempo: 0.85 }),
  celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3'] },
  sets: { achievementFrame: 'classic', avatarFamiliesFirst: ['sea', 'animals'] },
};
