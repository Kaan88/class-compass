/**
 * End Lesson in two parts, Finish later (D-356; LES-3, SEC-3, SEC-5, PIN-1). The one 'lesson.end' command
 * with the reflection sent as null ends the lesson after its class part; the teacher part then waits in
 * the teacher area until the end of the next school day, and the same command fills it in. The class part
 * is never written twice, the reveal still happens at the end, and what is recorded in the teacher area
 * afterwards never reaches a classroom read. Only an answer or the fill-in page closes a waiting part; a
 * locked screen saves all or nothing. Europe/Istanbul (UTC+3). Fictional names only.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { v7 } from 'uuid';
import { LESSON_AUTO_END_AFTER_MS } from '../../src/shared/lessonLimits.ts';
import { sweepForgottenLessons } from '../../src/server/modules/lessons/autoEnd.ts';
import { earnedSecretTurns } from '../../src/server/modules/secret/service.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { makeToken, Mcp, setAi } from '../mcp-helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';

const MIN = 60_000;
let env: TestEnv;
let s: School;
type Result = { ok: boolean; result?: any; error?: { code: string; reason?: string } };

const ref = (lessonId: string) => ({ contextId: s.ctxA.id, lessonId });
async function send(c: Client, type: string, payload: Record<string, unknown>, envelope: { opId?: string; clientTime?: number } = {}) {
  const lessonId = payload.lessonId as string | undefined;
  const r = await ok(c.post('/api/commands', { commands: [{ opId: v7(), type, payload, contextId: s.ctxA.id, ...(lessonId ? { lessonId } : {}), ...envelope }] }));
  return r.results[0] as Result & { replayed?: boolean };
}
const end = (lessonId: string, steps: Record<string, unknown>, envelope: { opId?: string; clientTime?: number } = {}) => send(s.teacherA, 'lesson.end', { ...ref(lessonId), steps }, envelope);
/** Save in the teacher area's fill-in page. */
const save = (lessonId: string, steps: Record<string, unknown>) => send(s.teacherA, 'lesson.end', { ...ref(lessonId), steps, fillIn: true });
const boardSummary = (lessonId: string) => ok(s.teacherA.get(`/api/classroom/lessons/${lessonId}/summary`));
const ownSummary = (lessonId: string) => ok(s.teacherA.get(`/api/teacher/lessons/${lessonId}/summary`));
async function lock() {
  await ok(s.teacherA.post('/api/auth/pin', { currentPassword: 'correct-horse-battery', pin: '2468' }));
  await ok(s.teacherA.post('/api/classroom/enter'));
}
const unlock = () => ok(s.teacherA.post('/api/auth/pin/unlock', { pin: '2468' }));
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
    expect(r).toMatchObject({ ok: true, result: { status: 'ended', autoEnded: false, teacherPart: 'waiting', lessonGoal: { outcome: 'reached' } } });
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
    expect(await save(lessonId, { reflection: { rating: 3, note: ' Repeat the song ' } })).toMatchObject({ ok: true, result: { notApplied: [], teacherPart: 'saved', lessonGoal: { outcome: 'reached' } } });
    expect((await ownSummary(lessonId)).reflection).toEqual({ rating: 3, note: 'Repeat the song' });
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
    expect(await end(lessonId, { lessonGoal: { outcome: 'notYet' }, reflection: { rating: 2 } })).toMatchObject({ ok: true, result: { notApplied: ['lessonGoal'], teacherPart: 'saved' } });
    expect((await ownSummary(lessonId)).reflection).toEqual({ rating: 2, note: null });
    expect(goalOutcome(lessonId)).toBe('reached');
  });

  it('a normal end queued on a second device with an untouched reflection never closes a waiting part, whatever its clock says; an empty Save in the fill-in page does', async () => {
    const lessonId = await start({ draw: true });
    const queuedAt = env.clock.t;
    env.clock.advance(MIN);
    await end(lessonId, { secretStudents: {}, ...LATER });
    for (const envelope of [{ clientTime: queuedAt }, { clientTime: env.clock.t + 5 * MIN }, {}]) {
      expect(await end(lessonId, { secretStudents: {}, reflection: { rating: null, note: null } }, envelope)).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    }
    expect(row(lessonId).reflection_json).toBeNull();
    expect((await notices(s.teacherA)).toFinish).toHaveLength(1);
    // Results without a reflection from such a device are kept, and the part still waits.
    const outcomes = [{ selectionId: selections(lessonId)[0]!.id, outcome: 'goal_met' }];
    expect(await end(lessonId, { secretStudents: { outcomes }, reflection: { rating: null, note: null } })).toMatchObject({ ok: true, result: { notApplied: [], teacherPart: 'waiting' } });
    expect(selections(lessonId)[0]).toMatchObject({ outcome: 'goal_met' });
    expect(await save(lessonId, { secretStudents: {}, reflection: { rating: null, note: null } })).toMatchObject({ ok: true, result: { teacherPart: 'saved' } });
    expect((await notices(s.teacherA)).toFinish).toEqual([]);
  });

  it('a replay of Finish later changes nothing and tells the state of now', async () => {
    const lessonId = await start();
    const opId = v7();
    expect(await end(lessonId, LATER, { opId })).toMatchObject({ ok: true, result: { teacherPart: 'waiting' } });
    expect(await end(lessonId, LATER, { opId })).toMatchObject({ ok: true, replayed: true, result: { teacherPart: 'waiting' } });
    await save(lessonId, { reflection: { rating: 4, note: 'A private remark' } });
    const again = await end(lessonId, LATER, { opId });
    expect(again).toMatchObject({ ok: true, replayed: true, result: { teacherPart: 'saved' } });
    expect(JSON.stringify(again)).not.toContain('A private remark');
    expect(JSON.parse(row(lessonId).reflection_json)).toEqual({ rating: 4, note: 'A private remark' });
    expect(audits(lessonId)).toHaveLength(2);
  });

  it('a weekend and a school holiday move the deadline to the next school day', async () => {
    env.clock.t = Date.parse('2026-11-13T06:00:00Z'); // Friday
    for (const c of [s.teacherA, s.admin]) await c.login(c === s.admin ? 'root.admin' : 'ayse.teacher');
    const lessonId = await start();
    await end(lessonId, LATER);
    const until = async () => (await notices(s.teacherA)).toFinish[0].fillInUntil;
    expect(await until()).toBe(Date.parse('2026-11-16T21:00:00Z')); // the end of Monday
    await ok(s.admin.post(`/api/admin/years/${s.year.id}/closures`, { name: { en: 'Fictional Day', tr: 'Hayali Gün' }, startsOn: '2026-11-16', endsOn: '2026-11-17' }));
    expect(await until()).toBe(Date.parse('2026-11-18T21:00:00Z')); // the end of Wednesday
  });

  it('a Finish later that arrives after the deadline is accepted, and the board says the part is closed, not that it waits', async () => {
    const lessonId = await start();
    const saved = env.clock.t;
    env.clock.t = Date.parse('2026-11-11T07:00:00Z');
    await s.teacherA.login('ayse.teacher');
    sweepForgottenLessons(env.deps);
    expect(await end(lessonId, LATER, { clientTime: saved })).toMatchObject({ ok: true, result: { teacherPart: 'closed' } });
    expect((await boardSummary(lessonId)).teacherPart).toBe('closed');
    expect((await notices(s.teacherA)).toFinish).toEqual([]);
  });

  it('an archived class is read-only: nothing is offered, for a part left for later and for a lesson that ended by itself', async () => {
    const later = await start();
    await end(later, LATER);
    const auto = await start();
    env.clock.advance(LESSON_AUTO_END_AFTER_MS);
    sweepForgottenLessons(env.deps);
    expect(await notices(s.teacherA)).toMatchObject({ autoEnded: [{ lessonId: auto }], toFinish: [{ lessonId: later }] });
    env.db.$client.prepare('update classes set archived_at = ? where id = ?').run(env.clock.t, s.c3a.id);
    expect(await notices(s.teacherA)).toEqual({ running: [], autoEnded: [], toFinish: [] });
    for (const id of [later, auto]) {
      const page = await fillIn(s.teacherA, id);
      expect(page.status).toBe(409);
      expect(JSON.stringify(page.body)).toContain('CLASS_ARCHIVED');
      expect(await save(id, { reflection: { rating: 2 } })).toMatchObject({ ok: false, error: { reason: 'CLASS_ARCHIVED' } });
    }
    expect((await boardSummary(later)).teacherPart).toBe('closed');
  });

  it('the rating and the note never reach a classroom read, also after a late save the same day on a locked screen (D-055, PIN-1)', async () => {
    const lessonId = await start();
    await end(lessonId, LATER);
    env.clock.advance(10 * MIN);
    await save(lessonId, { reflection: { rating: 1, note: 'A private remark' } });
    await lock();
    const board = await boardSummary(lessonId);
    expect(board.teacherPart).toBe('saved');
    expect(board).not.toHaveProperty('reflection');
    expect(JSON.stringify(board)).not.toContain('A private remark');
    expect((await s.teacherA.get(`/api/teacher/lessons/${lessonId}/summary`)).status).toBe(423);
    await unlock();
    expect((await ownSummary(lessonId)).reflection).toEqual({ rating: 1, note: 'A private remark' });
  });

  it('a late save while a new lesson of the class runs touches only its own lesson', async () => {
    const old = await start({ draw: true });
    await end(old, { secretStudents: {}, ...LATER });
    env.clock.advance(MIN);
    const fresh = await start({ draw: true });
    const before = row(fresh);
    const outcomes = [{ selectionId: selections(old)[0]!.id, outcome: 'still_practising', note: 'LATE-NOTE' }];
    expect(await save(old, { secretStudents: { outcomes }, reflection: { rating: 2, note: 'LATE-REFLECTION' } })).toMatchObject({ ok: true, result: { notApplied: [] } });
    expect(row(fresh)).toEqual(before);
    for (const url of [`contexts/${s.ctxA.id}/lesson`, `lessons/${old}/secret`, `lessons/${fresh}/secret`, `lessons/${old}/summary`, 'lessons/active']) {
      expect(JSON.stringify(await ok(s.teacherA.get(`/api/classroom/${url}`))), url).not.toMatch(/LATE-NOTE|LATE-REFLECTION|still_practising/u);
    }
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
    // A device clock three minutes slow does not refuse it.
    expect(await send(s.teacherA, 'secret.reveal', ref(lessonId), { clientTime: env.clock.t - 3 * MIN })).toMatchObject({ ok: true, result: { acknowledged: true } });
    expect((await ok(s.teacherA.get(`/api/classroom/lessons/${lessonId}/secret`))).reveal).toBeNull();
  });
});

