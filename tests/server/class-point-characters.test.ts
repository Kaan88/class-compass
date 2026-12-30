/** D-223 (CPT-7, CPT-12, ACC-10, STU-8, DAT-1/4/5): fictional artwork and real app routes. */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import sharp from 'sharp';
import { v7 } from 'uuid';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { UPLOAD_LIMITS } from '../../src/shared/contracts/files.ts';
import { registeredEndpoints } from '../../src/server/lib/http.ts';
import { sweepDeletedFileBytes } from '../../src/server/modules/files/sweep.ts';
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
const pointsBase = () => `/api/teacher/contexts/${s.ctxA.id}/class-points`;
const stepUrl = (id: string) => `/api/teacher/class-points/steps/${id}`;
/** The picture version of a step as an editor opened now: every replacement of the links must send it (D-223 third pass). */
const verOf = async (id: string) => ((await ok(s.teacherA.get(`${pointsBase()}/steps`))).steps as Array<{ id: string; pictureVersion: string }>).find((x) => x.id === id)!.pictureVersion;
const rewardUrl = (id: string, action: 'take-away' | 'give-back') => `/api/teacher/class-points/reached/${id}/${action}`;
const newStep = (threshold: number, pictureIds?: string[]) => s.teacherA.post(`${pointsBase()}/steps`, { threshold, kind: 'character', pictureIds });
const rewardRows = async (studentId = ada.id) => (await ok(s.teacherA.get(pointsBase()))).students.find((r: { id: string }) => r.id === studentId).rewards;
const auditAfter = (action: string, id: string) => {
  const row = env.db.$client.prepare('select after_json from audit_events where action = ? and entity_id = ? order by id desc limit 1').get(action, id) as { after_json: string };
  return JSON.parse(row.after_json);
};
const plus = async (lessonId: string, studentId = ada.id) => {
  const { rules } = await ok(s.teacherA.get(`${pointsBase()}/rules`));
  const ruleId = rules.find((r: { value: number }) => r.value === 1).id;
  const give = await cmd(s.teacherA, 'classPoints.give', { contextId: s.ctxA.id, lessonId, studentIds: [studentId], ruleId });
  expect(give.ok, JSON.stringify(give)).toBe(true);
  return give.result.batchId as string;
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
  expect((await s.teacherB.req('DELETE', `${LIB}/pictures/${picture.id}`, { confirm: 'REMOVE' })).status).toBe(404);
  expect((await s.teacherB.req('DELETE', `${ADMIN}/pictures/${picture.id}`, { confirm: 'REMOVE' })).status).toBe(403);
  expect((await s.admin.req('DELETE', `${LIB}/pictures/${picture.id}`, { confirm: 'REMOVE' })).status).toBe(403);
  expect((await s.admin.req('DELETE', `${ADMIN}/pictures/${picture.id}`, { confirm: 'no' })).status).toBe(400);
  await ok(s.admin.req('DELETE', `${ADMIN}/pictures/${picture.id}`, { confirm: 'REMOVE' }));
  expect((await raw(s.teacherA, classUrl)).statusCode).toBe(404);
  expect((await raw(adaPhone, studentUrl)).statusCode).toBe(404);
  expect(pointsItem(await card(s.ctxA.id))).toEqual({ total: 0, next: null, rewards: [] });
  expect((await lessonState(s.teacherA, s.ctxA.id)).classPoints.characterPictures).toBeUndefined();
  await expect(fs.stat(path.join(env.config.uploadsDir, f.storage_key))).rejects.toMatchObject({ code: 'ENOENT' });
  expect(env.db.$client.prepare("select actor_id, entity_id, after_json from audit_events where action = 'classPoints.character_remove'").all()).toEqual([
    { actor_id: s.adminUser.id, entity_id: picture.id, after_json: JSON.stringify({ ownerId: s.ayse.id, name: listed.name }) },
  ]);
});

