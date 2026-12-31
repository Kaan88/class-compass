/**
 * `npm run docs:theming` (S14g, D-158, D-159): writes the generated parts of the theming docs.
 * - `docs/theme-package.schema.json`: the JSON Schema of a theme package (from the shared zod schema);
 * - the token table in docs/THEMING.md (every colour token, what it is for, its contrast rules and the
 *   value in each built-in theme), between the `tokens` markers;
 * - the limits table in docs/THEMING.md (from `shared/themePackage/limits.ts`), between the `limits` markers;
 * - the picture slots (from `shared/themePackage/slots.ts`) and the presets, between the `slots` and `engine` markers.
 * `tests/docs/theming.test.ts` fails when the files differ from what this script would write, so the
 * docs cannot drift from the code. `--check` only reports.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOX_KEYS } from '../src/shared/classroomLayout.ts';
import { THEME_KEYS } from '../src/shared/themes.ts';
import { AVATAR_BODY_TOKENS, AVATAR_FEATURE_INK, AVATAR_FEATURE_MIN, AVATAR_FEATURE_RIM, CONTRAST_PAIRS, DERIVED_CONTRAST_PAIRS } from '../src/shared/themePackage/contrast.ts';
import { ACHIEVEMENT_FRAMES } from '../src/shared/themePackage/engine.ts';
import { OUTLINE_DIALOG_SIZES, OUTLINE_EDGES, OUTLINE_LIMITS, OUTLINE_TRIMS } from '../src/shared/themePackage/frame.ts';
import { MOTION_LIMITS, PACKAGE_LIMITS, PATTERN_LIMITS, SETS_LIMITS, SOUND_LIMITS, SOUND_PARAM_LIMITS, STYLE_LIMITS } from '../src/shared/themePackage/limits.ts';
import { SHADOW_PRESET_NAMES } from '../src/shared/themePackage/presets.ts';
import { DECO_LEVELS, PICTURE_BUDGETS, PICTURE_SLOTS, SLOTS, type SlotSpec } from '../src/shared/themePackage/slots.ts';
import { themePackageJsonSchema } from '../src/shared/themePackage/schema.ts';
import { COLOR_TOKENS, FIXED_COLOR_TOKENS, SOUND_STYLES, TOKEN_DOCS, TOKEN_GROUPS, type ColorToken, type TokenGroup } from '../src/shared/themePackage/tokens.ts';

const ROOT = join(import.meta.dirname, '..');
export const THEMING_MD = join(ROOT, 'docs', 'THEMING.md');
export const SCHEMA_JSON = join(ROOT, 'docs', 'theme-package.schema.json');

const begin = (name: string) => `<!-- BEGIN GENERATED ${name} (npm run docs:theming; do not edit by hand) -->`;
const end = (name: string) => `<!-- END GENERATED ${name} -->`;

/** The built-in themes' colours (their token sheets are plain TypeScript, so this runs in Node). */
export async function builtinColors(): Promise<Record<string, Record<ColorToken, string>>> {
  const out: Record<string, Record<ColorToken, string>> = {};
  for (const key of THEME_KEYS) {
    const mod = (await import(`../src/client/themes/${key}/tokens.ts`)) as { colors: Record<ColorToken, string> };
    out[key] = mod.colors;
  }
  return out;
}

function contrastOf(token: ColorToken): string {
  const rules = CONTRAST_PAIRS.filter((p) => p.fg === token || p.bg === token).map((p) => (p.fg === token ? `on ${p.bg} ≥ ${p.min}` : `under ${p.fg} ≥ ${p.min}`));
  for (const { fg, bg, min } of DERIVED_CONTRAST_PAIRS)
    if (token === bg) rules.push(`under derived ${fg} ≥ ${min}`);
  if (token === 'avatar-text') rules.push('on every avatar hue ≥ 3 (big) / 4.5 (small)');
  // S21a (D-173): avatar eyes and mouths.
  if (token === AVATAR_FEATURE_INK) rules.push(`on ${AVATAR_FEATURE_RIM} ≥ ${AVATAR_FEATURE_MIN}; it or ${AVATAR_FEATURE_RIM} on every avatar colour and skin tone ≥ ${AVATAR_FEATURE_MIN}`);
  if (token === AVATAR_FEATURE_RIM) rules.push(`under ${AVATAR_FEATURE_INK} ≥ ${AVATAR_FEATURE_MIN}; it or ${AVATAR_FEATURE_INK} on every avatar colour and skin tone ≥ ${AVATAR_FEATURE_MIN}`);
  if (AVATAR_BODY_TOKENS.includes(token)) rules.push(`under ${AVATAR_FEATURE_INK} or ${AVATAR_FEATURE_RIM} ≥ ${AVATAR_FEATURE_MIN}`);
  return rules.length ? rules.join('; ') : '–';
}

