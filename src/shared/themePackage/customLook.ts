import { z } from 'zod';
import { ThemeOutlineFields } from './frame.ts';
import { OpaqueHexColor, ThemePackage } from './schema.ts';
import type { ThemePackage as Package } from './schema.ts';
import { MAIN_COLORS } from './customPalette.ts';
import { ILLUSTRATIONS, SOUND_EVENTS } from './tokens.ts';
import { SLOTS } from './slots.ts';
import { validateThemeManifest } from './validate.ts';

// Explicit allow-list: never include identity, picture references, or measured asset geometry.
export const LookSettings = ThemePackage.pick({
  name: true, description: true, base: true, scheme: true, stickerRim: true, artPalette: true, ambient: true,
  illustrationMascots: true, colors: true, typography: true, shape: true, avatar: true, icons: true,
  patternOpacity: true, motion: true, sounds: true, celebration: true, sets: true, level: true, outline: true,
});
export type LookSettings = z.infer<typeof LookSettings>;

export const floatMovePath = (index: number) => `ambient.moves.${index}`;

/** Only inherited moves belong to the old drawing. A per-float pin can keep even the same move. */
export function floatMove(ambient: LookSettings['ambient'], index: number, own: boolean,
  original?: LookSettings['ambient'] | null, pins: readonly string[] = []) {
  const indexed = ambient?.moves?.[index];
  const move = indexed ?? ambient?.behaviour;
  if (!own || original === undefined) return move;
  const originalMove = original?.moves?.[index] ?? original?.behaviour;
  return move !== originalMove || pins.includes(floatMovePath(index)) ||
    (indexed === undefined && pins.includes('ambient.behaviour')) ? move : 'automatic';
}
export type LookHistory = {
  original: LookSettings;
  previous?: LookSettings;
  locked: string[];
  version?: number;
  previousLocks?: string[];
  originalLocks?: string[];
  // Present only for a build working copy that has unsaved look changes.
  dirty?: boolean;
  // A person changed the look on the page since the last save, so only a press may save or send it.
  byHand?: boolean;
};
export const LOOK_FIELDS = Object.keys(LookSettings.shape) as (keyof LookSettings)[];
export const OPTIONAL_LOOK_FIELDS = ['scheme', 'stickerRim', 'artPalette', 'ambient', 'illustrationMascots', 'sets', 'level', 'outline'] as const satisfies readonly (keyof LookSettings)[];
export const OptionalLookField = z.enum(OPTIONAL_LOOK_FIELDS);
export const lookSettings = (pkg: Package): LookSettings =>
  LookSettings.parse(Object.fromEntries(LOOK_FIELDS.map((key) => [key, pkg[key]]).filter(([, value]) => value !== undefined)));

export function withLook(pkg: Package, look: LookSettings): Package {
  const next = { ...pkg };
  for (const key of LOOK_FIELDS) delete (next as Partial<Package>)[key];
  return { ...next, ...look };
}

/** Corner adjustments replace the built-in's separate button and student card radii. */
export function applyCornerEdit(before: LookSettings, next: LookSettings): LookSettings {
  if (!before.shape.borrowCorners || !next.shape.borrowCorners || (next.shape.radiusRem === before.shape.radiusRem &&
    next.shape.radiusSmRem === before.shape.radiusSmRem)) return next;
  const { borrowCorners: _borrowed, ...shape } = next.shape;
  return { ...next, shape };
}

export function validateLook(look: LookSettings) {
  return validateThemeManifest({ ...look, format: 'class-compass-theme', version: 2, key: 'new-theme' });
}

export const MainColorChoices = z.partialRecord(z.enum(MAIN_COLORS), OpaqueHexColor);
export const DesignChoices = z.strictObject({
  mainColors: MainColorChoices.optional(),
  // Exact settings can be supplied up front; the simple controls below are only shorthand.
  exact: LookSettings.extend({ colors: LookSettings.shape.colors.partial().optional() }).partial().optional(),
  letters: LookSettings.shape.typography.shape.display.optional(),
  edge: ThemeOutlineFields.shape.edge.optional(),
  corners: z.enum(['square', 'soft', 'round']).optional(),
  instrument: ThemePackage.shape.sounds.unwrap().shape.style,
  liveliness: z.enum(['calm', 'balanced', 'lively']).optional(),
});
export type DesignChoices = z.infer<typeof DesignChoices>;

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
export const overlaps = (a: string, b: string): boolean => a === b || a.startsWith(b + '.') || b.startsWith(a + '.');
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Does the selected value itself differ, including a missing optional value within a new group? */
export function changedLookPath(before: LookSettings, after: LookSettings, path: string): boolean {
  const at = (look: unknown) => path.split('.').reduce<unknown>((value, key) =>
    Array.isArray(value) ? value[Number(key)] : record(value) && Object.hasOwn(value, key) ? value[key] : undefined, look);
  return lookChanges(at(before), at(after)).length > 0;
}

