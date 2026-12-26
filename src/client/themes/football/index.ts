/**
 * Football (S57c, D-333; THM-2, THM-7): a school pitch on a sunny day with Bramble the hedgehog in goalkeeper's
 * gloves. A picture theme at Full: a soft wave and a stitched seam on the lesson card with a daisy at its corner,
 * footballs that land in a goal as counter pieces, bunting in the top bar where there is room, and a butterfly, a
 * daisy and a leaf that drift by.
 */
import { createElement, useContext } from 'react';
import { ILLUSTRATION_POSE_FALLBACK } from '../../../shared/themePackage/slots.ts';
import { MascotContext, mascotSlot } from '../art.tsx';
import { pictureMascot } from '../mascots/index.tsx';
import { presetMotion } from '../motion.ts';
import { themeSounds } from '../soundPack.ts';
import type { IllustrationName, MascotPose, ThemeDefinition } from '../types.ts';
import { BRAMBLE_PICTURES, pictures } from './pictures.ts';
import { sceneEdges } from './sceneEdges.ts';
import { avatar, colors, derivedTokens, icons, outline, shape, typography } from './tokens.ts';

/*
 * The definition's drawn slots (`Mascot`, `illustrations`, `Pattern`): this theme never draws them itself, since it
 * has `pictures`. An imported package that takes Football as its `base` or `mascotFrom` does, so they hold the same
 * pictures as SVG images in the slots' own boxes (100×100, 200×140 and the 256 px tile).
 */
const TILE = 256;
const Bramble = pictureMascot(BRAMBLE_PICTURES);
/** One mascot everywhere (D-166): a package with a mascot of its own shows that one, never Bramble. */
const MascotSlot = mascotSlot(Bramble);
/** The pose of another mascot where Bramble is painted into the picture (the poses of the drawn themes). */
const PAINTED_POSE = { emptyState: 'thinking', endLesson: 'idle', celebration: 'celebrate' } as const satisfies Partial<Record<IllustrationName, MascotPose>>;
const illustration = (name: IllustrationName) =>
  function FootballIllustration() {
    const active = useContext(MascotContext) ?? Bramble;
    const slot = `illustration.${name}` as const;
    const href = (pictures as Partial<Record<typeof slot, string>>)[slot];
    if (href && active === Bramble) return createElement('image', { href, x: 30, y: 0, width: 140, height: 140 });
    const pose = ILLUSTRATION_POSE_FALLBACK[slot] ?? PAINTED_POSE[name as keyof typeof PAINTED_POSE];
    return createElement('g', { transform: 'translate(30 0) scale(1.4)' }, createElement(MascotSlot, { pose }));
  };
const BootPattern = () => createElement('image', { href: pictures.pattern, x: 0, y: 0, width: TILE, height: TILE });
const Nothing = () => null;

export const footballTheme: ThemeDefinition = {
  key: 'football',
  labelKey: 'theme.football',
  descriptionKey: 'theme.football.description',
  mascotNameKey: 'theme.football.mascot',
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
  // The tile lies over the scene: the pitch then shows at 72 %, the strength of the art notes.
  patternOpacity: 0.28,
  // On a wide screen the strip shows only a third of the scene's height: here the trees, the hills and a whole goal.
  stripPosition: 40,
  // Both goals, the trees and the bunting stay on a 16:9 screen.
  sceneEdges,
  Mascot: Bramble,
  mascotPictures: BRAMBLE_PICTURES,
  Decoration: Nothing,
  Pattern: BootPattern,
  patternSize: TILE,
  illustrations: {
    lockScreen: illustration('lockScreen'),
    emptyState: illustration('emptyState'),
    threshold: illustration('threshold'),
    startLesson: illustration('startLesson'),
    endLesson: illustration('endLesson'),
    celebration: illustration('celebration'),
  },
  // The butterfly, the daisy and the leaf are all carried across by the wind (the order of `ambient.sprites`).
  ambientPaths: ['drift', 'drift', 'drift'],
  motion: {
    // A hop on the spot, like a goalkeeper who saved the ball.
    celebrate: presetMotion('celebrate', { preset: 'hop', durationMs: 900, easing: 'ease-in-out' }),
    threshold: presetMotion('threshold', { preset: 'slideIn', durationMs: 600, easing: 'ease-out' }),
  },
  // A quick wooden marimba in a pentatonic scale, like a clapping song from the side line.
  ...themeSounds({ root: 440, wave: 'triangle', style: 'marimba', scale: 'pentatonic', gain: 0.11, tempo: 1.1 }),
  celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3'] },
  sets: { achievementFrame: 'shield', avatarFamiliesFirst: ['animals', 'robots'] },
};
