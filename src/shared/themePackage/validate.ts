/**
 * Theme package validation report (S14g, D-158): the one check the server runs before storing a
 * package, the admin page shows before a preview, and the MCP `validate_theme` tool (S14h) returns.
 *
 * Errors block saving: the file is not JSON or too big, the schema (shape, ranges, presets, unknown
 * fields), a built-in key, a WCAG contrast pair (the same pairs as the built-in themes, and since S21a
 * avatar eyes and mouths on every avatar colour and skin tone, D-173), a sound limit
 * (length, gain, frequency, loudness), refused SVG, mascot poses that are not all different.
 * Warnings do not: art that comes from the base theme, a silent theme.
 * A recolour package (S58a, `recolour.ts`) also needs the accent apart from danger and warning (D-322) and a
 * celebration banner that stands out, like the picture theme it is drawn as; a tile of the base its text would not
 * read on, or a top bar picture that does not go with its cards, is left out with a warning.
 * Messages are plain English for tools and logs; the admin page translates `code` and shows `params`.
 */
import { contrastFailures, derivedContrastFailures, hueFailures } from './contrast.ts';
import { PACKAGE_LIMITS } from './limits.ts';
import { THEME_PACKAGE_FORMAT, ThemePackage } from './schema.ts';
import { makeSoundPack, soundPackProblems } from './sound.ts';
import { derivedOnlyColors, packageColors, parseSceneSvg } from './art.ts';
import { barOf, recolourBase, tilesLeftOut } from './recolour.ts';
import { parseSvg, svgToString, type SvgNode } from './svg.ts';
import { ILLUSTRATIONS, MASCOT_POSES } from './tokens.ts';
import { isThemeKey } from '../themes.ts';

import type { ThemeIssueCode } from './contractParts.ts';
export { THEME_ISSUE_CODES, type ThemeIssueCode } from './contractParts.ts';

export interface ThemeIssue {
  code: ThemeIssueCode;
  /** Where in the package, as a dotted path (`colors.text`, `art.mascot.idle`), or '' for the whole file. */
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
  /**
   * S17a (D-166): `sceneLayers`, `sceneBytes` and `sceneNodes` describe the scene (0 without one);
   * `sceneLayerStats` has each layer's bytes and elements (null when the layer did not parse), to set
   * against the per-layer limits (`SCENE_LIMITS`).
   */
  stats: {
    bytes: number;
    pictures: number;
    svgNodes: number;
    sceneLayers: number;
    sceneBytes: number;
    sceneNodes: number;
    sceneLayerStats: Array<{ bytes: number; nodes: number | null }>;
  };
}

export { derivedColors, FIXED_COLORS, packageArt, packageColors, parseSceneSvg, type PackageArt } from './art.ts';

const SVG_REASONS: Record<string, string> = {
  empty: 'the picture is empty',
  tooLarge: 'the picture is larger than the limit',
  tooManyNodes: 'the picture has too many elements',
  tooDeep: 'groups are nested too deeply',
  markup: 'comments, CDATA, doctypes and processing instructions are not allowed',
  entity: 'entities (&…;) are not allowed',
  text: 'text is not allowed in pictures',
  element: 'this element is not allowed',
  attribute: 'this attribute is not allowed',
  duplicateAttribute: 'an attribute appears twice',
  value: 'this value is not allowed (colours must be var(--cc-<token>), none or currentColor)',
  children: 'only g may contain other elements',
  syntax: 'the markup is not well formed',
  unclosed: 'an element is not closed',
};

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

/**
 * Validates a package given as the file text (preferred: the size and JSON syntax are checked too)
 * or as an already parsed value. Returns the report and, when there are no errors, the package.
 * `keepsKey`: a built-in key this package may have all the same, because it is already stored under it
 * (S56g, D-321; the themes service decides). Every other package is refused a built-in key.
 */
