/**
 * Class Points domain rules (docs/design/2026-11-30-class-points-plan.md sections 1 and 3).
 * Proposed requirement IDs (to go into docs/REQUIREMENTS.md with the S38a/S38b stages; the plan lists
 * CPT-1..CPT-14 without a per-item mapping, this file uses):
 *   CPT-3  the clamped running total (floor at 0, depends only on the live events and standing resets)
 *   CPT-4  a reward step is reached exactly once ever, also on replay, void, reset and a second give
 *   CPT-5  a step added or lowered below existing totals is reached quietly (and counted for the editor)
 *   CPT-6  Undo takes back the steps its give reached (not a done privilege); voids and resets never do
 *
 * The total is checked against an independent reference model (`refTotal`: walk the child's events in
 * seq order and set the total to 0 on crossing a standing reset), so the properties are not the
 * implementation compared with itself.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  applyPoints,
  childrenReachingAtOnce,
  classTotals,
  classPeaks,
  clampedTotal,
  liveEvents,
  liveSteps,
  nextStep,
  peakTotal,
  reachSteps,
  reachedByGive,
  reachedQuietly,
  resetBoundary,
  runningTotals,
  thresholdAvailable,
  undoReached,
  type LadderStep,
  type PointEvent,
  type PointReset,
  type ReachedRow,
} from '../../src/domain/classPoints.ts';

const ev = (seq: number, value: number, voided = false, studentId = 's1'): PointEvent => ({ seq, studentId, value, voided });
const rs = (afterSeq: number, undone = false, studentId = 's1'): PointReset => ({ studentId, afterSeq, undone });

/**
 * Independent model of "would a replay have reached height h": the peak is the largest total at any live
 * event, each total computed by `refTotal` over only what had happened up to that event (the events up to
 * it and the resets made before it).
 */
function refPeak(events: readonly PointEvent[], resets: readonly PointReset[], studentId: string): number {
  let peak = 0;
  for (const e of events) {
    if (e.studentId !== studentId || e.voided) continue;
    const upTo = events.filter((x) => x.seq <= e.seq);
    peak = Math.max(peak, refTotal(upTo, resets.filter((r) => r.afterSeq < e.seq), studentId));
  }
  return peak;
}

/** Independent model of the total: walk the child's events (voided ones too) in seq order; a standing reset zeroes the total once the walk passes its afterSeq. */
function refTotal(events: readonly PointEvent[], resets: readonly PointReset[], studentId: string): number {
  const mine = events.filter((e) => e.studentId === studentId).sort((a, b) => a.seq - b.seq);
  const marks = resets
    .filter((r) => r.studentId === studentId && !r.undone)
    .map((r) => r.afterSeq)
    .sort((a, b) => a - b);
  let total = 0;
  let m = 0;
  for (const e of mine) {
    while (m < marks.length && marks[m]! < e.seq) {
      total = 0;
      m += 1;
    }
    if (!e.voided) total = Math.max(0, total + e.value);
  }
  if (m < marks.length) total = 0; // a reset made after the last event
  return total;
}

