/**
 * The queue of steps this board celebrates (S38b, D-221, D-224). A step reached is celebrated once per
 * browser: the giving browser at the tap (it predicts the step from the lesson state, before the server
 * answers) and every other browser with this lesson's board open when the poll brings the cue. A played key
 * (`batchId:studentId:stepId`) is remembered in `sessionStorage`, so the poll that brings the same cue
 * later, or a reload, plays nothing, and a board opened later in the lesson stays quiet (a cue older than
 * `REACHED_CUE_FRESH_MS` when this device got it is only marked as played). Several at once wait in line
 * and are shown one after another.
 *
 * This is the recorded exception to "a cue plays only in the action's path, never from polled state"
 * (CONVENTIONS "Sound and celebrations", D-110, D-175): limited to a step reached by a give of the
 * running lesson, with the age gate above.
 */
import { useSyncExternalStore } from 'react';
import { REACHED_CUE_FRESH_MS } from '../../../shared/classPoints.ts';
import type { ReachedCue } from '../../../shared/contracts/classPointsSteps.ts';

export type CelebrationItem = Omit<ReachedCue, 'ageMs'> & { contextId: string };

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

let queue: readonly CelebrationItem[] = [];
const listeners = new Set<() => void>();
const emit = (next: readonly CelebrationItem[]) => {
  queue = next;
  listeners.forEach((l) => l());
};

/** Puts a step in line to be celebrated, unless this browser played its key already. Returns whether it was queued. */
export function enqueueCelebration(item: CelebrationItem): boolean {
  if (!markPlayed(item.key)) return false;
  emit([...queue, item]);
  return true;
}

/**
 * The cues the poll brought (`receivedAt` = when this device got the answer): a fresh one is queued, an old
 * one is only marked as played (a board opened later, or back online after a while, stays quiet).
 */
export function acceptPolledCues(contextId: string, cues: readonly ReachedCue[], receivedAt: number, now: number = Date.now()): void {
  for (const { ageMs, ...cue } of cues) {
    const item: CelebrationItem = { ...cue, contextId };
    if (ageMs + Math.max(0, now - receivedAt) <= REACHED_CUE_FRESH_MS) enqueueCelebration(item);
    else markPlayed(item.key);
  }
}

/** The celebration to show now for this class+subject (the first in line) and a way to finish it. */
export function useCelebration(contextId: string): { item: CelebrationItem | null; done: () => void } {
  const all = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => queue,
    () => queue,
  );
  const item = all.find((i) => i.contextId === contextId) ?? null;
  return { item, done: () => emit(queue.filter((i) => i !== item)) };
}

/** The test hook: forget the queue and every played key (a new lesson, a new test). */
export function forgetCelebrations(): void {
  memory.length = 0;
  try {
    window.sessionStorage.removeItem(STORE_KEY);
  } catch {
    /* nothing stored */
  }
  emit([]);
}
