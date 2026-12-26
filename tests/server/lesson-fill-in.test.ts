/**
 * Filling in a forgotten lesson (S37, D-218; LES-3, RPT-5, D-155). After a lesson ended by itself the
 * teacher can still fill in End Lesson until the end of the next school day after the lesson's own
 * local day (class timezone; weekends and the holiday calendar skipped); then it is closed for good:
 * the late End Lesson is refused with LESSON_FILL_IN_CLOSED, the notice is gone by itself, the
 * notification no longer offers the flow, and what was not filled in stays not recorded. Late offline
 * commands keep the lesson's own day. The school is in Europe/Istanbul (UTC+3). Fictional names only.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { v7 } from 'uuid';
import { LESSON_AUTO_END_AFTER_MS } from '../../src/shared/lessonLimits.ts';
import { sweepForgottenLessons } from '../../src/server/modules/lessons/autoEnd.ts';
import { Client as Device, makeEnv, type Client, type TestEnv } from '../helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';

const MIN = 60_000;
let env: TestEnv;
let s: School;

beforeEach(async () => {
  env = await makeEnv();
  s = await buildSchool(env);
  for (const fullName of ['Ece Deniz Kaya', 'Arda Yıldız']) await addStudent(s.teacherA, s.c3a.id, { fullName });
});
afterEach(async () => env.app.close());

type Result = { ok: boolean; result?: any; error?: { code: string; reason?: string } };
async function cmd(c: Client, type: string, payload: unknown, meta: { lessonId?: string; contextId?: string; clientTime?: number } = {}) {
  const r = await ok(c.post('/api/commands', { commands: [{ opId: v7(), type, payload, ...meta }] }));
  return r.results[0] as Result;
}
async function cmdAs(c: Client, opId: string, type: string, payload: unknown, meta: { lessonId?: string; contextId?: string; clientTime?: number } = {}) {
  const r = await ok(c.post('/api/commands', { commands: [{ opId, type, payload, ...meta }] }));
  return r.results[0] as Result;
}
const ref = (lessonId: string) => ({ contextId: s.ctxA.id, lessonId });
/** Midnight at the end of a local Istanbul day = 21:00 UTC of that date. */
const endOfDay = (date: string) => Date.parse(`${date}T21:00:00Z`);
/** Sessions idle out after 12 h: sign in again after a jump. */
async function signInAgain() {
  await s.teacherA.login('ayse.teacher');
  await s.teacherB.login('mehmet.teacher');
  await s.admin.login('root.admin');
}
async function at(ms: number) {
  env.clock.t = ms;
  await signInAgain();
}
/** A lesson on `date` at 09:00 Istanbul that nobody ends: two hours later it ends by itself. */
async function forgotten(date: string, before?: (lessonId: string) => Promise<void>) {
  await at(Date.parse(`${date}T06:00:00Z`));
  const r = await cmd(s.teacherA, 'lesson.start', { contextId: s.ctxA.id, othersPresent: true }, { contextId: s.ctxA.id });
  expect(r.ok).toBe(true);
  const lessonId = r.result.lessonId as string;
  if (before) await before(lessonId);
  env.clock.advance(LESSON_AUTO_END_AFTER_MS);
  sweepForgottenLessons(env.deps);
  expect(row(lessonId)).toMatchObject({ status: 'ended' });
  return lessonId;
}
const lateEnd = (c: Client, lessonId: string, steps: Record<string, unknown> = { reflection: { rating: 3, note: null } }) => cmd(c, 'lesson.end', { ...ref(lessonId), steps }, ref(lessonId));
/** Save in the teacher area's fill-in page (the board's own End Lesson sends no `fillIn`). */
const saveFillIn = (c: Client, lessonId: string, steps: Record<string, unknown>, o: { opId?: string; clientTime?: number } = {}) =>
  cmdAs(c, o.opId ?? v7(), 'lesson.end', { ...ref(lessonId), steps, fillIn: true }, { ...ref(lessonId), ...(o.clientTime === undefined ? {} : { clientTime: o.clientTime }) });
const notices = (c: Client) => ok(c.get('/api/teacher/lesson-notices'));
const fillIn = (c: Client, lessonId: string) => c.get(`/api/teacher/lessons/${lessonId}/fill-in`);
const lessonItems = async (c: Client) => ((await ok(c.get('/api/teacher/notifications?group=lessons'))).items as any[]).filter((i) => i.category === 'lessonAutoEnded');
const row = (lessonId: string) => env.db.$client.prepare('select * from lessons where id = ?').get(lessonId) as Record<string, any>;