describe('the clamped total (CPT-3, decision 6)', () => {
  it('worked examples of plan section 3', () => {
    // +5, -10, +3 gives 3 (not -2)
    expect(clampedTotal([ev(1, 5), ev(2, -10), ev(3, 3)], [], 's1')).toBe(3);
    // voiding the -10 gives 8; voiding the +5 gives 3
    expect(clampedTotal([ev(1, 5), ev(2, -10, true), ev(3, 3)], [], 's1')).toBe(8);
    expect(clampedTotal([ev(1, 5, true), ev(2, -10), ev(3, 3)], [], 's1')).toBe(3);
    // a reset, then +2, then the reset undone gives the old total plus 2
    const old = [ev(1, 5), ev(2, 4)];
    expect(clampedTotal([...old, ev(3, 2)], [rs(2)], 's1')).toBe(2);
    expect(clampedTotal([...old, ev(3, 2)], [rs(2, true)], 's1')).toBe(11);
    // a minus at 0 is recorded, the total stays 0
    expect(clampedTotal([ev(1, -1), ev(2, -3)], [], 's1')).toBe(0);
    expect(clampedTotal([], [], 's1')).toBe(0);
  });

  it('events given before a reset do not count; the latest standing reset wins; an undone one is ignored', () => {
    const events = [ev(1, 5), ev(2, 5), ev(3, 5), ev(4, 5)];
    expect(clampedTotal(events, [rs(1), rs(3)], 's1')).toBe(5);
    expect(clampedTotal(events, [rs(1), rs(3, true)], 's1')).toBe(15);
    expect(resetBoundary([rs(1), rs(3, true)])).toBe(1);
    expect(resetBoundary([])).toBe(Number.NEGATIVE_INFINITY);
  });

  it('the clamp is a running sum: it is not a plain SUM', () => {
    expect(applyPoints(0, -1)).toBe(0);
    expect(applyPoints(2, -5)).toBe(0);
    expect(applyPoints(2, 5)).toBe(7);
    expect(runningTotals([ev(2, -10), ev(1, 5), ev(3, 3)], [], 's1')).toEqual([
      { seq: 1, value: 5, total: 5 },
      { seq: 2, value: -10, total: 0 },
      { seq: 3, value: 3, total: 3 },
    ]);
  });

  it('seq decides the order, not the order of the list or any clock', () => {
    expect(clampedTotal([ev(3, 3), ev(2, -10), ev(1, 5)], [], 's1')).toBe(3);
    expect(liveEvents([ev(3, 3), ev(2, -10, true), ev(1, 5)], [], 's1').map((e) => e.seq)).toEqual([1, 3]);
  });

  it('class-wide lists are safe: another child\'s reset never counts, nor another child\'s events', () => {
    // the reviewer's case: a +5 of a, a reset of b at seq 1
    expect(clampedTotal([ev(1, 5, false, 'a')], [rs(1, false, 'b')], 'a')).toBe(5);
    const events = [ev(1, 4, false, 'a'), ev(2, -9, false, 'b'), ev(3, 2, false, 'a'), ev(4, 7, false, 'b')];
    const resets = [rs(0, false, 'b'), rs(2, false, 'b')];
    expect(runningTotals(events, resets, 'a').map((r) => r.total)).toEqual([4, 6]);
    expect(runningTotals(events, resets, 'b').map((r) => r.total)).toEqual([7]);
    expect(liveEvents(events, resets, 'c')).toEqual([]);
    const totals = classTotals(events, resets, ['a', 'b', 'c']);
    expect(Object.fromEntries(totals)).toEqual({ a: 6, b: 7, c: 0 });
  });

  it('classTotals with studentIds holds exactly those ids: a child who left is not in it and reaches nothing', () => {
    const events = [ev(1, 60, false, 'leaver'), ev(2, 3, false, 'a')];
    const totals = classTotals(events, [], ['a', 'b']);
    expect([...totals.keys()].sort()).toEqual(['a', 'b']);
    expect(classTotals(events).get('leaver')).toBe(60);
    expect(reachedQuietly([{ id: 's', threshold: 10 }], totals, [])).toEqual([]);
    expect(childrenReachingAtOnce([{ id: 's', threshold: 10 }], totals, [])).toBe(0);
  });

  it('a non-finite value changes nothing, and a non-finite total can never be negative or NaN', () => {
    expect(applyPoints(5, Number.NaN)).toBe(5);
    expect(applyPoints(5, Number.POSITIVE_INFINITY)).toBe(5);
    expect(applyPoints(Number.NaN, 3)).toBe(3);
    expect(clampedTotal([ev(1, 5), ev(2, Number.NaN), ev(3, 2)], [], 's1')).toBe(7);
  });

  const arbEvents = fc.array(
    fc.record({ student: fc.constantFrom('a', 'b', 'c'), value: fc.integer({ min: -10, max: 10 }).filter((v) => v !== 0), voided: fc.boolean() }),
    { maxLength: 40 },
  );
  const arbResetSeeds = fc.array(
    fc.record({ student: fc.constantFrom('a', 'b', 'c'), at: fc.nat(), undone: fc.boolean() }),
    { maxLength: 8 },
  );
  const build = (rows: { student: string; value: number; voided: boolean }[]): PointEvent[] =>
    rows.map((r, i) => ({ seq: i + 1, studentId: r.student, value: r.value, voided: r.voided }));
  const buildResets = (events: PointEvent[], seeds: { student: string; at: number; undone: boolean }[]): PointReset[] =>
    seeds.map((r) => ({ studentId: r.student, afterSeq: r.at % (events.length + 1), undone: r.undone }));

  it('property: every total equals the independent reference model, with class-wide resets of every child', () => {
    fc.assert(
      fc.property(arbEvents, arbResetSeeds, (rows, seeds) => {
        const events = build(rows);
        const resets = buildResets(events, seeds);
        const totals = classTotals(events, resets, ['a', 'b', 'c']);
        for (const id of ['a', 'b', 'c']) {
          const expected = refTotal(events, resets, id);
          expect(totals.get(id)).toBe(expected);
          expect(clampedTotal(events, resets, id)).toBe(expected);
          const run = runningTotals(events, resets, id);
          if (run.length) expect(run[run.length - 1]!.total).toBe(expected);
          expect(expected).toBeGreaterThanOrEqual(0);
        }
      }),
      { numRuns: 500 },
    );
  });

  it('property: the order the rows are read in never changes a total', () => {
    fc.assert(
      fc.property(arbEvents, arbResetSeeds, fc.nat(), (rows, seeds, salt) => {
        const events = build(rows);
        const resets = buildResets(events, seeds);
        const rotate = <T>(list: T[], by: number) => (list.length ? [...list.slice(by % list.length), ...list.slice(0, by % list.length)] : list);
        const a = classTotals(events, resets, ['a', 'b', 'c']);
        const b = classTotals(rotate([...events].reverse(), salt), rotate([...resets].reverse(), salt), ['a', 'b', 'c']);
        expect([...a].sort()).toEqual([...b].sort());
      }),
      { numRuns: 200 },
    );
  });

  it('property: voiding events later (in any order) leaves exactly the total of the reference model', () => {
    fc.assert(
      fc.property(arbEvents, arbResetSeeds, fc.array(fc.nat(), { maxLength: 12 }), (rows, seeds, picks) => {
        const base = build(rows.map((r) => ({ ...r, voided: false })));
        const resets = buildResets(base, seeds);
        const voidIdx = [...new Set(picks.map((p) => (base.length ? p % base.length : 0)))];
        const voided = (order: number[]) => {
          const state = base.map((e) => ({ ...e }));
          for (const i of order) if (state[i]) state[i]!.voided = true;
          return state;
        };
        for (const order of [voidIdx, [...voidIdx].reverse()]) {
          const events = voided(order);
          for (const id of ['a', 'b', 'c']) expect(clampedTotal(events, resets, id)).toBe(refTotal(events, resets, id));
        }
      }),
      { numRuns: 200 },
    );
  });
});

