/**
 * Theming docs cannot drift (S14g, D-158, D-159): the token table and the limits in docs/THEMING.md
 * and docs/theme-package.schema.json are exactly what `npm run docs:theming` writes from the code;
 * every colour token is documented; the AI guidelines exist and point at the right files.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BAND_MIN_GAP } from '../../src/domain/themePlacement.ts';
import { builtinColors, renderSchema, renderThemingMd, SCHEMA_JSON, THEMING_MD } from '../../scripts/theme-docs.ts';
import { ASSISTANT_RESULT_MAX } from '../../src/server/modules/mcp/assistant.ts';
import { THEMING_HEADINGS, THEMING_PART_NAMES, THEMING_PARTS, themingPart } from '../../src/server/modules/mcp/themingGuide.ts';
import { ACCENT_HUE_MIN } from '../../src/shared/themePackage/contrast.ts';
import { compressedPeakDb, outputPeakDb, SOUND_LIMITS, SOUND_PARAM_LIMITS, SOUND_WORKING_RANGES } from '../../src/shared/themePackage/limits.ts';
import { makeSoundPack, playedPeak, SOUND_SCALES, soundPackProblems } from '../../src/shared/themePackage/sound.ts';
import { COLOR_TOKENS, SOUND_EVENTS, SOUND_STYLES, TOKEN_DOCS } from '../../src/shared/themePackage/tokens.ts';
import { validateThemePackage } from '../../src/shared/themePackage/validate.ts';
import { THEME_KEYS } from '../../src/shared/themes.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const lf = (s: string) => s.replace(/\r\n/gu, '\n');

describe('generated theming docs', () => {
  it('docs/THEMING.md has the current token table and limits (run npm run docs:theming)', async () => {
    const md = lf(readFileSync(THEMING_MD, 'utf8'));
    expect(md).toBe(renderThemingMd(md, await builtinColors()));
    for (const t of COLOR_TOKENS) expect(md, t).toContain(`| \`${t}\` |`);
  });

  it('docs/theme-package.schema.json is the current package schema (run npm run docs:theming)', () => {
    expect(lf(readFileSync(SCHEMA_JSON, 'utf8'))).toBe(renderSchema());
  });

  it('every colour token says what it is for', () => {
    for (const t of COLOR_TOKENS) expect(TOKEN_DOCS[t].use.length, t).toBeGreaterThan(10);
  });
});

describe('the slices of THEMING.md (S58b, D-340)', () => {
  const md = lf(readFileSync(THEMING_MD, 'utf8'));
  const h2 = md.split('\n').filter((l) => l.startsWith('## '));

  it('every heading of the contract stands in the guide exactly once, in its order', () => {
    const wanted = Object.values(THEMING_HEADINGS);
    expect(h2.filter((l) => (wanted as string[]).includes(l))).toEqual(wanted);
  });

  it('has the parts palette, packages, engine, slots, sound and pictures; each starts at its heading and stays under 48,000 characters', () => {
    expect([...THEMING_PART_NAMES].toSorted()).toEqual(['engine', 'packages', 'palette', 'pictures', 'slots', 'sound']);
    expect(ASSISTANT_RESULT_MAX).toBe(48_000);
    for (const part of THEMING_PART_NAMES) {
      const text = themingPart(md, part)!;
      const [from, to] = THEMING_PARTS[part];
      expect(text.startsWith(`${from}\n`), part).toBe(true);
      expect(text, part).not.toContain(`\n${to}\n`);
      // Room for the note in front of every tool result.
      expect(text.length, part).toBeLessThan(ASSISTANT_RESULT_MAX - 1000);
    }
  });

  it('a missing heading gives no part instead of the rest of the guide', () => {
    expect(themingPart(md.replace(`\n${THEMING_HEADINGS.celebrations}\n`, '\n## Something else\n'), 'pictures')).toBeNull();
    expect(themingPart(md.replace(`\n${THEMING_HEADINGS.pictures}\n`, '\n## Something else\n'), 'sound')).toBeNull();
    expect(themingPart(md.replaceAll('\n', '\r\n'), 'sound')).toContain('ToneNote');
  });

  it('each generated table lies in the part that needs it', () => {
    const at: Record<string, string> = { slots: 'slots', engine: 'engine', tokens: 'palette', limits: 'packages' };
    for (const [table, part] of Object.entries(at)) expect(themingPart(md, part as never), table).toContain(`<!-- BEGIN GENERATED ${table} `);
  });
});

describe('what THEMING.md tells an agent to do passes the validator (S58b)', () => {
  const md = lf(readFileSync(THEMING_MD, 'utf8'));
  /** The JSON block after an HTML comment that starts with `name`. */
  const block = (name: string) => JSON.parse(new RegExp(`<!-- ${name}[^>]*-->\\s*\`\`\`json\\n([\\s\\S]*?)\\n\`\`\``, 'u').exec(md)![1]!) as Record<string, unknown>;
  const example = (key: string) => JSON.parse(readFileSync(join(ROOT, 'docs', 'examples', `${key}.theme.json`), 'utf8')) as Record<string, unknown> & { colors: object };

  it('the dark palette passes on every base; only pictures under text are left out', () => {
    for (const key of THEME_KEYS) {
      const pkg = example(key);
      const { report } = validateThemePackage({ ...pkg, key: 'night-harbour', colors: { ...pkg.colors, ...block('dark palette') } });
      expect(report.errors, key).toEqual([]);
      expect([...new Set(report.warnings.map((w) => w.code))], key).toEqual(['TILE_LEFT_OUT']);
    }
  });

  it('the example sounds pass on every base', () => {
    const sounds = block('sounds example');
    for (const key of THEME_KEYS) expect(validateThemePackage({ ...example(key), key: 'forest', sounds }).report.errors, key).toEqual([]);
    for (const event of Object.keys(sounds.overrides as object)) expect(SOUND_EVENTS).toContain(event);
  });

  it('every corner of the safe sound ranges gives a full valid set', () => {
    expect(md).toContain(`| \`root\` | 150–1000 Hz | ${SOUND_WORKING_RANGES.root.join('–')} |`);
    expect(md).toContain(`| \`gain\` | 0.05–0.2 | ${SOUND_WORKING_RANGES.gain.join('–')} |`);
    expect(md).toContain(`| \`tempo\` | 0.5–2 | ${SOUND_WORKING_RANGES.tempo.join('–')} |`);
    expect(SOUND_PARAM_LIMITS).toEqual({ rootHz: [150, 1000], gain: [0.05, 0.2], tempo: [0.5, 2] });
    for (const root of [...SOUND_WORKING_RANGES.root, 262, 392, 523])
      for (const scale of SOUND_SCALES) for (const gain of SOUND_WORKING_RANGES.gain) for (const tempo of [...SOUND_WORKING_RANGES.tempo, 1]) expect(soundPackProblems(makeSoundPack({ root, scale, gain, tempo, wave: 'sine' })), `${root} ${scale} ${gain} ${tempo}`).toEqual([]);
    for (const style of SOUND_STYLES) expect(soundPackProblems(makeSoundPack({ root: 440, scale: 'major', gain: 0.1, wave: 'triangle', style })), style).toEqual([]);
  });

  it('the event table and the loudness advice match the limits', () => {
    for (const event of SOUND_EVENTS) {
      const max = SOUND_LIMITS.longEvents.includes(event) ? SOUND_LIMITS.longCueMaxMs : SOUND_LIMITS.shortCueMaxMs;
      expect(md, event).toMatch(new RegExp(`^\\| \`${event}\` \\| .+ \\| ${max} ms \\|$`, 'mu'));
    }
    const tap = (gain: number) => soundPackProblems(makeSoundPack({ root: 440, scale: 'major', wave: 'sine' }, { tap: [{ freq: 440, at: 0, dur: 80, type: 'sine', gain }] }));
    for (const gain of [0.05, 0.08]) expect(tap(gain), String(gain)).toEqual([]);
    for (const gain of [0.04, 0.1]) expect(tap(gain), String(gain)).not.toEqual([]);
    expect(compressedPeakDb(2.19, 100)).toBeLessThan(SOUND_LIMITS.clipDbAt100);
    expect(compressedPeakDb(8 * SOUND_LIMITS.noteGainCap, 100)).toBeGreaterThanOrEqual(SOUND_LIMITS.clipDbAt100);
    expect(SOUND_LIMITS).toMatchObject({ toneMinHz: 150, toneMaxHz: 2500, glideMaxHz: 3000, noiseMaxHz: 5000, noteGainCap: 0.3, maxNotesPerCue: 64, tapPeakDbAt80: [-12, -6] });
  });

  describe('numbers in the text that no generated table holds', () => {
    /** The loudness table: cue → what it reaches in Explorer, Strawberry Milk and Harbour, as written. */
    const loudness = (text: string) =>
      Object.fromEntries([...text.slice(text.indexOf('| Cue | Explorer | Strawberry Milk | Harbour |')).matchAll(/^\| `(\w+)` \| (−\d+\.\d) \| (−\d+\.\d) \| (−\d+\.\d) \|$/gmu)].map((m) => [m[1], m.slice(2, 5)]));
    const stated = (text: string) => ({
      topBarGap: /in a gap of at least (\d+) px/u.exec(text)?.[1],
      accentHue: /at least \*\*(\d+)°\*\* of OKLCH hue/u.exec(text)?.[1],
      gainSum: /the sum must stay \*\*under (\d\.\d)\*\*/u.exec(text)?.[1],
      loudness: loudness(text),
    });
    /** The same numbers from the code's constants and its loudness model. */
    const fromCode = () => {
      const packs = ['explorer', 'strawberry-milk', 'harbour'].map((key) => {
        const { overrides, ...params } = (example(key) as unknown as { sounds: Parameters<typeof makeSoundPack>[0] & { overrides?: Parameters<typeof makeSoundPack>[1] } }).sounds;
        return makeSoundPack(params, overrides ?? {});
      });
      // The largest sum with one decimal that the clip check still accepts.
      let sum = 0;
      while (compressedPeakDb((sum + 1) / 10, 100) < SOUND_LIMITS.clipDbAt100) sum += 1;
      const cues = ['tap', 'softChime', 'stageChange', 'clapping', 'timeUp', 'fanfare'] as const;
      return {
        topBarGap: String(BAND_MIN_GAP),
        accentHue: String(ACCENT_HUE_MIN),
        gainSum: (sum / 10).toFixed(1),
        loudness: Object.fromEntries(cues.map((cue) => [cue, packs.map((p) => outputPeakDb(playedPeak(p[cue]), 80).toFixed(1).replace('-', '−'))])),
      };
    };

    it('the top bar gap, the accent hue, the gain sum and the loudness table are those of the code', () => {
      expect(stated(md)).toEqual(fromCode());
    });

    it('a changed number would be noticed', () => {
      const code = fromCode();
      const changes: Array<[string, string]> = [
        ['at least 340 px', 'at least 240 px'],
        ['at least **50°**', 'at least **60°**'],
        ['**under 2.2**', '**under 2.3**'],
        ['| `tap` | −8.6 |', '| `tap` | −8.7 |'],
        ['| `fanfare` | −3.9 | −4.2 | −4.1 |', '| `fanfare` | −3.9 | −4.2 | −4.0 |'],
      ];
      for (const [now, then] of changes) {
        expect(md.split(now), now).toHaveLength(2);
        expect(stated(md.replace(now, then)), then).not.toEqual(code);
      }
    });
  });
});

