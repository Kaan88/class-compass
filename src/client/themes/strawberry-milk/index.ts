/**
 * Strawberry Milk (S57f, D-336; THM-2, THM-7): a pink meadow with Pamuk the bunny, made again from a teacher's own
 * theme package. A picture theme at Full: icing lobes on the boxes, a candy stripe on the lesson card and the timer,
 * a star at their corner, strawberries that ripen from blossoms as counter pieces, and a daisy, a heart and a sparkle
 * that drift by. The student cards and the top bar stay plain.
 */
import { createElement, useContext } from 'react';
import { ILLUSTRATION_POSE_FALLBACK } from '../../../shared/themePackage/slots.ts';
import { MascotContext, mascotSlot } from '../art.tsx';
import { pictureMascot } from '../mascots/index.tsx';
import { presetMotion } from '../motion.ts';
import { themeSounds } from '../soundPack.ts';
import type { IllustrationName, MascotPose, ThemeDefinition } from '../types.ts';
import { PAMUK_PICTURES, pictures } from './pictures.ts';
import { sceneEdges } from './sceneEdges.ts';
import { avatar, colors, derivedTokens, icons, outline, shape, typography } from './tokens.ts';

/*
 * The definition's drawn slots (`Mascot`, `illustrations`, `Pattern`): this theme never draws them itself, since it
 * has `pictures`. An imported package that takes Strawberry Milk as its `base` or `mascotFrom` does, so they hold the same
 * pictures as SVG images in the slots' own boxes (100×100, 200×140 and the 256 px tile).
 */
const TILE = 256;
const Pamuk = pictureMascot(PAMUK_PICTURES);
/** One mascot everywhere (D-166): a package with a mascot of its own shows that one, never Pamuk. */
const MascotSlot = mascotSlot(Pamuk);
/** The pose of another mascot where Pamuk is painted into the picture (the poses of the drawn themes). */
const PAINTED_POSE = { emptyState: 'thinking', endLesson: 'idle', celebration: 'celebrate' } as const satisfies Partial<Record<IllustrationName, MascotPose>>;
const illustration = (name: IllustrationName) =>
  function StrawberryIllustration() {
    const active = useContext(MascotContext) ?? Pamuk;
    const slot = `illustration.${name}` as const;
    const href = (pictures as Partial<Record<typeof slot, string>>)[slot];
    if (href && active === Pamuk) return createElement('image', { href, x: 30, y: 0, width: 140, height: 140 });
    const pose = ILLUSTRATION_POSE_FALLBACK[slot] ?? PAINTED_POSE[name as keyof typeof PAINTED_POSE];
    return createElement('g', { transform: 'translate(30 0) scale(1.4)' }, createElement(MascotSlot, { pose }));
  };
const HeartPattern = () => createElement('image', { href: pictures.pattern, x: 0, y: 0, width: TILE, height: TILE });
const Nothing = () => null;

export const strawberryMilkTheme: ThemeDefinition = {
  key: 'strawberry-milk',
  labelKey: 'theme.strawberry-milk',
  descriptionKey: 'theme.strawberry-milk.description',
  mascotNameKey: 'theme.strawberry-milk.mascot',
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
  // The tile is opaque and lies over the scene too: stronger, and the leaves and berries turn pale (D-336).
  patternOpacity: 0.2,
  // A pale scene: at full strength. The strip is the berry plant at the bottom left (`stripPart` in THEME_ART); a wide, low
  // one keeps its lowest berry whole. The rainbow and the sun are left out on purpose (D-336).
  stripStrength: 1,
  stripPosition: 85,
  // The rainbow, the sun and the berry plants stay on a 16:9 screen.
  sceneEdges,
  Mascot: Pamuk,
  mascotPictures: PAMUK_PICTURES,
  Decoration: Nothing,
  Pattern: HeartPattern,
  patternSize: TILE,
  illustrations: {
    lockScreen: illustration('lockScreen'),
    emptyState: illustration('emptyState'),
    threshold: illustration('threshold'),
    startLesson: illustration('startLesson'),
    endLesson: illustration('endLesson'),
    celebration: illustration('celebration'),
  },
  // The daisy and the sparkle are carried across; the heart floats up (the order of `ambient.sprites`).
  ambientPaths: ['drift', 'rise', 'drift'],
  // Motion, sounds, celebration colours and sets of the teacher's own package.
  motion: {
    celebrate: presetMotion('celebrate', { preset: 'hop', durationMs: 900, easing: 'ease-out' }),
    threshold: presetMotion('threshold', { preset: 'rise', durationMs: 600, easing: 'ease-out' }),
  },
  ...themeSounds({ root: 523, wave: 'sine', style: 'musicBox', scale: 'pentatonic', gain: 0.09, tempo: 0.9 }),
  celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3'] },
  sets: { achievementFrame: 'ornament', avatarFamiliesFirst: ['animals', 'mythical'] },
};
