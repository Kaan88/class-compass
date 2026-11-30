/** D-223 (CPT-7, CPT-12, ACC-10, STU-8, DAT-1/4/5): fictional artwork and real app routes. */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import sharp from 'sharp';
import { v7 } from 'uuid';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { UPLOAD_LIMITS } from '../../src/shared/contracts/files.ts';
import { registeredEndpoints } from '../../src/server/lib/http.ts';
import { createBackup } from '../../src/server/ops/backup.ts';
import { readTarEntry } from '../../src/server/ops/tar.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { multipart } from '../import-fixtures.ts';
import { cmd, lessonState, startLesson } from '../lesson-helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';
import { linkUrl, openLink } from '../student-helpers.ts';

let dir: string;
let env: TestEnv;
let s: School;
let ada: { id: string; fullName: string };
let adaPhone: Client;
const LIB = '/api/teacher/class-points/characters';
const ADMIN = '/api/admin/class-points/characters';
const preview = (pictureId: string) => `${LIB}/pictures/${pictureId}/image`;
const classroomBase = (contextId: string) => `/api/classroom/contexts/${contextId}/class-points/characters`;
const classroomImage = (contextId: string, id: string) => `${classroomBase(contextId)}/pictures/${id}/image`;
const studentImage = (contextId: string, id: string) => `/api/student/class-points/contexts/${contextId}/characters/pictures/${id}/image`;
const edit = (id: string, patch: Record<string, unknown> = {}, c = s.teacherA) => c.patch(`${LIB}/pictures/${id}`, {
  name: { en: 'Kite Mouse', tr: 'Uçurtmacı Fare' }, characterId: null, stage: null, archived: false, starting: true, ...patch,
});
const options = (contextId: string, lessonId: string, studentId = ada.id, teacher = s.teacherA) =>
  teacher.get(`${classroomBase(contextId)}/students/${studentId}?lessonId=${lessonId}`);
const choose = (contextId: string, lessonId: string, pictureId: string, opId?: string, studentId = ada.id) =>
  cmd(s.teacherA, 'classPoints.chooseCharacter', { contextId, lessonId, studentId, pictureId }, opId ? { opId } : {});
const media = (on: boolean) => ok(s.admin.put('/api/admin/module-policies/media.characterPictures', { availability: on ? 'enabled' : 'disabled' }));
const enable = (contextId: string, on = true, teacher = s.teacherA) => ok(teacher.put(`/api/teacher/contexts/${contextId}/modules/classPoints`, { enabled: on }));
const raw = (c: Client, url: string, extra?: Record<string, string>) => env.app.inject({
  method: 'GET', url, headers: { cookie: [...c.cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...extra },
});
const card = (contextId: string, studentId = ada.id) => ok(s.teacherA.get(`/api/classroom/contexts/${contextId}/students/${studentId}/card`));
const pointsItem = (b: { items: Array<{ key: string; data: unknown }> }) => b.items.find((i) => i.key === 'classPoints')?.data;
const drawing = (colour = '#459db2') => sharp({ create: { width: 600, height: 400, channels: 3, background: colour } }).png().toBuffer();
const upload = (data: Buffer, confirmed = true, teacher = s.teacherA) => {
  const m = multipart(data, 'ignored-name.jpg', 'image/jpeg');
  return teacher.req('POST', `${LIB}/pictures?en=Kite%20Mouse&confirmed=${confirmed}`, m.body, m.headers);
};
const uploaded = async () => {
  await media(true);
  return ok(upload(await drawing()));
};
const stored = (pictureId: string) => env.db.$client.prepare('select f.* from files f join class_point_pictures p on p.file_id = f.id where p.id = ?').get(pictureId) as { id: string; storage_key: string };
const run = async (contextId = s.ctxA.id, teacher = s.teacherA) => {
  await enable(contextId, true, teacher);
  return startLesson(teacher, contextId, { othersPresent: true });
};

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-characters-'));
  env = await makeEnv({ DATA_DIR: dir });
  s = await buildSchool(env);
  ada = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Ada Kurgu' });
  adaPhone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, ada.id));
});
afterEach(async () => {
  await env.app.close();
  await fs.rm(dir, { recursive: true, force: true });
});

