/**
 * Theme package validation report (S14g, D-158): the one check the server runs before storing a
 * package, the admin page shows before a preview, and the MCP `validate_theme` tool (S14h) returns.
 *
 * Errors block saving: the file is not JSON or too big, the schema (shape, ranges, presets, unknown
 * fields), a built-in key, a base that is not a built-in theme, a WCAG contrast pair (the same pairs as the
 * built-in themes, and since S21a avatar eyes and mouths on every avatar colour and skin tone, D-173), the
 * accent too close to danger or warning (D-322), a celebration banner that does not stand out, a sound limit
 * (length, gain, frequency, loudness).
 * Warnings do not: a silent theme, a picture of the base that is left out because the text would not read on
 * it (`recolour.ts`), and the fields of packages from before the theme update (S58a, D-338), which are read
 * and left out: the stored package never has them.
 * Messages are plain English for tools and logs; the admin page translates `code` and shows `params`. They may
 * quote the package, so the AI tools pass them through the name filter as free text (`contracts/themes.ts`).
 */
import { contrastFailures, derivedContrastFailures, hueFailures } from './contrast.ts';
import { PACKAGE_LIMITS } from './limits.ts';
import { BUNDLE_ONLY_FIELDS, THEME_PACKAGE_FORMAT, ThemePackage } from './schema.ts';
import { makeSoundPack, soundPackProblems } from './sound.ts';
import { derivedOnlyColors, packageColors } from './art.ts';
import { barOf, ON_BAR, tilesLeftOut } from './recolour.ts';
import { pairContrast } from './wcag.ts';
import { DEFAULT_THEME, isThemeKey, isThemeSlug, THEME_KEYS } from '../themes.ts';

import type { ThemeIssueCode } from './contractParts.ts';
export { THEME_ISSUE_CODES, type ThemeIssueCode } from './contractParts.ts';

export interface ThemeIssue {
  code: ThemeIssueCode;
  /** Where in the package, as a dotted path (`colors.text`, `sounds.overrides.tap`), or '' for the whole file. */
  path: string;
  /** Plain English explanation. */
  message: string;
  /** Values for the translated message (ratio, limit, reason …). */
  params?: Record<string, string | number>;
}

export interface ThemeReport {
  ok: boolean;
  key: string | null;
  errors: ThemeIssue[];
  warnings: ThemeIssue[];
  stats: { bytes: number };
}

export { derivedColors, FIXED_COLORS, packageColors } from './art.ts';

const SOUND_TEXT: Record<string, string> = {
  missing: 'has no cue',
  tooManyNotes: 'has too many notes',
  tooLong: 'is too long (ms)',
  gain: 'has a note louder than the gain cap',
  frequency: 'has a note outside the allowed frequencies (Hz)',
  clips: 'would clip at volume 100 (dBFS)',
  tapTooQuiet: 'is too quiet at volume 80 (dBFS)',
  tapTooLoud: 'is too loud at volume 80 (dBFS)',
};

