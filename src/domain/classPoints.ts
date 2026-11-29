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
 *    removes the rows of its batch (not a privilege already done, not a row the teacher took away),
 *    then runs the rule again so a child who is still past the step keeps it, quietly.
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

/** One step of the clamped total: the floor at 0 (decision 6). Also for the client's optimistic patch. */
export const applyPoints = (total: number, value: number): number => Math.max(0, total + value);

/**
 * The `afterSeq` that bounds a child's live window: the highest `afterSeq` among the child's resets
 * that were not undone, or -Infinity when there is none (every event counts).
 */
export function resetBoundary(resets: readonly Pick<PointReset, 'afterSeq' | 'undone'>[]): number {
  let boundary = Number.NEGATIVE_INFINITY;
  for (const r of resets) if (!r.undone && r.afterSeq > boundary) boundary = r.afterSeq;
  return boundary;
}

/** `seq` order; equal `seq` (should not happen) falls back to value so the result stays deterministic. */
const bySeq = (a: Pick<PointEvent, 'seq' | 'value'>, b: Pick<PointEvent, 'seq' | 'value'>) =>
  a.seq - b.seq || a.value - b.value;

/** The live events of one child: not voided, `seq` above the latest standing reset, in `seq` order. */
export function liveEvents<E extends Pick<PointEvent, 'seq' | 'value' | 'voided'>>(
  events: readonly E[],
  resets: readonly Pick<PointReset, 'afterSeq' | 'undone'>[] = [],
): E[] {
  const boundary = resetBoundary(resets);
  return events.filter((e) => !e.voided && e.seq > boundary).sort(bySeq);
}

/**
 * The running total after each live event of ONE child, in `seq` order (the clamp makes it a running
 * sum, not a plain SUM). `events` and `resets` may be the class's whole lists: rows of other
 * students are ignored only when `studentId` is given; otherwise pass one child's rows.
 */
export function runningTotals(
  events: readonly PointEvent[],
  resets: readonly PointReset[] = [],
  studentId?: string,
): { seq: number; value: number; total: number }[] {
  const mine = studentId === undefined ? events : events.filter((e) => e.studentId === studentId);
  const myResets = studentId === undefined ? resets : resets.filter((r) => r.studentId === studentId);
  let total = 0;
  return liveEvents(mine, myResets).map((e) => {
    total = applyPoints(total, e.value);
    return { seq: e.seq, value: e.value, total };
  });
}

/** One child's total (0 when nothing is live). Pass only that child's events and resets. */
export function clampedTotal(events: readonly PointEvent[], resets: readonly PointReset[] = []): number {
  let total = 0;
  for (const e of liveEvents(events, resets)) total = applyPoints(total, e.value);
  return total;
}

/**
 * Every child's total in one pass over the class's ledger. A child with no live event is absent from
 * the map unless listed in `studentIds` (then 0): list the class's children to get a total for all.
 */
export function classTotals(
  events: readonly PointEvent[],
  resets: readonly PointReset[] = [],
  studentIds: readonly string[] = [],
): Map<string, number> {
  const eventsBy = new Map<string, PointEvent[]>();
  for (const e of events) {
    const list = eventsBy.get(e.studentId);
    if (list) list.push(e);
    else eventsBy.set(e.studentId, [e]);
  }
  const resetsBy = new Map<string, PointReset[]>();
  for (const r of resets) {
    const list = resetsBy.get(r.studentId);
    if (list) list.push(r);
    else resetsBy.set(r.studentId, [r]);
  }
  const totals = new Map<string, number>();
  for (const id of studentIds) totals.set(id, 0);
  for (const [id, list] of eventsBy) totals.set(id, clampedTotal(list, resetsBy.get(id) ?? []));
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
  /** A privilege the teacher has ticked done: Undo leaves it (plan section 1, "Choices this plan makes"). */
  done?: boolean;
  /** The teacher took it away by hand: Undo leaves that decision alone. */
  takenAway?: boolean;
}

