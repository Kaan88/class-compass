/**
 * Theme authoring over MCP (S16b, D-164): the example packages are resources, Markdown resources carry
 * classcompass:// links instead of dead repository links, export_theme returns built-in themes for
 * teachers and administrators (the same package as Admin → Themes → Export), preview_theme gives the
 * contrast table and the resolved colours, and the server instructions point at the
 * guide. Fictional data only.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { customThemes, themeBuildJobs, themeBuildPictures } from '../../src/server/db/schema.ts';
import { ASSISTANT_RESULT_MAX, assistantTools } from '../../src/server/modules/mcp/assistant.ts';
import { THEMING_PARTS } from '../../src/server/modules/mcp/themingGuide.ts';
import { PROMPTS } from '../../src/server/modules/mcp/prompts.ts';
import { capabilityLines } from '../../src/server/modules/assistantChat/agent.ts';
import { exampleKeys, linkDocs, resourceUriOf } from '../../src/server/modules/mcp/resources.ts';
import { THEME_KEYS } from '../../src/shared/themes.ts';
import { ACCENT_STRONG_CONTRAST, CONTRAST_PAIRS } from '../../src/shared/themePackage/contrast.ts';
import { makeSoundPack } from '../../src/shared/themePackage/sound.ts';
import { ACHIEVEMENT_FRAMES } from '../../src/shared/themePackage/engine.ts';
import { OUTLINE_EDGES, OUTLINE_TRIMS } from '../../src/shared/themePackage/frame.ts';
import { DECO_LEVELS } from '../../src/shared/themePackage/slots.ts';
import { COLOR_TOKENS, SOUND_EVENTS } from '../../src/shared/themePackage/tokens.ts';
import { hashThemeAsset } from '../../src/server/modules/files/themePicture.ts';
import { writePicture } from '../../src/server/modules/themes/builds/storage.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { Mcp, makeToken, setAi } from '../mcp-helpers.ts';
import { BUILD_ID, BUILD_TEXTS, BUILD_TOOLS, mockThemeBuildEndpoints } from '../theme-build-fixture.ts';
import { buildSchool, ok, type School } from '../school-fixture.ts';
import { CUSTOM_CUES, CUSTOM_SOUNDS, OVER_LIMIT, withCustomSounds } from '../theme-sounds.ts';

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
afterAll(async () => {
  try {
    await setAi(school.admin, { mcpEnabled: false });
  } finally {
    await env.app.close();
  }
});

describe('S62 theme-build tools (THM-10, THM-11)', () => {
  it('lists and allows only administrators with themes:write; a token cannot approve a paid card', async () => {
    const without = new Mcp(env, (await makeToken(school.admin, { scopes: ['school:read'], name: 'No theme writes' })).secret);
    const draftingTeacher = new Mcp(env, (await makeToken(school.teacherA, { scopes: ['themes:draft'], name: 'Drafts only' })).secret);
    await without.init();
    await draftingTeacher.init();
    const names = async (c: Mcp) => ((await c.rpc('tools/list')).result.tools as Array<{ name: string }>).map((t) => t.name).filter((n) => n.startsWith('theme_build_'));
    expect(await names(admin)).toEqual(BUILD_TOOLS);
    expect(await names(without)).toEqual([]);
    expect(await names(draftingTeacher)).toEqual([]);
    for (const name of BUILD_TOOLS) {
      const args = name === 'theme_build_status' ? { id: BUILD_ID, includeLook: true }
        : name === 'theme_build_change' ? { id: BUILD_ID, lookVersion: 1, remove: ['outline'] } : {};
      expect((await without.call(name, args)).text).toContain('SCOPE_NOT_GRANTED');
      expect((await draftingTeacher.call(name, args)).text).toContain('ROLE_MISMATCH');
    }
    expect((await admin.call('theme_build_make', { id: BUILD_ID, group: 'mascot-first' })).text).toContain('PICTURE_CONFIRMATION_REQUIRED');
  });

  it('D-373: refuses extra words for the plain card texture without changing it', async () => {
    const source = { ...example('harbour'), key: 'plain-card-grain' };
    const build = await ok(school.admin.post('/api/admin/theme-builds', { source: JSON.stringify(source), texts: BUILD_TEXTS }));
    const args = { id: build.id, picture: 'texture', note: 'linen weave', choice: 'none' };
    const assistant = assistantTools('admin').find((tool) => tool.name === 'theme_build_change')!;
    expect(assistant.input.safeParse(args).error?.issues).toContainEqual(expect.objectContaining({
      path: ['note'], message: 'This picture does not take extra words.',
    }));
    const result = await admin.call('theme_build_change', args);
    expect(result.isError).toBe(true);
    expect(result.text).toContain('This picture does not take extra words.');
    const url = `/api/admin/theme-builds/${build.id}`;
    expect((await ok(school.admin.get(url))).version).toBe(build.version);
    const choice = await admin.call('theme_build_change', { id: build.id, picture: 'texture', choice: 'none' });
    expect(choice.isError, choice.text).toBe(false);
    expect((await ok(school.admin.get(url))).pictures).toContainEqual(expect.objectContaining({ id: 'texture', note: '', choice: 'none', attempts: 0 }));
  });

  it('THM-15: an administrator token reads only the look and quotes its version to edit it without buying pictures', async () => {
    const source = {
      ...example('harbour'), key: 'mcp-build-look', patternOpacity: 0, ambient: { behaviour: 'rise' },
      name: { en: 'Copper Shore', tr: 'Bakır Kıyı' },
      description: { en: 'A copper shore in winter', tr: 'Kışın bakır renkli bir kıyı' },
    };
    const { id } = await ok(school.admin.post('/api/admin/theme-builds', { source: JSON.stringify(source), texts: BUILD_TEXTS }));
    const url = `/api/admin/theme-builds/${id}`, lookUrl = url + '/look';
    const file = randomUUID();
    const bytes = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#aaaaaa' } }).webp().toBuffer();
    const sha = hashThemeAsset(bytes);
    writePicture(env.deps.config, id, file, bytes);
    const picture = and(eq(themeBuildPictures.buildId, id), eq(themeBuildPictures.picture, 'mascot.idle'));
    env.db.update(themeBuildPictures).set({ file, sha, origin: 'uploaded', note: 'A private picture note' }).where(picture).run();
    const savedPicture = env.db.select().from(themeBuildPictures).where(picture).get()!;
    const build = await ok(school.admin.get(url));
    expect(build.pictures).toContainEqual(expect.objectContaining({ id: 'mascot.idle', sha }));
    const original = await ok(school.admin.get(lookUrl));
    const pinned = await ok(school.admin.patch(lookUrl, { version: original.version,
      edit: { kind: 'set', look: { ...original.look, ambient: source.ambient }, pins: ['patternOpacity', 'name.en', 'description'] } }));

    const read = await admin.call('theme_build_status', { id, includeLook: true });
    expect(read.isError, read.text).toBe(false);
    const visibleLook = Object.fromEntries(Object.entries(pinned.look).filter(([key]) => key !== 'name' && key !== 'description'));
    expect(read.data).toEqual({ look: visibleLook, pins: ['patternOpacity'], lookVersion: pinned.version });
    expect(read.text).not.toMatch(/Copper Shore|private picture note|yellow scarf|mascot\.idle|theme-assets|\/pictures\//u);
    expect(read.text).not.toContain(sha);
    expect(read.text).not.toContain(file);
    const missingId = await admin.call('theme_build_status', { includeLook: true });
    expect(missingId.isError).toBe(true);
    expect(missingId.text).toContain('includeLook requires a build id');

    const plain = await admin.call('theme_build_status', { id });
    expect(plain.isError, plain.text).toBe(false);
    expect(plain.data).toMatchObject({ texts: BUILD_TEXTS, pictures: expect.any(Array) });
    expect(plain.data).not.toHaveProperty('lookVersion');

    const appearance = { ...source, patternOpacity: 0.05 };
    for (const edit of [{ package: appearance }, { remove: ['ambient'] }]) {
      const noVersion = await admin.call('theme_build_change', { id, ...edit });
      expect(noVersion.isError).toBe(true);
      expect(noVersion.text).toContain('Appearance edits require the lookVersion');
    }
    const updated = await admin.call('theme_build_change', { id, lookVersion: read.data.lookVersion, package: appearance, remove: ['ambient'] });
    expect(updated.isError, updated.text).toBe(false);
    expect(updated.data).toMatchObject({ changed: ['ambient'], keptPins: ['patternOpacity'] });

    const stale = await admin.call('theme_build_change', { id, lookVersion: read.data.lookVersion, package: appearance });
    expect(stale.isError).toBe(true);
    expect(stale.text).toContain('THEME_LOOK_CHANGED');
    expect(stale.text).toContain('Read it again before making edits');
    const current = await ok(school.admin.get(lookUrl));
    expect(current.version).toBe(pinned.version + 1);
    expect(current.look).not.toHaveProperty('ambient');
    expect(current.look).toMatchObject({ patternOpacity: 0, name: source.name, description: source.description });

    const paid = await admin.call('theme_build_make', { id, group: 'missing' });
    expect(paid.isError).toBe(true);
    expect(paid.text).toContain('PICTURE_CONFIRMATION_REQUIRED');
    expect(env.db.select().from(themeBuildJobs).where(eq(themeBuildJobs.buildId, id)).all()).toEqual([]);
    expect(env.db.select().from(themeBuildPictures).where(picture).get()).toEqual(savedPicture);
  });

  it('checks the package before starting and explains a blocked name without repeating it', async () => {
    const fakeBuild = mockThemeBuildEndpoints();
    try {
      const badPackage = await admin.call('theme_build_start', { package: '{}', texts: BUILD_TEXTS });
      expect(badPackage.text).toContain('validation error');
      expect(fakeBuild.create).not.toHaveBeenCalled();
      const r = await admin.call('theme_build_start', { package: example('harbour'), texts: { ...BUILD_TEXTS, mascot: 'Fictionalname the fox' } });
      expect(r.isError).toBe(true);
      expect(r.text).toContain('NAME_IN_PROMPT');
      expect(r.text).toContain('children, staff, classes or the school');
      expect(r.text).not.toContain('Fictionalname');
      expect(fakeBuild.create).toHaveBeenCalledTimes(1);
      fakeBuild.setNotReady('notTested');
      const list = await admin.call('theme_build_status');
      expect(list.isError, list.text).toBe(false);
      expect(list.data.notReady).toContain('has not passed Test pictures');
    } finally {
      fakeBuild.restore();
    }
  });
});

describe('theme examples as resources (D-164)', () => {
  it('lists and reads every docs/examples package', async () => {
    const list = (await teacher.rpc('resources/list')).result.resources as Array<{ uri: string; mimeType: string }>;
    for (const key of ['harbour', ...THEME_KEYS]) {
      const uri = `classcompass://themes/examples/${key}`;
      expect(list.find((r) => r.uri === uri)?.mimeType, uri).toBe('application/json');
      const read = (await teacher.rpc('resources/read', { uri })).result.contents[0];
      expect(JSON.parse(read.text)).toEqual(example(key));
    }
  });

  it('serves THEMING.md with links rewritten to resources; the file in git keeps its relative links', async () => {
    const text = (await teacher.rpc('resources/read', { uri: 'classcompass://docs/theming' })).result.contents[0].text as string;
    expect(text).toContain('](classcompass://themes/examples/harbour)');
    expect(text).toContain('](classcompass://themes/package-schema)');
    expect(text).not.toMatch(/\]\((?:examples\/|theme-package\.schema\.json|\.\.\/AGENTS\.md|EXTENDING\.md)/u);
    expect(text).toContain('(repository file AGENTS.md, not available here)');
    expect(text).toContain('(repository file docs/EXTENDING.md, not available here)');
    const file = readFileSync(join(ROOT, 'docs', 'THEMING.md'), 'utf8');
    expect(file).toContain('](examples/harbour.theme.json)');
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
    expect(resourceUriOf('examples/harbour.theme.json')).toBe('classcompass://themes/examples/harbour');
    expect(resourceUriOf('examples/missing.theme.json')).toBeNull();
  });
});

describe('the built-in keys and the AI tools (S58a, D-337)', () => {
  it('theme_schema and its base enum name the six themes; no tool offers a removed theme or an old field', async () => {
    const r = await teacher.call('theme_schema', {});
    expect(r.data.builtInThemes).toEqual([...THEME_KEYS]);
    expect(r.data.schema.properties.base.enum).toEqual([...THEME_KEYS]);
    for (const field of ['art', 'scene', 'frame', 'mascotName', 'decoOpacity']) expect(r.data.schema.properties, field).not.toHaveProperty(field);
    const ambient = r.data.schema.properties.ambient;
    expect(ambient.additionalProperties).toBe(false);
    expect(ambient.properties.density.enum).toEqual(['few', 'normal', 'many']);
    expect(ambient.properties.moves.maxItems).toBe(4);
    expect(ambient.properties.moves.items.enum).toContain('automatic');
    expect(r.data.schema.properties.sets.properties).not.toHaveProperty('mascotFrom');
    const chat = [...assistantTools('teacher'), ...assistantTools('admin')].map((t) => [t.name, t.description, z.toJSONSchema(t.input, { io: 'input', unrepresentable: 'any' })]);
    const themeTools = (list: Array<{ name: string }>) => JSON.stringify(list.filter((t) => /theme|theming/u.test(t.name)));
    const tools = themeTools((await teacher.rpc('tools/list')).result.tools);
    expect(tools).toContain('strawberry-milk');
    for (const text of [tools, JSON.stringify(chat.filter(([name]) => /theme|theming/u.test(String(name))))]) expect(text).not.toMatch(/'animals'|"animals"|ocean|peppermint|mascotFrom/u);
  });

  it('a removed theme is not exported and is refused as a base, with the six that are there', async () => {
    for (const key of ['animals', 'classroom']) {
      for (const c of [teacher, admin]) expect((await c.call('export_theme', { key })).isError, key).toBe(true);
      const bad = await teacher.call('validate_theme', { package: { ...example('harbour'), base: key } });
      expect(bad.data.report.errors).toEqual([expect.objectContaining({ code: 'BASE_REMOVED', path: 'base' })]);
      expect(bad.data.report.errors[0].message).toContain(THEME_KEYS.join(', '));
    }
  });

  it('the Assistant hands out the examples that exist: the six themes and harbour', async () => {
    const guide = assistantTools('teacher').find((t) => t.name === 'read_theming_guide')!;
    expect([...exampleKeys()].sort()).toEqual([...THEME_KEYS, 'harbour'].sort());
    expect(await guide.run({} as never, guide.input.parse({ part: 'example' }))).toEqual(example('harbour'));
    await expect(Promise.resolve().then(() => guide.run({} as never, { part: 'example', exampleKey: 'animals' }))).rejects.toThrow(/Examples: .*harbour/u);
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
    expect(text).not.toContain('## Celebrations');
    for (const word of ['sounds.overrides', '**Sounds** switch', '"overrides"', 'no sound files']) expect(text).toContain(word);
  });

  it('an administrator who asks for a new theme gets a build with its own pictures, not a recolour (S62, D-347)', () => {
    const admin = capabilityLines('admin').join(' ');
    // The choice comes before anything about recolours, which once won over the build tools.
    expect(admin.indexOf('A NEW THEME')).toBeGreaterThan(-1);
    expect(admin.indexOf('A NEW THEME')).toBeLessThan(admin.indexOf('A theme package defines'));
    expect(admin).toContain('never deliver a recolour as a new theme');
    expect(admin).toMatch(/new theme[^.]*theme_build_start[^.]*not import_theme_draft/u);
    expect(admin).not.toContain('an example to start from');
    // Teachers have no build tools: nothing may promise them pictures of their own.
    expect(capabilityLines('teacher').join(' ')).not.toMatch(/NEW THEME|theme_build_/u);
    const prompt = PROMPTS.find((p) => p.name === 'design_theme')!.text({ idea: 'a calm forest' });
    expect(prompt).toMatch(/new theme with pictures of its own: design every colour/u);
  });
  it('the theme texts of both assistants say recolour, name the six bases and explain sounds of its own (S58b)', async () => {
    const chat = assistantTools('teacher').find((t) => t.name === 'read_theming_guide')!;
    const prompt = PROMPTS.find((p) => p.name === 'design_theme')!.text({ idea: 'a calm forest' });
    const texts = { chat: chat.description, prompt, teacher: capabilityLines('teacher').join(' '), admin: capabilityLines('admin').join(' ') };
    for (const [name, text] of Object.entries(texts)) {
      expect(text, name).toContain(THEME_KEYS.join(', '));
      expect(text, name).toMatch(/recolours one of the built-in|makes a recolour: the scene, mascot and pictures stay those of its built-in base|keeps the pictures of a built-in base/u);
      expect(text, name).toMatch(/hand-made cues/u);
    }
    for (const [name, text] of Object.entries({ prompt, teacher: texts.teacher, admin: texts.admin })) {
      expect(text, name).toMatch(/no sound files, and the class volume and sound switches always win/u);
      expect(text, name).toMatch(/[Dd]ark (?:themes|packages) are allowed/u);
      expect(text, name).toContain('TILE_LEFT_OUT');
    }
  });
});

describe('export_theme of a built-in theme (D-164)', () => {
  it('teachers and administrators get the same package as Admin → Themes → Export', async () => {
    for (const c of [teacher, admin]) {
      for (const key of THEME_KEYS) {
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
  it('gives every contrast pair, and the resolved colours with their source', async () => {
    const pkg = example('harbour');
    delete pkg.colors.accent;
    const r = await teacher.call('preview_theme', { package: pkg });
    expect(r.isError, r.text).toBe(false);
    expect(r.data.report.ok).toBe(false);
    expect(r.data.base).toBe(pkg.base);
    expect(r.data.colors).toHaveLength(COLOR_TOKENS.length);
    const accent = r.data.colors.find((c: { token: string }) => c.token === 'accent');
    expect(accent).toEqual({ token: 'accent', value: example(pkg.base).colors.accent, source: 'base' });
    expect(r.data.colors.find((c: { token: string }) => c.token === 'print-ink').source).toBe('fixed');
    expect(r.data.contrast).toHaveLength(CONTRAST_PAIRS.length + 1);
    expect(r.data.contrast).toMatchObject([...CONTRAST_PAIRS, ACCENT_STRONG_CONTRAST]);
    for (const p of r.data.contrast) expect(p.pass).toBe(p.ratio >= p.min);
    expect(r.data).not.toHaveProperty('art');
  });

  it('a built-in example passes every pair', async () => {
    const r = await teacher.call('preview_theme', { package: JSON.stringify(example('explorer')) });
    expect(r.data.report.ok).toBe(true);
    expect(r.data.contrast.every((p: { pass: boolean }) => p.pass)).toBe(true);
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
  it('theme_schema exposes level, outline and sets with their presets', async () => {
    const r = await teacher.call('theme_schema', {});
    expect(r.isError, r.text).toBe(false);
    const props = r.data.schema.properties as Record<string, any>;
    const text = JSON.stringify([props.level, props.outline, props.sets]);
    for (const preset of [...DECO_LEVELS, ...OUTLINE_EDGES, ...OUTLINE_TRIMS, ...ACHIEVEMENT_FRAMES]) expect(text, preset).toContain(`"${preset}"`);
    for (const k of ['level', 'outline', 'sets']) expect(r.data.schema.required, k).not.toContain(k);
  });

  it('validate_theme rejects unknown presets, raw colours and unknown fields; old fields are left out with a warning', async () => {
    const bad = (patch: (p: Record<string, any>) => void) => {
      const p = example('harbour');
      patch(p);
      return p;
    };
    const cases: Array<[string, Record<string, any>]> = [
      ['outline.edge', bad((p) => (p.outline.edge = 'icicles'))],
      ['outline.trim.token', bad((p) => (p.outline.trim.token = '#ff0000'))],
      ['outline.border.token', bad((p) => (p.outline.border.token = 'red;}body{color:red'))],
      ['level', bad((p) => (p.level = 'loud'))],
      ['sets.avatarFamiliesFirst', bad((p) => (p.sets.avatarFamiliesFirst = ['dragons']))],
      ['', bad((p) => (p.pictures = {}))],
    ];
    for (const [path, pkg] of cases) {
      const r = await teacher.call('validate_theme', { package: pkg });
      expect(r.data.report.ok, path).toBe(false);
      expect(r.data.report.errors.some((e: { path: string }) => e.path.startsWith(path)), `${path}: ${JSON.stringify(r.data.report.errors)}`).toBe(true);
    }
    const old = await teacher.call('validate_theme', { package: bad((p) => Object.assign(p, { art: {}, ambient: { preset: 'snowfall' } })) });
    expect(old.data.report.ok).toBe(true);
    expect(old.data.report.warnings.map((w: { code: string }) => w.code)).toEqual(['ART_DROPPED', 'AMBIENT_DROPPED']);
  });

  // S21a (D-173): avatar eyes and mouths on every avatar colour and skin tone.
  it('validate_theme reports avatar faces lost on a dark body; preview_theme shows the worst body', async () => {
    const pkg = example('harbour');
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
    const fine = await teacher.call('preview_theme', { package: example('harbour') });
    expect(fine.data.avatars.features.worstBody.pass).toBe(true);
    expect(fine.data.avatars.features.inkOnRim.pass).toBe(true);
  });

  it('preview_theme fills in the level and outline of the base and the derived scene-scrim', async () => {
    const pkg = example('harbour');
    for (const k of ['level', 'outline', 'sets']) delete pkg[k];
    delete pkg.colors['scene-scrim'];
    const r = await teacher.call('preview_theme', { package: pkg });
    expect(r.isError, r.text).toBe(false);
    expect(r.data.report.ok).toBe(true);
    expect(r.data.report.warnings.map((w: { code: string }) => w.code)).toContain('SCRIM_DEFAULT');
    expect(r.data.colors.find((c: { token: string }) => c.token === 'scene-scrim')).toEqual({ token: 'scene-scrim', value: pkg.colors.surface, source: 'derived' });
    const base = example('deepsea');
    expect(r.data.engine).toEqual({ level: { value: base.level, source: 'base' }, outline: { value: base.outline, source: 'base' }, sets: null });
    const own = example('harbour');
    expect((await teacher.call('preview_theme', { package: own })).data.engine).toEqual({ level: { value: own.level, source: 'package' }, outline: { value: own.outline, source: 'package' }, sets: own.sets });
  });

  // S17b (D-168): sound styles over MCP.
  it('theme_schema lists the sound styles; validate_theme accepts each and rejects an unknown one', async () => {
    const r = await teacher.call('theme_schema', {});
    const sounds = (r.data.schema.properties as Record<string, any>).sounds;
    const style = (sounds.anyOf?.find((x: { type?: string }) => x.type === 'object') ?? sounds).properties.style;
    expect(style.enum).toEqual(['tones', 'bells', 'marimba', 'chimes', 'musicBox']);
    expect(String(style.description)).toContain('musicBox');
    for (const s of ['tones', 'bells', 'marimba', 'chimes', 'musicBox']) {
      const pkg = example('harbour');
      pkg.sounds.style = s;
      const ok = await teacher.call('validate_theme', { package: pkg });
      expect(ok.data.report.ok, s).toBe(true);
    }
    const pkg = example('harbour');
    pkg.sounds.style = 'kazoo';
    const bad = await teacher.call('validate_theme', { package: pkg });
    expect(bad.data.report.ok).toBe(false);
    expect(bad.data.report.errors.map((e: { path: string }) => e.path)).toContain('sounds.style');
  });

  it('preview_theme names the sound style; the Harbour example rings bells, the built-ins their own styles', async () => {
    expect((await teacher.call('preview_theme', { package: example('harbour') })).data.soundStyle).toBe('bells');
    const plain = { ...example('harbour').sounds };
    delete plain.style;
    expect((await teacher.call('preview_theme', { package: { ...example('harbour'), sounds: plain } })).data.soundStyle).toBe('tones');
    for (const key of THEME_KEYS) {
      const back = await teacher.call('export_theme', { key });
      expect(back.data.package.sounds.style, key).toBe(example(key).sounds.style);
    }
    expect(example('explorer').sounds.style).toBe('marimba');
  });

  it('import_theme_draft keeps the new fields (administrators)', async () => {
    const pkg = example('harbour');
    pkg.key = 'mcp-harbour-draft';
    const r = await admin.call('import_theme_draft', { package: pkg });
    expect(r.isError, r.text).toBe(false);
    expect(r.data.status).toBe('draft');
    const back = await admin.call('export_theme', { key: 'mcp-harbour-draft' });
    expect(back.data.package).toEqual(pkg);
  });
});

it('S61 a teacher exports and validates an enabled look with its chosen floating moves (THM-7)', async () => {
  const ambient = { density: 'many', moves: ['spin', 'rise'] };
  const pkg = { ...example('harbour'), key: 'mcp-floating-harbour', ambient };
  await ok(school.admin.post('/api/admin/themes', { source: JSON.stringify(pkg) }));
  await ok(school.admin.post(`/api/admin/themes/${pkg.key}/enable`, {}));
  for (const client of [teacher, admin]) {
    const result = await client.call('export_theme', { key: pkg.key });
    expect(result.isError, result.text).toBe(false);
    expect(result.data.package).not.toHaveProperty('idleCelebrationPair');
    expect(result.data.package.ambient).toEqual(ambient);
    const checked = await client.call('validate_theme', { package: { ...result.data.package, key: 'mcp-floats-copy' } });
    expect(checked.data.report.ok, checked.text).toBe(true);
  }
});

describe('custom sounds over MCP (S58a, THM-7)', () => {
  /** What a package really plays, as the client and the validator build it. */
  const resolved = (pkg: any) => {
    const { overrides, ...params } = pkg.sounds;
    return makeSoundPack(params, overrides ?? {});
  };

  it('a teacher’s draft keeps every sound parameter and cue through validate, preview, storage, approval and export; a copy imports the same', async () => {
    const pkg = { ...withCustomSounds(example('harbour')), key: 'mcp-own-sounds' };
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
    const pkg = { ...withCustomSounds(example('harbour'), { event, notes }), key: 'mcp-too-much' };
    const { report } = (await admin.call('validate_theme', { package: pkg })).data;
    expect(report.errors).toEqual([expect.objectContaining({ code: 'SOUND', path: `sounds.overrides.${event}`, params: expect.objectContaining({ event, kind }) })]);
    const cues = (await admin.call('preview_theme', { package: pkg })).data.cues as Array<{ event: string; pass: boolean }>;
    expect(cues.filter((c) => !c.pass).map((c) => c.event)).toEqual([event]);
    const refused = await admin.call('import_theme_draft', { package: pkg });
    expect(refused.isError).toBe(true);
    expect(env.db.select().from(customThemes).where(eq(customThemes.key, pkg.key)).all()).toEqual([]);
  });

  it('a silent package and sounds that do not pass the schema have no cues', async () => {
    const cuesOf = async (sounds: unknown) => (await teacher.call('preview_theme', { package: { ...example('harbour'), sounds } })).data.cues;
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