describe('the fill-in window: until the end of the next school day (S37, D-218)', () => {
  it('a Monday lesson can be filled in until Tuesday ends: the deadline in the notice, the notification and the flow', async () => {
    const lessonId = await forgotten('2026-11-09');
    const deadline = endOfDay('2026-11-10');
    const n = await notices(s.teacherA);
    expect(n.autoEnded).toEqual([expect.objectContaining({ lessonId, fillInUntil: deadline, timezone: 'Europe/Istanbul' })]);
    expect(await lessonItems(s.teacherA)).toEqual([expect.objectContaining({ fillIn: { lessonId, until: deadline } })]);
    const f = await ok(fillIn(s.teacherA, lessonId));
    expect(f).toMatchObject({ contextId: s.ctxA.id, className: '3-A', fillInUntil: deadline, notAvailable: [], state: { lesson: { id: lessonId, status: 'ended' }, today: { localDate: '2026-11-09' } } });
    expect(f.state.lesson.endSteps).toContain('reflection');
  });

  it('accepted one millisecond before the deadline, refused at it with a reason of its own; nothing is invented', async () => {
    const lessonId = await forgotten('2026-11-09');
    const other = await forgotten('2026-11-10');
    const deadline = endOfDay('2026-11-10');
    await at(deadline - 1);
    expect(await lateEnd(s.teacherA, lessonId)).toMatchObject({ ok: true, result: { id: lessonId, autoEnded: false, teacherPart: 'saved' } });
    expect(JSON.parse(row(lessonId).reflection_json)).toMatchObject({ rating: 3 });
    // The lesson now counts as ended by the teacher; its notice and its link are gone.
    expect(row(lessonId)).toMatchObject({ auto_ended_at: null });
    expect((await notices(s.teacherA)).autoEnded.map((x: any) => x.lessonId)).toEqual([other]);
    expect((await fillIn(s.teacherA, lessonId)).status).toBe(404);

    // The Tuesday lesson's own window runs to Wednesday; Monday's would be closed now.
    const third = await forgotten('2026-11-11');
    await at(endOfDay('2026-11-12'));
    expect(await lateEnd(s.teacherA, third)).toMatchObject({ ok: false, error: { code: 'CONFLICT', reason: 'LESSON_FILL_IN_CLOSED' } });
    expect(row(third)).toMatchObject({ reflection_json: null });
    expect(row(third).auto_ended_at).not.toBeNull();
  });

  it('after the deadline: the notice is gone without Got it, the flow says closed, the notification has no link', async () => {
    const lessonId = await forgotten('2026-11-09');
    await at(endOfDay('2026-11-10'));
    expect((await notices(s.teacherA)).autoEnded).toEqual([]);
    const r = await fillIn(s.teacherA, lessonId);
    expect(r.status).toBe(409);
    expect(r.body.error.details.reason).toBe('LESSON_FILL_IN_CLOSED');
    expect(await lessonItems(s.teacherA)).toEqual([expect.objectContaining({ fillIn: null })]);
    expect(await lateEnd(s.teacherA, lessonId)).toMatchObject({ ok: false, error: { reason: 'LESSON_FILL_IN_CLOSED' } });
    // Not recorded stays not recorded: the summary has no reflection and still says it ended by itself.
    expect(await ok(s.teacherA.get(`/api/classroom/lessons/${lessonId}/summary`))).toMatchObject({ autoEnded: true, teacherPart: null });
    expect(row(lessonId).reflection_json).toBeNull();
  });

  it('a Friday lesson is filled in on Monday', async () => {
    const lessonId = await forgotten('2026-11-06');
    expect((await notices(s.teacherA)).autoEnded[0]).toMatchObject({ lessonId, fillInUntil: endOfDay('2026-11-09') });
    await at(Date.parse('2026-11-08T12:00:00Z')); // Sunday
    expect((await notices(s.teacherA)).autoEnded.map((x: any) => x.lessonId)).toEqual([lessonId]);
    await at(Date.parse('2026-11-09T15:00:00Z')); // Monday 18:00
    expect(await lateEnd(s.teacherA, lessonId)).toMatchObject({ ok: true });
  });

  it('a holiday after the lesson moves the deadline to the first school day after it', async () => {
    await ok(s.admin.post(`/api/admin/years/${s.year.id}/closures`, { name: { en: 'Fictional Day', tr: 'Hayali Gün' }, startsOn: '2026-11-10', endsOn: '2026-11-11' }));
    const lessonId = await forgotten('2026-11-09');
    expect((await notices(s.teacherA)).autoEnded[0]).toMatchObject({ lessonId, fillInUntil: endOfDay('2026-11-12') });
    await at(endOfDay('2026-11-11') + 60 * MIN); // Thursday 01:00
    expect((await notices(s.teacherA)).autoEnded).toHaveLength(1);
    expect(await lateEnd(s.teacherA, lessonId)).toMatchObject({ ok: true });
  });

  it('"Got it" hides the notice but not the window: the notification still opens the flow', async () => {
    const lessonId = await forgotten('2026-11-09');
    await ok(s.teacherA.post(`/api/teacher/lesson-notices/${lessonId}/seen`, {}));
    expect((await notices(s.teacherA)).autoEnded).toEqual([]);
    expect((await lessonItems(s.teacherA))[0]).toMatchObject({ fillIn: { lessonId } });
    expect((await fillIn(s.teacherA, lessonId)).status).toBe(200);
    expect(await lateEnd(s.teacherA, lessonId)).toMatchObject({ ok: true });
    expect((await lessonItems(s.teacherA))[0]).toMatchObject({ read: true, fillIn: null });
  });

  it("another teacher gets nothing: no notice, no flow, no late end", async () => {
    const lessonId = await forgotten('2026-11-09');
    expect((await notices(s.teacherB)).autoEnded).toEqual([]);
    expect((await fillIn(s.teacherB, lessonId)).status).toBe(404);
    expect(await lessonItems(s.teacherB)).toEqual([]);
    expect((await lateEnd(s.teacherB, lessonId)).ok).toBe(false);
    expect(row(lessonId).auto_ended_at).not.toBeNull();
    expect((await s.admin.get(`/api/teacher/lessons/${lessonId}/fill-in`)).status).toBe(403);
  });

  it('the Secret Students step is offered late: no step is listed as not available (S42, D-230)', async () => {
    const lessonId = await forgotten('2026-11-09', async (id) => {
      expect((await cmd(s.teacherA, 'secret.draw', ref(id), ref(id))).ok).toBe(true);
    });
    const f = await ok(fillIn(s.teacherA, lessonId));
    expect(f.notAvailable).toEqual([]);
    expect(f.state.lesson.endSteps).toContain('secretStudents');
    expect(f.state.secret).toMatchObject({ roundExists: true, revealed: false });
  });

  it('late offline commands keep the lesson’s own day: the next day they are refused although End Lesson is still open', async () => {
    const lessonId = await forgotten('2026-11-09');
    const before = Date.parse('2026-11-09T07:00:00Z');
    await at(Date.parse('2026-11-10T07:00:00Z'));
    expect(await cmd(s.teacherA, 'lesson.setStage', { ...ref(lessonId), stageIndex: 1 }, { ...ref(lessonId), clientTime: before })).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    expect((await fillIn(s.teacherA, lessonId)).status).toBe(200);
  });

  it('without a Secret Students round the step is in neither list; a backdated save is in the audit', async () => {
    const lessonId = await forgotten('2026-11-06');
    expect((await ok(fillIn(s.teacherA, lessonId))).notAvailable).toEqual([]);
    await at(Date.parse('2026-11-10T08:00:00Z'));
    const savedAt = Date.parse('2026-11-06T12:00:00Z');
    expect(await cmd(s.teacherA, 'lesson.end', { ...ref(lessonId), steps: { secretStudents: {}, reflection: { rating: 3, note: null } } }, { ...ref(lessonId), clientTime: savedAt })).toMatchObject({ ok: true, result: { notApplied: [] } });
    const a = env.db.$client.prepare("select after_json from audit_events where action = 'lesson.end' and entity_id = ?").get(lessonId) as { after_json: string };
    expect(JSON.parse(a.after_json)).toMatchObject({ late: true, savedAt });
  });

  it('a late End Lesson judged by its arrival has no savedAt in the audit', async () => {
    const lessonId = await forgotten('2026-11-09');
    expect((await lateEnd(s.teacherA, lessonId)).ok).toBe(true);
    const a = env.db.$client.prepare("select after_json from audit_events where action = 'lesson.end' and entity_id = ?").get(lessonId) as { after_json: string };
    expect(JSON.parse(a.after_json).savedAt).toBeUndefined();
  });

  it('an End Lesson saved offline in time is applied when it arrives after the deadline; one saved after it is refused', async () => {
    const lessonId = await forgotten('2026-11-06'); // Friday: open until Monday ends
    const other = await forgotten('2026-11-06');
    await at(Date.parse('2026-11-10T08:00:00Z')); // Tuesday: past the deadline
    const savedFriday = Date.parse('2026-11-06T12:00:00Z');
    expect(await cmd(s.teacherA, 'lesson.end', { ...ref(lessonId), steps: { reflection: { rating: 4, note: null } } }, { ...ref(lessonId), clientTime: savedFriday })).toMatchObject({ ok: true, result: { teacherPart: 'saved' } });
    expect(JSON.parse(row(lessonId).reflection_json)).toMatchObject({ rating: 4 });
    const savedTuesday = Date.parse('2026-11-10T07:00:00Z');
    expect(await cmd(s.teacherA, 'lesson.end', { ...ref(other), steps: {} }, { ...ref(other), clientTime: savedTuesday })).toMatchObject({ ok: false, error: { reason: 'LESSON_FILL_IN_CLOSED' } });
    // A clientTime in the future or before the lesson is not trusted: the arrival decides.
    expect(await cmd(s.teacherA, 'lesson.end', { ...ref(other), steps: {} }, { ...ref(other), clientTime: Date.parse('2026-11-01T07:00:00Z') })).toMatchObject({ ok: false, error: { reason: 'LESSON_FILL_IN_CLOSED' } });
  });
});

