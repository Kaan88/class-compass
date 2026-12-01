/**
 * Class Points in achievements, reports and AI tools (S38e, D-225): CPT-14. The achievement rules count PLUS points
 * earned over the lifetime (a minus never blocks one, a reset takes none back), the report section holds counts
 * only (denominators, "not recorded" is never 0, no total, names in name order), and minus counts are for the
 * teacher alone: not in the administrator's report, not for an AI tool (class_report, student_timeline, the
 * Assistant), never a take-away reason. Test clock: Monday 2026-11-09 Europe/Istanbul. Fictional names only.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { endOfLocalDay } from '../../src/domain/dates.ts';
import { defaultAchievementId } from '../../src/shared/achievements.ts';
import type { Report, ReportCell, ReportSection } from '../../src/shared/contracts/reports.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { cmd, endLesson, startLesson } from '../lesson-helpers.ts';
import { Mcp, makeToken, setAi } from '../mcp-helpers.ts';
import { addStudent, buildSchool, ok, type School } from '../school-fixture.ts';

let env: TestEnv;
let s: School;
let ada: string;
let bora: string;
let cem: string;
let lessonId: string;
const REASON = 'Takereasonxyz after the trip';

beforeEach(async () => {
  env = await makeEnv();
  s = await buildSchool(env);
  const kids = [];
  for (const fullName of ['Ada Yıldız', 'Bora Kaya', 'Cem Aksoy']) kids.push(await addStudent(s.teacherA, s.c3a.id, { fullName }));
  [ada, bora, cem] = kids.map((k) => k.id) as [string, string, string];
});
afterEach(async () => env.app.close());

const base = () => `/api/teacher/contexts/${s.ctxA.id}/class-points`;
const enable = (enabled = true) => ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/classPoints`, { enabled }));
const rules = async () => (await ok(s.teacherA.get(`${base()}/rules`))).rules as Array<{ id: string; label: { en?: string }; value: number }>;
const rule = async (name: string) => (await rules()).find((r) => r.label.en === name)!.id;
const give = (ruleId: string, studentIds: string[]) => cmd(s.teacherA, 'classPoints.give', { contextId: s.ctxA.id, lessonId, ruleId, studentIds });
const awardsOf = async (studentId: string) => ((await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/students/${studentId}/achievements`))).awards as Array<{ achievementId: string; revokedAt: number | null }>).filter((a) => a.revokedAt === null).map((a) => a.achievementId);
const startAchievements = () => ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/achievements/start`, { mode: 'quiet' }));
const reportOf = (c = s.teacherA, scope: 'teacher' | 'admin' = 'teacher'): Promise<Report> => ok(c.get(`/api/${scope}/contexts/${s.ctxA.id}/report?sections=classPoints`));
const sectionOf = (r: Report): ReportSection | undefined => r.sections.find((x) => x.key === 'classPoints');
const table = (sec: ReportSection, key: string) => sec.tables.find((t) => t.key === key)!;
const cellOf = (sec: ReportSection, tableKey: string, rowKey: string, column: string): ReportCell => {
  const t = table(sec, tableKey);
  return t.rows.find((r) => r.key === rowKey)!.cells[t.columns.findIndex((c) => c.key === column)]!;
};
const bonus = async (value = 10) => (await ok(s.teacherA.post(`${base()}/rules`, { label: { en: 'Big effort bonus', tr: 'Büyük çaba' }, icon: 'rocket', value }))).id as string;
const characterChoices = (studentId: string) => ok(s.teacherA.get(`/api/classroom/contexts/${s.ctxA.id}/class-points/characters/students/${studentId}?lessonId=${lessonId}`));

/** Configure a real unlock rather than a picture the child could already choose from the starting set. */
async function characterStep(threshold: number) {
  const library = '/api/teacher/class-points/characters';
  const { pictures: [picture] } = await ok(s.teacherA.get(library));
  const pictureId: string = picture.id;
  await ok(s.teacherA.patch(`${library}/pictures/${pictureId}`, {
    name: picture.name, characterId: picture.characterId, stage: picture.stage, starting: false, archived: false,
  }));
  await ok(s.teacherA.post(`${base()}/steps`, { threshold, kind: 'character', pictureIds: [pictureId] }));
  return pictureId;
}

/** Module on, a lesson running. */
async function lessonWithPoints() {
  await enable();
  lessonId = await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true });
  return { hand: await rule('Raised hand'), great: await rule('Great idea'), minus: await rule('Did not listen') };
}