export function renderTokenTable(colors: Record<string, Record<ColorToken, string>>): string {
  const keys = Object.keys(colors);
  const lines: string[] = [begin('tokens'), ''];
  lines.push(`${COLOR_TOKENS.length} colour tokens, emitted as \`--cc-<token>\`. Contrast rules use WCAG ratios (\`fg on bg ≥ min\`). Values are those of the built-in themes.`);
  for (const group of Object.keys(TOKEN_GROUPS) as TokenGroup[]) {
    const tokens = COLOR_TOKENS.filter((t) => TOKEN_DOCS[t].group === group);
    if (!tokens.length) continue;
    lines.push('', `#### ${TOKEN_GROUPS[group]}`, '', `| Token | Used for | Contrast | ${keys.join(' | ')} |`, `|---|---|---|${keys.map(() => '---').join('|')}|`);
    for (const t of tokens) {
      const fixed = (FIXED_COLOR_TOKENS as readonly string[]).includes(t) ? ' (fixed, not in packages)' : '';
      lines.push(`| \`${t}\` | ${TOKEN_DOCS[t].use}${fixed} | ${contrastOf(t)} | ${keys.map((k) => `\`${colors[k]![t]}\``).join(' | ')} |`);
    }
  }
  lines.push('', end('tokens'));
  return lines.join('\n');
}

const r = (x: readonly [number, number], unit = '') => `${x[0]}–${x[1]}${unit}`;
const lim = (x: { min: number; max: number }) => `${x.min}–${x.max}`;
export function renderLimits(): string {
  const S = SOUND_LIMITS;
  const O = OUTLINE_LIMITS;
  const rows: Array<[string, string]> = [
    ['Package file', `≤ ${PACKAGE_LIMITS.maxBytes / 1024} KB; names ≤ ${PACKAGE_LIMITS.nameMax} characters, descriptions ≤ ${PACKAGE_LIMITS.descriptionMax}; at most ${PACKAGE_LIMITS.maxCustomThemes} imported themes per school`],
    ['Pattern opacity', `≤ ${PATTERN_LIMITS.opacityMax} (≤ ${PATTERN_LIMITS.builtinOpacityMax} for a built-in theme, contrast measured on its tile)`],
    ['Motion', `${MOTION_LIMITS.minMs}–${MOTION_LIMITS.maxMs} ms, plays once, opacity turns at most ${MOTION_LIMITS.maxOpacityTurns}×; reduced motion = fade only`],
    ['Sound cue length', `≤ ${S.shortCueMaxMs} ms; ${S.longEvents.join(', ')} ≤ ${S.longCueMaxMs} ms; ≤ ${S.maxNotesPerCue} notes`],
    ['Sound note', `gain ≤ ${S.noteGainCap}; tones ${S.toneMinHz}–${S.toneMaxHz} Hz (a glide may end at ≤ ${S.glideMaxHz} Hz); noise band ≤ ${S.noiseMaxHz} Hz`],
    ['Loudness', `a tap at class volume 80 peaks between ${S.tapPeakDbAt80[0]} and ${S.tapPeakDbAt80[1]} dBFS; no cue reaches ${S.clipDbAt100} dBFS at volume 100`],
    ['Sound parameters', `root ${r(SOUND_PARAM_LIMITS.rootHz, ' Hz')}, gain ${r(SOUND_PARAM_LIMITS.gain)}, tempo ${r(SOUND_PARAM_LIMITS.tempo)}`],
    [
      'Sound style (S17b)',
      `${SOUND_STYLES.map((x) => `\`${x}\``).join(', ')} (default \`tones\`); app-defined partials whose gains add up to the note gain, inside the note; partials above ${S.partialMaxHz} Hz are left out`,
    ],
    ['Typography', `weights ${r(STYLE_LIMITS.weight)}; letter-spacing ${r(STYLE_LIMITS.trackingEm, ' em')}; system font presets only`],
    ['Shape', `radius ${r(STYLE_LIMITS.radiusRem, ' rem')} (small ${r(STYLE_LIMITS.radiusSmRem, ' rem')}); borders ${r(STYLE_LIMITS.borderPx, ' px')} (strong ${r(STYLE_LIMITS.borderStrongPx, ' px')}); shadow presets only`],
    ['Icons and avatars', `icon stroke ${r(STYLE_LIMITS.iconStroke)}; avatar saturation ${r(STYLE_LIMITS.avatarSaturation, ' %')}, lightness ${r(STYLE_LIMITS.avatarLightness, ' %')}`],
    ['Celebration colours', `${r(PACKAGE_LIMITS.celebrationColors)} colour tokens`],
    [
      'Outline (S56b)',
      `radius ${lim(O.radius)} px; amp ${lim(O.amp)} px (0 for a straight edge), ampSmall ${lim(O.ampSmall)} px; border ${lim(O.border)} px; trim weight ${lim(O.trimWeight)} px, opacity ${lim(O.trimOpacity)}, offset ${lim(O.trimOffset)} px; corner picture ${lim(O.cornerSize)} px, moved ${O.cornerOffset.min} to ${O.cornerOffset.max} px`,
    ],
    ['Sets (S17a)', `avatarFamiliesFirst ${r(SETS_LIMITS.avatarFamiliesFirst)} families`],
  ];
  return [begin('limits'), '', '| What | Limit |', '|---|---|', ...rows.map(([a, b]) => `| ${a} | ${b} |`), '', end('limits')].join('\n');
}

