/**
 * Arena (S57d, D-334; THM-2, THM-7): a banked play court with Tavi the runner. A picture theme at Full: plain
 * straight cards with dashed court lines, a padded bumper behind the timer's corner, rolling wheels and open
 * sockets as counter pieces, a header band with the court's bend, and a seed, a ball and a gust that cross slowly.
 */
import { presetMotion } from '../motion.ts';
import { themeSounds } from '../soundPack.ts';
import type { ThemeDefinition } from '../types.ts';
import { pictures } from './pictures.ts';
import { avatar, colors, derivedTokens, icons, outline, shape, typography } from './tokens.ts';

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
  // The tile is opaque and lies over the scene too: at 0.3 the court is pale (D-334).
  patternOpacity: 0.2,
  // The strip is the court's left side (`stripPart` in THEME_ART); a wide, low one shows its padded rail, not the floor.
  stripPosition: 92,
  // The seed pair, the skip ball and the slipstream all go across the court.
  ambientPaths: ['flap', 'spin', 'drift'],
  motion: {
    // A springboard hop.
    celebrate: presetMotion('celebrate', { preset: 'doubleJump', durationMs: 900, easing: 'ease-in-out' }),
    threshold: presetMotion('threshold', { preset: 'slideIn', durationMs: 600, easing: 'ease-out' }),
  },
  // G-major scoreboard bells: a fourth above Pop Stage and a quicker beat (D-374).
  ...themeSounds({ root: 784, wave: 'sine', style: 'bells', scale: 'major', gain: 0.11, tempo: 1.4 }),
  celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3'] },
  sets: { achievementFrame: 'star', avatarFamiliesFirst: ['robots', 'space'] },
};