describe('achievements: the classPoints category (CPT-14)', () => {
  it('ships the lifetime defaults in the classPoints category, active and positive', async () => {
    const o = await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/achievements`));
    const mine = o.definitions.filter((d: any) => d.category === 'classPoints');
    expect(mine.map((d: any) => d.key).sort()).toEqual(['classPoints.first', 'classPoints.p100', 'classPoints.p200', 'classPoints.p50', 'classPoints.privilege', 'classPoints.step']);
    expect(mine.every((d: any) => d.kind === 'auto' && !d.inactive)).toBe(true);
  });

  it('first point, 50 plus points, a step and a privilege done earn badges; a minus never blocks one; a reset takes none back', async () => {
    const { hand, minus } = await lessonWithPoints();
    await startAchievements();
    // A child with only minus points earns nothing.
    await give(minus, [bora]);
    expect(await awardsOf(bora)).toEqual([]);
    // A minus before the first plus does not stop the first-point badge.
    await give(minus, [ada]);
    await give(hand, [ada]);
    expect(await awardsOf(ada)).toEqual([defaultAchievementId('classPoints.first')]);
    // 50 plus points over the lifetime (a minus in between changes nothing): 1 + 5 x 10 = 51.
    const big = await bonus(10);
    for (let i = 0; i < 5; i++) {
      await give(big, [ada]);
      await give(minus, [ada]);
    }
    expect(await awardsOf(ada)).toContain(defaultAchievementId('classPoints.p50'));
    expect(await awardsOf(ada)).not.toContain(defaultAchievementId('classPoints.p100'));
    // A reset restarts the total, not what was earned: the badge stays and nothing is awarded twice.
    await ok(s.teacherA.post(`${base()}/resets`, { studentId: ada }));
    const before = (await awardsOf(ada)).sort();
    await give(hand, [ada]);
    expect((await awardsOf(ada)).sort()).toEqual(before);
    // Another 50 after the reset reaches 100 plus points earned over the lifetime.
    for (let i = 0; i < 5; i++) await give(big, [ada]);
    expect(await awardsOf(ada)).toContain(defaultAchievementId('classPoints.p100'));
    // A child who had only minus points so far earns the first-point badge with the first plus.
    await give(hand, [bora]);
    expect(await awardsOf(bora)).toContain(defaultAchievementId('classPoints.first'));
  });

  it('a step reached (also quietly) and a privilege ticked done earn their badges', async () => {
    const { great, hand } = await lessonWithPoints();
    await startAchievements();
    await ok(s.teacherA.post(`${base()}/steps`, { threshold: 2, kind: 'privilege', label: { en: 'Show and tell', tr: 'Göster ve anlat' } }));
    await give(great, [ada]);
    expect(await awardsOf(ada)).toEqual(expect.arrayContaining([defaultAchievementId('classPoints.first'), defaultAchievementId('classPoints.step')]));
    expect(await awardsOf(ada)).not.toContain(defaultAchievementId('classPoints.privilege'));
    const owed = (await ok(s.teacherA.get(`${base()}/privileges`))).items.find((i: any) => i.studentId === ada);
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${owed.reachedId}/privilege`, { state: 'done' }));
    expect(await awardsOf(ada)).toContain(defaultAchievementId('classPoints.privilege'));
    // A step added below what Bora already has is reached quietly and still earns the step badge.
    await give(hand, [bora]); // Below the privilege step: no prior step badge.
    expect(await awardsOf(bora)).not.toContain(defaultAchievementId('classPoints.step'));
    const pictureId = await characterStep(1);
    expect(await awardsOf(bora)).toContain(defaultAchievementId('classPoints.step'));
    expect((await characterChoices(bora)).options).toContainEqual(expect.objectContaining({ id: pictureId }));
  });

  it('the module off in this class feeds nothing: points given before are not counted while it is off', async () => {
    const { hand } = await lessonWithPoints();
    await give(hand, [ada]);
    await enable(false);
    await startAchievements();
    expect(await awardsOf(ada)).toEqual([]);
  });
});

describe('Start fresh and a privilege done afterwards (CPT-14, D-225)', () => {
  it('a privilege ticked done after "Start fresh" counts, even on the same day it was reached (the fact is dated by when it was ticked, not by its day at UTC midnight)', async () => {
    const { great } = await lessonWithPoints();
    await ok(s.teacherA.post(`${base()}/steps`, { threshold: 2, kind: 'privilege', label: { en: 'Show and tell' } }));
    await give(great, [ada]); // reaches the privilege before the start is chosen
    env.clock.advance(60_000);
    await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/achievements/start`, { mode: 'fresh' }));
    env.clock.advance(60 * 60_000);
    const item = (await ok(s.teacherA.get(`${base()}/privileges`))).items[0];
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${item.reachedId}/privilege`, { state: 'done' }));
    expect(await awardsOf(ada)).toEqual([defaultAchievementId('classPoints.privilege')]);
    expect(env.db.$client.prepare('select done_at from class_point_reached where id = ?').get(item.reachedId)).toEqual({ done_at: env.clock.t });
    // Ticking it back to waiting clears the time.
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${item.reachedId}/privilege`, { state: 'owed' }));
    expect(env.db.$client.prepare('select done_at from class_point_reached where id = ?').get(item.reachedId)).toEqual({ done_at: null });
  });
});

describe('correcting the day of a done privilege (CPT-14, D-225, third pass M6)', () => {
  it('a privilege done BEFORE "Start fresh" stays before it when its day is corrected afterwards: the completion instant and the event do not move', async () => {
    const { great } = await lessonWithPoints();
    await ok(s.teacherA.post(`${base()}/steps`, { threshold: 2, kind: 'privilege', label: { en: 'Show and tell' } }));
    await give(great, [ada]);
    const item = (await ok(s.teacherA.get(`${base()}/privileges`))).items[0];
    const tick = (body: Record<string, unknown>) => ok(s.teacherA.post(`/api/teacher/class-points/reached/${item.reachedId}/privilege`, body));
    const doneAt = () => env.db.$client.prepare('select done_at from class_point_reached where id = ?').get(item.reachedId);
    await tick({ state: 'done' });
    const ticked = env.clock.t;
    expect(doneAt()).toEqual({ done_at: ticked });
    env.clock.advance(60_000);
    await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/achievements/start`, { mode: 'fresh' }));
    env.clock.advance(60 * 60_000);
    // The day shown is corrected (the same completion, another date): nothing new happened.
    await tick({ state: 'done', date: '2026-11-08' });
    expect(doneAt()).toEqual({ done_at: ticked });
    expect(await awardsOf(ada)).toEqual([]);
    expect(env.db.$client.prepare('select done_date from class_point_reached where id = ?').get(item.reachedId)).toEqual({ done_date: '2026-11-08' });
  });
});

