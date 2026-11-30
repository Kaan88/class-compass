/**
 * Class Points in the reports and a child's timeline (S38e, D-225; RPT-1, RPT-5): counts only. Per child the
 * plus points given in the period, the reward steps reached and the privileges done (every count with its
 * denominator, "not recorded" when nothing was given at all, never an overall score and never a ranking: names
 * in name order, rules in value order, steps by threshold).
 *
 * Minus points are counted for the teacher alone: the administrator's report, an AI tool acting for the
 * teacher (an `mcp` actor, also the Assistant chat) and the CSV of those never get a minus column, a minus
 * rule row or a minus timeline entry. A teacher's reason for taking a reward away is not read here at all
 * (`reachedFactsOf` does not carry it). Reads the ledger and the steps only through their owners'
 * helpers (`ledger.ts`, `steps.ts`).
 */
import { key, lbl, n, NA, NR, col, scopeIds, student, table, text, countOrNr } from '../reports/cells.ts';
import type { ReportSectionData, TimelineEvent } from '../../../shared/contracts/reports.ts';
import { compareTr } from '../../../shared/intl.ts';
import type { RequestContext } from '../../lib/context.ts';
import type { ReportScope } from '../manifest.ts';
import { localDate } from '../../../domain/dates.ts';
import { liveGivesOf, type LiveGive } from './ledger.ts';
import { reachedFactsOf, stepsOf } from './steps.ts';

/** Only the teacher herself sees minus counts: not an administrator's view, not an AI tool (D-225). */
export const showsMinus = (ctx: RequestContext, scope: Pick<ReportScope, 'viewer'>): boolean => scope.viewer === 'teacher' && ctx.actor.type !== 'mcp';

const inPeriod = (scope: ReportScope, date: string) => date >= scope.from && date <= scope.to;
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

function dataOf(ctx: RequestContext, scope: ReportScope) {
  const ids = scopeIds(scope);
  const minus = showsMinus(ctx, scope);
  // A reset restarts a total, not what was given; voided gives are not here. A minus is dropped before anything else reads it.
  const gives = liveGivesOf(ctx.db, scope.context.id, ids).filter((g) => inPeriod(scope, g.localDate) && (minus || g.value > 0));
  const reachedAll = reachedFactsOf(ctx.db, scope.context.id, ids).map((r) => ({ ...r, date: localDate(r.reachedAt, scope.timezone) }));
  return { gives, reachedAll, reached: reachedAll.filter((r) => inPeriod(scope, r.date)), ladder: stepsOf(ctx.db, scope.context.id), minus };
}

