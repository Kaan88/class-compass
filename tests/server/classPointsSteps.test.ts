/**
 * Class Points reward steps (S38b, D-221, D-222, D-224): CPT-4 a step is reached once ever (also on replay,
 * after a void, a reset and a second give), CPT-5 a step added, lowered or brought back below existing totals
 * is reached quietly, CPT-6 Undo takes back the step its give reached by the peak rule (not a privilege
 * already done; voids and resets never remove a step), CPT-11 privileges (an owed list the teacher plans and
 * ticks off), CPT-18 the lesson state carries the cues the board celebrates (D-224), CPT-19 taking a reward
 * away and giving it back (a reason only the teacher sees). Test clock: Monday 2026-11-09 Europe/Istanbul.
 * Fictional names only.
 */
import zlib from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { REACHED_CUE_WINDOW_MS } from '../../src/shared/classPoints.ts';
import { registeredEndpoints } from '../../src/server/lib/http.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { cmd, endLesson, lessonState, startLesson } from '../lesson-helpers.ts';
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

const base = (contextId = s.ctxA.id) => `/api/teacher/contexts/${contextId}/class-points`;
const enable = (contextId = s.ctxA.id, enabled = true) => ok(s.teacherA.put(`/api/teacher/contexts/${contextId}/modules/classPoints`, { enabled }));
const rules = async () => (await ok(s.teacherA.get(`${base()}/rules`))).rules as Array<{ id: string; label: { en?: string }; value: number }>;
const rule = async (name: string) => (await rules()).find((r) => r.label.en === name)!.id;
const steps = async () => (await ok(s.teacherA.get(`${base()}/steps`))).steps as Array<{ id: string; threshold: number; kind: string; label: { en?: string; tr?: string }; archived: boolean; reachedBy: number }>;
const startingPicture = async () => (await ok(s.teacherA.get('/api/teacher/class-points/characters'))).pictures[0].id as string;
const addStep = async (threshold: number, kind: 'character' | 'privilege' = 'privilege', label: Record<string, string> | undefined = kind === 'privilege' ? { en: `Privilege at ${threshold}`, tr: `Ayrıcalık ${threshold}` } : undefined) =>
  s.teacherA.post(`${base()}/steps`, { threshold, kind, ...(label ? { label } : {}), ...(kind === 'character' ? { pictureIds: [await startingPicture()] } : {}) });
const versionOf = async (id: string) => ((await ok(s.teacherA.get(`${base()}/steps`))).steps as Array<{ id: string; pictureVersion: string }>).find((x) => x.id === id)!.pictureVersion;
const stepAt = async (threshold: number) => (await steps()).find((x) => x.threshold === threshold && !x.archived)!.id;
const state = async () => (await lessonState(s.teacherA, s.ctxA.id)).classPoints;
const give = (lessonId: string, ruleId: string, studentIds: string[], meta: { opId?: string } = {}) => cmd(s.teacherA, 'classPoints.give', { contextId: s.ctxA.id, lessonId, ruleId, studentIds }, meta);
const undo = (lessonId: string, batchId: string) => cmd(s.teacherA, 'classPoints.undo', { contextId: s.ctxA.id, lessonId, batchId });
const overview = async () => (await ok(s.teacherA.get(base()))).students as Array<{ id: string; total: number; rewards: Array<{ reachedId: string; stepId: string; threshold: number; kind: string; taken: boolean; takeReason: string | null; privilegeState: string | null }> }>;
const rewardsOf = async (id: string) => (await overview()).find((x) => x.id === id)!.rewards;
const rows = () => env.db.$client.prepare('select * from class_point_reached order by reached_at, threshold_snapshot').all() as Array<Record<string, any>>;
const history = () => ok(s.teacherA.get(`${base()}/history`));
const lineOf = async (id: string, value: number) => (await history()).lines.find((l: any) => l.studentId === id && l.value === value && !l.voidedAt).eventId as string;
const reset = (studentId: string | null) => ok(s.teacherA.post(`${base()}/resets`, { studentId }));

/** Module on, a lesson running, the starter rules the tests use (+1 Raised hand, +2 Great idea, -1 Did not listen). */
async function lessonWithPoints() {
  await enable();
  const lessonId = await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
  return { lessonId, hand: await rule('Raised hand'), great: await rule('Great idea'), minus: await rule('Did not listen') };
}