describe('the report section and the timeline (CPT-14, RPT-1, RPT-5)', () => {
  it('is served only while the module is on; with nothing given every count is "not recorded", never 0', async () => {
    expect(sectionOf(await reportOf())).toBeUndefined();
    await enable();
    // A lesson was held, so the children were in the class; nobody was given a point.
    await endLesson(s.teacherA, s.ctxA.id, await startLesson(s.teacherA, s.ctxA.id, { othersPresent: true }));
    const sec = sectionOf(await reportOf())!;
    expect(sec).toBeDefined();
    for (const id of [ada, bora, cem]) {
      expect(cellOf(sec, 'students', id, 'plus')).toEqual({ t: 'nr' });
      expect(cellOf(sec, 'students', id, 'minus')).toEqual({ t: 'nr' });
    }
    expect(sec.metrics!.find((m) => m.key === 'points')!.cell).toEqual({ t: 'nr' });
    // The table meta is the catalogue's: section key, three tables.
    expect(sec.tables.map((t) => t.key)).toEqual(['students', 'rules', 'steps']);
  });

  it('counts plus and minus points apart for the teacher, in name order, never ranked, with denominators', async () => {
    const { hand, great, minus } = await lessonWithPoints();
    await give(great, [cem]);
    await give(great, [cem]);
    await give(hand, [ada]);
    await give(minus, [cem]);
    await give(minus, [bora]);
    await ok(s.teacherA.post(`${base()}/steps`, { threshold: 2, kind: 'privilege', label: { en: 'Show and tell' } }));
    const sec = sectionOf(await reportOf())!;
    // Name order, although Cem has the most points.
    expect(table(sec, 'students').rows.map((r) => r.key)).toEqual([ada, bora, cem]);
    expect(cellOf(sec, 'students', cem, 'plus')).toEqual({ t: 'n', v: 4 });
    expect(cellOf(sec, 'students', cem, 'minus')).toEqual({ t: 'n', v: 1 });
    expect(cellOf(sec, 'students', bora, 'plus')).toEqual({ t: 'n', v: 0 });
    expect(cellOf(sec, 'students', bora, 'minus')).toEqual({ t: 'n', v: 1 });
    // Steps reached out of the steps on the ladder; a child with no privilege has nothing to be done out of.
    expect(cellOf(sec, 'students', cem, 'steps')).toEqual({ t: 'n', v: 1, d: 1 });
    expect(cellOf(sec, 'students', bora, 'steps')).toEqual({ t: 'n', v: 0, d: 1 });
    expect(cellOf(sec, 'students', cem, 'privileges')).toEqual({ t: 'n', v: 0, d: 1 });
    expect(cellOf(sec, 'students', bora, 'privileges')).toEqual({ t: 'label', v: { k: 'report.classPoints.none' } });
    expect(sec.metrics!.find((m) => m.key === 'students')!.cell).toEqual({ t: 'n', v: 2, d: 3 });
    // The rules table lists the minus rule for the teacher; the steps table counts children out of the class.
    expect(table(sec, 'rules').rows.map((r) => [(r.cells[0] as any).v.text.en, (r.cells[1] as any).v, (r.cells[2] as any).v])).toEqual([
      ['Great idea', 2, 2],
      ['Raised hand', 1, 1],
      ['Did not listen', -1, 2],
    ]);
    expect(cellOf(sec, 'steps', table(sec, 'steps').rows[0]!.key, 'reached')).toEqual({ t: 'n', v: 1, d: 3 });
    // A reset does not change what was given; a voided give is not counted.
    await ok(s.teacherA.post(`${base()}/resets`, { studentId: cem }));
    expect(cellOf(sectionOf(await reportOf())!, 'students', cem, 'plus')).toEqual({ t: 'n', v: 4 });
    const line = (await ok(s.teacherA.get(`${base()}/history`))).lines.find((l: any) => l.studentId === cem && l.value === 2 && !l.voidedAt);
    await ok(s.teacherA.post(`/api/teacher/class-points/events/${line.eventId}/void`, { reason: 'Given by mistake' }));
    expect(cellOf(sectionOf(await reportOf())!, 'students', cem, 'plus')).toEqual({ t: 'n', v: 2 });
  });

  it('"recorded" is about the class in the period, so a single child report agrees with the class report (CPT-14, RPT-5)', async () => {
    const { great } = await lessonWithPoints();
    await give(great, [cem]);
    const classReport = sectionOf(await reportOf())!;
    expect(cellOf(classReport, 'students', ada, 'plus')).toEqual({ t: 'n', v: 0 });
    const one = sectionOf(await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?sections=classPoints&studentId=${ada}`)))!;
    expect(cellOf(one, 'students', ada, 'plus')).toEqual({ t: 'n', v: 0 });
    // Nothing recorded for anyone in the period: not recorded in both views, never a 0.
    const early = `from=2026-11-10&to=2026-11-15`;
    const eachWeek = sectionOf(await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?sections=classPoints&${early}&studentId=${ada}`)))!;
    expect(eachWeek.metrics!.find((m) => m.key === 'points')!.cell).toEqual({ t: 'nr' });
  });

  it('a child in the class on school days with no lesson held reads "not recorded", never "not in the class"; only closure days read "no school" (CPT-14, RPT-5, D-186)', async () => {
    await enable();
    const week = 'from=2026-11-09&to=2026-11-15'; // no lesson was held in it
    const noLesson = sectionOf(await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?sections=classPoints&${week}`)))!;
    expect(cellOf(noLesson, 'students', ada, 'plus')).toEqual({ t: 'nr' });
    await ok(s.admin.post(`/api/admin/years/${s.year.id}/closures`, { name: { en: 'Fictional week', tr: 'Hayali hafta' }, startsOn: '2026-11-09', endsOn: '2026-11-13' }));
    const closed = sectionOf(await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?sections=classPoints&${week}`)))!;
    expect(cellOf(closed, 'students', ada, 'plus')).toEqual({ t: 'closed' });
  });

  it('the step denominators are the ladder at the end of the period: a step replaced since does not count for an earlier period and an earned one is kept (CPT-14, D-221)', async () => {
    const { great } = await lessonWithPoints();
    const first = await ok(s.teacherA.post(`${base()}/steps`, { threshold: 2, kind: 'privilege', label: { en: 'Show and tell' } }));
    await give(great, [ada]); // ada reaches the first step
    env.clock.advance(3 * 86_400_000);
    await ok(s.teacherA.post(`/api/teacher/class-points/steps/${first.step.id}/archive`, { archived: true }));
    await ok(s.teacherA.post(`${base()}/steps`, { threshold: 5, kind: 'privilege', label: { en: 'Pick the game' } }));
    const now = sectionOf(await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?sections=classPoints&from=2026-11-02&to=2026-11-15`)))!;
    // The replaced step is on the ladder of the period for the child who earned it (1 of 2), and not an extra for a child who did not (0 of 1).
    expect(cellOf(now, 'students', ada, 'steps')).toEqual({ t: 'n', v: 1, d: 2 });
    expect(cellOf(now, 'students', bora, 'steps')).toEqual({ t: 'n', v: 0, d: 1 });
    // A period that ended before the replacement had only the first step.
    const then = sectionOf(await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?sections=classPoints&from=2026-11-02&to=2026-11-10`)))!;
    expect(cellOf(then, 'students', ada, 'steps')).toEqual({ t: 'n', v: 1, d: 1 });
    expect(cellOf(then, 'students', bora, 'steps')).toEqual({ t: 'n', v: 0, d: 1 });
    // A step nobody reached has nothing "done out of": a label, never 0 of 0.
    const stepRow = table(then, 'steps').rows.find((r) => r.key === first.step.id)!;
    expect(stepRow.cells[4]).toEqual({ t: 'n', v: 0, d: 1 });
    const unreached = table(now, 'steps').rows.find((r) => r.key !== first.step.id)!;
    expect(unreached.cells[4]).toEqual({ t: 'label', v: { k: 'report.classPoints.none' } });
  });

  it('a rule edited later still shows what children actually got: one row per recorded value (CPT-14)', async () => {
    const { great } = await lessonWithPoints(); // Great idea, worth 2
    await give(great, [ada, bora]);
    await ok(s.teacherA.patch(`/api/teacher/class-points/rules/${great}`, { value: 6 }));
    await give(great, [cem]);
    const sec = sectionOf(await reportOf())!;
    const rows = table(sec, 'rules').rows.filter((r) => (r.cells[0] as any).v.text.en === 'Great idea').map((r) => [(r.cells[1] as any).v, (r.cells[2] as any).v, (r.cells[3] as any).v]);
    expect(rows).toEqual([[6, 1, 1], [2, 2, 2]]);
    expect(cellOf(sec, 'students', cem, 'plus')).toEqual({ t: 'n', v: 6 });
  });

  it('third pass M5: a rule renamed to the same value keeps what children got under the earlier name: one row per recorded label (CPT-14)', async () => {
    const { great } = await lessonWithPoints();
    await give(great, [ada]);
    await ok(s.teacherA.patch(`/api/teacher/class-points/rules/${great}`, { label: { en: 'Brilliant thinking', tr: 'Harika düşünce' } }));
    await give(great, [bora, cem]);
    const sec = sectionOf(await reportOf())!;
    const rows = table(sec, 'rules').rows.filter((r) => ['Great idea', 'Brilliant thinking'].includes((r.cells[0] as any).v.text.en)).map((r) => [(r.cells[0] as any).v.text.en, (r.cells[1] as any).v, (r.cells[2] as any).v, (r.cells[3] as any).v]);
    expect(rows).toEqual(expect.arrayContaining([['Great idea', 2, 1, 1], ['Brilliant thinking', 2, 2, 2]]));
    expect(rows).toHaveLength(2);
    expect(new Set(table(sec, 'rules').rows.map((r) => r.key)).size).toBe(table(sec, 'rules').rows.length);
  });

  it('third pass M5: a step removed and restored later was not on the ladder of a period that ended while it was removed; one made at the next midnight is not in the previous day', async () => {
    const { great } = await lessonWithPoints();
    const first = await ok(s.teacherA.post(`${base()}/steps`, { threshold: 2, kind: 'privilege', label: { en: 'Show and tell' } }));
    await give(great, [ada]);
    env.clock.advance(86_400_000); // Tuesday 10th: removed
    await ok(s.teacherA.post(`/api/teacher/class-points/steps/${first.step.id}/archive`, { archived: true }));
    env.clock.advance(86_400_000); // Wednesday 11th: back
    await ok(s.teacherA.post(`/api/teacher/class-points/steps/${first.step.id}/archive`, { archived: false }));
    const during = sectionOf(await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?sections=classPoints&from=2026-11-09&to=2026-11-10`)))!;
    // Bora earned nothing and the step was gone at the end of the 10th: nothing to be "of".
    expect(cellOf(during, 'students', bora, 'steps')).toEqual({ t: 'label', v: { k: 'report.classPoints.none' } });
    const after = sectionOf(await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?sections=classPoints&from=2026-11-09&to=2026-11-11`)))!;
    expect(cellOf(after, 'students', bora, 'steps')).toEqual({ t: 'n', v: 0, d: 1 });
    // A step made at exactly the first instant of the 12th belongs to the 12th.
    env.clock.t = endOfLocalDay('2026-11-11', 'Europe/Istanbul');
    await ok(s.teacherA.post(`${base()}/steps`, { threshold: 7, kind: 'privilege', label: { en: 'Pick the game' } }));
    const eleventh = sectionOf(await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?sections=classPoints&from=2026-11-09&to=2026-11-11`)))!;
    expect(cellOf(eleventh, 'students', bora, 'steps')).toEqual({ t: 'n', v: 0, d: 1 });
    expect(table(eleventh, 'steps').rows).toHaveLength(1);
  });

  it('third pass M5: a step reached outside the period (even a later one) does not make a child who was not in the class that week look as if she was; a closure-only period is "no school" in the headline too', async () => {
    const { great } = await lessonWithPoints();
    await ok(s.teacherA.post(`${base()}/steps`, { threshold: 2, kind: 'privilege', label: { en: 'Show and tell' } }));
    await give(great, [ada]); // reached on the 9th
    // Ada reached it on the 9th. In a period of one weekend (no school day) nobody was at school: not in the class, whatever was reached before it.
    env.clock.advance(5 * 86_400_000); // Saturday the 14th
    const weekend = () => ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?sections=classPoints&from=2026-11-14&to=2026-11-15`));
    expect(cellOf(sectionOf(await weekend())!, 'students', ada, 'plus')).toEqual({ t: 'na' });
    expect(cellOf(sectionOf(await weekend())!, 'students', ada, 'steps')).toEqual({ t: 'na' });
    expect(cellOf(sectionOf(await weekend())!, 'students', bora, 'plus')).toEqual({ t: 'na' });
    await ok(s.admin.post(`/api/admin/years/${s.year.id}/closures`, { name: { en: 'Fictional week', tr: 'Hayali hafta' }, startsOn: '2026-11-16', endsOn: '2026-11-20' }));
    env.clock.advance(3 * 86_400_000);
    const closed = sectionOf(await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?sections=classPoints&from=2026-11-16&to=2026-11-20`)))!;
    expect(closed.metrics!.map((m) => m.cell)).toEqual([{ t: 'closed' }, { t: 'closed' }, { t: 'closed' }]);
  });

  it('S45 item 8 (D-225 changed): the administrator sees the minus counts too, as counts (column, rule row, note, CSV)', async () => {
    const { hand, minus } = await lessonWithPoints();
    await give(hand, [ada]);
    await give(minus, [bora]);
    const teacher = sectionOf(await reportOf())!;
    expect(table(teacher, 'students').columns.map((c) => c.key)).toContain('minus');
    const admin = sectionOf(await reportOf(s.admin, 'admin'))!;
    // The same tables as the teacher's: the owner's answer of 2026-12-01 (an administrator may have to answer a family).
    expect(table(admin, 'students').columns.map((c) => c.key)).toEqual(table(teacher, 'students').columns.map((c) => c.key));
    expect(cellOf(admin, 'students', ada, 'plus')).toEqual({ t: 'n', v: 1 });
    expect(cellOf(admin, 'students', bora, 'minus')).toEqual(cellOf(teacher, 'students', bora, 'minus'));
    expect(cellOf(admin, 'students', bora, 'minus')).toMatchObject({ t: 'n', v: 1 });
    expect(table(admin, 'rules').rows).toHaveLength(2);
    expect(JSON.stringify(admin)).toContain('Did not listen');
    expect(admin.notes?.length).toBe(2);
    // The CSV of the administrator's table has the minus column too.
    const csv = await s.admin.get(`/api/admin/contexts/${s.ctxA.id}/report/csv?section=classPoints&table=students`);
    expect(csv.status).toBe(200);
    expect(String(csv.body)).toMatch(/minus/iu);
  });

  it('counts a privilege done and never carries the reason a reward was taken away', async () => {
    const { great } = await lessonWithPoints();
    await ok(s.teacherA.post(`${base()}/steps`, { threshold: 2, kind: 'privilege', label: { en: 'Show and tell' } }));
    await give(great, [ada]);
    const item = (await ok(s.teacherA.get(`${base()}/privileges`))).items[0];
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${item.reachedId}/privilege`, { state: 'done' }));
    expect(cellOf(sectionOf(await reportOf())!, 'students', ada, 'privileges')).toEqual({ t: 'n', v: 1, d: 1 });
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${item.reachedId}/take-away`, { reason: REASON }));
    for (const c of [s.teacherA, s.admin]) {
      const body = JSON.stringify(await reportOf(c, c === s.admin ? 'admin' : 'teacher'));
      expect(body).not.toContain(REASON);
    }
    const timeline = await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/students/${ada}/timeline`));
    expect(JSON.stringify(timeline)).not.toContain(REASON);
    expect(timeline.events.filter((e: any) => e.module === 'classPoints').map((e: any) => e.what.k)).toEqual(expect.arrayContaining(['report.timeline.pointsGiven', 'report.timeline.privilegeReached', 'report.timeline.privilegeDone']));
  });

  it('the timeline holds the minus points of a child for the teacher only', async () => {
    const { hand, minus } = await lessonWithPoints();
    await give(hand, [ada]);
    await give(minus, [ada]);
    const whats = async () => ((await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/students/${ada}/timeline`))).events as any[]).filter((e) => e.module === 'classPoints').map((e) => e.what);
    expect(await whats()).toEqual([
      { k: 'report.timeline.pointsGiven', p: { points: 1 } },
      { k: 'report.timeline.pointsTaken', p: { points: 1 } },
    ]);
  });
});

describe('AI tools read the report, without minus points (CPT-14, D-225)', () => {
  it('class_report, student_timeline and admin_class_report carry plus counts only; the switches go back off', async () => {
    const { hand, minus } = await lessonWithPoints();
    await give(hand, [ada]);
    await give(minus, [ada]);
    await give(minus, [bora]);
    const item = { en: 'Show and tell' };
    await ok(s.teacherA.post(`${base()}/steps`, { threshold: 1, kind: 'privilege', label: item }));
    await give(hand, [cem]);
    const reached = (await ok(s.teacherA.get(`${base()}/privileges`))).items[0];
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${reached.reachedId}/take-away`, { reason: REASON }));
    await setAi(s.admin, { mcpEnabled: true });
    try {
      const teacher = new Mcp(env, (await makeToken(s.teacherA, { scopes: ['classes:read', 'reports:read'] })).secret);
      const admin = new Mcp(env, (await makeToken(s.admin, { scopes: ['school:read'] })).secret);
      await teacher.init();
      await admin.init();
      const seen: string[] = [];
      const report = await teacher.call('class_report', { contextId: s.ctxA.id, sections: 'classPoints' });
      expect(report.isError, report.text).toBe(false);
      seen.push(report.text);
      const sec = (report.data.sections as ReportSection[]).find((x) => x.key === 'classPoints')!;
      expect(table(sec, 'students').columns.map((c) => c.key)).toEqual(['student', 'plus', 'steps', 'privileges']);
      expect(table(sec, 'rules').rows).toHaveLength(1);
      const line = await teacher.call('student_timeline', { contextId: s.ctxA.id, studentId: ada });
      expect(line.isError, line.text).toBe(false);
      seen.push(line.text);
      expect((line.data.events as any[]).filter((e) => e.module === 'classPoints').map((e) => e.what.k)).toEqual(['report.timeline.pointsGiven']);
      const adminReport = await admin.call('admin_class_report', { contextId: s.ctxA.id, sections: 'classPoints' });
      expect(adminReport.isError, adminReport.text).toBe(false);
      seen.push(adminReport.text);
      for (const text of seen) {
        expect(text).not.toContain(REASON);
        expect(text).not.toContain('Did not listen');
        expect(text).not.toContain('Dinlemedi');
        expect(text).not.toContain('pointsTaken');
        expect(text).not.toContain('"minus"');
      }
      // The class_report catalogue says what is withheld.
      expect((await teacher.rpc('tools/list')).result.tools.find((t: any) => t.name === 'class_report').description).toMatch(/minus points/u);
    } finally {
      await setAi(s.admin, { mcpEnabled: false, aiStudentDataAllowed: false });
    }
  });
});