/** Every table's row count and the assistant's rows as they are: a pure read changes none of it. */
function snapshot() {
  const tables = (env.db.$client.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%'").all() as Array<{ name: string }>).map((t) => t.name);
  const counts = Object.fromEntries(tables.map((t) => [t, (env.db.$client.prepare(`select count(*) as n from "${t}"`).get() as { n: number }).n]));
  return { counts, assignments: env.db.$client.prepare('select * from assistant_assignments order by id').all(), audits: env.db.$client.prepare('select count(*) as n from audit_events').get() };
}

describe('the fill-in read is a pure read (S37, D-218)', () => {
  async function filledInWithAssistant(change: (assistant: { id: string; fullName: string }) => Promise<void> | void) {
    // The board's poll during the lesson plans the week (the live path), as in class.
    const lessonId = await forgotten('2026-11-09', async () => {
      await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/lesson`));
    });
    const day = env.db.$client.prepare("select planned_student_id, actual_student_id from assistant_assignments where context_id = ? and local_date = '2026-11-09'").get(s.ctxA.id) as { planned_student_id: string; actual_student_id: string | null };
    const id = day.actual_student_id ?? day.planned_student_id;
    const fullName = (env.db.$client.prepare('select full_name from students where id = ?').get(id) as { full_name: string }).full_name;
    await at(Date.parse('2026-11-10T07:00:00Z'));
    await change({ id, fullName });
    const before = snapshot();
    const f = await ok(fillIn(s.teacherA, lessonId));
    expect(snapshot()).toEqual(before);
    return { f, assistant: { id, fullName } };
  }

  it("shows the lesson day's assistant as stored, no duties, nothing written", async () => {
    const { f, assistant } = await filledInWithAssistant(() => {});
    expect(f.state.assistant).toMatchObject({ localDate: '2026-11-09', assistant: { id: assistant.id }, responsibilities: [], checked: [], thanked: false });
  });

  it('the day’s assistant marked absent afterwards: still that day’s row as it is, nothing replaced', async () => {
    const { f, assistant } = await filledInWithAssistant(async (a) => {
      await ok(s.teacherA.put(`/api/teacher/classes/${s.c3a.id}/attendance`, { date: '2026-11-09', studentId: a.id, status: 'absent' }));
    });
    expect(f.state.assistant).toMatchObject({ localDate: '2026-11-09', assistant: { id: env.db.$client.prepare("select coalesce(actual_student_id, planned_student_id) as id from assistant_assignments where context_id = ? and local_date = '2026-11-09'").pluck().get(s.ctxA.id) } });
    expect(assistant.id).toBeTruthy();
  });

  it('the day’s assistant erased since: no assistant, no thank-you, nothing written', async () => {
    const { f } = await filledInWithAssistant(async (a) => {
      await ok(s.admin.post(`/api/admin/students/${a.id}/deactivate`));
      await ok(s.admin.post(`/api/admin/students/${a.id}/erase`, { confirm: a.fullName }));
    });
    expect(f.state.assistant).toMatchObject({ localDate: '2026-11-09', assistant: null });
  });

  it('a day without an assignment: no assistant (the thank-you is not offered) and none is invented', async () => {
    const { f } = await filledInWithAssistant(() => {
      env.db.$client.prepare("delete from assistant_assignments where context_id = ? and local_date = '2026-11-09'").run(s.ctxA.id);
    });
    expect(f.state.assistant).toMatchObject({ assistant: null, thanked: false });
    expect(env.db.$client.prepare("select count(*) as n from assistant_assignments where local_date = '2026-11-09'").get()).toEqual({ n: 0 });
  });
});

describe('Secret Students in a late End Lesson (S42, D-230; SEC-3, SEC-5, LES-3)', () => {
  const selections = (lessonId: string) =>
    env.db.$client.prepare('select s.id, s.status, s.outcome, s.note, s.student_id as studentId from secret_selections s join secret_rounds r on r.id = s.round_id where r.lesson_id = ? order by s.id').all(lessonId) as Array<{ id: string; status: string; outcome: string | null; note: string | null; studentId: string }>;
  const drawn = async (id: string) => void expect((await cmd(s.teacherA, 'secret.draw', ref(id), ref(id))).ok).toBe(true);
  const lateSecret = (c: Client, lessonId: string) => c.get(`/api/teacher/lessons/${lessonId}/fill-in/secret`);
  const auditOf = (action: string) => (env.db.$client.prepare('select after_json from audit_events where action = ?').all(action) as Array<{ after_json: string }>).map((r) => JSON.parse(r.after_json) as Record<string, unknown>);

  it('the round closed unrevealed is revealed late, in the teacher area: counts before, names after the reveal, outcomes and a note recorded', async () => {
    const lessonId = await forgotten('2026-11-09', drawn);
    const chosen = selections(lessonId);
    expect(chosen.length).toBeGreaterThan(0);
    expect(chosen.every((x) => x.status === 'unrevealed_abandoned')).toBe(true);
    await at(Date.parse('2026-11-10T07:00:00Z'));
    // A read never reveals: counts only, nobody's id or name (SEC-3).
    const before = await ok(lateSecret(s.teacherA, lessonId));
    expect(before).toEqual({ state: expect.objectContaining({ roundExists: true, revealed: false, selectedCount: chosen.length }), reveal: null });
    const raw = JSON.stringify(before);
    for (const x of chosen) expect(raw).not.toContain(x.studentId);
    expect(raw).not.toMatch(/Ece Deniz Kaya|Arda Yıldız/u);
    expect(selections(lessonId).every((x) => x.status === 'unrevealed_abandoned')).toBe(true);
    // The reveal is the teacher's command.
    const revealed = await cmd(s.teacherA, 'secret.reveal', ref(lessonId), ref(lessonId));
    expect(revealed).toMatchObject({ ok: true, result: { acknowledged: true } });
    // The command result never carries a name (D-230, second review): the names come from the PIN-gated teacher read.
    expect(JSON.stringify(revealed)).not.toMatch(/Ece Deniz Kaya|Arda Yıldız/u);
    expect(selections(lessonId).every((x) => x.status === 'revealed')).toBe(true);
    const after = await ok(lateSecret(s.teacherA, lessonId));
    expect(after.state.revealed).toBe(true);
    expect(after.reveal.selections).toHaveLength(chosen.length);
    const first = after.reveal.selections[0].selectionId as string;
    const recorded = await cmd(s.teacherA, 'secret.recordOutcome', { ...ref(lessonId), selectionId: first, outcome: 'goal_met', note: 'Spoke up twice' }, ref(lessonId));
    expect(recorded).toMatchObject({ ok: true, result: { acknowledged: true } });
    expect(JSON.stringify(recorded)).not.toContain('Spoke up twice');
    expect(selections(lessonId).find((x) => x.id === first)).toMatchObject({ outcome: 'goal_met', note: 'Spoke up twice' });
    // Saving the late End Lesson keeps it, ends the lesson as the teacher's and names nothing as "not available".
    expect(await lateEnd(s.teacherA, lessonId, { secretStudents: {}, reflection: { rating: 4, note: null } })).toMatchObject({ ok: true, result: { notApplied: [], teacherPart: 'saved' } });
    expect(JSON.parse(row(lessonId).reflection_json)).toMatchObject({ rating: 4 });
    expect(selections(lessonId).find((x) => x.id === first)).toMatchObject({ status: 'revealed', outcome: 'goal_met' });
    expect(row(lessonId)).toMatchObject({ status: 'ended', auto_ended_at: null });
    expect(auditOf('secret.reveal')).toEqual([expect.objectContaining({ late: true })]);
    // Filled in: closed for good (the reveal and outcomes too), and the read is gone.
    expect(await cmd(s.teacherA, 'secret.recordOutcome', { ...ref(lessonId), selectionId: first, outcome: 'still_practising' }, ref(lessonId))).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    expect((await lateSecret(s.teacherA, lessonId)).status).toBe(404);
  });

  it('saving an unrelated late End Lesson leaves an unrevealed round sealed: only the teacher\u2019s Reveal puts identities into history (D-230, second review)', async () => {
    const lessonId = await forgotten('2026-11-09', drawn);
    await at(Date.parse('2026-11-10T07:00:00Z'));
    const chosen = selections(lessonId);
    const r = await lateEnd(s.teacherA, lessonId, { secretStudents: { outcomes: [{ selectionId: chosen[0]!.id, outcome: 'still_practising', note: null }] }, reflection: { rating: 3, note: null } });
    // Outcomes of a round nobody revealed cannot exist; they are not written and nothing is revealed.
    expect(r).toMatchObject({ ok: true, result: { notApplied: [], teacherPart: 'saved' } });
    expect(JSON.parse(row(lessonId).reflection_json)).toMatchObject({ rating: 3 });
    const after = selections(lessonId);
    expect(after.every((x) => x.status === 'unrevealed_abandoned' && x.outcome === null)).toBe(true);
    expect(auditOf('secret.reveal')).toEqual([]);
    expect(env.db.$client.prepare('select revealed_at from secret_rounds').all()).toEqual([{ revealed_at: null }]);
  });

  it('a round the teacher revealed during the lesson only gets its outcomes late', async () => {
    const lessonId = await forgotten('2026-11-09', async (id) => {
      await drawn(id);
      expect((await cmd(s.teacherA, 'secret.reveal', ref(id), ref(id))).ok).toBe(true);
    });
    const chosen = selections(lessonId);
    expect(chosen.every((x) => x.status === 'revealed' && x.outcome === null)).toBe(true);
    const f = await ok(fillIn(s.teacherA, lessonId));
    expect(f.notAvailable).toEqual([]);
    expect((await ok(lateSecret(s.teacherA, lessonId))).reveal.selections).toHaveLength(chosen.length);
    expect(await lateEnd(s.teacherA, lessonId, { secretStudents: { outcomes: chosen.map((x) => ({ selectionId: x.id, outcome: 'goal_met' })) }, reflection: { rating: 2, note: null } })).toMatchObject({ ok: true, result: { notApplied: [] } });
    expect(selections(lessonId).every((x) => x.outcome === 'goal_met')).toBe(true);
  });

  it('who was chosen never reaches the late read before the reveal: the same bytes whoever it was (SEC-3)', async () => {
    for (const fullName of ['Mert Doğan', 'Defne Şahin', 'Kerem Öztürk', 'Işıl Çınar']) await addStudent(s.teacherA, s.c3a.id, { fullName });
    const lessonId = await forgotten('2026-11-09', drawn);
    const chosen = selections(lessonId);
    const snap = async () => {
      const r = await lateSecret(s.teacherA, lessonId);
      return `${r.status} ${String(r.headers.etag ?? '')} ${JSON.stringify(r.body)} ${JSON.stringify((await ok(fillIn(s.teacherA, lessonId))).state.secret)}`;
    };
    const one = await snap();
    const others = (env.db.$client.prepare('select id from students where id not in (select student_id from secret_selections)').all() as Array<{ id: string }>).map((x) => x.id);
    expect(others.length).toBeGreaterThan(0);
    env.db.$client.prepare('update secret_selections set student_id = ? where id = ?').run(others[0], chosen[0]!.id);
    expect(await snap()).toBe(one);
  });

  it('only the teacher of that class and subject, only inside the window, and never for a lesson a teacher ended', async () => {
    const lessonId = await forgotten('2026-11-09', drawn);
    await at(Date.parse('2026-11-10T07:00:00Z'));
    expect((await lateSecret(s.teacherB, lessonId)).status).toBe(404);
    expect((await lateSecret(s.admin, lessonId)).status).toBe(403);
    expect((await cmd(s.teacherB, 'secret.reveal', ref(lessonId), ref(lessonId))).ok).toBe(false);
    expect(selections(lessonId).every((x) => x.status === 'unrevealed_abandoned')).toBe(true);
    // Past the deadline (end of the next school day): refused, the round stays unrevealed.
    await at(endOfDay('2026-11-10') + 1);
    expect(await cmd(s.teacherA, 'secret.reveal', ref(lessonId), ref(lessonId))).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    expect((await lateSecret(s.teacherA, lessonId)).status).toBe(409);
    expect(selections(lessonId).every((x) => x.status === 'unrevealed_abandoned')).toBe(true);
    // A lesson the teacher ended herself is not a fill-in: nothing to reveal.
    await at(Date.parse('2026-11-12T06:00:00Z'));
    const own = (await cmd(s.teacherA, 'lesson.start', { contextId: s.ctxA.id, othersPresent: true }, { contextId: s.ctxA.id })).result.lessonId as string;
    await drawn(own);
    expect((await cmd(s.teacherA, 'lesson.end', { ...ref(own), steps: { reflection: { rating: 3, note: null } } }, ref(own))).ok).toBe(true);
    expect(await cmd(s.teacherA, 'secret.reveal', ref(own), ref(own))).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    expect((await lateSecret(s.teacherA, own)).status).toBe(404);
  });

  /** A classroom-mode device of teacher A with a PIN: locked until it is unlocked. */
  async function classroomDevice() {
    const t = new Device(env);
    await t.login('ayse.teacher');
    await ok(t.post('/api/auth/pin', { currentPassword: 'correct-horse-battery', pin: '2468' }));
    await ok(t.post('/api/classroom/enter'));
    return t;
  }

  it('a locked classroom-mode device, or the board with End Lesson open, never reveals late; with the PIN unlocked it does (PIN-6, SEC-3)', async () => {
    const lessonId = await forgotten('2026-11-09', drawn);
    await at(Date.parse('2026-11-09T12:00:00Z'));
    const t = await classroomDevice();
    const before = selections(lessonId);
    // The board's Reveal after the lesson ended by itself: refused, the round stays closed unrevealed.
    expect(await cmd(t, 'secret.reveal', ref(lessonId), ref(lessonId))).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    expect(await cmd(t, 'secret.recordOutcome', { ...ref(lessonId), selectionId: before[0]!.id, outcome: 'goal_met' }, ref(lessonId))).toMatchObject({ ok: false });
    expect(selections(lessonId)).toEqual(before);
    await ok(t.post('/api/auth/pin/unlock', { pin: '2468' }));
    expect(await cmd(t, 'secret.reveal', ref(lessonId), ref(lessonId))).toMatchObject({ ok: true, result: { acknowledged: true } });
  });

  it('the classroom read never returns the names of a lesson that ended by itself or of a round revealed late, even on the same day', async () => {
    const early = await forgotten('2026-11-09', async (id) => {
      await drawn(id);
      expect((await cmd(s.teacherA, 'secret.reveal', ref(id), ref(id))).ok).toBe(true);
    });
    const classroomRead = async (id: string) => (await ok(s.teacherA.get(`/api/classroom/lessons/${id}/secret`))) as { state: { revealed: boolean }; reveal: unknown };
    // Revealed during the lesson, which then ended by itself: the board's read carries the count and no names.
    expect(await classroomRead(early)).toMatchObject({ state: { revealed: true }, reveal: null });
    // Revealed late, the same day: the teacher area has the names, the board's read does not (after the fill-in too).
    env.clock.t = Date.parse('2026-11-10T06:00:00Z');
    await signInAgain();
    const next = await forgotten('2026-11-10', drawn);
    env.clock.advance(30 * MIN);
    expect((await cmd(s.teacherA, 'secret.reveal', ref(next), ref(next))).ok).toBe(true);
    expect((await ok(lateSecret(s.teacherA, next))).reveal.selections.length).toBeGreaterThan(0);
    expect(await classroomRead(next)).toMatchObject({ state: { revealed: true }, reveal: null });
    expect(await lateEnd(s.teacherA, next, { secretStudents: {}, reflection: { rating: 3, note: null } })).toMatchObject({ ok: true });
    expect(await classroomRead(next)).toMatchObject({ state: { revealed: true }, reveal: null });
  });

  it('a client-supplied clientTime cannot open the window or turn a command made during the lesson into a fill-in answer (D-230)', async () => {
    const lessonId = await forgotten('2026-11-09', drawn);
    const started = row(lessonId).started_at as number;
    const autoEnded = row(lessonId).auto_ended_at as number;
    // Queued while the lesson ran, arriving the next day (inside the window): still refused, as before S37.
    await at(Date.parse('2026-11-10T07:00:00Z'));
    expect(await cmd(s.teacherA, 'secret.reveal', ref(lessonId), { ...ref(lessonId), clientTime: autoEnded - 1000 })).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    expect(selections(lessonId).every((x) => x.status === 'unrevealed_abandoned')).toBe(true);
    // Weeks later a clientTime just after the start does not reopen the closed window.
    await at(Date.parse('2026-12-14T07:00:00Z'));
    expect(await cmd(s.teacherA, 'secret.reveal', ref(lessonId), { ...ref(lessonId), clientTime: started + 1 })).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    expect(await cmd(s.teacherA, 'secret.reveal', ref(lessonId), ref(lessonId))).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    expect(selections(lessonId).every((x) => x.status === 'unrevealed_abandoned')).toBe(true);
  });

  it('the rotation counts the late-revealed round exactly as it counted it closed unrevealed (D-062)', async () => {
    const lessonId = await forgotten('2026-11-09', drawn);
    const count = () => (env.db.$client.prepare("select count(*) n from secret_selections where status in ('sealed','revealed','unrevealed_abandoned')").get() as { n: number }).n;
    const n = count();
    expect(n).toBeGreaterThan(0);
    await at(Date.parse('2026-11-10T07:00:00Z'));
    expect((await cmd(s.teacherA, 'secret.reveal', ref(lessonId), ref(lessonId))).ok).toBe(true);
    expect(count()).toBe(n);
  });

  it('the same opId replayed after the device relocked returns no name and no note, not the stored result (D-230, second review)', async () => {
    const lessonId = await forgotten('2026-11-09', drawn);
    await at(Date.parse('2026-11-09T12:00:00Z'));
    const t = await classroomDevice();
    await ok(t.post('/api/auth/pin/unlock', { pin: '2468' }));
    const revealOp = v7();
    const noteOp = v7();
    expect(await cmdAs(t, revealOp, 'secret.reveal', ref(lessonId), ref(lessonId))).toMatchObject({ ok: true, replayed: false, result: { acknowledged: true } });
    const first = (await ok(lateSecret(t, lessonId))).reveal.selections[0].selectionId as string;
    expect(await cmdAs(t, noteOp, 'secret.recordOutcome', { ...ref(lessonId), selectionId: first, outcome: 'goal_met', note: 'Shy but brave' }, ref(lessonId))).toMatchObject({ ok: true });
    // The response was lost, the device relocked, the outbox retries the same operations.
    await ok(t.post('/api/auth/lock'));
    for (const [opId, type, payload] of [
      [revealOp, 'secret.reveal', ref(lessonId)],
      [noteOp, 'secret.recordOutcome', { ...ref(lessonId), selectionId: first, outcome: 'goal_met', note: 'Shy but brave' }],
    ] as const) {
      const again = await cmdAs(t, opId, type, payload, ref(lessonId));
      expect(again).toMatchObject({ ok: true, replayed: true, result: { acknowledged: true } });
      expect(JSON.stringify(again)).not.toMatch(/Ece Deniz Kaya|Arda Yıldız|Shy but brave/u);
    }
    // A reveal made in class (the names were shown to the class) and answered with names: once the lesson ended by itself, the same opId
    // replayed returns the acknowledgement, not the stored names.
    const liveOp = v7();
    const other = await forgotten('2026-11-10', async (id) => {
      await drawn(id);
      const live = await cmdAs(s.teacherA, liveOp, 'secret.reveal', ref(id), ref(id));
      expect(live.ok).toBe(true);
      expect(live.result.selections.length).toBeGreaterThan(0);
    });
    const replayed = await cmdAs(s.teacherA, liveOp, 'secret.reveal', ref(other), ref(other));
    expect(replayed).toMatchObject({ ok: true, replayed: true, result: { acknowledged: true } });
    expect(JSON.stringify(replayed)).not.toMatch(/Ece Deniz Kaya|Arda Yıldız/u);
  });

  /** A lesson that ended by itself after its round was revealed in class, and a locked classroom-mode device at 15:00 that day. */
  async function revealedAndLocked() {
    const lessonId = await forgotten('2026-11-09', async (id) => {
      await drawn(id);
      expect((await cmd(s.teacherA, 'secret.reveal', ref(id), ref(id))).ok).toBe(true);
    });
    await at(Date.parse('2026-11-09T12:00:00Z'));
    const t = await classroomDevice();
    const outcomes = selections(lessonId).map((x) => ({ selectionId: x.id, outcome: 'goal_met', note: 'Secret note' }));
    return { lessonId, t, outcomes };
  }
  const PRIVATE = /Ece Deniz Kaya|Arda Yıldız|Secret note|Private remark|goal_met/u;
  const unlock = (t: Client) => ok(t.post('/api/auth/pin/unlock', { pin: '2468' }));

  it('a fill-in that arrives while the screen is locked is refused whole, whatever it carries: nothing is written, the lesson stays open, and the same answers are saved once unlocked (D-230, owner 2026-12-25)', async () => {
    const { lessonId, t, outcomes } = await revealedAndLocked();
    const full = { secretStudents: { outcomes }, reflection: { rating: 2, note: 'Private remark' } };
    const before = { row: row(lessonId), selections: selections(lessonId), ...snapshot() };
    // With results, with a reflection only, with a step that carries no answer, and empty: one rule.
    for (const steps of [full, { reflection: { rating: 2, note: 'Private remark' } }, { secretStudents: {}, reflection: { rating: 2, note: null } }, {}]) {
      const r = await saveFillIn(t, lessonId, steps);
      expect(r).toMatchObject({ ok: false, error: { code: 'CONFLICT', reason: 'LESSON_FILL_IN_LOCKED' } });
      expect(JSON.stringify(r)).not.toMatch(PRIVATE);
    }
    // Only the refusals themselves are logged (by op id), without an answer.
    const after = { row: row(lessonId), selections: selections(lessonId), ...snapshot() };
    expect(after).toEqual({ ...before, counts: { ...before.counts, command_log: before.counts.command_log! + 4 } });
    expect(JSON.stringify(env.db.$client.prepare('select result_json from command_log').all())).not.toMatch(/Secret note|Private remark/u);
    await unlock(t);
    expect((await notices(t)).autoEnded.map((x: any) => x.lessonId)).toEqual([lessonId]);
    expect((await fillIn(t, lessonId)).status).toBe(200);
    expect(await saveFillIn(t, lessonId, full)).toMatchObject({ ok: true, result: { notApplied: [], autoEnded: false, teacherPart: 'saved' } });
    expect(JSON.parse(row(lessonId).reflection_json)).toEqual({ rating: 2, note: 'Private remark' });
    expect(selections(lessonId).every((x) => x.outcome === 'goal_met' && x.note === 'Secret note')).toBe(true);
  });

  it('sent again from the queue: a refused save is refused again while locked, then saved under its new op id; a replay of either returns no name and no note (D-230)', async () => {
    const { lessonId, t, outcomes } = await revealedAndLocked();
    const steps = { secretStudents: { outcomes }, reflection: { rating: 2, note: 'Private remark' } };
    const [first, second, third] = [v7(), v7(), v7()];
    const locked = { ok: false, error: { reason: 'LESSON_FILL_IN_LOCKED' } };
    // Whatever the device's clock says about when it was made.
    const made = (row(lessonId).auto_ended_at as number) - MIN;
    expect(await saveFillIn(t, lessonId, steps, { opId: first, clientTime: made })).toMatchObject(locked);
    expect(await saveFillIn(t, lessonId, steps, { opId: second, clientTime: env.clock.t })).toMatchObject(locked);
    await unlock(t);
    expect(await saveFillIn(t, lessonId, steps, { opId: third })).toMatchObject({ ok: true, replayed: false, result: { notApplied: [] } });
    // The answer was lost and the screen locked again: the same op ids once more.
    await ok(t.post('/api/auth/lock'));
    const stored = { row: row(lessonId), selections: selections(lessonId) };
    const lost = await saveFillIn(t, lessonId, steps, { opId: third });
    expect(lost).toMatchObject({ ok: true, replayed: true, result: { id: lessonId, teacherPart: 'saved', notApplied: [] } });
    const refused = await saveFillIn(t, lessonId, steps, { opId: first, clientTime: made });
    expect(refused).toMatchObject({ ...locked, replayed: true });
    expect(JSON.stringify([lost, refused])).not.toMatch(PRIVATE);
    expect({ row: row(lessonId), selections: selections(lessonId) }).toEqual(stored);
    for (const url of [`lessons/${lessonId}/summary`, `lessons/${lessonId}/secret`]) expect(JSON.stringify(await ok(t.get(`/api/classroom/${url}`))), url).not.toMatch(PRIVATE);
    // (The lesson poll names today's assistant, as on any day.)
    expect(JSON.stringify({ ...(await ok(t.get(`/api/classroom/contexts/${s.ctxA.id}/lesson`))), assistant: null })).not.toMatch(PRIVATE);
  });

  it('a second device: the locked one is refused while the unlocked one saves; its answers never overwrite what was saved', async () => {
    const { lessonId, t, outcomes } = await revealedAndLocked();
    const mine = { reflection: { rating: 1, note: null } };
    expect(await saveFillIn(t, lessonId, mine)).toMatchObject({ ok: false, error: { reason: 'LESSON_FILL_IN_LOCKED' } });
    expect(await saveFillIn(s.teacherA, lessonId, { secretStudents: { outcomes }, reflection: { rating: 4, note: null } })).toMatchObject({ ok: true, result: { notApplied: [] } });
    const stored = row(lessonId);
    for (const step of [async () => undefined, () => unlock(t)]) {
      await step();
      expect(await saveFillIn(t, lessonId, mine)).toMatchObject({ ok: false, error: { reason: 'LESSON_ENDED' } });
    }
    expect(row(lessonId)).toEqual(stored);
  });

  it('a fill-in saved in time that arrives locked AFTER the deadline cannot be repeated: the reflection is kept and the results are named, as before; one made after it is refused as closed', async () => {
    const { lessonId, outcomes } = await revealedAndLocked();
    const savedAt = env.clock.t;
    const steps = { secretStudents: { outcomes }, reflection: { rating: 4, note: null } };
    await at(endOfDay('2026-11-10') + 1);
    const t = await classroomDevice();
    expect(await saveFillIn(t, lessonId, steps, { clientTime: env.clock.t })).toMatchObject({ ok: false, error: { reason: 'LESSON_FILL_IN_CLOSED' } });
    expect(await saveFillIn(t, lessonId, steps, { clientTime: savedAt })).toMatchObject({ ok: true, result: { notApplied: ['secretStudents'], teacherPart: 'saved' } });
    expect(selections(lessonId).every((x) => x.outcome === null && x.note === null)).toBe(true);
  });

  it('an end made on the board that arrives after the automatic end is never lost to a lock: it is saved as before, its Secret Student answers are held to the PIN and arrival rule and named (D-230, second review)', async () => {
    const { lessonId, t, outcomes } = await revealedAndLocked();
    // A locked board: the rest of End Lesson is saved, the Secret Student answers are not, and the result says so.
    expect(await lateEnd(t, lessonId, { secretStudents: { outcomes }, reflection: { rating: 2, note: null } })).toMatchObject({ ok: true, result: { notApplied: ['secretStudents'], teacherPart: 'saved' } });
    expect(JSON.parse(row(lessonId).reflection_json)).toMatchObject({ rating: 2 });
    expect(selections(lessonId).every((x) => x.outcome === null && x.note === null)).toBe(true);
    // A step with no answers is never named. (Also what a fill-in page from before D-356 had queued: it sends no `fillIn`.)
    const other = await forgotten('2026-11-10', async (id) => void expect((await cmd(s.teacherA, 'lesson.stillTeaching', ref(id), ref(id))).ok).toBe(true));
    expect(await lateEnd(t, other, { secretStudents: {}, reflection: { rating: 2, note: null } })).toMatchObject({ ok: true, result: { notApplied: [] } });
  });

  it('answers bundled in a late End Lesson saved offline in time but arriving after the window are not written; the rest is saved and the answers are named', async () => {
    const lessonId = await forgotten('2026-11-09', async (id) => {
      await drawn(id);
      expect((await cmd(s.teacherA, 'secret.reveal', ref(id), ref(id))).ok).toBe(true);
    });
    const chosen = selections(lessonId);
    const savedAt = (row(lessonId).auto_ended_at as number) + 5 * MIN;
    await at(endOfDay('2026-11-10') + 1);
    // Saved in time on the device (D-218 trusts clientTime for the reflection), arriving after the window: the Secret Student answers follow the arrival.
    const steps = { secretStudents: { outcomes: chosen.map((x) => ({ selectionId: x.id, outcome: 'goal_met', note: 'Late note' })) }, reflection: { rating: 4, note: null } };
    expect(await cmd(s.teacherA, 'lesson.end', { ...ref(lessonId), steps }, { ...ref(lessonId), clientTime: savedAt })).toMatchObject({ ok: true, result: { notApplied: ['secretStudents'], teacherPart: 'saved' } });
    expect(JSON.parse(row(lessonId).reflection_json)).toMatchObject({ rating: 4 });
    expect(selections(lessonId).every((x) => x.outcome === null && x.note === null)).toBe(true);
  });

  it('the classroom read keeps hiding names and the teacher\u2019s late note after the fill-in is saved, also for a round revealed in class before the automatic end (D-230, second review)', async () => {
    const lessonId = await forgotten('2026-11-09', async (id) => {
      await drawn(id);
      expect((await cmd(s.teacherA, 'secret.reveal', ref(id), ref(id))).ok).toBe(true);
    });
    const classroomRead = async () => (await ok(s.teacherA.get(`/api/classroom/lessons/${lessonId}/secret`))) as { reveal: unknown };
    expect(await classroomRead()).toMatchObject({ reveal: null });
    const chosen = selections(lessonId);
    const outcomes = chosen.map((x) => ({ selectionId: x.id, outcome: 'goal_met', note: 'Teacher only note' }));
    expect(await lateEnd(s.teacherA, lessonId, { secretStudents: { outcomes }, reflection: { rating: 3, note: null } })).toMatchObject({ ok: true, result: { notApplied: [] } });
    expect(row(lessonId)).toMatchObject({ auto_ended_at: null, was_auto_ended: 1 });
    const read = await classroomRead();
    expect(read).toMatchObject({ reveal: null });
    expect(JSON.stringify(read)).not.toMatch(/Teacher only note|Ece Deniz Kaya|Arda Yıldız/u);
  });

  it('a badge earned by a late outcome is quiet: today\u2019s end-of-lesson announcement of a second lesson never names the child beside it (D-230, second review)', async () => {
    const base = `/api/teacher/contexts/${s.ctxA.id}/achievements`;
    await at(Date.parse('2026-11-09T05:00:00Z'));
    await ok(s.teacherA.post(`${base}/start`, { mode: 'fresh' }));
    await ok(s.teacherA.put(`${base}/settings`, { announce: 'endOfLesson' }));
    const lessonId = await forgotten('2026-11-09', drawn);
    await at(Date.parse('2026-11-10T07:00:00Z'));
    // Today's lesson runs while yesterday's is filled in.
    const today = (await cmd(s.teacherA, 'lesson.start', { contextId: s.ctxA.id, othersPresent: true }, { contextId: s.ctxA.id })).result.lessonId as string;
    expect((await cmd(s.teacherA, 'secret.reveal', ref(lessonId), ref(lessonId))).ok).toBe(true);
    env.clock.advance(1000);
    for (const x of selections(lessonId)) expect((await cmd(s.teacherA, 'secret.recordOutcome', { ...ref(lessonId), selectionId: x.id, outcome: 'goal_met' }, ref(lessonId))).ok).toBe(true);
    const awards = env.db.$client.prepare('select quiet, source from student_achievements where context_id = ?').all(s.ctxA.id) as Array<{ quiet: number; source: string }>;
    expect(awards.length).toBeGreaterThan(0);
    expect(awards.every((a) => a.quiet === 1)).toBe(true);
    const view = await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/achievements?lessonId=${today}`));
    expect(view.wellDone).toEqual([]);
    expect(JSON.stringify(view)).not.toMatch(/Ece Deniz Kaya|Arda Yıldız/u);
  });
});

