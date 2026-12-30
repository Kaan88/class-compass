/**
 * "Cancel this lesson" (D-360; LES-2, LES-3, LES-4, SEC-3, ACC-9, RPT-5): a lesson started by mistake is taken back in its
 * first minutes, only while nothing was recorded in it. It counts nowhere, the attendance of the start goes back where
 * nobody changed it since, a Secret Student draw is no turn, and the audit log keeps it all. The server's clock decides;
 * a double tap, a replay, a late command and a second device never do anything twice or to another lesson.
 * Test clock: Monday 2026-11-09 10:00 Europe/Istanbul. Fictional names only.
 */
import { getTableColumns, getTableName, is, Table } from 'drizzle-orm';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { v7 } from 'uuid';
import { buildApp } from '../../src/server/app.ts';
import * as schema from '../../src/server/db/schema.ts';
import { notify } from '../../src/server/lib/notify.ts';
import { registeredEndpoints } from '../../src/server/lib/http.ts';
import { sweepForgottenLessons } from '../../src/server/modules/lessons/autoEnd.ts';
import { registerAttendanceListener } from '../../src/server/modules/attendance/service.ts';
import { SERVER_MODULES } from '../../src/server/modules/index.ts';
import { defaultAchievementId } from '../../src/shared/achievements.ts';
import { LESSON_CANCEL_BLOCKS, LESSON_CANCEL_GRACE_MS, LESSON_CANCEL_WINDOW_MS } from '../../src/shared/lessonCancel.ts';
import { Client, makeEnv, type TestEnv } from '../helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';

import { linkUrl, openLink } from '../student-helpers.ts';

const MIN = 60_000;
const NAMES = ['Ece Deniz Kaya', 'Arda Yıldız', 'Işıl Çınar', 'Oliver Clarke'];
let env: TestEnv;
let s: School;
let kids: string[];
const attendanceChanges = new Set<string>();
registerAttendanceListener((ctx, change) => { if (ctx.db === env?.db) attendanceChanges.add(change.studentId); });
/** Mathematics in 3-A, taught by the other teacher: a second lesson of the same class. */
let mathsA: string;
const A = () => s.ctxA.id as string;

beforeEach(async () => {
  env = await makeEnv();
  s = await buildSchool(env);
  kids = [];
  for (const fullName of NAMES) kids.push((await addStudent(s.teacherA, s.c3a.id, { fullName })).id);
  mathsA = (await ok(s.admin.post('/api/admin/teaching-contexts', { teacherId: s.mehmet.id, classId: s.c3a.id, subjectId: s.maths.id }))).id;
  for (const m of ['classPoints', 'lessonGoals']) await ok(s.teacherA.put(`/api/teacher/contexts/${A()}/modules/${m}`, { enabled: true }));
});
afterEach(async () => env.app.close());

type Result = { opId: string; ok: boolean; replayed: boolean; result?: any; error?: { code: string; reason?: string } };
async function send(c: Client, type: string, payload: Record<string, unknown>, meta: Record<string, unknown> = {}): Promise<Result> {
  const { opId = v7(), ...rest } = meta;
  const r = await ok(c.post('/api/commands', { commands: [{ opId, type, payload, contextId: payload.contextId, ...(payload.lessonId ? { lessonId: payload.lessonId } : {}), ...rest }] }));
  return r.results[0] as Result;
}
/** A command that must be accepted. */
async function done(c: Client, type: string, payload: Record<string, unknown>, meta: Record<string, unknown> = {}) {
  const r = await send(c, type, payload, meta);
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return r.result;
}
const start = async (extra: Record<string, unknown> = {}, c = s.teacherA, contextId = A()): Promise<string> => (await done(c, 'lesson.start', { contextId, ...extra })).lessonId;
const cancel = (lessonId: string, meta: Record<string, unknown> = {}, c = s.teacherA, contextId = A()) => send(c, 'lesson.cancel', { contextId, lessonId }, meta);
const refused = (reason: string) => ({ ok: false, error: { code: 'CONFLICT', reason } });
const state = (c = s.teacherA, contextId = A()) => ok(c.get(`/api/classroom/contexts/${contextId}/lesson`));
const q = (sql: string, ...args: unknown[]) => env.db.$client.prepare(sql).all(...args) as Array<Record<string, any>>;
const row = (lessonId: string) => q('select * from lessons where id = ?', lessonId)[0]!;
const daily = () => Object.fromEntries(q('select student_id, status, note, recorded_by from attendance_daily order by student_id').map((r) => [r.student_id, `${r.status}|${r.note ?? ''}|${r.recorded_by === s.ayse.id ? 'ayse' : 'mehmet'}`]));
const setDaily = (c: Client, studentId: string, status: string | null, note?: string) => ok(c.put(`/api/teacher/classes/${s.c3a.id}/attendance`, { classId: s.c3a.id, date: '2026-11-09', studentId, status, ...(note ? { note } : {}) }));

