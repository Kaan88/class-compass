/**
 * The queue of steps this board celebrates (S38b, D-221, D-224). A step reached is celebrated once per
 * tab: the giving tab at the tap (it predicts the step from the lesson state, before the server answers) and
 * every other tab with this lesson's board open when the poll brings the cue. A played key
 * (`batchId:studentId:stepId`) is remembered in `sessionStorage` (which belongs to the tab) until it expires, so the
 * poll that brings the same cue later, or a reload, plays nothing, and a board opened later in the lesson stays quiet
 * (a cue older than `REACHED_CUE_FRESH_MS` when it was seen is only marked as played). A step this tab predicted
 * for a child a moment ago (also remembered across a reload) is not celebrated again when another device's give
 * brings the same child and step (two devices tapping at once reach it once).
 *
 * The queue is keyed by class AND lesson: a card of an earlier lesson is never shown, a waiting card another
 * device's give brought is dropped when the next poll no longer lists its give (Undo, a void), and the
 * fanfare is claimed once per give in `sessionStorage` too, so leaving and reopening the board before the card
 * is dismissed does not play it again. The steps one give reached are shown together, as one card
 * (`useCelebration` returns the whole batch); a give Undone before it was shown is dropped.
 *
 * A cue's age is counted from the moment the REQUEST for the answer left this device (`noteCues`), never from
 * when it arrived (a slow response must not make an old cue look fresh) and never by comparing a device clock
 * with the server's.
 *
 * This is the recorded exception to "a cue plays only in the action's path, never from polled state"
 * (CONVENTIONS "Sound and celebrations", D-110, D-175): limited to a step reached by a give of the
 * running lesson, with the age gate above.
 */
import { useSyncExternalStore } from 'react';
import { REACHED_CUE_FRESH_MS } from '../../../shared/classPoints.ts';
import type { ReachedCue } from '../../../shared/contracts/classPointsSteps.ts';

/** `auto`: it came from the poll (another device gave), so the card closes by itself; the giving tab's card waits for OK. */
export type CelebrationItem = Omit<ReachedCue, 'ageMs'> & { contextId: string; lessonId: string; auto?: boolean; hasPictures?: boolean };

/** How long a played key, a prediction or a claimed fanfare is remembered: longer than any lesson (a forgotten one ends by itself the same day). */
export const PLAYED_TTL_MS = 12 * 60 * 60_000;
/** Safety net only (expiry is the rule): the most keys one tab keeps. */
const PLAYED_CAP = 5000;
const PREDICTED_MS = REACHED_CUE_FRESH_MS;

const PLAYED_KEY = 'cc.classPoints.celebrated';
const PREDICTED_KEY = 'cc.classPoints.predicted';
const FANFARE_KEY = 'cc.classPoints.fanfare';

/** A small time-stamped set kept in `sessionStorage` (the tab's) with an in-memory copy that works when storage is blocked. */
class Remembered<V extends { at: number }> {
  private memory = new Map<string, V>();
  private readonly storeKey: string;
  private readonly ttlMs: number;
  constructor(storeKey: string, ttlMs: number) {
    this.storeKey = storeKey;
    this.ttlMs = ttlMs;
  }

  private read(now: number): Map<string, V> {
    const all = new Map(this.memory);
    try {
      const raw = window.sessionStorage.getItem(this.storeKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : null;
      if (Array.isArray(parsed)) {
        // The first format: a plain list of keys. They count as played just now.
        for (const k of parsed) if (typeof k === 'string' && !all.has(k)) all.set(k, { at: now } as V);
      } else if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (v && typeof v === 'object' && typeof (v as { at?: unknown }).at === 'number' && !all.has(k)) all.set(k, v as V);
        }
      }
    } catch {
      /* sessionStorage can be missing or blocked: the in-memory copy still stops a repeat in this page */
    }
    for (const [k, v] of all) if (now - v.at > this.ttlMs) all.delete(k);
    return all;
  }

  private write(all: Map<string, V>): void {
    let list = [...all];
    if (list.length > PLAYED_CAP) list = list.sort((a, b) => a[1].at - b[1].at).slice(-PLAYED_CAP);
    this.memory = new Map(list);
    try {
      window.sessionStorage.setItem(this.storeKey, JSON.stringify(Object.fromEntries(list)));
    } catch {
      /* the in-memory copy is enough */
    }
  }

  get(key: string, now: number): V | undefined {
    return this.read(now).get(key);
  }
  /** Adds the key; false when it was already there (and not expired). */
  add(key: string, value: V, now: number): boolean {
    const all = this.read(now);
    if (all.has(key)) return false;
    all.set(key, value);
    this.write(all);
    return true;
  }
  put(key: string, value: V, now: number): void {
    const all = this.read(now);
    all.set(key, value);
    this.write(all);
  }
  removeWhere(test: (v: V) => boolean, now: number): void {
    const all = this.read(now);
    let changed = false;
    for (const [k, v] of [...all]) {
      if (!test(v)) continue;
      all.delete(k);
      changed = true;
    }
    if (changed) this.write(all);
  }
  clear(): void {
    this.memory = new Map();
    try {
      window.sessionStorage.removeItem(this.storeKey);
    } catch {
      /* nothing stored */
    }
  }
}