it('CPT-7 / CPT-12: an archived class no longer serves its chosen art to the classroom; the student still sees their current choice, read-only (S38d)', async () => {
  const lessonId = await run();
  const { options: [picture] } = await ok(options(s.ctxA.id, lessonId));
  expect((await choose(s.ctxA.id, lessonId, picture.id)).ok).toBe(true);
  const boardUrl = classroomImage(s.ctxA.id, picture.id);
  const phoneUrl = studentImage(s.ctxA.id, picture.id);
  expect((await raw(s.teacherA, boardUrl)).statusCode).toBe(200);
  expect((await raw(adaPhone, phoneUrl)).statusCode).toBe(200);
  await ok(s.admin.post(`/api/admin/classes/${s.c3a.id}/archive`));
  expect((await raw(s.teacherA, boardUrl)).statusCode).toBe(404);
  expect((await raw(adaPhone, phoneUrl)).statusCode).toBe(200);
  expect((await raw(s.teacherA, preview(picture.id))).statusCode).toBe(200); // still in the owner's library
});

it('CPT-12 / ACC-10: a reached step opens only the earned picture; only losing the last entitlement clears the choice', async () => {
  const bora = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Bora Kurgu' });
  const boraPhone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, bora.id));
  const lessonId = await run();
  const { options: starters } = await ok(options(s.ctxA.id, lessonId));
  const picture = await uploaded(); // Not in the starting set.
  const boardUrl = classroomImage(s.ctxA.id, picture.id);
  const phoneUrl = studentImage(s.ctxA.id, picture.id);
  const first = (await ok(newStep(1, [picture.id, picture.id]))).step;
  const second = (await ok(newStep(2, [picture.id]))).step;
  expect(first.pictureIds).toEqual([picture.id]); // The link's composite key is unique.
  expect((await ok(options(s.ctxA.id, lessonId))).options).toEqual(starters);
  expect((await choose(s.ctxA.id, lessonId, picture.id)).ok).toBe(false);
  expect((await raw(s.teacherA, boardUrl)).statusCode).toBe(404);
  expect((await raw(adaPhone, phoneUrl)).statusCode).toBe(404);

  await plus(lessonId);
  expect((await ok(options(s.ctxA.id, lessonId))).options).toEqual(expect.arrayContaining([...starters, picture]));
  expect((await ok(options(s.ctxA.id, lessonId, bora.id))).options).toEqual(starters);
  expect((await choose(s.ctxA.id, lessonId, picture.id, undefined, bora.id)).ok).toBe(false);
  expect((await raw(s.teacherA, boardUrl)).statusCode).toBe(200); // Before any child chooses it.
  expect((await raw(s.teacherB, boardUrl)).statusCode).toBe(404);
  expect((await raw(adaPhone, phoneUrl)).statusCode).toBe(200);
  expect((await raw(boraPhone, phoneUrl)).statusCode).toBe(404);
  expect((await raw(adaPhone, studentImage(s.ctxB.id, picture.id))).statusCode).toBe(404);
  const otherSubject = await ok(s.admin.post('/api/admin/teaching-contexts', { teacherId: s.ayse.id, classId: s.c3a.id, subjectId: s.maths.id }));
  await enable(otherSubject.id);
  expect((await raw(adaPhone, studentImage(otherSubject.id, picture.id))).statusCode).toBe(404); // Enrolled, same teacher, different grant scope.
  expect((await choose(s.ctxA.id, lessonId, picture.id)).ok).toBe(true);
  await plus(lessonId);
  const rewards = await rewardRows();
  expect(rewards.map((r: { stepId: string; pictures: unknown }) => [r.stepId, r.pictures])).toEqual([[first.id, [picture]], [second.id, [picture]]]);
  await ok(s.teacherA.post(rewardUrl(rewards[0].reachedId, 'take-away'), { reason: 'Fictional agreement' }));
  expect((await ok(options(s.ctxA.id, lessonId))).current).toEqual(picture);
  expect(auditAfter('classPoints.reward_take_away', rewards[0].reachedId)).toEqual({ studentId: ada.id, stepId: first.id });
  await ok(s.teacherA.post(rewardUrl(rewards[1].reachedId, 'take-away'), { reason: 'Fictional agreement' }));
  expect(auditAfter('classPoints.reward_take_away', rewards[1].reachedId)).toEqual({ studentId: ada.id, stepId: second.id, choiceCleared: picture.id });
  expect(await ok(options(s.ctxA.id, lessonId))).toEqual({ current: null, options: starters });
  expect((await choose(s.ctxA.id, lessonId, picture.id)).ok).toBe(false);
  expect((await lessonState(s.teacherA, s.ctxA.id)).classPoints.characterPictures?.[ada.id]).toBeUndefined();
  expect((await raw(adaPhone, phoneUrl)).statusCode).toBe(404);
  expect((await raw(s.teacherA, boardUrl)).statusCode).toBe(404);

  await ok(s.teacherA.post(rewardUrl(rewards[0].reachedId, 'give-back')));
  expect(await ok(options(s.ctxA.id, lessonId))).toMatchObject({ current: null, options: expect.arrayContaining([picture]) });
  await ok(edit(picture.id, { starting: true }));
  expect((await choose(s.ctxA.id, lessonId, picture.id)).ok).toBe(true);
  await ok(s.teacherA.post(rewardUrl(rewards[0].reachedId, 'take-away'), { reason: 'Fictional agreement' }));
  expect((await ok(options(s.ctxA.id, lessonId))).current?.id).toBe(picture.id); // Still a starting choice.
  await ok(s.teacherA.post(rewardUrl(rewards[0].reachedId, 'give-back')));
  await ok(edit(picture.id, { starting: false }));
  expect((await ok(options(s.ctxA.id, lessonId))).current?.id).toBe(picture.id);
  await ok(s.teacherA.post(rewardUrl(rewards[0].reachedId, 'take-away'), { reason: 'Fictional agreement' }));
  expect((await ok(options(s.ctxA.id, lessonId))).current).toBeNull(); // It is no longer a starting choice.
});

