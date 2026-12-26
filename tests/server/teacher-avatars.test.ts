/**
 * A teacher changes a student's avatar (D-355, STU-9; D-124, DAT-1, DAT-5): who may, the pause and the My
 * avatar tile stop students only, parts that unlock with an achievement, bad specs, the audit row, no
 * notification, an own picture in use, and the student changing it again. Fictional data only.
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { READY_MADE, lockedPartsOf, randomPerson, seededRandom, type PersonSpec } from '../../src/shared/avatars.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { multipart } from '../import-fixtures.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';
import { linkUrl, openLink } from '../student-helpers.ts';

let dir: string;
let env: TestEnv;
let s: School;
let ada: { id: string; fullName: string };
let adaPhone: Client;
let url: string;

const person: PersonSpec = { ...randomPerson(seededRandom(7)), hat: 'cap', accessory: 'scarf', bg: 'circle', glasses: 'round', hair: 'long' };
const ready = READY_MADE.find((r) => lockedPartsOf(r).length === 0)!;
const auditRows = (action: string) =>
  env.db.$client.prepare('select actor_type, actor_id, entity, entity_id, before_json, after_json from audit_events where action = ?').all(action) as Array<Record<string, string>>;
const studentsAvatar = async () => (await ok(adaPhone.get('/api/student/page'))).avatar;

beforeEach(async () => {
  dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cc-teacher-avatars-'));
  env = await makeEnv({ uploadsDir: path.join(dir, 'uploads'), avatarQuarantineDir: path.join(dir, 'avatar-quarantine') });
  s = await buildSchool(env);
  ada = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Ada Kurgu' });
  adaPhone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, ada.id));
  url = `/api/teacher/students/${ada.id}/avatar`;
});
afterEach(async () => {
  await env.app.close();
  await fsp.rm(dir, { recursive: true, force: true });
});

describe("a teacher changes a student's avatar (D-355, STU-9)", () => {
  it('reads and saves for an own student; the class and the student see it and the student can change it again', async () => {
    const before = await ok(s.teacherA.get(url));
    expect(Object.keys(before).sort()).toEqual(['earned', 'generated', 'pictureInUse', 'spec']);
    expect(before).toMatchObject({ spec: null, earned: [], pictureInUse: false });
    expect((await ok(s.teacherA.put(url, { spec: person }))).spec).toEqual(person);
    expect((await ok(s.teacherA.get(url))).spec).toEqual(person);
    expect((await ok(s.teacherA.get('/api/classroom/avatars'))).students.find((x: any) => x.id === ada.id).spec).toEqual(person);
    expect((await studentsAvatar()).spec).toEqual(person);
    await ok(adaPhone.put('/api/student/avatar', { spec: ready }));
    expect((await ok(s.teacherA.get(url))).spec).toEqual(ready);
  });

  it("refuses another teacher's student, an administrator, a student session and an unknown student; nothing changes", async () => {
    expect((await s.teacherB.get(url)).status).toBe(403);
    expect((await s.teacherB.put(url, { spec: person })).status).toBe(403);
    expect((await s.admin.get(url)).status).toBe(403);
    expect((await s.admin.put(url, { spec: person })).status).toBe(403);
    expect((await adaPhone.put(url, { spec: person })).status).toBe(401);
    expect((await s.teacherA.put('/api/teacher/students/00000000-0000-7000-8000-00000000dead/avatar', { spec: person })).status).toBe(404);
    expect((await studentsAvatar()).spec).toBeNull();
    expect(auditRows('avatar.teacher_set')).toEqual([]);
  });

  it('a former teacher is refused once the student has moved to another class; the new teacher may (ACC-4)', async () => {
    await ok(s.teacherA.put(url, { spec: ready }));
    await ok(s.admin.post('/api/admin/students/move', { studentIds: [ada.id], toClassId: s.c3b.id }));
    // The old enrolment is kept as history, so only the "live class" rule can refuse.
    expect((env.db.$client.prepare('select count(*) as n from enrolments where student_id = ? and class_id = ?').get(ada.id, s.c3a.id) as { n: number }).n).toBe(1);
    env.db.$client.prepare("delete from audit_events where action = 'avatar.teacher_set'").run();
    expect((await s.teacherA.get(url)).status).toBe(403);
    expect((await s.teacherA.put(url, { spec: person })).status).toBe(403);
    expect(auditRows('avatar.teacher_set')).toEqual([]);
    expect((await ok(s.teacherB.get(url))).spec).toEqual(ready);
    await ok(s.teacherB.put(url, { spec: person }));
  });

  it("a deactivated student's avatar cannot be changed; the reset still works", async () => {
    await ok(s.teacherA.put(url, { spec: ready }));
    await ok(s.admin.post(`/api/admin/students/${ada.id}/deactivate`));
    const r = await s.teacherA.put(url, { spec: person });
    expect([r.status, r.body.error.details?.reason]).toEqual([409, 'STUDENT_DEACTIVATED']);
    expect(auditRows('avatar.teacher_set')).toHaveLength(1);
    expect(JSON.parse((env.db.$client.prepare('select avatar_json as a from students where id = ?').get(ada.id) as { a: string }).a)).toEqual(ready);
    await ok(s.teacherA.req('DELETE', url));
  });

  it('works while avatar changes are paused and while the My avatar tile is off; the student stays stopped', async () => {
    await ok(s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/avatar-settings`, { locked: true }));
    await ok(s.teacherA.put(url, { spec: person }));
    expect(await studentsAvatar()).toMatchObject({ locked: true, spec: person });
    expect((await adaPhone.put('/api/student/avatar', { spec: ready })).body.error.details.reason).toBe('AVATAR_LOCKED');
    await ok(s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/avatar-settings`, { locked: false }));

    const panelUrl = `/api/teacher/contexts/${s.ctxA.id}/student-page`;
    const settings = (await ok(s.teacherA.get(panelUrl))).settings;
    await ok(s.teacherA.put(panelUrl, { settings: { ...settings, full: { ...settings.full, on: { ...settings.full.on, avatar: false } } } }));
    expect((await adaPhone.put('/api/student/avatar', { spec: ready, subjectId: s.english.id })).body.error.details.reason).toBe('TILE_OFF');
    expect((await ok(s.teacherA.put(url, { spec: ready }))).spec).toEqual(ready);
  });

  it('an archived class or year is read-only (DAT-1)', async () => {
    await ok(s.admin.post(`/api/admin/classes/${s.c3a.id}/archive`));
    const cls = await s.teacherA.put(url, { spec: person });
    expect([cls.status, cls.body.error.details.reason]).toEqual([409, 'CLASS_ARCHIVED']);
    await ok(s.admin.post(`/api/admin/classes/${s.c3a.id}/unarchive`));
    await ok(s.admin.post(`/api/admin/years/${s.year.id}/archive`));
    const year = await s.teacherA.put(url, { spec: person });
    expect([year.status, year.body.error.details.reason]).toEqual([409, 'YEAR_ARCHIVED']);
    expect(auditRows('avatar.teacher_set')).toEqual([]);
  });

  it('a part that unlocks with an achievement is refused until this child has earned it', async () => {
    const starry = { ...person, bg: 'stars' as const };
    const refused = await s.teacherA.put(url, { spec: starry });
    expect(refused.status).toBe(403);
    expect(refused.body.error.details).toMatchObject({ reason: 'AVATAR_PART_LOCKED', parts: ['bg.stars'] });
    // Another child's achievement unlocks nothing for Ada.
    const bora = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Bora Kurgu' });
    const boraPhone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, bora.id));
    await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/achievements/start`, { mode: 'quiet' }));
    const work = { subjectId: s.english.id, kind: 'text', body: 'I read a short story about a fox.' };
    await ok(boraPhone.post('/api/student/evidence', work));
    expect((await s.teacherA.put(url, { spec: starry })).status).toBe(403);

    await ok(adaPhone.post('/api/student/evidence', work));
    // An achievement that unlocks no part is hers but is not sent to the editor.
    const defs = (await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/achievements`))).definitions as any[];
    await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/achievements/award`, { achievementId: defs.find((d) => d.key === 'teacher.sunshine')!.id, studentIds: [ada.id] }));
    expect((await studentsAvatar()).earned).toEqual(expect.arrayContaining(['evidence.first', 'teacher.sunshine']));
    expect((await ok(s.teacherA.get(url))).earned).toEqual(['evidence.first']);
    expect((await ok(s.teacherA.put(url, { spec: starry }))).spec).toEqual(starry);
  });

  it('a spec that is not in the catalogue is a 400; retired hair is stored as long hair', async () => {
    for (const spec of [{ ...person, hair: 'mohawk-xl' }, { ...person, svg: '<script>' }, { ...ready, family: 'robots', species: 'unicorn' }, null]) expect((await s.teacherA.put(url, { spec })).status, JSON.stringify(spec)).toBe(400);
    expect((await ok(s.teacherA.put(url, { spec: { ...person, hair: 'hijab' } }))).spec).toEqual(person);
  });

  it('is audited under the teacher with the previous and the new avatar, and sends no "avatar changed" notification', async () => {
    // A second teacher of the child has the category on (the one who acts is never told anyway).
    await ok(s.admin.post('/api/admin/teaching-contexts', { teacherId: s.mehmet.id, classId: s.c3a.id, subjectId: s.maths.id }));
    const cur = await ok(s.teacherB.get('/api/teacher/notification-settings'));
    await ok(s.teacherB.put('/api/teacher/notification-settings', { categories: { ...cur.categories, avatarChanged: true }, digest: cur.digest }));
    const count = () => (env.db.$client.prepare("select count(*) as n from notifications where category = 'avatarChanged'").get() as { n: number }).n;
    await ok(adaPhone.put('/api/student/avatar', { spec: ready }));
    expect(count()).toBeGreaterThan(0); // the switch is on: the student's own change is told
    env.db.$client.prepare('delete from notifications').run();
    await ok(s.teacherA.put(url, { spec: person }));
    expect(count()).toBe(0);
    const rows = auditRows('avatar.teacher_set');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor_type: 'user', actor_id: s.ayse.id, entity: 'student', entity_id: ada.id });
    expect(JSON.parse(rows[0]!.before_json!)).toEqual({ spec: ready });
    expect(JSON.parse(rows[0]!.after_json!)).toEqual({ spec: person });
    expect(auditRows('avatar.set')).toHaveLength(1);
  });

  it('an approved own picture stays in use: the editor is told and the avatar is kept for later', async () => {
    await ok(s.admin.put('/api/admin/module-policies/media.avatarPictures', { availability: 'enabled' }));
    await ok(s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/avatar-settings`, { uploads: true }));
    const m = multipart(await sharp({ create: { width: 300, height: 300, channels: 3, background: '#3a7bd5' } }).png().toBuffer(), 'drawing.png', 'image/png');
    await ok(adaPhone.req('POST', '/api/student/avatar-picture', m.body, m.headers));
    expect((await ok(s.teacherA.get(url))).pictureInUse).toBe(false); // waiting, not in use
    const id = (await ok(s.teacherA.get('/api/teacher/avatar-pictures'))).toCheck[0].id;
    await ok(s.teacherA.post(`/api/teacher/avatar-pictures/${id}/approve`, { confirm: true }));
    expect(await ok(s.teacherA.put(url, { spec: person }))).toMatchObject({ pictureInUse: true, spec: person });
    const seen = (await ok(s.teacherA.get('/api/classroom/avatars'))).students.find((x: any) => x.id === ada.id);
    expect(seen.pictureUrl).toContain(id);
    expect(seen.spec).toEqual(person);
    expect((await studentsAvatar()).picture.approvedUrl).toContain(id);
  });
});
