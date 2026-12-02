/**
 * S51 (D-302, D-303; CPT-12): every teacher's library gets the built-in pictures: the 24 starting singles and the 12
 * staged characters (one group row each, three stage pictures, not starting, linked to no step). Existing libraries
 * gain what is new without losing anything; nothing a teacher archived, removed or deleted comes back; a child's
 * choice of a picture that was code-drawn before S51 still resolves, now with the bundled picture. Fictional data.
 */
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { artFile, STAGED_CHARACTERS, STARTING_CHARACTERS } from '../../src/server/modules/classPoints/builtInArt.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { multipart } from '../import-fixtures.ts';
import { startLesson } from '../lesson-helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';
import { linkUrl, openLink } from '../student-helpers.ts';

let dir: string;
let env: TestEnv;
let s: School;

const LIB = '/api/teacher/class-points/characters';
const classroomImage = (contextId: string, id: string) => `/api/classroom/contexts/${contextId}/class-points/characters/pictures/${id}/image`;
const studentImage = (contextId: string, id: string) => `/api/student/class-points/contexts/${contextId}/characters/pictures/${id}/image`;
const raw = (c: Client, url: string) => env.app.inject({ method: 'GET', url, headers: { cookie: [...c.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
const sql = () => env.db.$client;
const rowCount = (where: string, ...args: unknown[]) => (sql().prepare(`select count(*) as n from ${where}`).get(...args) as { n: number }).n;

interface LibraryPicture { id: string; name: { en?: string; tr?: string }; characterId: string | null; stage: number | null; starting: boolean; archived: boolean }
interface Library { pictures: LibraryPicture[]; groups: Array<{ id: string; name: { en?: string; tr?: string } }> }
const library = async (teacher: Client): Promise<Library> => ok(teacher.get(LIB));
const keyOf = (id: string) => (sql().prepare('select starter_key as k from class_point_pictures where id = ?').get(id) as { k: string | null }).k;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-built-in-'));
  env = await makeEnv({ DATA_DIR: dir });
  s = await buildSchool(env);
});
afterEach(async () => {
  await env.app.close();
  await fs.rm(dir, { recursive: true, force: true });
});

it('CPT-12 (S51): every teacher gets the 24 starting singles and 12 characters in 3 stages, linked to no reward step', async () => {
  for (const teacher of [s.teacherA, s.teacherB]) {
    const lib = await library(teacher);
    expect(lib.pictures).toHaveLength(60);
    const starting = lib.pictures.filter((p) => p.starting);
    expect(starting.map((p) => p.name).sort((a, b) => a.en!.localeCompare(b.en!))).toEqual(STARTING_CHARACTERS.map((c) => c.name).sort((a, b) => a.en.localeCompare(b.en)));
    expect(starting.every((p) => p.characterId === null && p.stage === null && !p.archived)).toBe(true);
    expect(lib.groups).toHaveLength(12);
    for (const character of STAGED_CHARACTERS) {
      const group = lib.groups.find((g) => g.name.en === character.name.en)!;
      expect(group.name).toEqual(character.name);
      const stages = lib.pictures.filter((p) => p.characterId === group.id).sort((a, b) => a.stage! - b.stage!);
      expect(stages.map((p) => [p.stage, p.name, p.starting, p.archived])).toEqual(character.stages.map((name, i) => [i + 1, name, false, false]));
      expect(stages.map((p) => keyOf(p.id))).toEqual([1, 2, 3].map((n) => `${character.key}-${n}`));
    }
  }
  expect(rowCount('class_point_step_pictures')).toBe(0);
  expect(rowCount('class_point_characters where starter_key is not null')).toBe(24);
  // The art route serves the bundled bytes, as before only to the owner and with no-store (D-223).
  const lib = await library(s.teacherA);
  for (const picture of [lib.pictures.find((p) => keyOf(p.id) === 'pebble')!, lib.pictures.find((p) => keyOf(p.id) === 'ember-dragon-3')!]) {
    const res = await raw(s.teacherA, `${LIB}/pictures/${picture.id}/image`);
    expect([res.statusCode, res.headers['content-type']]).toEqual([200, 'image/webp']);
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.rawPayload.equals(readFileSync(artFile(keyOf(picture.id)!)))).toBe(true);
    expect((await raw(s.teacherB, `${LIB}/pictures/${picture.id}/image`)).statusCode).toBe(404);
  }
});

it('CPT-12 (S51): ensuring the library again changes nothing and audits once', async () => {
  const first = await library(s.teacherA);
  await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/classPoints`, { enabled: true }));
  await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
  const again = await library(s.teacherA);
  expect(again).toEqual(first);
  expect(rowCount('class_point_pictures where owner_user_id = ?', s.ayse.id)).toBe(60);
  expect(rowCount('class_point_characters where owner_user_id = ?', s.ayse.id)).toBe(12);
  expect(sql().prepare("select after_json as a from audit_events where action = 'classPoints.character_starters' and after_json like ?").all(`%${s.ayse.id}%`))
    .toEqual([{ a: JSON.stringify({ ownerId: s.ayse.id, count: 60, groups: 12 }) }]);
});

it('CPT-12 (S51): an archived, removed or renamed built-in picture and a renamed or deleted built-in group never come back', async () => {
  const lib = await library(s.teacherA);
  const byKey = (key: string) => lib.pictures.find((p) => keyOf(p.id) === key)!;
  const edit = (p: LibraryPicture, patch: Partial<LibraryPicture>) => ok(s.teacherA.patch(`${LIB}/pictures/${p.id}`, {
    name: p.name, characterId: p.characterId, stage: p.stage, starting: p.starting, archived: p.archived, ...patch,
  }));
  const fox = byKey('compass-fox');
  const bee = byKey('tulip-bee');
  const acorn = byKey('little-oak-1');
  await edit(fox, { archived: true });
  await edit(bee, { archived: true });
  await ok(s.teacherA.req('DELETE', `${LIB}/pictures/${bee.id}`, { confirm: 'REMOVE' }));
  await edit(acorn, { name: { en: 'Our acorn' } });
  const dragon = lib.groups.find((g) => g.name.en === 'Ember Dragon')!;
  const oak = lib.groups.find((g) => g.name.en === 'Little Oak')!;
  await ok(s.teacherA.req('DELETE', `${LIB}/groups/${dragon.id}`, { confirm: 'REMOVE' }));
  await ok(s.teacherA.patch(`${LIB}/groups/${oak.id}`, { name: { en: 'Our oak' } }));
  // A deleted group, a removed picture: the next ensure (the library, switching Class Points on, a lesson) leaves them gone.
  await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/classPoints`, { enabled: true }));
  await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
  const after = await library(s.teacherA);
  expect(after.pictures).toHaveLength(59);
  expect(after.pictures.map((p) => p.id)).not.toContain(bee.id);
  expect(after.pictures.find((p) => p.id === fox.id)).toMatchObject({ archived: true, starting: true });
  expect(after.pictures.find((p) => p.id === acorn.id)).toMatchObject({ name: { en: 'Our acorn' }, characterId: oak.id, stage: 1 });
  expect(after.groups).toHaveLength(11);
  expect(after.groups.find((g) => g.id === oak.id)).toEqual({ id: oak.id, name: { en: 'Our oak' } });
  expect(after.groups.some((g) => g.name.en === 'Ember Dragon')).toBe(false);
  // The dragon's stages stay in the library under "No group", not starting.
  for (const n of [1, 2, 3]) expect(after.pictures.find((p) => keyOf(p.id) === `ember-dragon-${n}`)).toMatchObject({ characterId: null, stage: null, starting: false });
  expect(rowCount('class_point_pictures where owner_user_id = ?', s.ayse.id)).toBe(60);
  expect(rowCount('class_point_characters where owner_user_id = ?', s.ayse.id)).toBe(11);
});