describe('Undo takes back the achievements the give earned (CPT-2, CPT-14, D-225)', () => {
  const undo = (batchId: string) => cmd(s.teacherA, 'classPoints.undo', { contextId: s.ctxA.id, lessonId, batchId });
  const revokeAudits = () => env.db.$client.prepare("select count(*) as n from audit_events where action = 'achievement.revoke'").get() as { n: number };

  it('an "Everyone here" give then Undo: the first-point badges of every child go, audited with reason undo', async () => {
    const { hand } = await lessonWithPoints();
    await startAchievements();
    const g = await give(hand, [ada, bora, cem]);
    for (const id of [ada, bora, cem]) expect(await awardsOf(id)).toContain(defaultAchievementId('classPoints.first'));
    expect(revokeAudits().n).toBe(0);
    expect((await undo(g.result.batchId)).result.alreadyUndone).toBe(false);
    for (const id of [ada, bora, cem]) expect(await awardsOf(id)).toEqual([]);
    expect(revokeAudits().n).toBe(3);
    expect(env.db.$client.prepare("select count(*) as n from student_achievements where revoke_reason = 'undo' and revoked_at is not null").get()).toEqual({ n: 3 });
    // The same Undo again does nothing more; giving again earns the badges again.
    await undo(g.result.batchId);
    expect(revokeAudits().n).toBe(3);
    await give(hand, [ada]);
    expect(await awardsOf(ada)).toContain(defaultAchievementId('classPoints.first'));
  });

  it('keeps earlier and manual badges; takes back both the step badge and the character choice the give earned (CPT-12)', async () => {
    const { hand, great } = await lessonWithPoints();
    await startAchievements();
    const pictureId = await characterStep(3);
    await give(hand, [ada]); // ada: first badge from an earlier give, 1 point
    const second = await give(great, [ada, bora]); // 3 points: ada reaches the step (3), bora earns first
    expect(await awardsOf(ada)).toEqual(expect.arrayContaining([defaultAchievementId('classPoints.first'), defaultAchievementId('classPoints.step')]));
    expect((await cmd(s.teacherA, 'classPoints.chooseCharacter', { contextId: s.ctxA.id, lessonId, studentId: ada, pictureId })).ok).toBe(true);
    expect((await characterChoices(ada)).current?.id).toBe(pictureId);
    const sunshine = defaultAchievementId('teacher.sunshine');
    expect((await cmd(s.teacherA, 'achievements.award', { contextId: s.ctxA.id, lessonId, achievementId: sunshine, studentIds: [bora] })).ok).toBe(true);
    await undo(second.result.batchId);
    expect(await awardsOf(ada)).toContain(defaultAchievementId('classPoints.first'));
    expect(await awardsOf(ada)).not.toContain(defaultAchievementId('classPoints.step'));
    const choices = await characterChoices(ada);
    expect(choices.current).toBeNull();
    expect(choices.options).not.toContainEqual(expect.objectContaining({ id: pictureId }));
    const boraNow = await awardsOf(bora);
    expect(boraNow).not.toContain(defaultAchievementId('classPoints.first'));
    expect(boraNow).toContain(sunshine);
  });

  it('with a clock that ticks on every read the badges the give earned still go (the award is stamped inside the handler, the command log after it)', async () => {
    const { hand } = await lessonWithPoints();
    await startAchievements();
    let t = env.clock.t;
    Object.defineProperty(env.clock, 't', { get: () => (t += 1), set: (v: number) => { t = v; }, configurable: true });
    const g = await give(hand, [ada]);
    expect(await awardsOf(ada)).toContain(defaultAchievementId('classPoints.first'));
    expect((await undo(g.result.batchId)).ok).toBe(true);
    expect(await awardsOf(ada)).toEqual([]);
  });

  it('a badge a later give keeps true stays after an earlier give is undone', async () => {
    const { hand, great } = await lessonWithPoints();
    await startAchievements();
    const first = await give(hand, [ada]);
    await give(great, [ada]);
    await undo(first.result.batchId);
    // 3 plus points are still there: the first-point badge holds.
    expect(await awardsOf(ada)).toContain(defaultAchievementId('classPoints.first'));
    expect(revokeAudits().n).toBe(0);
  });

  it("a teacher's own automatic badge on a Class Points rule is taken back too; a badge on another rule event is never touched", async () => {
    const { hand } = await lessonWithPoints();
    await startAchievements();
    const mine = await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/achievement-definitions`, { name: { en: 'Kind start', tr: 'Güzel başlangıç' }, description: { en: 'Got a class point.', tr: '' }, icon: 'star', tier: 'bronze', kind: 'auto', rule: { event: 'class_points_earned', threshold: 1 } }));
    const other = await ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/achievement-definitions`, { name: { en: 'Goal setter', tr: 'Hedef koyucu' }, description: { en: 'Set a goal.', tr: '' }, icon: 'star', tier: 'bronze', kind: 'auto', rule: { event: 'goal_set', threshold: 1 } }));
    const g = await give(hand, [ada]);
    expect(await awardsOf(ada)).toContain(mine.id);
    // An award of another rule event made in the same moment (stands for any other badge): put it there by hand.
    env.db.$client.prepare("insert into student_achievements (id, student_id, achievement_id, context_id, awarded_at, source, name_snapshot, icon_snapshot, tier_snapshot, quiet) select '00000000-0000-7000-8000-00000000f001', ?, ?, ?, awarded_at, 'auto', '{\"en\":\"Goal setter\"}', 'star', 'bronze', 0 from student_achievements where achievement_id = ?").run(ada, other.id, s.ctxA.id, mine.id);
    await undo(g.result.batchId);
    const left = await awardsOf(ada);
    expect(left).not.toContain(mine.id);
    expect(left).not.toContain(defaultAchievementId('classPoints.first'));
    expect(left).toContain(other.id);
  });

  it('Undo checks only the awards its own give made: a +1 tapped offline BEFORE a later give that earned a badge never takes that badge back (CPT-2, D-225)', async () => {
    const { hand, great } = await lessonWithPoints();
    await startAchievements();
    const tapped = env.clock.t; // the +1 is tapped at 10:00 on a device that is offline
    env.clock.advance(5 * 60_000);
    await give(great, [ada]); // 10:05: this give earns the first-point badge
    expect(await awardsOf(ada)).toContain(defaultAchievementId('classPoints.first'));
    const line = (await ok(s.teacherA.get(`${base()}/history`))).lines.find((l: any) => l.studentId === ada && !l.voidedAt);
    await ok(s.teacherA.post(`/api/teacher/class-points/events/${line.eventId}/void`, { reason: 'Given by mistake' })); // a void never takes a badge back
    env.clock.advance(60_000);
    const late = await cmd(s.teacherA, 'classPoints.give', { contextId: s.ctxA.id, lessonId, ruleId: hand, studentIds: [ada], givenAt: tapped }); // the queued +1 arrives at 10:06 with its 10:00 time
    expect(await awardsOf(ada)).toContain(defaultAchievementId('classPoints.first'));
    expect((await undo(late.result.batchId)).result.alreadyUndone).toBe(false);
    expect(await awardsOf(ada)).toContain(defaultAchievementId('classPoints.first'));
    expect(revokeAudits().n).toBe(0);
  });

  it('Undo completes the correction even when Achievements was switched off after the give, so the badge does not come back (CPT-2, D-225)', async () => {
    const { hand } = await lessonWithPoints();
    await startAchievements();
    const g = await give(hand, [ada]);
    expect(await awardsOf(ada)).toContain(defaultAchievementId('classPoints.first'));
    const sw = (enabled: boolean) => ok(s.teacherA.put(`/api/teacher/contexts/${s.ctxA.id}/modules/achievements`, { enabled }));
    await sw(false);
    await undo(g.result.batchId);
    await sw(true);
    expect(await awardsOf(ada)).toEqual([]);
    expect(revokeAudits().n).toBe(1);
  });

  it('a minus give that is undone never touches a badge', async () => {
    const { hand, minus } = await lessonWithPoints();
    await startAchievements();
    await give(hand, [ada]);
    const m = await give(minus, [ada]);
    await undo(m.result.batchId);
    expect(await awardsOf(ada)).toContain(defaultAchievementId('classPoints.first'));
    expect(revokeAudits().n).toBe(0);
  });
});