describe('the lesson is taken back', () => {
  it('leaves student-page HTTP responses byte-identical, including with an unrevealed draw', async () => {
    const phone = await openLink(env, await linkUrl(s.teacherA, s.c3a.id, kids[0]!));
    const paths = [...new Set(registeredEndpoints.filter((e) => e.method === 'GET' && e.access === 'student' && !e.path.includes(':')).map((e) => e.path))];
    const read = async () => Promise.all(paths.map(async (path) => {
      const response = await env.app.inject({
        url: `${path}?subjectId=${s.english.id}&contextId=${A()}`,
        headers: { cookie: [...phone.cookies].map(([name, value]) => `${name}=${value}`).join('; ') },
      });
      return [path, response.statusCode, response.body];
    }));
    await read(); // First-load setup, as on the student's phone.
    const before = await read();
    expect(before.some(([, status]) => status === 200)).toBe(true);
    const lessonId = await start({ othersPresent: true, steps: { lessonGoal: { text: 'We can name five animals.' } } });
    await done(s.teacherA, 'secret.draw', { contextId: A(), lessonId });
    expect((await cancel(lessonId)).ok).toBe(true);
    expect(await read()).toEqual(before);
  });
  it('keeps the row as cancelled, clears the board and leaves an audit row; no End Lesson step runs', async () => {
    const lessonId = await start({ othersPresent: true });
    await done(s.teacherA, 'lesson.timer.set', { contextId: A(), lessonId, durationMs: 5 * MIN });
    await done(s.teacherA, 'lesson.timer.start', { contextId: A(), lessonId });
    await done(s.teacherA, 'lesson.setStage', { contextId: A(), lessonId, stageIndex: 2 });
    env.clock.advance(2 * MIN);
    expect((await state()).lesson.cancel).toEqual({ until: row(lessonId).started_at + LESSON_CANCEL_WINDOW_MS, blockedBy: [] });
    const r = await cancel(lessonId);
    expect(r).toMatchObject({ ok: true, result: { cancelled: true, lessonId, attendanceKept: 0 } });
    expect(row(lessonId)).toMatchObject({ status: 'cancelled', ended_at: env.clock.t, auto_ended_at: null, reflection_json: null });
    expect(JSON.parse(row(lessonId).timer_json)).toMatchObject({ running: false, remainingMs: 3 * MIN });
    expect((await state()).lesson).toBeNull();
    expect((await ok(s.teacherA.get('/api/classroom/lessons/active'))).lessons).toEqual([]);
    expect((await ok(s.teacherA.get(`/api/classroom/lessons/${lessonId}/summary`))).status).toBe('cancelled');
    const audits = q("select * from audit_events where action = 'lesson.cancel'");
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actor_type: 'user', actor_id: s.ayse.id, entity: 'lesson', entity_id: lessonId, op_id: r.opId });
    expect(JSON.parse(audits[0]!.after_json)).toMatchObject({ status: 'cancelled', contextId: A(), undone: { attendance: { restored: 4, kept: 0 } } });
    expect(q("select 1 from audit_events where action in ('lesson.end', 'lesson.abandon')")).toHaveLength(0);
  });

  it('the same class can be started again at once, and that lesson counts and can be cancelled on its own', async () => {
    const first = await start({ othersPresent: true });
    expect((await cancel(first)).ok).toBe(true);
    const second = await start({ othersPresent: true });
    expect(second).not.toBe(first);
    expect((await state()).lesson).toMatchObject({ id: second, status: 'active', cancel: { blockedBy: [] } });
    // The first one's commands never reach the second one.
    expect(await cancel(first)).toMatchObject({ ok: true, result: { lessonId: first } });
    expect(row(second).status).toBe('active');
    expect(Object.keys(daily())).toHaveLength(4);
    await done(s.teacherA, 'lesson.end', { contextId: A(), lessonId: second, steps: {} });
    const overview = (await ok(s.teacherA.get(`/api/teacher/contexts/${A()}/report?from=2026-11-01&to=2026-11-30`))).sections.find((x: any) => x.key === 'overview');
    expect(overview.metrics.find((m: any) => m.key === 'lessons').cell).toMatchObject({ v: 1 });
  });

  it('nothing about it is ever reminded, ended or asked for again, and an earlier teacher part keeps waiting (D-218, D-356)', async () => {
    const earlier = await start();
    await done(s.teacherA, 'lesson.end', { contextId: A(), lessonId: earlier, steps: { reflection: null } });
    const waiting = await ok(s.teacherA.get('/api/teacher/lesson-notices'));
    expect(waiting.toFinish.map((x: any) => x.lessonId)).toEqual([earlier]);
    const lessonId = await start({ othersPresent: true });
    for (const category of ['lessonStillRunning', 'lessonAutoEnded'] as const) {
      notify(env.deps, { category, studentId: null, subjectId: null, contextId: A(), entity: 'lesson', entityId: lessonId });
    }
    expect(q('select 1 from notifications where entity_id = ? and read_at is null', lessonId)).toHaveLength(2);
    expect((await cancel(lessonId)).ok).toBe(true);
    expect(q('select 1 from notifications where entity_id = ? and read_at is not null', lessonId)).toHaveLength(2);
    expect(await ok(s.teacherA.get('/api/teacher/lesson-notices'))).toEqual(waiting);
    env.clock.advance(5 * 60 * MIN);
    expect(sweepForgottenLessons(env.deps)).toEqual({ ended: 0, reminded: 0, abandoned: 0, failed: 0 });
    expect(row(lessonId).status).toBe('cancelled');
    expect(q("select 1 from notifications where category like 'lesson%' and read_at is null")).toHaveLength(0);
    expect(q('select 1 from lesson_auto_end_emails')).toHaveLength(0);
    expect((await s.teacherA.get(`/api/teacher/lessons/${lessonId}/fill-in`)).status).toBe(404);
    expect((await s.teacherA.post(`/api/teacher/lesson-notices/${lessonId}/dismiss`, {})).status).toBe(404);
    // The earlier lesson's teacher part can still be filled in.
    expect((await ok(s.teacherA.get(`/api/teacher/lessons/${earlier}/fill-in`))).state.lesson.id).toBe(earlier);
  });
});