it('CPT-6 / CPT-12: changing links adds to earlier grants without revoking; Undo audits only choices whose grants it removed', async () => {
  const bora = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Bora Kurgu' });
  const boraPhone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, bora.id));
  const lessonId = await run();
  const old = await uploaded();
  const next = await ok(upload(await drawing('#70a6be')));
  const foreign = await ok(upload(await drawing(), true, s.teacherB));
  const archived = await ok(upload(await drawing('#af93ab')));
  await ok(edit(archived.id, { starting: false, archived: true }));
  expect((await newStep(1, [foreign.id])).status).toBe(404);
  expect((await newStep(1, [archived.id])).status).toBe(404);
  expect((await s.teacherA.post(`${pointsBase()}/steps`, { threshold: 1, kind: 'privilege', label: { en: 'Go first' }, pictureIds: [old.id] })).status).toBe(400);
  const step = (await ok(newStep(1, [old.id]))).step;
  expect((await s.teacherB.patch(stepUrl(step.id), { pictureIds: [foreign.id] })).status).toBe(403);
  await plus(lessonId);
  expect((await choose(s.ctxA.id, lessonId, old.id)).ok).toBe(true);
  expect((await s.teacherA.patch(stepUrl(step.id), { pictureIds: [foreign.id], pictureVersion: await verOf(step.id) })).status).toBe(404);
  expect((await ok(s.teacherA.get(`${pointsBase()}/steps`))).steps[0].pictureIds).toEqual([old.id]);
  expect((await ok(s.teacherA.patch(stepUrl(step.id), { pictureIds: [next.id], pictureVersion: await verOf(step.id) }))).step.pictureIds).toEqual([next.id]);
  expect((await ok(options(s.ctxA.id, lessonId))).options).toEqual(expect.arrayContaining([old, next]));
  const batchId = await plus(lessonId, bora.id);
  expect((await choose(s.ctxA.id, lessonId, next.id, undefined, bora.id)).ok).toBe(true);
  await ok(s.teacherA.post(`${stepUrl(step.id)}/archive`, { archived: true }));
  expect((await rewardRows())[0].pictures).toEqual([old, next]);
  expect((await rewardRows(bora.id))[0].pictures).toEqual([next]);
  expect((await ok(options(s.ctxA.id, lessonId))).options).toContainEqual(old);
  expect((await ok(options(s.ctxA.id, lessonId, bora.id))).options).not.toContainEqual(old);
  const undo = await cmd(s.teacherA, 'classPoints.undo', { contextId: s.ctxA.id, lessonId, batchId });
  expect(undo.ok, JSON.stringify(undo)).toBe(true);
  expect(await rewardRows(bora.id)).toEqual([]);
  expect((await ok(options(s.ctxA.id, lessonId, bora.id))).current).toBeNull();
  expect(auditAfter('classPoints.steps_undo', batchId)).toEqual({
    removed: [{ studentId: bora.id, stepId: step.id }], kept: 0, choiceCleared: [{ studentId: bora.id, pictureId: next.id }],
  });
  expect((await raw(boraPhone, studentImage(s.ctxA.id, next.id))).statusCode).toBe(404);
  expect((await raw(s.teacherA, classroomImage(s.ctxA.id, next.id))).statusCode).toBe(200); // Ada still earned it.
  expect((await ok(options(s.ctxA.id, lessonId))).current).toEqual(old);
});