const played = new Remembered<{ at: number }>(PLAYED_KEY, PLAYED_TTL_MS);
/** `studentId:stepId` this tab predicted at a tap, with its give (the race of two devices giving at once; survives a reload). */
const predicted = new Remembered<{ at: number; batchId: string }>(PREDICTED_KEY, PREDICTED_MS);
/** The gives whose fanfare this tab has played (independent of which component is mounted). */
const fanfares = new Remembered<{ at: number }>(FANFARE_KEY, PLAYED_TTL_MS);
const predictedKey = (i: { studentId: string; stepId: string }) => `${i.studentId}:${i.stepId}`;

/** Remembers a key as played; false when it already was (so the caller stays quiet). */
const markPlayed = (key: string, now: number) => played.add(key, { at: now }, now);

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
  if (!markPlayed(item.key, now)) return false;
  if (!item.auto) predicted.put(predictedKey(item), { at: now, batchId: item.batchId }, now);
  emit([...queue, item]);
  return true;
}

/** An Undo took back a give: whatever of it is still in line is not celebrated (a shown card stays until it closes). */
export function dropCelebrations(batchId: string): void {
  if (queue.some((i) => i.batchId === batchId)) emit(queue.filter((i) => i.batchId !== batchId));
}

/** The server accepted the Undo: this tab's predictions for that give are forgotten, so another device's give can celebrate the same step. */
export function confirmedUndo(batchId: string, now: number = Date.now()): void {
  predicted.removeWhere((v) => v.batchId === batchId, now);
}

/** When each cue's age counts from, by key: set once, the first time the cue is seen, from the request that brought it. */
const bornAt = new Map<string, number>();

/**
 * Called when a lesson-state answer ARRIVES (before it is cached): fixes, for every cue not seen before, the local time it was
 * born at: the moment the request left, minus the age the server reported. The request left before the server computed that
 * age, so this is never younger than the truth.
 */
export function noteCues(cues: readonly Pick<ReachedCue, 'key' | 'ageMs'>[], times: { requestedAt: number; receivedAt: number }): void {
  for (const c of cues) if (!bornAt.has(c.key)) bornAt.set(c.key, times.requestedAt - c.ageMs);
  if (bornAt.size > 1000) for (const [k, t] of bornAt) if (t < times.receivedAt - PLAYED_TTL_MS) bornAt.delete(k);
}

/**
 * The cues the poll brought: a fresh one is queued, an old one is only marked as played (a board opened later, or back
 * online after a while, stays quiet). Fresh = younger than `REACHED_CUE_FRESH_MS` counted from `noteCues`.
 */
export function acceptPolledCues(contextId: string, lessonId: string, cues: readonly ReachedCue[], now: number = Date.now()): void {
  for (const { ageMs, ...cue } of cues) {
    if (localBatches.has(cue.batchId)) {
      // Not remote: this tab made the give. An old key is still skipped by `markPlayed` (a reload forgets the batch ids, so the age gate below applies then).
      enqueueCelebration({ ...cue, contextId, lessonId }, now);
      continue;
    }
    const item: CelebrationItem = { ...cue, contextId, lessonId, auto: true };
    const mine = predicted.get(predictedKey(item), now);
    const born = bornAt.get(cue.key) ?? now - ageMs;
    if (mine !== undefined && now - mine.at <= PREDICTED_MS) markPlayed(item.key, now);
    else if (now - born <= REACHED_CUE_FRESH_MS) enqueueCelebration(item, now);
    else markPlayed(item.key, now);
  }
}

/**
 * Keeps the waiting line honest against what the server says now: a card of another lesson goes, and so does a waiting card
 * another device's give brought whose give is no longer listed (taken back with Undo or a void). The card on screen is left
 * to be closed by the teacher. `liveKeys` are the cue keys of the latest answer.
 */
export function reconcileWaiting(contextId: string, lessonId: string, liveKeys: ReadonlySet<string>): void {
  const showing = queue.find((i) => i.contextId === contextId && i.lessonId === lessonId)?.batchId;
  const keep = (i: CelebrationItem) => i.contextId !== contextId || (i.lessonId === lessonId && (!i.auto || i.batchId === showing || liveKeys.has(i.key)));
  if (queue.every(keep)) return;
  emit(queue.filter(keep));
}

/** Claims the fanfare of a give: true the first time in this tab, false for a card that is shown again (a board left and reopened). */
export function claimFanfare(contextId: string, batchId: string, now: number = Date.now()): boolean {
  return fanfares.add(`${contextId}:${batchId}`, { at: now }, now);
}

/** The celebration to show now for this class+subject's running lesson: every step of the first give in line, and a way to finish it. */
export function useCelebration(contextId: string, lessonId: string | null): { items: CelebrationItem[]; done: () => void } {
  const all = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => queue,
    () => queue,
  );
  const mine = lessonId ? all.filter((i) => i.contextId === contextId && i.lessonId === lessonId) : [];
  const first = mine[0];
  const items = first ? mine.filter((i) => i.batchId === first.batchId) : [];
  return { items, done: () => emit(queue.filter((i) => !items.includes(i))) };
}

/** The test hook: forget the queue and every played key, prediction and fanfare (a new lesson, a new test). */
export function forgetCelebrations(): void {
  played.clear();
  predicted.clear();
  fanfares.clear();
  bornAt.clear();
  localBatches.clear();
  emit([]);
}