describe('what a report counts up to the end of the period (CPT-14, D-225)', () => {
  it('steps and privileges are counted by the end of the period, so a numerator never exceeds its denominator', async () => {
    const { great } = await lessonWithPoints();
    await ok(s.teacherA.post(`${base()}/steps`, { threshold: 2, kind: 'privilege', label: { en: 'Show and tell' } }));
    await give(great, [ada]);
    const item = (await ok(s.teacherA.get(`${base()}/privileges`))).items[0];
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${item.reachedId}/privilege`, { state: 'done' }));
    // A period that ended before the give: the children are not in that report at all, so nothing is claimed about them.
    const early = sectionOf(await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?sections=classPoints&from=2026-11-02&to=2026-11-08`)))!;
    expect(table(early, 'students').rows.map((r) => r.key)).not.toContain(ada);
    const late = sectionOf(await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/report?sections=classPoints&from=2026-11-02&to=2026-11-15`)))!;
    expect(cellOf(late, 'students', ada, 'privileges')).toEqual({ t: 'n', v: 1, d: 1 });
    expect(cellOf(late, 'students', ada, 'steps')).toEqual({ t: 'n', v: 1, d: 1 });
    // The steps table: done out of reached, counted to the end of the period.
    expect(cellOf(late, 'steps', table(late, 'steps').rows[0]!.key, 'done')).toEqual({ t: 'n', v: 1, d: 1 });
  });
});

describe('who may see minus counts (CPT-14, D-225)', () => {
  it('showsMinus is true for a teacher and an administrator at their own screens and false for every mcp actor, the Assistant chat included (S45 item 8)', async () => {
    const { showsMinus } = await import('../../src/server/modules/classPoints/report.ts');
    const user = { type: 'user', id: 'u1', role: 'teacher' } as const;
    const mcp = { type: 'mcp', id: 'u1', role: 'teacher', tokenId: 'tok1' } as const;
    const assistant = { type: 'mcp', id: 'u1', role: 'teacher', tokenId: 'assistant:chat-fictional' } as const;
    expect(showsMinus({ actor: user } as any, { viewer: 'teacher' })).toBe(true);
    expect(showsMinus({ actor: user } as any, { viewer: 'admin' })).toBe(true); // S45: the owner's answer of 2026-12-01
    expect(showsMinus({ actor: mcp } as any, { viewer: 'teacher' })).toBe(false);
    expect(showsMinus({ actor: assistant } as any, { viewer: 'teacher' })).toBe(false);
    expect(showsMinus({ actor: { ...assistant, role: 'admin' } } as any, { viewer: 'admin' })).toBe(false);
  });
});
