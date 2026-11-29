/**
 * Class Points domain rules (docs/design/2026-11-30-class-points-plan.md sections 1 and 3).
 * Proposed requirement IDs (to go into docs/REQUIREMENTS.md with the S38a/S38b stages; the plan lists
 * CPT-1..CPT-14 without a per-item mapping, this file uses):
 *   CPT-3  the clamped running total (floor at 0, depends only on the live events and standing resets)
 *   CPT-4  a reward step is reached exactly once ever, also on replay, void, reset and a second give
 *   CPT-5  a step added or lowered below existing totals is reached quietly (and counted for the editor)
 *   CPT-6  Undo removes the steps its give reached (not a done privilege); voids and resets never do
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  applyPoints,
  childrenReachingAtOnce,
  classTotals,
  clampedTotal,
  liveEvents,
  nextStep,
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

describe('the clamped total (CPT-3, decision 6)', () => {
  it('worked examples of plan section 3', () => {
    // +5, -10, +3 gives 3 (not -2)
    expect(clampedTotal([ev(1, 5), ev(2, -10), ev(3, 3)])).toBe(3);
    // voiding the -10 gives 8; voiding the +5 gives 3
    expect(clampedTotal([ev(1, 5), ev(2, -10, true), ev(3, 3)])).toBe(8);
    expect(clampedTotal([ev(1, 5, true), ev(2, -10), ev(3, 3)])).toBe(3);
    // a reset, then +2, then the reset undone gives the old total plus 2
    const old = [ev(1, 5), ev(2, 4)];
    expect(clampedTotal([...old, ev(3, 2)], [rs(2)])).toBe(2);
    expect(clampedTotal([...old, ev(3, 2)], [rs(2, true)])).toBe(11);
    // a minus at 0 is recorded, the total stays 0
    expect(clampedTotal([ev(1, -1), ev(2, -3)])).toBe(0);
    expect(clampedTotal([])).toBe(0);
  });

  it('events given before a reset do not count; the latest standing reset wins; an undone one is ignored', () => {
    const events = [ev(1, 5), ev(2, 5), ev(3, 5), ev(4, 5)];
    expect(clampedTotal(events, [rs(1), rs(3)])).toBe(5);
    expect(clampedTotal(events, [rs(1), rs(3, true)])).toBe(15);
    expect(resetBoundary([rs(1), rs(3, true)])).toBe(1);
    expect(resetBoundary([])).toBe(Number.NEGATIVE_INFINITY);
  });

  it('the clamp is a running sum: it is not a plain SUM', () => {
    expect(applyPoints(0, -1)).toBe(0);
    expect(applyPoints(2, -5)).toBe(0);
    expect(applyPoints(2, 5)).toBe(7);
    expect(runningTotals([ev(2, -10), ev(1, 5), ev(3, 3)])).toEqual([
      { seq: 1, value: 5, total: 5 },
      { seq: 2, value: -10, total: 0 },
      { seq: 3, value: 3, total: 3 },
    ]);
  });

  it('seq decides the order, not the order of the list or any clock', () => {
    expect(clampedTotal([ev(3, 3), ev(2, -10), ev(1, 5)])).toBe(3);
    expect(liveEvents([ev(3, 3), ev(2, -10, true), ev(1, 5)]).map((e) => e.seq)).toEqual([1, 3]);
  });

  it('classTotals runs one pass per class and lists children without points as 0', () => {
    const events = [ev(1, 4, false, 'a'), ev(2, -9, false, 'b'), ev(3, 2, false, 'a'), ev(4, 7, false, 'b')];
    const totals = classTotals(events, [rs(0, false, 'b'), rs(2, false, 'b')], ['a', 'b', 'c']);
    expect(Object.fromEntries(totals)).toEqual({ a: 6, b: 7, c: 0 });
    expect(runningTotals(events, [], 'a').map((r) => r.total)).toEqual([4, 6]);
  });

  const arbEvents = fc.array(fc.record({ student: fc.constantFrom('a', 'b', 'c'), value: fc.integer({ min: -10, max: 10 }).filter((v) => v !== 0), voided: fc.boolean() }), { maxLength: 40 });
  const build = (rows: { student: string; value: number; voided: boolean }[]): PointEvent[] =>
    rows.map((r, i) => ({ seq: i + 1, studentId: r.student, value: r.value, voided: r.voided }));

  it('property: always a whole number >= 0, deterministic whatever the order of the input rows', () => {
    fc.assert(
      fc.property(arbEvents, fc.nat(), fc.array(fc.nat(), { maxLength: 6 }), (rows, salt, rsalt) => {
        const events = build(rows);
        const resets: PointReset[] = rsalt.map((n, i) => ({ studentId: 'a', afterSeq: n % (events.length + 1), undone: i % 3 === 0 }));
        const rotate = <T>(list: T[], by: number) => (list.length ? [...list.slice(by % list.length), ...list.slice(0, by % list.length)] : list);
        const a = classTotals(events, resets, ['a', 'b', 'c']);
        const b = classTotals(rotate([...events].reverse(), salt), rotate([...resets].reverse(), salt), ['a', 'b', 'c']);
        expect([...a].sort()).toEqual([...b].sort());
        for (const t of a.values()) {
          expect(Number.isInteger(t) && t >= 0).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('property: the total depends only on WHICH events are live: a void equals removing the row, in any order of voids', () => {
    fc.assert(
      fc.property(arbEvents, fc.array(fc.nat(), { maxLength: 10 }), (rows, picks) => {
        const events = build(rows.map((r) => ({ ...r, voided: false })));
        const voidSet = new Set(picks.map((p) => (events.length ? p % events.length : 0)));
        const voidedInOrder = (order: number[]) => {
          let state = events;
          for (const i of order) state = state.map((e, k) => (k === i ? { ...e, voided: true } : e));
          return state;
        };
        const order = [...voidSet];
        const forward = classTotals(voidedInOrder(order), [], ['a', 'b', 'c']);
        const backward = classTotals(voidedInOrder([...order].reverse()), [], ['a', 'b', 'c']);
        const removed = classTotals(events.filter((_, i) => !voidSet.has(i)), [], ['a', 'b', 'c']);
        expect([...forward].sort()).toEqual([...removed].sort());
        expect([...backward].sort()).toEqual([...removed].sort());
      }),
      { numRuns: 300 },
    );
  });

  it('property: undoing a reset restores exactly the total without it; the last running total is the total; replay is idempotent', () => {
    fc.assert(
      fc.property(arbEvents, (rows) => {
        const events = build(rows);
        const n = events.length;
        const withUndone = classTotals(events, [{ studentId: 'a', afterSeq: n, undone: true }], ['a', 'b', 'c']);
        const without = classTotals(events, [], ['a', 'b', 'c']);
        expect([...withUndone].sort()).toEqual([...without].sort());
        // a standing reset at the end of the ledger zeroes that child (and nobody else)
        const reset = classTotals(events, [{ studentId: 'a', afterSeq: n, undone: false }], ['a', 'b', 'c']);
        expect(reset.get('a')).toBe(0);
        expect(reset.get('b')).toBe(without.get('b'));
        for (const id of ['a', 'b', 'c']) {
          const run = runningTotals(events, [], id);
          expect(run.length ? run[run.length - 1]!.total : 0).toBe(without.get(id));
          expect(clampedTotal(events.filter((e) => e.studentId === id))).toBe(without.get(id));
        }
        // computing twice from the same rows gives the same answer (nothing is stored or mutated)
        expect([...classTotals(events, [], ['a', 'b', 'c'])]).toEqual([...without]);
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

  it('an archived step is never reached; a reached row of an archived step stays out of the way', () => {
    const steps: LadderStep[] = [{ id: 'old', threshold: 10, archived: true }, { id: 'new', threshold: 20 }];
    expect(reachSteps(steps, totalsOf({ a: 25 }), [], null).map((r) => r.stepId)).toEqual(['new']);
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

  it('nextStep is the first live step above the total, undefined at the top of the ladder', () => {
    expect(nextStep(ladder, 0)?.id).toBe('st50');
    expect(nextStep(ladder, 50)?.id).toBe('st100');
    expect(nextStep(ladder, 200)).toBeUndefined();
  });

  it('Undo removes the steps its give reached, then keeps a child who is still past a step (quietly) (CPT-6)', () => {
    const reached: ReachedRow[] = [
      { studentId: 'a', stepId: 'st50', batchId: 'give-2' }, // reached by the give being undone
      { studentId: 'b', stepId: 'st50', batchId: 'give-2' }, // same, but b is still past 50 after the undo
      { studentId: 'c', stepId: 'st50', batchId: 'give-2', done: true }, // a privilege already done stays
      { studentId: 'd', stepId: 'st50', batchId: 'give-2', takenAway: true }, // the teacher's decision stays
      { studentId: 'e', stepId: 'st50', batchId: 'give-1' }, // another give
      { studentId: 'f', stepId: 'st50', batchId: null }, // a quiet row
    ];
    const totalsAfterUndo = totalsOf({ a: 47, b: 52 });
    const plan = undoReached(ladder, totalsAfterUndo, reached, 'give-2');
    expect(plan.remove.map((r) => r.studentId).sort()).toEqual(['a', 'b']);
    expect(plan.add).toEqual([{ studentId: 'b', stepId: 'st50', batchId: null }]);
  });

  // A small simulator of the whole write path, to test the invariants over any order of operations.
  type Op =
    | { t: 'give'; students: number[]; value: number }
    | { t: 'void'; at: number }
    | { t: 'reset'; student: number }
    | { t: 'undoReset'; at: number }
    | { t: 'addStep'; threshold: number }
    | { t: 'undoGive'; at: number };

  const STUDENTS = ['s0', 's1', 's2'];
  const arbOp: fc.Arbitrary<Op> = fc.oneof(
    { weight: 6, arbitrary: fc.record({ t: fc.constant('give' as const), students: fc.subarray([0, 1, 2], { minLength: 1 }), value: fc.integer({ min: -4, max: 6 }).filter((v) => v !== 0) }) },
    { weight: 2, arbitrary: fc.record({ t: fc.constant('void' as const), at: fc.nat(50) }) },
    { weight: 1, arbitrary: fc.record({ t: fc.constant('reset' as const), student: fc.nat(2) }) },
    { weight: 1, arbitrary: fc.record({ t: fc.constant('undoReset' as const), at: fc.nat(10) }) },
    { weight: 1, arbitrary: fc.record({ t: fc.constant('addStep' as const), threshold: fc.integer({ min: 1, max: 25 }) }) },
    { weight: 2, arbitrary: fc.record({ t: fc.constant('undoGive' as const), at: fc.nat(50) }) },
  );

  interface State {
    events: (PointEvent & { batch: string })[];
    resets: PointReset[];
    steps: LadderStep[];
    reached: ReachedRow[];
    seq: number;
    quietAdds: number;
    celebrated: string[];
  }
  const fresh = (): State => ({ events: [], resets: [], steps: [{ id: 't5', threshold: 5 }, { id: 't12', threshold: 12 }], reached: [], seq: 0, quietAdds: 0, celebrated: [] });
  const totalsNow = (s: State) => classTotals(s.events, s.resets, STUDENTS);

  const apply = (s: State, op: Op, n: number): void => {
    const before = s.reached.length;
    const beforeKeys = new Set(s.reached.map((r) => `${r.studentId}/${r.stepId}`));
    const insert = (rows: { studentId: string; stepId: string; batchId: string | null }[]) => {
      for (const r of rows) {
        s.reached.push({ studentId: r.studentId, stepId: r.stepId, batchId: r.batchId });
        if (r.batchId) s.celebrated.push(`${r.batchId}/${r.studentId}/${r.stepId}`);
        else s.quietAdds += 1;
      }
    };
    switch (op.t) {
      case 'give': {
        const batch = `b${n}`;
        const ids = op.students.map((i) => STUDENTS[i]!);
        for (const studentId of ids) s.events.push({ seq: ++s.seq, studentId, value: op.value, voided: false, batch });
        const totals = classTotals(s.events, s.resets, STUDENTS);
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
        if (!thresholdAvailable(s.steps, op.threshold)) break;
        s.steps.push({ id: `t${op.threshold}`, threshold: op.threshold });
        insert(reachedQuietly(s.steps, totalsNow(s), s.reached));
        break;
      }
      case 'undoGive': {
        const batches = [...new Set(s.events.filter((e) => !e.voided).map((e) => e.batch))];
        if (batches.length === 0) break;
        const batch = batches[op.at % batches.length]!;
        for (const e of s.events) if (e.batch === batch) e.voided = true;
        const plan = undoReached(s.steps, totalsNow(s), s.reached, batch);
        const gone = new Set(plan.remove.map((r) => `${r.studentId}/${r.stepId}`));
        s.reached = s.reached.filter((r) => !gone.has(`${r.studentId}/${r.stepId}`));
        for (const r of plan.add) s.reached.push({ studentId: r.studentId, stepId: r.stepId, batchId: null });
        // only rows of the undone batch (and nothing else) can disappear
        for (const k of gone) expect(beforeKeys.has(k)).toBe(true);
        return;
      }
    }
    // reached rows only disappear in undoGive (returned above): everything else is monotone
    expect(s.reached.length).toBeGreaterThanOrEqual(before);
    for (const k of beforeKeys) expect(s.reached.some((r) => `${r.studentId}/${r.stepId}` === k)).toBe(true);
  };

  const run = (ops: Op[]): State => {
    const s = fresh();
    ops.forEach((op, i) => apply(s, op, i));
    return s;
  };

  it('property: over any order of gives, voids, resets, undos and added steps a step is reached exactly once and the ladder is always settled', () => {
    fc.assert(
      fc.property(fc.array(arbOp, { maxLength: 60 }), (ops) => {
        const s = run(ops);
        // unique (student, step): reached once ever
        const keys = s.reached.map((r) => `${r.studentId}/${r.stepId}`);
        expect(new Set(keys).size).toBe(keys.length);
        // celebrated at most once per (batch, student, step)
        expect(new Set(s.celebrated).size).toBe(s.celebrated.length);
        // settled: running the rule again finds nothing (replay is idempotent)
        expect(reachedQuietly(s.steps, totalsNow(s), s.reached)).toEqual([]);
        // totals are never negative
        for (const t of totalsNow(s).values()) expect(t).toBeGreaterThanOrEqual(0);
        // every row belongs to a step of the ladder
        for (const r of s.reached) expect(s.steps.some((st) => st.id === r.stepId)).toBe(true);
      }),
      { numRuns: 400 },
    );
  });

  it('property: replaying the whole log from scratch gives the same state (deterministic)', () => {
    fc.assert(
      fc.property(fc.array(arbOp, { maxLength: 50 }), (ops) => {
        const a = run(ops);
        const b = run(ops);
        const norm = (s: State) => ({
          totals: [...totalsNow(s)],
          reached: s.reached.map((r) => `${r.studentId}/${r.stepId}/${r.batchId ?? '-'}`).sort(),
        });
        expect(norm(a)).toEqual(norm(b));
      }),
      { numRuns: 200 },
    );
  });

  it('a step is reached by the give that lifts the total over it, celebrated once; a second give changes nothing', () => {
    const s = fresh();
    apply(s, { t: 'give', students: [0], value: 4 }, 0);
    expect(s.reached).toEqual([]);
    apply(s, { t: 'give', students: [0], value: 2 }, 1); // total 6 >= 5
    expect(s.reached).toEqual([{ studentId: 's0', stepId: 't5', batchId: 'b1' }]);
    apply(s, { t: 'give', students: [0], value: 1 }, 2);
    expect(s.celebrated).toEqual(['b1/s0/t5']);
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
    expect(s.quietAdds).toBe(1);
  });
});