describe('the steps editor (CPT-4, CPT-5)', () => {
  it('a ladder per class+subject: the live steps by threshold, one per number, a privilege needs its words', async () => {
    await enable();
    await ok(addStep(10));
    await ok(addStep(5, 'character'));
    await ok(addStep(20));
    expect((await steps()).map((x) => [x.threshold, x.kind])).toEqual([
      [5, 'character'],
      [10, 'privilege'],
      [20, 'privilege'],
    ]);
    // One live step per number.
    expect((await addStep(10)).body.error.details.reason).toBe('STEP_THRESHOLD_TAKEN');
    // A privilege needs words in at least one language; a character step keeps none.
    expect((await addStep(30, 'privilege', { en: '  ' })).body.error.details.reason).toBe('STEP_TEXT_REQUIRED');
    expect((await addStep(30, 'privilege', {})).status).toBeGreaterThanOrEqual(400);
    const character = await ok(addStep(40, 'character', { en: 'ignored' }));
    expect(character.step.label).toEqual({});
    // Numbers: whole, 1 up.
    for (const threshold of [0, -1, 2.5, 10_001]) expect((await addStep(threshold)).status, String(threshold)).toBe(400);
  });

  it('removing a step frees its number and keeps what children reached; a removed step can come back if its number is free', async () => {
    const { lessonId, great } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, great, [ada]);
    const id = await stepAt(2);
    expect((await steps())[0]).toMatchObject({ reachedBy: 1 });
    await ok(s.teacherA.post(`/api/teacher/class-points/steps/${id}/archive`, { archived: true }));
    expect(rows()).toHaveLength(1);
    expect((await steps()).at(-1)).toMatchObject({ id, archived: true });
    await ok(addStep(2));
    expect((await s.teacherA.post(`/api/teacher/class-points/steps/${id}/archive`, { archived: false })).body.error.details.reason).toBe('STEP_THRESHOLD_TAKEN');
    // A removed step is reached by nobody any more.
    await give(lessonId, great, [bora]);
    expect(rows().filter((r) => r.student_id === bora && r.step_id === id)).toHaveLength(0);
  });

  it('a kind cannot change once a child has reached the step; the text and number can', async () => {
    const { lessonId, great } = await lessonWithPoints();
    await ok(addStep(2));
    const id = await stepAt(2);
    await ok(s.teacherA.patch(`/api/teacher/class-points/steps/${id}`, { kind: 'character', pictureIds: [await startingPicture()], pictureVersion: await versionOf(id) }));
    await ok(s.teacherA.patch(`/api/teacher/class-points/steps/${id}`, { kind: 'privilege', label: { en: 'Show and tell' }, pictureVersion: await versionOf(id) }));
    await give(lessonId, great, [ada]);
    expect((await s.teacherA.patch(`/api/teacher/class-points/steps/${id}`, { kind: 'character', pictureVersion: await versionOf(id) })).body.error.details.reason).toBe('STEP_KIND_LOCKED');
    await ok(s.teacherA.patch(`/api/teacher/class-points/steps/${id}`, { label: { en: 'Show and tell, first' }, threshold: 3 }));
    // A privilege still waiting shows the corrected words.
    expect((await ok(s.teacherA.get(`${base()}/privileges`))).items[0].label).toEqual({ en: 'Show and tell, first' });
  });

  it('at most 30 live steps; another teacher cannot touch the ladder; the module off serves nothing', async () => {
    await enable();
    for (let n = 1; n <= 30; n++) await ok(addStep(n));
    expect((await addStep(31)).body.error.details.reason).toBe('TOO_MANY_STEPS');
    const id = await stepAt(1);
    expect((await s.teacherB.patch(`/api/teacher/class-points/steps/${id}`, { label: { en: 'Mine now' } })).status).toBe(403);
    expect((await s.teacherB.get(`${base()}/steps`)).status).toBe(403);
    await enable(s.ctxA.id, false);
    expect(await ok(s.teacherA.get(`${base()}/steps`))).toEqual({ enabled: false, steps: [] });
    expect((await addStep(40)).body.error.code).toBe('FEATURE_DISABLED');
  });

  it('an archived class refuses ladder writes', async () => {
    await enable();
    await ok(addStep(5));
    const id = await stepAt(5);
    await ok(s.admin.post(`/api/admin/classes/${s.c3a.id}/archive`, {}));
    expect((await addStep(9)).status).toBe(409);
    expect((await s.teacherA.patch(`/api/teacher/class-points/steps/${id}`, { threshold: 6 })).status).toBe(409);
  });
});

