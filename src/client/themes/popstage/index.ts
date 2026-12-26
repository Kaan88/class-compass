/**
 * Pop Stage (S57e, D-335; THM-2, THM-7): a concert stage with velvet curtains and warm spotlights, and Luma the rabbit
 * singer. A picture theme at Full: plain straight cards, a thin line inside the timer, a glint at the lesson card's
 * corner, open lamps that turn into stars as counter pieces, spotlights in the top bar where there is room, and a bow,
 * a heart and a twinkle that pass slowly.
 */
import { createElement, useContext } from 'react';
import { ILLUSTRATION_POSE_FALLBACK } from '../../../shared/themePackage/slots.ts';
import { MascotContext, mascotSlot } from '../art.tsx';
import { pictureMascot } from '../mascots/index.tsx';
import { presetMotion } from '../motion.ts';
import { themeSounds } from '../soundPack.ts';
import type { IllustrationName, MascotPose, ThemeDefinition } from '../types.ts';
import { LUMA_PICTURES, pictures } from './pictures.ts';
import { sceneEdges } from './sceneEdges.ts';
import { avatar, colors, derivedTokens, icons, outline, shape, typography } from './tokens.ts';

/*
 * The definition's drawn slots (`Mascot`, `illustrations`, `Pattern`): this theme never draws them itself, since it
 * has `pictures`. An imported package that takes Pop Stage as its `base` or `mascotFrom` does, so they hold the same
 * pictures as SVG images in the slots' own boxes (100×100, 200×140 and the 256 px tile).
 */
const TILE = 256;
const Luma = pictureMascot(LUMA_PICTURES);
/** One mascot everywhere (D-166): a package with a mascot of its own shows that one, never Luma. */
const MascotSlot = mascotSlot(Luma);
/** The pose of another mascot where Luma is painted into the picture (the poses of the drawn themes). */
const PAINTED_POSE = { emptyState: 'thinking', endLesson: 'idle', celebration: 'celebrate' } as const satisfies Partial<Record<IllustrationName, MascotPose>>;
const illustration = (name: IllustrationName) =>
  function PopstageIllustration() {
    const active = useContext(MascotContext) ?? Luma;
    const slot = `illustration.${name}` as const;
    const href = (pictures as Partial<Record<typeof slot, string>>)[slot];
    if (href && active === Luma) return createElement('image', { href, x: 30, y: 0, width: 140, height: 140 });
    const pose = ILLUSTRATION_POSE_FALLBACK[slot] ?? PAINTED_POSE[name as keyof typeof PAINTED_POSE];
    return createElement('g', { transform: 'translate(30 0) scale(1.4)' }, createElement(MascotSlot, { pose }));
  };
const GlintPattern = () => createElement('image', { href: pictures.pattern, x: 0, y: 0, width: TILE, height: TILE });
const Nothing = () => null;

export const popstageTheme: ThemeDefinition = {
  key: 'popstage',
  labelKey: 'theme.popstage',
  descriptionKey: 'theme.popstage.description',
  mascotNameKey: 'theme.popstage.mascot',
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
  patternOpacity: 0.3,
  // The art's own colours: a paler strip lost the curtains on a phone.
  stripStrength: 1,
  stripPosition: 75,
  // The curtains, the spotlights and the speakers stay on a 16:9 screen.
  sceneEdges,
  Mascot: Luma,
  mascotPictures: LUMA_PICTURES,
  Decoration: Nothing,
  Pattern: GlintPattern,
  patternSize: TILE,
  illustrations: {
    lockScreen: illustration('lockScreen'),
    emptyState: illustration('emptyState'),
    threshold: illustration('threshold'),
    startLesson: illustration('startLesson'),
    endLesson: illustration('endLesson'),
    celebration: illustration('celebration'),
  },
  // The bow and the twinkle cross, the heart floats up (the order of `ambient.sprites`).
  ambientPaths: ['drift', 'rise', 'drift'],
  motion: {
    // A dance step on the spot.
    celebrate: presetMotion('celebrate', { preset: 'hop', durationMs: 900, easing: 'ease-in-out' }),
    threshold: presetMotion('threshold', { preset: 'slideIn', durationMs: 600, easing: 'ease-out' }),
  },
  // Clear little bells in D major, like the start of a song.
  ...themeSounds({ root: 587, wave: 'sine', style: 'bells', scale: 'major', gain: 0.09, tempo: 1.1 }),
  celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3'] },
  sets: { achievementFrame: 'star', avatarFamiliesFirst: ['animals', 'mythical'] },
};
