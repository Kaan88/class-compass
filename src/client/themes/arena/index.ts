/**
 * Arena (S57d, D-334; THM-2, THM-7): a banked play court with Tavi the runner. A picture theme at Full: plain
 * straight cards on the bright court, a padded bumper behind the lesson card's corner, rolling wheels and open
 * sockets as counter pieces, a header band with the court's bend, and a seed, a ball and a gust that cross slowly.
 */
import { createElement, useContext } from 'react';
import { ILLUSTRATION_POSE_FALLBACK } from '../../../shared/themePackage/slots.ts';
import { MascotContext, mascotSlot } from '../art.tsx';
import { pictureMascot } from '../mascots/index.tsx';
import { presetMotion } from '../motion.ts';
import { themeSounds } from '../soundPack.ts';
import type { IllustrationName, MascotPose, ThemeDefinition } from '../types.ts';
import { pictures, TAVI_PICTURES } from './pictures.ts';
import { avatar, colors, derivedTokens, icons, outline, shape, typography } from './tokens.ts';

/*
 * The definition's drawn slots (`Mascot`, `illustrations`, `Pattern`): this theme never draws them itself, since it
 * has `pictures`. An imported package that takes Arena as its `base` or `mascotFrom` does (until S58a), so they hold
 * the same pictures as SVG images in the slots' own boxes (100×100, 200×140 and the 256 px tile).
 */
const TILE = 256;
const Tavi = pictureMascot(TAVI_PICTURES);
/** One mascot everywhere (D-166): a package with a mascot of its own shows that one, never Tavi. */
const MascotSlot = mascotSlot(Tavi);
/** The pose of another mascot where Tavi is painted into the picture (the poses of the drawn themes). */
const PAINTED_POSE = { emptyState: 'thinking', endLesson: 'idle', celebration: 'celebrate' } as const satisfies Partial<Record<IllustrationName, MascotPose>>;
const illustration = (name: IllustrationName) =>
  function ArenaIllustration() {
    const active = useContext(MascotContext) ?? Tavi;
    const slot = `illustration.${name}` as const;
    const href = (pictures as Partial<Record<typeof slot, string>>)[slot];
    if (href && active === Tavi) return createElement('image', { href, x: 30, y: 0, width: 140, height: 140 });
    const pose = ILLUSTRATION_POSE_FALLBACK[slot] ?? PAINTED_POSE[name as keyof typeof PAINTED_POSE];
    return createElement('g', { transform: 'translate(30 0) scale(1.4)' }, createElement(MascotSlot, { pose }));
  };
const CourtPattern = () => createElement('image', { href: pictures.pattern, x: 0, y: 0, width: TILE, height: TILE });
const Nothing = () => null;

export const arenaTheme: ThemeDefinition = {
  key: 'arena',
  labelKey: 'theme.arena',
  descriptionKey: 'theme.arena.description',
  mascotNameKey: 'theme.arena.mascot',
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
  // The tile is opaque and lies over the scene too: at 0.3 the court is pale (D-334).
  patternOpacity: 0.2,
  // The strip is the court's left side (`stripPart` in THEME_ART); a wide, low one shows its padded rail, not the floor.
  stripPosition: 92,
  Mascot: Tavi,
  mascotPictures: TAVI_PICTURES,
  Decoration: Nothing,
  Pattern: CourtPattern,
  patternSize: TILE,
  illustrations: {
    lockScreen: illustration('lockScreen'),
    emptyState: illustration('emptyState'),
    threshold: illustration('threshold'),
    startLesson: illustration('startLesson'),
    endLesson: illustration('endLesson'),
    celebration: illustration('celebration'),
  },
  // The seed pair, the skip ball and the slipstream all go across the court.
  ambientPaths: ['drift', 'drift', 'drift'],
  motion: {
    // A springboard hop.
    celebrate: presetMotion('celebrate', { preset: 'hop', durationMs: 900, easing: 'ease-in-out' }),
    threshold: presetMotion('threshold', { preset: 'slideIn', durationMs: 600, easing: 'ease-out' }),
  },
  // Quick, bright notes in C major, like a game's score board.
  ...themeSounds({ root: 523, wave: 'triangle', scale: 'major', gain: 0.11, tempo: 1.2 }),
  celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3'] },
  sets: { achievementFrame: 'star', avatarFamiliesFirst: ['robots', 'space'] },
};