// ------------------------------------------------------------------------------------------
// Reward steps
// ------------------------------------------------------------------------------------------

const ladder: LadderStep[] = [
  { id: 'st50', threshold: 50 },
  { id: 'st100', threshold: 100 },
  { id: 'st200', threshold: 200 },
];
const totalsOf = (o: Record<string, number>) => new Map(Object.entries(o));

describe('the step rule (CPT-4, CPT-5, decisions 7, 8 and 10)', () => {
  it('reaches every live step at or below the total that has no row, in student then ladder order', () => {
    const out = reachSteps(ladder, totalsOf({ b: 120, a: 49, c: 50 }), [{ studentId: 'b', stepId: 'st50' }], 'batch-1');
    expect(out).toEqual([
      { studentId: 'b', stepId: 'st100', batchId: 'batch-1' },
      { studentId: 'c', stepId: 'st50', batchId: 'batch-1' },
    ]);
  });

  it('a step already reached is never reached again, also when the reward was taken away', () => {
    const reached: ReachedRow[] = [{ studentId: 'a', stepId: 'st50', batchId: null, takenAway: true }];
    expect(reachSteps(ladder, totalsOf({ a: 60 }), reached, 'b1')).toEqual([]);
  });

  it('an archived step is never reached', () => {
    const steps: LadderStep[] = [{ id: 'old', threshold: 10, archived: true }, { id: 'new', threshold: 20 }];
    expect(reachSteps(steps, totalsOf({ a: 25 }), [], null).map((r) => r.stepId)).toEqual(['new']);
  });

  it('fails closed: NaN totals and steps with a threshold below 1 or not whole reach nothing', () => {
    expect(reachSteps(ladder, totalsOf({ a: Number.NaN }), [], 'b')).toEqual([]);
    expect(reachSteps(ladder, totalsOf({ a: Number.POSITIVE_INFINITY }), [], 'b')).toEqual([]);
    const odd: LadderStep[] = [
      { id: 'zero', threshold: 0 },
      { id: 'neg', threshold: -5 },
      { id: 'nan', threshold: Number.NaN },
      { id: 'half', threshold: 2.5 },
      { id: 'ok', threshold: 3 },
    ];
    expect(liveSteps(odd).map((s) => s.id)).toEqual(['ok']);
    expect(reachSteps(odd, totalsOf({ a: 0, b: 3 }), [], null)).toEqual([{ studentId: 'b', stepId: 'ok', batchId: null }]);
    expect(reachedByGive(ladder, totalsOf({ a: 500 }), [], 'b', Number.NaN)).toEqual([]);
  });

  it('a minus can never reach a step; a plus give carries its batch id; anything else is quiet', () => {
    const totals = totalsOf({ a: 50 });
    expect(reachedByGive(ladder, totals, [], 'b1', -1)).toEqual([]);
    expect(reachedByGive(ladder, totals, [], 'b1', 3)).toEqual([{ studentId: 'a', stepId: 'st50', batchId: 'b1' }]);
    expect(reachedQuietly(ladder, totals, [])).toEqual([{ studentId: 'a', stepId: 'st50', batchId: null }]);
  });

  it('a step added or lowered below existing totals is reached quietly, and the editor can count the children', () => {
    const totals = totalsOf({ a: 120, b: 60, c: 10 });
    const reached: ReachedRow[] = [
      { studentId: 'a', stepId: 'st50', batchId: 'x' },
      { studentId: 'a', stepId: 'st100', batchId: 'x' },
      { studentId: 'b', stepId: 'st50', batchId: 'y' },
    ];
    const extra: LadderStep[] = [...ladder, { id: 'st40', threshold: 40 }];
    expect(reachedQuietly(extra, totals, reached)).toEqual([{ studentId: 'a', stepId: 'st40', batchId: null }, { studentId: 'b', stepId: 'st40', batchId: null }]);
    expect(childrenReachingAtOnce(extra, totals, reached)).toBe(2);
    expect(childrenReachingAtOnce(ladder, totals, reached)).toBe(0);
    // lowering 200 to 110 lifts only child a
    const lowered = ladder.map((s) => (s.id === 'st200' ? { ...s, threshold: 110 } : s));
    expect(reachedQuietly(lowered, totals, reached)).toEqual([{ studentId: 'a', stepId: 'st200', batchId: null }]);
  });

  it('thresholds: whole numbers from 1, one live step per threshold, the step being edited excluded', () => {
    expect(thresholdAvailable(ladder, 75)).toBe(true);
    expect(thresholdAvailable(ladder, 100)).toBe(false);
    expect(thresholdAvailable(ladder, 100, 'st100')).toBe(true);
    expect(thresholdAvailable(ladder, 0)).toBe(false);
    expect(thresholdAvailable(ladder, 2.5)).toBe(false);
    expect(thresholdAvailable([{ id: 'x', threshold: 5, archived: true }], 5)).toBe(true);
  });

  it('nextStep is the first live step above the total that the child has no row for', () => {
    expect(nextStep(ladder, 0, [])?.id).toBe('st50');
    expect(nextStep(ladder, 50, ['st50'])?.id).toBe('st100');
    expect(nextStep(ladder, 200, ['st50', 'st100', 'st200'])).toBeUndefined();
    // after a reset to 10: with 50 reached, 100 is next; with 50 and 100 both reached (taken away or not) 200 is next
    expect(nextStep(ladder, 10, ['st50'])?.id).toBe('st100');
    expect(nextStep(ladder, 10, ['st50', 'st100'])?.id).toBe('st200');
    expect(nextStep(ladder, 10, new Set(['st50', 'st100', 'st200']))).toBeUndefined();
  });

  it('Undo (CPT-6): rows of the batch are kept un-batched while the child is still past the step, else deleted; done stays; nothing else is touched', () => {
    const reached: ReachedRow[] = [
      { studentId: 'a', stepId: 'st50', batchId: 'give-2' }, // falls below 50: deleted
      { studentId: 'b', stepId: 'st50', batchId: 'give-2' }, // still past 50: kept, batch cleared
      { studentId: 'c', stepId: 'st50', batchId: 'give-2', done: true }, // a privilege already done stays, even below
      { studentId: 'd', stepId: 'st50', batchId: 'give-2', takenAway: true }, // taken away and below: deleted
      { studentId: 'g', stepId: 'st50', batchId: 'give-2', takenAway: true }, // taken away but still past: kept
      { studentId: 'e', stepId: 'st50', batchId: 'give-1' }, // another give: untouched
      { studentId: 'f', stepId: 'st50', batchId: null }, // a quiet row: untouched
      { studentId: 'h', stepId: 'st50', batchId: 'give-2' }, // left the class meanwhile (no peak): kept, deleting is destructive
    ];
    const totalsAfterUndo = totalsOf({ a: 47, b: 52, c: 20, d: 10, g: 80, e: 0, f: 0 });
    const peaksAfterUndo = totalsOf({ a: 47, b: 52, c: 20, d: 10, g: 80, e: 0, f: 0 });
    const plan = undoReached(ladder, totalsAfterUndo, peaksAfterUndo, reached, 'give-2');
    expect(plan.remove.map((r) => r.studentId).sort()).toEqual(['a', 'd']);
    expect(plan.unbatch.map((r) => r.studentId).sort()).toEqual(['b', 'c', 'g', 'h']);
    expect(plan.unbatch.find((r) => r.studentId === 'g')?.takenAway).toBe(true); // other columns are the caller's, unchanged
    expect(plan.add).toEqual([]);
  });

  it('Undo of a minus that had been giving: the totals it lifts reach quietly', () => {
    const plan = undoReached(ladder, totalsOf({ a: 60 }), totalsOf({ a: 60 }), [], 'give-9');
    expect(plan).toEqual({ remove: [], unbatch: [], add: [{ studentId: 'a', stepId: 'st50', batchId: null }] });
  });

  it('peakTotal: the highest running total over the whole history, every reset segment counted, voided events left out', () => {
    expect(peakTotal([ev(1, 45), ev(2, 20), ev(3, -40)], [], 's1')).toBe(65);
    expect(peakTotal([ev(1, 45), ev(2, 20), ev(3, 5)], [rs(2)], 's1')).toBe(65); // the segment before the reset counts
    expect(peakTotal([ev(1, 45), ev(2, 20, true), ev(3, -40)], [], 's1')).toBe(45);
    expect(peakTotal([ev(1, 45), ev(2, 90)], [rs(1, true)], 's1')).toBe(135); // an undone reset is no reset
    expect(peakTotal([ev(1, -3)], [], 's1')).toBe(0);
    expect(peakTotal([ev(1, 5, false, 'a')], [rs(0, false, 'b')], 'a')).toBe(5);
    expect(Object.fromEntries(classPeaks([ev(1, 7, false, 'a'), ev(2, 9, false, 'z')], [], ['a', 'b']))).toEqual({ a: 7, b: 0 });
  });

  it('Undo judges against the threshold the row was reached at, not today’s: a step raised after the reach never costs an earned reward (Astra review 2026-11-30)', () => {
    const raised: LadderStep[] = [{ id: 'st50', threshold: 80 }]; // was 50 when the child reached it
    const events = [ev(1, 45), ev(2, 10, true), ev(3, 20)]; // without the undone +10 the history peaks at 65
    const reached: ReachedRow[] = [{ studentId: 's1', stepId: 'st50', batchId: 'b1', thresholdSnapshot: 50 }];
    const plan = undoReached(raised, classTotals(events, [], ['s1']), classPeaks(events, [], ['s1']), reached, 'b1');
    expect(plan.remove).toEqual([]);
    expect(plan.unbatch).toEqual(reached);
    // lowered since: the snapshot is still what the row was earned against
    const lowered: LadderStep[] = [{ id: 'st50', threshold: 10 }];
    const lost = undoReached(lowered, classTotals([ev(1, 20)], [], ['s1']), classPeaks([ev(1, 20)], [], ['s1']), reached, 'b1');
    expect(lost.remove).toEqual(reached);
  });

  it('Undo judges by what a replay without the batch would reach, not by the current total (a later give earned it, a later minus must not take it back)', () => {
    // total 45; b1 +10 reaches st50 (55); b2 +20 (75); b3 -40 (35); undo b1: 45 -> 65 -> 25, so b2 reaches st50 anyway
    const events = [ev(1, 45), ev(2, 10), ev(3, 20), ev(4, -40)];
    events[1]!.voided = true; // b1 voided by the undo
    const reached: ReachedRow[] = [{ studentId: 's1', stepId: 'st50', batchId: 'b1' }];
    const totals = classTotals(events, [], ['s1']);
    expect(totals.get('s1')).toBe(25);
    const plan = undoReached(ladder, totals, classPeaks(events, [], ['s1']), reached, 'b1');
    expect(plan.remove).toEqual([]);
    expect(plan.unbatch).toEqual(reached);
    // the same when a reset came between the give and the undo
    const withReset = [ev(1, 45), ev(2, 10, true), ev(3, 20)];
    const resets = [rs(3)];
    const plan2 = undoReached(ladder, classTotals(withReset, resets, ['s1']), classPeaks(withReset, resets, ['s1']), reached, 'b1');
    expect(plan2.unbatch).toEqual(reached);
    // without the later give the history never reaches 50: the row goes
    const plan3 = undoReached(ladder, classTotals([ev(1, 45)], [], ['s1']), classPeaks([ev(1, 45)], [], ['s1']), reached, 'b1');
    expect(plan3.remove).toEqual(reached);
  });

  it('a reset with a NaN afterSeq is invalid data and throws instead of being ignored', () => {
    expect(() => resetBoundary([{ afterSeq: Number.NaN, undone: false }])).toThrow(RangeError);
    expect(() => peakTotal([ev(1, 5)], [rs(Number.NaN)], 's1')).toThrow(RangeError);
    expect(() => clampedTotal([ev(1, 5)], [rs(Number.NaN)], 's1')).toThrow(RangeError);
  });

  // A small simulator of the whole write path, to test the invariants over any order of operations.
  type Op =
    | { t: 'give'; students: number[]; value: number }
    | { t: 'void'; at: number }
    | { t: 'reset'; student: number }
    | { t: 'undoReset'; at: number }
    | { t: 'addStep'; threshold: number }
    | { t: 'editStep'; at: number; threshold: number }
    | { t: 'undoGive'; at: number }
    | { t: 'markDone'; at: number }
    | { t: 'takeAway'; at: number }
    | { t: 'giveBack'; at: number };

  const STUDENTS = ['s0', 's1', 's2'];
  const arbOp: fc.Arbitrary<Op> = fc.oneof(
    { weight: 6, arbitrary: fc.record({ t: fc.constant('give' as const), students: fc.subarray([0, 1, 2], { minLength: 1 }), value: fc.integer({ min: -4, max: 6 }).filter((v) => v !== 0) }) },
    { weight: 2, arbitrary: fc.record({ t: fc.constant('void' as const), at: fc.nat(50) }) },
    { weight: 1, arbitrary: fc.record({ t: fc.constant('reset' as const), student: fc.nat(2) }) },
    { weight: 1, arbitrary: fc.record({ t: fc.constant('undoReset' as const), at: fc.nat(10) }) },
    { weight: 1, arbitrary: fc.record({ t: fc.constant('addStep' as const), threshold: fc.integer({ min: 1, max: 25 }) }) },
    { weight: 2, arbitrary: fc.record({ t: fc.constant('editStep' as const), at: fc.nat(10), threshold: fc.integer({ min: 1, max: 30 }) }) },
    { weight: 3, arbitrary: fc.record({ t: fc.constant('undoGive' as const), at: fc.nat(50) }) },
    { weight: 1, arbitrary: fc.record({ t: fc.constant('markDone' as const), at: fc.nat(50) }) },
    { weight: 1, arbitrary: fc.record({ t: fc.constant('takeAway' as const), at: fc.nat(50) }) },
    { weight: 1, arbitrary: fc.record({ t: fc.constant('giveBack' as const), at: fc.nat(50) }) },
  );

  interface State {
    events: (PointEvent & { batch: string })[];
    resets: PointReset[];
    steps: LadderStep[];
    reached: ReachedRow[];
    seq: number;
    plusBatches: Set<string>;
    undoneBatches: Set<string>;
    celebrated: string[];
  }
  const fresh = (): State => ({
    events: [],
    resets: [],
    steps: [{ id: 't5', threshold: 5 }, { id: 't12', threshold: 12 }],
    reached: [],
    seq: 0,
    plusBatches: new Set(),
    undoneBatches: new Set(),
    celebrated: [],
  });
  const totalsNow = (s: State) => classTotals(s.events, s.resets, STUDENTS);
  const keyOf = (r: { studentId: string; stepId: string }) => `${r.studentId}/${r.stepId}`;
  const thresholdOf = (s: State, stepId: string) => s.steps.find((st) => st.id === stepId)!.threshold;

  const apply = (s: State, op: Op, n: number): void => {
    const before = s.reached.map((r) => ({ ...r }));
    const insert = (rows: { studentId: string; stepId: string; batchId: string | null }[]) => {
      for (const r of rows) {
        s.reached.push({ studentId: r.studentId, stepId: r.stepId, batchId: r.batchId, thresholdSnapshot: thresholdOf(s, r.stepId) });
        if (r.batchId) s.celebrated.push(`${r.batchId}/${r.studentId}/${r.stepId}`);
      }
    };
    let mayLoseRows = false;
    switch (op.t) {
      case 'give': {
        const batch = `b${n}`;
        const ids = op.students.map((i) => STUDENTS[i]!);
        for (const studentId of ids) s.events.push({ seq: ++s.seq, studentId, value: op.value, voided: false, batch });
        if (op.value > 0) s.plusBatches.add(batch);
        const totals = totalsNow(s);
        const only = new Map(ids.map((id) => [id, totals.get(id) ?? 0]));
        const rows = reachedByGive(s.steps, only, s.reached, batch, op.value);
        if (op.value < 0) expect(rows).toEqual([]);
        insert(rows);
        break;
      }
      case 'void': {
        if (s.events.length === 0) break;
        const e = s.events[op.at % s.events.length]!;
        e.voided = true;
        const rows = reachedQuietly(s.steps, totalsNow(s), s.reached);
        expect(rows.every((r) => r.batchId === null)).toBe(true);
        if (e.value > 0) expect(rows).toEqual([]); // voiding a plus never lifts a total
        insert(rows);
        break;
      }
      case 'reset':
        s.resets.push({ studentId: STUDENTS[op.student]!, afterSeq: s.seq, undone: false });
        break;
      case 'undoReset': {
        const standing = s.resets.filter((r) => !r.undone);
        if (standing.length === 0) break;
        standing[op.at % standing.length]!.undone = true;
        insert(reachedQuietly(s.steps, totalsNow(s), s.reached));
        break;
      }
      case 'addStep': {
        if (!thresholdAvailable(s.steps, op.threshold) || s.steps.some((x) => x.id === `t${op.threshold}`)) break;
        s.steps.push({ id: `t${op.threshold}`, threshold: op.threshold });
        insert(reachedQuietly(s.steps, totalsNow(s), s.reached));
        break;
      }
      case 'editStep': {
        // A step raised or lowered after children reached it: their rows keep the threshold they were reached at (Astra review 2026-11-30).
        const step = s.steps[op.at % s.steps.length]!;
        if (!thresholdAvailable(s.steps, op.threshold, step.id)) break;
        step.threshold = op.threshold;
        insert(reachedQuietly(s.steps, totalsNow(s), s.reached));
        break;
      }
      case 'markDone':
        if (s.reached.length) s.reached[op.at % s.reached.length]!.done = true;
        break;
      case 'takeAway':
        if (s.reached.length) s.reached[op.at % s.reached.length]!.takenAway = true;
        break;
      case 'giveBack':
        if (s.reached.length) s.reached[op.at % s.reached.length]!.takenAway = false;
        break;
      case 'undoGive': {
        const batches = [...new Set(s.events.filter((e) => !e.voided).map((e) => e.batch))];
        if (batches.length === 0) break;
        const batch = batches[op.at % batches.length]!;
        for (const e of s.events) if (e.batch === batch) e.voided = true;
        const totals = totalsNow(s);
        const plan = undoReached(s.steps, totals, classPeaks(s.events, s.resets, STUDENTS), s.reached, batch);
        // remove and unbatch together are exactly the batch's rows
        const batchRows = s.reached.filter((r) => r.batchId === batch);
        expect([...plan.remove, ...plan.unbatch].map(keyOf).sort()).toEqual(batchRows.map(keyOf).sort());
        // a row survives iff replaying the history without the batch reaches its step (a done privilege always survives)
        for (const r of batchRows) {
          const replayReaches = refPeak(s.events, s.resets, r.studentId) >= r.thresholdSnapshot!;
          const kept = plan.unbatch.some((u) => keyOf(u) === keyOf(r));
          expect(kept).toBe(replayReaches || Boolean(r.done));
        }
        for (const r of plan.remove) {
          expect(r.batchId).toBe(batch);
          expect(r.done).toBeFalsy();
          // nobody who lost a row is still at or above that threshold
          expect(totals.get(r.studentId) ?? 0).toBeLessThan(r.thresholdSnapshot!);
        }
        // undoing a plus never lifts a total, so it writes nothing new
        // (the live ladder can have moved since a row was earned, so a removed row whose child is past today's threshold is written again, quietly)
        for (const r of plan.add) {
          expect(r.batchId).toBeNull();
          expect(totals.get(r.studentId) ?? 0).toBeGreaterThanOrEqual(thresholdOf(s, r.stepId));
        }
        if (s.plusBatches.has(batch)) expect(plan.add.filter((r) => !plan.remove.some((x) => keyOf(x) === keyOf(r)))).toEqual([]);
        const gone = new Set(plan.remove.map(keyOf));
        const unbatch = new Set(plan.unbatch.map(keyOf));
        s.reached = s.reached.filter((r) => !gone.has(keyOf(r)));
        for (const r of s.reached) if (unbatch.has(keyOf(r))) r.batchId = null;
        insert(plan.add);
        s.plusBatches.delete(batch);
        s.undoneBatches.add(batch);
        mayLoseRows = true;
        break;
      }
    }
    assertInvariants(s, before, mayLoseRows);
  };

  const assertInvariants = (s: State, before: ReachedRow[], mayLoseRows: boolean) => {
    // reached once ever: unique (student, step)
    const keys = s.reached.map(keyOf);
    expect(new Set(keys).size).toBe(keys.length);
    // celebrated at most once per (batch, student, step)
    expect(new Set(s.celebrated).size).toBe(s.celebrated.length);
    // every row that still carries a batch id came from a plus give
    for (const r of s.reached) {
      if (r.batchId) expect(s.plusBatches.has(r.batchId)).toBe(true);
      // no row carries the id of a batch that was undone
      if (r.batchId) expect(s.undoneBatches.has(r.batchId)).toBe(false);
    }
    // settled: running the rule again finds nothing (replay is idempotent)
    expect(reachedQuietly(s.steps, totalsNow(s), s.reached)).toEqual([]);
    // the totals equal the independent model and are never below 0
    for (const id of STUDENTS) {
      const expected = refTotal(s.events, s.resets, id);
      expect(totalsNow(s).get(id)).toBe(expected);
      expect(expected).toBeGreaterThanOrEqual(0);
    }
    // rows only disappear in an undo, never a done privilege; the rest stays as it was
    const now = new Map(s.reached.map((r) => [keyOf(r), r]));
    for (const b of before) {
      const r = now.get(keyOf(b));
      if (!r) {
        expect(mayLoseRows).toBe(true);
        expect(b.done).toBeFalsy();
      } else if (!mayLoseRows) {
        expect(r.batchId).toBe(b.batchId);
      }
    }
  };

  const run = (ops: Op[]): State => {
    const s = fresh();
    ops.forEach((op, i) => apply(s, op, i));
    return s;
  };

  it('property: over any order of gives, voids, resets, undos, added steps, done and taken-away rows every invariant holds', () => {
    fc.assert(
      fc.property(fc.array(arbOp, { maxLength: 70 }), (ops) => {
        run(ops); // `apply` asserts the invariants after every operation
      }),
      { numRuns: 3000 },
    );
  });

  it('a step is reached by the give that lifts the total over it, celebrated once; a second give changes nothing', () => {
    const s = fresh();
    apply(s, { t: 'give', students: [0], value: 4 }, 0);
    expect(s.reached).toEqual([]);
    apply(s, { t: 'give', students: [0], value: 2 }, 1); // total 6 >= 5
    expect(s.reached).toEqual([{ studentId: 's0', stepId: 't5', batchId: 'b1', thresholdSnapshot: 5 }]);
    apply(s, { t: 'give', students: [0], value: 1 }, 2);
    expect(s.celebrated).toEqual(['b1/s0/t5']);
  });

  it('Undo takes back the step its give reached, but a child still past it keeps it quietly', () => {
    const s = fresh();
    apply(s, { t: 'give', students: [0, 1], value: 6 }, 0); // both reach t5 with b0
    apply(s, { t: 'give', students: [1], value: 3 }, 1); // s1 at 9
    // undo b0: s0 falls to 0 (row deleted), s1 stays at 3: below 5, deleted too
    apply(s, { t: 'undoGive', at: 0 }, 2);
    expect(s.reached).toEqual([]);
    // again, with a second give that keeps s1 above the step
    apply(s, { t: 'give', students: [0, 1], value: 6 }, 3); // s0 6 (reaches, b3), s1 9 (reaches, b3)
    apply(s, { t: 'give', students: [1], value: 6 }, 4); // s1 15 (reaches t12, b4)
    // live batches now: b1 (s1 +3), b3 (s0 and s1 +6), b4 (s1 +6); undo b3
    const batches = [...new Set(s.events.filter((e) => !e.voided).map((e) => e.batch))];
    apply(s, { t: 'undoGive', at: batches.indexOf('b3') }, 5);
    // s0 is back to 0 and loses t5; s1 would have reached t5 anyway (3, then 9 with b4), so it keeps it
    // un-batched, and keeps t12 with b4
    expect(s.reached.some((r) => r.studentId === 's0')).toBe(false);
    expect(s.reached.find((r) => r.studentId === 's1' && r.stepId === 't5')?.batchId).toBeNull();
    expect(s.reached.find((r) => r.studentId === 's1' && r.stepId === 't12')?.batchId).toBe('b4');
  });

  it('a void of a minus, a reset undone and a lowered step reach quietly; voids, resets and minus never remove a row', () => {
    const s = fresh();
    apply(s, { t: 'give', students: [0], value: 6 }, 0); // reaches t5
    apply(s, { t: 'give', students: [0], value: -4 }, 1); // total 2: the row stays
    expect(s.reached).toHaveLength(1);
    apply(s, { t: 'reset', student: 0 }, 2);
    expect(s.reached).toHaveLength(1);
    apply(s, { t: 'give', students: [0], value: 6 }, 3); // after the reset: total 6 again, t5 is NOT earned again
    expect(s.reached).toHaveLength(1);
    expect(s.celebrated).toEqual(['b0/s0/t5']);
    // undo the reset: the old window comes back; total = clamp(6, -4, 6) = 8, past t5 only: nothing new
    apply(s, { t: 'undoReset', at: 0 }, 4);
    expect(totalsNow(s).get('s0')).toBe(8);
    // a void of the -4 lifts 8 to 12: t12 is reached quietly, not celebrated
    const minus = s.events.findIndex((e) => e.value === -4);
    apply(s, { t: 'void', at: minus }, 5);
    expect(totalsNow(s).get('s0')).toBe(12);
    expect(s.reached.map((r) => `${r.stepId}/${r.batchId ?? 'quiet'}`).sort()).toEqual(['t12/quiet', 't5/b0']);
  });
});
