/**
 * A theme's own sounds survive the whole way (S58a, THM-7): drafted in the in-app Assistant or over MCP by a
 * teacher, approved by an administrator, exported and imported again into a fresh installation, with every sound
 * parameter and every hand-made cue as it was written. Two students are called like words of the package ("Sine",
 * "Tap") and names are hidden, so the name filter of the AI tools must leave the package's technical values and
 * field names alone and still hide names in the texts people wrote. Fictional data only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { customThemes } from '../../src/server/db/schema.ts';
import { settleRuns } from '../../src/server/modules/assistantChat/routes.ts';
import { makeSoundPack } from '../../src/shared/themePackage/sound.ts';
import { validateThemePackage } from '../../src/shared/themePackage/validate.ts';
import { FAKE_KEYS, FakeProvider } from '../ai-fake.ts';
import { script } from '../assistant-fake.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { Mcp, makeToken, setAi } from '../mcp-helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';
import { CUSTOM_CUES, withCustomSounds } from '../theme-sounds.ts';

const CHAT = '/api/teacher/assistant-chat';
const example = (key: string) => JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'docs', 'examples', `${key}.theme.json`), 'utf8')) as Record<string, any>;
const packageFor = (key: string) => ({ ...withCustomSounds(example('harbour')), key, name: { en: 'Quiet Harbour', tr: 'Sessiz Liman' } }) as Record<string, any>;
/** What a screen plays: the generated cues with the package's own on top. */
const played = (pkg: Record<string, any>) => {
  const { overrides, ...params } = pkg.sounds;
  return makeSoundPack(params, overrides ?? {});
};

let env: TestEnv;
let s: School;
let fake: FakeProvider;
let admin: Mcp;

beforeAll(async () => {
  fake = new FakeProvider();
  const base = await fake.start();
  env = await makeEnv({}, { aiProviderUrls: { anthropic: base, openai: `${base}/v1`, gemini: base, openrouter: `${base}/api/v1`, chatgpt: `${base}/chatgpt`, chatgptToken: `${base}/chatgpt/token` } });
  s = await buildSchool(env);
  await addStudent(s.teacherA, s.c3a.id, { fullName: 'Sine Accent' });
  await addStudent(s.teacherA, s.c3a.id, { fullName: 'Tap Border' });
  const conn = await ok(s.admin.post('/api/admin/ai-connections', { type: 'openai', name: 'School model', models: ['fake-chat'], apiKey: FAKE_KEYS.openai, kvkkConfirmed: true }));
  await ok(s.admin.put('/api/admin/ai-connection-settings', { defaultConnectionId: conn.id, defaultModel: 'fake-chat' }));
  await setAi(s.admin, { mcpEnabled: true });
  await ok(s.admin.put('/api/admin/assistant-chat', { enabled: true }));
  admin = new Mcp(env, (await makeToken(s.admin, { scopes: ['themes:write'] })).secret);
  await admin.init();
});
afterAll(async () => {
  await settleRuns(env.app);
  await fake.close();
  await env.app.close();
});

/** The teacher's draft, made in the Assistant (the scripted model, the card, the teacher's Yes) or by an AI app. */
async function draft(via: 'assistant' | 'mcp', pkg: Record<string, any>) {
  if (via === 'mcp') {
    const c = new Mcp(env, (await makeToken(s.teacherA, { scopes: ['themes:draft'], name: 'Drafts' })).secret);
    await c.init();
    const made = await c.call('import_theme_draft', { package: pkg });
    expect(made.isError, made.text).toBe(false);
    return;
  }
  script(fake, [() => ({ text: 'Shall I save it?', calls: [{ id: 'keep1', name: 'import_theme_draft', args: { package: pkg } }] }), () => ({ text: 'Saved as a draft.' })]);
  const chat = await ok(s.teacherA.post(`${CHAT}/chats`, {}));
  await ok(s.teacherA.post(`${CHAT}/chats/${chat.id}/messages`, { text: 'A theme with its own sounds' }));
  await settleRuns(env.app);
  const holder = (await ok(s.teacherA.get(`${CHAT}/chats/${chat.id}`))).messages.find((m: any) => m.calls.some((c: any) => c.id === 'keep1'));
  await ok(s.teacherA.post(`${CHAT}/chats/${chat.id}/messages/${holder.id}/calls/keep1`, { approve: true }));
  await settleRuns(env.app);
}

/** Imports the exported file as it is into a new installation, enables it there and returns what its screens get. */
async function intoFreshInstallation(file: string, how: 'page' | 'mcp') {
  const fresh = await makeEnv();
  try {
    const school = await buildSchool(fresh);
    expect(fresh.db.select().from(customThemes).all()).toEqual([]);
    if (how === 'page') await ok(school.admin.post('/api/admin/themes', { source: file }));
    else {
      await setAi(school.admin, { mcpEnabled: true });
      const c = new Mcp(fresh, (await makeToken(school.admin, { scopes: ['themes:write'] })).secret);
      await c.init();
      const made = await c.call('import_theme_draft', { package: file });
      expect(made.isError, made.text).toBe(false);
    }
    const { key } = JSON.parse(file) as { key: string };
    await ok(school.admin.post(`/api/admin/themes/${key}/enable`, {}));
    return await ok(school.teacherA.get(`/api/themes/custom/${key}?pair=1`));
  } finally {
    await fresh.app.close();
  }
}

