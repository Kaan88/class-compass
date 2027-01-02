/** D-372 / THM-10 / THM-15: a free copy uses the ordinary private look and review paths. */
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildBase, buildPreview } from '../../src/client/routes/admin/ThemeBuildPreview.tsx';
import { definitionFromPackage } from '../../src/client/themes/custom.tsx';
import { THEMES } from '../../src/client/themes/registry.ts';
import type { ThemeDefinition } from '../../src/client/themes/types.ts';
import { aiConnections, aiConnectionUsage, auditEvents, classes, customThemes, sessions, themeAssets, themeBuildJobs, themeBuilds, themeRevisions, users } from '../../src/server/db/schema.ts';
import { outstandingBuildPictures } from '../../src/server/modules/mcp/tools.ts';
import { builtinCopyPackage, builtinPictureTexts } from '../../src/server/modules/themes/builds/builtinCopies.ts';
import { readBundleZip, writeBundleZip } from '../../src/server/modules/themes/bundleZip.ts';
import type { ThemeBuild } from '../../src/shared/contracts/themeBuilds.ts';
import { PictureManifest } from '../../src/shared/themePackage/bundle.ts';
import { purgeThemeBuilds } from '../../src/server/modules/themes/builds/service.ts';
import { proposedLook } from '../../src/server/modules/themes/builds/lookEdits.ts';
import { LookSettings } from '../../src/shared/themePackage/customLook.ts';
import { generateImage, streamChat } from '../../src/server/modules/aiConnections/provider.ts';
import { PATTERN_LIMITS } from '../../src/shared/themePackage/limits.ts';
import { THEME_KEYS } from '../../src/shared/themes.ts';
import { Client, makeEnv, seedUser, type TestEnv } from '../helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';

vi.mock('../../src/server/modules/aiConnections/provider.ts', async (original) => ({
  ...await original<typeof import('../../src/server/modules/aiConnections/provider.ts')>(),
  generateImage: vi.fn(() => { throw new Error('Unexpected picture call'); }),
  streamChat: vi.fn(() => { throw new Error('Unexpected chat call'); }),
}));

const ADMIN = '/api/admin/theme-builds';
const TEACHER = '/api/teacher/theme-builds';
const SETTINGS = '/api/admin/ai-connection-settings';
let env: TestEnv, school: School, dir: string;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cc-builtin-copy-'));
  env = await makeEnv({ DATA_DIR: dir });
  school = await buildSchool(env);
});

