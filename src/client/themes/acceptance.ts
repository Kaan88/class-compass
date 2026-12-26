/**
 * The acceptance model of a built-in theme (S56a, D-320): what the Theming 2 brief fixed for each theme
 * (section 4.1: level, edge, trim with its token, weight, opacity and offset, border, corner accent boxes,
 * side and size, counter pieces, expected picture slots, and the other definition fields), written once per theme folder as data (`src/client/themes/<key>/acceptance.ts`,
 * `export const acceptance: ThemeAcceptance`) and checked against the definition by
 * `tests/client/theme-builtins.test.tsx` and `e2e/theme-builtins.spec.ts` (data-driven). S56g adds the
 * five skeleton folders (`skeleton: true`); each S57 stage fills its theme's file and drops the flag.
 *
 * The two fields no theme may inherit from another (brief 4.1 and choice 12) are compared across the
 * registered themes when the caller passes `AcceptanceContext`: the description in English and Turkish
 * (present in both, its own text) and the sound pack (its own, never another built-in's).
 *
 * Types and a pure checker only: no Vite imports, so the e2e runner (Node) can load the data files, and
 * nothing here reaches the client bundle (only tests import it).
 */
import type { BoxKey } from '../../shared/classroomLayout.ts';
import { outlineProblems, type OutlineDialogSize, type OutlineEdge, type OutlineTrim } from '../../shared/themePackage/frame.ts';
import { contrastFailures, hueFailures } from '../../shared/themePackage/contrast.ts';
import { FONT_PRESETS, SHADOW_PRESETS, type FontPreset, type ShadowPreset } from '../../shared/themePackage/presets.ts';
import { PICTURE_SLOTS, SPRITE_SLOTS, type DecoLevel, type PictureSlot } from '../../shared/themePackage/slots.ts';
import type { AchievementFrame } from '../../shared/themePackage/engine.ts';
import type { ColorToken } from '../../shared/themePackage/tokens.ts';
import type { CreatureFamily } from '../../shared/avatars.ts';
import type { ThemeDefinition } from './types.ts';

export interface ThemeAcceptance {
  /** The theme key (the folder name). */
  key: string;
  /** A registered but hidden skeleton (S56g): Calm, no pictures, a full validated palette. */
  skeleton: boolean;
  level: DecoLevel;
  /** The accent the brief fixed (hex, case-insensitive). */
  accent: string;
  /** Picture slots the theme must fill (every other slot stays empty: plain). Empty for a skeleton. */
  slots: readonly PictureSlot[];
  outline: {
    edge: OutlineEdge;
    amp?: number;
    ampSmall?: number;
    radius: number;
    trim: OutlineTrim;
    /** The trim's colour token(s), weight, opacity and offset (brief 4.1); null when `trim` is `none`. */
    trimStyle: { token: ColorToken; token2?: ColorToken; weight: number; opacity: number; offset: number } | null;
    trimOn: readonly BoxKey[];
    /** Border weight and token (and the stronger dialog border where the theme names one). */
    border: { weight: number; token: ColorToken; strongWeight?: number; strongToken?: ColorToken };
    cornerBoxes: readonly BoxKey[];
    cornerDialogs: readonly OutlineDialogSize[];
    /** The corner accent's side and display size (a number, or the brief's range [min, max]); null: none. */
    corner: {
      side: 'left' | 'right';
      size: number | readonly [number, number];
      /** `dx` and `dy` from the corner point (negative: outwards, upwards); left out: 0, 0. */
      offset?: readonly [number, number];
    } | null;
    shadow: ShadowPreset;
    shadowDialog: ShadowPreset;
  } | null;
  /** Counter pieces at Full (`counter.empty` and `counter.filled`). */
  counterPieces: boolean;
  shape: { radiusStudent: string; radiusButton: string };
  fonts: { body: FontPreset; display: FontPreset };
  typography: { weightBody: number; weightStrong: number; weightHeading: number; weightDisplay: number; trackingDisplay: string };
  avatar: { saturation: number; lightness: number; lightnessSmall: number };
  icons: { strokeWidth: number; linecap: 'round' | 'square' | 'butt'; linejoin: 'round' | 'miter' | 'bevel' };
  sets: { achievementFrame: AchievementFrame; avatarFamiliesFirst: readonly CreatureFamily[] };
  celebrationColors: readonly ColorToken[];
  motion: { celebrate: { durationMs: number; easing: string }; threshold: { durationMs: number; easing: string } };
  patternOpacity: number;
  /** How each ambient picture moves, by its index (D-327); left out: the theme sets nothing (all across). */
  ambientPaths?: readonly ('drift' | 'rise')[];
  /** What the theme sets for its student strip (D-328); a value left out: the theme leaves it to `STRIP_DEFAULTS`. */
  strip?: { strength?: number; position?: number };
}