describe('custom sounds from draft to a fresh installation (S58a, THM-7)', () => {
  it.each(['assistant', 'mcp'] as const)('a package with custom sound settings and per-event cues stays unchanged from the %s draft through approval, export and re-import into a fresh database', async (via) => {
    const pkg = packageFor(`harbour-${via}`);
    await draft(via, pkg);
    expect(env.db.select().from(customThemes).where(eq(customThemes.key, pkg.key)).get()).toMatchObject({ status: 'draft', createdBy: s.ayse.id });

    await ok(s.admin.post(`/api/admin/themes/${pkg.key}/enable`, {}));
    expect((await ok(s.teacherA.get(`/api/themes/custom/${pkg.key}`))).sounds).toEqual(pkg.sounds);

    // The file of Admin → Themes → Export, and the one an AI app gets while names are hidden.
    const exports = {
      page: `${JSON.stringify((await ok(s.admin.get(`/api/admin/themes/${pkg.key}`))).package, null, 2)}\n`,
      mcp: JSON.stringify((await admin.call('export_theme', { key: pkg.key })).data.package),
    };
    for (const how of ['page', 'mcp'] as const) {
      expect(JSON.parse(exports[how]), how).toEqual(pkg);
      const back = await intoFreshInstallation(exports[how], how);
      // The public response carries the server's picture-budget decision; the exported package above does not.
      expect(back, how).toEqual({ ...pkg, idleCelebrationPair: true });
      expect(played(back), how).toEqual(played(pkg));
    }
    // The proof is about hand-made cues: none of them is what the sound settings alone would play.
    const generated = played({ sounds: { ...pkg.sounds, overrides: {} } });
    for (const event of Object.keys(CUSTOM_CUES) as Array<keyof typeof CUSTOM_CUES>) expect(played(pkg)[event], event).not.toEqual(generated[event]);
  });
});

it('THM-15: Admin and MCP exports retain event mutes even after a legacy display fetch', async () => {
  const pkg = packageFor('harbour-muted');
  pkg.sounds.muted = ['lessonStart'];
  await ok(s.admin.post('/api/admin/themes', { source: JSON.stringify(pkg) }));
  await ok(s.admin.post(`/api/admin/themes/${pkg.key}/enable`, {}));

  const publicPath = `/api/themes/custom/${pkg.key}`;
  const legacy = await ok(s.teacherA.get(publicPath));
  expect(legacy.sounds).not.toHaveProperty('muted');
  expect(played(legacy)).toEqual(played(pkg));
  const current = await ok(s.teacherA.get(publicPath + '?pair=1'));
  expect(current.sounds).toEqual(pkg.sounds);
  expect((await ok(s.admin.get(`/api/admin/themes/${pkg.key}`))).package.sounds).toEqual(pkg.sounds);
  expect((await admin.call('export_theme', { key: pkg.key })).data.package.sounds).toEqual(pkg.sounds);
});

describe('the name filter and a theme package (D-161)', () => {
  it('hides a student’s name in the names and descriptions, and nowhere else', async () => {
    const pkg: Record<string, any> = {
      ...packageFor('named-theme'),
      name: { en: 'Sea for Sine Accent', tr: 'Tap için deniz' },
      description: { en: 'Made with Sine.', tr: 'Tap ile yapıldı.' },
      mascotName: { en: 'Tap', tr: 'Sine' },
    };
    await ok(s.admin.post('/api/admin/themes', { source: JSON.stringify(pkg) }));
    const out = (await admin.call('export_theme', { key: pkg.key })).data.package;
    const { name, description, mascotName, ...technical } = out;
    expect(JSON.stringify({ name, description, mascotName })).not.toMatch(/Sine|Tap/u);
    expect(description).toEqual({ en: 'Made with [name].', tr: '[name] ile yapıldı.' });
    expect({ ...technical, name: pkg.name, description: pkg.description, mascotName: pkg.mascotName }).toEqual(pkg);
    expect(validateThemePackage(out).report.errors).toEqual([]);
  });

  it('leaves the package schema and the examples as they are', async () => {
    const { schema } = (await admin.call('theme_schema')).data;
    expect(Object.keys(schema.properties.colors.properties)).toContain('accent');
    expect(Object.keys(schema.properties.shape.properties)).toContain('borderPx');
    const text = (await admin.rpc('resources/read', { uri: 'classcompass://themes/examples/harbour' })).result.contents[0].text as string;
    expect(JSON.parse(text)).toEqual(example('harbour'));
  });
});