const names = (list: readonly string[]) => list.map((x) => `\`${x}\``).join(', ');

/** The picture slots of a built-in theme (S56a, D-320; in the guide since S58b). */
export function renderSlots(): string {
  const kb = (bytes: number) => `${bytes / 1024} KB`;
  const size = (s: { w: number; h: number }) => `${s.w}×${s.h}`;
  const rows = PICTURE_SLOTS.map((slot) => {
    const s: SlotSpec = SLOTS[slot];
    const sizes = [s.size, ...(s.accept ?? [])].map(size).join(' or ');
    return `| \`${slot}\` | ${s.kind} | ${sizes} | ${kb(s.maxBytes)}${s.count ? `, at most ${s.count} pictures` : ''} | \`${s.level}\` | ${s.use} |`;
  });
  const B = PICTURE_BUDGETS;
  return [
    begin('slots'),
    '',
    '| Slot | Kind | Stored size (px) | Largest file | Drawn from | Use |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
    `Budgets of one theme: ${names(B.criticalSlots)} together at most ${kb(B.critical)}; ${names(B.studentHomeSlots)} (the student home) at most ${kb(B.studentHome)}; all pictures at most ${B.theme / 1024 / 1024} MB.`,
    '',
    end('slots'),
  ].join('\n');
}

/** The presets a package may choose from for the theme engine (S17a, S58a). */
export function renderEngine(): string {
  const rows: Array<[string, string]> = [
    ['`level`', names(DECO_LEVELS)],
    ['`outline.edge`', names(OUTLINE_EDGES)],
    ['`outline.trim.preset`', names(OUTLINE_TRIMS)],
    ['`outline.shadow` / `outline.shadowDialog`', names(SHADOW_PRESET_NAMES)],
    ['`outline.cornerAccent.dialogs`', names(OUTLINE_DIALOG_SIZES)],
    ['`outline.trimOn` / `outline.cornerAccent.boxes`', names(BOX_KEYS)],
    ['`sets.achievementFrame`', names(ACHIEVEMENT_FRAMES)],
  ];
  return [begin('engine'), '', '| Field | Presets |', '|---|---|', ...rows.map(([a, b]) => `| ${a} | ${b} |`), '', end('engine')].join('\n');
}

export const renderSchema = () => `${JSON.stringify(themePackageJsonSchema(), null, 2)}\n`;

/** THEMING.md with its generated blocks replaced. */
export function renderThemingMd(current: string, colors: Record<string, Record<ColorToken, string>>): string {
  const swap = (text: string, name: string, block: string) => {
    const a = text.indexOf(begin(name));
    const b = text.indexOf(end(name));
    if (a === -1 || b === -1 || b < a) throw new Error(`docs/THEMING.md has no ${name} markers`);
    return text.slice(0, a) + block + text.slice(b + end(name).length);
  };
  return swap(swap(swap(swap(current, 'tokens', renderTokenTable(colors)), 'limits', renderLimits()), 'engine', renderEngine()), 'slots', renderSlots());
}

if (import.meta.main) {
  const check = process.argv.includes('--check');
  const colors = await builtinColors();
  const md = readFileSync(THEMING_MD, 'utf8');
  const nextMd = renderThemingMd(md, colors);
  const nextSchema = renderSchema();
  let schemaNow = '';
  try {
    schemaNow = readFileSync(SCHEMA_JSON, 'utf8');
  } catch {
    /* first run */
  }
  const stale = [nextMd !== md ? 'docs/THEMING.md' : null, nextSchema !== schemaNow ? 'docs/theme-package.schema.json' : null].filter(Boolean);
  if (check) {
    if (stale.length) {
      console.error(`Out of date: ${stale.join(', ')}. Run npm run docs:theming.`);
      process.exit(1);
    }
    console.log('Theming docs are up to date.');
  } else {
    writeFileSync(THEMING_MD, nextMd);
    writeFileSync(SCHEMA_JSON, nextSchema);
    console.log(stale.length ? `Updated ${stale.join(', ')}.` : 'Theming docs were already up to date.');
  }
}