it('CPT-12: a previously unconfigured character step grants its first pictures to children who already reached it', async () => {
  const lessonId = await run();
  const id = v7();
  // S38b allowed a character step before links existed.
  env.db.$client.prepare("insert into class_point_steps (id, context_id, threshold, kind, label_json, created_by, created_at, updated_at) values (?, ?, 1, 'character', '{}', ?, 1, 1)")
    .run(id, s.ctxA.id, s.ayse.id);
  await plus(lessonId);
  expect((await rewardRows())[0].pictures).toEqual([]);
  const picture = await uploaded();
  await ok(s.teacherA.patch(stepUrl(id), { pictureIds: [picture.id], pictureVersion: await verOf(id) }));
  expect((await rewardRows())[0].pictures).toEqual([picture]);
  expect((await ok(options(s.ctxA.id, lessonId))).options).toContainEqual(picture);
});

it('CPT-12: saving a character step requires live art, and poll availability follows picture archive', async () => {
  const lessonId = await run();
  const picture = await uploaded();
  expect((await newStep(1)).body.error.details.reason).toBe('STEP_PICTURES_REQUIRED');
  expect((await newStep(1, [])).status).toBe(400);
  const { step } = await ok(newStep(1, [picture.id]));
  expect((await s.teacherA.patch(stepUrl(step.id), { pictureIds: [], pictureVersion: await verOf(step.id) })).body.error.details.reason).toBe('STEP_PICTURES_REQUIRED');
  const url = `/api/classroom/contexts/${s.ctxA.id}/lesson`;
  const before = await raw(s.teacherA, url);
  expect(before.json().classPoints.steps).toEqual([expect.objectContaining({ id: step.id, hasPictures: true })]);
  await ok(edit(picture.id, { starting: false, archived: true }));
  const after = await raw(s.teacherA, url, { 'if-none-match': String(before.headers.etag) });
  expect(after.statusCode).toBe(200);
  expect(after.json().classPoints.steps).toEqual([expect.objectContaining({ id: step.id, hasPictures: false })]);
  expect((await s.teacherA.patch(stepUrl(step.id), { threshold: 2 })).body.error.details.reason).toBe('STEP_PICTURES_REQUIRED');
  expect((await ok(s.teacherA.get(`${pointsBase()}/steps`))).steps[0].threshold).toBe(1);
  expect((await ok(options(s.ctxA.id, lessonId))).options).not.toContainEqual(picture);
});

it('CPT-12 / ACC-10: admin removal deletes step links and hides a linked, earned and chosen picture', async () => {
  const lessonId = await run();
  const picture = await uploaded();
  const { step } = await ok(newStep(1, [picture.id]));
  await plus(lessonId);
  expect((await choose(s.ctxA.id, lessonId, picture.id)).ok).toBe(true);
  await ok(s.admin.req('DELETE', `${ADMIN}/pictures/${picture.id}`, { confirm: 'REMOVE' }));
  expect(env.db.$client.prepare('select * from class_point_step_pictures where step_id = ?').all(step.id)).toEqual([]);
  expect((await ok(options(s.ctxA.id, lessonId))).current).toBeNull();
  expect((await lessonState(s.teacherA, s.ctxA.id)).classPoints.steps[0].hasPictures).toBe(false);
  expect((await rewardRows())[0]).toMatchObject({ stepId: step.id, pictures: [] });
  expect((await raw(s.teacherA, classroomImage(s.ctxA.id, picture.id))).statusCode).toBe(404);
  expect((await raw(adaPhone, studentImage(s.ctxA.id, picture.id))).statusCode).toBe(404);
});

