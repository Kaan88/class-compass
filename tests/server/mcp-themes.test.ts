/**
 * Theme authoring over MCP (S16b, D-164): the example packages are resources, Markdown resources carry
 * classcompass:// links instead of dead repository links, export_theme returns built-in themes for
 * teachers and administrators (the same package as Admin → Themes → Export), preview_theme gives the
 * contrast table, the resolved colours and the art fallback, and the server instructions point at the
 * guide. Fictional data only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { customThemes } from '../../src/server/db/schema.ts';
import { ASSISTANT_RESULT_MAX, assistantTools, THEMING_PARTS } from '../../src/server/modules/mcp/assistant.ts';
import { exampleKeys, linkDocs, resourceUriOf } from '../../src/server/modules/mcp/resources.ts';
import { SELECTABLE_THEME_KEYS, SKELETON_KEYS, THEME_KEYS } from '../../src/shared/themes.ts';
import { CONTRAST_PAIRS } from '../../src/shared/themePackage/contrast.ts';
import { makeSoundPack } from '../../src/shared/themePackage/sound.ts';
import { COLOR_TOKENS, SOUND_EVENTS } from '../../src/shared/themePackage/tokens.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { Mcp, makeToken, setAi } from '../mcp-helpers.ts';
import { buildSchool, ok, type School } from '../school-fixture.ts';
import { CUSTOM_CUES, CUSTOM_SOUNDS, OVER_LIMIT, withCustomSounds } from '../theme-sounds.ts';

// One key is always a hidden skeleton here, also once S57 has finished them all (tests/theme-state.ts).
vi.mock('../../src/shared/themes.ts', async (load) => (await import('../theme-state.ts')).themeState(await load(), 'popstage', 'skeleton'));

const ROOT = join(import.meta.dirname, '..', '..');
const example = (key: string) => JSON.parse(readFileSync(join(ROOT, 'docs', 'examples', `${key}.theme.json`), 'utf8')) as Record<string, any>;

let env: TestEnv;
let school: School;
let teacher: Mcp;
let admin: Mcp;
beforeAll(async () => {
  env = await makeEnv();
  school = await buildSchool(env);
  await setAi(school.admin, { mcpEnabled: true });
  teacher = new Mcp(env, (await makeToken(school.teacherA, { scopes: ['classes:read'] })).secret);
  admin = new Mcp(env, (await makeToken(school.admin, { scopes: ['school:read', 'themes:write'] })).secret);
  await teacher.init();
  await admin.init();
});
afterAll(async () => env.app.close());

describe('theme examples as resources (D-164)', () => {
  it('lists and reads every docs/examples package', async () => {
    const list = (await teacher.rpc('resources/list')).result.resources as Array<{ uri: string; mimeType: string }>;
    for (const key of ['ocean', ...THEME_KEYS]) {
      const uri = `classcompass://themes/examples/${key}`;
      expect(list.find((r) => r.uri === uri)?.mimeType, uri).toBe('application/json');
      const read = (await teacher.rpc('resources/read', { uri })).result.contents[0];
      expect(JSON.parse(read.text)).toEqual(example(key));
    }
  });

  it('serves THEMING.md with links rewritten to resources; the file in git keeps its relative links', async () => {
    const text = (await teacher.rpc('resources/read', { uri: 'classcompass://docs/theming' })).result.contents[0].text as string;
    expect(text).toContain('](classcompass://themes/examples/ocean)');
    expect(text).toContain('](classcompass://themes/package-schema)');
    expect(text).not.toMatch(/\]\((?:examples\/|theme-package\.schema\.json|\.\.\/AGENTS\.md|EXTENDING\.md)/u);
    expect(text).toContain('(repository file AGENTS.md, not available here)');
    expect(text).toContain('(repository file docs/EXTENDING.md, not available here)');
    const file = readFileSync(join(ROOT, 'docs', 'THEMING.md'), 'utf8');
    expect(file).toContain('](examples/ocean.theme.json)');
  });

  it('rewrites links between guides and turns pictures into text', async () => {
    const text = (await teacher.rpc('resources/read', { uri: 'classcompass://guides/en/admin' })).result.contents[0].text as string;
    expect(text).toContain('](classcompass://guides/en/ai-tools)');
    expect(text).not.toMatch(/!\[[^\]]*\]\(/u);
    expect(text).toMatch(/\(picture "[^"]*": repository file docs\/guides\/img\/en\/admin-home\.png\)/u);
  });

  it('linkDocs keeps absolute links and anchors, and maps only documents that are resources', () => {
    expect(linkDocs('[a](https://example.org/x) [b](#top) [c](admin.md#themes) [d](nope.md)', 'guides/en/x.md')).toBe(
      '[a](https://example.org/x) [b](#top) [c](classcompass://guides/en/admin#themes) d (repository file docs/guides/en/nope.md, not available here)',
    );
    expect(resourceUriOf('examples/ocean.theme.json')).toBe('classcompass://themes/examples/ocean');
    expect(resourceUriOf('examples/missing.theme.json')).toBeNull();
  });
});

describe('hidden skeletons and the AI tools (S56g, D-321)', () => {
  it('there is a hidden skeleton to test', () => {
    expect(SKELETON_KEYS).toContain('popstage');
    expect(SELECTABLE_THEME_KEYS).not.toContain('popstage');
  });

  it('theme_schema, its enums and the tool descriptions never offer a skeleton key', async () => {
    const r = await teacher.call('theme_schema', {});
    expect(r.data.builtInThemes).toEqual([...SELECTABLE_THEME_KEYS]);
    expect(r.data.schema.properties.base.enum).toEqual([...SELECTABLE_THEME_KEYS]);
    expect(r.data.schema.properties.sets.properties.mascotFrom.enum).toEqual([...SELECTABLE_THEME_KEYS]);
    const tools = JSON.stringify((await teacher.rpc('tools/list')).result.tools);
    const chat = JSON.stringify([...assistantTools('teacher'), ...assistantTools('admin')].map((t) => [t.name, t.description, z.toJSONSchema(t.input, { io: 'input', unrepresentable: 'any' })]));
    for (const k of SKELETON_KEYS) for (const text of [tools, chat]) expect(new RegExp(`\\b${k}\\b`, 'u').test(text), k).toBe(false);
  });

  it('a skeleton is not exported and is refused as a base; its example resource says it is a skeleton', async () => {
    const list = (await teacher.rpc('resources/list')).result.resources as Array<{ uri: string; title: string; description: string }>;
    for (const key of SKELETON_KEYS) {
      for (const c of [teacher, admin]) expect((await c.call('export_theme', { key })).isError, key).toBe(true);
      const bad = await teacher.call('validate_theme', { package: { ...example('ocean'), base: key } });
      expect(bad.data.report.errors.map((e: { path: string }) => e.path), key).toContain('base');
      const res = list.find((x) => x.uri === `classcompass://themes/examples/${key}`)!;
      expect(`${res.title} ${res.description}`, key).toMatch(/skeleton/iu);
    }
  });

  it('the Assistant does not hand out a skeleton example', async () => {
    const guide = assistantTools('teacher').find((t) => t.name === 'read_theming_guide')!;
    // A theme an S57 stage finishes joins the list by itself.
    const offered = exampleKeys().filter((k) => !(SKELETON_KEYS as readonly string[]).includes(k));
    expect(offered).toEqual(expect.arrayContaining(['explorer', 'ocean', 'peppermint-snow-day']));
    for (const key of SKELETON_KEYS) await expect(Promise.resolve().then(() => guide.run({} as never, { part: 'example', exampleKey: key }))).rejects.toThrow(new RegExp(`Examples: ${offered.join(', ')}$`, 'u'));
  });

  it('the theming guide parts still fit one Assistant result', async () => {
    const guide = assistantTools('teacher').find((t) => t.name === 'read_theming_guide')!;
    for (const part of Object.keys(THEMING_PARTS)) expect(String(await guide.run({} as never, { part })).length, part).toBeLessThanOrEqual(ASSISTANT_RESULT_MAX);
  });

  it('the sound part tells the Assistant every event, the note format and the loudness rules (S58a)', async () => {
    const guide = assistantTools('teacher').find((t) => t.name === 'read_theming_guide')!;
    const text = String(await guide.run({} as never, guide.input.parse({ part: 'sound' })));
    for (const event of SOUND_EVENTS) expect(text, event).toContain(`\`${event}\``);
    for (const word of ['ToneNote', 'marimba', '−12 and −6 dBFS']) expect(text).toContain(word);
    expect(text).not.toContain('## Celebration');
  });
});

describe('export_theme of a built-in theme (D-164)', () => {
  it('teachers and administrators get the same package as Admin → Themes → Export', async () => {
    for (const c of [teacher, admin]) {
      for (const key of SELECTABLE_THEME_KEYS) {
        const r = await c.call('export_theme', { key });
        expect(r.isError, r.text).toBe(false);
        expect(r.data.package).toEqual(example(key));
        expect(r.data.package.key).toBe(`${key}-copy`);
        expect(r.data.note).toContain('own key');
      }
    }
  });

  it('an unknown key is still not found', async () => {
    const r = await teacher.call('export_theme', { key: 'no-such-theme' });
    expect(r.isError).toBe(true);
  });
});

describe('preview_theme (D-164)', () => {
  it('gives every contrast pair, the resolved colours with their source and the art fallback', async () => {
    const pkg = example('ocean');
    delete pkg.colors.accent;
    const r = await teacher.call('preview_theme', { package: pkg });
    expect(r.isError, r.text).toBe(false);
    expect(r.data.report.ok).toBe(false);
    expect(r.data.base).toBe(pkg.base);
    expect(r.data.colors).toHaveLength(COLOR_TOKENS.length);
    const accent = r.data.colors.find((c: { token: string }) => c.token === 'accent');
    expect(accent).toEqual({ token: 'accent', value: example(pkg.base).colors.accent, source: 'base' });
    expect(r.data.colors.find((c: { token: string }) => c.token === 'print-ink').source).toBe('fixed');
    expect(r.data.contrast).toHaveLength(CONTRAST_PAIRS.length);
    for (const p of r.data.contrast) expect(p.pass).toBe(p.ratio >= p.min);
    expect(r.data.art.mascot.every((m: { source: string }) => m.source === (pkg.art?.mascot ? 'package' : 'base'))).toBe(true);
    expect(r.data.art.illustrations).toHaveLength(6);
  });

  it('a built-in example passes every pair and takes all art from its base', async () => {
    const r = await teacher.call('preview_theme', { package: JSON.stringify(example('explorer')) });
    expect(r.data.report.ok).toBe(true);
    expect(r.data.contrast.every((p: { pass: boolean }) => p.pass)).toBe(true);
    expect(r.data.art.decoration).toBe('base');
    expect(r.data.avatars.big.pass && r.data.avatars.small.pass).toBe(true);
  });

  it('shows an avatar-only contrast failure that the pair table cannot (review fix)', async () => {
    const pkg = example('explorer');
    pkg.avatar = { saturation: 20, lightness: 92, lightnessSmall: 92 };
    const r = await teacher.call('preview_theme', { package: pkg });
    expect(r.data.report.ok).toBe(false);
    expect(r.data.report.errors.some((e: { path: string }) => e.path.startsWith('avatar'))).toBe(true);
    expect(r.data.contrast.every((p: { pass: boolean }) => p.pass)).toBe(true);
    expect(r.data.avatars.small.pass).toBe(false);
    expect(r.data.avatars.small.ratio).toBeLessThan(r.data.avatars.small.min);
  });
});

describe('theme engine fields over MCP (S17a, D-166)', () => {
  it('theme_schema exposes scene, frame, ambient and sets with their presets', async () => {
    const r = await teacher.call('theme_schema', {});
    expect(r.isError, r.text).toBe(false);
    const props = r.data.schema.properties as Record<string, any>;
    for (const k of ['scene', 'frame', 'ambient', 'sets']) expect(props[k], k).toBeDefined();
    const text = JSON.stringify(props);
    for (const preset of ['snowDrift', 'scallop', 'torn', 'candyStripe', 'garland', 'lights', 'stitched', 'pencil', 'holly', 'compass', 'leaf', 'snowfall', 'leaves', 'snowflake', 'ornament', 'shield', 'bottomStrip'])
      expect(text, preset).toContain(`"${preset}"`);
    expect(r.data.schema.required).not.toContain('scene');
  });

  it('validate_theme accepts the Snow Day example and reports its scene', async () => {
    const r = await teacher.call('validate_theme', { package: example('peppermint-snow-day') });
    expect(r.isError, r.text).toBe(false);
    expect(r.data.report.ok).toBe(true);
    expect(r.data.report.stats).toMatchObject({ sceneLayers: 3 });
    expect(r.data.report.stats.sceneNodes).toBeGreaterThan(0);
  });

  it('validate_theme rejects unknown presets, raw colours and over-limit scenes', async () => {
    const bad = (patch: (p: Record<string, any>) => void) => {
      const p = example('peppermint-snow-day');
      patch(p);
      return p;
    };
    const cases: Array<[string, Record<string, any>]> = [
      ['frame.edge', bad((p) => (p.frame.edge = 'icicles'))],
      ['frame.trimColors', bad((p) => (p.frame.trimColors = ['#ff0000', 'surface']))],
      ['frame.snowColor', bad((p) => (p.frame.snowColor = 'red;}body{color:red'))],
      ['ambient.preset', bad((p) => (p.ambient.preset = 'confetti'))],
      ['ambient.density', bad((p) => (p.ambient.density = 500))],
      ['sets.avatarFamiliesFirst', bad((p) => (p.sets.avatarFamiliesFirst = ['dragons']))],
      ['scene.layers', bad((p) => (p.scene.layers = [...p.scene.layers, p.scene.layers[0]]))],
      ['scene.layers.0.viewBox', bad((p) => (p.scene.layers[0].viewBox = '0 0 -5 10'))],
    ];
    for (const [path, pkg] of cases) {
      const r = await teacher.call('validate_theme', { package: pkg });
      expect(r.data.report.ok, path).toBe(false);
      expect(r.data.report.errors.map((e: { path: string }) => e.path).some((p: string) => p.startsWith(path)), `${path}: ${JSON.stringify(r.data.report.errors)}`).toBe(true);
    }
    const svg = await teacher.call('validate_theme', { package: bad((p) => (p.scene.layers[1].art = "<rect x='0' y='0' width='10' height='10' style='fill:red'/>")) });
    expect(svg.data.report.errors[0]).toMatchObject({ code: 'SVG', path: 'scene.layers.1.art' });
  });

  // S21a (D-173): avatar eyes and mouths on every avatar colour and skin tone.
  it('validate_theme reports avatar faces lost on a dark body; preview_theme shows the worst body', async () => {
    const pkg = example('ocean');
    pkg.colors['avatar-white'] = '#8a90a0';
    pkg.colors['avatar-navy'] = '#4a5aa0';
    const r = await teacher.call('validate_theme', { package: pkg });
    expect(r.isError, r.text).toBe(false);
    expect(r.data.report.ok).toBe(false);
    expect(r.data.report.errors).toContainEqual(
      expect.objectContaining({ code: 'CONTRAST', path: 'colors.avatar-ink', params: expect.objectContaining({ fg: 'avatar-ink', or: 'avatar-white', bg: 'avatar-navy', min: 3 }) }),
    );
    const p = await teacher.call('preview_theme', { package: pkg });
    // A mid-grey rim also loses mid skin tones; the worst one is among the reported bodies.
    expect(p.data.avatars.features.worstBody).toMatchObject({ min: 3, pass: false });
    expect(r.data.report.errors.map((e: { params?: { bg?: string } }) => e.params?.bg)).toContain(p.data.avatars.features.worstBody.body);
    expect(p.data.avatars.features.inkOnRim.pass).toBe(true);
    const fine = await teacher.call('preview_theme', { package: example('ocean') });
    expect(fine.data.avatars.features.worstBody.pass).toBe(true);
    expect(fine.data.avatars.features.inkOnRim.pass).toBe(true);
  });

  it('preview_theme fills in the engine defaults and the derived scene-scrim', async () => {
    const pkg = example('peppermint-snow-day');
    delete pkg.colors['scene-scrim'];
    pkg.frame = { edge: 'scallop' };
    const r = await teacher.call('preview_theme', { package: pkg });
    expect(r.isError, r.text).toBe(false);
    expect(r.data.report.ok).toBe(true);
    expect(r.data.report.warnings.map((w: { code: string }) => w.code)).toContain('SCRIM_DEFAULT');
    expect(r.data.colors.find((c: { token: string }) => c.token === 'scene-scrim')).toEqual({ token: 'scene-scrim', value: pkg.colors.surface, source: 'derived' });
    expect(r.data.engine.frame).toEqual({
      edge: 'scallop',
      trim: 'none',
      corners: 'none',
      apply: ['boardBoxes', 'studentCards', 'topBar'],
      trimOn: ['routine', 'core.timer'],
      snowColor: 'surface',
      trimColors: ['accent', 'surface'],
      cornerColors: ['border'],
    });
    expect(r.data.engine.scene.layers).toHaveLength(3);
    expect(r.data.engine.scene.layers.every((l: { elements: number | null }) => typeof l.elements === 'number')).toBe(true);
    expect(r.data.engine.ambient).toMatchObject({ preset: 'snowfall', speed: 'slow' });
    expect(r.data.engine.sets).toMatchObject({ achievementFrame: 'snowflake', mascotFrom: null });
    const plain = await teacher.call('preview_theme', { package: example('ocean') });
    expect(plain.data.engine).toEqual({ scene: null, frame: null, ambient: null, sets: null });
  });

  // S17b (D-168): sound styles over MCP.
  it('theme_schema lists the sound styles; validate_theme accepts each and rejects an unknown one', async () => {
    const r = await teacher.call('theme_schema', {});
    const sounds = (r.data.schema.properties as Record<string, any>).sounds;
    const style = (sounds.anyOf?.find((x: { type?: string }) => x.type === 'object') ?? sounds).properties.style;
    expect(style.enum).toEqual(['tones', 'bells', 'marimba', 'chimes', 'musicBox']);
    expect(String(style.description)).toContain('musicBox');
    for (const s of ['tones', 'bells', 'marimba', 'chimes', 'musicBox']) {
      const pkg = example('ocean');
      pkg.sounds.style = s;
      const ok = await teacher.call('validate_theme', { package: pkg });
      expect(ok.data.report.ok, s).toBe(true);
    }
    const pkg = example('ocean');
    pkg.sounds.style = 'kazoo';
    const bad = await teacher.call('validate_theme', { package: pkg });
    expect(bad.data.report.ok).toBe(false);
    expect(bad.data.report.errors.map((e: { path: string }) => e.path)).toContain('sounds.style');
  });

  it('preview_theme names the sound style; the Snow Day example rings bells, the built-ins their own styles', async () => {
    expect((await teacher.call('preview_theme', { package: example('peppermint-snow-day') })).data.soundStyle).toBe('bells');
    expect((await teacher.call('preview_theme', { package: example('ocean') })).data.soundStyle).toBe('tones');
    const expected = { explorer: 'marimba', animals: 'musicBox', classroom: 'chimes' } as const;
    for (const key of ['explorer', 'animals', 'classroom'] as const) {
      const back = await teacher.call('export_theme', { key });
      expect(back.data.package.sounds.style, key).toBe(expected[key]);
    }
  });

  it('import_theme_draft keeps the new fields (administrators)', async () => {
    const pkg = example('peppermint-snow-day');
    pkg.key = 'mcp-snow-draft';
    const r = await admin.call('import_theme_draft', { package: pkg });
    expect(r.isError, r.text).toBe(false);
    expect(r.data.status).toBe('draft');
    const back = await admin.call('export_theme', { key: 'mcp-snow-draft' });
    expect(back.data.package.scene.layers).toHaveLength(3);
    expect(back.data.package.frame).toEqual(pkg.frame);
  });
});

describe('custom sounds over MCP (S58a, THM-7)', () => {
  /** What a package really plays, as the client and the validator build it. */
  const resolved = (pkg: any) => {
    const { overrides, ...params } = pkg.sounds;
    return makeSoundPack(params, overrides ?? {});
  };

  it('a teacher’s draft keeps every sound parameter and cue through validate, preview, storage, approval and export; a copy imports the same', async () => {
    const pkg = { ...withCustomSounds(example('ocean')), key: 'mcp-own-sounds' };
    const author = new Mcp(env, (await makeToken(school.teacherA, { scopes: ['themes:draft'], name: 'Sounds' })).secret);
    await author.init();
    const checked = await author.call('validate_theme', { package: pkg });
    expect(checked.data.report.errors).toEqual([]);
    const cues = (await author.call('preview_theme', { package: pkg })).data.cues as Array<{ event: string; source: string; lengthMs: number; maxLengthMs: number; peakDbAt100: number; pass: boolean }>;
    expect(cues.map((c) => c.event)).toEqual([...SOUND_EVENTS]);
    expect(cues.filter((c) => c.source === 'package').map((c) => c.event).sort()).toEqual(Object.keys(CUSTOM_CUES).sort());
    expect(cues.every((c) => c.pass && c.lengthMs <= c.maxLengthMs && c.peakDbAt100 < 0)).toBe(true);
    expect(cues.find((c) => c.event === 'timeUp')).toMatchObject({ lengthMs: 2140, maxLengthMs: 2500 });

    const made = await author.call('import_theme_draft', { package: pkg });
    expect(made.isError, made.text).toBe(false);
    expect(made.data.status).toBe('draft');
    const row = env.db.select().from(customThemes).where(eq(customThemes.key, pkg.key)).get()!;
    expect(row).toMatchObject({ status: 'draft', createdBy: school.ayse.id });
    expect((row.packageJson as any).sounds).toEqual(pkg.sounds);
    // Still a draft: neither the teacher nor a screen gets it before an administrator enables it (THM-6).
    expect((await author.call('export_theme', { key: pkg.key })).isError).toBe(true);
    expect((await school.teacherA.get(`/api/themes/custom/${pkg.key}`)).status).toBe(404);

    const exported = (await admin.call('export_theme', { key: pkg.key })).data.package;
    expect(exported.sounds).toEqual(pkg.sounds);
    await ok(school.admin.post(`/api/admin/themes/${pkg.key}/enable`, {}));
    const live = await ok(school.teacherA.get(`/api/themes/custom/${pkg.key}`));
    expect(live.sounds).toEqual(pkg.sounds);
    expect((await author.call('export_theme', { key: pkg.key })).data.package).toEqual(live);

    const copy = await admin.call('import_theme_draft', { package: JSON.stringify({ ...exported, key: 'mcp-own-sounds-copy' }) });
    expect(copy.isError, copy.text).toBe(false);
    const back = (await admin.call('export_theme', { key: 'mcp-own-sounds-copy' })).data.package;
    expect(resolved(back)).toEqual(resolved(pkg));
    // Not the base theme's sounds, nor the generated cues.
    expect(resolved(back).timeUp).not.toEqual(resolved({ sounds: { ...pkg.sounds, overrides: {} } }).timeUp);
  });

  it.each(OVER_LIMIT)('$event: a cue with "$kind" is named by validate_theme and preview_theme and never saved', async ({ event, kind, notes }) => {
    const pkg = { ...withCustomSounds(example('ocean'), { event, notes }), key: 'mcp-too-much' };
    const { report } = (await admin.call('validate_theme', { package: pkg })).data;
    expect(report.errors).toEqual([expect.objectContaining({ code: 'SOUND', path: `sounds.overrides.${event}`, params: expect.objectContaining({ event, kind }) })]);
    const cues = (await admin.call('preview_theme', { package: pkg })).data.cues as Array<{ event: string; pass: boolean }>;
    expect(cues.filter((c) => !c.pass).map((c) => c.event)).toEqual([event]);
    const refused = await admin.call('import_theme_draft', { package: pkg });
    expect(refused.isError).toBe(true);
    expect(env.db.select().from(customThemes).where(eq(customThemes.key, pkg.key)).all()).toEqual([]);
  });

  it('a silent package and sounds that do not pass the schema have no cues', async () => {
    const cuesOf = async (sounds: unknown) => (await teacher.call('preview_theme', { package: { ...example('ocean'), sounds } })).data.cues;
    expect(await cuesOf(null)).toEqual([]);
    expect(await cuesOf({ ...CUSTOM_SOUNDS, style: 'kazoo' })).toEqual([]);
  });
});

describe('server instructions (D-164)', () => {
  it('tell the agent where theme work starts', async () => {
    const c = new Mcp(env, (await makeToken(school.teacherA, { scopes: ['classes:read'], name: 'Instr' })).secret);
    const init = await c.init();
    expect(init.instructions).toContain('classcompass://docs/theming');
    expect(init.instructions).toContain('validate_theme');
    expect(init.instructions).toContain('import_theme_draft');
  });
});
