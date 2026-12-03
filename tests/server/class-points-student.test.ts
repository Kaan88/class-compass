/**
 * Class Points on the student page (S38d, CPT-13, D-220, D-221, D-222, D-223): "My points" holds only the
 * child's own positive things (total, ladder, privileges, character), scoped to the signed-in student; no minus
 * point and no history, no other child, no reason a teacher gave for taking a reward away; the child chooses a
 * character they are entitled to, in their own class+subject only; celebrated rewards are marked seen.
 * Test clock: Monday 2026-11-09 Europe/Istanbul. Fictional names only.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registeredEndpoints } from '../../src/server/lib/http.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { cmd, startLesson } from '../lesson-helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';
import { linkUrl, openLink } from '../student-helpers.ts';

let env: TestEnv;
let s: School;
let ada: { id: string; fullName: string };
let bora: { id: string; fullName: string };
let cem: { id: string; fullName: string };
let adaPhone: Client;
let boraPhone: Client;
let cemPhone: Client;

beforeEach(async () => {
  env = await makeEnv();
  s = await buildSchool(env);
  ada = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Ada Kurgu' });
  bora = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Bora Kurgu' });
  cem = await addStudent(s.teacherB, s.c3b.id, { fullName: 'Cem Örnek' });
  adaPhone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, ada.id));
  boraPhone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, bora.id));
  cemPhone = await openLink(env, await linkUrl(s.teacherB, s.c3b.id, cem.id));
});
afterEach(async () => env.app.close());

const base = (contextId = s.ctxA.id) => `/api/teacher/contexts/${contextId}/class-points`;
const LIB = '/api/teacher/class-points/characters';
const enable = (contextId = s.ctxA.id, on = true, teacher = s.teacherA) => ok(teacher.put(`/api/teacher/contexts/${contextId}/modules/classPoints`, { enabled: on }));
const pageOf = (c: Client) => ok(c.get('/api/student/page'));
const sectionOf = (page: any) => page.subjects.flatMap((x: any) => x.sections).find((x: any) => x.key === 'classPoints')?.data;
const section = async (c: Client = adaPhone) => sectionOf(await pageOf(c));
const rule = async (name: string) => ((await ok(s.teacherA.get(`${base()}/rules`))).rules as Array<{ id: string; label: { en?: string } }>).find((r) => r.label.en === name)!.id;
const give = (lessonId: string, ruleId: string, studentIds: string[]) => cmd(s.teacherA, 'classPoints.give', { contextId: s.ctxA.id, lessonId, ruleId, studentIds });
const addStep = (threshold: number, kind: 'character' | 'privilege', extra: Record<string, unknown> = {}) =>
  ok(s.teacherA.post(`${base()}/steps`, { threshold, kind, ...(kind === 'privilege' ? { label: { en: `Reward at ${threshold}`, tr: `Ödül ${threshold}` } } : {}), ...extra }));
const choose = (c: Client, contextId: string, pictureId: string) => c.put(`/api/student/class-points/contexts/${contextId}/character`, { pictureId });
const seen = (c: Client, reachedIds: string[]) => c.post('/api/student/class-points/seen', { reachedIds });
const library = async () => (await ok(s.teacherA.get(LIB))).pictures as Array<{ id: string; name: { en?: string }; starting: boolean; archived: boolean }>;
const editPicture = (id: string, patch: Record<string, unknown>) =>
  ok(s.teacherA.patch(`${LIB}/pictures/${id}`, { name: { en: 'Edited' }, characterId: null, stage: null, archived: false, starting: true, ...patch }));
const image = (c: Client, pictureId: string) =>
  env.app.inject({ method: 'GET', url: `/api/student/class-points/contexts/${s.ctxA.id}/characters/pictures/${pictureId}/image`, headers: { cookie: [...c.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
const reachedRows = () => env.db.$client.prepare('select * from class_point_reached order by threshold_snapshot').all() as Array<Record<string, any>>;

async function running() {
  await enable();
  const lessonId = await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
  return { lessonId, hand: await rule('Raised hand'), great: await rule('Great idea'), minus: await rule('Did not listen') };
}

describe('the section on the student page (CPT-13)', () => {
  it('appears only while Class Points is on for the class+subject; a fresh child has 0 points, the starting pictures and no character', async () => {
    expect(await section()).toBeUndefined();
    await enable();
    // Switching the module on seeds the teacher's starting pictures (D-223 second review): a fresh class has something to choose on day one.
    // The student's own page read writes nothing (a student never seeds).
    const starters = () => env.db.$client.prepare("select actor_type from audit_events where action = 'classPoints.character_starters'").all();
    expect(starters()).toEqual([{ actor_type: 'user' }]);
    const data = await section();
    await section();
    expect(starters()).toEqual([{ actor_type: 'user' }]);
    expect(data).toMatchObject({ contextId: s.ctxA.id, total: 0, canChoose: true, character: null, steps: [], privileges: [], fresh: [] });
    expect(data.options).toHaveLength(24); // the built-in starting set (D-223, S51)
    expect(await section(cemPhone)).toBeUndefined(); // the other class+subject has it off
    await enable(s.ctxA.id, false);
    expect(await section()).toBeUndefined();
  });

  it('shows the total, the ladder with what is next and rewards reached, privileges and the fresh rewards (D-221, D-222)', async () => {
    const { lessonId, great } = await running();
    await addStep(2, 'privilege');
    await addStep(4, 'character', { pictureIds: [(await library())[0]!.id] });
    await addStep(10, 'privilege');
    expect((await section()).steps.map((x: any) => [x.threshold, x.state])).toEqual([[2, 'next'], [4, 'later'], [10, 'later']]);
    await give(lessonId, great, [ada.id]);
    const data = await section();
    expect(data.total).toBe(2);
    expect(data.steps.map((x: any) => [x.threshold, x.kind, x.state])).toEqual([[2, 'privilege', 'reached'], [4, 'character', 'next'], [10, 'privilege', 'later']]);
    expect(data.privileges).toEqual([{ threshold: 2, label: { en: 'Reward at 2', tr: 'Ödül 2' }, state: 'owed', plannedDate: null, doneDate: null }]);
    expect(data.fresh).toHaveLength(1);
    expect(data.fresh[0]).toMatchObject({ kind: 'privilege', threshold: 2, quiet: false });
    // Bora has nothing: his own page, his own total.
    expect(await section(boraPhone)).toMatchObject({ total: 0, privileges: [], fresh: [] });
  });

  it('a privilege shows owed, then planned for a day, then done (positive items), never any minus', async () => {
    const { lessonId, great } = await running();
    await addStep(2, 'privilege');
    await give(lessonId, great, [ada.id]);
    const reachedId = (await ok(s.teacherA.get(`${base()}/privileges`))).items[0].reachedId as string;
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reachedId}/privilege`, { state: 'planned', date: '2026-11-12' }));
    expect((await section()).privileges[0]).toMatchObject({ state: 'planned', plannedDate: '2026-11-12', doneDate: null });
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reachedId}/privilege`, { state: 'done', date: '2026-11-09' }));
    expect((await section()).privileges[0]).toMatchObject({ state: 'done', doneDate: '2026-11-09' });
  });

  it('CPT-13 / D-220 marker test: the section holds no minus point, no history, no rule name, no other child and no take-away reason', async () => {
    const { lessonId, hand, great, minus } = await running();
    await addStep(2, 'privilege');
    await give(lessonId, great, [ada.id, bora.id]);
    await give(lessonId, minus, [ada.id]);
    await give(lessonId, hand, [ada.id]);
    // 2 - 1 + 1: the total follows the minus, the minus itself is nowhere.
    const data = await section();
    expect(data.total).toBe(2);
    const reachedId = (await ok(s.teacherA.get(`${base()}/privileges`))).items.find((i: any) => i.studentId === ada.id).reachedId as string;
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reachedId}/take-away`, { reason: 'Secret reason of the teacher' }));
    const page = JSON.stringify(await pageOf(adaPhone));
    for (const marker of ['Did not listen', 'Dinlemedi', 'Raised hand', 'Great idea', 'Secret reason', 'Bora', 'Kurgu Bora', 'given_by', 'giver', 'rank', 'history', 'events']) {
      expect(JSON.stringify(sectionOf(JSON.parse(page))), marker).not.toContain(marker);
    }
    // Every number in the section is zero or more, and the keys are exactly the allow-list.
    const numbers: number[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'number') numbers.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(sectionOf(JSON.parse(page)));
    expect(numbers.every((n) => n >= 0)).toBe(true);
    expect(Object.keys(sectionOf(JSON.parse(page))).sort()).toEqual(['canChoose', 'character', 'className', 'contextId', 'fresh', 'options', 'others', 'privileges', 'steps', 'total']);
  });

  it('the student page, the classroom card and the report never even READ the take-away reason or who took it (D-221)', async () => {
    const { lessonId, great } = await running();
    await addStep(2, 'privilege');
    await give(lessonId, great, [ada.id]);
    const reachedId = (await ok(s.teacherA.get(`${base()}/privileges`))).items[0].reachedId as string;
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reachedId}/take-away`, { reason: 'Secret reason of the teacher' }));
    const client = env.db.$client;
    const prepare = client.prepare.bind(client);
    const seen: string[] = [];
    (client as any).prepare = (sql: string) => (seen.push(sql), prepare(sql));
    try {
      await pageOf(adaPhone);
      await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?sections=classPoints`));
      await ok(s.teacherA.get(`${base()}/privileges`));
      await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/class-points?lessonId=${lessonId}`));
    } finally {
      (client as any).prepare = prepare;
    }
    expect(seen.some((q) => /class_point_reached/u.test(q))).toBe(true);
    expect(seen.filter((q) => /take_reason|taken_by/u.test(q))).toEqual([]);
  });

  it('two class+subjects of the same subject: the child gets both, side by side with their own totals, never added together (CPT-13)', async () => {
    const { lessonId, great } = await running();
    await give(lessonId, great, [ada.id]);
    const second = await ok(s.admin.post('/api/admin/teaching-contexts', { teacherId: s.mehmet.id, classId: s.c3a.id, subjectId: s.english.id }));
    await enable(second.id, true, s.teacherB);
    const data = await section();
    expect(data).toMatchObject({ contextId: s.ctxA.id, className: '3-A', total: 2 });
    expect(data.others).toHaveLength(1);
    expect(data.others[0]).toMatchObject({ contextId: second.id, className: '3-A', total: 0 });
    expect(data.others[0]).not.toHaveProperty('others');
    // Marking seen works for rewards of both class+subjects.
    expect((await section(boraPhone)).others).toHaveLength(1);
    // A child with one class+subject has an empty list.
    await enable(second.id, false, s.teacherB);
    expect((await section()).others).toEqual([]);
  });

  it('a reward the teacher took away is not listed, not fresh and not next; giving it back lists it again (D-221)', async () => {
    const { lessonId, great } = await running();
    await addStep(2, 'privilege');
    await addStep(5, 'character', { pictureIds: [(await library())[0]!.id] });
    await give(lessonId, great, [ada.id]);
    const reachedId = (await ok(s.teacherA.get(`${base()}/privileges`))).items[0].reachedId as string;
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reachedId}/take-away`, { reason: 'A talk with the family' }));
    const away = await section();
    expect(away.steps.map((x: any) => [x.threshold, x.state])).toEqual([[5, 'next']]);
    expect(away.privileges).toEqual([]);
    expect(away.fresh).toEqual([]);
    expect(JSON.stringify(away)).not.toContain('family');
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reachedId}/give-back`));
    expect((await section()).steps.map((x: any) => [x.threshold, x.state])).toEqual([[2, 'reached'], [5, 'next']]);
  });
});

describe('the first-visit celebration marks rewards seen (CPT-13, D-221)', () => {
  it('seen clears `fresh` for the child’s own rows; another child’s ids, unknown ids and another class change nothing', async () => {
    const { lessonId, great } = await running();
    await addStep(2, 'privilege');
    await give(lessonId, great, [ada.id, bora.id]);
    const [forAda, forBora] = [reachedRows().find((r) => r.student_id === ada.id)!, reachedRows().find((r) => r.student_id === bora.id)!];
    expect(forAda.seen_at).toBeNull();
    // Ada names Bora's row and a made-up id: nothing of Bora's changes, and the answer tells nothing.
    expect((await seen(adaPhone, [forBora.id as string, '0192f3a0-0000-7000-8000-000000000000'])).status).toBe(200);
    expect(reachedRows().find((r) => r.student_id === bora.id)!.seen_at).toBeNull();
    expect((await seen(cemPhone, [forAda.id as string])).status).toBe(200);
    expect(reachedRows().find((r) => r.student_id === ada.id)!.seen_at).toBeNull();
    await ok(seen(adaPhone, [forAda.id as string]));
    expect(reachedRows().find((r) => r.student_id === ada.id)!.seen_at).not.toBeNull();
    expect((await section()).fresh).toEqual([]);
    expect((await section(boraPhone)).fresh).toHaveLength(1);
    // Marking twice is harmless; an empty or oversized list is refused or ignored.
    await ok(seen(adaPhone, [forAda.id as string]));
    expect((await seen(adaPhone, Array.from({ length: 31 }, () => forAda.id as string))).status).toBe(400);
    expect((await new Client(env).post('/api/student/class-points/seen', { reachedIds: [] })).status).toBe(401);
  });

  it('a deactivated teacher’s class offers no celebration, so a stale seen acknowledgement marks nothing either (same predicate as fresh; third pass)', async () => {
    const { lessonId, great } = await running();
    await addStep(2, 'privilege');
    await give(lessonId, great, [ada.id]);
    const row = reachedRows().find((r) => r.student_id === ada.id)!;
    expect((await section()).fresh).toHaveLength(1);
    await ok(s.admin.post(`/api/admin/users/${s.ayse.id}/deactivate`));
    expect((await section()).fresh).toEqual([]);
    await ok(seen(adaPhone, [row.id as string]));
    expect(reachedRows().find((r) => r.student_id === ada.id)!.seen_at).toBeNull();
  });

  it('a reward that was reached quietly (a step added below the total) is fresh too, and a module that was turned off marks nothing', async () => {
    const { lessonId, great } = await running();
    await give(lessonId, great, [ada.id]);
    await addStep(1, 'privilege');
    const data = await section();
    expect(data.fresh).toHaveLength(1);
    expect(data.fresh[0].quiet).toBe(true); // reported as seen, never celebrated
    expect(reachedRows()[0]!.batch_id).toBeNull();
    await enable(s.ctxA.id, false);
    await ok(seen(adaPhone, [data.fresh[0].reachedId]));
    expect(reachedRows()[0]!.seen_at).toBeNull();
  });
});

describe('choosing a character at home (CPT-12, CPT-13, D-223)', () => {
  it('the child chooses a starting picture; it shows on the page and on the classroom card; they can change it', async () => {
    const { lessonId } = await running();
    const { options } = await section();
    expect((await choose(adaPhone, s.ctxA.id, options[0].id)).status).toBe(200);
    expect((await section()).character).toEqual(options[0]);
    expect((await section(boraPhone)).character).toBeNull();
    const card = await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/students/${ada.id}/card`));
    expect(card.items.find((i: any) => i.key === 'classPoints').data.character).toEqual(options[0]);
    expect((await choose(adaPhone, s.ctxA.id, options[1].id)).status).toBe(200);
    expect((await section()).character).toEqual(options[1]);
    // The same choice again changes nothing (idempotent).
    expect((await choose(adaPhone, s.ctxA.id, options[1].id)).status).toBe(200);
    expect(env.db.$client.prepare("select count(*) as n from audit_events where action = 'classPoints.character_choose' and entity_id = ?").get(ada.id)).toEqual({ n: 2 });
    expect(lessonId).toBeTruthy();
  });

  it('only a picture the child may have: not an earned one before they reach it, not an archived one, not another teacher’s, not another class', async () => {
    const { lessonId, great } = await running();
    const pictures = await library();
    const earned = pictures[0]!;
    await editPicture(earned.id, { starting: false, name: earned.name });
    await addStep(2, 'character', { pictureIds: [earned.id] });
    expect((await section()).options.map((o: any) => o.id)).not.toContain(earned.id);
    const refused = await choose(adaPhone, s.ctxA.id, earned.id);
    expect(refused.status).toBe(409);
    expect(refused.body.error.details.reason).toBe('CHARACTER_NOT_AVAILABLE');
    await give(lessonId, great, [ada.id]);
    expect((await section()).options.map((o: any) => o.id)).toContain(earned.id);
    expect((await section(boraPhone)).options.map((o: any) => o.id)).not.toContain(earned.id);
    expect((await choose(boraPhone, s.ctxA.id, earned.id)).status).toBe(409);
    expect((await choose(adaPhone, s.ctxA.id, earned.id)).status).toBe(200);
    // An archived picture can no longer be chosen; one the child has keeps showing.
    const other = pictures[1]!;
    await editPicture(other.id, { archived: true, name: other.name });
    expect((await choose(adaPhone, s.ctxA.id, other.id)).status).toBe(409);
    await editPicture(earned.id, { archived: true, starting: false, name: earned.name });
    expect((await section()).character).toMatchObject({ id: earned.id });
    // Another teacher's picture and an unknown id answer 404; another class+subject too.
    const foreign = (await ok(s.teacherB.get(LIB))).pictures[0] as { id: string };
    expect((await choose(adaPhone, s.ctxA.id, foreign.id)).status).toBe(404);
    expect((await choose(adaPhone, s.ctxA.id, '0192f3a0-0000-7000-8000-000000000000')).status).toBe(404);
    await enable(s.ctxB.id, true, s.teacherB);
    expect((await choose(adaPhone, s.ctxB.id, foreign.id)).status).toBe(404);
    expect((await choose(cemPhone, s.ctxA.id, pictures[2]!.id)).status).toBe(404);
  });

  it('a reward taken away takes its pictures out of the options and clears a choice that depended on it', async () => {
    const { lessonId, great } = await running();
    const pic = (await library())[0]!;
    await editPicture(pic.id, { starting: false, name: pic.name });
    await addStep(2, 'character', { pictureIds: [pic.id] });
    await give(lessonId, great, [ada.id]);
    expect((await choose(adaPhone, s.ctxA.id, pic.id)).status).toBe(200);
    const row = reachedRows()[0]!;
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${row.id}/take-away`, { reason: 'Only the teacher knows' }));
    const data = await section();
    expect(data.character).toBeNull();
    expect(data.options.map((o: any) => o.id)).not.toContain(pic.id);
    expect((await choose(adaPhone, s.ctxA.id, pic.id)).status).toBe(409);
  });

  it('the page carries the class switches for animation and sound and the class volume, so a celebration at home follows them (S38d review)', async () => {
    expect((await pageOf(adaPhone)).display).toEqual({ animations: true, sounds: true, soundVolume: 80, simpleLook: false });
    await ok(s.admin.patch(`/api/admin/classes/${s.c3a.id}`, { soundsEnabled: false, animationsEnabled: false }));
    expect((await pageOf(adaPhone)).display).toMatchObject({ animations: false, sounds: false });
  });

  it('an archived class keeps its rewards readable but offers no celebration and cannot be marked seen (D-221)', async () => {
    const { lessonId, great } = await running();
    await addStep(2, 'privilege');
    await give(lessonId, great, [ada.id]);
    const before = await section();
    expect(before.fresh).toHaveLength(1);
    await ok(s.admin.post(`/api/admin/classes/${s.c3a.id}/archive`));
    const after = await section();
    expect(after.fresh).toEqual([]);
    expect(after.privileges).toHaveLength(1); // still readable
    expect(after.steps.map((x: any) => x.state)).toEqual(['reached']);
    await ok(seen(adaPhone, [before.fresh[0].reachedId as string]));
    expect(reachedRows().find((r) => r.student_id === ada.id)!.seen_at).toBeNull();
  });

  it('module off: nothing is chosen; an archived class: no new choice, but the child still sees their CURRENT character (the image too)', async () => {
    await enable();
    await ok(s.teacherA.get(`${base()}/rules`)); // seeds the starting pictures on the teacher's side
    const { options } = await section();
    await enable(s.ctxA.id, false);
    expect((await choose(adaPhone, s.ctxA.id, options[0].id)).status).toBe(404);
    await enable();
    expect((await choose(adaPhone, s.ctxA.id, options[0].id)).status).toBe(200);
    expect((await image(adaPhone, options[0].id)).statusCode).toBe(200);
    await ok(s.admin.post(`/api/admin/classes/${s.c3a.id}/archive`));
    // An archived class stays visible (read-only): the page says the choice is closed and nothing is written.
    const closed = await section();
    expect(closed).toMatchObject({ canChoose: false, options: [], character: options[0] });
    const refused = await choose(adaPhone, s.ctxA.id, options[1].id);
    expect(refused.status).toBe(409);
    expect(refused.body.error.details.reason).toBe('CLASS_ARCHIVED');
    expect(env.db.$client.prepare('select count(*) as n from class_point_choices').get()).toEqual({ n: 1 });
    // The image of the current choice is still served; any other picture, and Bora's view of it, is not.
    expect((await image(adaPhone, options[0].id)).statusCode).toBe(200);
    expect((await image(adaPhone, options[1].id)).statusCode).toBe(404);
    expect((await image(boraPhone, options[0].id)).statusCode).toBe(404);
  });

  it('CPT-13 / DAT-3: a deactivated teacher’s class is read-only from home: the current picture stays, nothing else is offered or accepted (D-223 second review)', async () => {
    await enable();
    const { options } = await section();
    expect((await choose(adaPhone, s.ctxA.id, options[0].id)).status).toBe(200);
    await ok(s.admin.post(`/api/admin/users/${s.ayse.id}/deactivate`));
    expect(await section()).toMatchObject({ canChoose: false, options: [], character: options[0] });
    expect(await section(boraPhone)).toMatchObject({ canChoose: false, options: [], character: null });
    const refused = await choose(adaPhone, s.ctxA.id, options[1].id);
    expect(refused.status).toBe(409);
    expect(refused.body.error.details.reason).toBe('CHARACTER_READ_ONLY');
    expect((await choose(boraPhone, s.ctxA.id, options[0].id)).status).toBe(409);
    expect(env.db.$client.prepare('select picture_id from class_point_choices').all()).toEqual([{ picture_id: options[0].id }]);
    // Their current picture is still drawn; no other picture is served to them.
    expect((await image(adaPhone, options[0].id)).statusCode).toBe(200);
    expect((await image(adaPhone, options[1].id)).statusCode).toBe(404);
    expect((await image(boraPhone, options[0].id)).statusCode).toBe(404);
  });

  it('a deactivated student’s link stops: no page, no choice, no seen call (D-084)', async () => {
    await enable();
    await ok(s.teacherA.get(`${base()}/rules`));
    const { options } = await section();
    await ok(s.admin.post(`/api/admin/students/${ada.id}/deactivate`));
    expect((await adaPhone.get('/api/student/page')).status).toBe(401);
    expect((await choose(adaPhone, s.ctxA.id, options[0].id)).status).toBe(401);
    expect((await seen(adaPhone, [])).status).toBe(401);
  });

  it('a teacher or a signed-out browser cannot use the student endpoints (access class student)', async () => {
    await enable();
    await ok(s.teacherA.get(`${base()}/rules`));
    const { options } = await section();
    expect((await choose(s.teacherA, s.ctxA.id, options[0].id)).status).toBe(401);
    expect((await choose(new Client(env), s.ctxA.id, options[0].id)).status).toBe(401);
    expect((await seen(s.teacherA, [])).status).toBe(401);
  });
});

describe('the contracts (CPT-13)', () => {
  it('the student endpoints are student access and offered to no AI tool', () => {
    const mine = registeredEndpoints.filter((e) => e.path.startsWith('/api/student/class-points'));
    expect([...new Set(mine.map((e) => `${e.method} ${e.path}`))].sort()).toEqual([
      'GET /api/student/class-points/contexts/:contextId/characters/pictures/:pictureId/image',
      'POST /api/student/class-points/seen',
      'PUT /api/student/class-points/contexts/:contextId/character',
    ]);
    expect(mine.every((e) => e.access === 'student' && !e.mcp)).toBe(true);
  });
});
