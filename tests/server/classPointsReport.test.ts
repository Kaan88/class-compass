/**
 * Class Points in achievements, reports and AI tools (S38e, D-225): CPT-14. The achievement rules count PLUS points
 * earned over the lifetime (a minus never blocks one, a reset takes none back), the report section holds counts
 * only (denominators, "not recorded" is never 0, no total, names in name order), and minus counts are for the
 * teacher alone: not in the administrator's report, not for an AI tool (class_report, student_timeline, the
 * Assistant), never a take-away reason. Test clock: Monday 2026-11-09 Europe/Istanbul. Fictional names only.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
const awardsOf = async (studentId: string) => ((await ok(s.teacherA.get(`/api/teacher/contexts/${s.ctxA.id}/students/${studentId}/achievements`))).awards as Array<{ achievementId: string }>).map((a) => a.achievementId);
const startAchievements = () => ok(s.teacherA.post(`/api/teacher/contexts/${s.ctxA.id}/achievements/start`, { mode: 'quiet' }));
const reportOf = (c = s.teacherA, scope: 'teacher' | 'admin' = 'teacher'): Promise<Report> => ok(c.get(`/api/${scope}/contexts/${s.ctxA.id}/report?sections=classPoints`));
const sectionOf = (r: Report): ReportSection | undefined => r.sections.find((x) => x.key === 'classPoints');
const table = (sec: ReportSection, key: string) => sec.tables.find((t) => t.key === key)!;
const cellOf = (sec: ReportSection, tableKey: string, rowKey: string, column: string): ReportCell => {
  const t = table(sec, tableKey);
  return t.rows.find((r) => r.key === rowKey)!.cells[t.columns.findIndex((c) => c.key === column)]!;
};
const bonus = async (value = 10) => (await ok(s.teacherA.post(`${base()}/rules`, { label: { en: 'Big effort bonus', tr: 'Büyük çaba' }, icon: 'rocket', value }))).id as string;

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
    const { great } = await lessonWithPoints();
    await startAchievements();
    await ok(s.teacherA.post(`${base()}/steps`, { threshold: 2, kind: 'privilege', label: { en: 'Show and tell', tr: 'Göster ve anlat' } }));
    await give(great, [ada]);
    expect(await awardsOf(ada)).toEqual(expect.arrayContaining([defaultAchievementId('classPoints.first'), defaultAchievementId('classPoints.step')]));
    expect(await awardsOf(ada)).not.toContain(defaultAchievementId('classPoints.privilege'));
    const owed = (await ok(s.teacherA.get(`${base()}/privileges`))).items.find((i: any) => i.studentId === ada);
    await ok(s.teacherA.post(`/api/teacher/class-points/reached/${owed.reachedId}/privilege`, { state: 'done' }));
    expect(await awardsOf(ada)).toContain(defaultAchievementId('classPoints.privilege'));
    // A step added below what Bora already has is reached quietly and still earns the step badge.
    await give(great, [bora]);
    await ok(s.teacherA.post(`${base()}/steps`, { threshold: 1, kind: 'character' }));
    expect(await awardsOf(bora)).toContain(defaultAchievementId('classPoints.step'));
  });

  it('the module off in this class feeds nothing: points given before are not counted while it is off', async () => {
    const { hand } = await lessonWithPoints();
    await give(hand, [ada]);
    await enable(false);
    await startAchievements();
    expect(await awardsOf(ada)).toEqual([]);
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
    expect(cellOf(sec, 'students', bora, 'privileges')).toEqual({ t: 'na' });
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

  it('the administrator sees the plus counts and steps but no minus column, minus rule or note (D-225)', async () => {
    const { hand, minus } = await lessonWithPoints();
    await give(hand, [ada]);
    await give(minus, [bora]);
    const teacher = sectionOf(await reportOf())!;
    expect(table(teacher, 'students').columns.map((c) => c.key)).toContain('minus');
    const admin = sectionOf(await reportOf(s.admin, 'admin'))!;
    expect(table(admin, 'students').columns.map((c) => c.key)).toEqual(['student', 'plus', 'steps', 'privileges']);
    expect(cellOf(admin, 'students', ada, 'plus')).toEqual({ t: 'n', v: 1 });
    expect(table(admin, 'rules').rows.map((r) => (r.cells[1] as any).v)).toEqual([1]);
    const text = JSON.stringify(admin);
    expect(text).not.toContain('Did not listen');
    expect(text).not.toContain('Dinlemedi');
    expect(text).not.toContain('"minus"');
    expect(admin.notes?.length).toBe(1);
    // The CSV of the administrator's table has no minus column either.
    const csv = await s.admin.get(`/api/admin/contexts/${s.ctxA.id}/report/csv?section=classPoints&table=students`);
    expect(csv.status).toBe(200);
    expect(String(csv.body)).not.toMatch(/minus|eksi/iu);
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