it('CPT-12 / UX-11: 40 choices keep the ETag short and RFC-valid; changing and changing back at the same clock time are seen', async () => {
  const studentIds = [ada.id];
  for (let i = 1; i < 40; i++) {
    studentIds.push((await addStudent(s.teacherA, s.c3a.id, { fullName: `Kurgu Öğrenci ${i}` })).id);
  }
  const lessonId = await run();
  const { options: [one, two] } = await ok(options(s.ctxA.id, lessonId));
  const url = `/api/classroom/contexts/${s.ctxA.id}/lesson`;
  const poll = (since?: string) => raw(s.teacherA, url, since ? { 'if-none-match': since } : {});
  const etag = (res: Awaited<ReturnType<typeof poll>>) => String(res.headers.etag);
  const empty = await poll();
  const commands = studentIds.map((studentId) => ({
    opId: v7(), type: 'classPoints.chooseCharacter', contextId: s.ctxA.id, lessonId,
    payload: { contextId: s.ctxA.id, lessonId, studentId, pictureId: one.id },
  }));
  const { results } = await ok(s.teacherA.post('/api/commands', { commands }));
  expect(results).toHaveLength(40);
  for (const result of results) expect(result.ok, JSON.stringify(result)).toBe(true);

  const a = await poll(etag(empty));
  expect(a.statusCode).toBe(200);
  expect(Object.keys(a.json().classPoints.characterPictures)).toHaveLength(40);
  expect(etag(a)).toMatch(/^"[\x21\x23-\x7e\x80-\xff]*"$/u); // RFC 9110 etagc: no spaces or embedded quotes
  expect(etag(a).length).toBeLessThan(512);
  expect(etag(a)).toHaveLength(etag(empty).length);
  expect(etag(a)).not.toContain(ada.id);
  expect((await poll(etag(a))).statusCode).toBe(304);

  // Change the last sorted choice, so the validator must cover the tail as well as the first row.
  const moved = [...studentIds].sort().at(-1)!;
  expect((await choose(s.ctxA.id, lessonId, two.id, undefined, moved)).ok).toBe(true);
  const b = await poll(etag(a));
  expect(b.statusCode).toBe(200);
  expect(b.json().classPoints.characterPictures[moved]).toBe(two.id);
  expect((await choose(s.ctxA.id, lessonId, one.id, undefined, moved)).ok).toBe(true);
  const aAgain = await poll(etag(b));
  expect(aAgain.statusCode).toBe(200);
  expect(etag(aAgain)).toBe(etag(a));
  expect(aAgain.json().classPoints.characterPictures[moved]).toBe(one.id);
  expect([b.json().serverNow, aAgain.json().serverNow]).toEqual([a.json().serverNow, a.json().serverNow]);
});

