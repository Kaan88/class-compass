/**
 * Class Points (S38a, D-219, D-220): CPT-1 give (idempotent, offline replay, rate limit), CPT-2 Undo,
 * CPT-3 totals, CPT-15 rules, CPT-16 resets, CPT-17 history and voids (CPT-4 to CPT-6 are the reward steps of S38b), CPT-7 permissions, module switch
 * and archived classes, CPT-8 the rule 7 exception (no minus history on any classroom response).
 * Test clock: Monday 2026-11-09 Europe/Istanbul. Fictional names only.
 */
import { v7 } from 'uuid';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LESSON_AUTO_END_AFTER_MS, LESSON_IDLE_BEFORE_AUTO_END_MS } from '../../src/shared/lessonLimits.ts';
import { STARTER_RULES } from '../../src/shared/classPoints.ts';
import { sha256, stableStringify } from '../../src/server/lib/crypto.ts';
import { registeredEndpoints } from '../../src/server/lib/http.ts';
import { peaksOf, totalsOf } from '../../src/server/modules/classPoints/ledger.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { cmd, endLesson, lessonState, startLesson } from '../lesson-helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';

let env: TestEnv;
let s: School;
let kids: Array<{ id: string; fullName: string }>;
let ada: string;
let bora: string;
let cem: string;

beforeEach(async () => {
  env = await makeEnv();
  s = await buildSchool(env);
  kids = [];
  for (const fullName of ['Ada Yıldız', 'Bora Kaya', 'Cem Aksoy']) kids.push(await addStudent(s.teacherA, s.c3a.id, { fullName }));
  [ada, bora, cem] = kids.map((k) => k.id) as [string, string, string];
});
afterEach(async () => env.app.close());

const enable = (contextId = s.ctxA.id, enabled = true) => ok(s.teacherA.put(`/api/teacher/contexts/${contextId}/modules/classPoints`, { enabled }));
const rulesPath = (contextId = s.ctxA.id) => `/api/teacher/contexts/${contextId}/class-points/rules`;
const rules = async (contextId = s.ctxA.id) => (await ok(s.teacherA.get(rulesPath(contextId)))).rules as Array<{ id: string; label: { en?: string; tr?: string }; value: number; archived: boolean; icon: string }>;
const rule = async (name: string) => (await rules()).find((r) => r.label.en === name)!.id;
const state = async () => (await lessonState(s.teacherA, s.ctxA.id)).classPoints;
const view = (lessonId?: string) => ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/class-points${lessonId ? `?lessonId=${lessonId}` : ''}`));
const give = (lessonId: string, ruleId: string, studentIds: string[], extra: Record<string, unknown> = {}, meta: { opId?: string } = {}) =>
  cmd(s.teacherA, 'classPoints.give', { contextId: s.ctxA.id, lessonId, ruleId, studentIds, ...extra }, meta);
const undo = (lessonId: string, batchId: string) => cmd(s.teacherA, 'classPoints.undo', { contextId: s.ctxA.id, lessonId, batchId });
const overview = async () => (await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/class-points`))).students as Array<{ id: string; fullName: string; total: number }>;
const totalOf = async (id: string) => (await overview()).find((x) => x.id === id)!.total;
const history = (query = '') => ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/class-points/history${query}`));
const reset = (studentId: string | null) => ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/class-points/resets`, { studentId }));
const events = () => env.db.$client.prepare('select * from class_point_events order by seq').all() as Array<Record<string, unknown>>;

/** Module on, a lesson running, the three starter rules the tests use. */
async function lessonWithPoints() {
  await enable();
  const lessonId = await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
  return { lessonId, plus: await rule('Raised hand'), great: await rule('Great idea'), minus: await rule('Did not listen') };
}

describe('the module is opt-in (CPT-7)', () => {
  it('is off until the teacher turns it on: no state, no rules seeded, commands and writes refused', async () => {
    const lessonId = await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
    expect(await state()).toBeNull();
    expect(await ok(s.teacherA.get(rulesPath()))).toEqual({ enabled: false, rules: [] });
    const refused = await give(lessonId, '0190f0f0-0000-7000-8000-000000000000', [ada]);
    expect(refused).toMatchObject({ ok: false, error: { code: 'FEATURE_DISABLED' } });
    expect((await s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/class-points/resets`, { studentId: null })).status).toBeGreaterThanOrEqual(400);
    expect((await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/students/${ada}/card`))).items.map((i: { key: string }) => i.key)).not.toContain('classPoints');
  });

  it('turning it off hides it and keeps what was given', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    expect((await give(lessonId, plus, [ada])).ok).toBe(true);
    await enable(s.ctxA.id, false);
    expect(await state()).toBeNull();
    await enable();
    expect((await state()).totals).toEqual({ [ada]: 1 });
  });
});