describe('attendance goes back to what it was (ATT-2, ACC-9)', () => {
  it.each(['setDaily', 'markAllPresent'])('a colleague can confirm without changing the value (%s)', async (action) => {
    const mine = await start({ othersPresent: true });
    await setDaily(s.teacherA, kids[1]!, 'absent', 'Doctor');
    const theirs = await start({}, s.teacherB, mathsA);
    expect((await cancel(theirs, {}, s.teacherB, mathsA)).ok).toBe(true);
    const other = await start({}, s.teacherB, mathsA);
    const payload = { contextId: mathsA, lessonId: other, ...(action === 'setDaily' ? { studentId: kids[0], status: 'present' } : {}) };
    // Same server timestamp as both starts. Replaying and asking again do not leave any more confirmation rows.
    attendanceChanges.clear();
    const opId = v7();
    await done(s.teacherB, 'attendance.' + action, payload, { opId });
    expect((await send(s.teacherB, 'attendance.' + action, payload, { opId })).replayed).toBe(true);
    await done(s.teacherB, 'attendance.' + action, payload);
    expect(attendanceChanges.size).toBe(0);
    const log = q("select * from audit_events where action = 'attendance.confirm_daily'");
    expect(log).toHaveLength(action === 'setDaily' ? 1 : 3);
    for (const a of log) {
      expect(a).toMatchObject({ actor_id: s.mehmet.id, op_id: opId });
      expect(JSON.parse(a.after_json)).toMatchObject({ recordedBy: s.mehmet.id });
    }
    const changes = await ok(s.teacherA.get(`/api/teacher/classes/${s.c3a.id}/attendance/history?date=2026-11-09`));
    expect(changes.changes).toContainEqual(expect.objectContaining({ before: 'present', after: 'present', studentName: NAMES[0] }));
    expect((await cancel(other, {}, s.teacherB, mathsA)).ok).toBe(true);
    expect((await cancel(mine)).result.attendanceKept).toBe(action === 'setDaily' ? 2 : 4);
    expect(daily()).toMatchObject({ [kids[0]!]: 'present||mehmet', [kids[1]!]: 'absent|Doctor|ayse' });
  });

  it('“Mark the rest present” leaves a colleague’s absence, late mark and note as they are, name and time too', async () => {
    await setDaily(s.teacherA, kids[0]!, 'absent', 'Mother phoned');
    await setDaily(s.teacherA, kids[1]!, 'late');
    await setDaily(s.teacherA, kids[2]!, 'present', 'Came by taxi');
    const rows = () => q('select * from attendance_daily where student_id <> ? order by student_id', kids[3]!);
    const before = rows();
    const lessonId = await start({}, s.teacherB, mathsA);
    env.clock.advance(MIN);
    await done(s.teacherB, 'attendance.markAllPresent', { contextId: mathsA, lessonId });
    expect(rows()).toEqual(before);
    expect(daily()[kids[3]!]).toBe('present||mehmet');
    expect(q("select 1 from audit_events where action = 'attendance.confirm_daily'")).toHaveLength(0);
  });

  it('the mark of a child who moved to another class since stays, and the teacher is told', async () => {
    const lessonId = await start({ othersPresent: true });
    env.db.$client.prepare('update enrolments set class_id = ? where student_id = ?').run(s.c3b.id, kids[0]!);
    expect((await cancel(lessonId)).result.attendanceKept).toBe(1);
    expect(daily()).toEqual({ [kids[0]!]: 'present||ayse' });
  });

  it.each([true, false])('two mistaken starts disappear regardless of cancellation order (first start cancelled first: %s)', async (firstFirst) => {
    await setDaily(s.teacherB, kids[0]!, 'excused', 'Doctor');
    const before = daily();
    const mine = await start({ othersPresent: true, attendance: [{ studentId: kids[0], status: 'present' }] });
    const theirs = await start({ othersPresent: true, attendance: [{ studentId: kids[0], status: 'late' }] }, s.teacherB, mathsA);
    const order = [() => cancel(mine), () => cancel(theirs, {}, s.teacherB, mathsA)];
    if (!firstFirst) order.reverse();
    for (const takeBack of order) expect((await takeBack()).ok).toBe(true);
    expect(daily()).toEqual(before);
  });

  it('keeps attendance that would hide a replacement assistant’s ticks', async () => {
    await ok(s.teacherB.post(`/api/teacher/contexts/${mathsA}/assistant/plan`, {}));
    const theirs = await start({ othersPresent: true }, s.teacherB, mathsA);
    const today = () => ok(s.teacherB.get(`/api/classroom/contexts/${mathsA}/assistant/today`));
    const original = (await today()).assistant.id;
    const mine = await start({ attendance: [{ studentId: original, status: 'absent' }] });
    const replacement = await today();
    expect(replacement.assistant.id).not.toBe(original);
    const responsibilityId = replacement.responsibilities[0].id;
    await done(s.teacherB, 'assistant.checkDuty', { contextId: mathsA, lessonId: theirs, responsibilityId, checked: true });
    expect((await cancel(mine)).result.attendanceKept).toBe(1);
    expect(daily()[original]).toBe('absent||ayse');
    expect(await today()).toMatchObject({ assistant: { id: replacement.assistant.id }, checked: [responsibilityId] });
  });

  it('preserves a colleague’s change even if the clock moved backwards', async () => {
    const lessonId = await start({ othersPresent: true });
    env.clock.advance(-2000);
    await setDaily(s.teacherB, kids[0]!, 'late');
    expect((await cancel(lessonId)).result.attendanceKept).toBe(1);
    expect(daily()).toEqual({ [kids[0]!]: 'late||mehmet' });
  });
  it('puts back status, note, who recorded it and when, and removes what was not recorded before', async () => {
    await setDaily(s.teacherB, kids[0]!, 'absent', 'Doctor');
    await setDaily(s.teacherB, kids[1]!, 'late');
    env.clock.advance(MIN);
    const before = daily();
    const lessonId = await start({ attendance: [{ studentId: kids[0], status: 'present', expected: 'absent' }], othersPresent: true });
    expect(daily()).toMatchObject({ [kids[0]!]: 'present|Doctor|ayse', [kids[2]!]: 'present||ayse' });
    expect((await cancel(lessonId)).result.attendanceKept).toBe(0);
    expect(daily()).toEqual(before);
    expect(q("select count(*) n from audit_events where action = 'attendance.clear_daily'")[0]!.n).toBe(2);
  });

  it('a change made after the start stays, whoever made it and also when it came back to the same value', async () => {
    const lessonId = await start({ othersPresent: true });
    env.clock.advance(MIN);
    await done(s.teacherA, 'attendance.setDaily', { contextId: A(), lessonId, studentId: kids[0], status: 'absent' }); // in the lesson
    await setDaily(s.teacherB, kids[1]!, 'late'); // a colleague in the teacher area
    await setDaily(s.teacherB, kids[2]!, 'excused');
    await setDaily(s.teacherB, kids[2]!, 'present'); // looked at and confirmed again
    // The day's attendance is not the lesson's: it does not rule the cancel out.
    expect((await state()).lesson.cancel.blockedBy).toEqual([]);
    expect((await cancel(lessonId)).result.attendanceKept).toBe(3);
    expect(daily()).toEqual({ [kids[0]!]: 'absent||ayse', [kids[1]!]: 'late||mehmet', [kids[2]!]: 'present||mehmet' });
  });

  it('a mark somebody cleared after the start is not brought back', async () => {
    await setDaily(s.teacherB, kids[0]!, 'absent');
    env.clock.advance(MIN);
    const lessonId = await start({ attendance: [{ studentId: kids[0], status: 'present' }] });
    env.clock.advance(MIN);
    await setDaily(s.teacherB, kids[0]!, null);
    await cancel(lessonId);
    expect(daily()).toEqual({});
  });

  it('stays when another lesson of the class started on it since; a cancelled one does not count as such', async () => {
    const mine = await start({ othersPresent: true });
    env.clock.advance(MIN);
    const theirs = await start({ othersPresent: true }, s.teacherB, mathsA);
    expect((await cancel(theirs, {}, s.teacherB, mathsA)).result.attendanceKept).toBe(0);
    expect(Object.keys(daily())).toHaveLength(4);
    env.clock.advance(-2 * MIN);
    const again = await start({ othersPresent: true }, s.teacherB, mathsA);
    expect((await cancel(mine)).result.attendanceKept).toBe(4);
    expect(Object.keys(daily())).toHaveLength(4);
    expect(row(again).status).toBe('active');
  });

  it.each([true, false])('uses attendance at the later start, not the current switch (B5, started on: %s)', async (enabled) => {
    await ok(s.teacherB.put(`/api/teacher/contexts/${mathsA}/modules/attendance`, { enabled }));
    const mine = await start({ othersPresent: true });
    await start({}, s.teacherB, mathsA);
    await ok(s.teacherB.put(`/api/teacher/contexts/${mathsA}/modules/attendance`, { enabled: !enabled }));
    expect((await cancel(mine)).result.attendanceKept).toBe(enabled ? 4 : 0);
    expect(Object.keys(daily())).toHaveLength(enabled ? 4 : 0);
  });

  it('goes back when the only later lesson of the class was cancelled too', async () => {
    const mine = await start({ othersPresent: true });
    env.clock.advance(MIN);
    const theirs = await start({}, s.teacherB, mathsA);
    await cancel(theirs, {}, s.teacherB, mathsA);
    expect((await cancel(mine)).result.attendanceKept).toBe(0);
    expect(daily()).toEqual({});
  });

  it('a start that only resumed the running lesson: its later marks stay', async () => {
    const lessonId = await start();
    env.clock.advance(MIN);
    expect((await send(s.teacherA, 'lesson.start', { contextId: A(), attendance: [{ studentId: kids[0], status: 'absent' }] })).result).toMatchObject({ started: false, lessonId });
    await cancel(lessonId);
    expect(daily()).toEqual({ [kids[0]!]: 'absent||ayse' });
  });

  it('works for a lesson started before this version: nothing but the audit rows of the start is needed', async () => {
    // The start as the old version stored it is the same row and the same audit rows: no snapshot column exists.
    const lessonId = await start({ othersPresent: true });
    expect(Object.keys(row(lessonId)).filter((k) => /before|snapshot/.test(k))).toEqual(['routine_snapshot_json', 'class_name_snapshot', 'subject_name_snapshot']);
    // Without its audit rows there is nothing to go by, so nothing is guessed or removed.
    env.db.$client.exec('delete from audit_events');
    expect((await cancel(lessonId)).ok).toBe(true);
    expect(Object.keys(daily())).toHaveLength(4);
  });

  it('also with attendance switched off since the start', async () => {
    const lessonId = await start({ othersPresent: true });
    await ok(s.teacherA.put(`/api/teacher/contexts/${A()}/modules/attendance`, { enabled: false }));
    await cancel(lessonId);
    expect(daily()).toEqual({});
  });
});