it('CPT-12 / ACC-10: only the owner can rename or remove a stage group; removing it detaches all stages without changing choices', async () => {
  const lessonId = await run();
  const { options: [one, two, gone] } = await ok(options(s.ctxA.id, lessonId));
  const group = await ok(s.teacherA.post(`${LIB}/groups`, { name: { en: 'Garden friends' } }));
  const url = `${LIB}/groups/${group.id}`;
  const name = { en: 'Woodland friends', tr: 'Orman arkadaşları' };
  for (const [i, p] of [one, two, gone].entries()) {
    await ok(edit(p.id, { name: p.name, characterId: group.id, stage: i + 1 }));
  }
  expect((await choose(s.ctxA.id, lessonId, one.id)).ok).toBe(true);
  await ok(edit(two.id, { name: two.name, characterId: group.id, stage: 2, archived: true }));
  await ok(s.teacherA.req('DELETE', `${LIB}/pictures/${gone.id}`, { confirm: 'REMOVE' }));

  expect((await s.teacherB.patch(url, { name })).status).toBe(404);
  expect((await s.teacherB.req('DELETE', url, { confirm: 'REMOVE' })).status).toBe(404);
  expect((await s.teacherA.req('DELETE', url, { confirm: 'no' })).status).toBe(400);
  expect(await ok(s.teacherA.patch(url, { name }))).toEqual({ id: group.id, name });
  expect((await ok(s.teacherA.get(LIB))).groups).toContainEqual({ id: group.id, name });
  await ok(s.teacherA.req('DELETE', url, { confirm: 'REMOVE' }));
  const library = await ok(s.teacherA.get(LIB));
  expect(library.groups.map((g: { id: string }) => g.id)).not.toContain(group.id);
  expect(library.groups).toHaveLength(12); // the built-in staged characters (S51) are not touched
  for (const p of library.pictures.filter((x: { id: string }) => [one.id, two.id].includes(x.id))) expect(p).toMatchObject({ characterId: null, stage: null });
  expect(library.pictures.find((p: { id: string }) => p.id === two.id)).toMatchObject({ archived: true });
  expect(pointsItem(await card(s.ctxA.id))).toEqual({ total: 0, character: one, next: null, rewards: [] });
  expect((await raw(s.teacherA, classroomImage(s.ctxA.id, one.id))).statusCode).toBe(200);
  expect(env.db.$client.prepare("select action from audit_events where entity_id = ? and action in ('classPoints.character_group_rename','classPoints.character_group_delete') order by id").all(group.id)).toEqual([
    { action: 'classPoints.character_group_rename' }, { action: 'classPoints.character_group_delete' },
  ]);
});

it('CPT-7 / CPT-12: starters and groups are per teacher; choices, avatar replacement and archive retention are per class+subject', async () => {
  const otherSubject = await ok(s.admin.post('/api/admin/teaching-contexts', { teacherId: s.ayse.id, classId: s.c3a.id, subjectId: s.maths.id }));
  const firstLesson = await run();
  const secondLesson = await run(otherSubject.id);
  const starterOptions = (await ok(options(s.ctxA.id, firstLesson))).options as Array<{ id: string; name: { en: string } }>;
  expect(starterOptions).toHaveLength(24); // the built-in starting set (S51, D-303)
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
  expect(pointsItem(await card(otherSubject.id))).toEqual({ total: 0, next: null, rewards: [] });
  expect((await choose(otherSubject.id, secondLesson, two!.id)).ok).toBe(true);
  expect(pointsItem(await card(s.ctxA.id))).toEqual({ total: 0, character: one, next: null, rewards: [] });
  expect(pointsItem(await card(otherSubject.id))).toEqual({ total: 0, character: two, next: null, rewards: [] });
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
  expect((await ok(s.admin.get(`${ADMIN}?builtIn=true`))).pictures).toEqual(expect.arrayContaining([expect.objectContaining({ id: picture.id, builtIn: true })]));
  expect(env.db.$client.prepare('select picture_id from class_point_choices where student_id = ?').get(ada.id)).toEqual({ picture_id: picture.id });
  await ok(s.admin.req('DELETE', `${ADMIN}/pictures/${picture.id}`, { confirm: 'REMOVE' }));
  expect((await raw(adaPhone, studentImage(s.ctxA.id, picture.id))).statusCode).toBe(404);
});

it('CPT-12 / DAT-4 (D-223 second review): a removal whose unlink fails still commits, never reaches a backup, and the sweep retries it', async () => {
  const picture = await uploaded();
  const f = stored(picture.id);
  const file = path.join(env.config.uploadsDir, f.storage_key);
  const bytes = await fs.readFile(file);
  // The disk refuses the unlink (a locked file, a read-only volume): the row and audit are already committed.
  const rm = vi.spyOn(fs, 'rm').mockRejectedValue(Object.assign(new Error('busy'), { code: 'EBUSY' }));
  try {
    await ok(s.teacherA.req('DELETE', `${LIB}/pictures/${picture.id}`, { confirm: 'REMOVE' }));
  } finally {
    rm.mockRestore();
  }
  expect(env.db.$client.prepare('select deleted_at from files where id = ?').get(f.id)).not.toEqual({ deleted_at: null });
  expect(await fs.readFile(file)).toEqual(bytes); // the bytes are still on disk
  expect((await raw(s.teacherA, preview(picture.id))).statusCode).toBe(404);
  // A backup copies only the keys the database snapshot still points at: the leftover bytes stay home.
  const b = await createBackup({ config: env.config, sqlite: env.db.$client, now: env.clock.now(), kind: 'local', includeUploads: true });
  expect(await readTarEntry(b.file, `uploads/${f.storage_key}`)).toBeNull();
  expect(b.manifest.uploads.count).toBe(0);
  // The sweep (start-up and every 30 minutes) unlinks it; running it again finds nothing.
  expect(await sweepDeletedFileBytes(env.deps)).toBe(1);
  await expect(fs.stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await sweepDeletedFileBytes(env.deps)).toBe(0);
});

