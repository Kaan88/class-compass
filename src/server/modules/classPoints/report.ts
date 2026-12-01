/**
 * Class Points in the reports and a child's timeline (S38e, D-225; RPT-1, RPT-5): counts only. Per child the
 * plus points given in the period, the reward steps reached and the privileges done (every count with its
 * denominator, "not recorded" when nothing was given at all, never an overall score and never a ranking: names
 * in name order, rules in value order, steps by threshold).
 *
 * Minus points are counted for people only (S45: the teacher and, by the owner's answer of 2026-12-01, the
 * administrator): an AI tool acting for either (an `mcp` actor, also the Assistant chat) never gets a minus
 * column, a minus rule row or a minus timeline entry. A teacher's reason for taking a reward away is not read here at all
 * (`reachedFactsOf` does not carry it). Reads the ledger and the steps only through their owners'
 * helpers (`ledger.ts`, `steps.ts`).
 */
import { CLOSED, key, lbl, n, NA, NR, col, scopeIds, student, table, text, countOrNr } from '../reports/cells.ts';
import type { ReportSectionData, TimelineEvent } from '../../../shared/contracts/reports.ts';
import { compareTr } from '../../../shared/intl.ts';
import type { RequestContext } from '../../lib/context.ts';
import type { ReportScope } from '../manifest.ts';
import { endOfLocalDay, localDate } from '../../../domain/dates.ts';
import { schoolDaysBetween } from '../../../domain/periods.ts';
import { liveGivesOf, type LiveGive } from './ledger.ts';
import { ladderAt, reachedFactsOf } from './steps.ts';

/**
 * Who sees minus counts in the reports (D-225, changed in S45 by the owner's answer of 2026-12-01): the teacher and the
 * administrator at their own screens, never an AI tool or the Assistant chat (an `mcp` actor), whatever role it acts for.
 */
export const showsMinus = (ctx: RequestContext, _scope: Pick<ReportScope, 'viewer'>): boolean => ctx.actor.type !== 'mcp';

const inPeriod = (scope: ReportScope, date: string) => date >= scope.from && date <= scope.to;
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

function dataOf(ctx: RequestContext, scope: ReportScope) {
  const ids = scopeIds(scope);
  const minus = showsMinus(ctx, scope);
  const visible = (g: LiveGive) => minus || g.value > 0;
  // A reset restarts a total, not what was given; voided gives are not here. A minus is dropped before anything else reads it.
  const gives = liveGivesOf(ctx.db, scope.context.id, ids).filter((g) => inPeriod(scope, g.localDate) && visible(g));
  const reachedAll = reachedFactsOf(ctx.db, scope.context.id, ids).map((r) => ({ ...r, date: localDate(r.reachedAt, scope.timezone) }));
  const reached = reachedAll.filter((r) => inPeriod(scope, r.date));
  // "Recorded" is a fact about the class+subject in the period, never about the one child a report is filtered to
  // (a class report with 0 for her and an individual report with "not recorded" would disagree).
  const everyone = scope.studentId === null;
  const recorded = everyone
    ? gives.length > 0 || reached.length > 0
    : liveGivesOf(ctx.db, scope.context.id).some((g) => inPeriod(scope, g.localDate) && visible(g)) || reachedFactsOf(ctx.db, scope.context.id).some((r) => inPeriod(scope, localDate(r.reachedAt, scope.timezone)));
  // The ladder as it stood at the end of the period (the first instant of the next day is exclusive): steps made by then and not
  // removed then, with a step's removal and restore history kept (an archived step replaced by another one is no longer part of
  // today's denominator for an earlier period, and a step restored today was still gone in the period it was removed in).
  const periodEnd = endOfLocalDay(scope.to, scope.timezone);
  const ladder = ladderAt(ctx.db, scope.context.id, periodEnd);
  return { gives, reachedAll, reached, ladder, minus, recorded };
}

