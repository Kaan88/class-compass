/** Class Points totals (S38a, CPT-3): the floor at 0, voids and resets, whatever order the rows arrive in. */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { pointTotals, type PointEntry, type PointResetMark } from '../../src/domain/classPoints.ts';

const give = (seq: number, value: number, voided = false): PointEntry => ({ studentId: 's1', seq, value, voided });
const reset = (afterSeq: number, undone = false): PointResetMark => ({ studentId: 's1', afterSeq, undone });
const total = (entries: PointEntry[], resets: PointResetMark[] = []) => pointTotals(entries, resets).get('s1') ?? 0;

/** The rule as a sentence, child by child, to check the one-pass calculation against. */
function slow(entries: readonly PointEntry[], resets: readonly PointResetMark[], studentId: string): number {
  const from = Math.max(0, ...resets.filter((r) => r.studentId === studentId && !r.undone).map((r) => r.afterSeq));
  const live = entries.filter((e) => e.studentId === studentId && !e.voided && e.seq > from).sort((a, b) => a.seq - b.seq);
  let n = 0;
  for (const e of live) n = Math.max(0, n + e.value);
  return n;
}

const entry = fc.record({ studentId: fc.constantFrom('a', 'b', 'c'), value: fc.integer({ min: -10, max: 10 }), voided: fc.boolean() });
const mark = fc.record({ studentId: fc.constantFrom('a', 'b', 'c', 'd'), afterSeq: fc.integer({ min: 0, max: 40 }), undone: fc.boolean() });
const history = fc.tuple(fc.array(entry, { maxLength: 40 }), fc.array(mark, { maxLength: 6 })).map(([list, resets]) => ({ entries: list.map((e, i) => ({ ...e, seq: i + 1 })), resets }));

describe('class points totals (CPT-3)', () => {
  it('adds in ledger order and never goes below 0: a minus at 0 takes nothing', () => {
    expect(total([give(1, -1), give(2, 2)])).toBe(2);
    expect(total([give(1, 2), give(2, -5), give(3, 1)])).toBe(1);
    expect(total([give(3, 1), give(1, 2), give(2, -5)])).toBe(1);
  });

  it('the plan’s worked examples (section 3)', () => {
    expect(total([give(1, 5), give(2, -10), give(3, 3)])).toBe(3);
    expect(total([give(1, 5), give(2, -10, true), give(3, 3)])).toBe(8);
    expect(total([give(1, 5, true), give(2, -10), give(3, 3)])).toBe(3);
    // a reset, then +2, then the reset undone: the old total plus 2
    expect(total([give(1, 5), give(2, 2)], [reset(1, true)])).toBe(7);
    expect(total([give(1, 5), give(2, 2)], [reset(1)])).toBe(2);
  });

  it('a voided line counts nowhere, as if it had not been given', () => {
    expect(total([give(1, 2), give(2, -5, true), give(3, 1)])).toBe(3);
  });

  it('only what comes after the latest live reset counts; an undone reset counts for nothing', () => {
    const entries = [give(1, 3), give(2, 4), give(3, 1)];
    expect(total(entries, [reset(2)])).toBe(1);
    expect(total(entries, [reset(1), reset(2)])).toBe(1);
    expect(total(entries, [reset(1), reset(2, true)])).toBe(5);
    expect(total(entries, [reset(3)])).toBe(0);
  });

  it('any order of the rows gives the same totals, never below 0', () => {
    fc.assert(
      fc.property(
        history.chain((h) => fc.record({ h: fc.constant(h), entries: fc.shuffledSubarray(h.entries, { minLength: h.entries.length }), resets: fc.shuffledSubarray(h.resets, { minLength: h.resets.length }) })),
        ({ h, entries, resets }) => {
          const totals = pointTotals(h.entries, h.resets);
          expect(pointTotals(entries, resets)).toEqual(totals);
          for (const [studentId, n] of totals) {
            expect(n).toBeGreaterThanOrEqual(0);
            expect(n).toBe(slow(h.entries, h.resets, studentId));
          }
        },
      ),
    );
  });

  it('voiding a line equals never having given it', () => {
    fc.assert(
      fc.property(history, ({ entries, resets }) => {
        const without = pointTotals(
          entries.filter((e) => !e.voided),
          resets,
        );
        for (const [studentId, n] of pointTotals(entries, resets)) expect(without.get(studentId) ?? 0).toBe(n);
      }),
    );
  });
});
