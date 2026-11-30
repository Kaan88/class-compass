/**
 * Class Points rules (docs/design/2026-11-30-class-points-plan.md sections 1 and 3; CPT-*). Pure
 * functions, no I/O: the server (S38a/S38b) and the client's optimistic patch call the same code.
 *
 * Two parts:
 *
 * 1. The clamped total (decision 6). A child's total is computed, never stored: the child's live (not
 *    voided) events with `seq` above the `afterSeq` of their latest reset that was not undone, in `seq`
 *    order, each step clamped at 0: `total = max(0, total + value)`. It depends only on WHICH events
 *    are live (and which resets stand), never on the order voids or undos came in.
 *
 * 2. The reward step rule (decisions 7, 8, 10, 21). Reached once ever: a (student, step) pair has at
 *    most one row, forever. One rule, run after every write that can lift a total or change the ladder:
 *    every live step whose threshold is at or below the child's total and for which the child has no
 *    row gets a row. A give that lifts the total writes it with the give's batch id (celebrated);
 *    anything else (a void of a minus, a reset undone, a step added or lowered) writes it quiet
 *    (`batchId: null`). A minus can never reach a step. Voids, resets and minus points never remove a
 *    row (decision 10); the take-away by hand is a separate act of the teacher. The give screen's undo
 *    clears the batch id of its rows where a replay without the give would still have reached the step
 *    (they stay, quietly) and deletes the others (see Choices, the peak rule).
 *
 * Choices (made by the worker, to go into the plan and DECISIONS when the stages record them):
 *  - A step that is archived is not live: nobody reaches it any more; its existing rows stay. A step
 *    with a threshold below 1 (or not a whole finite number) is not live either.
 *  - Events with an equal `seq` (the schema forbids it) are ordered by value, minus first, so the
 *    result never depends on the order the rows were read in.
 *  - Undo and the peak rule: Undo keeps a row of its batch (batch id cleared, every other column
 *    untouched: privilege state and date, reached_at, seen_at, snapshots, taken_*) when, replaying the
 *    child's history without the batch, the child would still have reached the step: the HIGHEST running
 *    total across the whole history (every reset segment, voided events left out) is at or above the
 *    threshold. Judging by the current total instead would let a later minus take back a step a later
 *    give had earned (decision 10). A child whose peak is below the threshold loses the row, whether it
 *    was taken away or not (otherwise the step could never be earned legitimately later). A privilege
 *    already ticked done is the one exception: it stays whatever the total. A child missing from the
 *    peaks (left the class meanwhile) keeps the row: deleting is destructive.
 *  - A reset row with a NaN `afterSeq` is invalid data: `resetBoundary` and `peakTotal` throw a
 *    RangeError (the column is an integer, not null, so it cannot happen in practice).
 *
 * The client's optimistic patch folds `applyPoints` over its pending gives in tap order, starting from
 * the total the server last sent. It must NEVER call `clampedTotal` with placeholder `seq` values: ties
 * sort minus first, so +3 then -3 from 0 would show 3 while the server (which numbers them in order)
 * says 0.
 *
 * Non-finite numbers fail closed: a NaN or infinite value changes no total, a non-finite total reaches
 * no step, a non-finite threshold is no step.
 */

/** One entry of the ledger, as far as the total is concerned (`voided` = the void columns are set). */
export interface PointEvent {
  /** The counter of the class+subject; the order of the ledger. Unique per context. */
  seq: number;
  studentId: string;
  /** Signed rule value at the time of the give: -10..10, never 0. */
  value: number;
  voided: boolean;
}

/** A reset row; `afterSeq` is the highest `seq` that existed when it was made. */
export interface PointReset {
  studentId: string;
  afterSeq: number;
  /** `undone_at` is set: the row no longer counts. */
  undone: boolean;
}

/**
 * One step of the clamped total: the floor at 0 (decision 6). Also for the client's optimistic patch
 * (fold it over pending gives in tap order from the server's total). A non-finite value changes nothing.
 */
export const applyPoints = (total: number, value: number): number => {
  const base = Number.isFinite(total) && total > 0 ? total : 0;
  return Number.isFinite(value) ? Math.max(0, base + value) : base;
};

/**
 * The `afterSeq` that bounds a child's live window: the highest `afterSeq` among the resets that were
 * not undone, or -Infinity when there is none (every event counts). Pass ONE child's resets.
 */
