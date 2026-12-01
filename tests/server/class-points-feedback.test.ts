/**
 * Class Points feedback round 1 (S45), item 8: what the owner answered on 2026-12-01 (D-237).
 * - A give that puts children on the privileges' owed list tells the teacher of the class+subject: ONE line
 *   for the give, naming the children when it is read (ids only in the row).
 * - A give that earns several children an achievement is ONE line too, instead of one per child; a single
 *   child keeps the line of her own.
 * Test clock: Monday 2026-11-09 Europe/Istanbul. Fictional names only.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CATEGORY_MODULE, DEFAULT_ON, groupOf, isGiveEntity } from '../../src/shared/notifications.ts';
import { en, tr } from '../messages.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { cmd, startLesson } from '../lesson-helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';

let env: TestEnv;
let s: School;
let ada: string;
let bora: string;
let cem: string;

beforeEach(async () => {
  env = await makeEnv();
  s = await buildSchool(env);
  const kids = [];
  for (const fullName of ['Ada Yıldız', 'Bora Kaya', 'Cem Aksoy']) kids.push(await addStudent(s.teacherA, s.c3a.id, { fullName }));
  [ada, bora, cem] = kids.map((k) => k.id) as [string, string, string];
});
afterEach(async () => env.app.close());

type Item = { id: string; category: string; entity: string; student: { id: string } | null; students: Array<{ id: string; fullName: string }> | null; context: { id: string } | null; count: number; label: { en?: string } | null; gone: boolean; read: boolean };
const base = () => `/api/teacher/contexts/${s.ctxA.id}/class-points`;
const list = async (c = s.teacherA) => (await ok(c.get('/api/teacher/notifications'))).items as Item[];
const rows = () => env.db.$client.prepare('select * from notifications order by created_at, id').all() as Array<Record<string, any>>;
const rule = async (name: string) => ((await ok(s.teacherA.get(`${base()}/rules`))).rules as Array<{ id: string; label: { en?: string } }>).find((r) => r.label.en === name)!.id;
const give = (lessonId: string, ruleId: string, studentIds: string[]) => cmd(s.teacherA, 'classPoints.give', { contextId: s.ctxA.id, lessonId, ruleId, studentIds });
const setModule = (module: string, enabled: boolean) => ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/${module}`, { enabled }));

async function lessonWithPoints() {
  await setModule('classPoints', true);
  const lessonId = await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
  return { lessonId, great: await rule('Great idea'), minus: await rule('Did not listen') };
}
const addPrivilege = (threshold: number, text = 'Show and tell') => ok(s.teacherA.post(`${base()}/steps`, { threshold, kind: 'privilege', label: { en: text, tr: 'Göster ve anlat' } }));

describe('S45 item 8: a privilege owed tells the teacher (D-237)', () => {
  it('the category is a teacher category of Class Points, on by default, named in both languages', () => {
    expect(DEFAULT_ON.privilegeOwed).toBe(true);
    expect(CATEGORY_MODULE.privilegeOwed).toBe('classPoints');
    expect(groupOf('privilegeOwed')).toBe('achievements');
    for (const d of [en, tr]) for (const k of ['notifications.category.privilegeOwed', 'notifications.item.privilegeOwed', 'notifications.classesHeading', 'notifications.childrenMore'] as const) expect(d[k], k).toBeTruthy();
    expect(isGiveEntity('class_point_batch') && isGiveEntity('achievement_batch') && !isGiveEntity('student_achievement')).toBe(true);
  });

  it('one line per give, to the teacher who gave it, naming the children in name order; the row holds ids only', async () => {
    const { lessonId, great } = await lessonWithPoints();
    await addPrivilege(2);
    expect(await list()).toEqual([]);
    const done = await give(lessonId, great, [cem, ada]);
    const items = await list();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ category: 'privilegeOwed', entity: 'class_point_batch', student: null, context: { id: s.ctxA.id }, count: 2, label: { en: 'Show and tell' }, gone: false, read: false });
    expect(items[0]!.students).toEqual([{ id: ada, fullName: 'Ada Yıldız' }, { id: cem, fullName: 'Cem Aksoy' }]);
    // The row: no student, no name, no words; the give's batch and the number of children.
    const stored = rows();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ user_id: s.ayse.id, student_id: null, context_id: s.ctxA.id, category: 'privilegeOwed', entity: 'class_point_batch', entity_id: done.opId, count: 2 });
    expect(JSON.stringify(stored)).not.toMatch(/Ada|Cem|Show and tell/u);
    // Another teacher (of another class) gets nothing and sees nothing.
    expect(await list(s.teacherB)).toEqual([]);
    // One child alone is a line too (one per give), and a give that reaches nothing sends nothing.
    await give(lessonId, great, [bora]);
    await give(lessonId, great, [bora]);
    const after = await list();
    expect(after.filter((i) => i.category === 'privilegeOwed')).toHaveLength(2);
    expect(after.find((i) => i.students?.length === 1)!.students).toEqual([{ id: bora, fullName: 'Bora Kaya' }]);
  });

  it('a minus, a character step and a quiet reach (a step added below the totals) send nothing', async () => {
    const { lessonId, great, minus } = await lessonWithPoints();
    await give(lessonId, great, [ada, bora]);
    await give(lessonId, minus, [ada]);
    // Added below Bora's total: reached at once, quietly; the editor told her how many, the Privileges page lists it.
    await addPrivilege(2);
    expect(((await ok(s.teacherA.get(`${base()}/privileges`))).items as unknown[]).length).toBeGreaterThan(0);
    expect(rows().filter((r) => r.category === 'privilegeOwed')).toEqual([]);
  });

  it('a reward taken away is no longer named; with nobody left the line is gone; the reason is never in it', async () => {
    const { lessonId, great } = await lessonWithPoints();
    await addPrivilege(2);
    await give(lessonId, great, [ada, bora]);
    const owed = (await ok(s.teacherA.get(`${base()}/privileges`))).items as Array<{ reachedId: string; studentId: string }>;
    const reachedOf = (id: string) => owed.find((i) => i.studentId === id)!.reachedId;
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reachedOf(ada)}/take-away`, { reason: 'A fictional reason nobody else reads' }));
    let items = await list();
    expect(items[0]!.students).toEqual([{ id: bora, fullName: 'Bora Kaya' }]);
    expect(items[0]!.count).toBe(1);
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reachedOf(bora)}/take-away`, { reason: 'A fictional reason nobody else reads' }));
    items = await list();
    expect(items[0]).toMatchObject({ gone: true, students: [], label: null });
    expect(JSON.stringify(items)).not.toContain('fictional reason');
  });

  it('switched off in her settings nothing is written; with the module off afterwards the line is not shown', async () => {
    const { lessonId, great } = await lessonWithPoints();
    await addPrivilege(2);
    const st = await ok(s.teacherA.get('/api/teacher/notification-settings'));
    await ok(s.teacherA.put('/api/teacher/notification-settings', { categories: { privilegeOwed: false }, digest: st.digest }));
    await give(lessonId, great, [ada]);
    expect(rows()).toEqual([]);
    await ok(s.teacherA.put('/api/teacher/notification-settings', { categories: { privilegeOwed: true }, digest: st.digest }));
    await give(lessonId, great, [bora]);
    expect(await list()).toHaveLength(1);
    await setModule('classPoints', false);
    expect(await list()).toEqual([]);
    expect((await ok(s.teacherA.get('/api/teacher/notifications/count'))).unread).toBe(0);
  });
});

describe('S45 item 8: a whole-class give that earns achievements is one line, not one per child (D-237)', () => {
  const awardsOf = () => env.db.$client.prepare("select * from student_achievements where source = 'auto'").all() as Array<Record<string, any>>;
  async function withAchievements() {
    const started = await lessonWithPoints();
    await setModule('achievements', true);
    await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/achievements/start`, { mode: 'fresh' }));
    return started;
  }

  it('three children earn their first-point achievement with one give: one line naming them; one child alone keeps her own line', async () => {
    const { lessonId, great } = await withAchievements();
    const done = await give(lessonId, great, [ada, bora, cem]);
    const earned = awardsOf();
    expect(new Set(earned.map((a) => a.student_id)).size).toBe(3);
    const stored = rows().filter((r) => r.category === 'achievementEarned');
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ student_id: null, context_id: s.ctxA.id, entity: 'achievement_batch', entity_id: done.opId, count: 3 });
    const items = (await list()).filter((i) => i.category === 'achievementEarned');
    expect(items).toHaveLength(1);
    expect(items[0]!.students!.map((x) => x.fullName)).toEqual(['Ada Yıldız', 'Bora Kaya', 'Cem Aksoy']);
    expect(items[0]).toMatchObject({ student: null, count: 3, gone: false });
    // The same achievement for all three: its name is the line's label.
    if (new Set(earned.map((a) => a.achievement_id)).size === 1) expect(items[0]!.label).toBeTruthy();
  });

  it('a give to one child that earns an achievement is the per-child line it always was', async () => {
    const { lessonId, great } = await withAchievements();
    await give(lessonId, great, [ada]);
    expect(awardsOf().length).toBeGreaterThan(0);
    const items = (await list()).filter((i) => i.category === 'achievementEarned');
    expect(items.length).toBeGreaterThan(0);
    for (const i of items) expect(i).toMatchObject({ entity: 'student_achievement', student: { id: ada }, students: null });
  });

  it('Undo of the give takes the awards back: the line names nobody and is gone', async () => {
    const { lessonId, great } = await withAchievements();
    const done = await give(lessonId, great, [ada, bora]);
    expect((await list()).find((i) => i.entity === 'achievement_batch')!.students).toHaveLength(2);
    await cmd(s.teacherA, 'classPoints.undo', { contextId: s.ctxA.id, lessonId, batchId: done.opId });
    expect((await list()).find((i) => i.entity === 'achievement_batch')).toMatchObject({ gone: true, students: [] });
  });
});