describe('when (the server decides with its own clock)', () => {
  it('is offered for ten minutes, accepted for one more, then refused whatever the device says', async () => {
    const lessonId = await start();
    const t0 = env.clock.t;
    env.clock.t = t0 + LESSON_CANCEL_WINDOW_MS - 1;
    expect((await state()).lesson.cancel).not.toBeNull();
    env.clock.t = t0 + LESSON_CANCEL_WINDOW_MS;
    expect((await state()).lesson.cancel).toBeNull();
    env.clock.t = t0 + LESSON_CANCEL_WINDOW_MS + LESSON_CANCEL_GRACE_MS;
    // Pressed in time on an offline device, arrived too late: the lesson goes on.
    expect(await cancel(lessonId, { clientTime: t0 + MIN })).toMatchObject(refused('LESSON_CANCEL_TOO_LATE'));
    expect(row(lessonId).status).toBe('active');
    env.clock.t -= 1;
    expect((await cancel(lessonId)).ok).toBe(true);
  });

  it('the offer is in the ETag: it goes with the clock, and with a record that does not bump the lesson', async () => {
    const lessonId = await start();
    const url = `/api/classroom/contexts/${A()}/lesson`;
    const etag = async () => (await s.teacherA.get(url)).headers.etag as string;
    const first = await etag();
    expect(await etag()).toBe(first);
    const version = row(lessonId).version;
    await ok(s.teacherA.post(`/api/teacher/contexts/${A()}/homework`, { title: 'Workbook page 12', assignedOn: '2026-11-09', dueOn: '2026-11-10' }));
    expect(row(lessonId).version).toBe(version);
    const blocked = await etag();
    expect(blocked).not.toBe(first);
    env.clock.advance(LESSON_CANCEL_WINDOW_MS);
    expect(await etag()).not.toBe(blocked);
  });

  it('a lesson that ended, by a teacher or by itself, is not cancelled', async () => {
    const ended = await start();
    await done(s.teacherA, 'lesson.end', { contextId: A(), lessonId: ended, steps: {} });
    expect(await cancel(ended)).toMatchObject(refused('LESSON_ENDED'));
    // Started just before midnight: over at the end of its day.
    env.clock.t = Date.UTC(2026, 10, 9, 20, 58);
    await s.teacherA.login('ayse.teacher');
    const late = await start();
    env.clock.advance(3 * MIN);
    sweepForgottenLessons(env.deps);
    expect(await cancel(late)).toMatchObject(refused('LESSON_ENDED'));
    expect(row(late).status).toBe('ended');
  });
});

describe('once only, and never anything else', () => {
  it('a double tap, a replay and a second device all find it cancelled; it is done once', async () => {
    const lessonId = await start({ othersPresent: true });
    const first = await cancel(lessonId);
    await setDaily(s.teacherB, kids[0]!, 'late');
    const replay = await cancel(lessonId, { opId: first.opId });
    expect(replay).toMatchObject({ ok: true, replayed: true, result: first.result });
    expect(await cancel(lessonId)).toMatchObject({ ok: true, replayed: false, result: { cancelled: true, lessonId } });
    expect(q("select 1 from audit_events where action = 'lesson.cancel'")).toHaveLength(1);
    expect(daily()).toEqual({ [kids[0]!]: 'late||mehmet' });
    // Both taps in one batch, as an outbox sends them.
    const again = await start();
    const two = await ok(s.teacherA.post('/api/commands', { commands: [1, 2].map(() => ({ opId: v7(), type: 'lesson.cancel', payload: { contextId: A(), lessonId: again }, contextId: A(), lessonId: again })) }));
    expect(two.results.map((r: Result) => r.ok)).toEqual([true, true]);
    expect(q("select 1 from audit_events where action = 'lesson.cancel'")).toHaveLength(2);
  });

  it('a device that was offline: everything it made for the lesson is refused with the reason, and nothing is written', async () => {
    const lessonId = await start({ othersPresent: true });
    const made = env.clock.t + MIN;
    env.clock.advance(2 * MIN);
    await cancel(lessonId);
    const ref = { contextId: A(), lessonId };
    const counter = (await ok(s.teacherA.get(`/api/teacher/contexts/${A()}/counters`))).counters[0];
    const rule = (await ok(s.teacherA.get(`/api/teacher/contexts/${A()}/class-points/rules`))).rules.find((r: { value: number }) => r.value > 0);
    const template = (await ok(s.teacherA.get(`/api/teacher/contexts/${A()}/grouping`))).templates[0];
    const assistant = await ok(s.teacherA.get(`/api/classroom/contexts/${A()}/assistant/today`));
    const before = q('select count(*) n from audit_events')[0]!.n;
    const late: Array<[string, Record<string, unknown>]> = [
      ['lesson.setStage', { stageIndex: 1 }],
      ['lesson.timer.start', {}],
      ['lesson.stillTeaching', {}],
      ['lesson.setTopics', { topicIds: [] }],
      ['lesson.end', { steps: { reflection: { rating: 4 } } }],
      ['attendance.setDaily', { studentId: kids[0], status: 'absent' }],
      ['attendance.setLessonException', { studentId: kids[0], status: 'late' }],
      ['attendance.markAllPresent', {}],
      ['counter.tap', { counterId: counter.id, studentId: kids[0] }],
      ['achievements.award', { achievementId: defaultAchievementId('teacher.sunshine'), studentIds: [kids[0]] }],
      ['secret.draw', {}],
      ['secret.reveal', {}],
      ['lessonGoals.set', { text: 'We can name five animals.' }],
      ['classPoints.give', { ruleId: rule.id, ruleValue: rule.value, studentIds: [kids[0]] }],
      ['classPoints.undo', { batchId: v7() }],
      ['classPoints.chooseCharacter', { studentId: kids[0], pictureId: v7() }],
      ['grouping.apply', { templateId: template.id }],
      ['grouping.clear', {}],
      ['assistant.checkDuty', { checked: true, responsibilityId: assistant.responsibilities[0].id }],
    ];
    for (const [type, extra] of late) expect(await send(s.teacherA, type, { ...ref, ...extra }, { clientTime: made }), type).toMatchObject(refused('LESSON_CANCELLED'));
    expect(q('select count(*) n from audit_events')[0]!.n).toBe(before);
    expect(row(lessonId)).toMatchObject({ status: 'cancelled', reflection_json: null });
    expect(daily()).toEqual({});
    // The teacher area cannot write into it either.
    const teacher = await s.teacherA.put(`/api/teacher/lessons/${lessonId}/exceptions`, { lessonId, studentId: kids[0], status: 'late' });
    expect(teacher.status).toBe(409);
    expect(teacher.body.error.details.reason).toBe('LESSON_CANCELLED');
  });

  it('a cancel queued offline that arrives after another device recorded something is refused; the lesson goes on', async () => {
    const lessonId = await start();
    const pressed = env.clock.t + MIN;
    const counter = (await state()).counters.counters[0];
    env.clock.advance(3 * MIN);
    await done(s.teacherA, 'counter.tap', { contextId: A(), lessonId, counterId: counter.id, studentId: kids[0] });
    env.clock.advance(MIN);
    expect(await cancel(lessonId, { clientTime: pressed })).toMatchObject(refused('LESSON_CANCEL_BLOCKED'));
    expect((await state()).lesson).toMatchObject({ id: lessonId, status: 'active' });
  });

  it('only who may end the lesson may cancel it (LES-4, ACC-10, DAT-1)', async () => {
    const lessonId = await start({ othersPresent: true });
    const other = await cancel(lessonId, {}, s.teacherB);
    expect(other).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    expect((await s.admin.post('/api/commands', { commands: [{ opId: v7(), type: 'lesson.cancel', payload: { contextId: A(), lessonId } }] })).status).toBe(403);
    expect(await cancel(lessonId, {}, s.teacherB, mathsA)).toMatchObject(refused('WRONG_LESSON'));
    expect(await cancel(lessonId, { lessonId: v7() })).toMatchObject(refused('WRONG_LESSON'));
    expect(row(lessonId).status).toBe('active');
    // Nor may another teacher learn that it was cancelled.
    await cancel(lessonId);
    expect(await cancel(lessonId, {}, s.teacherB)).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    expect(await cancel(lessonId, {}, s.teacherB, mathsA)).toMatchObject({ ok: false });
    const archived = await start();
    await ok(s.admin.post(`/api/admin/classes/${s.c3a.id}/archive`));
    expect((await cancel(archived)).ok).toBe(false);
    expect(row(archived).status).toBe('active');
  });
});

