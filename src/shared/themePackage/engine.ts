/**
 * The built-in sets a theme (built-in or package) picks (S17a, D-166): which frame goes around achievement
 * badges and which avatar families the picker shows first. The other parts of the theme engine have files of
 * their own: decoration levels and picture slots in `slots.ts`, frames in `frame.ts`.
 */
import type { CreatureFamily } from '../avatars.ts';

/** A frame drawn around the existing badge art; the tier keeps its shape and its word. */
export const ACHIEVEMENT_FRAMES = ['classic', 'ornament', 'snowflake', 'star', 'shield'] as const;
export type AchievementFrame = (typeof ACHIEVEMENT_FRAMES)[number];

export interface ThemeSetsSpec {
  achievementFrame: AchievementFrame;
  /** Only reorders the avatar picker; nothing is hidden and stored avatars never change. */
  avatarFamiliesFirst: readonly CreatureFamily[];
}

/** Creature families in picker order: the theme's first ones, then the rest in catalogue order. */
export function orderFamilies<F extends string>(all: readonly F[], first: readonly string[] | undefined): F[] {
  const lead = (first ?? []).filter((f): f is F => (all as readonly string[]).includes(f));
  return [...new Set([...lead, ...all])];
}

/**
 * Ready-made avatars in picker order: creatures of the theme's first families first (in that order),
 * then everything else in its catalogue order. Only the order changes; every item stays.
 */
export function orderByFamilies<T extends { type: string; family?: string }>(items: readonly T[], first: readonly string[] | undefined): T[] {
  if (!first?.length) return [...items];
  const rank = (it: T) => {
    const i = it.type === 'creature' && it.family !== undefined ? first.indexOf(it.family) : -1;
    return i === -1 ? first.length : i;
  };
  return items.map((it, i) => ({ it, i, r: rank(it) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.it);
}
