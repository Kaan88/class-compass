/**
 * Classroom board layout (S14b, D-148): the 12×12 tiling model, its validation, healing when modules
 * are switched off or on, and the edit operations the layout editor uses for pointer and keyboard.
 * Property tests: every operation keeps the layout valid and never loses or duplicates a box.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { findBox, fromDock, moveBox, moveInDock, resizeH, resizeW, stepBox, stepSize, toDock, type KeyboardMove } from '../../src/domain/classroomLayout.ts';
import {
  addRowBox,
  BOX_CATALOGUE,
  BOX_KEYS,
  DEFAULT_LAYOUT,
  MAX_LAYOUT_BYTES,
  availableBoxes,
  cloneLayout,
  effectiveLayout,
  layoutIssues,
  migrateLayout,
  placedKeys,
  ROW_SHAPES,
  storableLayout,
  type BoxKey,
  type ClassroomLayout,
} from '../../src/shared/classroomLayout.ts';

const MODULE_BOXES = BOX_KEYS.filter((k) => !BOX_CATALOGUE[k].core);
/** The module boxes of the default board: an opt-in module's box (Lesson goals, D-188) is not one of them. */
const DEFAULT_MODULE_BOXES = MODULE_BOXES.filter((k) => placedKeys(DEFAULT_LAYOUT).includes(k));
/** Every module box but the two Class Points boxes (their own tests below, S45 / S46). */
const NO_POINTS_BOXES = MODULE_BOXES.filter((k) => k !== 'classPoints' && k !== 'classPointsBoard');
const sorted = (xs: readonly string[]) => [...xs].sort();
const rowsOf = (l: ClassroomLayout) => l.rows.map((r) => r.boxes.map((b) => `${b.key}:${b.w}`).join(' '));

type Op =
  | { kind: 'move'; key: BoxKey; row: number; index: number }
  | { kind: 'newRow'; key: BoxKey; at: number }
  | { kind: 'resizeW'; row: number; index: number; delta: number }
  | { kind: 'resizeH'; row: number; delta: number }
  | { kind: 'toDock'; key: BoxKey }
  | { kind: 'fromDock'; key: BoxKey }
  | { kind: 'dockOrder'; key: BoxKey; delta: -1 | 1 }
  | { kind: 'step'; key: BoxKey; dir: KeyboardMove }
  | { kind: 'size'; key: BoxKey; dir: KeyboardMove };

const keyArb = fc.constantFrom(...BOX_KEYS);
const dirArb = fc.constantFrom<KeyboardMove>('left', 'right', 'up', 'down');
const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ kind: fc.constant('move' as const), key: keyArb, row: fc.nat(6), index: fc.nat(4) }),
  fc.record({ kind: fc.constant('newRow' as const), key: keyArb, at: fc.nat(6) }),
  fc.record({ kind: fc.constant('resizeW' as const), row: fc.nat(6), index: fc.nat(4), delta: fc.integer({ min: -12, max: 12 }) }),
  fc.record({ kind: fc.constant('resizeH' as const), row: fc.nat(6), delta: fc.integer({ min: -12, max: 12 }) }),
  fc.record({ kind: fc.constant('toDock' as const), key: keyArb }),
  fc.record({ kind: fc.constant('fromDock' as const), key: keyArb }),
  fc.record({ kind: fc.constant('dockOrder' as const), key: keyArb, delta: fc.constantFrom<-1 | 1>(-1, 1) }),
  fc.record({ kind: fc.constant('step' as const), key: keyArb, dir: dirArb }),
  fc.record({ kind: fc.constant('size' as const), key: keyArb, dir: dirArb }),
);

function apply(l: ClassroomLayout, op: Op): ClassroomLayout {
  switch (op.kind) {
    case 'move':
      return moveBox(l, op.key, { row: op.row, index: op.index });
    case 'newRow':
      return moveBox(l, op.key, { newRow: op.at });
    case 'resizeW':
      return resizeW(l, op.row, op.index, op.delta);
    case 'resizeH':
      return resizeH(l, op.row, op.delta);
    case 'toDock':
      return toDock(l, op.key);
    case 'fromDock':
      return fromDock(l, op.key);
    case 'dockOrder':
      return moveInDock(l, op.key, op.delta);
    case 'step':
      return stepBox(l, op.key, op.dir);
    case 'size':
      return stepSize(l, op.key, op.dir);
  }
}

// The two Class Points boxes come from one module, so they are available together (the pre-S45 migration reads that, D-234).
const availableArb = fc.subarray([...MODULE_BOXES]).map((xs) => availableBoxes(xs.includes('classPoints') === xs.includes('classPointsBoard') ? xs : xs.filter((k) => k !== 'classPoints' && k !== 'classPointsBoard')));