describe('Secret Students with Finish later (D-356; SEC-3, SEC-5, D-064, D-230)', () => {
  it.each(['another display', 'overnight'] as const)('keeps an offline display’s pending answer after %s ends the lesson (BC1)', async (endedBy) => {
    const lessonId = await start({ draw: true });
    const chosen = await send(s.teacherA, 'secret.reveal', ref(lessonId));
    const selectionId = chosen.result.selections[0].selectionId as string;
    const queuedAt = env.clock.t;
    const steps = { secretStudents: { outcomes: [{ selectionId, expectedRevision: null, outcome: 'goal_met', note: 'Queued private note' }] }, reflection: { rating: 3 } };
    await lock();
    if (endedBy === 'overnight') {
      env.clock.t = Date.parse('2026-11-10T05:00:00Z');
      sweepForgottenLessons(env.deps);
      expect(row(lessonId).auto_ended_at).not.toBeNull();
    } else {
      const second = new Client(env);
      await second.login('ayse.teacher');
      expect((await send(second, 'lesson.end', { ...ref(lessonId), steps: LATER })).ok).toBe(true);
    }
    expect(await end(lessonId, steps, { clientTime: queuedAt })).toMatchObject({ ok: false, error: { reason: 'LESSON_FILL_IN_LOCKED' } });
    expect(row(lessonId).reflection_json).toBeNull();
    expect(selections(lessonId).find((x) => x.id === selectionId)).toMatchObject({ outcome: null, note: null });
    const board = () => ok(s.teacherA.get(`/api/classroom/lessons/${lessonId}/secret`));
    const before = endedBy === 'another display' ? await board() : null;
    await unlock();
    expect(await end(lessonId, steps)).toMatchObject({ ok: true, result: { notApplied: [], teacherPart: 'saved' } });
    expect(selections(lessonId).find((x) => x.id === selectionId)).toMatchObject({ outcome: 'goal_met', note: 'Queued private note' });
    // Server clock did not tick between the end and the save; late data is still private.
    if (before) expect(await board()).toEqual(before);
  });

  it.each(['phone', 'overnight'] as const)('recovers only versioned results after the phone closed the lesson (%s, R4)', async (how) => {
    const lessonId = await start({ draw: true, goal: true });
    const { result: reveal } = await send(s.teacherA, 'secret.reveal', ref(lessonId));
    const selectionId = reveal.selections[0].selectionId as string;
    const typedAt = env.clock.t;
    const phone = new Client(env);
    await phone.login('ayse.teacher');
    if (how === 'overnight') {
      env.clock.t = Date.parse('2026-11-10T05:00:00Z');
      sweepForgottenLessons(env.deps);
      expect(row(lessonId).auto_ended_at).not.toBeNull();
    }
    const phoneSteps = { reflection: { rating: 4, note: 'Phone reflection' }, lessonGoal: { outcome: 'reached' } };
    expect(await send(phone, 'lesson.end', { ...ref(lessonId), steps: phoneSteps, ...(how === 'overnight' ? { fillIn: true } : {}) })).toMatchObject({ ok: true });
    const closed = row(lessonId);
    const beforeAudits = audits(lessonId);
    const path = `/api/teacher/lessons/${lessonId}/fill-in`;
    expect((await phone.get(path)).status).toBe(404);
    expect((await s.teacherB.get(`${path}?reopen=true`)).status).toBe(404);
    expect((await s.teacherB.get(`${path}/secret?reopen=true`)).status).toBe(404);
    expect(await ok(phone.get(`${path}?reopen=true`))).toMatchObject({ closedReview: true, notAvailable: [] });
    const reopened = await ok(phone.get(`${path}/secret?reopen=true`));
    expect(reopened.reveal.selections.map((x: { selectionId: string; answerRevision: string | null }) => [x.selectionId, x.answerRevision])).toEqual(
      reveal.selections.map((x: { selectionId: string }) => [x.selectionId, null]));
    const answer = { selectionId, expectedRevision: null, outcome: 'goal_met', note: 'Display result' };
    const otherSelection = reveal.selections[1].selectionId as string;
    const extra = how === 'overnight' ? [{ selectionId: otherSelection, outcome: 'still_practising' }] : [];
    const steps = { secretStudents: { outcomes: [answer, ...extra] }, reflection: { rating: 1, note: 'Display reflection' }, lessonGoal: { outcome: 'notYet' } };
    const receipt = extra.length ? { notApplied: ['reflection', 'lessonGoal', 'secretStudents'], skippedUnversionedResults: true }
      : { notApplied: ['reflection', 'lessonGoal'] };
    expect((await send(s.teacherB, 'lesson.end', { ...ref(lessonId), steps })).ok).toBe(false);
    expect(await end(lessonId, { secretStudents: { outcomes: [{ selectionId, outcome: 'goal_met' }] } })).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    const board = async () => {
      const res = await s.teacherA.get(`/api/classroom/lessons/${lessonId}/secret`);
      expect(res.status).toBe(how === 'overnight' ? 404 : 200);
      return res.body;
    };
    const before = await board();
    await lock();
    const opId = v7();
    expect(await end(lessonId, steps, { opId, clientTime: typedAt })).toMatchObject({ ok: false, error: { reason: 'LESSON_FILL_IN_LOCKED' } });
    expect((await s.teacherA.get(`${path}?reopen=true`)).status).toBe(423);
    await unlock();
    const next = v7();
    expect(await end(lessonId, steps, { opId: next, clientTime: typedAt })).toMatchObject({ ok: true, result: receipt });
    expect(await end(lessonId, steps, { opId: next, clientTime: typedAt })).toMatchObject({ ok: true, replayed: true, result: receipt });
    expect(selections(lessonId).find((s) => s.id === selectionId)).toMatchObject({ outcome: 'goal_met', note: 'Display result' });
    expect(selections(lessonId).find((s) => s.id === otherSelection)).toMatchObject({ outcome: null, note: null });
    expect(await board()).toEqual(before);
    expect(row(lessonId)).toEqual(closed);
    expect(audits(lessonId)).toEqual(beforeAudits);
    expect(goalOutcome(lessonId)).toBe('reached');
    expect((await ownSummary(lessonId)).reflection).toEqual(phoneSteps.reflection);
    expect(env.db.$client.prepare("select count(*) as n from audit_events where action = 'secret.outcome' and entity_id = ?").get(selectionId)).toEqual({ n: 1 });
    const stale = { secretStudents: { outcomes: [{ ...answer, note: 'Changed on the other screen' }] } };
    expect(await end(lessonId, stale)).toMatchObject({ ok: false, error: { reason: 'SECRET_ANSWER_CHANGED' } });
    expect(selections(lessonId).find((s) => s.id === selectionId)).toMatchObject({ outcome: 'goal_met', note: 'Display result' });
    expect(selections(lessonId).find((s) => s.id === otherSelection)).toMatchObject({ outcome: null, note: null });

    env.clock.t = Date.parse('2026-11-11T07:00:00Z');
    await s.teacherA.login('ayse.teacher');
    expect(await end(lessonId, steps, { clientTime: typedAt })).toMatchObject({ ok: false, error: { reason: 'LESSON_FILL_IN_CLOSED' } });
    expect(row(lessonId)).toEqual(closed);
  });

  it('LES-3: acknowledges Use the saved answer on a closed lesson without writing', async () => {
    const lessonId = await start({ draw: true });
    const reveal = await send(s.teacherA, 'secret.reveal', ref(lessonId));
    const selectionId = reveal.result.selections[0].selectionId as string;
    const phone = new Client(env);
    await phone.login('ayse.teacher');
    const reflection = { rating: 3, note: 'Phone reflection' };
    expect((await send(phone, 'lesson.end', { ...ref(lessonId), steps: {
      secretStudents: { outcomes: [{ selectionId, expectedRevision: null, outcome: 'still_practising' }] }, reflection,
    } })).ok).toBe(true);
    const prior = row(lessonId);
    const results = selections(lessonId);
    const stale = { secretStudents: { outcomes: [{ selectionId, expectedRevision: null, outcome: 'goal_met' }] } };
    const empty = { secretStudents: { outcomes: [] } };
    expect(await end(lessonId, stale)).toMatchObject({ ok: false, error: { reason: 'SECRET_ANSWER_CHANGED' } });
    expect((await send(s.teacherB, 'lesson.end', { ...ref(lessonId), steps: empty })).ok).toBe(false);
    await lock();
    expect(await end(lessonId, empty)).toMatchObject({ ok: false, error: { reason: 'LESSON_FILL_IN_LOCKED' } });
    await unlock();
    const opId = v7();
    expect(await end(lessonId, empty, { opId })).toMatchObject({ ok: true, result: { notApplied: [] } });
    expect(await end(lessonId, empty, { opId })).toMatchObject({ ok: true, replayed: true, result: { notApplied: [] } });
    expect(await end(lessonId, { ...empty, reflection: { rating: 1 } })).toMatchObject({ ok: true, result: { notApplied: ['reflection'] } });
    expect(await end(lessonId, { secretStudents: {} })).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    expect(await end(lessonId, { secretStudents: { outcomes: [{ selectionId, outcome: 'goal_met' }] } }))
      .toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    expect(row(lessonId)).toEqual(prior);
    expect(selections(lessonId)).toEqual(results);
    env.clock.t = Date.parse('2026-11-11T07:00:00Z');
    await s.teacherA.login('ayse.teacher');
    expect(await end(lessonId, empty)).toMatchObject({ ok: false, error: { reason: 'LESSON_FILL_IN_CLOSED' } });
  });

  it('LES-3: the read-only Well done step is not named as an unsaved answer', async () => {
    const lessonId = await start({ draw: true });
    const reveal = await send(s.teacherA, 'secret.reveal', ref(lessonId));
    const selectionId = reveal.result.selections[0].selectionId as string;
    await end(lessonId, { reflection: { rating: 4 } });
    expect(await end(lessonId, {
      achievementsWellDone: {},
      secretStudents: { outcomes: [{ selectionId, expectedRevision: null, outcome: 'goal_met' }] },
    })).toMatchObject({ ok: true, result: { notApplied: [] } });
  });

  it('refuses a stale offline answer whole even though the teacher part is still waiting (BC1)', async () => {
    const lessonId = await start({ draw: true });
    const chosen = await send(s.teacherA, 'secret.reveal', ref(lessonId));
    const selectionId = chosen.result.selections[0].selectionId as string;
    await end(lessonId, LATER);
    const second = new Client(env);
    await second.login('ayse.teacher');
    const newer = { selectionId, expectedRevision: null, outcome: 'still_practising', note: 'Newer note' };
    expect((await send(second, 'lesson.end', { ...ref(lessonId), steps: { secretStudents: { outcomes: [newer] }, ...LATER } })).ok).toBe(true);
    const older = { ...newer, outcome: 'goal_met', note: 'Older note' };
    expect(await end(lessonId, { secretStudents: { outcomes: [older] }, reflection: { rating: 4 } })).toMatchObject({ ok: false, error: { reason: 'SECRET_ANSWER_CHANGED' } });
    expect(row(lessonId).reflection_json).toBeNull();
    expect(selections(lessonId).find((x) => x.id === selectionId)).toMatchObject({ outcome: 'still_practising', note: 'Newer note' });
    const saved = await ok(s.teacherA.get(`/api/teacher/lessons/${lessonId}/fill-in/secret`));
    const current = saved.reveal.selections.find((x: { selectionId: string }) => x.selectionId === selectionId);
    expect(current).toMatchObject({ outcome: 'still_practising', note: 'Newer note', answerRevision: expect.any(String) });
    // Keep my answer explicitly after reading this revision.
    expect(await end(lessonId, { secretStudents: { outcomes: [{ ...older, expectedRevision: current.answerRevision }] }, reflection: { rating: 4 } })).toMatchObject({ ok: true, result: { teacherPart: 'saved' } });
    expect(selections(lessonId).find((x) => x.id === selectionId)).toMatchObject({ outcome: 'goal_met', note: 'Older note' });
  });

  it('refuses the whole teacher part when Secret Students was switched off while it was open (B2)', async () => {
    const lessonId = await start({ draw: true });
    await end(lessonId, LATER);
    const selectionId = selections(lessonId)[0]!.id;
    const mod = `/api/teacher/contexts/${s.ctxA.id}/modules/secretStudents`;
    const steps = { secretStudents: { outcomes: [{ selectionId, expectedRevision: null, outcome: 'goal_met', note: 'Keep this draft' }] }, reflection: { rating: 3 } };
    await ok(s.teacherA.put(mod, { enabled: false }));
    expect(await save(lessonId, steps)).toMatchObject({ ok: false, error: { reason: 'END_STEP_DISABLED', step: 'secretStudents' } });
    expect(row(lessonId).reflection_json).toBeNull();
    expect(selections(lessonId)[0]).toMatchObject({ outcome: null, note: null });
    await ok(s.teacherA.put(mod, { enabled: true }));
    expect((await save(lessonId, steps)).ok).toBe(true);
    expect(selections(lessonId)[0]).toMatchObject({ outcome: 'goal_met', note: 'Keep this draft' });
  });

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

  it('a locked classroom device cannot write the results (PIN-6): nothing is saved, the part stays open, and the same save works once unlocked', async () => {
    const lessonId = await start({ draw: true });
    await end(lessonId, { secretStudents: {}, ...LATER });
    await lock();
    const outcomes = [{ selectionId: selections(lessonId)[0]!.id, outcome: 'goal_met' }];
    const answers = { secretStudents: { outcomes }, reflection: { rating: 3 } };
    expect(await save(lessonId, answers)).toMatchObject({ ok: false, error: { reason: 'LESSON_FILL_IN_LOCKED' } });
    // One rule, whatever it carries (owner, 2026-12-25): also a save without results.
    expect(await save(lessonId, { secretStudents: {}, reflection: { rating: 3 } })).toMatchObject({ ok: false, error: { reason: 'LESSON_FILL_IN_LOCKED' } });
    expect(selections(lessonId)[0]).toMatchObject({ outcome: null });
    expect(row(lessonId).reflection_json).toBeNull();
    await unlock();
    expect((await notices(s.teacherA)).toFinish).toHaveLength(1);
    expect(await save(lessonId, answers)).toMatchObject({ ok: true, result: { notApplied: [], teacherPart: 'saved' } });
    expect(selections(lessonId)[0]).toMatchObject({ outcome: 'goal_met' });
  });

  it('the AI tool lesson_summary gives the note only on the own day of the lesson; the teacher keeps reading it (D-055, D-161)', async () => {
    await setAi(s.admin, { mcpEnabled: true });
    try {
      const lessonId = await start();
      await end(lessonId, { reflection: { rating: 3, note: 'Repeat the weather song' } });
      const { secret } = await makeToken(s.teacherA, { scopes: ['reports:read'] });
      const read = async () => {
        const mcp = new Mcp(env, secret);
        await mcp.init();
        const r = await mcp.call('lesson_summary', { lessonId });
        expect(r.isError, r.text).toBe(false);
        return r;
      };
      expect((await read()).data.reflection).toMatchObject({ rating: 3 });
      expect((await read()).text).toContain('Repeat the weather song');
      // 00:30 the next day in Istanbul, still the same day in UTC.
      env.clock.t = Date.parse('2026-11-09T21:30:00Z');
      const next = await read();
      expect(next.data.reflection).toEqual({ rating: 3, note: null });
      expect(next.text).not.toContain('Repeat the weather song');
      await s.teacherA.login('ayse.teacher');
      expect((await ownSummary(lessonId)).reflection).toEqual({ rating: 3, note: 'Repeat the weather song' });
    } finally {
      await s.admin.login('root.admin');
      await setAi(s.admin, { mcpEnabled: false });
    }
  });

  it.each([false, true])('a versioned offline end that arrives after the deadline keeps the reflection and names skipped results (L3, disabled: %s)', async (disabled) => {
    const lessonId = await start({ draw: true });
    await end(lessonId, LATER);
    const { id: selectionId } = selections(lessonId)[0]!;
    const saved = env.clock.t;
    if (disabled) await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/secretStudents`, { enabled: false }));
    env.clock.t = Date.parse('2026-11-11T07:00:00Z');
    await s.teacherA.login('ayse.teacher');
    await lock();
    const steps = { secretStudents: { outcomes: [{ selectionId, expectedRevision: null, outcome: 'goal_met', note: 'Not saved late' }] }, reflection: { rating: 4, note: 'Made within the window' } };
    expect(await end(lessonId, steps, { clientTime: saved })).toMatchObject({ ok: true, result: { notApplied: ['secretStudents'], teacherPart: 'saved' } });
    await unlock();
    expect((await ownSummary(lessonId)).reflection).toEqual({ rating: 4, note: 'Made within the window' });
    expect(selections(lessonId)[0]).toMatchObject({ outcome: null, note: null });
  });

  it('two devices can send the same versioned answer while the teacher part is waiting (L1)', async () => {
    const lessonId = await start({ draw: true });
    await end(lessonId, LATER);
    const { id: selectionId } = selections(lessonId)[0]!;
    const steps = { ...LATER, secretStudents: { outcomes: [{ selectionId, expectedRevision: null, outcome: 'goal_met', note: 'Same note' }] } };
    const second = new Client(env);
    await second.login('ayse.teacher');
    expect(await end(lessonId, steps)).toMatchObject({ ok: true, result: { teacherPart: 'waiting' } });
    expect(await send(second, 'lesson.end', { ...ref(lessonId), steps })).toMatchObject({ ok: true, result: { teacherPart: 'waiting' } });
    expect(env.db.$client.prepare("select count(*) as n from audit_events where action = 'secret.outcome' and entity_id = ?").get(selectionId)).toEqual({ n: 1 });
  });

  it('a refused end can be reopened in the teacher area while the lesson is running, behind the PIN (L1/L2)', async () => {
    const lessonId = await start({ draw: true });
    const path = `/api/teacher/lessons/${lessonId}/fill-in`;
    expect((await s.teacherA.get(path)).status).toBe(404);
    expect((await s.teacherB.get(`${path}?reopen=true`)).status).toBe(404);
    await lock();
    expect((await s.teacherA.get(`${path}?reopen=true`)).status).toBe(423);
    await unlock();
    expect(await ok(s.teacherA.get(`${path}?reopen=true`))).toMatchObject({
      state: { lesson: { id: lessonId, status: 'active' } }, endedAt: null,
    });
  });

  it('results that were saved in time but arrive after the deadline are named; the reflection is still kept', async () => {
    const lessonId = await start({ draw: true });
    await end(lessonId, { secretStudents: {}, ...LATER });
    const saved = env.clock.t;
    env.clock.t = Date.parse('2026-11-11T07:00:00Z');
    await s.teacherA.login('ayse.teacher');
    const outcomes = [{ selectionId: selections(lessonId)[0]!.id, outcome: 'goal_met' }];
    const r = await send(s.teacherA, 'lesson.end', { ...ref(lessonId), steps: { secretStudents: { outcomes }, reflection: { rating: 3 } }, fillIn: true }, { clientTime: saved });
    expect(r).toMatchObject({ ok: true, result: { notApplied: ['secretStudents'], teacherPart: 'saved' } });
  });

  it('a "Secret star" earned by a result of this lesson is never named under "Well done!" on the display', async () => {
    const base = `/api/teacher/contexts/${s.ctxA.id}/achievements`;
    await ok(s.teacherA.post(`${base}/start`, { mode: 'fresh' }));
    await ok(s.teacherA.put(`${base}/settings`, { announce: 'endOfLesson' }));
    const lessonId = await start({ draw: true });
    const revealed = await send(s.teacherA, 'secret.reveal', ref(lessonId));
    const { selectionId, student } = revealed.result.selections[0];
    expect((await send(s.teacherA, 'secret.recordOutcome', { ...ref(lessonId), selectionId, outcome: 'goal_met' })).ok).toBe(true);
    // The badge is earned (the teacher sees it) but not announced to the class.
    expect((await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/students/${student.id}/achievements`))).awards.length).toBeGreaterThan(0);
    expect((await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/achievements?lessonId=${lessonId}`))).wellDone).toEqual([]);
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