export function resetBoundary(resets: readonly Pick<PointReset, 'afterSeq' | 'undone'>[]): number {
  let boundary = Number.NEGATIVE_INFINITY;
  for (const r of resets) {
    if (Number.isNaN(r.afterSeq)) throw new RangeError('class points: a reset has a NaN afterSeq');
    if (!r.undone && r.afterSeq > boundary) boundary = r.afterSeq;
  }
  return boundary;
}

/** `seq` order; equal `seq` (should not happen) falls back to value so the result stays deterministic. */
const bySeq = (a: Pick<PointEvent, 'seq' | 'value'>, b: Pick<PointEvent, 'seq' | 'value'>) =>
  a.seq - b.seq || a.value - b.value;

/**
 * The live events of ONE child: not voided, `seq` above the child's latest standing reset, in `seq`
 * order. Both lists may be the class's whole ledger: they are filtered on `studentId` here, so another
 * child's reset can never count.
 */
export function liveEvents(
  events: readonly PointEvent[],
  resets: readonly PointReset[],
  studentId: string,
): PointEvent[] {
  const boundary = resetBoundary(resets.filter((r) => r.studentId === studentId));
  return events.filter((e) => e.studentId === studentId && !e.voided && e.seq > boundary).sort(bySeq);
}

/**
 * The running total after each live event of one child, in `seq` order (the clamp makes it a running
 * sum, not a plain SUM). Class-wide lists are fine; they are filtered on `studentId`.
 */
export function runningTotals(
  events: readonly PointEvent[],
  resets: readonly PointReset[],
  studentId: string,
): { seq: number; value: number; total: number }[] {
  let total = 0;
  return liveEvents(events, resets, studentId).map((e) => {
    total = applyPoints(total, e.value);
    return { seq: e.seq, value: e.value, total };
  });
}

/** One child's total (0 when nothing is live). Class-wide lists are fine; they are filtered on `studentId`. */
export function clampedTotal(events: readonly PointEvent[], resets: readonly PointReset[], studentId: string): number {
  let total = 0;
  for (const e of liveEvents(events, resets, studentId)) total = applyPoints(total, e.value);
  return total;
}

/**
 * The HIGHEST running total of one child over the whole history: live events in `seq` order, the total
 * restarting from 0 each time the walk passes a standing reset (a step reached before a reset stays,
 * decision 7, so every segment counts). It answers "would a replay of this history have reached a step
 * of this height?" and is what Undo needs (see `undoReached`). 0 when nothing is live. Class-wide lists
 * are fine; they are filtered on `studentId`.
 */
export function peakTotal(events: readonly PointEvent[], resets: readonly PointReset[], studentId: string): number {
  const marks: number[] = [];
  for (const r of resets) {
    if (Number.isNaN(r.afterSeq)) throw new RangeError('class points: a reset has a NaN afterSeq');
    if (r.studentId === studentId && !r.undone) marks.push(r.afterSeq);
  }
  marks.sort((a, b) => a - b);
  let total = 0;
  let peak = 0;
  let m = 0;
  for (const e of events.filter((x) => x.studentId === studentId && !x.voided).sort(bySeq)) {
    while (m < marks.length && marks[m]! < e.seq) {
      total = 0;
      m += 1;
    }
    total = applyPoints(total, e.value);
    if (total > peak) peak = total;
  }
  return peak;
}

/** Group a class's rows by student. */
function groupByStudent<T extends { studentId: string }>(rows: readonly T[]): Map<string, T[]> {
  const by = new Map<string, T[]>();
  for (const r of rows) {
    const list = by.get(r.studentId);
    if (list) list.push(r);
    else by.set(r.studentId, [r]);
  }
  return by;
}

/** `peakTotal` for every child in one pass (the same `studentIds` rule as `classTotals`). */
export function classPeaks(
  events: readonly PointEvent[],
  resets: readonly PointReset[] = [],
  studentIds?: readonly string[],
): Map<string, number> {
  const eventsBy = groupByStudent(events);
  const resetsBy = groupByStudent(resets);
  const peaks = new Map<string, number>();
  for (const id of studentIds ?? eventsBy.keys()) peaks.set(id, peakTotal(eventsBy.get(id) ?? [], resetsBy.get(id) ?? [], id));
  return peaks;
}

/**
 * Every child's total in one pass over the class's ledger. With `studentIds` (the children in the class
 * today) the map holds exactly those ids, 0 for a child with nothing live, and a child who left is not
 * in it; without it the map holds every student that has an event.
 */