describe('layout model (D-148)', () => {
  it('the default layout is valid: routine w8 + timer w4, focus w4 + counters w8, students w12, dock', () => {
    expect(layoutIssues(DEFAULT_LAYOUT)).toEqual([]);
    expect(DEFAULT_LAYOUT.rows.map((r) => [r.h, r.boxes.map((b) => `${b.key}:${b.w}`)])).toEqual([
      [3, ['routine:8', 'core.timer:4']],
      [1, ['focus:4', 'counters:8']],
      [7, ['core.students:12']],
      [1, ['core.dock:12']],
    ]);
    expect(DEFAULT_LAYOUT.dock).toEqual(['attendance', 'assistant', 'secret', 'groups', 'homework', 'achievements']);
  });

  it('layoutIssues refuses bad sums, sizes, placements, duplicates and missing required boxes', () => {
    const bad = (fn: (l: ClassroomLayout) => void) => {
      const l = cloneLayout(DEFAULT_LAYOUT);
      fn(l);
      return layoutIssues(l);
    };
    expect(layoutIssues(null)).toEqual(['SHAPE']);
    expect(layoutIssues({ ...DEFAULT_LAYOUT, version: 2 })).toEqual(['SHAPE']);
    expect(layoutIssues({ ...DEFAULT_LAYOUT, extra: 1 })).toEqual(['SHAPE']);
    expect(bad((l) => (l.rows[0]!.h = 4))).toContain('ROW_HEIGHTS');
    expect(bad((l) => (l.rows[0]!.boxes[0]!.w = 7))).toContain('ROW_WIDTHS:0');
    expect(bad((l) => ((l.rows[0]!.boxes[0]!.w = 4), (l.rows[0]!.boxes[1]!.w = 8)))).toContain('MIN_WIDTH:routine');
    expect(bad((l) => l.dock.push('core.timer'))).toEqual(expect.arrayContaining(['NOT_DOCKABLE:core.timer', 'DUPLICATE:core.timer']));
    expect(bad((l) => (l.rows[1]!.boxes = [{ key: 'attendance', w: 12 }]))).toContain('NOT_A_BOX:attendance');
    expect(bad((l) => (l.rows[2]!.boxes = [{ key: 'groups', w: 12 }]))).toContain('REQUIRED:core.students');
    expect(bad((l) => l.rows.reverse())).toContain('DOCK_ROW');
    expect(bad((l) => ((l.rows[2]!.h = 2), (l.rows[0]!.h = 8)))).toContain('MIN_HEIGHT:core.students');
    expect(JSON.stringify(DEFAULT_LAYOUT).length).toBeLessThan(MAX_LAYOUT_BYTES);
  });

  it('effectiveLayout heals: unavailable boxes drop out (neighbours take the space), new ones come back in their default place', () => {
    const none = effectiveLayout(null, availableBoxes([]));
    expect(layoutIssues(none)).toEqual([]);
    expect(none.rows.map((r) => [r.h, r.boxes.map((b) => `${b.key}:${b.w}`)])).toEqual([
      [3, ['core.timer:12']],
      [8, ['core.students:12']],
      [1, ['core.dock:12']],
    ]);
    expect(none.dock).toEqual([]);
    const all = effectiveLayout(null, availableBoxes(DEFAULT_MODULE_BOXES));
    expect(all).toEqual(DEFAULT_LAYOUT);
    // S25d (D-188, review): today's goal, switched on in a class, goes right after today's focus in the
    // second row (the counters give the width): the student grid keeps all its height.
    const withGoal = effectiveLayout(null, availableBoxes(NO_POINTS_BOXES));
    expect(layoutIssues(withGoal)).toEqual([]);
    expect(withGoal.rows.map((r) => [r.h, r.boxes.map((b) => `${b.key}:${b.w}`)])).toEqual([
      [3, ['routine:8', 'core.timer:4']],
      [1, ['focus:3', 'lessonGoal:4', 'counters:5']],
      [7, ['core.students:12']],
      [1, ['core.dock:12']],
    ]);
    // Also into a stored layout that has the focus box elsewhere: the goal follows it.
    const stored = cloneLayout(DEFAULT_LAYOUT);
    stored.rows[1] = { h: 1, boxes: [{ key: 'counters', w: 8 }, { key: 'focus', w: 4 }] };
    expect(layoutIssues(stored)).toEqual([]);
    const storedWithGoal = effectiveLayout(stored, availableBoxes(NO_POINTS_BOXES));
    expect(layoutIssues(storedWithGoal)).toEqual([]);
    expect(storedWithGoal.rows[1]!.boxes.map((b) => b.key)).toEqual(['counters', 'focus', 'lessonGoal']);
    expect(storedWithGoal.rows[2]!.h).toBe(7);
    // With today's focus in the dock there is no row to share: the goal gets a row above the grid.
    const focusDocked = cloneLayout(DEFAULT_LAYOUT);
    focusDocked.rows[1] = { h: 1, boxes: [{ key: 'counters', w: 12 }] };
    focusDocked.dock = ['focus', ...focusDocked.dock];
    expect(layoutIssues(focusDocked)).toEqual([]);
    const dockedWithGoal = effectiveLayout(focusDocked, availableBoxes(NO_POINTS_BOXES));
    expect(layoutIssues(dockedWithGoal)).toEqual([]);
    expect(dockedWithGoal.rows.map((r) => r.boxes.map((b) => b.key).join('|'))).toContain('lessonGoal');
    // Counters off: today's focus takes the whole second row.
    const noCounters = effectiveLayout(DEFAULT_LAYOUT, availableBoxes(DEFAULT_MODULE_BOXES.filter((k) => k !== 'counters')));
    expect(noCounters.rows[1]!.boxes).toEqual([{ key: 'focus', w: 12 }]);
    // A stored layout that is not valid is not used: the default is.
    expect(effectiveLayout({ version: 1, rows: [], dock: [] }, availableBoxes(DEFAULT_MODULE_BOXES))).toEqual(DEFAULT_LAYOUT);
  });

  it('effectiveLayout always returns a valid layout with exactly the available boxes, and is idempotent (property)', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 25 }), availableArb, (ops, available) => {
        const stored = ops.reduce(apply, cloneLayout(DEFAULT_LAYOUT));
        const eff = effectiveLayout(stored, available);
        expect(layoutIssues(eff)).toEqual([]);
        const expected = BOX_KEYS.filter((k) => BOX_CATALOGUE[k].core || available.has(k));
        const placed = placedKeys(eff);
        // Every available box is placed once, except one that fits nowhere as a box and has no dock button.
        for (const k of placed) expect(expected).toContain(k);
        expect(new Set(placed).size).toBe(placed.length);
        for (const k of expected) if (BOX_CATALOGUE[k].dock || BOX_CATALOGUE[k].required) expect(placed, k).toContain(k);
        expect(effectiveLayout(eff, available)).toEqual(eff);
      }),
      { numRuns: 300 },
    );
  });
});