it('CPT-12 / DAT-4: other file kinds keep their behaviour: a live upload is backed up, the sweep never touches a live file', async () => {
  const picture = await uploaded();
  const f = stored(picture.id);
  expect(await sweepDeletedFileBytes(env.deps)).toBe(0);
  const b = await createBackup({ config: env.config, sqlite: env.db.$client, now: env.clock.now(), kind: 'local', includeUploads: true });
  expect((await readTarEntry(b.file, `uploads/${f.storage_key}`))?.length).toBeGreaterThan(0);
  expect(b.manifest.uploads.count).toBe(1);
});

it('CPT-12 (D-223 second review): a stale step editor cannot grant a picture someone unlinked; only a picture change needs the version', async () => {
  const lessonId = await run();
  const keep = await uploaded();
  const gone = await ok(upload(await drawing('#70a6be')));
  const { step } = await ok(newStep(1, [keep.id, gone.id]));
  const stale = (await ok(s.teacherA.get(`${pointsBase()}/steps`))).steps[0]; // tab B opened the step now
  expect(stale.pictureVersion).toEqual(expect.any(String));
  // Tab A unlinks one picture; a child reaches the step with the shorter list.
  await ok(s.teacherA.patch(stepUrl(step.id), { pictureIds: [keep.id], pictureVersion: stale.pictureVersion }));
  await plus(lessonId);
  expect((await rewardRows())[0].pictures).toEqual([keep]);
  // Tab B sends its old list with the version it opened: refused, nothing is granted.
  const refused = await s.teacherA.patch(stepUrl(step.id), { pictureIds: [keep.id, gone.id], pictureVersion: stale.pictureVersion });
  expect(refused.status).toBe(409);
  expect(refused.body.error.details.reason).toBe('STEP_CHANGED');
  expect((await rewardRows())[0].pictures).toEqual([keep]);
  expect((await ok(s.teacherA.get(`${pointsBase()}/steps`))).steps[0].pictureIds).toEqual([keep.id]);
  // The same editor changing only the number sends no picture list and is not in conflict.
  expect((await ok(s.teacherA.patch(stepUrl(step.id), { threshold: 2 }))).step.threshold).toBe(2);
  // With the fresh version a new list is accepted and extends the earlier grant (decision a).
  const fresh = (await ok(s.teacherA.get(`${pointsBase()}/steps`))).steps[0];
  await ok(s.teacherA.patch(stepUrl(step.id), { pictureIds: [keep.id, gone.id], pictureVersion: fresh.pictureVersion }));
  expect((await rewardRows())[0].pictures).toEqual(expect.arrayContaining([keep, expect.objectContaining({ id: gone.id })]));
  // An administrator's removal changes the version too: the editor that still lists the removed picture is told so, calmly.
  const both = (await ok(s.teacherA.get(`${pointsBase()}/steps`))).steps[0]; // an editor opened with both pictures
  await ok(s.admin.req('DELETE', `${ADMIN}/pictures/${gone.id}`, { confirm: 'REMOVE' }));
  const afterRemoval = await s.teacherA.patch(stepUrl(step.id), { pictureIds: [keep.id, gone.id], pictureVersion: both.pictureVersion });
  expect(afterRemoval.body.error.details.reason).toBe('STEP_CHANGED');
});

