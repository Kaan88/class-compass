/**
 * S48 (D-284, D-285): a goal's "by when" day (GOL-2, GOL-3). The child sets or takes away the day of
 * their own open goal, from today to a year ahead; a teacher's goal keeps the teacher's day. The
 * teacher gets one `goalDueSoon` notice per goal and day from three days before it (the notifications
 * tick). Today in the test clock is Monday 2026-11-09 (Istanbul). Fictional data only.
 */
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addDaysIso, addMonthIso, byWhenMark, daysUntil } from '../../src/shared/byWhen.ts';
import { goals } from '../../src/server/db/schema.ts';
import { runNotificationTick } from '../../src/server/modules/notifications/digest.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';
import { linkUrl, openLink } from '../student-helpers.ts';

const READING = '00000000-0000-7000-8000-00000000c001';
const TODAY = '2026-11-09';
const DAY = 24 * 3600_000;
const reason = (r: { body: any }) => r.body?.error?.details?.reason;

let env: TestEnv;
let s: School;
let ada: { id: string };
let adaPhone: Client;
beforeEach(async () => {
  env = await makeEnv();
  s = await buildSchool(env);
  ada = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Ada Kurgu' });
  adaPhone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, ada.id));
});
afterEach(async () => env.app.close());

const ownGoal = () => ok(adaPhone.post('/api/student/goals', { subjectId: s.english.id, categoryId: READING, text: 'I will read one book every week.' }));
const setDay = (goalId: string, reviewOn: string | null) => adaPhone.patch(`/api/student/goals/${goalId}`, { reviewOn });
const items = async () => ((await ok(s.teacherA.get('/api/teacher/notifications'))).items as Array<{ category: string; goalId: string | null; dueOn: string | null; snippet: string | null }>).filter((i) => i.category === 'goalDueSoon');

describe('the shared day helpers (D-284, D-285)', () => {
  it('count calendar days, add a month and mark soon and today', () => {
    expect(addDaysIso('2026-12-30', 3)).toBe('2027-01-02');
    expect(addMonthIso('2026-01-31')).toBe('2026-02-28');
    expect(addMonthIso('2026-12-15')).toBe('2027-01-15');
    expect(daysUntil('2026-11-09', '2026-11-12')).toBe(3);
    expect(byWhenMark('2026-11-09', '2026-11-09')).toBe('today');
    expect(byWhenMark('2026-11-12', '2026-11-09')).toBe('soon');
    expect(byWhenMark('2026-11-13', '2026-11-09')).toBeNull();
    expect(byWhenMark('2026-11-08', '2026-11-09')).toBeNull();
    expect(byWhenMark(null, '2026-11-09')).toBeNull();
  });
});