/** What the cross-theme checks need: every registered definition and both dictionaries. */
export interface AcceptanceContext {
  /** Every registered built-in definition (the theme itself may be among them). */
  themes: readonly ThemeDefinition[];
  messages: { en: Readonly<Record<string, string>>; tr: Readonly<Record<string, string>> };
}

const sameList = <T>(a: readonly T[] | undefined, b: readonly T[]) => JSON.stringify([...(a ?? [])].map(String).sort()) === JSON.stringify([...b].map(String).sort());

/** Every way a definition differs from its acceptance data (empty = accepted). */
export function acceptanceProblems(def: ThemeDefinition, acc: ThemeAcceptance, ctx?: AcceptanceContext): string[] {
  const out: string[] = [];
  const say = (what: string, got: unknown, want: unknown) => out.push(`${acc.key}: ${what} is ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
  if (def.key !== acc.key) say('key', def.key, acc.key);
  // Every WCAG pair and the accent hue rule, for skeletons too (S56g: a full, validated palette).
  for (const f of contrastFailures(def.colors, def.avatar)) out.push(`${acc.key}: contrast ${f.pair} ${f.ratio} < ${f.min}`);
  for (const f of hueFailures(def.colors)) out.push(`${acc.key}: hue ${f.a}/${f.b} ${f.degrees}° < ${f.min}°`);
  if (def.colors.accent.toLowerCase() !== acc.accent.toLowerCase()) say('accent', def.colors.accent, acc.accent);
  if (acc.skeleton) {
    if (def.pictures) say('pictures of a skeleton', Object.keys(def.pictures), []);
    if ((def.level ?? 'calm') !== 'calm') say('level of a skeleton', def.level, 'calm');
    return out;
  }
  if (def.level !== acc.level) say('level', def.level, acc.level);
  const filled = PICTURE_SLOTS.filter((s) => {
    const v = def.pictures?.[s];
    return Array.isArray(v) ? v.length > 0 : Boolean(v);
  });
  if (!sameList(filled, acc.slots)) say('filled slots', filled, acc.slots);
  for (const s of SPRITE_SLOTS) {
    const list = def.pictures?.[s];
    if (list && new Set(list).size !== list.length) out.push(`${acc.key}: ${s} repeats a picture`);
  }
  const pieces = Boolean(def.pictures?.['counter.empty'] && def.pictures?.['counter.filled']);
  if (pieces !== acc.counterPieces) say('counter pieces', pieces, acc.counterPieces);
  if (acc.outline) {
    const o = def.outline;
    if (!o) out.push(`${acc.key}: no outline`);
    else {
      for (const p of outlineProblems(o)) out.push(`${acc.key}: outline ${p}`);
      const w = acc.outline;
      if (o.edge !== w.edge) say('edge', o.edge, w.edge);
      if (w.amp !== undefined && o.amp !== w.amp) say('amp', o.amp, w.amp);
      if (w.ampSmall !== undefined && o.ampSmall !== w.ampSmall) say('ampSmall', o.ampSmall, w.ampSmall);
      if (o.radius !== w.radius) say('radius', o.radius, w.radius);
      if ((o.trim?.preset ?? 'none') !== w.trim) say('trim', o.trim?.preset ?? 'none', w.trim);
      const trimStyle = o.trim && o.trim.preset !== 'none' ? { token: o.trim.token, ...(o.trim.token2 ? { token2: o.trim.token2 } : {}), weight: o.trim.weight, opacity: o.trim.opacity, offset: o.trim.offset } : null;
      if (JSON.stringify(trimStyle) !== JSON.stringify(w.trimStyle && { token: w.trimStyle.token, ...(w.trimStyle.token2 ? { token2: w.trimStyle.token2 } : {}), weight: w.trimStyle.weight, opacity: w.trimStyle.opacity, offset: w.trimStyle.offset })) say('trim style', trimStyle, w.trimStyle);
      for (const k of ['weight', 'token', 'strongWeight', 'strongToken'] as const) if (o.border[k] !== w.border[k]) say(`border ${k}`, o.border[k], w.border[k]);
      if (!sameList(o.trimOn, w.trimOn)) say('trimOn', o.trimOn, w.trimOn);
      if (!sameList(o.cornerAccent?.boxes, w.cornerBoxes)) say('corner boxes', o.cornerAccent?.boxes ?? [], w.cornerBoxes);
      if (!sameList(o.cornerAccent?.dialogs, w.cornerDialogs)) say('corner dialogs', o.cornerAccent?.dialogs ?? [], w.cornerDialogs);
      const c = o.cornerAccent;
      if (Boolean(c) !== Boolean(w.corner)) say('corner accent', c ? { side: c.side, size: c.size } : null, w.corner);
      else if (c && w.corner) {
        if (c.side !== w.corner.side) say('corner side', c.side, w.corner.side);
        const [min, max] = typeof w.corner.size === 'number' ? [w.corner.size, w.corner.size] : w.corner.size;
        if (!(c.size >= min && c.size <= max)) say('corner size', c.size, w.corner.size);
        const offset = w.corner.offset ?? [0, 0];
        if (c.dx !== offset[0] || c.dy !== offset[1]) say('corner offset', [c.dx, c.dy], offset);
      }
      if (o.shadow !== w.shadow) say('shadow', o.shadow, w.shadow);
      if (o.shadowDialog !== w.shadowDialog) say('dialog shadow', o.shadowDialog, w.shadowDialog);
      if (o.cornerAccent && !def.pictures?.['frame.cornerAccent']) out.push(`${acc.key}: corner accent boxes without the frame.cornerAccent picture`);
    }
  }
  if ((def.shape.radiusStudent ?? def.shape.radius) !== acc.shape.radiusStudent) say('student card radius', def.shape.radiusStudent, acc.shape.radiusStudent);
  if ((def.shape.radiusButton ?? def.shape.radiusSm) !== acc.shape.radiusButton) say('button radius', def.shape.radiusButton, acc.shape.radiusButton);
  if (def.shape.shadow !== SHADOW_PRESETS[acc.outline?.shadow ?? 'soft'] && acc.outline) say('card shadow', def.shape.shadow, SHADOW_PRESETS[acc.outline.shadow]);
  if (def.typography.body !== FONT_PRESETS[acc.fonts.body]) say('body font', def.typography.body, acc.fonts.body);
  if (def.typography.display !== FONT_PRESETS[acc.fonts.display]) say('display font', def.typography.display, acc.fonts.display);
  for (const k of ['weightBody', 'weightStrong', 'weightHeading', 'weightDisplay', 'trackingDisplay'] as const) if (def.typography[k] !== acc.typography[k]) say(k, def.typography[k], acc.typography[k]);
  for (const k of ['saturation', 'lightness', 'lightnessSmall'] as const) if (def.avatar[k] !== acc.avatar[k]) say(`avatar ${k}`, def.avatar[k], acc.avatar[k]);
  for (const k of ['strokeWidth', 'linecap', 'linejoin'] as const) if (def.icons[k] !== acc.icons[k]) say(`icons ${k}`, def.icons[k], acc.icons[k]);
  if (def.sets?.achievementFrame !== acc.sets.achievementFrame) say('achievement frame', def.sets?.achievementFrame, acc.sets.achievementFrame);
  if (JSON.stringify(def.sets?.avatarFamiliesFirst ?? []) !== JSON.stringify(acc.sets.avatarFamiliesFirst)) say('avatar families first', def.sets?.avatarFamiliesFirst, acc.sets.avatarFamiliesFirst);
  if (JSON.stringify(def.celebration.colors) !== JSON.stringify(acc.celebrationColors)) say('celebration colours', def.celebration.colors, acc.celebrationColors);
  for (const m of ['celebrate', 'threshold'] as const) {
    const f = def.motion[m].full;
    if (f.durationMs !== acc.motion[m].durationMs || f.easing !== acc.motion[m].easing) say(`motion ${m}`, { durationMs: f.durationMs, easing: f.easing }, acc.motion[m]);
  }
  if (def.patternOpacity !== acc.patternOpacity) say('patternOpacity', def.patternOpacity, acc.patternOpacity);
  // By index, so the order counts (S57f): a heart that rises must not become a daisy that rises.
  if (JSON.stringify(def.ambientPaths) !== JSON.stringify(acc.ambientPaths)) say('ambient paths', def.ambientPaths, acc.ambientPaths);
  if (def.stripStrength !== acc.strip?.strength) say('strip strength', def.stripStrength, acc.strip?.strength);
  if (def.stripPosition !== acc.strip?.position) say('strip position', def.stripPosition, acc.strip?.position);
  if (ctx) {
    // Its own description in both languages (brief 4.1) and its own sound pack (choice 12).
    const others = ctx.themes.filter((d) => d.key !== def.key);
    for (const lang of ['en', 'tr'] as const) {
      const text = ctx.messages[lang][def.descriptionKey]?.trim() ?? '';
      if (!text) out.push(`${acc.key}: no ${lang} description (${def.descriptionKey})`);
      else if (others.some((d) => (ctx.messages[lang][d.descriptionKey]?.trim() ?? '') === text)) out.push(`${acc.key}: the ${lang} description is another theme's`);
    }
    if (!def.sounds) out.push(`${acc.key}: no sound pack of its own`);
    else if (others.some((d) => d.sounds && (d.sounds === def.sounds || JSON.stringify(d.sounds) === JSON.stringify(def.sounds)))) out.push(`${acc.key}: the sound pack is another theme's`);
  }
  // An empty slot is plain: never another theme's picture (no spread of another definition).
  return out;
}