export function validateThemePackage(input: unknown, keepsKey: (key: string) => boolean = () => false): { report: ThemeReport; pkg: ThemePackage | null } {
  const errors: ThemeIssue[] = [];
  const warnings: ThemeIssue[] = [];
  let svgNodes = 0;
  let pictures = 0;
  let sceneLayers = 0;
  let sceneBytes = 0;
  let sceneNodes = 0;
  const sceneLayerStats: Array<{ bytes: number; nodes: number | null }> = [];
  const done = (key: string | null, bytes: number, pkg: ThemePackage | null) => ({
    report: { ok: errors.length === 0, key, errors, warnings, stats: { bytes, pictures, svgNodes, sceneLayers, sceneBytes, sceneNodes, sceneLayerStats } },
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
      errors.push({ code: 'NOT_JSON', path: '', message: `The file is not valid JSON: ${e instanceof Error ? e.message.slice(0, 120) : 'parse error'}.` });
      return done(null, bytes, null);
    }
  } else {
    bytes = utf8Length(JSON.stringify(input) ?? '');
    if (bytes > PACKAGE_LIMITS.maxBytes) {
      errors.push({ code: 'TOO_LARGE', path: '', message: `The package is ${bytes} bytes; the limit is ${PACKAGE_LIMITS.maxBytes}.`, params: { bytes, limit: PACKAGE_LIMITS.maxBytes } });
      return done(null, bytes, null);
    }
  }

  const rawKey = value && typeof value === 'object' && typeof (value as { key?: unknown }).key === 'string' ? (value as { key: string }).key.slice(0, 40) : null;
  if (value && typeof value === 'object' && (value as { format?: unknown }).format !== THEME_PACKAGE_FORMAT) {
    errors.push({ code: 'SCHEMA', path: 'format', message: `This is not a Class Compass theme package (format must be "${THEME_PACKAGE_FORMAT}").`, params: { detail: 'format' } });
    return done(rawKey, bytes, null);
  }
  const parsed = ThemePackage.safeParse(value);
  if (!parsed.success) {
    for (const issue of parsed.error.issues.slice(0, 50)) {
      const path = issue.path.map(String).join('.');
      errors.push({ code: 'SCHEMA', path, message: `${path || 'package'}: ${issue.message}`, params: { detail: issue.message.slice(0, 200) } });
    }
    return done(rawKey, bytes, null);
  }
  const pkg = parsed.data;

  if (isThemeKey(pkg.key) && !keepsKey(pkg.key)) errors.push({ code: 'KEY_BUILTIN', path: 'key', message: `"${pkg.key}" is a built-in theme; choose another key.`, params: { key: pkg.key } });

  const colors = packageColors(pkg);
  const recolours = recolourBase(pkg);
  const leftOut = recolours ? tilesLeftOut(recolours, colors, pkg.patternOpacity) : [];
  if (recolours) {
    for (const f of hueFailures(colors))
      errors.push(
        f.grey
          ? { code: 'HUE', path: `colors.${f.a}`, message: `${f.a} and ${f.b} are both grey or nearly grey; give at least one of them a clear colour (${f.why}).`, params: { a: f.a, b: f.b, grey: 1 } }
          : { code: 'HUE', path: `colors.${f.a}`, message: `${f.a} and ${f.b} are ${f.degrees}° apart in hue, need ${f.min}° (${f.why}).`, params: { a: f.a, b: f.b, degrees: f.degrees, min: f.min } },
      );
    // The bar is the package's own surface, or the base's colour when the text passes on it (`barOf`), so only the
    // celebration scrim can add a failure to the pairs below.
    for (const f of derivedContrastFailures(colors, derivedOnlyColors(colors), true).filter((x) => x.bg === 'celebration-scrim'))
      errors.push({
        code: 'CONTRAST',
        path: `colors.${f.fg}`,
        message: `${f.pair}: contrast ${f.ratio}:1 at best, one of the two needs ${f.min}:1. celebration-scrim is made from bg (a dark shade over it): make surface lighter, or change border-strong.`,
        params: { fg: f.fg, ...(f.or ? { or: f.or } : {}), bg: f.bg, ratio: f.ratio, min: f.min },
      });
    for (const tile of leftOut)
      warnings.push({ code: 'TILE_LEFT_OUT', path: 'colors', message: `The ${tile} picture of "${recolours}" is left out: text in this package's colours would not be readable on it.`, params: { tile, base: recolours } });
    if (barOf(recolours, colors) === null)
      warnings.push({ code: 'TILE_LEFT_OUT', path: 'colors.surface', message: `The topBand picture of "${recolours}" is left out: its background does not go with this package's surface and text colours. The top bar is plain.`, params: { tile: 'topBand', base: recolours } });
  } else {
    for (const field of ['level', 'outline'] as const) {
      if (pkg[field] === undefined) continue;
      errors.push({ code: 'RECOLOUR_ONLY', path: field, message: `${field} needs a picture theme as base and no art, scene, frame, ambient or sets.mascotFrom.`, params: { field } });
    }
  }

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

  let lastCount = 0;
  const checkSvg = (path: string, src: string | undefined, scene = false): SvgNode[] | null => {
    if (src === undefined) return null;
    pictures += 1;
    const r = scene ? parseSceneSvg(src) : parseSvg(src);
    if (r.ok) {
      svgNodes += r.count;
      if (scene) sceneNodes += r.count;
      lastCount = r.count;
      return r.nodes;
    }
    const why = SVG_REASONS[r.error.reason] ?? r.error.reason;
    errors.push({
      code: 'SVG',
      path,
      message: `${path}: ${why}${r.error.detail ? ` (${r.error.detail})` : ''} at character ${r.error.at}.`,
      params: { reason: r.error.reason, detail: r.error.detail ?? '', at: r.error.at },
    });
    return null;
  };
  const art = pkg.art;
  const poses = MASCOT_POSES.map((p) => checkSvg(`art.mascot.${p}`, art?.mascot?.[p]));
  if (art?.mascot && poses.every((t) => t !== null)) {
    const texts = poses.map((t) => svgToString(t!));
    if (new Set(texts).size !== texts.length) errors.push({ code: 'MASCOT_POSES_SAME', path: 'art.mascot', message: 'Every mascot pose must look different.' });
  }
  for (const name of ILLUSTRATIONS) checkSvg(`art.illustrations.${name}`, art?.illustrations?.[name]);
  checkSvg('art.decoration', art?.decoration);
  checkSvg('art.pattern', art?.pattern);

  // S17a (D-166): scene layers go through the same sanitiser with the scene limits.
  if (pkg.scene) {
    sceneLayers = pkg.scene.layers.length;
    pkg.scene.layers.forEach((layer, i) => {
      const layerBytes = utf8Length(layer.art);
      sceneBytes += layerBytes;
      const nodes = checkSvg(`scene.layers.${i}.art`, layer.art, true);
      sceneLayerStats.push({ bytes: layerBytes, nodes: nodes ? lastCount : null });
    });
    if (pkg.colors['scene-scrim'] === undefined)
      warnings.push({ code: 'SCRIM_DEFAULT', path: 'colors.scene-scrim', message: 'scene-scrim is not set: headings on the scene get a panel in the package surface colour.' });
  }
  if (pkg.sets?.mascotFrom && art?.mascot)
    warnings.push({
      code: 'MASCOT_FROM_UNUSED',
      path: 'sets.mascotFrom',
      message: `The package has its own mascot, so sets.mascotFrom "${pkg.sets.mascotFrom}" is not used.`,
      params: { theme: pkg.sets.mascotFrom },
    });

  const fromBase = recolours ? ['scene', 'mascot', ...ILLUSTRATIONS, ...(leftOut.includes('pattern') ? [] : ['pattern']), ...(pkg.outline ? [] : ['frame'])] : [
    ...(art?.mascot ? [] : [pkg.sets?.mascotFrom ? `mascot (from ${pkg.sets.mascotFrom})` : 'mascot']),
    ...ILLUSTRATIONS.filter((n) => !art?.illustrations?.[n]),
    ...(art?.decoration ? [] : ['decoration']),
    ...(art?.pattern ? [] : ['pattern']),
  ];
  if (fromBase.length) warnings.push({ code: 'ART_FROM_BASE', path: 'art', message: `From the base theme "${pkg.base}": ${fromBase.join(', ')}.`, params: { base: pkg.base, items: fromBase.join(', ') } });

  return done(pkg.key, bytes, pkg);
}