it('CPT-12 (D-223 third pass, M1): an editor that sends a picture list or a kind change WITHOUT the version (an old open tab) cannot re-grant an unlinked picture; a threshold change needs none', async () => {
  const lessonId = await run();
  const keep = await uploaded();
  const gone = await ok(upload(await drawing('#70a6be')));
  const { step } = await ok(newStep(1, [keep.id, gone.id]));
  const opened = (await ok(s.teacherA.get(`${pointsBase()}/steps`))).steps[0]; // an old tab opened the step with both pictures
  await ok(s.teacherA.patch(stepUrl(step.id), { pictureIds: [keep.id], pictureVersion: opened.pictureVersion }));
  await plus(lessonId);
  expect((await rewardRows())[0].pictures).toEqual([keep]);
  // The old tab saves its full list with no version at all: refused, nothing granted.
  const noVersion = await s.teacherA.patch(stepUrl(step.id), { pictureIds: [keep.id, gone.id] });
  expect(noVersion.status).toBe(409);
  expect(noVersion.body.error.details.reason).toBe('STEP_CHANGED');
  expect((await rewardRows())[0].pictures).toEqual([keep]);
  expect((await ok(s.teacherA.get(`${pointsBase()}/steps`))).steps[0].pictureIds).toEqual([keep.id]);
  // A kind change replaces the links implicitly: it needs the version too (and a wrong one is refused as well).
  const kindOnly = await s.teacherA.patch(stepUrl(step.id), { kind: 'privilege', label: { en: 'Show and tell' } });
  expect(kindOnly.body.error.details.reason).toBe('STEP_CHANGED');
  expect((await s.teacherA.patch(stepUrl(step.id), { kind: 'privilege', label: { en: 'Show and tell' }, pictureVersion: opened.pictureVersion })).body.error.details.reason).toBe('STEP_CHANGED');
  expect((await ok(s.teacherA.get(`${pointsBase()}/steps`))).steps[0].kind).toBe('character');
  // The number alone replaces no link and stays independent of them.
  expect((await ok(s.teacherA.patch(stepUrl(step.id), { threshold: 2 }))).step.threshold).toBe(2);
});

it('CPT-12 (D-223 second review): a removed character step cannot be used again without a live picture; its pictures can be fixed first', async () => {
  const lessonId = await run();
  const picture = await uploaded();
  const { step } = await ok(newStep(1, [picture.id]));
  await ok(s.teacherA.post(`${stepUrl(step.id)}/archive`, { archived: true }));
  // The only picture is removed by an administrator while the step is archived.
  await ok(s.admin.req('DELETE', `${ADMIN}/pictures/${picture.id}`, { confirm: 'REMOVE' }));
  const blocked = await s.teacherA.post(`${stepUrl(step.id)}/archive`, { archived: false });
  expect(blocked.status).toBe(400);
  expect(blocked.body.error.details.reason).toBe('STEP_PICTURES_REQUIRED');
  await plus(lessonId); // nothing reached: the step is still removed
  expect(await rewardRows()).toEqual([]);
  // A removed step takes a pictures-only edit; nothing else.
  const next = await ok(upload(await drawing('#af93ab')));
  const removed = (await ok(s.teacherA.get(`${pointsBase()}/steps`))).steps.find((x: { id: string }) => x.id === step.id);
  expect((await s.teacherA.patch(stepUrl(step.id), { threshold: 5 })).body.error.details.reason).toBe('STEP_REMOVED');
  expect((await s.teacherA.patch(stepUrl(step.id), { threshold: 5, pictureIds: [next.id], pictureVersion: removed.pictureVersion })).body.error.details.reason).toBe('STEP_REMOVED');
  expect((await ok(s.teacherA.patch(stepUrl(step.id), { pictureIds: [next.id], pictureVersion: removed.pictureVersion }))).step.pictureIds).toEqual([next.id]);
  const back = await ok(s.teacherA.post(`${stepUrl(step.id)}/archive`, { archived: false }));
  expect(back.step.archived).toBe(false);
  expect(back.quietly).toBe(1); // Ada has 1 point and reaches it quietly, with a picture to choose
  expect((await rewardRows())[0].pictures).toEqual([next]);
});