describe('the child sets the day of their own open goal (S48, D-284)', () => {
  it('today to a year ahead; null takes it away; the page shows it', async () => {
    const goal = await ownGoal();
    expect((await ok(setDay(goal.id, addDaysIso(TODAY, 7)))).reviewOn).toBe('2026-11-16');
    expect((await ok(setDay(goal.id, TODAY))).reviewOn).toBe(TODAY);
    expect((await ok(setDay(goal.id, addDaysIso(TODAY, 366)))).reviewOn).toBe('2027-11-10');
    const page = await ok(adaPhone.get('/api/student/page'));
    const section = page.subjects.find((x: { subjectId: string }) => x.subjectId === s.english.id).sections.find((x: { key: string }) => x.key === 'goals');
    expect(section.data.goals.find((g: { id: string }) => g.id === goal.id).reviewOn).toBe('2027-11-10');
    expect((await ok(setDay(goal.id, null))).reviewOn).toBeNull();
    // The teacher sees the child's day (and the audit keeps before and after).
    await ok(setDay(goal.id, '2026-11-20'));
    const t = await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/students/${ada.id}/goals`));
    expect(t.goals.find((g: { id: string }) => g.id === goal.id).reviewOn).toBe('2026-11-20');
    const audit = env.db.$client.prepare("select before_json b, after_json a from audit_events where action = 'goal.update' and entity_id = ? order by rowid desc limit 1").get(goal.id) as { b: string; a: string };
    expect(JSON.parse(audit.b)).toMatchObject({ reviewOn: null });
    expect(JSON.parse(audit.a)).toMatchObject({ reviewOn: '2026-11-20' });
  });

  it('refuses a past day, a day more than a year ahead, a goal that is not open, a teacher goal and another child goal', async () => {
    const goal = await ownGoal();
    const past = await setDay(goal.id, '2026-11-08');
    expect(past.status).toBe(400);
    expect(reason(past)).toBe('DATE_IN_PAST');
    expect(reason(await setDay(goal.id, addDaysIso(TODAY, 367)))).toBe('DATE_TOO_FAR');
    expect((await setDay(goal.id, '2026-13-40')).status).toBe(400);
    await ok(adaPhone.patch(`/api/student/goals/${goal.id}`, { status: 'achieved' }));
    expect(reason(await setDay(goal.id, '2026-11-20'))).toBe('GOAL_NOT_OPEN');
    // Reopening it and setting its day in one request is fine (S49); closing it with a day is not.
    expect((await ok(adaPhone.patch(`/api/student/goals/${goal.id}`, { status: 'active', reviewOn: '2026-11-20' }))).reviewOn).toBe('2026-11-20');
    expect(reason(await adaPhone.patch(`/api/student/goals/${goal.id}`, { status: 'achieved', reviewOn: '2026-11-21' }))).toBe('GOAL_NOT_OPEN');
    await ok(adaPhone.patch(`/api/student/goals/${goal.id}`, { status: 'achieved' }));
    // A teacher's goal keeps the teacher's day.
    const teacherGoal = await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/students/${ada.id}/goals`, { categoryId: READING, text: 'Read aloud for five minutes.', reviewOn: '2026-11-30' }));
    const refused = await setDay(teacherGoal.id, '2026-11-20');
    expect(refused.status).toBe(403);
    expect(reason(refused)).toBe('NOT_YOUR_CONTRIBUTION');
    // Another child's goal is not found.
    const bora = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Bora Kurgu' });
    const boraPhone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, bora.id));
    const open = await ownGoal();
    expect((await boraPhone.patch(`/api/student/goals/${open.id}`, { reviewOn: '2026-11-20' })).status).toBe(404);
    expect(env.db.select().from(goals).where(eq(goals.id, open.id)).get()!.reviewOn).toBeNull();
  });
});