export function classPointsSection(ctx: RequestContext, scope: ReportScope): ReportSectionData {
  const { gives, reachedAll, reached, ladder, minus, recorded } = dataOf(ctx, scope);
  const plus = gives.filter((g) => g.value > 0);
  // Steps and privileges in the tables below are counted up to the end of the period (reached once ever, done by then), so a
  // numerator never exceeds its denominator; the metric and the "reached" column count what was reached inside the period.
  const none = lbl(key('report.classPoints.none'));
  const reachedBy = (r: (typeof reachedAll)[number]) => r.date <= scope.to;
  const doneBy = (r: (typeof reachedAll)[number]) => r.privilegeState === 'done' && r.doneDate !== null && r.doneDate <= scope.to;
  const classSize = scope.students.length;
  // School weekdays of the period up to today, with and without the closure days (as the Attendance section tells "only holidays" from "nothing yet").
  const weekdays = schoolDaysBetween({ from: scope.from, to: scope.to }, scope.today);
  const schoolDays = weekdays.filter((d) => !scope.closed.has(d));
  // A period of closure days only is "no school", never "not recorded", in the headline numbers as in the rows (D-186).
  const closedOnly = !recorded && schoolDays.length === 0 && weekdays.some((d) => scope.closed.has(d));
  const orNr = (v: number, d?: number | null) => (closedOnly ? CLOSED : countOrNr(v, recorded, d));

  const studentColumns = [col('student', key('report.col.student')), col('plus', key('report.classPoints.plus'), true), ...(minus ? [col('minus', key('report.classPoints.minus'), true)] : []), col('steps', key('report.classPoints.stepsBy'), true), col('privileges', key('report.classPoints.privileges'), true)];
  const studentRows = scope.students.map((s) => {
    const mine = gives.filter((g) => g.studentId === s.id);
    const myReached = reachedAll.filter((r) => r.studentId === s.id);
    // In the class on a school day of the period (a lesson or not), or only on closure days ("no school"), or not at all ("not in the class").
    // Only what happened INSIDE the period counts as data for this check: a step reached before or after it (even a future one) says
    // nothing about being in the class on the days of the period (third pass 2026-11-30).
    const hasData = mine.length > 0 || myReached.some((r) => inPeriod(scope, r.date));
    if (!hasData && !schoolDays.some((d) => scope.enrolledOn(s.id, d))) {
      const onlyClosed = weekdays.some((d) => scope.closed.has(d) && scope.enrolledOn(s.id, d));
      return { key: s.id, cells: [student(s), ...studentColumns.slice(1).map(() => (onlyClosed ? CLOSED : NA))] };
    }
    const earned = myReached.filter(reachedBy);
    const stepsSoFar = earned.length;
    // Out of the steps that applied at the end of the period plus any the child earned that are no longer on the ladder.
    const applicable = new Set([...ladder.map((l) => l.id), ...earned.map((r) => r.stepId)]).size;
    const privilegesSoFar = myReached.filter((r) => r.kind === 'privilege' && reachedBy(r));
    return {
      key: s.id,
      cells: [
        student(s),
        countOrNr(sum(mine.filter((g) => g.value > 0).map((g) => g.value)), recorded),
        ...(minus ? [countOrNr(sum(mine.filter((g) => g.value < 0).map((g) => -g.value)), recorded)] : []),
        applicable ? n(stepsSoFar, applicable) : none,
        privilegesSoFar.length ? n(privilegesSoFar.filter(doneBy).length, privilegesSoFar.length) : none,
      ],
    };
  });

  // One row per rule, recorded value AND recorded label given in the period (a rule whose value was edited, or that was renamed, shows
  // each: what a child got is what was recorded then, never today's), plus rules first then by size of the value, never by how often it was given.
  const byRule = new Map<string, LiveGive[]>();
  const variantKey = (g: LiveGive) => `${g.ruleId}:${g.value}:${JSON.stringify([g.label.en ?? '', g.label.tr ?? ''])}`;
  for (const g of gives) byRule.set(variantKey(g), [...(byRule.get(variantKey(g)) ?? []), g]);
  const variants = new Map<string, number>();
  for (const list of byRule.values()) variants.set(list[0]!.ruleId, (variants.get(list[0]!.ruleId) ?? 0) + 1);
  const nth = new Map<string, number>();
  const rowKey = (ruleId: string) => {
    if ((variants.get(ruleId) ?? 1) < 2) return ruleId;
    nth.set(ruleId, (nth.get(ruleId) ?? 0) + 1);
    return `${ruleId}:${nth.get(ruleId)}`;
  };
  const ruleRows = [...byRule.values()]
    .map((list) => ({ ruleId: list[0]!.ruleId, list, last: list[list.length - 1]! }))
    .sort((x, y) => y.last.value - x.last.value || compareTr(x.last.label.en ?? x.last.label.tr ?? '', y.last.label.en ?? y.last.label.tr ?? ''))
    .map(({ ruleId, list, last }) => ({ key: rowKey(ruleId), cells: [lbl(text(last.label)), n(last.value), n(list.length), n(new Set(list.map((g) => g.studentId)).size, classSize)] }));

  // The ladder by threshold as it stood at the end of the period; a step taken off it since stays while someone reached it by then.
  const ladderKeys = new Set(ladder.map((l) => l.id));
  const stepRows = [
    ...ladder.map((l) => ({ id: l.id, threshold: l.threshold, kind: l.kind, label: l.labelJson })),
    ...[...new Map(reachedAll.filter((r) => reachedBy(r) && !ladderKeys.has(r.stepId)).map((r) => [r.stepId, { id: r.stepId, threshold: r.threshold, kind: r.kind, label: r.label }])).values()],
  ]
    .sort((a, b) => a.threshold - b.threshold)
    .map((s) => {
      const rows = reachedAll.filter((r) => r.stepId === s.id && reachedBy(r));
      const here = reached.filter((r) => r.stepId === s.id);
      return {
        key: s.id,
        cells: [lbl(text(s.label)), n(s.threshold), lbl(key(s.kind === 'privilege' ? 'report.classPoints.kind.privilege' : 'report.classPoints.kind.character')), n(new Set(here.map((r) => r.studentId)).size, classSize), s.kind === 'privilege' && rows.length ? n(rows.filter(doneBy).length, rows.length) : none],
      };
    });

  return {
    key: 'classPoints',
    title: key('report.section.classPoints'),
    intro: key('report.classPoints.intro'),
    metrics: [
      { key: 'points', label: key('report.classPoints.plus'), cell: orNr(sum(plus.map((g) => g.value))) },
      { key: 'students', label: key('report.classPoints.studentsWithPoints'), cell: orNr(new Set(plus.map((g) => g.studentId)).size, classSize) },
      { key: 'steps', label: key('report.classPoints.steps'), cell: closedOnly ? CLOSED : ladder.length || reached.length ? n(reached.length) : NR },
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

/** One entry a day with the plus points given and, for a person (never an AI tool), the minus points; every step reached; a privilege done. */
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