describe('edit operations (pointer and keyboard)', () => {
  it('every sequence of operations keeps the layout valid and never loses or duplicates a box (property)', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 40 }), (ops) => {
        let l = cloneLayout(DEFAULT_LAYOUT);
        const keys = sorted(placedKeys(l));
        for (const op of ops) {
          const next = apply(l, op);
          expect(layoutIssues(next), JSON.stringify(op)).toEqual([]);
          expect(sorted(placedKeys(next))).toEqual(keys);
          l = next;
        }
      }),
      { numRuns: 400 },
    );
  });

  it('an operation that cannot be done returns the same layout object', () => {
    // Clamped to the minimum widths: the timer (minimum 3) can give one column, no more.
    expect(resizeW(DEFAULT_LAYOUT, 0, 0, 5).rows[0]!.boxes.map((b) => b.w)).toEqual([9, 3]);
    expect(resizeW(resizeW(DEFAULT_LAYOUT, 0, 0, 1), 0, 0, 1).rows[0]!.boxes.map((b) => b.w)).toEqual([9, 3]);
    const narrow = resizeW(DEFAULT_LAYOUT, 0, 0, -4); // routine minimum 5
    expect(narrow.rows[0]!.boxes.map((b) => b.w)).toEqual([5, 7]);
    expect(resizeW(narrow, 0, 0, -1)).toBe(narrow);
    expect(resizeH(DEFAULT_LAYOUT, 3, 1)).toBe(DEFAULT_LAYOUT); // the dock row is fixed
    expect(toDock(DEFAULT_LAYOUT, 'core.timer')).toBe(DEFAULT_LAYOUT);
    expect(fromDock(DEFAULT_LAYOUT, 'attendance')).toBe(DEFAULT_LAYOUT);
    expect(moveBox(DEFAULT_LAYOUT, 'core.dock', { newRow: 0 })).toBe(DEFAULT_LAYOUT);
  });

  it('keyboard: arrows move within and between rows, Shift+arrows resize', () => {
    const swapped = stepBox(DEFAULT_LAYOUT, 'core.timer', 'left');
    expect(swapped.rows[0]!.boxes.map((b) => `${b.key}:${b.w}`)).toEqual(['core.timer:4', 'routine:8']);
    const down = stepBox(DEFAULT_LAYOUT, 'core.timer', 'down');
    expect(findBox(down, 'core.timer')?.row).toBe(1);
    expect(down.rows[0]!.boxes).toEqual([{ key: 'routine', w: 12 }]);
    const up = stepBox(DEFAULT_LAYOUT, 'routine', 'up');
    expect(up.rows[0]!.boxes.map((b) => b.key)).toEqual(['routine']);
    const wider = stepSize(DEFAULT_LAYOUT, 'core.timer', 'right');
    expect(wider.rows[0]!.boxes.map((b) => b.w)).toEqual([7, 5]);
    // Taller: the height comes from the nearest row below that can spare it (the student grid here).
    expect(stepSize(DEFAULT_LAYOUT, 'routine', 'down').rows.map((r) => r.h)).toEqual([4, 1, 6, 1]);
    expect(stepSize(DEFAULT_LAYOUT, 'routine', 'up').rows.map((r) => r.h)).toEqual([2, 2, 7, 1]);
    expect(stepSize(DEFAULT_LAYOUT, 'counters', 'up')).toBe(DEFAULT_LAYOUT); // already one twelfth
  });

  it('the Class Points box takes the Achievements button’s place in the dock while Achievements is merged away, and a stored layout with achievements stays valid (S38a, D-226)', () => {
    const base = ['core.students', 'core.timer', 'core.dock', 'focus', 'routine', 'counters', 'attendance', 'assistant', 'secret', 'groups', 'homework'] as const;
    const both = effectiveLayout(DEFAULT_LAYOUT, new Set([...base, 'classPoints']));
    expect(both.dock).toContain('classPoints');
    expect(both.dock).not.toContain('achievements');
    expect(both.dock.indexOf('classPoints')).toBe(DEFAULT_LAYOUT.dock.indexOf('achievements'));
    expect(layoutIssues(both)).toEqual([]);
    const achievementsOnly = effectiveLayout(DEFAULT_LAYOUT, new Set([...base, 'achievements']));
    expect(achievementsOnly.dock).toContain('achievements');
    expect(achievementsOnly.dock).not.toContain('classPoints');
    // A layout the teacher saved before Class Points existed (achievements in the dock) is still valid.
    expect(layoutIssues(DEFAULT_LAYOUT)).toEqual([]);
    // Class Points is a 4-wide box, a dock button by default, so the default board's rows are unchanged.
    expect(BOX_CATALOGUE.classPoints.minW).toBe(4);
    expect(BOX_CATALOGUE.classPoints.defaultPlace).toBe('dock');
  });

  it('a stored layout that holds Achievements as a row box gets the Class Points box in the same place, valid and without a duplicate (S38a, D-226)', () => {
    const base = ['core.students', 'core.timer', 'core.dock', 'focus', 'routine', 'counters', 'attendance', 'assistant', 'secret', 'groups', 'homework'] as const;
    const stored = fromDock(DEFAULT_LAYOUT, 'achievements');
    expect(placedKeys(stored).filter((k) => k === 'achievements').length).toBe(1);
    expect(stored.dock).not.toContain('achievements');
    const rowOf = (l: ClassroomLayout, key: BoxKey) => l.rows.findIndex((r) => r.boxes.some((b) => b.key === key));
    const was = { ri: rowOf(stored, 'achievements'), bi: stored.rows[rowOf(stored, 'achievements')]!.boxes.findIndex((b) => b.key === 'achievements') };
    const board = effectiveLayout(stored, new Set([...base, 'classPoints']));
    expect(layoutIssues(board)).toEqual([]);
    expect(placedKeys(board)).toContain('classPoints');
    expect(placedKeys(board)).not.toContain('achievements');
    expect(board.dock).not.toContain('classPoints'); // in the row, not the dock
    expect(rowOf(board, 'classPoints')).toBe(was.ri);
    expect(board.rows[was.ri]!.boxes.findIndex((b) => b.key === 'classPoints')).toBe(was.bi);
    expect(board.rows[was.ri]!.boxes.find((b) => b.key === 'classPoints')!.w).toBeGreaterThanOrEqual(BOX_CATALOGUE.classPoints.minW);
    expect(sorted(placedKeys(board))).toEqual(sorted([...new Set(placedKeys(board))]));
    // With Achievements alone the stored layout is untouched.
    expect(effectiveLayout(stored, new Set([...base, 'achievements']))).toEqual(stored);
  });

  describe('saving an edit never stores the Class Points stand-in the teacher did not choose (Astra review 2026-11-30, D-226)', () => {
    const base = ['core.students', 'core.timer', 'core.dock', 'focus', 'routine', 'counters', 'attendance', 'assistant', 'secret', 'groups', 'homework'] as const;
    const both = new Set<BoxKey>([...base, 'classPoints']);

    it('an unrelated edit leaves Achievements in its dock place; the stand-in is display only', () => {
      const shown = effectiveLayout(DEFAULT_LAYOUT, both);
      const edited = toDock(shown, 'counters'); // an unrelated change
      const stored = storableLayout(edited, DEFAULT_LAYOUT, shown, both, new Set<BoxKey>(['counters']));
      expect(layoutIssues(stored)).toEqual([]);
      expect(stored.dock).toContain('achievements');
      expect(stored.dock).not.toContain('classPoints');
      expect(stored.dock.indexOf('achievements')).toBe(DEFAULT_LAYOUT.dock.indexOf('achievements'));
      expect(stored.dock).toContain('counters'); // the edit itself is kept
      // Nothing stored yet (the default board) is judged the same way.
      expect(storableLayout(edited, null, shown, both, new Set<BoxKey>(['counters'])).dock).toContain('achievements');
    });

    it('a stand-in that stands in a row goes back to Achievements in the same place, with the width she sees', () => {
      const storedRow = fromDock(DEFAULT_LAYOUT, 'achievements');
      const shown = effectiveLayout(storedRow, both);
      expect(placedKeys(shown)).toContain('classPoints');
      const edited = toDock(shown, 'counters');
      const stored = storableLayout(edited, storedRow, shown, both, new Set<BoxKey>(['counters']));
      expect(layoutIssues(stored)).toEqual([]);
      expect(placedKeys(stored)).toContain('achievements');
      expect(placedKeys(stored)).not.toContain('classPoints');
      const at = (l: ClassroomLayout, key: BoxKey) => l.rows.findIndex((r) => r.boxes.some((b) => b.key === key));
      expect(at(stored, 'achievements')).toBe(at(storedRow, 'achievements'));
    });

    it('a box she moved is hers: Class Points stays where she put it', () => {
      const shown = effectiveLayout(DEFAULT_LAYOUT, both);
      const moved = moveInDock(shown, 'classPoints', -1);
      expect(moved).not.toBe(shown);
      const stored = storableLayout(moved, DEFAULT_LAYOUT, shown, both, new Set<BoxKey>(['classPoints']));
      expect(stored.dock).toContain('classPoints');
      expect(stored.dock).not.toContain('achievements');
      // Taken out of the dock into a row is hers too.
      const docked = fromDock(shown, 'classPoints');
      expect(placedKeys(storableLayout(docked, DEFAULT_LAYOUT, shown, both, new Set<BoxKey>(['classPoints'])))).toContain('classPoints');
    });

    it('third pass M2: removing an item BEFORE the stand-in in the dock shifts its index, which is not the teacher moving it: Achievements still comes back, in the place it now has', () => {
      const shown = effectiveLayout(DEFAULT_LAYOUT, both);
      const at = shown.dock.indexOf('classPoints');
      expect(at).toBeGreaterThan(0);
      // A dock item before it goes into the rows (the first one the board has room for): everything after it moves one place left.
      const leaving = shown.dock.slice(0, at).find((k) => fromDock(shown, k) !== shown)!;
      expect(leaving).toBeDefined();
      const edited = fromDock(shown, leaving);
      expect(edited.dock.indexOf('classPoints')).toBe(at - 1);
      const stored = storableLayout(edited, DEFAULT_LAYOUT, shown, both, new Set<BoxKey>([leaving]));
      expect(layoutIssues(stored)).toEqual([]);
      expect(stored.dock).not.toContain('classPoints');
      expect(stored.dock).toContain('achievements');
      expect(stored.dock.indexOf('achievements')).toBe(at - 1);
      // The same shift by moving a NEIGHBOUR within the dock is not a move of Class Points either.
      const swapped = moveInDock(shown, shown.dock[at - 1]!, -1);
      expect(swapped.dock.indexOf('classPoints')).toBe(at); // the neighbour moved away from it, it did not move
      const keep = storableLayout(moveInDock(shown, shown.dock[at - 1]!, 1), DEFAULT_LAYOUT, shown, both, new Set<BoxKey>([shown.dock[at - 1]!]));
      expect(keep.dock).toContain('achievements');
      expect(keep.dock).not.toContain('classPoints');
    });

    it('third pass M2: a stand-in in a row keeps the width the STORED layout had when nothing in its row was touched, wherever an unrelated edit shifted it', () => {
      const storedRow = fromDock(DEFAULT_LAYOUT, 'achievements');
      const shown = effectiveLayout(storedRow, both);
      const at = findBox(shown, 'classPoints')!;
      const row = shown.rows[at.row]!;
      const storedWidth = storedRow.rows.flatMap((r) => r.boxes).find((b) => b.key === 'achievements')!.w;
      expect(row.boxes.find((b) => b.key === 'classPoints')!.w).toBeGreaterThanOrEqual(BOX_CATALOGUE.classPoints.minW);
      // An edit in ANOTHER row: Counters goes to the dock (it is not in the stand-in's row).
      const other = shown.rows.flatMap((r, i) => (i !== at.row ? r.boxes.map((b) => b.key) : [])).find((k) => BOX_CATALOGUE[k].dock && k !== 'classPoints')!;
      const edited = toDock(shown, other);
      const stored = storableLayout(edited, storedRow, shown, both, new Set<BoxKey>([other]));
      expect(layoutIssues(stored)).toEqual([]);
      expect(placedKeys(stored)).toContain('achievements');
      expect(placedKeys(stored)).not.toContain('classPoints');
      const back = findBox(stored, 'achievements')!;
      // The row is the stored row again: same widths as before Class Points widened it.
      const storedBack = findBox(storedRow, 'achievements')!;
      expect(stored.rows[back.row]!.boxes.map((b) => [b.key, b.w])).toEqual(storedRow.rows[storedBack.row]!.boxes.map((b) => [b.key, b.w]));
      expect(stored.rows[back.row]!.boxes.find((b) => b.key === 'achievements')!.w).toBe(storedWidth);
      // She resized a box in its row herself: the widths she sees are kept (Achievements with the width she sees).
      const resized = row.boxes.find((b) => b.key !== 'classPoints');
      if (resized) {
        const widths = storableLayout(shown, storedRow, shown, both, new Set<BoxKey>([resized.key]));
        expect(widths.rows[findBox(widths, 'achievements')!.row]!.boxes.map((b) => b.w)).toEqual(row.boxes.map((b) => b.w));
      }
    });

    it('with Achievements itself available nothing is swapped, and Class Points alone (no Achievements stored) is untouched', () => {
      const alone = new Set<BoxKey>([...base, 'achievements', 'classPoints']);
      const shown = effectiveLayout(DEFAULT_LAYOUT, alone);
      const edited = toDock(shown, 'counters');
      expect(storableLayout(edited, DEFAULT_LAYOUT, shown, alone, new Set<BoxKey>())).toBe(edited);
      const noAch: ClassroomLayout = { ...cloneLayout(DEFAULT_LAYOUT), dock: DEFAULT_LAYOUT.dock.filter((k) => k !== 'achievements') };
      const shownNo = effectiveLayout(noAch, both);
      expect(storableLayout(shownNo, noAch, shownNo, both, new Set<BoxKey>())).toBe(shownNo);
    });
  });

  describe('S45 item 2 (D-234): the Class Points box and the give button are two things', () => {
    const base = DEFAULT_MODULE_BOXES.filter((k) => k !== 'achievements');
    const points = new Set<BoxKey>([...base, 'classPoints', 'classPointsBoard']);

    it('no key was removed or renamed; the box is on the board from the start (owner, 2026-12-01), beside the counters', () => {
      expect(BOX_KEYS).toContain('classPoints');
      expect(BOX_KEYS).toContain('achievements');
      expect(BOX_CATALOGUE.classPointsBoard).toMatchObject({ row: true, dock: true, defaultPlace: 'row', parked: true, minW: 3, minH: 1 });
      // The default board: the give button where Achievements was, the box in the second row; no row changes height.
      const board = effectiveLayout(null, points);
      expect(layoutIssues(board)).toEqual([]);
      expect(board.rows.map((r) => r.h)).toEqual(DEFAULT_LAYOUT.rows.map((r) => r.h));
      expect(board.rows[1]!.boxes).toEqual([{ key: 'focus', w: 3 }, { key: 'counters', w: 6 }, { key: 'classPointsBoard', w: 3 }]);
      expect(board.dock.indexOf('classPoints')).toBe(DEFAULT_LAYOUT.dock.indexOf('achievements'));
      expect(board.dock).not.toContain('classPointsBoard');
    });

    it('a teacher who took the box off the board does not get it back; with Today\'s goal the box goes after the goal and the counters beside the timer (S46, CPT-21)', () => {
      const board = effectiveLayout(null, points);
      const removed = toDock(board, 'classPointsBoard');
      expect(removed.dock).toContain('classPointsBoard');
      expect(effectiveLayout(removed, points)).toEqual(removed);
      const crowded = effectiveLayout(null, new Set<BoxKey>([...points, 'lessonGoal']));
      expect(layoutIssues(crowded)).toEqual([]);
      expect(crowded.rows.map((r) => r.h)).toEqual(DEFAULT_LAYOUT.rows.map((r) => r.h));
      expect(crowded.dock).not.toContain('classPointsBoard');
      expect(rowsOf(crowded)).toEqual(['routine:5 core.timer:4 counters:3', 'focus:3 lessonGoal:6 classPointsBoard:3', 'core.students:12', 'core.dock:12']);
    });

    it('a stored layout that has the give button in its dock and no box was arranged by the teacher: the box is not added to the board unasked', () => {
      const old = cloneLayout(DEFAULT_LAYOUT);
      old.dock = old.dock.map((k) => (k === 'achievements' ? 'classPoints' : k)) as BoxKey[];
      const board = effectiveLayout(old, points);
      expect(findBox(board, 'classPointsBoard')).toBeNull();
      expect(board.dock).toContain('classPointsBoard');
    });

    it("Today's goal and the box share the second row, the same board in either order: no new row, the student grid keeps its height (S46, D-245, CPT-21)", () => {
      const withGoal = new Set<BoxKey>([...points, 'lessonGoal']);
      const target = ['routine:5 core.timer:4 counters:3', 'focus:3 lessonGoal:6 classPointsBoard:3', 'core.students:12', 'core.dock:12'];
      // Box stored beside the counters (3 / 6 / 3), the goal switched on later: the counters move beside the timer, the goal goes after the focus.
      const stored = effectiveLayout(null, points);
      const later = effectiveLayout(stored, withGoal);
      expect(layoutIssues(later)).toEqual([]);
      expect(later.rows.map((r) => r.h)).toEqual(DEFAULT_LAYOUT.rows.map((r) => r.h));
      expect(rowsOf(later)).toEqual(target);
      expect(later.dock).not.toContain('classPointsBoard');
      // The goal stored first (focus 3 / goal 4 / counters 5), the box switched on later: the same board.
      const goalFirst = effectiveLayout(effectiveLayout(null, new Set<BoxKey>([...base, 'lessonGoal'])), withGoal);
      expect(goalFirst).toEqual(later);
      // Nothing stored, both at once: the same board, and reading it again changes nothing.
      expect(effectiveLayout(null, withGoal)).toEqual(later);
      expect(effectiveLayout(later, withGoal)).toEqual(later);
      // The goal switched off again: a stored layout keeps the counters beside the timer and the box in the second row (nothing moves
      // back by itself); a class with nothing stored gets the default board again.
      const off = effectiveLayout(later, points);
      expect(layoutIssues(off)).toEqual([]);
      expect(findBox(off, 'counters')?.row).toBe(0);
      expect(findBox(off, 'classPointsBoard')?.row).toBe(1);
      expect(effectiveLayout(null, points).rows[1]!.boxes.map((b) => b.key)).toEqual(['focus', 'counters', 'classPointsBoard']);
    });

    it('a stored layout gets the box without other changes: her widths with room, a full row (the counters move up), the focus in her timer row (her counters give width), a full row with a third box (parked) (S46, D-245)', () => {
      const withGoal = new Set<BoxKey>([...points, 'lessonGoal']);
      // Her second row has room (focus 4, goal 4, the counters docked): the box goes after the goal, nothing else changes.
      const roomy = cloneLayout(DEFAULT_LAYOUT);
      roomy.rows[1]!.boxes = [{ key: 'focus', w: 4 }, { key: 'lessonGoal', w: 8 }];
      roomy.dock = [...roomy.dock.filter((k) => k !== 'achievements'), 'counters'];
      expect(layoutIssues(roomy)).toEqual([]);
      const a = effectiveLayout(roomy, withGoal);
      expect(layoutIssues(a)).toEqual([]);
      expect(a.rows[0]).toEqual(roomy.rows[0]);
      expect(a.rows[1]!.boxes).toEqual([{ key: 'focus', w: 4 }, { key: 'lessonGoal', w: 5 }, { key: 'classPointsBoard', w: 3 }]);
      // Her own full row (focus 4 | goal 4 | counters 4): the counters move beside the timer, her focus and goal keep their place; the
      // widest box gives the room (her widths are not reshaped to 3 / 6 / 3).
      const full = cloneLayout(DEFAULT_LAYOUT);
      full.rows[1]!.boxes = [{ key: 'focus', w: 4 }, { key: 'lessonGoal', w: 4 }, { key: 'counters', w: 4 }];
      expect(layoutIssues(full)).toEqual([]);
      const b = effectiveLayout(full, withGoal);
      expect(layoutIssues(b)).toEqual([]);
      expect(rowsOf(b).slice(0, 2)).toEqual(['routine:5 core.timer:4 counters:3', 'focus:4 lessonGoal:5 classPointsBoard:3']);
      expect(b.rows.map((r) => r.h)).toEqual(full.rows.map((r) => r.h));
      // Her focus is in the timer row (routine 5 | timer 4 | focus 3), her second row goal 4 | counters 8: that row has room (12 - 4 - 4 = 4),
      // so the box goes right after the goal at 3 and her widest box, the counters, gives the width (8 to 5); nothing moves between rows.
      const tight = cloneLayout(DEFAULT_LAYOUT);
      tight.rows[0]!.boxes = [{ key: 'routine', w: 5 }, { key: 'core.timer', w: 4 }, { key: 'focus', w: 3 }];
      tight.rows[1]!.boxes = [{ key: 'lessonGoal', w: 4 }, { key: 'counters', w: 8 }];
      expect(layoutIssues(tight)).toEqual([]);
      const c = effectiveLayout(tight, withGoal);
      expect(layoutIssues(c)).toEqual([]);
      expect(c.rows[0]).toEqual(tight.rows[0]);
      expect(c.rows[1]!.boxes).toEqual([{ key: 'lessonGoal', w: 4 }, { key: 'classPointsBoard', w: 3 }, { key: 'counters', w: 5 }]);
      expect(c.rows.map((r) => r.h)).toEqual(tight.rows.map((r) => r.h));
      expect(c.dock).not.toContain('classPointsBoard');
      // Her second row full with a third box (goal 4 | counters 4 | groups 4) and no room in the timer row for the counters: the box is
      // parked, nothing moves.
      const crowdedRow = cloneLayout(tight);
      crowdedRow.rows[1]!.boxes = [{ key: 'lessonGoal', w: 4 }, { key: 'counters', w: 4 }, { key: 'groups', w: 4 }];
      crowdedRow.dock = crowdedRow.dock.filter((k) => k !== 'groups');
      expect(layoutIssues(crowdedRow)).toEqual([]);
      const d = effectiveLayout(crowdedRow, withGoal);
      expect(layoutIssues(d)).toEqual([]);
      expect(d.rows).toEqual(crowdedRow.rows);
      expect(d.dock).toContain('classPointsBoard');
    });

    it("Today's goal still wins when the counters cannot give way: the box is parked as the last resort, never a new row (D-188)", () => {
      const withGoal = new Set<BoxKey>([...points, 'lessonGoal']);
      const full = effectiveLayout(null, points);
      full.rows[0]!.boxes = [{ key: 'routine', w: 5 }, { key: 'core.timer', w: 3 }, { key: 'groups', w: 4 }];
      full.dock = full.dock.filter((k) => k !== 'groups');
      expect(layoutIssues(full)).toEqual([]);
      const board = effectiveLayout(full, withGoal);
      expect(layoutIssues(board)).toEqual([]);
      expect(board.rows.map((r) => r.h)).toEqual(full.rows.map((r) => r.h));
      expect(board.rows[0]).toEqual(full.rows[0]);
      expect(board.rows[1]!.boxes.map((b) => b.key)).toEqual(['focus', 'lessonGoal', 'counters']);
      expect(board.dock).toContain('classPointsBoard');
    });

    it('a box the board parked by itself is not stored as removed when she saves another edit; a box she took off is (S49, D-294)', () => {
      const withGoal = new Set<BoxKey>([...points, 'lessonGoal']);
      const full = effectiveLayout(null, points);
      full.rows[0]!.boxes = [{ key: 'routine', w: 5 }, { key: 'core.timer', w: 3 }, { key: 'groups', w: 4 }];
      full.dock = full.dock.filter((k) => k !== 'groups');
      const board = effectiveLayout(full, withGoal);
      expect(board.dock).toContain('classPointsBoard'); // the last resort for Today's goal
      // She moves another dock button only: the park is not stored.
      const at = board.dock.indexOf('classPoints');
      const edited = moveInDock(board, board.dock[at]!, at > 0 ? -1 : 1);
      const stored = storableLayout(edited, full, board, withGoal, new Set<BoxKey>(['classPoints']));
      expect(layoutIssues(stored)).toEqual([]);
      expect(placedKeys(stored)).not.toContain('classPointsBoard');
      // Read again it is a box the board still has to place (a new box, not one she took off): the same board as before the save,
      // parked only while its partners' row has no room; the stored layout holds no park she did not make.
      expect(effectiveLayout(stored, withGoal)).toEqual(edited);
      // She took it off herself: that is stored, and it stays off.
      const removed = toDock(effectiveLayout(null, points), 'classPointsBoard');
      const mine = storableLayout(removed, null, effectiveLayout(null, points), points, new Set<BoxKey>(['classPointsBoard']));
      expect(mine.dock).toContain('classPointsBoard');
      expect(findBox(effectiveLayout(mine, points), 'classPointsBoard')).toBeNull();
    });

    it('"Show as a box" for the parked box makes room the same way, without a new row (S46, D-245)', () => {
      const withGoal = new Set<BoxKey>([...points, 'lessonGoal']);
      // A layout saved in S45 with the goal on: the box auto-parked (stored in the dock), focus 3 | goal 4 | counters 5.
      const s45 = effectiveLayout(null, new Set<BoxKey>([...base, 'lessonGoal']));
      s45.dock = [...s45.dock.filter((k) => k !== 'achievements'), 'classPoints', 'classPointsBoard'];
      expect(layoutIssues(s45)).toEqual([]);
      const shown = effectiveLayout(s45, withGoal);
      expect(findBox(shown, 'classPointsBoard')).toBeNull();
      const back = fromDock(shown, 'classPointsBoard');
      expect(layoutIssues(back)).toEqual([]);
      expect(back.rows.length).toBe(shown.rows.length);
      expect(back.rows.map((r) => r.h)).toEqual(shown.rows.map((r) => r.h));
      expect(rowsOf(back).slice(0, 2)).toEqual(['routine:5 core.timer:4 counters:3', 'focus:3 lessonGoal:6 classPointsBoard:3']);
    });

    it('"Show as a box" for the parked box where no room can be made: the teacher asked, so it gets a row of its own above the student cards (sixth review, D-245)', () => {
      const withGoal = new Set<BoxKey>([...points, 'lessonGoal', 'assistant']);
      const hers = effectiveLayout(null, withGoal);
      // Her timer row is full (routine 5 | timer 4 | assistant 3) and the counters stay in her second row.
      hers.rows[0]!.boxes = [{ key: 'routine', w: 5 }, { key: 'core.timer', w: 4 }, { key: 'assistant', w: 3 }];
      hers.rows[1]!.boxes = [{ key: 'focus', w: 3 }, { key: 'lessonGoal', w: 5 }, { key: 'counters', w: 4 }];
      hers.dock = [...hers.dock.filter((k) => k !== 'assistant' && k !== 'classPointsBoard'), 'classPointsBoard'];
      expect(layoutIssues(hers)).toEqual([]);
      const shown = effectiveLayout(hers, withGoal);
      expect(rowsOf(shown).slice(0, 2)).toEqual(rowsOf(hers).slice(0, 2));
      expect(findBox(shown, 'classPointsBoard')).toBeNull(); // parked by the board: never a new row by itself
      const back = fromDock(shown, 'classPointsBoard');
      expect(layoutIssues(back)).toEqual([]);
      expect(rowsOf(back).slice(0, 3)).toEqual([...rowsOf(hers).slice(0, 2), 'classPointsBoard:12']);
      const studentsH = (l: ClassroomLayout) => l.rows.find((r) => r.boxes[0]!.key === 'core.students')!.h;
      expect(studentsH(back)).toBe(studentsH(shown) - 1);
    });

    it('"Show as a box" for the counters docked from beside the timer brings them back there, never a new row (S46, D-245, review)', () => {
      const withGoal = new Set<BoxKey>([...points, 'lessonGoal']);
      const board = effectiveLayout(null, withGoal);
      const docked = toDock(board, 'counters');
      expect(rowsOf(docked)[0]).toBe('routine:5 core.timer:7');
      const back = fromDock(docked, 'counters');
      expect(layoutIssues(back)).toEqual([]);
      expect(back.rows.map((r) => r.h)).toEqual(board.rows.map((r) => r.h));
      expect(rowsOf(back)).toEqual(rowsOf(board));
      // Without the routine (timer 8 | counters 4): docked, the timer takes the row; shown again, the counters come back at 4.
      const noRoutine = effectiveLayout(null, new Set<BoxKey>([...withGoal].filter((k) => k !== 'routine')));
      expect(rowsOf(noRoutine)[0]).toBe('core.timer:8 counters:4');
      const again = fromDock(toDock(noRoutine, 'counters'), 'counters');
      expect(layoutIssues(again)).toEqual([]);
      expect(again.rows.map((r) => r.h)).toEqual(noRoutine.rows.map((r) => r.h));
      expect(rowsOf(again)).toEqual(rowsOf(noRoutine));
    });

    it('the counters switched on again under focus | goal | Class Points box go beside the timer; the box and the goal stay as they are (S46 review, D-245)', () => {
      const withGoal = new Set<BoxKey>([...points, 'lessonGoal']);
      const noCounters = new Set<BoxKey>([...withGoal].filter((k) => k !== 'counters'));
      // A board saved while the counters were off (nothing stored before), then the counters on again: beside the timer, never
      // by parking the Class Points box or shrinking today's goal; her second row is left as it is.
      const savedOff = effectiveLayout(null, noCounters);
      expect(rowsOf(savedOff)[1]).toBe('focus:5 lessonGoal:4 classPointsBoard:3');
      const back = effectiveLayout(savedOff, withGoal);
      expect(layoutIssues(back)).toEqual([]);
      expect(back.rows.map((r) => r.h)).toEqual(savedOff.rows.map((r) => r.h));
      expect(rowsOf(back).slice(0, 2)).toEqual(['routine:5 core.timer:4 counters:3', 'focus:5 lessonGoal:4 classPointsBoard:3']);
      expect(back.dock).not.toContain('classPointsBoard');
      // The S46 board (routine 5 | timer 4 | counters 3, focus 3 | goal 6 | box 3) saved while the counters were off, then on again.
      const target = effectiveLayout(null, withGoal);
      const s46Off = effectiveLayout(target, noCounters);
      expect(rowsOf(s46Off).slice(0, 2)).toEqual(['routine:5 core.timer:7', 'focus:3 lessonGoal:6 classPointsBoard:3']);
      const again = effectiveLayout(s46Off, withGoal);
      expect(layoutIssues(again)).toEqual([]);
      expect(again).toEqual(target);
    });

    it('the routine shown again beside the timer and the counters keeps the timer at 4, never 3 (S46 review, D-245 afterMinW)', () => {
      const withGoal = new Set<BoxKey>([...points, 'lessonGoal']);
      const noRoutine = new Set<BoxKey>([...withGoal].filter((k) => k !== 'routine'));
      const both = effectiveLayout(null, withGoal);
      const shape = 'routine:5 core.timer:4 counters:3';
      expect(rowsOf(both)[0]).toBe(shape);
      // "Show as a box" after she docked the routine.
      const docked = toDock(both, 'routine');
      expect(rowsOf(docked)[0]).toBe('core.timer:9 counters:3');
      const shown = fromDock(docked, 'routine');
      expect(layoutIssues(shown)).toEqual([]);
      expect(rowsOf(shown)[0]).toBe(shape);
      expect(shown.rows.map((r) => r.h)).toEqual(both.rows.map((r) => r.h));
      // The routines module off and on again over the stored board.
      const off = effectiveLayout(both, noRoutine);
      expect(rowsOf(off)[0]).toBe('core.timer:9 counters:3');
      expect(rowsOf(effectiveLayout(off, withGoal))[0]).toBe(shape);
      // A board stored without the routine (timer 8 | counters 4), the routine on later: the counters give 1, the timer keeps 4.
      const stored = effectiveLayout(null, noRoutine);
      expect(rowsOf(stored)[0]).toBe('core.timer:8 counters:4');
      const later = effectiveLayout(stored, withGoal);
      expect(layoutIssues(later)).toEqual([]);
      expect(rowsOf(later)[0]).toBe(shape);
      expect(later.rows.map((r) => r.h)).toEqual(stored.rows.map((r) => r.h));
    });

    it('the counters added to a teacher\'s row that holds the timer keep the timer at 4: the box going in counts as in the row (S46 review, D-245 afterMinW)', () => {
      const students = { h: 8, boxes: [{ key: 'core.students' as BoxKey, w: 12 }] };
      const dockRow = { h: 1, boxes: [{ key: 'core.dock' as BoxKey, w: 12 }] };
      // She moved the focus into the timer row and docked the counters; "Show as a box" puts them beside the focus.
      const hers: ClassroomLayout = { version: 1, rows: [{ h: 3, boxes: [{ key: 'focus', w: 3 }, { key: 'core.timer', w: 9 }] }, students, dockRow], dock: ['routine', 'counters'] };
      expect(layoutIssues(hers)).toEqual([]);
      const shown = fromDock(hers, 'counters');
      expect(layoutIssues(shown)).toEqual([]);
      expect(rowsOf(shown)[0]).toBe('focus:3 core.timer:4 counters:5');
      // Her timer at 4 beside the focus and the goal, the counters switched on again: no room without taking the timer to 3,
      // so the counters do not go into that row.
      const goalRow: ClassroomLayout = { version: 1, rows: [{ h: 2, boxes: [{ key: 'focus', w: 3 }, { key: 'lessonGoal', w: 5 }, { key: 'core.timer', w: 4 }] }, { ...students, h: 9 }, dockRow], dock: [] };
      expect(layoutIssues(goalRow)).toEqual([]);
      const on = effectiveLayout(goalRow, new Set<BoxKey>(['focus', 'lessonGoal', 'counters']));
      expect(layoutIssues(on)).toEqual([]);
      expect(rowsOf(on)[0]).toBe('focus:3 lessonGoal:5 core.timer:4');
      // The any-row fallback (no partner on the board, no room for a new row) keeps the timer at 4 as well: counters 3, not 4.
      const full: ClassroomLayout = {
        version: 1,
        rows: [
          { h: 2, boxes: [{ key: 'routine', w: 5 }, { key: 'core.timer', w: 7 }] },
          { h: 1, boxes: [{ key: 'assistant', w: 12 }] },
          { h: 1, boxes: [{ key: 'secret', w: 12 }] },
          { h: 1, boxes: [{ key: 'groups', w: 12 }] },
          { h: 6, boxes: [{ key: 'core.students', w: 12 }] },
          dockRow,
        ],
        dock: [],
      };
      expect(layoutIssues(full)).toEqual([]);
      const added = cloneLayout(full);
      expect(addRowBox(added, 'counters')).toBe(true);
      expect(layoutIssues(added)).toEqual([]);
      expect(rowsOf(added)[0]).toBe('routine:5 core.timer:4 counters:3');
    });

    it('"Show as a box" for Today\'s focus on the goal + Class Points board puts it back before the goal: no new row, never the timer row (S46 review, D-245)', () => {
      const withGoal = new Set<BoxKey>([...points, 'lessonGoal']);
      for (const avail of [withGoal, new Set<BoxKey>([...withGoal].filter((k) => k !== 'routine'))]) {
        const board = effectiveLayout(null, avail);
        expect(rowsOf(board)[1]).toBe('focus:3 lessonGoal:6 classPointsBoard:3');
        const docked = toDock(board, 'focus');
        expect(rowsOf(docked)[1]).toBe('lessonGoal:9 classPointsBoard:3');
        const back = fromDock(docked, 'focus');
        expect(layoutIssues(back)).toEqual([]);
        expect(back).toEqual({ ...board, dock: back.dock });
        expect(back.rows.map((r) => r.h)).toEqual(board.rows.map((r) => r.h));
        // The focus module off and on again over the stored board: the same.
        const off = effectiveLayout(board, new Set<BoxKey>([...avail].filter((k) => k !== 'focus')));
        expect(rowsOf(effectiveLayout(off, avail))).toEqual(rowsOf(board));
      }
    });

    it('the Class Points box shown again (or switched on again) never goes into the timer row beside the counters that gave way; the routine on later parks nothing (S46 review, D-245)', () => {
      const withGoal = new Set<BoxKey>([...points, 'lessonGoal']);
      const noRoutine = new Set<BoxKey>([...withGoal].filter((k) => k !== 'routine'));
      const noGoal = (s: ReadonlySet<BoxKey>) => new Set<BoxKey>([...s].filter((k) => k !== 'lessonGoal'));
      const noPoints = (s: ReadonlySet<BoxKey>) => new Set<BoxKey>([...s].filter((k) => k !== 'classPoints' && k !== 'classPointsBoard'));
      // The routine off: timer 8 | counters 4, then the goal off.
      const goalOff = effectiveLayout(effectiveLayout(null, noRoutine), noGoal(noRoutine));
      expect(rowsOf(goalOff).slice(0, 2)).toEqual(['core.timer:8 counters:4', 'focus:9 classPointsBoard:3']);
      // "Show as a box" after she took the box off.
      const shown = fromDock(toDock(goalOff, 'classPointsBoard'), 'classPointsBoard');
      expect(layoutIssues(shown)).toEqual([]);
      expect(rowsOf(shown)).toEqual(rowsOf(goalOff));
      // Class Points off and on again over the stored board.
      const again = effectiveLayout(effectiveLayout(goalOff, noPoints(noGoal(noRoutine))), noGoal(noRoutine));
      expect(rowsOf(again)).toEqual(rowsOf(goalOff));
      // The routine on again: the box stays on the board.
      for (const l of [shown, again]) {
        const routineOn = effectiveLayout(l, noGoal(withGoal));
        expect(layoutIssues(routineOn)).toEqual([]);
        expect(rowsOf(routineOn).slice(0, 2)).toEqual(['routine:5 core.timer:4 counters:3', 'focus:9 classPointsBoard:3']);
        expect(routineOn.dock).not.toContain('classPointsBoard');
      }
      // The routine docked by the teacher (timer 9 | counters 3), the goal off, the box taken off and shown again: beside the focus.
      const routineDocked = effectiveLayout(toDock(effectiveLayout(null, withGoal), 'routine'), noGoal(withGoal));
      expect(rowsOf(routineDocked).slice(0, 2)).toEqual(['core.timer:9 counters:3', 'focus:9 classPointsBoard:3']);
      expect(rowsOf(fromDock(toDock(routineDocked, 'classPointsBoard'), 'classPointsBoard'))).toEqual(rowsOf(routineDocked));
    });

    it('the counters come back between the focus and the Class Points box, as on a fresh board (S46 review, D-234 / D-245 order)', () => {
      const fresh = effectiveLayout(null, points);
      const target = 'focus:3 counters:6 classPointsBoard:3';
      expect(rowsOf(fresh)[1]).toBe(target);
      const off = effectiveLayout(fresh, new Set<BoxKey>([...points].filter((k) => k !== 'counters')));
      expect(rowsOf(off)[1]).toBe('focus:9 classPointsBoard:3');
      expect(effectiveLayout(off, points)).toEqual(fresh);
      const docked = toDock(fresh, 'counters');
      expect(rowsOf(fromDock(docked, 'counters'))).toEqual(rowsOf(fresh));
    });

    it('ROW_SHAPES are valid rows (12 columns, minimum widths) and the catalogue names its candidates in order', () => {
      for (const shape of ROW_SHAPES) {
        const entries = Object.entries(shape) as [BoxKey, number][];
        expect(entries.reduce((a, [, w]) => a + w, 0)).toBe(12);
        for (const [k, w] of entries) expect(w).toBeGreaterThanOrEqual(BOX_CATALOGUE[k].minW);
      }
      expect(BOX_CATALOGUE.classPointsBoard.nextTo?.map((n) => n.key)).toEqual(['lessonGoal', 'counters', 'focus']);
      expect(BOX_CATALOGUE.counters.movesTo).toEqual({ after: 'core.timer', afterMinW: 4 });
    });

    it('a timer row the teacher resized: the counters come in at 3 and the timer keeps 4, never 3 (S46, D-245, review)', () => {
      const withGoal = new Set<BoxKey>([...points, 'lessonGoal']);
      for (const [routine, timer] of [[6, 6], [7, 5], [5, 7]] as const) {
        for (const second of [DEFAULT_LAYOUT.rows[1]!.boxes, [{ key: 'focus' as const, w: 6 }, { key: 'counters' as const, w: 6 }]]) {
          const mine = cloneLayout(DEFAULT_LAYOUT);
          mine.rows[0]!.boxes = [{ key: 'routine', w: routine }, { key: 'core.timer', w: timer }];
          mine.rows[1]!.boxes = second.map((b) => ({ ...b }));
          expect(layoutIssues(mine)).toEqual([]);
          const board = effectiveLayout(mine, withGoal);
          expect(layoutIssues(board)).toEqual([]);
          expect(board.rows.map((r) => r.h)).toEqual(mine.rows.map((r) => r.h));
          expect(rowsOf(board)[0]).toBe('routine:5 core.timer:4 counters:3');
          expect(findBox(board, 'classPointsBoard')?.row).toBe(1);
          expect(findBox(board, 'lessonGoal')?.row).toBe(1);
        }
      }
      // Her timer already at 3 (routine 9 | timer 3): the board keeps her width and does not take more from it.
      const narrow = cloneLayout(DEFAULT_LAYOUT);
      narrow.rows[0]!.boxes = [{ key: 'routine', w: 9 }, { key: 'core.timer', w: 3 }];
      const board = effectiveLayout(narrow, withGoal);
      expect(layoutIssues(board)).toEqual([]);
      expect(board.rows[0]!.boxes.find((b) => b.key === 'core.timer')?.w).toBe(3);
      expect(findBox(board, 'counters')?.row).toBe(0);
    });

    it("without the counters in a row the box goes beside the focus; a teacher's own widths are kept", () => {
      const noCounters = toDock(effectiveLayout(null, new Set<BoxKey>(base)), 'counters');
      const board = effectiveLayout(noCounters, points);
      expect(layoutIssues(board)).toEqual([]);
      const row = board.rows.find((r) => r.boxes.some((b) => b.key === 'focus'))!;
      expect(row.boxes.map((b) => b.key)).toEqual(['focus', 'classPointsBoard']);
      expect(board.rows.map((r) => r.h)).toEqual(DEFAULT_LAYOUT.rows.map((r) => r.h));
      // Her own widths (focus 6, counters 6): not forced to 3 / 6 / 3; the box fits by shrinking the widest, minimums kept.
      const mine = cloneLayout(DEFAULT_LAYOUT);
      mine.rows[1]!.boxes = [{ key: 'focus', w: 6 }, { key: 'counters', w: 6 }];
      const shown = effectiveLayout(mine, points);
      expect(layoutIssues(shown)).toEqual([]);
      const ws = Object.fromEntries(shown.rows[1]!.boxes.map((b) => [b.key, b.w]));
      expect(ws.classPointsBoard).toBe(3);
      expect(ws.focus! >= 3 && ws.counters! >= 4).toBe(true);
      expect(ws).not.toEqual({ focus: 3, counters: 6, classPointsBoard: 3 });
    });

    it('a box she took off the board is remembered while Class Points is off in a class (save for the class and for all classes)', () => {
      const removed = toDock(effectiveLayout(null, points), 'classPointsBoard');
      const off = new Set<BoxKey>(base);
      const shownOff = effectiveLayout(removed, off);
      expect(shownOff.dock).not.toContain('classPointsBoard');
      const edited = toDock(shownOff, 'counters');
      const stored = storableLayout(edited, removed, shownOff, off, new Set<BoxKey>(['counters']));
      expect(stored.dock).toContain('classPointsBoard');
      expect(layoutIssues(stored)).toEqual([]);
      // Switched on again later: still off the board.
      expect(findBox(effectiveLayout(stored, points), 'classPointsBoard')).toBeNull();
    });

    it('a layout stored before S45 with the strip in a row keeps the box in its place and gets the give button in the dock', () => {
      const old = cloneLayout(DEFAULT_LAYOUT);
      old.rows[1]!.boxes = [{ key: 'focus', w: 4 }, { key: 'counters', w: 4 }, { key: 'classPoints', w: 4 }];
      old.dock = old.dock.filter((k) => k !== 'achievements');
      expect(layoutIssues(old)).toEqual([]); // still a valid stored layout: nothing falls back to the default board
      expect(migrateLayout(old)).not.toBe(old);
      const board = effectiveLayout(old, points);
      expect(layoutIssues(board)).toEqual([]);
      expect(board.rows[1]!.boxes).toEqual([{ key: 'focus', w: 4 }, { key: 'counters', w: 4 }, { key: 'classPointsBoard', w: 4 }]);
      expect(board.dock.filter((k) => k === 'classPoints')).toHaveLength(1);
      expect(findBox(board, 'classPoints')).toBeNull();
      // Saving an unrelated edit stores today's shape, and reading that again changes nothing more.
      const edited = toDock(board, 'counters');
      const stored = storableLayout(edited, old, board, points, new Set<BoxKey>(['counters']));
      expect(placedKeys(stored)).toContain('classPointsBoard');
      expect(migrateLayout(stored)).toBe(stored);
      expect(effectiveLayout(stored, points)).toEqual(stored);
    });

    it('an old layout that had the strip in a row and Class Points now off drops both; one saved since S45 is left alone', () => {
      const old = cloneLayout(DEFAULT_LAYOUT);
      old.rows[1]!.boxes = [{ key: 'focus', w: 4 }, { key: 'counters', w: 4 }, { key: 'classPoints', w: 4 }];
      const off = effectiveLayout(old, new Set<BoxKey>(DEFAULT_MODULE_BOXES));
      expect(placedKeys(off)).not.toContain('classPoints');
      expect(placedKeys(off)).not.toContain('classPointsBoard');
      expect(off.rows[1]!.boxes.map((b) => b.w).reduce((a, b) => a + b, 0)).toBe(12);
      // Since S45 a teacher may show the give screen itself as a box: with the box key present that is her choice, not an old strip.
      const mine = fromDock(toDock(effectiveLayout(null, points), 'classPointsBoard'), 'classPoints');
      expect(findBox(mine, 'classPoints')).not.toBeNull();
      expect(migrateLayout(mine)).toBe(mine);
      // Not a layout at all: returned as it is (the caller's validation refuses it).
      const junk = { version: 1, rows: [], dock: [] };
      expect(migrateLayout(junk)).toBe(junk);
    });

    it('the parked box can be shown as a box and taken off again, and is never moved among the dock buttons', () => {
      const board = toDock(effectiveLayout(null, points), 'classPointsBoard');
      const shown = fromDock(board, 'classPointsBoard');
      expect(layoutIssues(shown)).toEqual([]);
      expect(findBox(shown, 'classPointsBoard')).not.toBeNull();
      const back = toDock(shown, 'classPointsBoard');
      expect(back.dock).toContain('classPointsBoard');
      expect(findBox(back, 'classPointsBoard')).toBeNull();
      expect(moveInDock(board, 'classPointsBoard', -1)).toBe(board);
      // A button next to the parked box steps over it (or stays, at the end): the parked box is no button.
      const withParkedInside: ClassroomLayout = { ...cloneLayout(board), dock: ['attendance', 'classPointsBoard', 'groups'] };
      expect(moveInDock(withParkedInside, 'groups', -1).dock).toEqual(['groups', 'classPointsBoard', 'attendance']);
      const parkedLast: ClassroomLayout = { ...cloneLayout(board), dock: ['attendance', 'groups', 'classPointsBoard'] };
      expect(moveInDock(parkedLast, 'groups', 1)).toBe(parkedLast);
    });
  });

  it('dock: a panel goes to the dock and comes back as a box; the dock order can change', () => {
    const docked = toDock(DEFAULT_LAYOUT, 'counters');
    expect(docked.rows[1]!.boxes).toEqual([{ key: 'focus', w: 12 }]);
    expect(docked.dock.at(-1)).toBe('counters');
    const back = fromDock(docked, 'counters');
    expect(back.rows[1]!.boxes.map((b) => b.key)).toEqual(['focus', 'counters']);
    const groups = fromDock(DEFAULT_LAYOUT, 'groups');
    expect(layoutIssues(groups)).toEqual([]);
    expect(findBox(groups, 'groups')).not.toBeNull();
    expect(groups.dock).not.toContain('groups');
    expect(moveInDock(DEFAULT_LAYOUT, 'assistant', -1).dock.slice(0, 2)).toEqual(['assistant', 'attendance']);
  });
});