describe('rules (CPT-15)', () => {
  it('the starter set is written once, in the class’s languages, and completed when a language is added', async () => {
    await enable();
    const list = await rules();
    expect(list.map((r) => [r.label, r.value, r.icon])).toEqual(STARTER_RULES.map((r) => [{ en: r.label.en }, r.value, r.icon]));
    expect(list.filter((r) => r.value > 0)).toHaveLength(6);
    expect(list.filter((r) => r.value < 0)).toHaveLength(3);
    expect((await rules()).map((r) => r.id)).toEqual(list.map((r) => r.id));
    await ok(s.admin.patch(`/api/admin/classes/${s.c3a.id}`, { secondLanguageEnabled: true }));
    expect((await rules())[0]!.label).toEqual({ en: 'Raised hand', tr: 'Parmak kaldırdı' });
  });

  it('values run from -10 to +10 and are never 0', async () => {
    await enable();
    for (const value of [0, 11, -11, 1.5]) expect((await s.teacherA.post(rulesPath(), { label: { en: 'Shared the paint' }, icon: 'brush', value })).status, String(value)).toBe(400);
    for (const value of [10, -10]) await ok(s.teacherA.post(rulesPath(), { label: { en: `Value ${value}` }, icon: 'brush', value }));
  });

  it('at most 8 plus and 8 minus rules are in use; removing one frees its place', async () => {
    await enable();
    for (const n of [1, 2]) await ok(s.teacherA.post(rulesPath(), { label: { en: `Extra ${n}` }, icon: 'star', value: 1 }));
    const ninth = await s.teacherA.post(rulesPath(), { label: { en: 'Extra 3' }, icon: 'star', value: 1 });
    expect(ninth.body.error.details.reason).toBe('TOO_MANY_PLUS_RULES');
    for (const n of [1, 2, 3, 4, 5]) await ok(s.teacherA.post(rulesPath(), { label: { en: `Minus ${n}` }, icon: 'bell', value: -1 }));
    expect((await s.teacherA.post(rulesPath(), { label: { en: 'Minus 6' }, icon: 'bell', value: -1 })).body.error.details.reason).toBe('TOO_MANY_MINUS_RULES');
    // Changing a plus rule into a minus one needs room there too.
    const first = (await rules())[0]!;
    expect((await s.teacherA.patch(`/api/teacher/class-points/rules/${first.id}`, { value: -1 })).body.error.details.reason).toBe('TOO_MANY_MINUS_RULES');
    await ok(s.teacherA.post(`/api/teacher/class-points/rules/${first.id}/archive`, { archived: true }));
    await ok(s.teacherA.post(rulesPath(), { label: { en: 'Extra 3' }, icon: 'star', value: 1 }));
    expect((await s.teacherA.post(`/api/teacher/class-points/rules/${first.id}/archive`, { archived: false })).body.error.details.reason).toBe('TOO_MANY_PLUS_RULES');
  });

  it('edits, order, removal and use again are saved and audited; the order must name every rule in use', async () => {
    await enable();
    const [a, b, ...rest] = await rules();
    const edited = await ok(s.teacherA.patch(`/api/teacher/class-points/rules/${a!.id}`, { label: { en: 'Put a hand up' }, value: 3, icon: 'flag' }));
    expect(edited).toMatchObject({ label: { en: 'Put a hand up' }, value: 3, icon: 'flag' });
    const order = [b!.id, a!.id, ...rest.map((r) => r.id)];
    await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/class-points/rules-order`, { ruleIds: order }));
    expect((await rules()).map((r) => r.id)).toEqual(order);
    expect((await s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/class-points/rules-order`, { ruleIds: order.slice(1) })).body.error.details.reason).toBe('RULES_CHANGED');
    await ok(s.teacherA.post(`/api/teacher/class-points/rules/${b!.id}/archive`, { archived: true }));
    expect((await rules()).at(-1)).toMatchObject({ id: b!.id, archived: true });
    const actions = (env.db.$client.prepare("select action from audit_events where action like 'classPoints.%'").all() as Array<{ action: string }>).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['classPoints.rules_seeded', 'classPoints.rule_update', 'classPoints.rules_order', 'classPoints.rule_archive']));
  });

  it('copies the rules another of the teacher’s classes has and this one does not', async () => {
    const other = await ok(s.admin.post('/api/admin/teaching-contexts', { teacherId: s.ayse.id, classId: s.c3b.id, subjectId: s.english.id }));
    await enable();
    await enable(other.id);
    await rules();
    await ok(s.teacherA.post(rulesPath(other.id), { label: { en: 'Fed the class fish' }, icon: 'fish', value: 2 }));
    const copy = await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/class-points/rules-copy`, { fromContextId: other.id }));
    expect(copy).toEqual({ added: 1, skipped: STARTER_RULES.length });
    expect((await rules()).at(-1)).toMatchObject({ label: { en: 'Fed the class fish' }, value: 2 });
    expect((await s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/class-points/rules-copy`, { fromContextId: s.ctxA.id })).body.error.details.reason).toBe('SAME_CLASS_SUBJECT');
    // Never from a class of another teacher.
    expect((await s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/class-points/rules-copy`, { fromContextId: s.ctxB.id })).status).toBe(403);
  });
});

describe('giving points (CPT-1, CPT-3)', () => {
  it('gives one or several children the rule’s value; the state has the totals, the screen’s list has this lesson’s gives', async () => {
    const { lessonId, great, minus } = await lessonWithPoints();
    const first = await give(lessonId, great, [ada, bora]);
    // The answer is an acknowledgement only: no child and no value (Astra review 2026-11-30).
    expect(first.result).toEqual({ batchId: first.opId });
    expect((await give(lessonId, minus, [ada])).ok).toBe(true);
    const st = await state();
    expect(st.totals).toEqual({ [ada]: 1, [bora]: 2 });
    const v = await view(lessonId);
    expect(v.gives.map((g: { value: number; undoable: boolean }) => [g.value, g.undoable])).toEqual([[-1, true], [2, true]]);
    expect(v.gives[0]).toMatchObject({ label: { en: 'Did not listen' }, studentIds: [ada] });
    expect(v.pointRules).toHaveLength(STARTER_RULES.length);
    // The rules are not in the polled state, and never a rule of another class (CPT-8).
    expect(st).not.toHaveProperty('pointRules');
  });

  it('a total never goes below 0: a minus at 0 is recorded and takes nothing', async () => {
    const { lessonId, plus, minus } = await lessonWithPoints();
    await give(lessonId, minus, [cem]);
    expect((await state()).totals).toEqual({});
    await give(lessonId, plus, [cem]);
    expect(await totalOf(cem)).toBe(1);
    expect(events().map((e) => e.value)).toEqual([-1, 1]);
  });

  it('re-sending the same command gives once; a give queued offline keeps the time of the tap', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    const tapped = env.clock.t;
    env.clock.t += 5 * 60_000;
    const opId = v7();
    const a = await give(lessonId, plus, [ada], { givenAt: tapped }, { opId });
    const b = await give(lessonId, plus, [ada], { givenAt: tapped }, { opId });
    expect([a.replayed, b.replayed]).toEqual([false, true]);
    expect(await totalOf(ada)).toBe(1);
    // Five minutes old when it arrived: no 30-second line for it, but it is the lesson's last plus.
    expect((await state()).recent).toEqual([]);
    expect((await state()).lastPlus).toMatchObject({ batchId: opId, ageMs: 5 * 60_000 });
    // A time in the future is not believed (it counts as now).
    await give(lessonId, plus, [bora], { givenAt: env.clock.t + 60_000 });
    expect((await state()).recent[0]).toMatchObject({ studentIds: [bora], ageMs: 0 });
    // Ledger order: one number per row, in the order the server applied them (D-219).
    expect(events().map((e) => e.seq)).toEqual([1, 2]);
  });

  it('leaves out absent children, and refuses a give that has nobody left', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    await ok(s.teacherA.post('/api/commands', { commands: [{ opId: v7(), type: 'attendance.setDaily', contextId: s.ctxA.id, lessonId, payload: { contextId: s.ctxA.id, lessonId, studentId: cem, status: 'absent' } }] }));
    await give(lessonId, plus, [ada, cem]);
    expect(events().map((e) => e.student_id)).toEqual([ada]);
    expect(await give(lessonId, plus, [cem])).toMatchObject({ ok: false, error: { reason: 'STUDENT_ABSENT' } });
  });

  it('refuses a removed rule, a rule of another class, a child of another class and an ended lesson', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    const outsider = await addStudent(s.teacherB, s.c3b.id, { fullName: 'Oya Demir' });
    expect(await give(lessonId, plus, [outsider.id])).toMatchObject({ ok: false, error: { reason: 'STUDENT_NOT_IN_CLASS' } });
    await ok(s.teacherA.post(`/api/teacher/class-points/rules/${plus}/archive`, { archived: true }));
    expect(await give(lessonId, plus, [ada])).toMatchObject({ ok: false, error: { reason: 'RULE_NOT_AVAILABLE' } });
    const other = await rule('Great idea');
    expect((await cmd(s.teacherB, 'classPoints.give', { contextId: s.ctxA.id, lessonId, ruleId: other, studentIds: [ada] })).ok).toBe(false);
    await endLesson(s.teacherA, s.ctxA.id, lessonId);
    expect(await give(lessonId, other, [ada])).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    expect(await totalOf(ada)).toBe(0);
  });

  it('stops a runaway button: 100 gives within 10 minutes, then wait', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    for (let i = 0; i < 100; i++) expect((await give(lessonId, plus, [ada])).ok).toBe(true);
    expect(await give(lessonId, plus, [ada])).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED', reason: 'TOO_MANY_GIVES' } });
    env.clock.t += 10 * 60_000;
    expect((await give(lessonId, plus, [ada])).ok).toBe(true);
  });

  it('totals count across lessons; a lesson lists only its own gives', async () => {
    const { lessonId, great, minus } = await lessonWithPoints();
    await give(lessonId, great, [ada]);
    await give(lessonId, minus, [bora]);
    await endLesson(s.teacherA, s.ctxA.id, lessonId);
    expect(await state()).toBeNull();
    const next = await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
    const st = await state();
    expect(st.totals).toEqual({ [ada]: 2 });
    expect(st.recent).toEqual([]);
    expect(st.lastPlus).toBeNull();
    expect((await view(next)).gives).toEqual([]);
    expect((await view(lessonId)).gives).toEqual([]);
  });
});

describe('what the classroom and the teacher area serve (CPT-3, CPT-7)', () => {
  it('the lesson state carries totals of the children in the class only, not of a child who left', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    await give(lessonId, plus, [ada, bora]);
    expect((await state()).totals).toEqual({ [ada]: 1, [bora]: 1 });
    await ok(s.admin.post(`/api/admin/students/${bora}/deactivate`));
    expect((await state()).totals).toEqual({ [ada]: 1 });
    expect((await overview()).map((x) => x.id)).not.toContain(bora);
  });

  it('with the module off the overview, history, void and reset Undo serve nothing', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    const g = await give(lessonId, plus, [ada]);
    const line = (await history()).lines[0].eventId as string;
    const one = await reset(ada);
    await enable(s.ctxA.id, false);
    for (const r of [
      await s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/class-points`),
      await s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/class-points/history`),
      await s.teacherA.post(`/api/teacher/class-points/events/${line}/void`, { reason: 'Mistake' }),
      await s.teacherA.post(`/api/teacher/class-points/resets/${one.batchId}/undo`, {}),
    ]) {
      expect(r.status).toBeGreaterThanOrEqual(400);
      expect(r.body.error.code).toBe('FEATURE_DISABLED');
    }
    expect(g.ok).toBe(true);
    await enable();
    expect((await history()).lines).toHaveLength(1);
  });

  it('a give is audited in the same transaction, naming who it was for', async () => {
    const { lessonId, great } = await lessonWithPoints();
    const g = await give(lessonId, great, [ada, bora]);
    const rows = env.db.$client.prepare("select entity_id, op_id, after_json from audit_events where action = 'classPoints.give'").all() as Array<{ entity_id: string; op_id: string | null; after_json: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entity_id: g.opId, op_id: g.opId });
    expect(JSON.parse(rows[0]!.after_json)).toMatchObject({ lessonId, value: 2, studentIds: [ada, bora] });
    // A refused give leaves no ledger row and no audit line.
    await give(lessonId, '0190f0f0-0000-7000-8000-000000000000', [ada]);
    expect(env.db.$client.prepare("select count(*) as n from audit_events where action = 'classPoints.give'").get()).toEqual({ n: 1 });
    expect(events()).toHaveLength(2);
  });
});

describe('Undo (CPT-2)', () => {
  it('takes the whole give back, once; the lines stay, voided, and it is audited', async () => {
    const { lessonId, great } = await lessonWithPoints();
    const g = await give(lessonId, great, [ada, bora]);
    expect((await undo(lessonId, g.result.batchId)).result).toEqual({ batchId: g.opId, alreadyUndone: false });
    expect((await undo(lessonId, g.result.batchId)).result).toEqual({ batchId: g.opId, alreadyUndone: true });
    expect((await state()).totals).toEqual({});
    expect((await view(lessonId)).gives).toEqual([]);
    expect(events().every((e) => e.voided_at !== null && e.void_reason === null)).toBe(true);
    expect(env.db.$client.prepare("select count(*) as n from audit_events where action = 'classPoints.undo'").get()).toEqual({ n: 1 });
  });

  it('works for 10 minutes', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    const g = await give(lessonId, plus, [ada]);
    env.clock.t += 10 * 60_000 + 1;
    expect(await undo(lessonId, g.result.batchId)).toMatchObject({ ok: false, error: { reason: 'POINTS_UNDO_PASSED' } });
    expect(await totalOf(ada)).toBe(1);
  });

  it('the 10 minutes are the server’s: a device clock cannot stretch them, and a late Undo is refused while the give stays (CPT-2)', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    const g = await give(lessonId, plus, [ada]);
    const tapped = env.clock.t + 9 * 60_000;
    env.clock.t += 20 * 60_000;
    // A device clock that runs behind (or lies) says "9 minutes after the give": it counts for nothing, and a
    // payload field naming a tap time is not part of the contract any more.
    const raw = (payload: Record<string, unknown>, clientTime?: number) =>
      ok(s.teacherA.post('/api/commands', { commands: [{ opId: v7(), type: 'classPoints.undo', contextId: s.ctxA.id, lessonId, ...(clientTime === undefined ? {} : { clientTime }), payload: { contextId: s.ctxA.id, lessonId, batchId: g.result.batchId, ...payload } }] })).then((r) => r.results[0]);
    expect(await raw({}, tapped)).toMatchObject({ ok: false, error: { reason: 'POINTS_UNDO_PASSED' } });
    expect(await raw({ undoneAt: tapped }, tapped)).toMatchObject({ ok: false, error: { reason: 'POINTS_UNDO_PASSED' } });
    // The give stays: its points still count, the screen's list still has it (no Undo button), the teacher area can void it.
    expect(await totalOf(ada)).toBe(1);
    const listed = (await view(lessonId)).gives;
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ batchId: g.result.batchId, undoable: false });
    const line = (await history()).lines[0].eventId as string;
    await ok(s.teacherA.post(`/api/teacher/class-points/events/${line}/void`, { reason: 'Given by mistake' }));
    expect(await totalOf(ada)).toBe(0);
  });

  it('a give tapped offline counts its 10 minutes from when it arrived, not from the tap time it claimed', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    const tapped = env.clock.t;
    env.clock.t += 15 * 60_000;
    const g = await give(lessonId, plus, [ada], { givenAt: tapped });
    expect((await view(lessonId)).gives[0]).toMatchObject({ batchId: g.result.batchId, undoable: true });
    env.clock.t += 9 * 60_000;
    expect((await undo(lessonId, g.result.batchId)).ok).toBe(true);
    expect(await totalOf(ada)).toBe(0);
  });

  it('only a give of the running lesson', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    const g = await give(lessonId, plus, [ada]);
    await endLesson(s.teacherA, s.ctxA.id, lessonId);
    const next = await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
    expect(await undo(next, g.result.batchId)).toMatchObject({ ok: false, error: { reason: 'GIVE_NOT_IN_LESSON' } });
  });
});

describe('history and voids (CPT-17)', () => {
  it('lists every line with name filters; a void needs a reason, is audited and leaves the classroom list', async () => {
    const { lessonId, great, minus } = await lessonWithPoints();
    await give(lessonId, great, [bora, ada]);
    await give(lessonId, minus, [bora]);
    const all = await history();
    expect(all.lines.map((l: { fullName: string; value: number }) => [l.fullName, l.value])).toEqual([
      ['Bora Kaya', -1],
      ['Ada Yıldız', 2],
      ['Bora Kaya', 2],
    ]);
    expect((await history(`?studentId=${ada}`)).lines).toHaveLength(1);
    expect((await history('?sign=minus')).lines).toHaveLength(1);
    const line = all.lines[0].eventId as string;
    const path = `/api/teacher/class-points/events/${line}/void`;
    expect((await s.teacherA.post(path, { reason: 'x' })).status).toBe(400);
    expect((await s.teacherB.post(path, { reason: 'Wrong child' })).status).toBe(403);
    await ok(s.teacherA.post(path, { reason: 'Wrong child' }));
    expect((await s.teacherA.post(path, { reason: 'Again' })).body.error.details.reason).toBe('POINT_ALREADY_VOIDED');
    expect(await totalOf(bora)).toBe(2);
    expect((await history()).lines[0]).toMatchObject({ voidReason: 'Wrong child' });
    expect((await view(lessonId)).gives.map((g: { value: number }) => g.value)).toEqual([2]);
    expect(env.db.$client.prepare("select count(*) as n from audit_events where action = 'classPoints.void'").get()).toEqual({ n: 1 });
  });
});

describe('resets (CPT-16)', () => {
  it('review: a total read for one child (the classroom card) equals the same child in the whole class, with a reset and a floor at 0', async () => {
    const { lessonId, great, plus, minus } = await lessonWithPoints();
    await give(lessonId, great, [ada, bora, cem]);
    await reset(ada);
    await give(lessonId, plus, [ada, bora]);
    await give(lessonId, minus, [cem]);
    await give(lessonId, minus, [cem]);
    await give(lessonId, minus, [cem]);
    await give(lessonId, minus, [cem]);
    const whole = totalsOf(env.db, s.ctxA.id);
    for (const id of [ada, bora, cem]) {
      expect(totalsOf(env.db, s.ctxA.id, [id]).get(id)).toBe(whole.get(id));
      expect(peaksOf(env.db, s.ctxA.id, [id]).get(id)).toBe(peaksOf(env.db, s.ctxA.id).get(id));
    }
    expect([whole.get(ada), whole.get(bora), whole.get(cem)]).toEqual([1, 3, 0]);
    expect([...totalsOf(env.db, s.ctxA.id, [ada]).keys()]).toEqual([ada]);
  });

  it('one child or the whole class starts again from 0; the history stays; Undo within 10 minutes', async () => {
    const { lessonId, great, plus } = await lessonWithPoints();
    await give(lessonId, great, [ada, bora]);
    const one = await reset(ada);
    expect(one.students).toBe(1);
    expect([await totalOf(ada), await totalOf(bora)]).toEqual([0, 2]);
    await give(lessonId, plus, [ada, bora]);
    const all = await reset(null);
    expect(all.students).toBe(3);
    expect((await overview()).map((x) => x.total)).toEqual([0, 0, 0]);
    expect((await history()).lines).toHaveLength(4);
    expect((await history()).resets.map((r: { students: number; fullName: string | null }) => [r.students, r.fullName])).toEqual([
      [3, null],
      [1, 'Ada Yıldız'],
    ]);
    const undoPath = (batchId: string) => `/api/teacher/class-points/resets/${batchId}/undo`;
    expect((await s.teacherB.post(undoPath(all.batchId), {})).status).toBe(403);
    await ok(s.teacherA.post(undoPath(all.batchId), {}));
    await ok(s.teacherA.post(undoPath(all.batchId), {}));
    expect([await totalOf(ada), await totalOf(bora)]).toEqual([1, 3]);
    env.clock.t += 10 * 60_000 + 1;
    expect((await s.teacherA.post(undoPath(one.batchId), {})).body.error.details.reason).toBe('POINTS_RESET_UNDO_PASSED');
    const actions = (env.db.$client.prepare("select action from audit_events where action like 'classPoints.reset%'").all() as Array<{ action: string }>).map((r) => r.action);
    expect(actions).toEqual(['classPoints.reset', 'classPoints.reset', 'classPoints.reset_undo']);
  });
});

describe('permissions and read-only years (CPT-7)', () => {
  it('another teacher and an administrator reach nothing; rules, resets and history need the PIN', async () => {
    await enable();
    await rules();
    for (const path of [rulesPath(), `/api/teacher/contexts/${s.ctxA.id}/class-points`, `/api/teacher/contexts/${s.ctxA.id}/class-points/history`]) {
      expect((await s.teacherB.get(path)).status).toBe(403);
      expect((await s.admin.get(path)).status).toBe(403);
    }
    const first = (await rules())[0]!;
    const firstRule = first.id;
    expect((await s.teacherB.patch(`/api/teacher/class-points/rules/${first.id}`, { value: 2 })).status).toBe(403);
    expect((await s.teacherA.post('/api/auth/pin', { currentPassword: 'correct-horse-battery', pin: '2468' })).status).toBe(200);
    expect((await s.teacherA.post('/api/classroom/enter')).status).toBe(200);
    expect((await s.teacherA.get(rulesPath())).status).toBe(423);
    expect((await s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/class-points/resets`, { studentId: null })).status).toBe(423);
    // Giving needs no PIN.
    const lessonId = await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
    const ruleId = firstRule;
    expect((await give(lessonId, ruleId, [ada])).ok).toBe(true);
    // The give screen's own GET is classroom access: it works while locked, and only for the owner.
    expect((await view(lessonId)).pointRules).toHaveLength(STARTER_RULES.length);
    expect((await s.teacherB.get(`/api/classroom/contexts/${s.ctxA.id}/class-points`)).status).toBe(403);
  });

  it('an archived class refuses every write', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    const g = await give(lessonId, plus, [ada]);
    const line = (await history()).lines[0].eventId as string;
    await endLesson(s.teacherA, s.ctxA.id, lessonId);
    await ok(s.admin.post(`/api/admin/classes/${s.c3a.id}/archive`, {}));
    for (const r of [
      await s.teacherA.post(rulesPath(), { label: { en: 'Late rule' }, icon: 'star', value: 1 }),
      await s.teacherA.post(`/api/teacher/class-points/events/${line}/void`, { reason: 'Too late' }),
      await s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/class-points/resets`, { studentId: null }),
    ])
      expect(r.status).toBe(409);
    expect((await give(lessonId, plus, [ada])).ok).toBe(false);
    expect(g.ok).toBe(true);
  });
});

describe('erasing a student (CPT-7, D-109)', () => {
  it('removes the child’s points, history and resets and leaves the others', async () => {
    const { lessonId, plus, minus } = await lessonWithPoints();
    await give(lessonId, plus, [ada, bora]);
    await give(lessonId, minus, [ada]);
    await reset(ada);
    await give(lessonId, plus, [ada]);
    expect(env.db.$client.prepare('select count(*) n from class_point_events where student_id = ?').get(ada)).toEqual({ n: 3 });
    await ok(s.admin.post(`/api/admin/students/${ada}/deactivate`));
    const preview = await ok(s.admin.get(`/api/admin/students/${ada}/erase`));
    expect(preview.tables.map((t: any) => t.table)).toEqual(expect.arrayContaining(['class_point_events', 'class_point_resets']));
    await ok(s.admin.post(`/api/admin/students/${ada}/erase`, { confirm: 'Ada Yıldız' }));
    expect(env.db.$client.prepare('select count(*) n from class_point_events where student_id = ?').get(ada)).toEqual({ n: 0 });
    expect(env.db.$client.prepare('select count(*) n from class_point_resets where student_id = ?').get(ada)).toEqual({ n: 0 });
    expect(await totalOf(bora)).toBe(1);
  });
});

describe('rule 7 exception: minus points on classroom screens (CPT-8, D-220)', () => {
  const MARK = 'ZQXOLDMINUS';
  const addMinusRule = async () => (await ok(s.teacherA.post(rulesPath(), { label: { en: MARK }, icon: 'bell', value: -1 }))).id as string;
  /**
   * EVERY classroom-access GET contract of the registry (so a new classroom read is scanned without anyone
   * remembering to add it), plus the teacher `contexts` list the board also reads. Path parameters take the
   * ids of this test; a `lessonId` the contract accepts as input goes in the query.
   */
  const classroomPaths = (lessonId: string, endedLessonId?: string) => {
    const seen = new Set<string>();
    const found: string[] = [];
    for (const e of registeredEndpoints) {
      if (e.method !== 'GET' || e.access !== 'classroom' || seen.has(e.path)) continue;
      seen.add(e.path);
      const params: Record<string, string> = { contextId: s.ctxA.id, lessonId, studentId: ada, classId: s.c3a.id };
      let path = e.path.replace(/:([A-Za-z0-9_]+)/g, (_m, k: string) => (k === 'lessonId' && e.path.includes('/lessons/') && endedLessonId ? endedLessonId : (params[k] ?? '0190f0f0-0000-7000-8000-000000000000')));
      const shape = (e.input as unknown as { shape?: Record<string, unknown> }).shape ?? {};
      const query = [...('lessonId' in shape && !e.path.includes(':lessonId') ? [`lessonId=${lessonId}`] : []), ...('contextId' in shape && !e.path.includes(':contextId') ? [`contextId=${s.ctxA.id}`] : [])];
      if (query.length) path += `?${query.join('&')}`;
      found.push(path);
    }
    return [...found, '/api/teacher/contexts'];
  };
  /** The two classroom reads that may carry a minus line: the polled lesson state and the module's own list. */
  const mayHoldMinus = (path: string) => path.split('?')[0]!.endsWith('/lesson') || path.split('?')[0]!.endsWith('/class-points');
  const numbersIn = (value: unknown): number[] => (typeof value === 'number' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(numbersIn) : []);

  it('a minus appears in exactly three places: the lesson state for 30 seconds, and the running lesson’s give list; nowhere else, never from an earlier lesson', async () => {
    await enable();
    const old = await addMinusRule();
    const first = await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
    await give(first, await rule('Great idea'), [ada]);
    const g = await give(first, old, [ada]);
    // Place 1 and 3 while it is fresh and the lesson runs.
    expect(JSON.stringify((await state()).recent)).toContain(MARK);
    expect(JSON.stringify((await view(first)).gives)).toContain(MARK);
    // Everything else on a classroom screen: no minus name, no minus count, in the polled lesson state only inside `classPoints.recent`.
    const lesson = await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/lesson`));
    expect(JSON.stringify({ ...lesson, classPoints: undefined })).not.toContain(MARK);
    expect(Object.keys(lesson.classPoints).sort()).toEqual(['lastPlus', 'reached', 'reachedIds', 'recent', 'steps', 'totals']);
    const everyRead = classroomPaths(first);
    expect(everyRead.length).toBeGreaterThan(8);
    expect(everyRead.some((x) => x.includes('/class-points'))).toBe(true);
    // Every scanned read must really ANSWER (a refusal body proves nothing about what it would carry), except these file
    // reads, which answer 404 here only because this test uploaded no such file: each is listed with its reason.
    const NOTHING_UPLOADED: Array<[(path: string) => boolean, string]> = [
      [(p) => p.includes('/homework/') && p.endsWith('/check'), 'a check of a homework item this test never created'],
      [(p) => p.endsWith('/time-up-clip'), 'no time-up clip uploaded'],
      [(p) => p.includes('/students/') && p.endsWith('/photo'), 'no student photo uploaded'],
      [(p) => p.includes('/students/') && p.endsWith('/avatar-picture'), 'no avatar picture uploaded'],
      [(p) => p.includes('/class-points/characters/pictures/') && p.endsWith('/image'), 'a character picture id that does not exist'],
    ];
    const scanned = everyRead.filter((x) => !mayHoldMinus(x));
    const unexpected: string[] = [];
    for (const path of scanned) {
      const res = await s.teacherA.get(path);
      const skip = NOTHING_UPLOADED.find(([matches]) => matches(path.split('?')[0]!));
      if (skip ? res.status !== 404 : res.status !== 200) unexpected.push(`${res.status} ${path}`);
      expect(JSON.stringify(res.body), path).not.toContain(MARK);
    }
    expect(unexpected, 'every scanned read answers 200 (or is a listed skip that answers 404)').toEqual([]);
    expect(scanned.length - NOTHING_UPLOADED.length).toBeGreaterThan(8);
    // 31 seconds later the lesson state has no line of it; only the running lesson's list still does.
    env.clock.t += 31_000;
    expect(JSON.stringify(await state())).not.toContain(MARK);
    expect((await state()).totals).toEqual({ [ada]: 1 });
    expect(JSON.stringify((await view(first)).gives)).toContain(MARK);
    expect(g.ok).toBe(true);
    await endLesson(s.teacherA, s.ctxA.id, first);
    // The rule itself goes away too, so its name can only come from the child's old line.
    await ok(s.teacherA.post(`/api/teacher/class-points/rules/${old}/archive`, { archived: true }));
    const second = await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
    for (const path of classroomPaths(second, first)) expect(JSON.stringify((await s.teacherA.get(path)).body), path).not.toContain(MARK);
    // The module's own GET: another lesson, or the ended one, lists nothing.
    for (const id of [first, second, undefined]) expect(JSON.stringify(await view(id)), String(id)).not.toContain(MARK);
    expect((await view(first)).gives).toEqual([]);
    const card = await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/students/${ada}/card`));
    expect(card.items.find((i: { key: string }) => i.key === 'classPoints')).toEqual({ key: 'classPoints', data: { total: 1, next: null, rewards: [] } });
    const st = await state();
    expect(st.recent).toEqual([]);
    expect(Object.values(st.totals as Record<string, number>).every((n) => n >= 0)).toBe(true);
  });

  it('a line taken back with Undo or voided in the teacher area is no longer in the lesson state', async () => {
    await enable();
    const minus = await addMinusRule();
    const lessonId = await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
    const g = await give(lessonId, minus, [bora]);
    expect((await state()).recent).toHaveLength(1);
    await undo(lessonId, g.result.batchId);
    expect(JSON.stringify(await state())).not.toContain(MARK);
    expect((await view(lessonId)).gives).toEqual([]);
  });

  it('the classroom card allow-list and the polled state carry no negative number', async () => {
    const { lessonId, plus, minus } = await lessonWithPoints();
    await give(lessonId, minus, [ada]);
    await give(lessonId, plus, [ada]);
    await give(lessonId, minus, [ada]);
    await give(lessonId, minus, [ada]);
    const card = await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/students/${ada}/card`));
    expect(card.items.find((i: { key: string }) => i.key === 'classPoints')).toEqual({ key: 'classPoints', data: { total: 0, next: null, rewards: [] } });
    // Totals never go below 0 and the minus line is not a number on the card; once the 30 seconds are over
    // the whole polled state holds no negative number at all (ids are not numbers, so nothing else can match).
    expect(numbersIn((await state()).totals).every((n) => n >= 0)).toBe(true);
    expect(numbersIn(card.items.find((i: { key: string }) => i.key === 'classPoints')).every((n) => n >= 0)).toBe(true);
    env.clock.t += 31_000;
    const later = await state();
    expect(later.recent).toEqual([]);
    expect(numbersIn(later).filter((n) => n < 0)).toEqual([]);
  });

  it('the history of lines is teacher access only', async () => {
    await enable();
    expect((await s.teacherA.post('/api/auth/pin', { currentPassword: 'correct-horse-battery', pin: '2468' })).status).toBe(200);
    expect((await s.teacherA.post('/api/classroom/enter')).status).toBe(200);
    expect((await s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/class-points/history`)).status).toBe(423);
  });
});

describe('second review (Astra, 2026-11-30): the ledger stays sound (CPT-1, CPT-2, CPT-3, CPT-7)', () => {
  const eraseChild = async (id: string, fullName: string) => {
    await ok(s.admin.post(`/api/admin/students/${id}/deactivate`));
    await ok(s.admin.post(`/api/admin/students/${id}/erase`, { confirm: fullName }));
  };

  it('erasing the child whose row held the highest number never lets a later give fall under another child’s reset (CPT-7, D-109)', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    await give(lessonId, plus, [ada]); // seq 1
    await give(lessonId, plus, [bora]); // seq 2
    await reset(ada); // boundary 2
    await eraseChild(bora, 'Bora Kaya');
    expect(await totalOf(ada)).toBe(0);
    await give(lessonId, plus, [ada]);
    expect(await totalOf(ada)).toBe(1);
    // The numbers are never reused: the new row is above the boundary, and the durable counter says so.
    expect(events().map((e) => e.seq)).toEqual([1, 3]);
    expect(env.db.$client.prepare('select last_seq from class_point_seq where context_id = ?').get(s.ctxA.id)).toEqual({ last_seq: 3 });
  });

  it('the durable counter alone keeps a number from coming back after its row was erased', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    await give(lessonId, plus, [ada]);
    await give(lessonId, plus, [bora]);
    await eraseChild(bora, 'Bora Kaya');
    await give(lessonId, plus, [cem]);
    expect(events().map((e) => e.seq)).toEqual([1, 3]);
  });

  it('a give queued with the value seen at the tap is refused when the rule has changed since (a +1 that became a -1 never deducts)', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    await ok(s.teacherA.patch(`/api/teacher/class-points/rules/${plus}`, { value: -1 }));
    const stale = await give(lessonId, plus, [ada], { ruleValue: 1 });
    expect(stale).toMatchObject({ ok: false, error: { code: 'CONFLICT', reason: 'RULE_CHANGED' } });
    expect(events()).toEqual([]);
    expect((await give(lessonId, plus, [ada], { ruleValue: -1 })).ok).toBe(true);
    expect(await totalOf(ada)).toBe(0);
    expect(events().map((e) => e.value)).toEqual([-1]);
  });

  it('third pass H1: a success row stored BEFORE the acknowledgement-only result (children and a minus value) is projected to the acknowledgement on a replay', async () => {
    const { lessonId, minus } = await lessonWithPoints();
    const opId = v7();
    await give(lessonId, minus, [ada], {}, { opId });
    // The state of a database upgraded from before the fix: the stored success row still names the child and the deduction.
    env.db.$client.prepare('update command_log set result_json = ? where op_id = ?').run(JSON.stringify({ opId, ok: true, replayed: false, result: { batchId: opId, studentIds: [ada], value: -1 } }), opId);
    await endLesson(s.teacherA, s.ctxA.id, lessonId);
    const again = await give(lessonId, minus, [ada], {}, { opId });
    expect(again).toMatchObject({ ok: true, replayed: true, result: { batchId: opId } });
    expect(again.result).toEqual({ batchId: opId });
    expect(JSON.stringify(again)).not.toContain(ada);
  });

  it('third pass H5: a give queued without the value seen at the tap is refused on its first execution (a +1 turned into a -1 never deducts), and a replay of one that already ran is acknowledged', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    await ok(s.teacherA.patch(`/api/teacher/class-points/rules/${plus}`, { value: -1 }));
    // A command queued by a version from before the check: no `ruleValue` at all.
    const old = await give(lessonId, plus, [ada], { ruleValue: undefined });
    expect(old).toMatchObject({ ok: false, error: { code: 'CONFLICT', reason: 'RULE_NOT_CONFIRMED' } });
    expect(events()).toEqual([]);
    expect(await totalOf(ada)).toBe(0);
    // The same kind of command whose FIRST execution happened before the upgrade: its stored success is answered, never run again.
    const opId = v7();
    const payload = { contextId: s.ctxA.id, lessonId, ruleId: plus, studentIds: [ada] };
    const hash = sha256(stableStringify({ type: 'classPoints.give', payload, lessonId, contextId: s.ctxA.id }));
    env.db.$client.prepare('insert into command_log (op_id, actor_key, type, request_hash, result_json, created_at) values (?, ?, ?, ?, ?, ?)').run(opId, `user:${s.ayse.id}`, 'classPoints.give', hash, JSON.stringify({ opId, ok: true, replayed: false, result: { batchId: opId, studentIds: [ada], value: 1 } }), env.clock.t);
    const replay = await give(lessonId, plus, [ada], { ruleValue: undefined }, { opId });
    expect(replay).toMatchObject({ ok: true, replayed: true, result: { batchId: opId } });
    expect(events()).toEqual([]);
  });

  it('the give list never serves a lesson that has already ended by itself (idle or past its end)', async () => {
    const { lessonId, minus } = await lessonWithPoints();
    await give(lessonId, minus, [ada]);
    expect((await view(lessonId)).gives).toHaveLength(1);
    env.clock.t += LESSON_AUTO_END_AFTER_MS + LESSON_IDLE_BEFORE_AUTO_END_MS + 1000;
    expect((await view(lessonId)).gives).toEqual([]);
  });

  it('a retried give after the lesson ended answers with the acknowledgement, never a child or a minus value', async () => {
    const { lessonId, minus } = await lessonWithPoints();
    const opId = v7();
    await give(lessonId, minus, [ada], {}, { opId });
    await endLesson(s.teacherA, s.ctxA.id, lessonId);
    const again = await give(lessonId, minus, [ada], {}, { opId });
    expect(again).toMatchObject({ ok: true, replayed: true, result: { batchId: opId } });
    expect(JSON.stringify(again)).not.toContain(ada);
    expect(JSON.stringify(again.result)).not.toContain('value');
    const stored = env.db.$client.prepare('select result_json from command_log where op_id = ?').get(opId) as { result_json: string };
    expect(stored.result_json).not.toContain(ada);
  });

  it('the 100-gives limit counts gives the server accepted in the last 10 minutes, whatever tap time a device claims', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    for (let i = 0; i < 100; i++) expect((await give(lessonId, plus, [ada])).ok).toBe(true);
    const claimed = env.clock.t - 30 * 60_000;
    expect(await give(lessonId, plus, [ada], { givenAt: claimed })).toMatchObject({ ok: false, error: { reason: 'TOO_MANY_GIVES' } });
    env.clock.t += 10 * 60_000 + 1;
    expect((await give(lessonId, plus, [ada], { givenAt: claimed })).ok).toBe(true);
  });

  it('with the module off the rules listing is empty and a copy from a disabled class is refused', async () => {
    const other = await ok(s.admin.post('/api/admin/teaching-contexts', { teacherId: s.ayse.id, classId: s.c3b.id, subjectId: s.english.id }));
    await enable();
    await enable(other.id);
    await rules(other.id);
    await enable(other.id, false);
    expect(await ok(s.teacherA.get(rulesPath(other.id)))).toEqual({ enabled: false, rules: [] });
    const copy = await s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/class-points/rules-copy`, { fromContextId: other.id });
    expect(copy.body.error.code).toBe('FEATURE_DISABLED');
    expect((await rules()).length).toBe(STARTER_RULES.length);
  });

  it('the Undo window counts from the row’s own acceptance time, so erasing another recipient or losing the command log changes nothing', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    const tapped = env.clock.t;
    env.clock.t += 5 * 60_000;
    const g = await give(lessonId, plus, [ada, bora], { givenAt: tapped });
    expect(events().every((e) => e.accepted_at === env.clock.t)).toBe(true);
    await eraseChild(bora, 'Bora Kaya');
    // The acknowledgement names nobody, so the erasure no longer takes the log row along; the row's own time decides anyway.
    env.db.$client.prepare('delete from command_log where op_id = ?').run(g.opId);
    env.clock.t += 9 * 60_000;
    expect((await view(lessonId)).gives[0]).toMatchObject({ undoable: true });
    env.clock.t += 2 * 60_000;
    expect((await view(lessonId)).gives[0]).toMatchObject({ undoable: false });
  });

  it('the polling stamp and the change lines are bound to the roster: a child deactivated with attendance off leaves them at once', async () => {
    const { lessonId, plus } = await lessonWithPoints();
    await give(lessonId, plus, [ada, bora]);
    const url = `/api/classroom/contexts/${s.ctxA.id}/lesson`;
    const first = await s.teacherA.get(url);
    expect(first.body.classPoints.totals).toEqual({ [ada]: 1, [bora]: 1 });
    expect([...first.body.classPoints.recent[0].studentIds].sort()).toEqual([ada, bora].sort());
    await ok(s.admin.post(`/api/admin/students/${bora}/deactivate`));
    const after = await s.teacherA.req('GET', url, undefined, { 'if-none-match': String(first.headers.etag) });
    expect(after.status).toBe(200);
    expect(after.body.classPoints.totals).toEqual({ [ada]: 1 });
    expect(after.body.classPoints.recent[0].studentIds).toEqual([ada]);
    expect(after.body.classPoints.lastPlus.studentIds).toEqual([ada]);
  });
});