it('CPT-12 (S51): a library from before S51 (three starters, the demo reward, an upload) gains the new pictures and loses nothing', async () => {
  const teacher = s.ayse.id;
  // The rows an S38c to S50 server wrote: the three code-drawn starters (one renamed, one archived) and Moon Moth as an earned reward on a step.
  sql().exec(`
    insert into class_point_pictures (id, owner_user_id, starter_key, name_json, starting) values ('old-pebble', '${teacher}', 'pebble', '{"en":"Our robot"}', 1);
    insert into class_point_pictures (id, owner_user_id, starter_key, name_json, starting, archived_at) values ('old-puff', '${teacher}', 'puff', '{"en":"Puff Cloud","tr":"Pofuduk Bulut"}', 1, 5);
    insert into class_point_pictures (id, owner_user_id, starter_key, name_json, starting) values ('old-fern', '${teacher}', 'fern', '{"en":"Fern Snail","tr":"Eğrelti Salyangozu"}', 1);
    insert into class_point_pictures (id, owner_user_id, starter_key, name_json, starting) values ('old-moth', '${teacher}', 'moon-moth', '{"en":"Moon Moth","tr":"Ay Güvesi"}', 0);
    insert into class_point_steps (id, context_id, threshold, kind, label_json, created_by, created_at, updated_at) values ('old-step', '${s.ctxA.id}', 6, 'character', '{}', '${teacher}', 1, 1);
    insert into class_point_step_pictures (step_id, picture_id) values ('old-step', 'old-moth');
  `);
  await ok(s.admin.put('/api/admin/module-policies/media.characterPictures', { availability: 'enabled' }));
  const png = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#7a9e3b' } }).png().toBuffer();
  const m = multipart(png, 'kite.png', 'image/png');
  const uploaded = await ok(s.teacherA.req('POST', `${LIB}/pictures?en=Kite%20Mouse&confirmed=true`, m.body, m.headers));
  const before = sql().prepare('select * from class_point_pictures order by id').all();
  expect(before).toHaveLength(5);

  const lib = await library(s.teacherA);
  expect(lib.pictures).toHaveLength(61);
  expect(lib.groups).toHaveLength(12);
  // Every earlier row is exactly as it was: ids, names, starting, archive, links.
  const now = sql().prepare(`select * from class_point_pictures where id in (${before.map(() => '?').join(',')}) order by id`).all(...before.map((r) => (r as { id: string }).id));
  expect(now).toEqual(before);
  expect(sql().prepare('select * from class_point_step_pictures').all()).toEqual([{ step_id: 'old-step', picture_id: 'old-moth' }]);
  expect(lib.pictures.find((p) => p.id === uploaded.id)).toMatchObject({ name: { en: 'Kite Mouse' }, archived: false });
  expect(lib.pictures.filter((p) => p.starting && !p.archived)).toHaveLength(22); // 24 singles less the archived puff and the earned moon-moth
  expect(rowCount("class_point_pictures where owner_user_id = ? and starter_key in ('pebble','puff','fern','moon-moth')", teacher)).toBe(4);
});