export function classTotals(
  events: readonly PointEvent[],
  resets: readonly PointReset[] = [],
  studentIds?: readonly string[],
): Map<string, number> {
  const eventsBy = groupByStudent(events);
  const resetsBy = groupByStudent(resets);
  const totals = new Map<string, number>();
  const ids = studentIds ?? [...eventsBy.keys()];
  for (const id of ids) totals.set(id, clampedTotal(eventsBy.get(id) ?? [], resetsBy.get(id) ?? [], id));
  return totals;
}

// ---------------------------------------------------------------------------------------------
// Reward steps
// ---------------------------------------------------------------------------------------------

/** A rung of the ladder. `archived` steps are not live: nobody reaches them any more. */
export interface LadderStep {
  id: string;
  threshold: number;
  archived?: boolean;
}

/**
 * A `class_point_reached` row as far as the rule is concerned. A row exists once the child reached the
 * step, whether or not the teacher took the reward away since (`takenAway`), so it is never re-earned.
 */
export interface ReachedRow {
  studentId: string;
  stepId: string;
  /** The give that reached it; null when it was reached quietly. */
  batchId: string | null;
  /** A privilege the teacher has ticked done: Undo leaves it whatever the total. */
  done?: boolean;
  /** The teacher took it away by hand (informational here; Undo treats it like any other row). */
  takenAway?: boolean;
  /**
   * The step's threshold when the child reached it (the row's own snapshot). Undo judges against THIS, not today's
   * threshold: a step raised or lowered since must not delete a reward that was legitimately earned (Astra review
   * 2026-11-30). Absent = the live ladder's threshold.
   */
  thresholdSnapshot?: number;
}

/** A row the rule wants written. `batchId` null = quiet (no celebration). */
export interface ReachedInsert {
  studentId: string;
  stepId: string;
  batchId: string | null;
}

/** Can a threshold be reached at all: a whole number from 1 up. */
const validThreshold = (n: number) => Number.isInteger(n) && n >= 1;

