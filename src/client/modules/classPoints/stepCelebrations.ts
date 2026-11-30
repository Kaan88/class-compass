/**
 * The queue of steps this board celebrates (S38b, D-221, D-224). A step reached is celebrated once per
 * tab: the giving tab at the tap (it predicts the step from the lesson state, before the server answers) and
 * every other tab with this lesson's board open when the poll brings the cue. A played key
 * (`batchId:studentId:stepId`) is remembered in `sessionStorage` (which belongs to the tab), so the poll that
 * brings the same cue later, or a reload, plays nothing, and a board opened later in the lesson stays quiet (a
 * cue older than `REACHED_CUE_FRESH_MS` when this device got it is only marked as played). A step this tab
 * predicted for a child a moment ago is not celebrated again when another device's give brings the same
 * child and step (two devices tapping at once reach it once). The steps one give reached are shown together,
 * as one card (`useCelebration` returns the whole batch); a give Undone before it was shown is dropped.
 *
 * This is the recorded exception to "a cue plays only in the action's path, never from polled state"
 * (CONVENTIONS "Sound and celebrations", D-110, D-175): limited to a step reached by a give of the
 * running lesson, with the age gate above.
 */
import { useSyncExternalStore } from 'react';
import { REACHED_CUE_FRESH_MS } from '../../../shared/classPoints.ts';
import type { ReachedCue } from '../../../shared/contracts/classPointsSteps.ts';

/** `auto`: it came from the poll (another device gave), so the card closes by itself; the giving tab's card waits for OK. */
export type CelebrationItem = Omit<ReachedCue, 'ageMs'> & { contextId: string; auto?: boolean; hasPictures?: boolean };

const STORE_KEY = 'cc.classPoints.celebrated';
const STORE_MAX = 300;
const memory: string[] = [];

function readPlayed(): string[] {
  try {
    const raw = window.sessionStorage.getItem(STORE_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    if (Array.isArray(list)) return [...new Set([...list.filter((x): x is string => typeof x === 'string'), ...memory])];
  } catch {
    /* sessionStorage can be missing or blocked: the in-memory list still stops a repeat in this page */
  }
  return [...memory];
}

/** Remembers a key; false when it was already played (so the caller stays quiet). */
function markPlayed(key: string): boolean {
  const played = readPlayed();
  if (played.includes(key)) return false;
  const next = [...played, key].slice(-STORE_MAX);
  memory.length = 0;
  memory.push(...next);
  try {
    window.sessionStorage.setItem(STORE_KEY, JSON.stringify(next));
  } catch {
    /* the in-memory list is enough */
  }
  return true;
}

/** `studentId:stepId` this tab predicted at a tap, with the time (the race of two devices giving at once). */
const predicted = new Map<string, number>();
const PREDICTED_MS = REACHED_CUE_FRESH_MS;
const predictedKey = (i: { studentId: string; stepId: string }) => `${i.studentId}:${i.stepId}`;

/**
 * Batch ids this tab gave itself (D-223 second review). A give whose reach the tap could not predict (another board
 * gave since the last poll, so the cached totals were stale) still brings its confirmed cue back with this batch id:
 * that cue is this tab's own celebration (it waits for OK and offers "Choose now"), not a remote one.
 */
const localBatches = new Set<string>();
export function rememberLocalBatch(batchId: string): void {
  localBatches.add(batchId);
  if (localBatches.size > 200) localBatches.delete(localBatches.values().next().value as string);
}

let queue: readonly CelebrationItem[] = [];
const listeners = new Set<() => void>();
const emit = (next: readonly CelebrationItem[]) => {
  queue = next;
  listeners.forEach((l) => l());
};

/** Puts a step in line to be celebrated, unless this tab played its key already. Returns whether it was queued. */
export function enqueueCelebration(item: CelebrationItem, now: number = Date.now()): boolean {
  if (!markPlayed(item.key)) return false;
  if (!item.auto) predicted.set(predictedKey(item), now);
  emit([...queue, item]);
  return true;
}

/** An Undo took back a give: whatever of it is still in line is not celebrated (a shown card stays until it closes). */
export function dropCelebrations(batchId: string): void {
  if (queue.some((i) => i.batchId === batchId)) emit(queue.filter((i) => i.batchId !== batchId));
}

/**
 * The cues the poll brought (`receivedAt` = when this device got the answer): a fresh one is queued, an old
 * one is only marked as played (a board opened later, or back online after a while, stays quiet).
 */
export function acceptPolledCues(contextId: string, cues: readonly ReachedCue[], receivedAt: number, now: number = Date.now()): void {
  for (const { ageMs, ...cue } of cues) {
    if (localBatches.has(cue.batchId)) {
      // Not remote: this tab made the give. An old key is still skipped by `markPlayed` (a reload forgets the batch ids, so the age gate below applies then).
      enqueueCelebration({ ...cue, contextId }, now);
      continue;
    }
    const item: CelebrationItem = { ...cue, contextId, auto: true };
    const mine = predicted.get(predictedKey(item));
    if (mine !== undefined && now - mine <= PREDICTED_MS) markPlayed(item.key);
    else if (ageMs + Math.max(0, now - receivedAt) <= REACHED_CUE_FRESH_MS) enqueueCelebration(item, now);
    else markPlayed(item.key);
  }
}

/** The celebration to show now for this class+subject: every step of the first give in line, and a way to finish it. */
export function useCelebration(contextId: string): { items: CelebrationItem[]; done: () => void } {
  const all = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => queue,
    () => queue,
  );
  const first = all.find((i) => i.contextId === contextId);
  const items = first ? all.filter((i) => i.contextId === contextId && i.batchId === first.batchId) : [];
  return { items, done: () => emit(queue.filter((i) => !items.includes(i))) };
}

/** The test hook: forget the queue and every played key (a new lesson, a new test). */
export function forgetCelebrations(): void {
  memory.length = 0;
  predicted.clear();
  localBatches.clear();
  try {
    window.sessionStorage.removeItem(STORE_KEY);
  } catch {
    /* nothing stored */
  }
  emit([]);
}