const utf8Length = (s: string) => new TextEncoder().encode(s).length;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** At most `max` characters, never cut inside a word: half a name would pass the name filter of the AI tools. */
export const cutAtWord = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, max).replace(/\S*$/u, '').trimEnd()} …`);

/**
 * What the JSON parser found, without the piece of the file it quotes (`Unexpected token 'Z', ..."Zeynep Kar"...`):
 * that piece is cut anywhere, so the name filter could not find a name in it.
 */
const jsonProblem = (e: unknown): string => (e instanceof Error ? e.message.replace(/,?\s*(?:\.{3}|…)?"[\s\S]*$/u, '').slice(0, 120) : 'parse error');

/** The fields of a package from before the theme update that are read and left out (S58a, D-338). */
const OLD_FIELDS: ReadonlyArray<{ field: string; code: ThemeIssueCode; message: string }> = [
  { field: 'art', code: 'ART_DROPPED', message: 'art is left out: a package has no pictures of its own, the base theme’s are drawn.' },
  { field: 'scene', code: 'ART_DROPPED', message: 'scene is left out: a package has no pictures of its own, the base theme’s scene is drawn.' },
  { field: 'frame', code: 'FRAME_DROPPED', message: 'frame is left out: use outline for a frame of its own; without it the boxes get the base theme’s.' },
  { field: 'ambient', code: 'AMBIENT_DROPPED', message: 'ambient is left out: the background animation is the base theme’s.' },
  { field: 'mascotName', code: 'MASCOT_FROM_BASE', message: 'mascotName is left out: the mascot and its name are the base theme’s.' },
  { field: 'decoOpacity', code: 'DECO_DROPPED', message: 'decoOpacity is left out: themes have no corner drawing any more.' },
];

const legacyAmbient = (ambient: unknown) => isRecord(ambient) && Object.hasOwn(ambient, 'preset');

/** The package without the old fields, and one warning for each kind that was there. */
export function normaliseLegacyRecolour(pkg: Record<string, unknown>): { value: Record<string, unknown>; warnings: ThemeIssue[] } {
  const value = { ...pkg };
  const warnings: ThemeIssue[] = [];
  for (const { field, code, message } of OLD_FIELDS) {
    if (!Object.hasOwn(value, field)) continue;
    // Before v2, ambient contained drawing presets. New ambient settings are bounded data, not art.
    if (field === 'ambient' && !legacyAmbient(value.ambient)) {
      if (isRecord(value.ambient) && ['moves', 'density', 'behaviour'].some((k) => Object.hasOwn(value.ambient as object, k))) continue;
      if (value.version !== 1) continue;
    }
    delete value[field];
    warnings.push({ code, path: field, message });
  }
  if (isRecord(value.sets) && Object.hasOwn(value.sets, 'mascotFrom')) {
    const { mascotFrom: _mascotFrom, ...sets } = value.sets;
    value.sets = sets;
    if (!warnings.some((w) => w.code === 'MASCOT_FROM_BASE')) warnings.push({ code: 'MASCOT_FROM_BASE', path: 'sets.mascotFrom', message: 'sets.mascotFrom is left out: the mascot and its name are the base theme’s.' });
  }
  if (value.version === 1) value.version = 2;
  return { value, warnings };
}

/** Standalone recolour JSON and the pre-bundle AI tools never accept picture references. */
export function validateThemePackage(input: unknown, { nativeLook = false } = {}): { report: ThemeReport; pkg: ThemePackage | null } {
  const result = validateThemeManifest(input, true, nativeLook);
  const { pkg } = result;
  if (!pkg || BUNDLE_ONLY_FIELDS.every((field) => pkg[field] === undefined)) return result;
  return { pkg: null, report: { ...result.report, ok: false, errors: [{
    code: 'SCHEMA', path: '', message: 'Picture references require a .cctheme bundle.', params: { detail: 'pictures (.cctheme)' },
  }] } };
}

/**
 * Validates a package given as the file text (preferred: the size and JSON syntax are checked too)
 * or as an already parsed value. Returns the report and, when there are no errors, the package (without the
 * old fields the warnings name).
 */
export function validateThemeManifest(input: unknown, legacyRecolour = false, nativeLook = false): { report: ThemeReport; pkg: ThemePackage | null } {
  const errors: ThemeIssue[] = [];
  const warnings: ThemeIssue[] = [];
  const done = (key: string | null, bytes: number, pkg: ThemePackage | null) => ({
    report: { ok: errors.length === 0, key, errors, warnings, stats: { bytes } },
    pkg: errors.length === 0 ? pkg : null,
  });

  let value: unknown = input;
  let bytes = 0;
  if (typeof input === 'string') {
    bytes = utf8Length(input);
    if (bytes > PACKAGE_LIMITS.maxBytes) {
      errors.push({ code: 'TOO_LARGE', path: '', message: `The file is ${bytes} bytes; the limit is ${PACKAGE_LIMITS.maxBytes}.`, params: { bytes, limit: PACKAGE_LIMITS.maxBytes } });
      return done(null, bytes, null);
    }
    try {
      value = JSON.parse(input);
    } catch (e) {
      errors.push({ code: 'NOT_JSON', path: '', message: `The file is not valid JSON: ${jsonProblem(e)}.` });
      return done(null, bytes, null);
    }
  } else {
    bytes = utf8Length(JSON.stringify(input) ?? '');
    if (bytes > PACKAGE_LIMITS.maxBytes) {
      errors.push({ code: 'TOO_LARGE', path: '', message: `The package is ${bytes} bytes; the limit is ${PACKAGE_LIMITS.maxBytes}.`, params: { bytes, limit: PACKAGE_LIMITS.maxBytes } });
      return done(null, bytes, null);
    }
  }

  // Only a real key is repeated: any other text there may be anything.
  const rawKey = isRecord(value) && typeof value.key === 'string' && isThemeSlug(value.key) ? value.key : null;
  if (value && typeof value === 'object' && (value as { format?: unknown }).format !== THEME_PACKAGE_FORMAT) {
    errors.push({ code: 'SCHEMA', path: 'format', message: `This is not a Class Compass theme package (format must be "${THEME_PACKAGE_FORMAT}").`, params: { detail: 'format' } });
    return done(rawKey, bytes, null);
  }
  let knownBase = true;
  if (isRecord(value)) {
    const old = legacyRecolour ? normaliseLegacyRecolour(value) : { value: { ...value }, warnings: [] };
    // Bundles retain their strict manifest rules except for the known obsolete drawing block.
    if (!legacyRecolour && legacyAmbient(old.value.ambient)) {
      delete old.value.ambient;
      if (old.value.version === 1) old.value.version = 2;
      const issue = OLD_FIELDS.find(({ field }) => field === 'ambient')!;
      old.warnings.push({ code: issue.code, path: issue.field, message: issue.message });
    }
    // A native v2 look edit can carry ambient settings but still cannot supply bundle assets.
    const keepAmbient = legacyRecolour && nativeLook && value.version === 2 && Object.hasOwn(value, 'ambient') && !legacyAmbient(value.ambient);
    if (keepAmbient) old.value.ambient = value.ambient;
    warnings.push(...old.warnings.filter(({ code }) => !keepAmbient || code !== 'AMBIENT_DROPPED'));
    const { base } = old.value;
    knownBase = typeof base !== 'string' || isThemeKey(base);
    if (!knownBase) {
      const named = cutAtWord(String(base), 60);
      errors.push({ code: 'BASE_REMOVED', path: 'base', message: `There is no built-in theme "${named}", or it was removed. Set base to one of: ${THEME_KEYS.join(', ')}.`, params: { base: named, keys: THEME_KEYS.join(', ') } });
      // The rest is checked all the same, so one report names everything there is to fix.
      old.value.base = DEFAULT_THEME;
    }
    value = old.value;
  }
  const parsed = ThemePackage.safeParse(value);
  if (!parsed.success) {
    for (const issue of parsed.error.issues.slice(0, 50)) {
      const path = issue.path.map(String).join('.');
      errors.push({ code: 'SCHEMA', path, message: `${path || 'package'}: ${issue.message}`, params: { detail: cutAtWord(issue.message, 200) } });
    }
    return done(rawKey, bytes, null);
  }
  const pkg = parsed.data;

  if (isThemeKey(pkg.key)) errors.push({ code: 'KEY_BUILTIN', path: 'key', message: `"${pkg.key}" is a built-in theme; choose another key.`, params: { key: pkg.key } });

  const colors = packageColors(pkg);
  for (const f of hueFailures(colors))
    errors.push(
      f.grey
        ? { code: 'HUE', path: `colors.${f.a}`, message: `${f.a} and ${f.b} are both grey or nearly grey; give at least one of them a clear colour (${f.why}).`, params: { a: f.a, b: f.b, grey: 1 } }
        : { code: 'HUE', path: `colors.${f.a}`, message: `${f.a} and ${f.b} are ${f.degrees}° apart in hue, need ${f.min}° (${f.why}).`, params: { a: f.a, b: f.b, degrees: f.degrees, min: f.min } },
    );
  // A borrowed band already passes when barOf returns it; a custom band must pass on its own ground.
  if (pkg.bandColor && pkg.pictures?.topBand && !Array.isArray(pkg.pictures.topBand) && 'file' in pkg.pictures.topBand) {
    for (const [fg, min] of ON_BAR) {
      const ratio = pairContrast(colors[fg], pkg.bandColor);
      if (ratio < min) errors.push({
        code: 'CONTRAST', path: 'bandColor',
        message: `${fg} on bandColor: contrast ${ratio.toFixed(2)}:1, needs ${min}:1.`,
        params: { fg, bg: 'bandColor', ratio: ratio.toFixed(2), min },
      });
    }
  }
  // The bar is handled separately above; check the celebration scrim and the derived pressed ink.
  for (const f of derivedContrastFailures(colors, derivedOnlyColors(colors), true).filter((x) => x.bg !== 'band'))
    errors.push({
      code: 'CONTRAST',
      path: `colors.${f.fg}`,
      message: f.bg === 'celebration-scrim' ?
        `${f.pair}: contrast ${f.ratio}:1 at best, one of the two needs ${f.min}:1. celebration-scrim is made from bg (a dark shade over it): make surface lighter, or change border-strong.` :
        `${f.pair}: contrast ${f.ratio}:1, needs ${f.min}:1.`,
      params: { fg: f.fg, ...(f.or ? { or: f.or } : {}), bg: f.bg, ratio: f.ratio, min: f.min },
    });
  if (knownBase) {
    const borrowed = (slot: 'pattern' | 'texture' | 'topBand') => {
      if (!pkg.pictures) return pkg.base;
      const ref = pkg.pictures[slot];
      return ref && !Array.isArray(ref) && 'from' in ref ? ref.from : null;
    };
    for (const tile of ['pattern', 'texture'] as const) {
      const base = borrowed(tile);
      if (base && tilesLeftOut(base, colors, pkg.patternOpacity).includes(tile))
        warnings.push({ code: 'TILE_LEFT_OUT', path: 'colors', message: `The ${tile} picture of "${base}" is left out: text in this package's colours would not be readable on it.`, params: { tile, base } });
    }
    const base = borrowed('topBand');
    if (base && barOf(base, colors) === null)
      warnings.push({ code: 'TILE_LEFT_OUT', path: 'colors.surface', message: `The topBand picture of "${base}" is left out: its background does not go with this package's surface and text colours. The top bar is plain.`, params: { tile: 'topBand', base } });
  }
  // At Calm there is no scene, so no heading stands on one.
  if (pkg.colors['scene-scrim'] === undefined && pkg.level !== 'calm')
    warnings.push({ code: 'SCRIM_DEFAULT', path: 'colors.scene-scrim', message: 'scene-scrim is not set: headings on the scene get a panel in the package surface colour.' });

  for (const f of contrastFailures(colors, pkg.avatar)) {
    errors.push({
      code: 'CONTRAST',
      path: f.avatar && f.avatar.size !== 'all' ? 'avatar' : `colors.${f.fg}`,
      message: `${f.pair}: contrast ${f.ratio}:1, needs ${f.min}:1.`,
      params: { fg: f.fg, ...(f.or ? { or: f.or } : {}), bg: f.bg, ...(f.avatar ? { avatarSize: f.avatar.size, ...(f.avatar.hue === undefined ? {} : { hue: f.avatar.hue }) } : {}), ratio: f.ratio, min: f.min },
    });
  }

  if (pkg.sounds === null) warnings.push({ code: 'SILENT', path: 'sounds', message: 'The theme is silent: no classroom sounds play with it.' });
  else {
    const { overrides, ...params } = pkg.sounds;
    const pack = makeSoundPack(params, overrides ?? {});
    for (const p of soundPackProblems(pack)) {
      errors.push({
        code: 'SOUND',
        path: overrides?.[p.event] ? `sounds.overrides.${p.event}` : 'sounds',
        message: `The ${p.event} cue ${SOUND_TEXT[p.kind] ?? p.kind}: ${p.value}, limit ${p.limit}.`,
        params: { event: p.event, kind: p.kind, value: p.value, limit: p.limit },
      });
    }
  }

  return done(pkg.key, bytes, pkg);
}