afterEach(async () => {
  await env.app.close();
  env.db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

function expectNoPictureWork() {
  expect(generateImage).not.toHaveBeenCalled();
  expect(streamChat).not.toHaveBeenCalled();
  expect(env.db.select().from(aiConnections).all()).toEqual([]);
  expect(env.db.select().from(themeBuildJobs).all()).toEqual([]);
  expect(env.db.select().from(themeAssets).all()).toEqual([]);
  expect(env.db.select().from(aiConnectionUsage).all()).toEqual([]);
}

/** Compare the actual browser definition, excluding only identity and explicit/implicit defaults. */
function visibleDefinition(def: ThemeDefinition) {
  const { ambientArt, mascotPair, shape } = def;
  return {
    ...def, key: undefined, labelKey: undefined, descriptionKey: undefined, custom: undefined,
    ambientPackage: undefined, idleCelebrationPair: undefined,
    shape: { ...shape, radiusButton: shape.radiusButton ?? shape.radiusSm, radiusStudent: shape.radiusStudent ?? shape.radius },
    mascotPair: mascotPair ?? true,
    ambientArt: (def.pictures['ambient.sprites'] ?? []).map((_, i) => ambientArt?.[i] ?? null),
  };
}

it('recreates all six starting looks in the editor and the saved manifest, without copying any assets', async () => {
  for (const key of THEME_KEYS) {
    const input = { key, opId: randomUUID() };
    const { id } = await ok(school.admin.post(ADMIN + '/copy', input));
    expect(await ok(school.admin.post(ADMIN + '/copy', input))).toEqual({ id });
    const build = await ok(school.admin.get(`${ADMIN}/${id}`));
    const state = await ok(school.admin.get(`${ADMIN}/${id}/look`));
    expect(state.original).toEqual(state.look);
    expect(build.pictures.every((p: { choice: string; sha: unknown }) => p.choice === 'base' && p.sha === null)).toBe(true);
    expect(build).toMatchObject({ builtinCopy: true, ready: 0, total: 0, working: 0, used: 0, maker: null });
    const original = THEMES[key];
    const expected = visibleDefinition({ ...original, patternOpacity: Math.min(original.patternOpacity, PATTERN_LIMITS.opacityMax) });
    const check = (def: ThemeDefinition | null, where: string) => {
      expect(def, where).not.toBeNull();
      const seen = visibleDefinition(def!);
      const fields = new Set([...Object.keys(expected), ...Object.keys(seen)] as (keyof typeof expected)[]);
      for (const field of fields) {
        expect.soft(seen[field], `${where}: ${field}`).toEqual(expected[field]);
      }
    };
    check(definitionFromPackage(build.package, 'preview'), key + ' working copy');
    const saved = await ok(school.admin.post(`${ADMIN}/${id}/save`, { version: build.version }));
    expect(saved.report.ok, JSON.stringify(saved.report.errors)).toBe(true);
    const draft = await ok(school.admin.get('/api/admin/themes/' + build.key));
    check(definitionFromPackage(draft.package, 'preview'), key + ' saved draft');
    expect(draft.package.pictures).toBeUndefined();
    expect(draft.summary.status).toBe('draft');
  }
  expectNoPictureWork();
});

it('D-372: a class named a does not block the app’s own copy text', async () => {
  env.db.update(classes).set({ name: 'a' }).where(eq(classes.id, school.c3a.id)).run();
  for (const key of THEME_KEYS) await ok(school.teacherA.post(TEACHER + '/copy', { key, opId: randomUUID() }));
  expectNoPictureWork();
});

it('THM-15: words can change another float without changing a hand-set move', async () => {
  const { id } = await ok(school.admin.post(ADMIN + '/copy', { key: 'arena', opId: randomUUID() }));
  const before = LookSettings.parse((await ok(school.admin.get(`${ADMIN}/${id}/look`))).look);
  const pin = 'ambient.moves.0';
  const [first, second, ...rest] = before.ambient!.moves!;
  const next = second === 'bob' ? 'spin' : 'bob';
  const patch = { ambient: { moves: [first, next, ...rest] } };
  expect(proposedLook(before, patch, ['ambient'], [pin]).proposed).toMatchObject({
    success: true, data: { ambient: patch.ambient },
  });
  const changed = proposedLook(before, { ambient: { moves: [first === 'sway' ? 'drift' : 'sway', next, ...rest] } }, ['ambient'], [pin]);
  expect(changed.proposed).toMatchObject({ success: true, data: { ambient: patch.ambient } });
  expect(changed.keptPins).toEqual([pin]);
  const shorter = proposedLook(before, { ambient: { moves: [first] } }, ['ambient'], [pin]);
  expect(shorter.keptPins).toEqual([pin]);
});

it('D-372: both radius settings release the original corners; Reset restores them for every copy', async () => {
  for (const key of THEME_KEYS) {
    const { id } = await ok(school.admin.post(ADMIN + '/copy', { key, opId: randomUUID() }));
    const url = `${ADMIN}/${id}/look`;
    const initial = await ok(school.admin.get(url));
    for (const radius of ['radiusRem', 'radiusSmRem']) {
      const state = await ok(school.admin.get(url));
      const changed = await ok(school.admin.patch(url, { version: state.version, edit: {
        kind: 'set', look: { ...state.look, shape: { ...state.look.shape, [radius]: 0 } }, pins: [`shape.${radius}`],
      } }));
      expect(changed.look.shape).not.toHaveProperty('borrowCorners');
      const b = await ok(school.admin.get(`${ADMIN}/${id}`));
      const shape = definitionFromPackage(b.package, 'preview')!.shape;
      expect(shape.radiusButton ?? shape.radiusSm).toBe(`${changed.look.shape.radiusSmRem}rem`);
      expect(shape.radiusStudent ?? shape.radius).toBe(`${changed.look.shape.radiusRem}rem`);
      const restored = await ok(school.admin.patch(url, { version: changed.version, edit: { kind: 'reset' } }));
      expect(restored.look).toEqual(initial.look);
    }
  }
});

it.each([
  ['tr', 'Derin Deniz', 'Deniz', 'Kaya', 'kopya', 'mavi'],
  ['en', 'Deep Sea', 'Sea', 'Lane', 'copy', 'blue'],
] as const)('D-372: full names overlapping a built-in title stay blocked (%s)', async (lang, title, givenNames, familyName, copy, colour) => {
  const fullName = `${givenNames} ${familyName}`;
  await addStudent(school.teacherA, school.c3a.id, { fullName, givenNames, familyName });
  const { id } = await ok(school.teacherA.post(TEACHER + '/copy', { key: 'deepsea', opId: randomUUID() }));
  const url = `${TEACHER}/${id}/look`;
  const initial = await ok(school.teacherA.get(url));
  const rename = (state: typeof initial, name: string) => school.teacherA.patch(url, { version: state.version, edit: {
    kind: 'set', look: { ...state.look, name: { ...state.look.name, [lang]: name } },
  } });
  const bare = await ok(rename(initial, title));
  expect(bare.look.name[lang]).toBe(title);
  const undo = await ok(school.teacherA.patch(url, { version: bare.version, edit: { kind: 'undo' } }));
  expect(undo.look.name[lang]).toBe(`${title} (${copy})`);
  const titled = await ok(rename(undo, `${title} ${colour}`));
  expect(titled.look.name[lang]).toBe(`${title} ${colour}`);
  const copied = await ok(rename(titled, `${title} (${copy})`));
  expect(copied.look.name[lang]).toBe(`${title} (${copy})`);
  const extended = await ok(rename(copied, `${title} ${colour}`));
  for (const name of [`${title} ${familyName.toLowerCase()}`, `${title} ${familyName}`, `${title} — ${fullName}`, `${title} — ${givenNames}`]) {
    const refused = await rename(extended, name);
    expect(refused.status).toBe(400);
    expect(refused.body.error.details).toMatchObject({ reason: 'NAME_IN_PROMPT', field: `name.${lang}` });
    const reply = JSON.stringify(refused.body).toLowerCase();
    expect(reply).not.toContain(givenNames.toLowerCase());
    expect(reply).not.toContain(familyName.toLowerCase());
  }
  const reset = await ok(school.teacherA.patch(url, { version: extended.version, edit: { kind: 'reset' } }));
  expect(reset.look).toEqual(initial.original);
  const restored = await ok(school.teacherA.patch(url, { version: reset.version, edit: { kind: 'undo' } }));
  expect(restored.look).toEqual(extended.look);
  expectNoPictureWork();
});

it.each([false, true])('D-372: reopening a published copy restores borrowed art and the real starting look (legacy: %s)', async (legacy) => {
  const { id } = await ok(school.admin.post(ADMIN + '/copy', { key: 'explorer', opId: randomUUID() }));
  const url = `${ADMIN}/${id}`;
  const initial = await ok(school.admin.get(url + '/look'));
  await ok(school.admin.patch(url + '/look', { version: initial.version, edit: {
    kind: 'set', look: { ...initial.look, patternOpacity: 0, name: { en: 'New trail', tr: 'Yeni patika' } },
  } }));
  const b = await ok(school.admin.get(url));
  const draft = await ok(school.admin.post(url + '/save', { version: b.version }));
  expect(draft.report.ok).toBe(true);
  const themeUrl = '/api/admin/themes/' + b.key;
  const review = await ok(school.admin.get(themeUrl));
  expect(review.package).not.toHaveProperty('builtinCopyOrigin');
  const revision = review.selectedRevision;
  await ok(school.admin.post(themeUrl + '/publish', { revision, reviewed: true, reviewDigest: review.reviewDigest }));
  if (legacy) {
    const row = env.db.select().from(themeRevisions).where(eq(themeRevisions.themeKey, b.key)).get()!;
    const { builtinCopyOrigin, ...manifestJson } = row.manifestJson;
    expect(builtinCopyOrigin).toMatchObject({ source: 'explorer', original: initial.look });
    env.db.update(themeRevisions).set({ manifestJson }).where(eq(themeRevisions.themeKey, b.key)).run();
  }
  env.clock.t += 31 * 86_400_000;
  purgeThemeBuilds(env.deps);
  const resumed = await ok(school.admin.post(ADMIN + '/resume', { key: b.key, revision, lookOnly: true }));
  expect(resumed.id).not.toBe(id);
  expect(resumed).toMatchObject({ builtinCopy: true, keepsBuiltinPictures: true, maker: null, total: 0, used: 0 });
  expect(resumed.pictures.every((p: { choice: string }) => p.choice === 'base')).toBe(true);
  const state = await ok(school.admin.get(`${ADMIN}/${resumed.id}/look`));
  expect(state.original).toEqual(initial.look);
  expect(state.look.name.en).toBe('New trail');
  const reset = await ok(school.admin.patch(`${ADMIN}/${resumed.id}/look`, { version: state.version, edit: { kind: 'reset' } }));
  expect(reset.look).toEqual(initial.look);
  expectNoPictureWork();
});

it('D-372: uploading one picture does not drop native sprites or report that all art is borrowed', async () => {
  const png = await sharp(Buffer.from('<svg width="128" height="128"><circle cx="64" cy="64" r="42" fill="#aa623a"/></svg>')).png().toBuffer();
  const boundary = 'fictional-theme-picture';
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="fictional.png"\r\nContent-Type: image/png\r\n\r\n`),
    png, Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  for (const key of THEME_KEYS) {
    const { id } = await ok(school.admin.post(ADMIN + '/copy', { key, opId: randomUUID() }));
    const url = `${ADMIN}/${id}`;
    const initial = await ok(school.admin.get(url));
    expect(initial.keepsBuiltinPictures).toBe(true);
    expect(outstandingBuildPictures(initial)).toEqual([]);
    expect(outstandingBuildPictures({ ...initial, builtinCopy: undefined,
      pictures: initial.pictures.map((p: import('../../src/shared/contracts/themeBuilds.ts').BuildPicture) => ({ ...p, baseChosen: undefined })),
    }).length).toBeGreaterThan(0);
    const build = await ok(school.admin.req('POST', url + '/pictures/counter.filled/upload?rights=yes', payload,
      { 'content-type': `multipart/form-data; boundary=${boundary}` }));
    expect(build.pictures.find((p: { id: string }) => p.id === 'counter.filled').choice).toBe('own');
    expect(build).not.toHaveProperty('keepsBuiltinPictures');
    expect((await ok(school.admin.get(ADMIN))).builds.find((b: { id: string }) => b.id === id)).not.toHaveProperty('keepsBuiltinPictures');
    const saved = await ok(school.admin.post(url + '/save', { version: build.version }));
    expect(saved.report.ok, JSON.stringify(saved.report.errors)).toBe(true);
    const draft = await ok(school.admin.get('/api/admin/themes/' + build.key));
    const rendered = definitionFromPackage(draft.package, 'preview')!;
    for (const slot of ['ambient.sprites', 'celebration.sprites'] as const) expect(rendered.pictures[slot]).toEqual(THEMES[key].pictures[slot]);
  }
  expect(generateImage).not.toHaveBeenCalled();
  expect(env.db.select().from(themeBuildJobs).all()).toEqual([]);
});

const celebrations = 'celebration.sprites';
function spritePreview(work: ThemeBuild, slot: 'celebration.sprites' | 'ambient.sprites') {
  const base = buildBase(work.package)!;
  const fallback = buildBase({ ...work.package, pictures: undefined });
  const restored = PictureManifest.safeParse(work.package.pictures).data;
  return buildPreview(base, work.id, work.pictures, work.bandColor, fallback, undefined, false, work.copyMotion, restored).pictures[slot] ?? [];
}

it.each((['copy', 'imported', 'ordinary'] as const).flatMap((kind) => [
  [kind, 'none', [], []], [kind, 'own', [], [0, 1, 2]], [kind, 'base', [0, 1, 2, 3], []],
  [kind, 'without first', [1, 2], []], [kind, 'without second', [0, 2], []],
  [kind, 'without third', [0, 1], []], [kind, 'without first two, own third', [], [2]],
  [kind, 'own first', [1, 2], [0]], [kind, 'own first, without second', [2], [0]],
] as const))('THM-10: celebration cards match the saved theme and survive reopening (%s, %s)', async (kind, choice, borrowed, own) => {
  const { id } = kind === 'ordinary' ? await ok(school.admin.post(ADMIN, {
    source: JSON.stringify({ ...builtinCopyPackage('arena', 'arena-copy'), key: 'fictional-arena' }),
    texts: { mascot: 'a round bird', scene: 'a field of reeds', style: 'soft blue pencil' },
  })) : await ok(school.admin.post(ADMIN + '/copy', { key: 'arena', opId: randomUUID() }));
  const png = await sharp(Buffer.from('<svg width="512" height="512"><circle cx="256" cy="256" r="168" fill="#aa623a"/></svg>')).png().toBuffer();
  const boundary = 'fictional-theme-celebration';
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="fictional.png"\r\nContent-Type: image/png\r\n\r\n`),
    png, Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const upload = (id: string, picture: string) => ok(school.admin.req('POST',
    `${ADMIN}/${id}/pictures/${picture}/upload?rights=yes`, payload, { 'content-type': `multipart/form-data; boundary=${boundary}` }));
  // Save one own picture so the four borrowed celebrations are explicit in the saved manifest.
  const initial = await upload(id, 'mascot.idle');
  let key = initial.key as string;
  const theme = () => '/api/admin/themes/' + key;
  async function save(id: string) {
    const saved = await ok(school.admin.post(`${ADMIN}/${id}/save`));
    expect(saved.report.ok, JSON.stringify(saved.report.errors)).toBe(true);
    return ok(school.admin.get(theme()));
  }
  async function reopen(id: string, revision: number) {
    env.clock.t += 31 * 86_400_000;
    purgeThemeBuilds(env.deps);
    await school.admin.login('root.admin');
    const reopened = await ok(school.admin.post(ADMIN + '/resume', { key, revision }));
    expect(reopened.id).not.toBe(id);
    return reopened.id as string;
  }
  const slot = celebrations;
  const original = await save(id);
  expect(original.package.pictures[slot]).toEqual(Array.from({ length: 4 }, () => ({ from: 'arena' })));
  if (kind === 'imported') {
    const download = await env.app.inject({ url: theme() + '/bundle',
      headers: { cookie: [...school.admin.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
    expect(download.statusCode).toBe(200);
    const zip = await readBundleZip(download.rawPayload);
    key = 'fictional-imported-copy';
    zip.set('theme.json', Buffer.from(JSON.stringify({ ...JSON.parse(zip.get('theme.json')!.toString()), key })));
    await ok(school.admin.req('POST', '/api/admin/themes/bundle', Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="fictional.cctheme"\r\nContent-Type: application/zip\r\n\r\n`),
      writeBundleZip(zip), Buffer.from(`\r\n--${boundary}--\r\n`),
    ]), { 'content-type': `multipart/form-data; boundary=${boundary}` }));
  }
  let reopened = await reopen(id, original.selectedRevision);
  expect(spritePreview(await ok(school.admin.get(`${ADMIN}/${reopened}`)), slot)).toEqual(THEMES.arena.pictures[slot]);
  const borrowedPositions: readonly number[] = borrowed, ownPositions: readonly number[] = own;
  const positions = [...borrowed, ...own].sort((a, b) => a - b);
  for (let i = 0; i < 3; i++) {
    if (ownPositions.includes(i)) await upload(reopened, `${slot}.${i}`);
    else if (!borrowedPositions.includes(i)) await ok(school.admin.patch(`${ADMIN}/${reopened}/pictures/${slot}.${i}`, { choice: 'none' }));
  }
  const floats = 'ambient.sprites';
  if (choice === 'own first') await upload(reopened, floats + '.0');
  const checkPreview = async () => {
    const work: ThemeBuild = await ok(school.admin.get(`${ADMIN}/${reopened}`));
    const idleOwnUrls = new Map(own.map((i) => {
      const picture = work.pictures.find((p) => p.id === `${slot}.${i}`)!;
      expect(picture.choice).toBe('own');
      expect(picture.sha).toMatch(/^[0-9a-f]{64}$/u);
      return [i, picture.sha];
    }));
    const preview = spritePreview(work, slot);
    expect(preview).toHaveLength(positions.length);
    positions.forEach((position, i) => {
      if (ownPositions.includes(position)) expect(preview[i]).toContain(`/${slot}.${position}/${idleOwnUrls.get(position as 0 | 1 | 2)}`);
      else expect(preview[i]).toBe(THEMES.arena.pictures[slot]![position]);
    });
    if (choice === 'own first') {
      const result = spritePreview(work, floats);
      expect(result[0]).toContain(floats + '.0/');
      expect(result.slice(1, 3)).toEqual(THEMES.arena.pictures[floats]!.slice(1, 3));
    }
    return preview;
  };
  const check = async (restoredHashes?: Record<string, string>) => {
    const preview = await checkPreview();
    const draft = await save(reopened);
    expect(draft.package.pictures[slot] ?? []).toEqual(positions.map((position, i) => ({
      ...(ownPositions.includes(position) ? { file: `assets/${slot}.${i}.webp` } : { from: 'arena' }),
      ...(position === i ? {} : { spriteIndex: position }),
    })));
    const rendered = definitionFromPackage(draft.package, 'preview')!.pictures[slot] ?? [];
    expect(rendered).toEqual(positions.map((position, i) => {
      if (!ownPositions.includes(position)) return preview[i];
      // Saved uploads can be re-encoded; the asset hash uses the compact file ID.
      const sha = draft.package.assetHashes[`${slot}.${i}`];
      expect(sha).toMatch(/^[0-9a-f]{64}$/u);
      if (restoredHashes) expect(preview[i]).toContain(`/${restoredHashes[`${slot}.${i}`]}.webp`);
      return `${theme()}/revisions/${draft.selectedRevision}/pictures/${sha}.webp`;
    }));
    return draft;
  };
  await check();
  const latest = await check();
  reopened = await reopen(reopened, latest.selectedRevision);
  await check(latest.package.assetHashes);
  expect(generateImage).not.toHaveBeenCalled();
});

it.each([false, true])('keeps teacher copies private, editable and sendable without a connection (pictures allowed: %s)', async (allowed) => {
  await ok(school.admin.put(SETTINGS, { teacherPicturesAllowed: allowed }));
  const key = THEME_KEYS[0];
  const opId = randomUUID();
  const input = { key, opId };
  expect((await new Client(env).post(TEACHER + '/copy', input)).status).toBe(401);
  expect((await school.teacherA.post(ADMIN + '/copy', input)).status).toBe(403);
  expect((await school.teacherA.post(TEACHER + '/copy', { ...input, package: { key: 'fictional' } })).status).toBe(400);
  expect((await school.teacherA.post(TEACHER + '/copy', { ...input, key: 'fictional' })).status).toBe(400);
  const [first, repeat] = await Promise.all([ok(school.teacherA.post(TEACHER + '/copy', input)), ok(school.teacherA.post(TEACHER + '/copy', input))]);
  expect(first).toEqual(repeat);
  expect((await school.teacherA.post(TEACHER + '/copy', { ...input, key: THEME_KEYS[1] })).status).toBe(409);
  const otherAccount = await ok(school.teacherB.post(TEACHER + '/copy', input));
  const later = await ok(school.teacherA.post(TEACHER + '/copy', { key, opId: randomUUID() }));
  expect(new Set([first.id, later.id, otherAccount.id]).size).toBe(3);
  const list = await ok(school.teacherA.get(TEACHER));
  expect(list.builds).toHaveLength(2);
  expect(list.builds).toEqual(expect.arrayContaining([expect.objectContaining({ id: first.id, builtinCopy: true, readyToSend: true }),
    expect.objectContaining({ id: later.id, builtinCopy: true, readyToSend: true })]));
  expect(new Set(list.builds.map((b: { name: { en: string } }) => b.name.en)).size).toBe(2);
  expect(new Set(list.builds.map((b: { name: { tr: string } }) => b.name.tr)).size).toBe(2);
  expect(env.db.select().from(customThemes).all()).toEqual([]);
  const url = `${TEACHER}/${first.id}`;
  const lookUrl = url + '/look';
  expect((await school.teacherB.get(url)).status).toBe(404);
  expect((await school.teacherB.get(lookUrl)).status).toBe(404);
  expect((await school.teacherB.patch(lookUrl, { version: 1, edit: { kind: 'reset' } })).status).toBe(404);
  expect((await school.teacherB.post(url + '/save', { version: 1 })).status).toBe(404);
  expect((await school.admin.post(`${ADMIN}/${first.id}/save`, {})).status).toBe(403);
  const initial = await ok(school.teacherA.get(lookUrl));
  expect(initial.editable).toBe(true);
  const changed = await ok(school.teacherA.patch(lookUrl, { version: initial.version, edit: {
    kind: 'set', look: { ...initial.look, patternOpacity: 0 }, pins: ['patternOpacity'],
  } }));
  expect(changed.look.patternOpacity).toBe(0);
  const reset = await ok(school.teacherA.patch(lookUrl, { version: changed.version, edit: { kind: 'reset' } }));
  expect(reset.look).toEqual(initial.original);
  const build = await ok(school.teacherA.get(url));
  expect(build).not.toHaveProperty('package');
  expect(build).not.toHaveProperty('texts');
  // D-373: teachers see the exact request, here in the built-in's own words.
  expect(build.pictures.find((p: { id: string }) => p.id === 'mascot.idle').prompt).toContain(`Mascot: ${builtinPictureTexts(key).mascot}.`);
  expect(build).toMatchObject({ review: { state: 'making' }, maker: null, total: 0, used: 0 });
  expect(env.db.select().from(customThemes).all()).toEqual([]);
  const submitted = await ok(school.teacherA.post(url + '/save', { version: build.version }));
  expect(submitted).toMatchObject({ saved: true, build: { review: { state: 'waiting' } } });
  const savedKey = (await ok(school.admin.get(`${ADMIN}/${first.id}`))).key;
  expect((await school.teacherA.get(lookUrl)).body.editable).toBe(false);
  expect((await school.teacherA.patch(lookUrl, { version: reset.version, edit: { kind: 'reset' } })).status).toBe(409);
  const publicUrl = '/api/themes/custom/' + savedKey;
  expect((await school.teacherA.get(publicUrl)).status).toBe(404);
  const draft = '/api/admin/themes/' + savedKey;
  const review = await ok(school.admin.get(draft));
  const approval = { revision: review.selectedRevision, reviewed: true, reviewDigest: review.reviewDigest };
  expect((await school.teacherA.post(draft + '/publish', approval)).status).toBe(403);
  await ok(school.admin.post(draft + '/publish', approval));
  expect((await school.teacherA.get(publicUrl)).status).toBe(200);
  expect(await ok(school.teacherA.post(TEACHER + '/copy', input))).toEqual(first);
  const events = env.db.select().from(auditEvents).where(eq(auditEvents.entityId, first.id)).all();
  expect(events.filter((event) => event.action === 'themeBuild.create')).toHaveLength(1);
  expectNoPictureWork();
});

it('keeps the erased owner tombstone and purges the free working copy like any other teacher work', async () => {
  const input = { key: THEME_KEYS[0], opId: randomUUID() };
  const owner = await seedUser(env, 'teacher', 'retired-teacher');
  const teacher = new Client(env);
  await teacher.login('retired-teacher');
  const { id } = await ok(teacher.post(TEACHER + '/copy', input));
  // Remove the account's live sessions first, as required by the user foreign key.
  env.db.delete(sessions).where(eq(sessions.userId, owner.id)).run();
  env.db.delete(users).where(eq(users.id, owner.id)).run();
  expect((await teacher.get(`${TEACHER}/${id}`)).status).toBe(401);
  expect(env.db.select().from(themeBuilds).where(eq(themeBuilds.id, id)).get()?.ownerUserId).toBe(owner.id);
  expect((await school.admin.post(`${ADMIN}/${id}/save`, {})).status).toBe(403);
  env.clock.t += 31 * 86_400_000;
  purgeThemeBuilds(env.deps);
  expect(env.db.select().from(themeBuilds).where(eq(themeBuilds.id, id)).get()).toBeUndefined();
  expectNoPictureWork();
});