it('CPT-12 (S51): a child who chose pebble before S51 keeps it, now drawn by the bundled picture, on the board and at home', async () => {
  const teacher = s.ayse.id;
  const ada = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Ada Kurgu' });
  sql().exec(`
    insert into class_point_pictures (id, owner_user_id, starter_key, name_json, starting) values ('old-pebble', '${teacher}', 'pebble', '{"en":"Pebble Bot","tr":"Çakıl Robot"}', 1);
    insert into class_point_choices (context_id, student_id, picture_id, chosen_at) values ('${s.ctxA.id}', '${ada.id}', 'old-pebble', 1);
  `);
  await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/classPoints`, { enabled: true }));
  await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
  const card = await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/students/${ada.id}/card`));
  expect(card.items.find((i: { key: string }) => i.key === 'classPoints').data.character).toEqual({ id: 'old-pebble', name: { en: 'Pebble Bot', tr: 'Çakıl Robot' } });
  const bundled = readFileSync(artFile('pebble'));
  const board = await raw(s.teacherA, classroomImage(s.ctxA.id, 'old-pebble'));
  expect([board.statusCode, board.rawPayload.equals(bundled)]).toEqual([200, true]);
  const phone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, ada.id));
  const home = await raw(phone, studentImage(s.ctxA.id, 'old-pebble'));
  expect([home.statusCode, home.rawPayload.equals(bundled)]).toEqual([200, true]);
  expect(rowCount("class_point_pictures where owner_user_id = ? and starter_key = 'pebble'", teacher)).toBe(1);
});

it('CPT-12 / ACC-10 (S51 review): the administrator lists teacher uploads only, with the count of built-ins, and the built-ins when asked', async () => {
  const ADMIN = '/api/admin/class-points/characters';
  await library(s.teacherA);
  await library(s.teacherB);
  await ok(s.admin.put('/api/admin/module-policies/media.characterPictures', { availability: 'enabled' }));
  const png = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#7a9e3b' } }).png().toBuffer();
  const m = multipart(png, 'kite.png', 'image/png');
  const uploaded = await ok(s.teacherA.req('POST', `${LIB}/pictures?en=Kite%20Mouse&confirmed=true`, m.body, m.headers));
  const fox = (await library(s.teacherA)).pictures.find((p) => keyOf(p.id) === 'compass-fox')!;
  await ok(s.teacherA.req('DELETE', `${LIB}/pictures/${fox.id}`, { confirm: 'REMOVE' }));

  const uploads = await ok(s.admin.get(ADMIN));
  expect(uploads).toEqual({ pictures: [{ id: uploaded.id, name: { en: 'Kite Mouse' }, ownerName: s.ayse.displayName, archived: false, builtIn: false }], builtInCount: 119 });
  expect(await ok(s.admin.get(`${ADMIN}?builtIn=false`))).toEqual(uploads);
  const all = await ok(s.admin.get(`${ADMIN}?builtIn=true`));
  expect(all.builtInCount).toBe(119);
  expect(all.pictures).toHaveLength(120);
  expect(all.pictures.filter((p: { builtIn: boolean }) => p.builtIn)).toHaveLength(119);
  expect(all.pictures.map((p: { id: string }) => p.id)).not.toContain(fox.id);
  expect((await s.teacherA.get(ADMIN)).status).toBe(403);
});