describe('what a person recorded rules it out (one per module)', () => {
  const ref = (lessonId: string) => ({ contextId: A(), lessonId });
  const blockedBy = async () => (await state()).lesson.cancel.blockedBy as string[];
  /** Refused with the kind, and nothing of the lesson is touched. */
  async function expectBlocked(lessonId: string, kinds: string[]) {
    expect(await blockedBy()).toEqual(kinds);
    const marks = daily();
    expect(await cancel(lessonId)).toMatchObject(refused('LESSON_CANCEL_BLOCKED'));
    expect(row(lessonId).status).toBe('active');
    expect(daily()).toEqual(marks);
  }

  it('Class Points: plus and minus points, until they are undone; a character a child chose', async () => {
    const rules = (await ok(s.teacherA.get(`/api/teacher/contexts/${A()}/class-points/rules`))).rules as Array<{ id: string; value: number }>;
    const lessonId = await start({ othersPresent: true });
    for (const rule of [rules.find((r) => r.value > 0)!, rules.find((r) => r.value < 0)!]) {
      const batchId = v7();
      await done(s.teacherA, 'classPoints.give', { ...ref(lessonId), ruleId: rule.id, ruleValue: rule.value, studentIds: [kids[0]] }, { opId: batchId });
      await expectBlocked(lessonId, ['classPoints']);
      await done(s.teacherA, 'classPoints.undo', { ...ref(lessonId), batchId });
      expect(await blockedBy()).toEqual([]);
    }
    const picture = q('select id from class_point_pictures where owner_user_id = ? and starting = 1 limit 1', s.ayse.id)[0]!;
    env.clock.advance(-2000);
    await done(s.teacherA, 'classPoints.chooseCharacter', { ...ref(lessonId), studentId: kids[1], pictureId: picture.id });
    await expectBlocked(lessonId, ['other']);
    await done(s.teacherA, 'lesson.end', { ...ref(lessonId), steps: {} });
    const next = await start();
    expect((await cancel(next)).ok).toBe(true);
  });

  it('Achievements: an award, until it is undone', async () => {
    const lessonId = await start({ othersPresent: true });
    const award = await done(s.teacherA, 'achievements.award', { ...ref(lessonId), achievementId: defaultAchievementId('teacher.sunshine'), studentIds: [kids[0]] });
    await expectBlocked(lessonId, ['achievements']);
    await done(s.teacherA, 'achievements.undo', { ...ref(lessonId), awardIds: award.awardIds });
    expect((await cancel(lessonId)).ok).toBe(true);
  });

  it('Counters: a tap, for a child or the whole class, until it is undone', async () => {
    const lessonId = await start({ othersPresent: true });
    const counter = (await state()).counters.counters[0];
    const tap = await done(s.teacherA, 'counter.tap', { ...ref(lessonId), counterId: counter.id, studentId: kids[0] });
    await expectBlocked(lessonId, ['counters']);
    await done(s.teacherA, 'counter.void', { ...ref(lessonId), eventId: tap.eventId });
    expect((await cancel(lessonId)).ok).toBe(true);
  });

  it('Attendance for this lesson only (ATT-2), until it is cleared', async () => {
    const lessonId = await start({ othersPresent: true });
    await done(s.teacherA, 'attendance.setLessonException', { ...ref(lessonId), studentId: kids[0], status: 'late' });
    await expectBlocked(lessonId, ['attendance']);
    await done(s.teacherA, 'attendance.setLessonException', { ...ref(lessonId), studentId: kids[0], status: null });
    expect((await cancel(lessonId)).ok).toBe(true);
  });

  it('Secret Students: a reveal (the class saw the names)', async () => {
    const lessonId = await start({ othersPresent: true });
    await done(s.teacherA, 'secret.draw', ref(lessonId));
    await done(s.teacherA, 'secret.reveal', ref(lessonId));
    await expectBlocked(lessonId, ['secretStudents']);
  });

  it('Groups: while they are on the screen', async () => {
    const templates = (await ok(s.teacherA.get(`/api/teacher/contexts/${A()}/grouping`))).templates;
    const lessonId = await start({ othersPresent: true });
    await done(s.teacherA, 'grouping.apply', { ...ref(lessonId), templateId: templates[0].id });
    await expectBlocked(lessonId, ['groups']);
    await done(s.teacherA, 'grouping.clear', ref(lessonId));
    expect((await cancel(lessonId)).ok).toBe(true);
  });

  it('Lesson goal: one set or changed in the lesson; not the one typed on the start screen', async () => {
    const lessonId = await start({ steps: { lessonGoal: { text: 'We can name five animals.' } } });
    env.clock.advance(-2000);
    expect(await blockedBy()).toEqual([]);
    await done(s.teacherA, 'lessonGoals.set', { ...ref(lessonId), text: 'We can name ten animals.' });
    await expectBlocked(lessonId, ['lessonGoal']);
    await done(s.teacherA, 'lessonGoals.set', { ...ref(lessonId), text: '' });
    expect((await cancel(lessonId)).ok).toBe(true);
  });

  it('Topics: changed in the lesson, until they are again those of the start; stage, timer and board choices never do', async () => {
    const [t1, t2] = (await ok(s.teacherA.get(`/api/classroom/contexts/${A()}/topics`))).topics as Array<{ id: string }>;
    const lessonId = await start({ topicIds: [t1!.id] });
    await done(s.teacherA, 'lesson.setStage', { ...ref(lessonId), stageIndex: 1 });
    await done(s.teacherA, 'lesson.setDisplay', { ...ref(lessonId), assistantVisible: false });
    expect(await blockedBy()).toEqual([]);
    await done(s.teacherA, 'lesson.setTopics', { ...ref(lessonId), topicIds: [t2!.id] });
    await expectBlocked(lessonId, ['topics']);
    await done(s.teacherA, 'lesson.setTopics', { ...ref(lessonId), topicIds: [] });
    await expectBlocked(lessonId, ['topics']);
    await done(s.teacherA, 'lesson.setTopics', { ...ref(lessonId), topicIds: [t1!.id] });
    expect((await cancel(lessonId)).ok).toBe(true);
  });

  it('Assistant: a duty ticked in the lesson; ticks of the start screen go back to what they were', async () => {
    await ok(s.teacherA.post(`/api/teacher/contexts/${A()}/assistant/plan`, {}));
    // Without achievements, so the first tick earns nothing here (the next test).
    await ok(s.teacherA.put(`/api/teacher/contexts/${A()}/modules/achievements`, { enabled: false }));
    const today = () => ok(s.teacherA.get(`/api/classroom/contexts/${A()}/assistant/today`));
    const { responsibilities: [r1, r2, r3], assistant } = await today();
    const helper = assistant.id;
    const first = await start({ othersPresent: true });
    await done(s.teacherA, 'assistant.checkDuty', { ...ref(first), responsibilityId: r1.id, checked: true });
    await expectBlocked(first, ['assistant']);
    await done(s.teacherA, 'lesson.end', { ...ref(first), steps: {} });
    env.clock.advance(MIN);
    // The next lesson's start screen: r1 unticked, r2 ticked.
    const second = await start({ steps: { assistant: { studentId: helper, check: [r2.id], uncheck: [r1.id] } } });
    expect((await today()).checked).toEqual([r2.id]);
    env.clock.advance(MIN);
    // Ticked and taken back in the lesson: no record is left of it, so it does not block and is not touched.
    await done(s.teacherA, 'assistant.checkDuty', { ...ref(second), responsibilityId: r3.id, checked: true });
    await done(s.teacherA, 'assistant.checkDuty', { ...ref(second), responsibilityId: r3.id, checked: false });
    expect(await blockedBy()).toEqual([]);
    expect((await cancel(second)).ok).toBe(true);
    expect((await today()).checked).toEqual([r1.id]);
  });

  it('An automatic achievement of the assistant blocks without saying what it is', async () => {
    await ok(s.teacherA.post(`/api/teacher/contexts/${A()}/achievements/start`, { mode: 'quiet' }));
    await ok(s.teacherA.post(`/api/teacher/contexts/${A()}/assistant/plan`, {}));
    const today = await ok(s.teacherA.get(`/api/classroom/contexts/${A()}/assistant/today`));
    const lessonId = await start({ steps: { assistant: { studentId: today.assistant.id, check: today.responsibilities.map((r: any) => r.id), uncheck: [] } } });
    expect(q("select 1 from student_achievements where source = 'auto' and source_ref = 'event:assistant'").length).toBeGreaterThan(0);
    await expectBlocked(lessonId, ['other']);
  });

  it('an automatic achievement does not add a reason beside duties, and stays after they are unticked', async () => {
    await ok(s.teacherA.post(`/api/teacher/contexts/${A()}/achievements/start`, { mode: 'quiet' }));
    await ok(s.teacherA.post(`/api/teacher/contexts/${A()}/assistant/plan`, {}));
    const today = await ok(s.teacherA.get(`/api/classroom/contexts/${A()}/assistant/today`));
    const lessonId = await start();
    const duty = { ...ref(lessonId), responsibilityId: today.responsibilities[0].id };
    await done(s.teacherA, 'assistant.checkDuty', { ...duty, checked: true });
    await expectBlocked(lessonId, ['assistant']);
    await done(s.teacherA, 'assistant.checkDuty', { ...duty, checked: false });
    await expectBlocked(lessonId, ['other']);
    expect(q("select id from student_achievements where revoked_at is null").length).toBeGreaterThan(0);
  });

  it('Homework: given or checked for the class since the start; not what was there before', async () => {
    const old = await ok(s.teacherA.post(`/api/teacher/contexts/${A()}/homework`, { title: 'Workbook page 12', assignedOn: '2026-11-09', dueOn: '2026-11-09' }));
    await ok(s.teacherA.post(`/api/teacher/homework/${old.id}/marks`, { changes: [{ studentId: kids[1], status: 'completed' }] }));
    const lessonId = await start(); // Same clock tick as the homework created before it.
    expect(await blockedBy()).toEqual([]);
    env.clock.advance(-2000);
    const mark = await ok(s.teacherA.post(`/api/teacher/homework/${old.id}/marks`, { changes: [{ studentId: kids[0], status: 'missing' }] }));
    await expectBlocked(lessonId, ['homework']);
    await ok(s.teacherA.post(`/api/teacher/homework/${old.id}/marks/undo`, { batchId: mark.batchId }));
    expect(await blockedBy()).toEqual([]);
    const assigned = await ok(s.teacherA.post(`/api/teacher/contexts/${A()}/homework`, { title: 'Workbook page 13', assignedOn: '2026-11-09', dueOn: '2026-11-10' }));
    await expectBlocked(lessonId, ['homework']);
    await ok(s.teacherA.post(`/api/teacher/homework/${assigned.id}/archive`, { archived: true }));
    await expectBlocked(lessonId, ['homework']);
  });

  it('what happened in another class+subject does not block', async () => {
    const lessonId = await start({ othersPresent: true });
    const theirs = await start({ othersPresent: true }, s.teacherB, mathsA);
    await done(s.teacherB, 'attendance.setLessonException', { contextId: mathsA, lessonId: theirs, studentId: kids[0], status: 'late' });
    await ok(s.teacherB.post(`/api/teacher/contexts/${mathsA}/homework`, { title: 'Sums', assignedOn: '2026-11-09', dueOn: '2026-11-10' }));
    expect(await blockedBy()).toEqual([]);
    expect((await cancel(lessonId)).ok).toBe(true);
    expect(row(theirs).status).toBe('active');
  });

  it('every module that keeps something for a lesson has a rule: a new table with a lesson id fails here until it has one', () => {
    const tables = Object.values(schema as Record<string, unknown>)
      .filter((t): t is Table => is(t, Table))
      .filter((t) => Object.values(getTableColumns(t)).some((c) => c.name === 'lesson_id'))
      .map((t) => getTableName(t))
      .sort();
    const ruledBy: Record<string, string> = {
      attendance_lesson_exceptions: 'attendance',
      class_point_events: 'classPoints',
      counter_events: 'counters',
      counter_lesson_resets: 'counters',
      lesson_goals: 'lessonGoals',
      lesson_groupings: 'grouping',
      secret_rounds: 'secretStudents',
      student_achievements: 'achievements',
      threshold_crossings: 'counters',
    };
    // Written only when a lesson ends by itself (D-218): never for a running one.
    const notOfARunningLesson = ['lesson_auto_end_emails'];
    expect(tables).toEqual([...Object.keys(ruledBy), ...notOfARunningLesson].sort());
    const withRule = new Set(SERVER_MODULES.filter((m) => m.lessonCancel).flatMap((m) => [m.key as string, (m.policyKey ?? '') as string]));
    for (const [table, module] of Object.entries(ruledBy)) expect(withRule.has(module), `${table} (${module})`).toBe(true);
    // Not stored for a lesson, but recorded during one or written by its start.
    for (const module of ['homework', 'assistant', 'lessons']) expect(withRule.has(module), module).toBe(true);
    expect(LESSON_CANCEL_BLOCKS).toContain('other');
  });
});