export function classPointsSection(ctx: RequestContext, scope: ReportScope): ReportSectionData {
  const { gives, reachedAll, reached, ladder, minus } = dataOf(ctx, scope);
  const recorded = gives.length > 0 || reached.length > 0;
  const plus = gives.filter((g) => g.value > 0);
  // Steps and privileges in the tables below are counted up to the end of the period (reached once ever, done by then), so a
  // numerator never exceeds its denominator; the metric and the "reached" column count what was reached inside the period.
  const none = lbl(key('report.classPoints.none'));
  const reachedBy = (r: (typeof reachedAll)[number]) => r.date <= scope.to;
  const doneBy = (r: (typeof reachedAll)[number]) => r.privilegeState === 'done' && r.doneDate !== null && r.doneDate <= scope.to;
  const classSize = scope.students.length;

  const studentColumns = [col('student', key('report.col.student')), col('plus', key('report.classPoints.plus'), true), ...(minus ? [col('minus', key('report.classPoints.minus'), true)] : []), col('steps', key('report.classPoints.stepsBy'), true), col('privileges', key('report.classPoints.privileges'), true)];
  const studentRows = scope.students.map((s) => {
    const mine = gives.filter((g) => g.studentId === s.id);
    const myReached = reachedAll.filter((r) => r.studentId === s.id);
    const inClass = scope.lessons.some((l) => scope.enrolledOn(s.id, l.localDate)) || mine.length > 0 || myReached.length > 0;
    if (!inClass) return { key: s.id, cells: [student(s), ...studentColumns.slice(1).map(() => NA)] };
    const stepsSoFar = myReached.filter(reachedBy).length;
    const privilegesSoFar = myReached.filter((r) => r.kind === 'privilege' && reachedBy(r));
    return {
      key: s.id,
      cells: [
        student(s),
        countOrNr(sum(mine.filter((g) => g.value > 0).map((g) => g.value)), recorded),
        ...(minus ? [countOrNr(sum(mine.filter((g) => g.value < 0).map((g) => -g.value)), recorded)] : []),
        ladder.length || stepsSoFar ? n(stepsSoFar, Math.max(ladder.length, stepsSoFar)) : none,
        privilegesSoFar.length ? n(privilegesSoFar.filter(doneBy).length, privilegesSoFar.length) : none,
      ],
    };
  });

  // One row per rule given in the period, plus rules first then by size of the value, never by how often it was given.
  const byRule = new Map<string, LiveGive[]>();
  for (const g of gives) byRule.set(g.ruleId, [...(byRule.get(g.ruleId) ?? []), g]);
  const ruleRows = [...byRule.entries()]
    .map(([ruleId, list]) => ({ ruleId, list, last: list[list.length - 1]! }))
    .sort((a, b) => b.last.value - a.last.value || compareTr(a.last.label.en ?? a.last.label.tr ?? '', b.last.label.en ?? b.last.label.tr ?? ''))
    .map(({ ruleId, list, last }) => ({ key: ruleId, cells: [lbl(text(last.label)), n(last.value), n(list.length), n(new Set(list.map((g) => g.studentId)).size, classSize)] }));

  // The ladder by threshold; steps taken off the ladder since stay while someone reached them in the period.
  const ladderKeys = new Set(ladder.map((l) => l.id));
  const stepRows = [
    ...ladder.map((l) => ({ id: l.id, threshold: l.threshold, kind: l.kind, label: l.labelJson })),
    ...[...new Map(reached.filter((r) => !ladderKeys.has(r.stepId)).map((r) => [r.stepId, { id: r.stepId, threshold: r.threshold, kind: r.kind, label: r.label }])).values()],
  ]
    .sort((a, b) => a.threshold - b.threshold)
    .map((s) => {
      const rows = reachedAll.filter((r) => r.stepId === s.id && reachedBy(r));
      const here = reached.filter((r) => r.stepId === s.id);
      return {
        key: s.id,
        cells: [lbl(text(s.label)), n(s.threshold), lbl(key(s.kind === 'privilege' ? 'report.classPoints.kind.privilege' : 'report.classPoints.kind.character')), n(new Set(here.map((r) => r.studentId)).size, classSize), s.kind === 'privilege' ? n(rows.filter(doneBy).length, rows.length) : none],
      };
    });

  return {
    key: 'classPoints',
    title: key('report.section.classPoints'),
    intro: key('report.classPoints.intro'),
    metrics: [
      { key: 'points', label: key('report.classPoints.plus'), cell: countOrNr(sum(plus.map((g) => g.value)), recorded) },
      { key: 'students', label: key('report.classPoints.studentsWithPoints'), cell: countOrNr(new Set(plus.map((g) => g.studentId)).size, recorded, classSize) },
      { key: 'steps', label: key('report.classPoints.steps'), cell: ladder.length || reached.length ? n(reached.length) : NR },
    ],
    tables: [
      table({ key: 'students', title: key('report.classPoints.byStudent'), note: key('report.classPoints.byStudentNote'), columns: studentColumns, rows: studentRows }),
      table({
        key: 'rules',
        title: key('report.classPoints.byRule'),
        columns: [col('rule', key('report.classPoints.rule')), col('value', key('report.classPoints.worth'), true), col('gives', key('report.classPoints.gives'), true), col('children', key('report.classPoints.children'), true)],
        rows: ruleRows,
      }),
      table({
        key: 'steps',
        title: key('report.classPoints.byStep'),
        note: key('report.classPoints.byStepNote'),
        columns: [col('step', key('report.classPoints.step')), col('needs', key('report.classPoints.needs'), true), col('kind', key('report.classPoints.kind')), col('reached', key('report.classPoints.reached'), true), col('done', key('report.classPoints.done'), true)],
        rows: stepRows,
      }),
    ],
    notes: [key('report.classPoints.noRankingNote'), ...(minus ? [key('report.classPoints.minusNote')] : [])],
  };
}

/** One entry a day with the plus points given and, for the teacher alone, the minus points; every step reached; a privilege done. */
export function classPointsTimeline(ctx: RequestContext, scope: ReportScope, studentId: string): TimelineEvent[] {
  const minus = showsMinus(ctx, scope);
  const gives = liveGivesOf(ctx.db, scope.context.id, [studentId]).filter((g) => minus || g.value > 0);
  const out: TimelineEvent[] = [];
  const days = new Map<string, LiveGive[]>();
  for (const g of gives) days.set(g.localDate, [...(days.get(g.localDate) ?? []), g]);
  for (const [date, list] of days) {
    const at = Math.max(...list.map((g) => g.occurredAt));
    const plus = sum(list.filter((g) => g.value > 0).map((g) => g.value));
    const down = sum(list.filter((g) => g.value < 0).map((g) => -g.value));
    if (plus) out.push({ date, at, module: 'classPoints', what: key('report.timeline.pointsGiven', { points: plus }), detail: null });
    if (down) out.push({ date, at, module: 'classPoints', what: key('report.timeline.pointsTaken', { points: down }), detail: null });
  }
  for (const r of reachedFactsOf(ctx.db, scope.context.id, [studentId])) {
    out.push({ date: localDate(r.reachedAt, scope.timezone), at: r.reachedAt, module: 'classPoints', what: key(r.kind === 'privilege' ? 'report.timeline.privilegeReached' : 'report.timeline.stepReached'), detail: text(r.label) });
    if (r.privilegeState === 'done' && r.doneDate) out.push({ date: r.doneDate, at: null, module: 'classPoints', what: key('report.timeline.privilegeDone'), detail: text(r.label) });
  }
  return out;
}