it('CPT-12 / STU-8: opt-in upload, attestation, sniffing, still raster limits, WebP without metadata', async () => {
  const png = await drawing();
  expect((await upload(png)).body.error.details).toMatchObject({ reason: 'MEDIA_DISABLED', module: 'media.characterPictures' });
  await media(true);
  expect((await upload(png, false)).body.error.details.reason).toBe('CONFIRM_REQUIRED');
  expect((await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).status).toBe(400);
  expect((await upload(Buffer.alloc(UPLOAD_LIMITS.character_picture + 1))).body.error.details.reason).toBe('FILE_TOO_LARGE');
  const animated = await sharp([png, await drawing('#e0a35c')], { join: { animated: true } }).webp().toBuffer();
  expect((await upload(animated)).body.error.details.reason).toBe('IMAGE_ANIMATED');
  const huge = await sharp({ create: { width: 8001, height: 10, channels: 3, background: '#89bca4' } }).png().toBuffer();
  expect((await upload(huge)).body.error.details.reason).toBe('IMAGE_TOO_LARGE');
  const heic = Buffer.from('000000186674797068656963000000006d69663168656963', 'hex');
  expect((await upload(heic)).body.error.details.reason).toBe('IMAGE_HEIC');
  expect(env.db.$client.prepare('select count(*) as n from files').get()).toEqual({ n: 0 });
  const traced = await sharp(png).jpeg().withMetadata({ exif: { IFD0: { Artist: 'Fictional Camera' } } }).toBuffer();
  const picture = await ok(upload(traced)); // File name and client type do not decide.
  const img = await raw(s.teacherA, preview(picture.id));
  expect(img.statusCode).toBe(200);
  expect(img.headers).toMatchObject({ 'content-type': 'image/webp', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  const meta = await sharp(img.rawPayload).metadata();
  expect(meta).toMatchObject({ format: 'webp', width: 512, height: 512 });
  expect(meta.exif).toBeUndefined();
  expect(stored(picture.id)).toMatchObject({ kind: 'character_picture', owner_student_id: null, uploaded_by_id: s.ayse.id, original_name: null });
  expect((await ok(s.teacherA.get(LIB))).pictures.find((p: { id: string }) => p.id === picture.id)).toMatchObject({ starting: false, archived: false });
});

it('CPT-12 / ACC-10: only the owner, their running classroom and enrolled student can fetch the image; admin can list and remove', async () => {
  const picture = await uploaded();
  const f = stored(picture.id);
  await ok(edit(picture.id));
  const classUrl = classroomImage(s.ctxA.id, picture.id);
  const studentUrl = studentImage(s.ctxA.id, picture.id);
  expect((await raw(s.teacherA, classUrl)).statusCode).toBe(404); // no lesson
  const lessonId = await run();
  const otherChild = await addStudent(s.teacherB, s.c3b.id, { fullName: 'Cem Örnek' });
  const otherPhone = await openLink(env, await linkUrl(s.teacherB, s.c3b.id, otherChild.id));
  await run(s.ctxB.id, s.teacherB);
  expect((await raw(s.teacherA, preview(picture.id))).statusCode).toBe(200);
  expect((await raw(s.teacherA, classUrl)).statusCode).toBe(200);
  expect((await raw(adaPhone, studentUrl)).statusCode).toBe(200);
  expect((await choose(s.ctxA.id, lessonId, picture.id)).ok).toBe(true);
  for (const [c, url] of [
    [new Client(env), classUrl], [new Client(env), studentUrl], [s.admin, preview(picture.id)], [s.admin, classUrl],
    [s.teacherB, preview(picture.id)], [s.teacherB, classUrl], [s.teacherB, classroomImage(s.ctxB.id, picture.id)],
    [otherPhone, studentUrl], [otherPhone, studentImage(s.ctxB.id, picture.id)], [s.teacherA, `/api/files/${f.id}`],
    [s.admin, `/api/files/${f.id}`], [adaPhone, `/api/student/files/${f.id}`],
  ] as const) expect((await raw(c, url)).statusCode, url).toBe(404);
  const boardLink = await ok(s.admin.post('/api/admin/speakers/displays', { label: 'Fictional hall' }));
  const hall = new Client(env);
  await ok(hall.post('/api/board/session', { token: boardLink.url.split('#')[1] }));
  expect((await raw(hall, classUrl)).statusCode).toBe(404);
  expect((await raw(s.teacherA, classUrl, { authorization: 'Bearer not-a-credential' })).statusCode).toBe(404);
  expect(registeredEndpoints.filter((e) => e.path.includes('/class-points/characters')).every((e) => !e.mcp)).toBe(true);
  await ok(s.teacherA.post('/api/auth/pin', { currentPassword: 'correct-horse-battery', pin: '2468' }));
  await ok(s.teacherA.post('/api/classroom/enter'));
  expect((await s.teacherA.get(LIB)).status).toBe(423);
  expect((await raw(s.teacherA, preview(picture.id))).statusCode).toBe(404);
  expect((await raw(s.teacherA, classUrl)).statusCode).toBe(200);
  await media(false);
  expect((await raw(adaPhone, studentUrl)).statusCode).toBe(200); // upload switch, not module availability
  const listed = (await ok(s.admin.get(ADMIN))).pictures.find((p: { id: string }) => p.id === picture.id);
  expect(listed).toEqual({ id: picture.id, name: { en: 'Kite Mouse', tr: 'Uçurtmacı Fare' }, archived: false, builtIn: false, ownerName: s.ayse.displayName });
  expect((await s.admin.req('DELETE', `${ADMIN}/pictures/${picture.id}`, { confirm: 'no' })).status).toBe(400);
  await ok(s.admin.req('DELETE', `${ADMIN}/pictures/${picture.id}`, { confirm: 'REMOVE' }));
  expect((await raw(s.teacherA, classUrl)).statusCode).toBe(404);
  expect((await raw(adaPhone, studentUrl)).statusCode).toBe(404);
  expect(pointsItem(await card(s.ctxA.id))).toEqual({ total: 0 });
  expect((await lessonState(s.teacherA, s.ctxA.id)).classPoints.characterPictures).toBeUndefined();
  await expect(fs.stat(path.join(env.config.uploadsDir, f.storage_key))).rejects.toMatchObject({ code: 'ENOENT' });
  expect(env.db.$client.prepare("select actor_id, entity_id from audit_events where action = 'classPoints.character_remove'").all()).toEqual([{ actor_id: s.adminUser.id, entity_id: picture.id }]);
});

it('CPT-7 / CPT-12: starters and groups are per teacher; choices, avatar replacement and archive retention are per class+subject', async () => {
  const otherSubject = await ok(s.admin.post('/api/admin/teaching-contexts', { teacherId: s.ayse.id, classId: s.c3a.id, subjectId: s.maths.id }));
  const firstLesson = await run();
  const secondLesson = await run(otherSubject.id);
  const starterOptions = (await ok(options(s.ctxA.id, firstLesson))).options as Array<{ id: string; name: { en: string } }>;
  expect(starterOptions).toHaveLength(3);
  expect((await raw(s.teacherA, preview(starterOptions[0]!.id))).headers['content-type']).toBe('image/webp');
  expect((await ok(options(otherSubject.id, secondLesson))).options).toEqual(starterOptions);
  const foreign = (await ok(s.teacherB.get(LIB))).pictures[0].id;
  expect(starterOptions.map((p) => p.id)).not.toContain(foreign);
  expect((await choose(s.ctxA.id, firstLesson, foreign)).error?.code).toBe('NOT_FOUND');
  const group = await ok(s.teacherA.post(`${LIB}/groups`, { name: { en: 'Garden friends' } }));
  expect((await edit(foreign, { characterId: group.id, stage: 1 })).status).toBe(404);
  const [one, two, three] = starterOptions;
  await ok(edit(one!.id, { name: one!.name, characterId: group.id, stage: 1 }));
  await ok(edit(two!.id, { name: two!.name, characterId: group.id, stage: 2 }));
  expect((await edit(three!.id, { characterId: group.id, stage: 2 })).body.error.details.reason).toBe('CHARACTER_STAGE_TAKEN');
  expect((await ok(s.teacherA.get(LIB))).pictures.find((p: { id: string }) => p.id === two!.id)).toMatchObject({ characterId: group.id, stage: 2 });
  const avatar = (await ok(adaPhone.get('/api/student/page'))).avatar;
  const before = await raw(s.teacherA, `/api/classroom/contexts/${s.ctxA.id}/lesson`);
  const opId = v7();
  expect((await choose(s.ctxA.id, firstLesson, one!.id, opId)).ok).toBe(true);
  expect((await choose(s.ctxA.id, firstLesson, one!.id, opId)).replayed).toBe(true);
  const after = await raw(s.teacherA, `/api/classroom/contexts/${s.ctxA.id}/lesson`, { 'if-none-match': String(before.headers.etag) });
  expect(after.statusCode).toBe(200);
  expect(after.json().classPoints.characterPictures).toEqual({ [ada.id]: one!.id });
  expect((await lessonState(s.teacherA, otherSubject.id)).classPoints.characterPictures).toBeUndefined();
  expect(pointsItem(await card(otherSubject.id))).toEqual({ total: 0 });
  expect((await choose(otherSubject.id, secondLesson, two!.id)).ok).toBe(true);
  expect(pointsItem(await card(s.ctxA.id))).toEqual({ total: 0, character: one });
  expect(pointsItem(await card(otherSubject.id))).toEqual({ total: 0, character: two });
  expect((await ok(adaPhone.get('/api/student/page'))).avatar).toEqual(avatar);
  await ok(edit(one!.id, { name: one!.name, characterId: group.id, stage: 1, archived: true }));
  expect((await ok(options(s.ctxA.id, firstLesson))).options.map((p: { id: string }) => p.id)).not.toContain(one!.id);
  expect((await raw(s.teacherA, classroomImage(s.ctxA.id, one!.id))).statusCode).toBe(200);
  expect((await raw(s.teacherA, classroomImage(otherSubject.id, one!.id))).statusCode).toBe(404);
  expect((await choose(otherSubject.id, secondLesson, one!.id)).error?.reason).toBe('CHARACTER_NOT_AVAILABLE');
  await enable(s.ctxA.id, false);
  expect((await options(s.ctxA.id, firstLesson)).status).toBe(404);
  expect((await raw(adaPhone, studentImage(s.ctxA.id, one!.id))).statusCode).toBe(404);
  expect((await lessonState(s.teacherA, s.ctxA.id)).classPoints).toBeNull();
  await enable(s.ctxA.id);
  env.db.$client.prepare('update classes set archived_at = ? where id = ?').run(env.clock.now(), s.c3a.id);
  expect((await choose(s.ctxA.id, firstLesson, three!.id)).error?.reason).toBe('CLASS_ARCHIVED');
});

it('CPT-7 / DAT-4/5: erasure removes the child’s choice; upload bytes and library are backup/full-export only', async () => {
  const picture = await uploaded();
  await ok(edit(picture.id));
  const lessonId = await run();
  expect((await choose(s.ctxA.id, lessonId, picture.id)).ok).toBe(true);
  const file = stored(picture.id);
  const uploadKey = `uploads/${file.storage_key}`;
  const bytes = await fs.readFile(path.join(env.config.uploadsDir, file.storage_key));
  const b = await createBackup({ config: env.config, sqlite: env.db.$client, now: env.clock.now(), kind: 'local', includeUploads: true });
  expect(await readTarEntry(b.file, uploadKey)).toEqual(bytes);
  const exportZip = async (url: string, input: object) => {
    const { token } = await ok(s.admin.post(url, input));
    return JSZip.loadAsync((await raw(s.admin, `/api/admin/exports/${token}`)).rawPayload);
  };
  const full = await exportZip('/api/admin/exports/full', { confirm: 'EXPORT', includeUploads: true });
  expect(await full.file(uploadKey)?.async('nodebuffer')).toEqual(bytes);
  expect(await full.file('tables/class_point_pictures.csv')?.async('string')).toContain(picture.id);
  const personal = await exportZip(`/api/admin/students/${ada.id}/export`, {});
  expect(personal.file(uploadKey)).toBeNull();
  expect(personal.file('tables/class_point_pictures.csv')).toBeNull();
  expect(await personal.file('tables/class_point_choices.csv')?.async('string')).toContain(ada.id);
  await ok(s.admin.post(`/api/admin/students/${ada.id}/deactivate`));
  await ok(s.admin.post(`/api/admin/students/${ada.id}/erase`, { confirm: ada.fullName }));
  expect(env.db.$client.prepare('select * from class_point_choices').all()).toEqual([]);
  expect(await fs.readFile(path.join(env.config.uploadsDir, file.storage_key))).toEqual(bytes);
});

it('CPT-12 / DAT-3: on teacher deactivation the library and choices remain under the original assignment', async () => {
  const lessonId = await run();
  const { options: starters } = await ok(options(s.ctxA.id, lessonId));
  const picture = starters[0];
  expect((await choose(s.ctxA.id, lessonId, picture.id)).ok).toBe(true);
  await ok(s.admin.post(`/api/admin/users/${s.ayse.id}/deactivate`));
  expect((await raw(s.teacherA, preview(picture.id))).statusCode).toBe(404);
  expect((await raw(adaPhone, studentImage(s.ctxA.id, picture.id))).statusCode).toBe(200);
  expect((await ok(s.admin.get(ADMIN))).pictures).toEqual(expect.arrayContaining([expect.objectContaining({ id: picture.id, builtIn: true })]));
  expect(env.db.$client.prepare('select picture_id from class_point_choices where student_id = ?').get(ada.id)).toEqual({ picture_id: picture.id });
  await ok(s.admin.req('DELETE', `${ADMIN}/pictures/${picture.id}`, { confirm: 'REMOVE' }));
  expect((await raw(adaPhone, studentImage(s.ctxA.id, picture.id))).statusCode).toBe(404);
});
