/**
 * End Lesson in two parts, Finish later (D-356; LES-3, SEC-3, SEC-5, PIN-1). The one 'lesson.end' command
 * with the reflection sent as null ends the lesson after its class part; the teacher part then waits in
 * the teacher area until the end of the next school day, and the same command fills it in. The class part
 * is never written twice, the reveal still happens at the end, and what is recorded in the teacher area
 * afterwards never reaches a classroom read. Europe/Istanbul (UTC+3). Fictional names only.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { v7 } from 'uuid';
import { LESSON_AUTO_END_AFTER_MS } from '../../src/shared/lessonLimits.ts';
import { sweepForgottenLessons } from '../../src/server/modules/lessons/autoEnd.ts';
import { earnedSecretTurns } from '../../src/server/modules/secret/service.ts';
import { makeEnv, type Client, type TestEnv } from '../helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';

const MIN = 60_000;
let env: TestEnv;
let s: School;
type Result = { ok: boolean; result?: any; error?: { code: string; reason?: string } };

const ref = (lessonId: string) => ({ contextId: s.ctxA.id, lessonId });
async function send(c: Client, type: string, payload: Record<string, unknown>) {
  const lessonId = payload.lessonId as string | undefined;
  const r = await ok(c.post('/api/commands', { commands: [{ opId: v7(), type, payload, contextId: s.ctxA.id, ...(lessonId ? { lessonId } : {}) }] }));
  return r.results[0] as Result;
}
const end = (lessonId: string, steps: Record<string, unknown>) => send(s.teacherA, 'lesson.end', { ...ref(lessonId), steps });
const LATER = { reflection: null };
const notices = (c: Client) => ok(c.get('/api/teacher/lesson-notices'));
const fillIn = (c: Client, lessonId: string) => c.get(`/api/teacher/lessons/${lessonId}/fill-in`);
const row = (lessonId: string) => env.db.$client.prepare('select * from lessons where id = ?').get(lessonId) as Record<string, any>;
const audits = (lessonId: string) => (env.db.$client.prepare("select after_json from audit_events where action = 'lesson.end' and entity_id = ? order by rowid").all(lessonId) as Array<{ after_json: string }>).map((r) => JSON.parse(r.after_json) as Record<string, unknown>);
const goalOutcome = (lessonId: string) => (env.db.$client.prepare('select outcome from lesson_goals where lesson_id = ?').get(lessonId) as { outcome: string | null }).outcome;
const selections = (lessonId: string) =>
  env.db.$client.prepare('select s.id, s.status, s.outcome, s.note from secret_selections s join secret_rounds r on r.id = s.round_id where r.lesson_id = ? order by s.id').all(lessonId) as Array<{ id: string; status: string; outcome: string | null; note: string | null }>;

beforeEach(async () => {
  env = await makeEnv();
  s = await buildSchool(env);
  for (const fullName of ['Ece Deniz Kaya', 'Arda Yıldız']) await addStudent(s.teacherA, s.c3a.id, { fullName });
  // Monday 9 November 2026, 09:00 in Istanbul.
  env.clock.t = Date.parse('2026-11-09T06:00:00Z');
  await s.teacherA.login('ayse.teacher');
  await s.teacherB.login('mehmet.teacher');
});
afterEach(async () => env.app.close());

async function start(o: { goal?: boolean; draw?: boolean } = {}) {
  if (o.goal) await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/lessonGoals`, { enabled: true }));
  const r = await send(s.teacherA, 'lesson.start', { contextId: s.ctxA.id, othersPresent: true, ...(o.goal ? { steps: { lessonGoal: { text: 'We can name five animals.' } } } : {}) });
  expect(r.ok).toBe(true);
  const lessonId = r.result.lessonId as string;
  if (o.draw) expect((await send(s.teacherA, 'secret.draw', ref(lessonId))).ok).toBe(true);
  env.clock.advance(40 * MIN);
  return lessonId;
}

describe('Finish later (D-356, LES-3)', () => {
  it('ends the lesson with its class part; the teacher part waits, only for its teacher, with a deadline', async () => {
    const lessonId = await start({ goal: true });
    const r = await end(lessonId, { lessonGoal: { outcome: 'reached' }, ...LATER });
    expect(r).toMatchObject({ ok: true, result: { status: 'ended', autoEnded: false, reflection: null, lessonGoal: { outcome: 'reached' } } });
    expect(row(lessonId)).toMatchObject({ status: 'ended', ended_at: env.clock.t, auto_ended_at: null, was_auto_ended: 0, reflection_json: null });
    expect(audits(lessonId)).toEqual([expect.objectContaining({ teacherPartLater: true, reflection: null })]);
    const until = Date.parse('2026-11-10T21:00:00Z');
    expect(await notices(s.teacherA)).toEqual({ running: [], autoEnded: [], toFinish: [expect.objectContaining({ lessonId, className: '3-A', fillInUntil: until })] });
    expect(await notices(s.teacherB)).toEqual({ running: [], autoEnded: [], toFinish: [] });
    expect(await ok(fillIn(s.teacherA, lessonId))).toMatchObject({ teacherPartOnly: true, fillInUntil: until, notAvailable: [] });
    expect((await fillIn(s.teacherB, lessonId)).status).toBe(404);
  });

  it('the teacher part is filled in with the same command; the class part keeps its answer; then it is closed', async () => {
    const lessonId = await start({ goal: true });
    await end(lessonId, { lessonGoal: { outcome: 'reached' }, ...LATER });
    const endedAt = row(lessonId).ended_at;
    env.clock.advance(60 * MIN);
    expect(await end(lessonId, { reflection: { rating: 3, note: ' Repeat the song ' } })).toMatchObject({ ok: true, result: { notApplied: [], reflection: { rating: 3, note: 'Repeat the song' }, lessonGoal: { outcome: 'reached' } } });
    expect(goalOutcome(lessonId)).toBe('reached');
    expect(row(lessonId)).toMatchObject({ status: 'ended', ended_at: endedAt });
    expect((await notices(s.teacherA)).toFinish).toEqual([]);
    expect((await fillIn(s.teacherA, lessonId)).status).toBe(404);
    expect(await end(lessonId, { reflection: { rating: 1 } })).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
  });

  it('a second device never writes the class part again: its answer is named, its teacher part is kept', async () => {
    const lessonId = await start({ goal: true });
    await end(lessonId, { lessonGoal: { outcome: 'reached' }, ...LATER });
    // A second Finish later, or an end that brings no teacher part, is refused as for any ended lesson.
    expect(await end(lessonId, { lessonGoal: { outcome: 'notYet' }, ...LATER })).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    expect(await end(lessonId, {})).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    expect(await end(lessonId, { lessonGoal: { outcome: 'notYet' }, reflection: { rating: 2 } })).toMatchObject({ ok: true, result: { notApplied: ['lessonGoal'], reflection: { rating: 2 } } });
    expect(goalOutcome(lessonId)).toBe('reached');
  });

  it('a normal end, empty or without steps, leaves nothing waiting', async () => {
    for (const steps of [{}, { reflection: { rating: null, note: null } }]) {
      const lessonId = await start();
      expect((await end(lessonId, steps)).ok).toBe(true);
      expect((await notices(s.teacherA)).toFinish).toEqual([]);
      expect((await fillIn(s.teacherA, lessonId)).status).toBe(404);
      expect((await s.teacherA.post(`/api/teacher/lesson-notices/${lessonId}/seen`)).status).toBe(404);
    }
  });

  it('after the next school day it is closed for good and stays not recorded; Leave it empty hides the notice before', async () => {
    const first = await start();
    await end(first, LATER);
    expect((await s.teacherB.post(`/api/teacher/lesson-notices/${first}/seen`)).status).toBe(404);
    await ok(s.teacherA.post(`/api/teacher/lesson-notices/${first}/seen`));
    expect((await notices(s.teacherA)).toFinish).toEqual([]);
    const second = await start();
    await end(second, LATER);
    env.clock.t = Date.parse('2026-11-10T21:00:00Z');
    await s.teacherA.login('ayse.teacher');
    expect((await notices(s.teacherA)).toFinish).toEqual([]);
    expect(await end(second, { reflection: { rating: 4 } })).toMatchObject({ ok: false, error: { reason: 'LESSON_FILL_IN_CLOSED' } });
    expect(row(second).reflection_json).toBeNull();
  });

  it('works on a lesson that had ended by itself while End Lesson was open: the class part is kept, the teacher part waits', async () => {
    const lessonId = await start({ goal: true, draw: true });
    env.clock.advance(LESSON_AUTO_END_AFTER_MS);
    sweepForgottenLessons(env.deps);
    expect(row(lessonId).auto_ended_at).not.toBeNull();
    expect(await end(lessonId, { lessonGoal: { outcome: 'partly' }, secretStudents: {}, ...LATER })).toMatchObject({ ok: true, result: { autoEnded: false, notApplied: [] } });
    expect(goalOutcome(lessonId)).toBe('partly');
    const n = await notices(s.teacherA);
    expect(n.autoEnded).toEqual([]);
    expect(n.toFinish).toEqual([expect.objectContaining({ lessonId })]);
    // The names were never shown: the teacher can still reveal them there, as for any lesson that ended by itself (D-230).
    expect(selections(lessonId).every((x) => x.status === 'unrevealed_abandoned')).toBe(true);
    expect(await ok(fillIn(s.teacherA, lessonId))).toMatchObject({ teacherPartOnly: true, notAvailable: [] });
    expect(await send(s.teacherA, 'secret.reveal', ref(lessonId))).toMatchObject({ ok: true, result: { acknowledged: true } });
    expect((await ok(s.teacherA.get(`/api/classroom/lessons/${lessonId}/secret`))).reveal).toBeNull();
  });
});

describe('Secret Students with Finish later (D-356; SEC-3, SEC-5, D-064, D-230)', () => {
  it('the end still reveals; null never skips that step', async () => {
    const lessonId = await start({ draw: true });
    expect((await end(lessonId, { secretStudents: null, ...LATER })).ok).toBe(true);
    expect(selections(lessonId).length).toBeGreaterThan(0);
    expect(selections(lessonId).every((x) => x.status === 'revealed')).toBe(true);
  });

  it('results and notes are added in the teacher area, and never reach a classroom read afterwards', async () => {
    const lessonId = await start({ draw: true });
    expect((await send(s.teacherA, 'secret.reveal', ref(lessonId))).ok).toBe(true);
    await end(lessonId, { secretStudents: {}, ...LATER });
    env.clock.advance(5 * MIN);
    const read = await ok(s.teacherA.get(`/api/teacher/lessons/${lessonId}/fill-in/secret`));
    const sel = read.reveal.selections[0] as { selectionId: string; student: { id: string } };
    // Only the one End Lesson command writes here: the live commands of an ended lesson stay refused.
    expect(await send(s.teacherA, 'secret.recordOutcome', { ...ref(lessonId), selectionId: sel.selectionId, outcome: 'goal_met' })).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    const saved = await end(lessonId, { secretStudents: { outcomes: [{ selectionId: sel.selectionId, outcome: 'goal_met', note: 'Spoke up twice' }] }, reflection: { rating: 4, note: null } });
    expect(saved).toMatchObject({ ok: true, result: { notApplied: [] } });
    expect(selections(lessonId).find((x) => x.id === sel.selectionId)).toMatchObject({ outcome: 'goal_met', note: 'Spoke up twice' });
    const board = await ok(s.teacherA.get(`/api/classroom/lessons/${lessonId}/secret`));
    expect(board.reveal.selections.find((x: any) => x.selectionId === sel.selectionId)).toMatchObject({ outcome: null, note: null });
    expect(JSON.stringify(board)).not.toContain('Spoke up twice');
    // Nor may an achievement that counts it be announced in front of a class.
    expect(earnedSecretTurns(env.db, sel.student.id, s.ctxA.id)).toEqual([expect.objectContaining({ late: true })]);
  });

  it('a result recorded during the lesson is still read on the board that day, as before', async () => {
    const lessonId = await start({ draw: true });
    const revealed = await send(s.teacherA, 'secret.reveal', ref(lessonId));
    const selectionId = revealed.result.selections[0].selectionId as string;
    expect((await send(s.teacherA, 'secret.recordOutcome', { ...ref(lessonId), selectionId, outcome: 'goal_met' })).ok).toBe(true);
    env.clock.advance(MIN);
    await end(lessonId, { secretStudents: {}, ...LATER });
    const board = await ok(s.teacherA.get(`/api/classroom/lessons/${lessonId}/secret`));
    expect(board.reveal.selections.find((x: any) => x.selectionId === selectionId)).toMatchObject({ outcome: 'goal_met' });
  });

  it('a locked classroom device cannot write the results (PIN-6): the reflection is saved and the results are named', async () => {
    const lessonId = await start({ draw: true });
    await end(lessonId, { secretStudents: {}, ...LATER });
    await ok(s.teacherA.post('/api/auth/pin', { currentPassword: 'correct-horse-battery', pin: '2468' }));
    await ok(s.teacherA.post('/api/classroom/enter'));
    const outcomes = [{ selectionId: selections(lessonId)[0]!.id, outcome: 'goal_met' }];
    expect(await end(lessonId, { secretStudents: { outcomes }, reflection: { rating: 3 } })).toMatchObject({ ok: true, result: { notApplied: ['secretStudents'], reflection: { rating: 3 } } });
    expect(selections(lessonId)[0]).toMatchObject({ outcome: null });
  });

  it('a round that stayed closed (the module was off at the end) is not offered and never revealed late', async () => {
    const lessonId = await start({ draw: true });
    const module = `/api/teacher/contexts/${s.ctxA.id}/modules/secretStudents`;
    await ok(s.teacherA.put(module, { enabled: false }));
    await end(lessonId, LATER);
    await ok(s.teacherA.put(module, { enabled: true }));
    expect(await ok(fillIn(s.teacherA, lessonId))).toMatchObject({ notAvailable: ['secretStudents'] });
    expect(await send(s.teacherA, 'secret.reveal', ref(lessonId))).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    expect(selections(lessonId).every((x) => x.status === 'unrevealed_abandoned')).toBe(true);
  });
});