describe('a step is reached once ever (CPT-4, D-221)', () => {
  it('a give that lifts the total to the number reaches it, celebrated (the give’s batch id); a replay and a second give do not add another', async () => {
    const { lessonId, hand, great } = await lessonWithPoints();
    await ok(addStep(3));
    const first = await give(lessonId, hand, [ada]);
    expect(rows()).toHaveLength(0);
    const second = await give(lessonId, great, [ada, bora]);
    expect(rows().map((r) => [r.student_id, r.batch_id, r.kind_snapshot, r.threshold_snapshot, r.privilege_state])).toEqual([[ada, second.result.batchId, 'privilege', 3, 'owed']]);
    // The same command again (an offline replay) changes nothing.
    const again = await give(lessonId, great, [ada, bora], { opId: second.opId });
    expect(again.replayed).toBe(true);
    expect(rows()).toHaveLength(1);
    // Past the number: still one row.
    await give(lessonId, great, [ada]);
    expect(rows()).toHaveLength(1);
    expect(first.ok).toBe(true);
  });

  it('a minus never reaches a step, and neither does a give that leaves the total below it', async () => {
    const { lessonId, hand, minus } = await lessonWithPoints();
    await ok(addStep(1));
    await give(lessonId, minus, [ada]);
    expect(rows()).toHaveLength(0);
    expect((await give(lessonId, hand, [ada])).ok).toBe(true);
    expect(rows()).toHaveLength(1);
  });

  it('a reset does not earn it again, nor take it away; points after the reset go on towards the next step', async () => {
    const { lessonId, great } = await lessonWithPoints();
    await ok(addStep(2));
    await ok(addStep(4, 'character'));
    await give(lessonId, great, [ada]);
    expect(rows()).toHaveLength(1);
    await reset(ada);
    expect(rows()).toHaveLength(1);
    await give(lessonId, great, [ada]);
    expect(rows()).toHaveLength(1);
    await give(lessonId, great, [ada]);
    expect(rows().map((r) => r.threshold_snapshot)).toEqual([2, 4]);
    // The card: what is next is never a step already reached.
    expect((await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/students/${ada}/card`))).items.find((i: any) => i.key === 'classPoints').data.next).toBeNull();
  });

  it('a void and a minus never take a reached step away', async () => {
    const { lessonId, hand, minus } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, hand, [ada]);
    await give(lessonId, hand, [ada]);
    await give(lessonId, minus, [ada]);
    expect(rows()).toHaveLength(1);
    await ok(s.teacherA.post(`/api/teacher/class-points/events/${await lineOf(ada, 1)}/void`, { reason: 'Wrong child' }));
    expect((await overview()).find((x) => x.id === ada)!.total).toBe(0);
    expect(rows()).toHaveLength(1);
    expect((await rewardsOf(ada))[0]).toMatchObject({ threshold: 2, taken: false });
  });

  it('children reach a step with their own totals: a give to several writes a row for each who got there', async () => {
    const { lessonId, hand, great } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, hand, [ada]);
    await give(lessonId, great, [ada, bora, cem]);
    expect(rows().map((r) => r.student_id).sort()).toEqual([ada, bora, cem].sort());
  });
});

describe('a step reached by anything but a give is quiet (CPT-5, D-221)', () => {
  it('a step added or lowered below existing totals is reached at once, quietly; the editor says how many first', async () => {
    const { lessonId, great } = await lessonWithPoints();
    await give(lessonId, great, [ada, bora]);
    await give(lessonId, great, [ada]);
    expect((await ok(s.teacherA.get(`${base()}/steps-preview?threshold=3`))).children).toBe(1);
    expect((await ok(s.teacherA.get(`${base()}/steps-preview?threshold=2`))).children).toBe(2);
    expect((await ok(s.teacherA.get(`${base()}/steps-preview?threshold=9`))).children).toBe(0);
    const saved = await ok(addStep(2, 'character'));
    expect(saved.quietly).toBe(2);
    expect(rows().map((r) => r.batch_id)).toEqual([null, null]);
    // A step brought down below Ada's total reaches her quietly, not Bora's (she is higher).
    const high = await ok(addStep(50));
    const lowered = await ok(s.teacherA.patch(`/api/teacher/class-points/steps/${high.step.id}`, { threshold: 4 }));
    expect(lowered.quietly).toBe(1);
    expect(rows().filter((r) => r.threshold_snapshot === 4).map((r) => [r.student_id, r.batch_id])).toEqual([[ada, null]]);
    // A privilege reached quietly is still owed.
    await ok(addStep(1));
    expect((await ok(s.teacherA.get(`${base()}/privileges`))).items.map((i: any) => i.state)).toEqual(['owed', 'owed', 'owed']);
    // And no board celebrates any of it.
    expect((await state()).reached).toEqual([]);
  });

  it('a void of a minus that lifts a total to a step reaches it quietly; so does a reset that is undone', async () => {
    const { lessonId, hand, minus } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, hand, [ada]);
    await give(lessonId, minus, [ada]);
    await give(lessonId, hand, [ada]);
    expect(rows()).toHaveLength(0);
    await ok(s.teacherA.post(`/api/teacher/class-points/events/${await lineOf(ada, -1)}/void`, { reason: 'Mistake' }));
    expect(rows().map((r) => [r.student_id, r.batch_id])).toEqual([[ada, null]]);

    // Bora: 1 point, reset, 1 point (still 1), the reset undone: 2 points, the step is reached quietly.
    await give(lessonId, hand, [bora]);
    const r = await reset(bora);
    await give(lessonId, hand, [bora]);
    expect(rows().filter((x) => x.student_id === bora)).toHaveLength(0);
    await ok(s.teacherA.post(`/api/teacher/class-points/resets/${r.batchId}/undo`, {}));
    expect(rows().filter((x) => x.student_id === bora).map((x) => x.batch_id)).toEqual([null]);
  });

  it('a step brought back reaches children quietly', async () => {
    const { lessonId, great } = await lessonWithPoints();
    await ok(addStep(2));
    const id = await stepAt(2);
    await ok(s.teacherA.post(`/api/teacher/class-points/steps/${id}/archive`, { archived: true }));
    await give(lessonId, great, [ada]);
    expect(rows()).toHaveLength(0);
    const back = await ok(s.teacherA.post(`/api/teacher/class-points/steps/${id}/archive`, { archived: false }));
    expect(back.quietly).toBe(1);
    expect(rows()[0]!.batch_id).toBeNull();
  });
});

describe('Undo on the give screen takes back what its give reached (CPT-6, D-221)', () => {
  it('a step the give reached goes with it, and is reached again by the next give', async () => {
    const { lessonId, hand } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, hand, [ada]);
    const second = await give(lessonId, hand, [ada]);
    expect(rows()).toHaveLength(1);
    expect((await undo(lessonId, second.result.batchId)).ok).toBe(true);
    expect(rows()).toHaveLength(0);
    expect((await state()).reachedIds).toEqual({});
    const third = await give(lessonId, hand, [ada]);
    expect(rows().map((r) => r.batch_id)).toEqual([third.result.batchId]);
  });

  it('a step stays, quietly, when the child would have reached it without that give (the peak rule)', async () => {
    const { lessonId, hand } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, hand, [ada]);
    const second = await give(lessonId, hand, [ada]);
    await give(lessonId, hand, [ada]);
    // Undo of the give that reached it: without it she still got 2 points, so she reached the step anyway.
    expect((await undo(lessonId, second.result.batchId)).ok).toBe(true);
    expect(rows().map((r) => r.batch_id)).toEqual([null]);
  });

  it('minus points after the give do not keep its step: judged by the peak without the give, the step goes (CPT-6)', async () => {
    const { lessonId, hand, minus } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, hand, [ada]);
    const second = await give(lessonId, hand, [ada]);
    await give(lessonId, minus, [ada]);
    await give(lessonId, minus, [ada]);
    expect((await undo(lessonId, second.result.batchId)).ok).toBe(true);
    // Judged by the peak: her history without the give peaks at 1 (the two minus points leave her at 0), so the step goes.
    expect(rows()).toHaveLength(0);
  });

  it('plus, plus reaches the step, plus, minus: Undo of the reaching plus keeps the row quietly, because without it she still peaked at the number (CPT-6)', async () => {
    const { lessonId, hand, minus } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, hand, [ada]);
    const reaching = await give(lessonId, hand, [ada]);
    await give(lessonId, hand, [ada]);
    await give(lessonId, minus, [ada]);
    expect(rows().map((r) => r.batch_id)).toEqual([reaching.result.batchId]);
    expect((await undo(lessonId, reaching.result.batchId)).ok).toBe(true);
    // Without that give: 1, 2 (the third plus), then the minus: the peak is 2, so the step stays, no longer tied to a give.
    expect(rows().map((r) => r.batch_id)).toEqual([null]);
    expect((await state()).reached).toEqual([]);
  });

  it('a privilege the teacher already ticked done stays whatever the total; a void in the teacher area takes back only the points', async () => {
    const { lessonId, hand } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, hand, [ada]);
    const second = await give(lessonId, hand, [ada]);
    const item = (await ok(s.teacherA.get(`${base()}/privileges`))).items[0];
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${item.reachedId}/privilege`, { state: 'done' }));
    expect((await undo(lessonId, second.result.batchId)).ok).toBe(true);
    expect(rows().map((r) => [r.batch_id, r.privilege_state])).toEqual([[null, 'done']]);

    // Another child: the step is reached, then the teacher voids the point that reached it: the step stays.
    await give(lessonId, hand, [bora]);
    await give(lessonId, hand, [bora]);
    await ok(s.teacherA.post(`/api/teacher/class-points/events/${await lineOf(bora, 1)}/void`, { reason: 'Wrong child' }));
    expect(rows().filter((r) => r.student_id === bora)).toHaveLength(1);
  });

  it('a step taken away by hand is deleted with the give that reached it when she would not have reached it, so it can be earned later', async () => {
    const { lessonId, hand } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, hand, [ada]);
    const second = await give(lessonId, hand, [ada]);
    const reward = (await rewardsOf(ada))[0]!;
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reward.reachedId}/take-away`, { reason: 'Not this week' }));
    expect((await undo(lessonId, second.result.batchId)).ok).toBe(true);
    expect(rows()).toHaveLength(0);
    await give(lessonId, hand, [ada]);
    expect(rows()).toHaveLength(1);
  });

  it('Undoing a minus lifts the total back, and the step it lifts the child past is reached quietly', async () => {
    const { lessonId, hand, minus } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, hand, [ada]);
    const slip = await give(lessonId, minus, [ada]);
    await give(lessonId, hand, [ada]);
    expect(rows()).toHaveLength(0);
    expect((await undo(lessonId, slip.result.batchId)).ok).toBe(true);
    expect(rows().map((r) => r.batch_id)).toEqual([null]);
  });
});

describe('a give taken back stops being a cue (CPT-18, D-224)', () => {
  it('a child whose line was voided in the teacher area is no cue any more; a cue of another child of the same give stays, and so does the row', async () => {
    const { lessonId, hand, great } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, hand, [ada, bora]);
    const g = await give(lessonId, hand, [ada, bora]);
    expect((await state()).reached.map((c: any) => c.studentId).sort()).toEqual([ada, bora].sort());
    await ok(s.teacherA.post(`/api/teacher/class-points/events/${await lineOf(ada, 1)}/void`, { reason: 'Wrong child' }));
    expect((await state()).reached.map((c: any) => c.studentId)).toEqual([bora]);
    // Undo of the whole give: the voided child's row (still tied to the give) sends no cue, the other child's step is taken back.
    expect((await undo(lessonId, g.result.batchId)).ok).toBe(true);
    expect((await state()).reached).toEqual([]);
    expect(rows().some((r) => r.student_id === ada)).toBe(true);
    expect(great).toBeTruthy();
  });
});

describe('privileges: an owed list the teacher plans and ticks off (CPT-11, D-222)', () => {
  async function owed() {
    const { lessonId, great } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, great, [ada, bora]);
    return (await ok(s.teacherA.get(`${base()}/privileges`))).items as Array<{ reachedId: string; fullName: string; state: string; plannedDate: string | null; doneDate: string | null }>;
  }
  const setState = (reachedId: string, body: Record<string, unknown>) => s.teacherA.post(`/api/teacher/class-points/reached/${reachedId}/privilege`, body);

  it('a child who reaches a privilege is owed; planning needs a day that is not past; done defaults to today; not done goes back to waiting', async () => {
    const items = await owed();
    expect(items.map((i) => [i.fullName, i.state])).toEqual([
      ['Ada Yıldız', 'owed'],
      ['Bora Kaya', 'owed'],
    ]);
    const listed = await ok(s.teacherA.get(`${base()}/privileges`));
    expect(listed.today).toBe('2026-11-09');
    expect((await setState(items[0]!.reachedId, { state: 'planned' })).body.error.details.reason).toBe('DATE_REQUIRED');
    expect((await setState(items[0]!.reachedId, { state: 'planned', date: '2026-11-08' })).body.error.details.reason).toBe('DATE_IN_THE_PAST');
    await ok(setState(items[0]!.reachedId, { state: 'planned', date: '2026-11-12' }));
    await ok(setState(items[1]!.reachedId, { state: 'done' }));
    const after = (await ok(s.teacherA.get(`${base()}/privileges`))).items as typeof items;
    expect(after.map((i) => [i.fullName, i.state, i.plannedDate, i.doneDate])).toEqual([
      ['Ada Yıldız', 'planned', '2026-11-12', null],
      ['Bora Kaya', 'done', null, '2026-11-09'],
    ]);
    expect((await setState(items[1]!.reachedId, { state: 'done', date: '2026-11-10' })).body.error.details.reason).toBe('DATE_IN_THE_FUTURE');
    await ok(setState(items[1]!.reachedId, { state: 'owed' }));
    expect(((await ok(s.teacherA.get(`${base()}/privileges`))).items as typeof items).map((i) => i.state)).toEqual(['owed', 'planned']);
  });

  it('the tile badge counts what is waiting across the teacher’s classes with the module on', async () => {
    const items = await owed();
    expect(await ok(s.teacherA.get('/api/teacher/class-points/privileges-owed'))).toEqual({ owed: 2 });
    await ok(setState(items[0]!.reachedId, { state: 'planned', date: '2026-11-10' }));
    expect(await ok(s.teacherA.get('/api/teacher/class-points/privileges-owed'))).toEqual({ owed: 1 });
    await enable(s.ctxA.id, false);
    expect(await ok(s.teacherA.get('/api/teacher/class-points/privileges-owed'))).toEqual({ owed: 0 });
    expect(await ok(s.teacherB.get('/api/teacher/class-points/privileges-owed'))).toEqual({ owed: 0 });
  });

  it('a character step is not a privilege; another teacher cannot plan one; the list has the class’s children only', async () => {
    const { lessonId, great } = await lessonWithPoints();
    await ok(addStep(2, 'character'));
    await give(lessonId, great, [ada]);
    const row = rows()[0]!;
    expect(row.privilege_state).toBeNull();
    expect((await setState(row.id, { state: 'done' })).body.error.details.reason).toBe('NOT_A_PRIVILEGE');
    expect((await ok(s.teacherA.get(`${base()}/privileges`))).items).toEqual([]);
    await ok(addStep(1));
    const priv = (await ok(s.teacherA.get(`${base()}/privileges`))).items[0];
    expect((await s.teacherB.post(`/api/teacher/class-points/reached/${priv.reachedId}/privilege`, { state: 'done' })).status).toBe(403);
    expect((await s.teacherB.get(`${base()}/privileges`)).status).toBe(403);
  });
});

describe('taking a reward away and giving it back (CPT-19, D-221)', () => {
  const REASON = 'ZQXREASONMARK';

  it('takes a reward away without touching the points, with a reason only the teacher sees; it can be given back', async () => {
    const { lessonId, great } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, great, [ada]);
    const reward = (await rewardsOf(ada))[0]!;
    expect((await s.teacherA.post(`/api/teacher/class-points/reached/${reward.reachedId}/take-away`, { reason: 'x' })).status).toBe(400);
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reward.reachedId}/take-away`, { reason: REASON }));
    expect((await s.teacherA.post(`/api/teacher/class-points/reached/${reward.reachedId}/take-away`, { reason: REASON })).body.error.details.reason).toBe('REWARD_TAKEN_AWAY');
    const row = (await overview()).find((x) => x.id === ada)!;
    expect(row.total).toBe(2);
    expect(row.rewards[0]).toMatchObject({ taken: true, takeReason: REASON });
    // Not on the owed list, not on the card, not counted for the badge; a total still does not earn it again.
    expect((await ok(s.teacherA.get(`${base()}/privileges`))).items).toEqual([]);
    expect(await ok(s.teacherA.get('/api/teacher/class-points/privileges-owed'))).toEqual({ owed: 0 });
    const card = (await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/students/${ada}/card`))).items.find((i: any) => i.key === 'classPoints').data;
    expect(card).toEqual({ total: 2, next: null, rewards: [] });
    await give(lessonId, great, [ada]);
    expect(rows()).toHaveLength(1);
    // The reason is in no audit entry and on no classroom read.
    expect(JSON.stringify(env.db.$client.prepare("select * from audit_events where action like 'classPoints.reward%'").all())).not.toContain(REASON);
    const lesson = await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/lesson`));
    expect(JSON.stringify(lesson)).not.toContain(REASON);
    for (const e of registeredEndpoints) {
      if (e.method !== 'GET' || e.access !== 'classroom') continue;
      const path = e.path.replace(':contextId', s.ctxA.id).replace(':studentId', ada).replace(':lessonId', lessonId);
      if (path.includes(':')) continue;
      expect(JSON.stringify((await s.teacherA.get(path)).body), path).not.toContain(REASON);
    }
    // Giving it back restores it as it was.
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reward.reachedId}/give-back`, {}));
    expect((await rewardsOf(ada))[0]).toMatchObject({ taken: false, takeReason: null, privilegeState: 'owed' });
    expect(((await ok(s.teacherA.get(`${base()}/privileges`))).items as unknown[]).length).toBe(1);
    expect((await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/students/${ada}/card`))).items.find((i: any) => i.key === 'classPoints').data.rewards).toHaveLength(1);
  });

  it('only the owner, and not in an archived class', async () => {
    const { lessonId, great } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, great, [ada]);
    const reward = (await rewardsOf(ada))[0]!;
    expect((await s.teacherB.post(`/api/teacher/class-points/reached/${reward.reachedId}/take-away`, { reason: 'Not mine to take' })).status).toBe(403);
    await endLesson(s.teacherA, s.ctxA.id, lessonId);
    await ok(s.admin.post(`/api/admin/classes/${s.c3a.id}/archive`, {}));
    expect((await s.teacherA.post(`/api/teacher/class-points/reached/${reward.reachedId}/take-away`, { reason: 'Too late now' })).status).toBe(409);
  });
});