/** Arrays are one value (order and individual cue notes are edited together). Object siblings are independent. */
export function lookChanges(before: unknown, after: unknown, path = ''): string[] {
  if (record(before) && record(after)) {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .flatMap((key) => lookChanges(before[key], after[key], path ? path + '.' + key : key));
  }
  return same(before, after) ? [] : [path];
}

const optionalPaths = new Set<string>();
function pathsOf(schema: z.ZodType, path: string): string[] {
  if (schema instanceof z.ZodOptional) {
    optionalPaths.add(path);
    return pathsOf(schema.unwrap() as z.ZodType, path);
  }
  if (schema instanceof z.ZodNullable) return pathsOf(schema.unwrap() as z.ZodType, path);
  if (!(schema instanceof z.ZodObject)) return [path];
  return [...(path ? [path] : []), ...Object.entries(schema.shape).flatMap(([key, field]) =>
    pathsOf(field as z.ZodType, path ? path + '.' + key : key))];
}
const ownCues = SOUND_EVENTS.map((event) => 'sounds.overrides.' + event);
const placements = ILLUSTRATIONS.flatMap((name) => {
  const path = 'illustrationMascots.' + name;
  optionalPaths.add(path);
  return [path, path + '.placement', path + '.pose'];
});
const floatMoves = Array.from({ length: SLOTS['ambient.sprites'].count }, (_, i) => floatMovePath(i));
export const LOOK_PATHS: readonly string[] = [...pathsOf(LookSettings, ''), ...ownCues, ...placements, ...floatMoves];
const knownPaths = new Set(LOOK_PATHS);
ownCues.forEach((path) => optionalPaths.add(path));
export const LookPath = z.string().max(96).refine((path) => knownPaths.has(path), 'Unknown look field');
/** A model can propose changes only within the person's explicit scope, never to hand-set fields.
 * Every proposal is later parsed by the full strict look schema and package validator. */
export function scopedLook(before: LookSettings, candidate: unknown, allowed: readonly string[], locked: readonly string[], replaceGroups = false): unknown {
  function project(old: unknown, next: unknown, path: string): unknown {
    if (!allowed.some((key) => overlaps(key, path))) return old;
    // An omitted cue map may still contain individually pinned cues. Keep just those cues.
    const incoming = replaceGroups && next === undefined && path === 'sounds.overrides' && record(old) &&
      locked.some((key) => key.startsWith(path + '.')) ? {} : next;
    // Float moves are indexed by picture. A pin on one index need not freeze the other moves.
    if (path === 'ambient.moves' && Array.isArray(old) && Array.isArray(incoming) && old.length === incoming.length) {
      return incoming.map((value, i) => project(old[i], value, floatMovePath(i)));
    }
    if (record(incoming) && (record(old) || old == null)) {
      const previous = record(old) ? old : {};
      const keys = [...new Set([...Object.keys(previous), ...Object.keys(incoming)])]
        .filter((key) => !['__proto__', 'constructor', 'prototype'].includes(key));
      const entries = keys.flatMap((key) => {
        const value = project(previous[key], Object.hasOwn(incoming, key) || replaceGroups ? incoming[key] : previous[key], path + '.' + key);
        return value === undefined ? [] : [[key, value]];
      });
      // A selected child can introduce an optional group. If nothing in it was selected, keep it absent.
      return entries.length || record(old) ? Object.fromEntries(entries) : old;
    }
    return allowed.some((key) => path === key || path.startsWith(key + '.')) && !locked.some((key) => overlaps(key, path))
      ? next === null && optionalPaths.has(path) ? undefined : next
      : old;
  }
  if (!record(candidate)) return before;
  return Object.fromEntries(LOOK_FIELDS.flatMap((key) => {
    const value = project(before[key], Object.hasOwn(candidate, key) ? candidate[key] : before[key], key);
    return value === undefined ? [] : [[key, value]];
  }));
}