describe('AI guidelines (D-159)', () => {
  it('AGENTS.md maps the project, its rules, commands and docs; CLAUDE.md includes it', () => {
    const agents = readFileSync(join(ROOT, 'AGENTS.md'), 'utf8');
    for (const s of ['npm run check', 'npm run build', 'docs/CONVENTIONS.md', 'docs/EXTENDING.md', 'docs/THEMING.md', 'docs/DECISIONS.md', 'docs/ROADMAP.md', 'Co-Authored-By', 'git add -A']) expect(agents, s).toContain(s);
    expect(readFileSync(join(ROOT, 'CLAUDE.md'), 'utf8')).toMatch(/^@AGENTS\.md$/mu);
    // Every repository path AGENTS.md names in backticks exists.
    const paths = [...agents.matchAll(/`((?:src|docs|scripts|tests|e2e|drizzle|deploy)\/[^`*<>\s]+)`/gu)].map((m) => m[1]!.replace(/[.,:;]$/u, ''));
    expect(paths.length).toBeGreaterThan(10);
    for (const p of paths) expect(existsSync(join(ROOT, p)), p).toBe(true);
  });

  it('THEMING.md names the MCP theme tools (S14h1, D-160) and links the worked example', () => {
    const md = readFileSync(THEMING_MD, 'utf8');
    for (const tool of ['theme_schema', 'validate_theme', 'import_theme_draft', 'export_theme']) expect(md).toContain(`\`${tool}\``);
    expect(md).toContain('classcompass://docs/theming');
    expect(md).toContain('examples/harbour.theme.json');
    expect(existsSync(join(ROOT, 'docs', 'examples', 'harbour.theme.json'))).toBe(true);
  });
});