describe('the teacher is reminded three days before the day (S48, D-285)', () => {
  it('once per goal and day, from three days before; a later day opens a new window', async () => {
    const goal = await ownGoal();
    await ok(setDay(goal.id, addDaysIso(TODAY, 5)));
    await runNotificationTick(env.deps);
    expect(await items()).toEqual([]);
    env.clock.advance(2 * DAY);
    await s.teacherA.login('ayse.teacher');
    await runNotificationTick(env.deps);
    await runNotificationTick(env.deps);
    const got = await items();
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ goalId: goal.id, dueOn: '2026-11-14', snippet: 'I will read one book every week.' });
    // Rows hold ids only.
    expect(JSON.stringify(env.db.$client.prepare("select * from notifications where category = 'goalDueSoon'").all())).not.toContain('one book');
    // The child moves the day two weeks later: a new window, a new notice when it comes.
    adaPhone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, ada.id));
    await ok(setDay(goal.id, '2026-11-28'));
    await runNotificationTick(env.deps);
    expect(env.db.$client.prepare("select count(*) n from notifications where category = 'goalDueSoon'").get()).toEqual({ n: 1 });
    env.clock.advance(14 * DAY);
    await s.teacherA.login('ayse.teacher');
    await runNotificationTick(env.deps);
    await runNotificationTick(env.deps);
    // The unread line is renewed (D-155): new again, counted twice, with the new day; no third time.
    const renewed = (await ok(s.teacherA.get('/api/teacher/notifications'))).items.filter((i: { category: string }) => i.category === 'goalDueSoon');
    expect(renewed).toMatchObject([{ goalId: goal.id, dueOn: '2026-11-28', count: 2, read: false }]);
    // Read, then a later day again: a new line.
    await ok(s.teacherA.post('/api/teacher/notifications/read', { all: true }));
    await ok(setDay(goal.id, '2026-12-12'));
    env.clock.advance(14 * DAY);
    await s.teacherA.login('ayse.teacher');
    await runNotificationTick(env.deps);
    expect(env.db.$client.prepare("select count(*) n from notifications where category = 'goalDueSoon'").get()).toEqual({ n: 2 });
  });

  it('a goal set inside the window is reminded at the next tick; achieved, hidden and switched-off goals are not', async () => {
    const soon = await ownGoal();
    await ok(setDay(soon.id, addDaysIso(TODAY, 1)));
    const done = await ownGoal();
    await ok(setDay(done.id, addDaysIso(TODAY, 2)));
    await ok(adaPhone.patch(`/api/student/goals/${done.id}`, { status: 'achieved' }));
    const hidden = await ownGoal();
    await ok(setDay(hidden.id, TODAY));
    env.db.update(goals).set({ hiddenAt: env.clock.now() }).where(eq(goals.id, hidden.id)).run();
    await runNotificationTick(env.deps);
    expect((await items()).map((i) => i.goalId)).toEqual([soon.id]);
  });

  it('follows the teacher switch of the category', async () => {
    const cur = await ok(s.teacherA.get('/api/teacher/notification-settings'));
    await ok(s.teacherA.put('/api/teacher/notification-settings', { categories: { ...cur.categories, goalDueSoon: false }, digest: cur.digest }));
    const goal = await ownGoal();
    await ok(setDay(goal.id, addDaysIso(TODAY, 2)));
    await runNotificationTick(env.deps);
    expect(await items()).toEqual([]);
  });
});

describe('a corrected built-in preset reaches schools that started before the correction (S49, D-300)', () => {
  const GRAMMAR_PRESET = '00000000-0000-7000-8000-00000000d031';
  const OLD = '"is" ve "are"yı doğru kullanacağım.';
  const NEW = '"is" ve "are" sözcüklerini doğru kullanacağım.';
  it('the preset and the goals made from it get the new Turkish words; a changed text is left alone; a second run changes nothing', async () => {
    const { ensureGoalDefaults } = await import('../../src/server/modules/goals/library.ts');
    const goal = await ok(adaPhone.post('/api/student/goals', { subjectId: s.english.id, presetId: GRAMMAR_PRESET }));
    const other = await ok(adaPhone.post('/api/student/goals', { subjectId: s.english.id, presetId: GRAMMAR_PRESET }));
    // As a school that started before the correction: the old words in the preset and in both goals' snapshots, one changed by hand.
    const db = env.db.$client;
    db.prepare("update goal_presets set text = json_set(text, '$.tr', ?) where id = ?").run(OLD, GRAMMAR_PRESET);
    db.prepare("update goals set label_snapshot = json_set(label_snapshot, '$.preset.tr', ?) where id in (?, ?)").run(OLD, goal.id, other.id);
    db.prepare("update goals set label_snapshot = json_set(label_snapshot, '$.preset.tr', ?) where id = ?").run('Kendi sözlerim.', other.id);
    ensureGoalDefaults(env.db, env.clock.now());
    const presetTr = (db.prepare("select json_extract(text, '$.tr') t from goal_presets where id = ?").get(GRAMMAR_PRESET) as { t: string }).t;
    const snap = (id: string) => (db.prepare("select json_extract(label_snapshot, '$.preset.tr') t, json_extract(label_snapshot, '$.preset.en') e from goals where id = ?").get(id) as { t: string; e: string });
    expect(presetTr).toBe(NEW);
    expect(snap(goal.id)).toEqual({ t: NEW, e: 'I will use "is" and "are" correctly.' });
    expect(snap(other.id).t).toBe('Kendi sözlerim.');
    ensureGoalDefaults(env.db, env.clock.now());
    expect(snap(goal.id).t).toBe(NEW);
  });
});