describe('the classroom card and the polled state (CPT-18, D-224)', () => {
  it('the card carries the total, the next step and the rewards reached: words and numbers, positive things only', async () => {
    const { lessonId, hand } = await lessonWithPoints();
    await ok(addStep(2));
    await ok(addStep(4, 'character'));
    await give(lessonId, hand, [ada]);
    const card = async () => (await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/students/${ada}/card`))).items.find((i: any) => i.key === 'classPoints').data;
    expect(await card()).toEqual({ total: 1, next: { threshold: 2, kind: 'privilege', label: { en: 'Privilege at 2', tr: 'Ayrıcalık 2' } }, rewards: [] });
    await give(lessonId, hand, [ada]);
    expect(await card()).toEqual({
      total: 2,
      next: { threshold: 4, kind: 'character', label: {} },
      rewards: [{ threshold: 2, kind: 'privilege', label: { en: 'Privilege at 2', tr: 'Ayrıcalık 2' } }],
    });
  });

  it('the lesson state lists the live ladder, who has a row, and the cues of steps reached in this lesson in the last two minutes', async () => {
    const { lessonId, hand } = await lessonWithPoints();
    await ok(addStep(2));
    await ok(addStep(9, 'character'));
    await give(lessonId, hand, [ada]);
    expect((await state()).reached).toEqual([]);
    const second = await give(lessonId, hand, [ada, bora]);
    const st = await state();
    const stepId = await stepAt(2);
    expect(st.steps.map((x: any) => [x.id, x.threshold, x.kind])).toEqual([
      [stepId, 2, 'privilege'],
      [await stepAt(9), 9, 'character'],
    ]);
    expect(st.reachedIds).toEqual({ [ada]: [stepId] });
    expect(st.reached).toEqual([
      { key: `${second.result.batchId}:${ada}:${stepId}`, batchId: second.result.batchId, studentId: ada, stepId, kind: 'privilege', threshold: 2, label: { en: 'Privilege at 2', tr: 'Ayrıcalık 2' }, ageMs: 0 },
    ]);
    // Two minutes later the cue is gone (a board opened later stays quiet); who has a row stays.
    env.clock.t += REACHED_CUE_WINDOW_MS + 1000;
    const later = await state();
    expect(later.reached).toEqual([]);
    expect(later.reachedIds).toEqual({ [ada]: [stepId] });
    // After the lesson there is no state at all.
    await endLesson(s.teacherA, s.ctxA.id, lessonId);
    expect(await state()).toBeNull();
  });

  it('the lesson state’s ETag changes when a reward is reached, taken away or given back (a polling board sees it)', async () => {
    const { lessonId, great } = await lessonWithPoints();
    await ok(addStep(2));
    const etagOf = async () => (await s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/lesson`)).headers.etag as string;
    const e0 = await etagOf();
    await give(lessonId, great, [ada]);
    const e1 = await etagOf();
    expect(e1).not.toBe(e0);
    const reward = (await rewardsOf(ada))[0]!;
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reward.reachedId}/take-away`, { reason: 'For now' }));
    const e2 = await etagOf();
    expect(e2).not.toBe(e1);
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reward.reachedId}/give-back`, {}));
    expect(await etagOf()).not.toBe(e2);
  });
});