/** The live steps in ladder order (threshold ascending): not archived, a whole threshold from 1 up. */
export const liveSteps = <S extends LadderStep>(steps: readonly S[]): S[] =>
  steps
    .filter((s) => !s.archived && validThreshold(s.threshold))
    .sort((a, b) => a.threshold - b.threshold || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/**
 * Can a step with this threshold be added or moved there? A whole number from 1 up, and no other live
 * step (except `ignoreStepId`, the one being edited) has it (one step per threshold).
 */
export function thresholdAvailable(steps: readonly LadderStep[], threshold: number, ignoreStepId?: string): boolean {
  if (!validThreshold(threshold)) return false;
  return !steps.some((s) => !s.archived && s.id !== ignoreStepId && s.threshold === threshold);
}

/**
 * "What is next" on the card and the student page: the first live step above the total that the child
 * has no row for (`reachedStepIds`: the child's rows, taken away or not). After a reset a step already
 * reached is never next, because it cannot be earned again. undefined = nothing left to earn.
 */
export function nextStep<S extends LadderStep>(
  steps: readonly S[],
  total: number,
  reachedStepIds: Iterable<string>,
): S | undefined {
  const have = new Set(reachedStepIds);
  return liveSteps(steps).find((s) => s.threshold > total && !have.has(s.id));
}

const keyOf = (studentId: string, stepId: string) => `${studentId}\u0000${stepId}`;

/**
 * THE step rule: for every child in `totals`, each live step with `threshold <= total` and no row yet
 * (a row taken away still counts as a row) becomes a row carrying `batchId`. Pure: it returns the rows
 * to insert, in student then ladder order; running it again with the rows added returns []. Pass the
 * totals of the children in the class today only (classTotals with `studentIds`). A non-finite total
 * reaches nothing.
 */
export function reachSteps(
  steps: readonly LadderStep[],
  totals: ReadonlyMap<string, number>,
  reached: readonly Pick<ReachedRow, 'studentId' | 'stepId'>[],
  batchId: string | null = null,
): ReachedInsert[] {
  const have = new Set(reached.map((r) => keyOf(r.studentId, r.stepId)));
  const ladder = liveSteps(steps);
  const out: ReachedInsert[] = [];
  for (const [studentId, total] of [...totals].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    if (!Number.isFinite(total)) continue;
    for (const s of ladder) {
      if (!(s.threshold <= total)) break; // fails closed for NaN
      if (!have.has(keyOf(studentId, s.id))) out.push({ studentId, stepId: s.id, batchId });
    }
  }
  return out;
}

/**
 * After a give: the rows it reaches, carrying its batch id (celebrated). `value` is the rule's value:
 * a minus can never reach a step, so a negative (or non-finite) give returns []. `totalsAfter` holds the
 * totals of the children the give went to, computed with the give in the ledger.
 */
export function reachedByGive(
  steps: readonly LadderStep[],
  totalsAfter: ReadonlyMap<string, number>,
  reached: readonly Pick<ReachedRow, 'studentId' | 'stepId'>[],
  batchId: string,
  value: number,
): ReachedInsert[] {
  if (!(value > 0)) return [];
  return reachSteps(steps, totalsAfter, reached, batchId);
}

/**
 * After anything that is not a give (a void, a reset undone, a step added or lowered): the quiet rows
 * (`batchId: null`). A privilege step still goes on the owed list; nothing is celebrated.
 */
export const reachedQuietly = (
  steps: readonly LadderStep[],
  totals: ReadonlyMap<string, number>,
  reached: readonly Pick<ReachedRow, 'studentId' | 'stepId'>[],
): ReachedInsert[] => reachSteps(steps, totals, reached, null);

/** How many children would reach a step at once with this ladder: the number the steps editor shows before it saves. */
export const childrenReachingAtOnce = (
  stepsAfterChange: readonly LadderStep[],
  totals: ReadonlyMap<string, number>,
  reached: readonly Pick<ReachedRow, 'studentId' | 'stepId'>[],
): number => new Set(reachedQuietly(stepsAfterChange, totals, reached).map((r) => r.studentId)).size;

/** What the give screen's Undo does to the reached rows (plan section 3). */
export interface UndoReachedPlan {
  /** Rows to delete: the batch's rows whose child would not have reached the step without the batch (except a privilege done). */
  remove: ReachedRow[];
  /** Rows to keep but set `batch_id` to null (nothing else changes): the child would still have reached the step. */
  unbatch: ReachedRow[];
  /** Rows to write quietly: only when the undone batch was a minus and its undo lifted a total past a step. */
  add: ReachedInsert[];
}

/**
 * The give screen's Undo, reached part. Call it with the ledger as it is AFTER the batch's events were
 * voided: `totalsAfterUndo` is `classTotals(...)` and `peaksAfterUndo` is `classPeaks(...)` over it
 * (children in the class today). For each row of the batch:
 * - a privilege already done stays (batch id cleared);
 * - otherwise it stays (batch id cleared, all state untouched) when the child's peak without the batch
 *   is at or above the threshold the row was reached at (`thresholdSnapshot`; the live step's only when the row has none), that is, a replay of the history without the batch would have
 *   reached the step anyway; a later minus or a reset in between does not change that (decision 10);
 * - it is deleted when the peak is below the threshold, taken away or not;
 * - a child with no entry in `peaksAfterUndo` (left the class) keeps the row: removal is destructive.
 * Rows of other batches and quiet rows are never touched. A later void in the teacher area calls none
 * of this (decision 10).
 */
export function undoReached(
  steps: readonly LadderStep[],
  totalsAfterUndo: ReadonlyMap<string, number>,
  peaksAfterUndo: ReadonlyMap<string, number>,
  reached: readonly ReachedRow[],
  batchId: string,
): UndoReachedPlan {
  const thresholds = new Map(steps.map((s) => [s.id, s.threshold]));
  const remove: ReachedRow[] = [];
  const unbatch: ReachedRow[] = [];
  for (const r of reached) {
    if (r.batchId !== batchId) continue;
    const threshold = r.thresholdSnapshot ?? thresholds.get(r.stepId);
    const peak = peaksAfterUndo.get(r.studentId);
    const keep = r.done || peak === undefined || (threshold !== undefined && Number.isFinite(peak) && threshold <= peak);
    if (keep) unbatch.push(r);
    else remove.push(r);
  }
  const gone = new Set(remove.map((r) => keyOf(r.studentId, r.stepId)));
  const remaining = reached.filter((r) => !gone.has(keyOf(r.studentId, r.stepId)));
  return { remove, unbatch, add: reachedQuietly(steps, totalsAfterUndo, remaining) };
}