describe('a Secret Student draw is no turn, and nobody learns of it (SEC-2, SEC-3)', () => {
  it('the draw does not count for the rotation: over many cancelled lessons everyone keeps their turn', async () => {
    await ok(s.teacherA.put(`/api/teacher/contexts/${A()}/secret/settings`, { count: 2 }));
    for (let i = 0; i < 3; i++) {
      const lessonId = await start({ othersPresent: true });
      await done(s.teacherA, 'secret.draw', { contextId: A(), lessonId });
      await cancel(lessonId);
    }
    expect(q('select * from secret_selections')).toEqual([]);
    expect(q('select distinct status, revealed_at from secret_rounds')).toEqual([{ status: 'withdrawn', revealed_at: null }]);
    // Two real draws of two now reach all four children once: no cancelled turn was counted.
    for (let i = 0; i < 2; i++) {
      const lessonId = await start({ othersPresent: true });
      await done(s.teacherA, 'secret.draw', { contextId: A(), lessonId });
      await done(s.teacherA, 'lesson.end', { contextId: A(), lessonId, steps: {} });
      env.clock.advance(MIN);
    }
    expect(q("select student_id, count(*) n from secret_selections where status = 'revealed' group by student_id").map((r) => r.n)).toEqual([1, 1, 1, 1]);
  });

  it('silently restores the original slot in a colleague’s running round when the mistaken absence is undone (B4)', async () => {
    await ok(s.teacherB.put(`/api/teacher/contexts/${mathsA}/secret/settings`, { count: 1 }));
    const theirs = await start({ othersPresent: true }, s.teacherB, mathsA);
    const ref = { contextId: mathsA, lessonId: theirs };
    const { roundId } = await done(s.teacherB, 'secret.draw', ref);
    const slots = () => q('select id, student_id, status, replaced_selection_id from secret_selections where round_id = ?', roundId);
    const before = slots();
    const original = before[0]!.student_id;
    const url = `/api/classroom/lessons/${theirs}/secret`;
    const publicBefore = await ok(s.teacherB.get(url));
    const mine = await start({ attendance: [{ studentId: original, status: 'absent' }] });
    expect(slots()).toContainEqual(expect.objectContaining({ student_id: original, status: 'withdrawn_absent' }));
    expect(slots()).toContainEqual(expect.objectContaining({ status: 'sealed', replaced_selection_id: before[0]!.id }));
    expect((await cancel(mine)).result.attendanceKept).toBe(0);
    expect(slots()).toEqual(before);
    expect(await ok(s.teacherB.get(url))).toEqual(publicBefore);
    await done(s.teacherB, 'secret.reveal', ref);
    expect((await ok(s.teacherB.get(url))).reveal).toMatchObject({ selections: [{ student: { id: original } }], absent: [] });
  });

  it.each([false, true])('takes back imported students after absent replacement and redraw (BC2, legacy: %s)', async (legacy) => {
    const list = '8410 Leyla Duru\n8420 Kerem Demir\n8430 Elif Güner';
    const batch = await ok(s.teacherA.post('/api/import/batches', { classId: s.c3a.id, text: list }));
    const imported = await ok(s.teacherA.post(`/api/import/batches/${batch.id}/commit`, {}));
    expect(imported.counts.added).toBe(3);
    const importedIds = q('select id from students where student_number in (?, ?, ?)', '8410', '8420', '8430').map((r) => r.id);
    await ok(s.teacherA.put(`/api/teacher/contexts/${A()}/secret/settings`, { count: 1 }));
    // Only imported children can be picked.
    const lessonId = await start({ othersPresent: true, attendance: kids.map((studentId) => ({ studentId, status: 'absent' })) });
    const ref = { contextId: A(), lessonId };
    const { roundId } = await done(s.teacherA, 'secret.draw', ref);
    const picked = q('select student_id from secret_selections where round_id = ?', roundId)[0]!.student_id;
    expect(importedIds).toContain(picked);
    await done(s.teacherA, 'attendance.setLessonException', { ...ref, studentId: picked, status: 'absent' });
    await done(s.teacherA, 'attendance.setLessonException', { ...ref, studentId: picked, status: null });
    await done(s.teacherA, 'secret.redraw', { ...ref, confirm: true });
    const selections = env.db.select().from(schema.secretSelections).all();
    expect(selections.map((r) => r.status).sort()).toEqual(['sealed', 'withdrawn_absent', 'withdrawn_redraw']);
    expect((await cancel(lessonId)).ok).toBe(true);
    if (legacy) {
      env.db.insert(schema.secretSelections).values(selections.map((r) => ({ ...r, status: r.status === 'sealed' ? 'withdrawn_cancelled' as const : r.status }))).onConflictDoNothing().run();
    } else {
      expect(q('select * from secret_selections')).toEqual([]);
    }
    // Even before legacy cleanup, the personal export count must not identify who was drawn.
    const { token } = await ok(s.admin.post(`/api/admin/students/${picked}/export`, {}));
    const download = await env.app.inject({ url: `/api/admin/exports/${token}`, headers: { cookie: [...s.admin.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
    const zip = await JSZip.loadAsync(download.rawPayload);
    expect(zip.file('tables/secret_selections.csv')).toBeNull();
    expect(JSON.parse((await zip.file('manifest.json')!.async('string'))).secretStudentChoicesNotRevealed).toBe(0);
    if (legacy) {
      const restart = await buildApp(env.deps);
      await restart.close();
    }
    expect(q('select * from secret_selections')).toEqual([]);
    expect((await ok(s.teacherA.get(`/api/teacher/contexts/${A()}/secret/history`))).rounds).toEqual([]);
    expect(JSON.stringify(q("select after_json, before_json from audit_events where entity = 'secret_round'"))).not.toContain(picked);
    const undone = await ok(s.teacherA.post(`/api/import/batches/${batch.id}/revert`, { confirm: true }));
    expect(undone.rows.map((r: { revertOutcome: string }) => r.revertOutcome)).toEqual(['removed', 'removed', 'removed']);
    expect(q('select id from students where student_number in (?, ?, ?)', '8410', '8420', '8430')).toEqual([]);
    const again = await ok(s.teacherB.post('/api/import/batches', { classId: s.c3b.id, text: list }));
    expect((await ok(s.teacherB.post(`/api/import/batches/${again.id}/commit`, {}))).counts.added).toBe(3);
  });

  it('the screen and the ETag offer the cancel the same with and without a draw, and the audit rows name nobody', async () => {
    const lessonId = await start({ othersPresent: true });
    /** The offer's part of the ETag: one figure per kind, always as long. */
    const part = async () => /\.c([01]+)\./.exec((await s.teacherA.get(`/api/classroom/contexts/${A()}/lesson`)).headers.etag as string)?.[1];
    const before = (await state()).lesson.cancel;
    const none = '0'.repeat(LESSON_CANCEL_BLOCKS.length);
    expect(await part()).toBe(none);
    await done(s.teacherA, 'secret.draw', { contextId: A(), lessonId });
    expect((await state()).lesson.cancel).toEqual(before);
    expect(await part()).toBe(none);
    await done(s.teacherA, 'attendance.setLessonException', { contextId: A(), lessonId, studentId: kids[0], status: 'late' });
    expect(await part()).toBe(LESSON_CANCEL_BLOCKS.map((b) => (b === 'attendance' ? '1' : '0')).join(''));
    await done(s.teacherA, 'attendance.setLessonException', { contextId: A(), lessonId, studentId: kids[0], status: null });
    const chosen = q('select student_id from secret_selections').map((x) => x.student_id as string);
    expect(chosen.length).toBeGreaterThan(0);
    const r = await cancel(lessonId);
    expect(Object.keys(r.result).sort()).toEqual(['attendanceKept', 'cancelled', 'lessonId']);
    const audits = q("select after_json, before_json from audit_events where action in ('lesson.cancel', 'secret.withdraw_cancelled')");
    expect(audits).toHaveLength(2);
    for (const id of chosen) expect(JSON.stringify(audits)).not.toContain(id);
    // Attendance going back (every mark removed) never replaces a Secret Student of the cancelled lesson.
    expect(q("select 1 from audit_events where action like 'secret.replace%'")).toHaveLength(0);
    // The reveal route shows nothing of it.
    expect((await ok(s.teacherA.get(`/api/classroom/lessons/${lessonId}/secret`))).reveal).toBeNull();
  });
});

describe('it counts nowhere: every read answers as if the lesson had never been started', () => {
  /** Reads that list what happened (the point of an audit trail), or hold a time or a file of their own. */
  const NOT_COMPARED = new Set([
    '/api/admin/audit', // the audit log itself
    '/api/admin/audit/codes',
    '/api/teacher/classes/:classId/attendance/history', // the change log of the attendance (ACC-9)
    '/api/teacher/contexts/:contextId/class-points/history', // the ledger: a give that was undone stays in it, marked as undone (D-219; checked below)
    '/api/admin/maintenance',
    '/api/auth/sessions',
    '/api/auth/me',
  ]);
  /** Every GET endpoint whose address needs only the class, the subject, a child, a counter, homework or the year. */
  async function readEverything(extra: Record<string, string>) {
    const values: Record<string, string> = { contextId: A(), classId: s.c3a.id, studentId: kids[0]!, yearId: s.year.id, ...extra };
    const out: Record<string, unknown> = {};
    // Every app of this file adds its endpoints to the one list: each address once, or this reads all of them dozens of times.
    for (const ep of new Map(registeredEndpoints.map((e) => [`${e.method} ${e.path}`, e])).values()) {
      if (ep.method !== 'GET' || NOT_COMPARED.has(ep.path) || !['teacher', 'admin', 'classroom', 'user', 'account'].includes(ep.access)) continue;
      const names = [...ep.path.matchAll(/:(\w+)/g)].map((m) => m[1]!);
      if (names.some((n) => !values[n])) continue;
      const url = ep.path.replace(/:(\w+)/g, (_, n: string) => values[n]!);
      for (const c of ep.access === 'admin' ? [s.admin] : [s.teacherA]) {
        const suffix = /report|usage/.test(url) ? '?from=2026-11-01&to=2026-11-30' : '';
        const r = await c.get(`${url}${suffix}`);
        // The stamp of the attendance only tells devices to read it again.
        out[`${ep.access} ${ep.path}`] = r.status === 200 ? JSON.parse(JSON.stringify(r.body ?? null, (k, v) => (k === 'attendanceStamp' ? undefined : v))) : r.status;
      }
    }
    return out;
  }

  it('reports (teacher, administrator, usage, CSV, timeline), histories, counts, cards, notices, lists', async () => {
    await ok(s.teacherA.post(`/api/teacher/contexts/${A()}/assistant/plan`, {}));
    await ok(s.teacherA.put(`/api/teacher/contexts/${A()}/modules/achievements`, { enabled: false }));
    const templates = (await ok(s.teacherA.get(`/api/teacher/contexts/${A()}/grouping`))).templates;
    const rules = (await ok(s.teacherA.get(`/api/teacher/contexts/${A()}/class-points/rules`))).rules as Array<{ id: string; value: number }>;
    const hw = await ok(s.teacherA.post(`/api/teacher/contexts/${A()}/homework`, { title: 'Workbook page 12', assignedOn: '2026-11-09', dueOn: '2026-11-09' }));
    // One held lesson with everything in it, so every reader has something to show.
    const held = await start({ othersPresent: true, steps: { lessonGoal: { text: 'We can name five animals.' } } });
    const counter = (await state()).counters.counters[0];
    const all = async (lessonId: string, keep: boolean) => {
      const ref = { contextId: A(), lessonId };
      const tap = await done(s.teacherA, 'counter.tap', { ...ref, counterId: counter.id, studentId: kids[0] });
      await done(s.teacherA, 'grouping.apply', { ...ref, templateId: templates[0].id });
      await done(s.teacherA, 'secret.draw', ref);
      const batchId = v7();
      await done(s.teacherA, 'classPoints.give', { ...ref, ruleId: rules[0]!.id, ruleValue: rules[0]!.value, studentIds: [kids[0]] }, { opId: batchId });
      if (!keep) {
        await done(s.teacherA, 'counter.void', { ...ref, eventId: tap.eventId });
        await done(s.teacherA, 'classPoints.undo', { ...ref, batchId });
        await done(s.teacherA, 'grouping.clear', ref);
      }
    };
    await all(held, true);
    env.clock.advance(20 * MIN);
    await done(s.teacherA, 'lesson.end', { contextId: A(), lessonId: held, steps: { lessonGoal: { outcome: 'reached' }, reflection: { rating: 4 } } });
    await setDaily(s.teacherB, kids[1]!, 'late', 'Bus');
    env.clock.advance(MIN);
    const extra = { counterId: counter.id as string, assignmentId: hw.id as string };
    const before = await readEverything(extra);
    // Enough was really read, and the held lesson is in it.
    expect(Object.values(before).filter((v) => typeof v === 'object').length).toBeGreaterThan(80);
    const report = before['teacher /api/teacher/contexts/:contextId/report'] as { sections: any[] };
    expect(report.sections.map((x) => x.key)).toEqual(expect.arrayContaining(['overview', 'attendance', 'counters', 'secretStudents', 'assistant', 'groupingHistory', 'homework', 'lessonGoals', 'classPoints']));

    const lessonId = await start({ attendance: [{ studentId: kids[1], status: 'absent' }, { studentId: kids[2], status: 'late' }], othersPresent: true, steps: { lessonGoal: { text: 'We can count to ten.' } } });
    await all(lessonId, false);
    // Prove the running lesson is visible without repeating the entire before/after sweep a third time.
    const running = await ok(s.teacherA.get('/api/classroom/lessons/active'));
    expect(running).not.toEqual(before['classroom /api/classroom/lessons/active']);
    expect(running.lessons.map((l: { lessonId: string }) => l.lessonId)).toContain(lessonId);
    expect((await cancel(lessonId)).ok).toBe(true);
    const after = await readEverything(extra);
    const differs = Object.keys(before).filter((key) => JSON.stringify(after[key]) !== JSON.stringify(before[key]));
    expect(differs).toEqual([]);
    const ledger = (await ok(s.teacherA.get(`/api/teacher/contexts/${A()}/class-points/history`))).lines as Array<{ voidedAt: number | null }>;
    expect(ledger.map((l) => l.voidedAt !== null)).toEqual([true, false]);
  });

  it('a report about one child has no Secret Students section because of it', async () => {
    const lessonId = await start({ othersPresent: true });
    await done(s.teacherA, 'secret.draw', { contextId: A(), lessonId });
    const secretOf = async () => (await ok(s.teacherA.get(`/api/teacher/contexts/${A()}/report?from=2026-11-01&to=2026-11-30&studentId=${kids[0]}`))).sections.filter((x: any) => x.key === 'secretStudents');
    expect(await secretOf()).toHaveLength(1);
    await cancel(lessonId);
    expect(await secretOf()).toHaveLength(0);
  });

  it('weekly lessons, an abandoned count and lesson lists do not know it', async () => {
    const lessonId = await start({ othersPresent: true });
    await cancel(lessonId);
    const report = await ok(s.teacherA.get(`/api/teacher/contexts/${A()}/report?from=2026-11-01&to=2026-11-30`));
    const overview = report.sections.find((x: any) => x.key === 'overview');
    for (const key of ['lessons', 'days', 'abandoned']) expect(overview.metrics.find((m: any) => m.key === key).cell, key).toMatchObject({ v: 0 });
    expect((await ok(s.teacherA.get(`/api/teacher/classes/${s.c3a.id}/attendance?date=2026-11-09`))).lessons).toEqual([]);
    expect((await ok(s.teacherA.get(`/api/teacher/contexts/${A()}/secret/history`))).rounds).toEqual([]);
  });
});