/** A row the rule wants written. `batchId` null = quiet (no celebration). */
export interface ReachedInsert {
  studentId: string;
  stepId: string;
  batchId: string | null;
}

/** The live steps in ladder order (threshold ascending). */
export const liveSteps = <S extends LadderStep>(steps: readonly S[]): S[] =>
  steps.filter((s) => !s.archived).sort((a, b) => a.threshold - b.threshold || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/**
 * Can a step with this threshold be added or moved there? A whole number from 1 up, and no other live
 * step (except `ignoreStepId`, the one being edited) has it (one step per threshold).
 */
export function thresholdAvailable(steps: readonly LadderStep[], threshold: number, ignoreStepId?: string): boolean {
  if (!Number.isInteger(threshold) || threshold < 1) return false;
  return !steps.some((s) => !s.archived && s.id !== ignoreStepId && s.threshold === threshold);
}

/** The first live step above the total: "what is next" on the card and the student page (undefined = top of the ladder). */
export function nextStep<S extends LadderStep>(steps: readonly S[], total: number): S | undefined {
  return liveSteps(steps).find((s) => s.threshold > total);
}

/**
 * THE step rule: for every child in `totals`, each live step with `threshold <= total` and no row yet
 * (a row taken away still counts as a row) becomes a row carrying `batchId`. Pure: it returns the rows
 * to insert, in student then ladder order; running it again with the rows added returns [].
 */
export function reachSteps(
  steps: readonly LadderStep[],
  totals: ReadonlyMap<string, number>,
  reached: readonly Pick<ReachedRow, 'studentId' | 'stepId'>[],
  batchId: string | null = null,
): ReachedInsert[] {
  const have = new Set(reached.map((r) => `${r.studentId}\u0000${r.stepId}`));
  const ladder = liveSteps(steps);
  const out: ReachedInsert[] = [];
  for (const [studentId, total] of [...totals].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    for (const s of ladder) {
      if (s.threshold > total) break;
      if (!have.has(`${studentId}\u0000${s.id}`)) out.push({ studentId, stepId: s.id, batchId });
    }
  }
  return out;
}

/**
 * After a give: the rows it reaches, carrying its batch id (celebrated). `value` is the rule's value:
 * a minus can never reach a step, so a negative give returns []. `totalsAfter` holds the totals of
 * the children the give went to, computed with the give in the ledger.
 */
export function reachedByGive(
  steps: readonly LadderStep[],
  totalsAfter: ReadonlyMap<string, number>,
  reached: readonly Pick<ReachedRow, 'studentId' | 'stepId'>[],
  batchId: string,
  value: number,
): ReachedInsert[] {
  if (value <= 0) return [];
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
  /** Rows to delete: those of the batch, except a privilege already done or a reward taken away. */
  remove: ReachedRow[];
  /** Rows to write quietly afterwards: a child still past a removed step keeps it. */
  add: ReachedInsert[];
}

/**
 * The give screen's Undo, reached part. `totalsAfterUndo` are the totals with the batch's events
 * voided, for the children the batch went to (voiding a plus lowers a total; it never lifts one).
 * Removes the batch's rows, then runs the rule again (quietly) so a child still past a removed step
 * keeps it. Rows of other batches and quiet rows are never touched; a later void in the teacher
 * area calls neither this nor anything that removes a row (decision 10).
 */
export function undoReached(
  steps: readonly LadderStep[],
  totalsAfterUndo: ReadonlyMap<string, number>,
  reached: readonly ReachedRow[],
  batchId: string,
): UndoReachedPlan {
  const remove = reached.filter((r) => r.batchId === batchId && !r.done && !r.takenAway);
  const gone = new Set(remove.map((r) => `${r.studentId}\u0000${r.stepId}`));
  const remaining = reached.filter((r) => !gone.has(`${r.studentId}\u0000${r.stepId}`));
  return { remove, add: reachedQuietly(steps, totalsAfterUndo, remaining) };
}