describe('the reason a reward was taken away stays with the teacher (CPT-19, D-221, D-114)', () => {
  const REASON = 'ZQXEXPORTREASON';
  const unzip = (buf: Buffer) => {
    const out: Record<string, Buffer> = {};
    let i = 0;
    while (buf.readUInt32LE(i) === 0x04034b50) {
      const method = buf.readUInt16LE(i + 8);
      const csize = buf.readUInt32LE(i + 18);
      const nlen = buf.readUInt16LE(i + 26);
      const xlen = buf.readUInt16LE(i + 28);
      const name = buf.subarray(i + 30, i + 30 + nlen).toString('utf8');
      const data = buf.subarray(i + 30 + nlen + xlen, i + 30 + nlen + xlen + csize);
      out[name] = method === 8 ? zlib.inflateRawSync(data) : Buffer.from(data);
      i += 30 + nlen + xlen + csize;
    }
    return out;
  };
  it('is in the full administrator export and blank in the per-student export; the row itself is exported', async () => {
    const { lessonId, great } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, great, [ada]);
    const reward = (await rewardsOf(ada))[0]!;
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reward.reachedId}/take-away`, { reason: REASON }));
    const download = async (token: string) => (await env.app.inject({ method: 'GET', url: `/api/admin/exports/${token}`, headers: { cookie: [...s.admin.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } })).rawPayload;
    const one = unzip(await download((await ok(s.admin.post(`/api/admin/students/${ada}/export`))).token));
    const mine = one['tables/class_point_reached.csv']!.toString('utf8');
    expect(mine).toContain(reward.reachedId);
    expect(mine).not.toContain(REASON);
    expect(Object.values(one).some((b) => b.toString('utf8').includes(REASON))).toBe(false);
    expect(JSON.parse(one['manifest.json']!.toString('utf8')).neverExported.join(' ')).toContain('class_point_reached.take_reason');
    const full = unzip(await download((await ok(s.admin.post('/api/admin/exports/full', { confirm: 'EXPORT', includeUploads: false }))).token));
    expect(full['tables/class_point_reached.csv']!.toString('utf8')).toContain(REASON);
  });
});

describe('erasing a student (CPT-7, D-109)', () => {
  it('removes the rewards the child reached and leaves the others', async () => {
    const { lessonId, great } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, great, [ada, bora]);
    expect(rows()).toHaveLength(2);
    await ok(s.admin.post(`/api/admin/students/${ada}/deactivate`));
    const preview = await ok(s.admin.get(`/api/admin/students/${ada}/erase`));
    expect(preview.tables.map((t: any) => t.table)).toContain('class_point_reached');
    await ok(s.admin.post(`/api/admin/students/${ada}/erase`, { confirm: 'Ada Yıldız' }));
    expect(rows().map((r) => r.student_id)).toEqual([bora]);
  });
});

describe('second review (Astra, 2026-11-30): reward steps (CPT-4, CPT-6, CPT-11, CPT-18)', () => {
  it('Undo judges against the threshold the row was reached at: a step raised afterwards never deletes a reward that was earned (CPT-6)', async () => {
    const { lessonId, hand } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, hand, [ada]);
    const reaching = await give(lessonId, hand, [ada]); // total 2: reaches the step (threshold 2)
    await give(lessonId, hand, [ada]); // total 3
    const id = await stepAt(2);
    expect(rows()[0]).toMatchObject({ threshold_snapshot: 2, batch_id: reaching.result.batchId });
    await ok(s.teacherA.patch(`/api/teacher/class-points/steps/${id}`, { threshold: 5 }));
    // Without the reaching give her history peaks at 2, which is what the row was earned against (not today's 5): it stays, quietly.
    expect((await undo(lessonId, reaching.result.batchId)).ok).toBe(true);
    expect(rows().map((r) => [r.threshold_snapshot, r.batch_id])).toEqual([[2, null]]);
  });

  it('a planned privilege survives the same Undo after the step was raised', async () => {
    const { lessonId, hand } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, hand, [ada]);
    const reaching = await give(lessonId, hand, [ada]);
    await give(lessonId, hand, [ada]);
    const reward = (await rewardsOf(ada))[0]!;
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reward.reachedId}/privilege`, { state: 'planned', date: '2026-11-12' }));
    await ok(s.teacherA.patch(`/api/teacher/class-points/steps/${await stepAt(2)}`, { threshold: 9 }));
    await undo(lessonId, reaching.result.batchId);
    expect(rows().map((r) => r.privilege_state)).toEqual(['planned']);
  });

  it('a cue is as old as its give: an offline give uploaded late is an old cue, not a fresh one (CPT-18, D-224)', async () => {
    const { lessonId, hand } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, hand, [ada]);
    const tapped = env.clock.t;
    env.clock.t += 5 * 60_000;
    await cmd(s.teacherA, 'classPoints.give', { contextId: s.ctxA.id, lessonId, ruleId: hand, studentIds: [ada], givenAt: tapped });
    const cue = (await state()).reached[0];
    expect(cue.ageMs).toBe(5 * 60_000);
    // A give made now is fresh.
    await give(lessonId, hand, [bora]);
    await give(lessonId, hand, [bora]);
    expect((await state()).reached.map((c: any) => [c.studentId, c.ageMs])).toEqual([[ada, 5 * 60_000], [bora, 0]]);
  });

  it('the privileges badge is a background poll: polling across the unlock window never extends it (PIN-7)', async () => {
    await enable();
    expect((await s.teacherA.post('/api/auth/pin', { currentPassword: 'correct-horse-battery', pin: '2468' })).status).toBe(200);
    expect((await s.teacherA.post('/api/classroom/enter')).status).toBe(200);
    expect((await s.teacherA.post('/api/auth/pin/unlock', { pin: '2468' })).status).toBe(200);
    const poll = () => s.teacherA.get('/api/teacher/class-points/privileges-owed');
    env.clock.t += 4 * 60_000;
    expect((await poll()).status).toBe(200);
    // Eight minutes after the unlock a poll that had slid the window would still pass; a background poll must not.
    env.clock.t += 4 * 60_000;
    const late = await poll();
    expect(late.status).toBe(423);
    expect(late.body.error.code).toBe('PIN_REQUIRED');
  });

  it('the privileges badge counts only the teacher’s active classes, the same scope as the privileges page (and lists children in Turkish order)', async () => {
    const { lessonId, great } = await lessonWithPoints();
    await ok(addStep(2));
    await give(lessonId, great, [ada]);
    const other = await ok(s.admin.post('/api/admin/teaching-contexts', { teacherId: s.ayse.id, classId: s.c3b.id, subjectId: s.english.id }));
    await enable(other.id);
    const pupil = await addStudent(s.teacherA, s.c3b.id, { fullName: 'Dilek Tan' });
    await ok(s.teacherA.get(`/api/teacher/contexts/${other.id}/class-points/rules`));
    await ok(s.teacherA.post(`/api/teacher/contexts/${other.id}/class-points/steps`, { threshold: 2, kind: 'privilege', label: { en: 'Pick a game' } }));
    const otherLesson = await startLesson(s.teacherA, other.id, { othersPresent: true });
    const otherGreat = ((await ok(s.teacherA.get(`/api/teacher/contexts/${other.id}/class-points/rules`))).rules as Array<{ id: string; label: { en?: string } }>).find((r) => r.label.en === 'Great idea')!.id;
    await cmd(s.teacherA, 'classPoints.give', { contextId: other.id, lessonId: otherLesson, ruleId: otherGreat, studentIds: [pupil.id] });
    expect(await ok(s.teacherA.get('/api/teacher/class-points/privileges-owed'))).toEqual({ owed: 2 });
    await endLesson(s.teacherA, other.id, otherLesson);
    await ok(s.admin.post(`/api/admin/classes/${s.c3b.id}/archive`, {}));
    expect(await ok(s.teacherA.get('/api/teacher/class-points/privileges-owed'))).toEqual({ owed: 1 });
    // The list itself is in the Turkish alphabet: dotless "Irmak" before dotted "İpek" (a plain compare puts İpek first).
    const irmak = await addStudent(s.teacherA, s.c3a.id, { fullName: 'Irmak Test' });
    const ipek = await addStudent(s.teacherA, s.c3a.id, { fullName: 'İpek Test' });
    await give(lessonId, great, [irmak.id, ipek.id]);
    const names = ((await ok(s.teacherA.get(`${base()}/privileges`))).items as Array<{ fullName: string; state: string }>).filter((i) => i.state === 'owed').map((i) => i.fullName);
    expect(names.slice(-2)).toEqual(['Irmak Test', 'İpek Test']);
  });
});