// ---------------------------------------------------------------- S42 third pass (Astra re-check, D-230)
describe('Secret Students and lessons: what a classroom screen may show, third pass (S42, D-230; SEC-3, PIN-8)', () => {
  const selections = (lessonId: string) =>
    env.db.$client.prepare('select s.id, s.status, s.outcome, s.note, s.student_id as studentId from secret_selections s join secret_rounds r on r.id = s.round_id where r.lesson_id = ? order by s.id').all(lessonId) as Array<{ id: string; status: string; outcome: string | null; note: string | null; studentId: string }>;
  const drawn = async (id: string) => void expect((await cmd(s.teacherA, 'secret.draw', ref(id), ref(id))).ok).toBe(true);
  const base = () => `/api/teacher/contexts/${s.ctxA.id}/achievements`;
  const awards = () => env.db.$client.prepare('select a.quiet, a.source, a.name_snapshot as name, a.student_id as studentId from student_achievements a where a.context_id = ?').all(s.ctxA.id) as Array<{ quiet: number; source: string; name: string; studentId: string }>;
  const kidsIn = () => env.db.$client.prepare('select id, full_name as fullName from students').all() as Array<{ id: string; fullName: string }>;
  /** A day-one lesson with a drawn round that ended by itself, then (day two, 10:00 local) the late reveal and goal-met outcomes. */
  async function lateGoalMet() {
    const lessonId = await forgotten('2026-11-09', drawn);
    await at(Date.parse('2026-11-10T07:00:00Z'));
    expect((await cmd(s.teacherA, 'secret.reveal', ref(lessonId), ref(lessonId))).ok).toBe(true);
    env.clock.advance(1000);
    for (const x of selections(lessonId)) expect((await cmd(s.teacherA, 'secret.recordOutcome', { ...ref(lessonId), selectionId: x.id, outcome: 'goal_met' }, ref(lessonId))).ok).toBe(true);
    return lessonId;
  }
  const customSecret = (en: string) => s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/achievement-definitions`, { name: { en, tr: `${en} TR` }, description: { en: 'Took the secret turn.', tr: 'Gizli turu üstlendi.' }, icon: 'mask', tier: 'bronze', kind: 'auto', rule: { event: 'secret_earned', threshold: 1 } });

  it('H2 deferred: a late outcome recorded while automatic badges were off earns "Secret star" QUIET when an unrelated activity evaluates it later, so End Lesson never names the child', async () => {
    await at(Date.parse('2026-11-09T05:00:00Z'));
    await ok(s.teacherA.post(`${base()}/start`, { mode: 'fresh' }));
    await ok(s.teacherA.put(`${base()}/settings`, { announce: 'endOfLesson', autoEnabled: false }));
    await lateGoalMet();
    // Switched off at the time: nothing was awarded, the fact is only stored.
    expect(awards()).toEqual([]);
    await ok(s.teacherA.put(`${base()}/settings`, { autoEnabled: true }));
    // Today's lesson runs; an unrelated activity (homework marks) makes the engine look at both children.
    const today = (await cmd(s.teacherA, 'lesson.start', { contextId: s.ctxA.id, othersPresent: true }, { contextId: s.ctxA.id })).result.lessonId as string;
    const hw = await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/homework`, { title: 'Workbook page 12', assignedOn: '2026-11-10', dueOn: '2026-11-10' }));
    await ok(s.teacherA.post(`/api/teacher/homework/${hw.id}/marks`, { changes: kidsIn().map((k) => ({ studentId: k.id, status: 'completed' })) }));
    const secret = awards().filter((a) => /Secret star|Gizli/u.test(a.name));
    expect(secret.length).toBeGreaterThan(0);
    expect(secret.every((a) => a.quiet === 1)).toBe(true);
    const view = await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/achievements?lessonId=${today}`));
    expect(JSON.stringify(view.wellDone)).not.toMatch(/Secret star/u);
    // The decision belongs to the award that depends on the late fact only: the homework badge is announced as before.
    expect(awards().some((a) => a.quiet === 0)).toBe(true);
  });

  it('H2 immediate custom: a teacher’s own secret_earned badge awarded quietly from a late outcome is not on the classroom card (category custom, rule secret_earned)', async () => {
    await at(Date.parse('2026-11-09T05:00:00Z'));
    await ok(s.teacherA.post(`${base()}/start`, { mode: 'fresh' }));
    const custom = await ok(customSecret('Brave volunteer'));
    expect(custom.category).toBe('custom');
    const lessonId = await lateGoalMet();
    const mine = awards().filter((a) => /Brave volunteer/u.test(a.name));
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((a) => a.quiet === 1)).toBe(true);
    for (const x of selections(lessonId)) {
      const card = await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/students/${x.studentId}/card`));
      expect(JSON.stringify(card)).not.toMatch(/Brave volunteer|Secret star/u);
    }
  });

  it('H2: a custom secret_earned badge also stays off the card when the turn was seen in class (the card never carries Secret Student data)', async () => {
    await at(Date.parse('2026-11-09T05:00:00Z'));
    await ok(s.teacherA.post(`${base()}/start`, { mode: 'fresh' }));
    await ok(customSecret('Brave volunteer'));
    await at(Date.parse('2026-11-09T06:00:00Z'));
    const lessonId = (await cmd(s.teacherA, 'lesson.start', { contextId: s.ctxA.id, othersPresent: true }, { contextId: s.ctxA.id })).result.lessonId as string;
    await drawn(lessonId);
    expect((await cmd(s.teacherA, 'secret.reveal', ref(lessonId), ref(lessonId))).ok).toBe(true);
    const chosen = selections(lessonId);
    for (const x of chosen) expect((await cmd(s.teacherA, 'secret.recordOutcome', { ...ref(lessonId), selectionId: x.id, outcome: 'goal_met' }, ref(lessonId))).ok).toBe(true);
    expect(awards().some((a) => /Brave volunteer/u.test(a.name) && a.quiet === 0)).toBe(true); // seen in class: announced as before
    const card = await ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/students/${chosen[0]!.studentId}/card`));
    expect(JSON.stringify(card)).not.toMatch(/Brave volunteer/u);
  });

  it('H3: between midnight and settlement a replayed reveal returns the acknowledgement, not the names the classroom read already refuses', async () => {
    await at(Date.parse('2026-11-09T06:00:00Z'));
    const lessonId = (await cmd(s.teacherA, 'lesson.start', { contextId: s.ctxA.id, othersPresent: true }, { contextId: s.ctxA.id })).result.lessonId as string;
    await drawn(lessonId);
    const op = v7();
    const first = await cmdAs(s.teacherA, op, 'secret.reveal', ref(lessonId), ref(lessonId));
    expect(first.result.selections.length).toBeGreaterThan(0); // the first answer shows the class
    // 00:30 the next local day, before the settlement sweep: the row is still active.
    await at(Date.parse('2026-11-09T21:30:00Z'));
    expect(row(lessonId)).toMatchObject({ status: 'active' });
    expect((await s.teacherA.get(`/api/classroom/lessons/${lessonId}/secret`)).status).toBe(404);
    const again = await cmdAs(s.teacherA, op, 'secret.reveal', ref(lessonId), ref(lessonId));
    expect(again).toMatchObject({ ok: true, replayed: true, result: { acknowledged: true } });
    expect(JSON.stringify(again)).not.toMatch(/Ece Deniz Kaya|Arda Yıldız/u);
  });

  it('H3: a replay stored BEFORE the upgrade (names and a note in the command log) is neutral once the module is off or the teaching ended', async () => {
    await at(Date.parse('2026-11-09T06:00:00Z'));
    const lessonId = (await cmd(s.teacherA, 'lesson.start', { contextId: s.ctxA.id, othersPresent: true }, { contextId: s.ctxA.id })).result.lessonId as string;
    await drawn(lessonId);
    const revealOp = v7();
    const noteOp = v7();
    expect((await cmdAs(s.teacherA, revealOp, 'secret.reveal', ref(lessonId), ref(lessonId))).ok).toBe(true);
    const sel = selections(lessonId)[0]!;
    const payload = { ...ref(lessonId), selectionId: sel.id, outcome: 'goal_met', note: 'Shy but brave' };
    expect((await cmdAs(s.teacherA, noteOp, 'secret.recordOutcome', payload, ref(lessonId))).ok).toBe(true);
    // What the previous version had stored: the full result.
    const legacy = { opId: noteOp, ok: true, replayed: false, result: { selectionId: sel.id, outcome: 'goal_met', note: 'Shy but brave', celebration: false, student: { fullName: 'Ece Deniz Kaya' } } };
    env.db.$client.prepare('update command_log set result_json = ? where op_id = ?').run(JSON.stringify(legacy), noteOp);
    // The module is switched off and the teaching context ended afterwards.
    await ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/secretStudents`, { enabled: false }));
    env.db.$client.prepare('update teaching_contexts set ended_at = ? where id = ?').run(env.clock.t, s.ctxA.id);
    for (const [op, type, p] of [
      [revealOp, 'secret.reveal', ref(lessonId)],
      [noteOp, 'secret.recordOutcome', payload],
    ] as const) {
      const again = await cmdAs(s.teacherA, op, type, p, ref(lessonId));
      expect(again).toMatchObject({ ok: true, replayed: true, result: { acknowledged: true } });
      expect(JSON.stringify(again)).not.toMatch(/Shy but brave|Ece Deniz Kaya|Arda Yıldız/u);
    }
  });

  it('H3: a replayed End Lesson returns what the summary GET returns now (never the reflection, D-055), also when it was stored before the upgrade; the receipt keeps notApplied', async () => {
    await at(Date.parse('2026-11-09T06:00:00Z'));
    const lessonId = (await cmd(s.teacherA, 'lesson.start', { contextId: s.ctxA.id, othersPresent: true }, { contextId: s.ctxA.id })).result.lessonId as string;
    const op = v7();
    const steps = { reflection: { rating: 4, note: 'Private note about Ece' } };
    const first = await cmdAs(s.teacherA, op, 'lesson.end', { ...ref(lessonId), steps }, ref(lessonId));
    expect(first.result).toMatchObject({ teacherPart: 'saved' }); // the first answer is the summary the board shows
    expect(JSON.stringify(first)).not.toContain('Private note');
    // Stored by the previous version, with the reflection and a receipt of a late end.
    const stored = JSON.parse((env.db.$client.prepare('select result_json from command_log where op_id = ?').get(op) as { result_json: string }).result_json);
    stored.result.notApplied = ['secretStudents'];
    stored.result.reflection = { rating: 4, note: 'Private note about Ece' };
    delete stored.result.teacherPart;
    env.db.$client.prepare('update command_log set result_json = ? where op_id = ?').run(JSON.stringify(stored), op);
    const getNow = async () => (await ok(s.teacherA.get(`/api/classroom/lessons/${lessonId}/summary`))) as { teacherPart: unknown };
    // The same day and the next: not more and not less than the summary GET.
    for (const later of [0, 24 * 3600_000]) {
      await at(env.clock.t + later);
      const again = await cmdAs(s.teacherA, op, 'lesson.end', { ...ref(lessonId), steps }, ref(lessonId));
      expect(again).toMatchObject({ ok: true, replayed: true, result: { id: lessonId, teacherPart: 'saved', notApplied: ['secretStudents'] } });
      expect(again.result).not.toHaveProperty('reflection');
      expect((again.result as { teacherPart: unknown }).teacherPart).toEqual((await getNow()).teacherPart);
      expect(JSON.stringify(again)).not.toContain('Private note');
    }
    // Once the teaching context has ended, only a receipt: no class name, no attendance, no reflection.
    env.db.$client.prepare('update teaching_contexts set ended_at = ? where id = ?').run(env.clock.t, s.ctxA.id);
    const gone = await cmdAs(s.teacherA, op, 'lesson.end', { ...ref(lessonId), steps }, ref(lessonId));
    expect(gone).toMatchObject({ ok: true, replayed: true, result: { id: lessonId, className: '', attendance: null, teacherPart: null, lessonGoal: null, notApplied: ['secretStudents'] } });
    expect(JSON.stringify(gone)).not.toContain('Private note');
  });

  it('M7: an answer that changes nothing writes nothing: no second audit row, no new timestamp, and a late Save that repeats it is not "not applied"', async () => {
    const lessonId = await lateGoalMet();
    const auditN = () => (env.db.$client.prepare("select count(*) n from audit_events where action = 'secret.outcome'").get() as { n: number }).n;
    const stamp = () => (env.db.$client.prepare('select group_concat(updated_at) u from secret_selections').get() as { u: string }).u;
    const n = auditN();
    const u = stamp();
    env.clock.advance(5000);
    const chosen = selections(lessonId);
    // The same answer again from a second device: nothing is written.
    expect((await cmd(s.teacherA, 'secret.recordOutcome', { ...ref(lessonId), selectionId: chosen[0]!.id, outcome: 'goal_met' }, ref(lessonId))).ok).toBe(true);
    expect(auditN()).toBe(n);
    expect(stamp()).toBe(u);
    // A real change is still recorded.
    env.clock.advance(1000);
    expect((await cmd(s.teacherA, 'secret.recordOutcome', { ...ref(lessonId), selectionId: chosen[0]!.id, outcome: 'still_practising' }, ref(lessonId))).ok).toBe(true);
    expect(auditN()).toBe(n + 1);
    // The late Save that repeats what the commands already recorded writes nothing more and is not named "not applied".
    const outcomes = [{ selectionId: chosen[0]!.id, outcome: 'still_practising' }, { selectionId: chosen[1]!.id, outcome: 'goal_met' }];
    expect(await lateEnd(s.teacherA, lessonId, { secretStudents: { outcomes }, reflection: { rating: 3, note: null } })).toMatchObject({ ok: true, result: { notApplied: [] } });
    expect(auditN()).toBe(n + 1);
  });
});
