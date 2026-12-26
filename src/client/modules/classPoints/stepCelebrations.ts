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
 * with the server's. The age gate applies to EVERY polled cue, this tab's own give included: a confirmation that
 * arrives long after the tap (an offline give uploaded late) is only marked as played, never celebrated.
 *
 * What the queue holds is told apart (third pass 2026-11-30): a give this tab made is PENDING until the server
 * answers its command (then it is exempt from the polled list), CONFIRMED after (it must then be listed by an
 * answer asked for later, within the cue window, or it is dropped: another device took it back, or the
 * prediction was wrong), and REFUSED (its card goes at once). The card ACTUALLY ON SCREEN is the one a mounted
 * watcher says it displays (`markDisplayed`), never just the head of the queue; a class+subject whose
 * module is off or whose lesson is over keeps nothing (`dropContext`).
 *
 * Storage work is done once per answer: the played set is read and pruned once, the whole batch is added in
 * memory, written once, and the queue changes once (one 400-reach give is one write, not 400). Eviction is by
 * time (`PLAYED_TTL_MS`) with a safety cap of `PLAYED_CAP` keys per set that drops the OLDEST first.
 *
 * This is the recorded exception to "a cue plays only in the action's path, never from polled state"
 * (CONVENTIONS "Sound and celebrations", D-110, D-175): limited to a step reached by a give of the
 * running lesson, with the age gate above.
 */
import { useSyncExternalStore } from 'react';
import { REACHED_CUE_FRESH_MS, REACHED_CUE_WINDOW_MS } from '../../../shared/classPoints.ts';
import type { ReachedCue } from '../../../shared/contracts/classPointsSteps.ts';
import { takeBackCelebration } from '../../themes/celebrationQueue.ts';

/** `auto`: it came from the poll (another device gave), so the card closes by itself; the giving tab's card waits for OK. */
export type CelebrationItem = Omit<ReachedCue, 'ageMs'> & { contextId: string; lessonId: string; auto?: boolean; hasPictures?: boolean };

/** How long a played key, a prediction or a claimed fanfare is remembered: longer than any lesson (a forgotten one ends by itself the same day). */
export const PLAYED_TTL_MS = 12 * 60 * 60_000;
/** Safety net only (expiry by time is the rule): the most keys one set keeps; beyond it the OLDEST are dropped first. */
const PLAYED_CAP = 5000;
const PREDICTED_MS = REACHED_CUE_FRESH_MS;

const PLAYED_KEY = 'cc.classPoints.celebrated';
const PREDICTED_KEY = 'cc.classPoints.predicted';
const FANFARE_KEY = 'cc.classPoints.fanfare';

/** A small time-stamped set kept in `sessionStorage` (the tab's) with an in-memory copy that works when storage is blocked. */
class Remembered<V extends { at: number }> {
  private memory = new Map<string, V>();
  /** The last text read from storage and what it parsed to: an unchanged text is not parsed again. */
  private rawSeen: string | null | undefined;
  private parsedSeen = new Map<string, V>();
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
      if (raw !== this.rawSeen) {
        const found = new Map<string, V>();
        const parsed = raw ? (JSON.parse(raw) as unknown) : null;
        if (Array.isArray(parsed)) {
          // The first format: a plain list of keys. They count as played just now.
          for (const k of parsed) if (typeof k === 'string') found.set(k, { at: now } as V);
        } else if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
            if (v && typeof v === 'object' && typeof (v as { at?: unknown }).at === 'number') found.set(k, v as V);
          }
        }
        this.parsedSeen = found;
        this.rawSeen = raw;
      }
      for (const [k, v] of this.parsedSeen) if (!all.has(k)) all.set(k, v);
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
      const text = JSON.stringify(Object.fromEntries(list));
      window.sessionStorage.setItem(this.storeKey, text);
      this.rawSeen = text;
      this.parsedSeen = new Map(list);
    } catch {
      /* the in-memory copy is enough */
    }
  }

  get(key: string, now: number): V | undefined {
    return this.read(now).get(key);
  }
  /** Everything that has not expired, read and pruned once (for a loop that asks about many keys). */
  snapshot(now: number): ReadonlyMap<string, V> {
    return this.read(now);
  }
  /** Adds the key; false when it was already there (and not expired). */
  add(key: string, value: V, now: number): boolean {
    return this.addMany([[key, value]], now).size > 0;
  }
  /** Adds every key not there yet with ONE read and ONE write; returns the keys that were new (a key twice in the list counts once). */
  addMany(entries: ReadonlyArray<readonly [string, V]>, now: number): Set<string> {
    const all = this.read(now);
    const added = new Set<string>();
    for (const [k, v] of entries) {
      if (all.has(k)) continue;
      all.set(k, v);
      added.add(k);
    }
    if (added.size) this.write(all);
    return added;
  }
  put(key: string, value: V, now: number): void {
    this.putMany([[key, value]], now);
  }
  putMany(entries: ReadonlyArray<readonly [string, V]>, now: number): void {
    if (!entries.length) return;
    const all = this.read(now);
    for (const [k, v] of entries) all.set(k, v);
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
    this.rawSeen = undefined;
    this.parsedSeen = new Map();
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

/**
 * Batch ids this tab gave itself (D-223 second review). A give whose reach the tap could not predict (another board
 * gave since the last poll, so the cached totals were stale) still brings its confirmed cue back with this batch id:
 * that cue is this tab's own celebration (it waits for OK and offers "Choose now"), not a remote one.
 */
const localBatches = new Map<string, { state: 'pending' | 'confirmed'; at: number }>();
export function rememberLocalBatch(batchId: string, now: number = Date.now()): void {
  localBatches.set(batchId, { state: 'pending', at: now });
  if (localBatches.size > 200) localBatches.delete(localBatches.keys().next().value as string);
}

/**
 * The server answered this tab's give: accepted (its waiting card is then judged by the answers asked for after this
 * moment) or refused (nothing was given, so a card waiting for it goes at once; third pass 2026-11-30).
 */
export function settleLocalBatch(batchId: string, accepted: boolean, now: number = Date.now()): void {
  if (accepted) {
    const b = localBatches.get(batchId);
    if (b) localBatches.set(batchId, { state: 'confirmed', at: now });
    return;
  }
  localBatches.delete(batchId);
  dropCelebrations(batchId);
}

/** The card a mounted watcher actually shows, per class+subject (the head of the queue is not one until a watcher says so). */
const displayed = new Map<string, string>();
export function markDisplayed(contextId: string, batchId: string | null): void {
  if (batchId === null) displayed.delete(contextId);
  else displayed.set(contextId, batchId);
}

let queue: readonly CelebrationItem[] = [];
const listeners = new Set<() => void>();
const emit = (next: readonly CelebrationItem[]) => {
  queue = next;
  listeners.forEach((l) => l());
};

/**
 * Puts steps in line to be celebrated, unless this tab played their keys already; `alsoPlayed` keys are only marked as played.
 * ONE read and write of each remembered set and ONE queue change however many steps come (a whole class reaching a step).
 * Returns the items that were queued.
 */
export function enqueueCelebrations(items: readonly CelebrationItem[], now: number = Date.now(), alsoPlayed: readonly string[] = []): CelebrationItem[] {
  if (!items.length && !alsoPlayed.length) return [];
  const added = played.addMany([...alsoPlayed, ...items.map((i) => i.key)].map((k) => [k, { at: now }] as const), now);
  const queued: CelebrationItem[] = [];
  for (const i of items) {
    if (!added.delete(i.key)) continue; // played before, or the same key twice in this batch
    queued.push(i);
  }
  predicted.putMany(queued.filter((i) => !i.auto).map((i) => [predictedKey(i), { at: now, batchId: i.batchId }] as const), now);
  if (queued.length) emit([...queue, ...queued]);
  return queued;
}

/** Puts a step in line to be celebrated, unless this tab played its key already. Returns whether it was queued. */
export function enqueueCelebration(item: CelebrationItem, now: number = Date.now()): boolean {
  return enqueueCelebrations([item], now).length > 0;
}

/** Nothing of this class+subject is celebrated any more (its module was switched off, or its lesson is over). */
export function dropContext(contextId: string): void {
  displayed.delete(contextId);
  if (queue.some((i) => i.contextId === contextId)) emit(queue.filter((i) => i.contextId !== contextId));
}

/** An Undo took back a give: whatever of it is still in line is not celebrated (a shown card stays until it closes, without a picture that still waits). */
export function dropCelebrations(batchId: string): void {
  takeBackCelebration(batchId);
  if (queue.some((i) => i.batchId === batchId)) emit(queue.filter((i) => i.batchId !== batchId));
}

/** The server accepted the Undo: this tab's predictions for that give are forgotten, so another device's give can celebrate the same step. */
export function confirmedUndo(batchId: string, now: number = Date.now()): void {
  predicted.removeWhere((v) => v.batchId === batchId, now);
}

/** When each cue's age counts from, by key: set once, the first time the cue is seen, from the request that brought it. */
const bornAt = new Map<string, number>();
/** When the latest answer's request left: a card is judged only by an answer asked for after the card was confirmed. */
let lastRequestedAt = 0;

/**
 * Called when a lesson-state answer ARRIVES (before it is cached): fixes, for every cue not seen before, the local time it was
 * born at: the moment the request left, minus the age the server reported. The request left before the server computed that
 * age, so this is never younger than the truth.
 */
export function noteCues(cues: readonly Pick<ReachedCue, 'key' | 'ageMs'>[], times: { requestedAt: number; receivedAt: number }): void {
  lastRequestedAt = Math.max(lastRequestedAt, times.requestedAt);
  for (const c of cues) if (!bornAt.has(c.key)) bornAt.set(c.key, times.requestedAt - c.ageMs);
  if (bornAt.size > 1000) for (const [k, t] of bornAt) if (t < times.receivedAt - PLAYED_TTL_MS) bornAt.delete(k);
}

/**
 * The cues the poll brought: a fresh one is queued, an old one is only marked as played (a board opened later, or back
 * online after a while, stays quiet). Fresh = younger than `REACHED_CUE_FRESH_MS` counted from `noteCues`, for a cue of
 * another device AND for one of this tab's own give (a confirmation that arrives long after the tap is not a new
 * moment for the class). A fresh cue of this tab's give keeps its local controls (it waits for OK, "Choose now").
 */
export function acceptPolledCues(contextId: string, lessonId: string, cues: readonly ReachedCue[], now: number = Date.now()): void {
  const mineBefore = predicted.snapshot(now);
  const items: CelebrationItem[] = [];
  const quiet: string[] = [];
  for (const { ageMs, ...cue } of cues) {
    const born = bornAt.get(cue.key) ?? now - ageMs;
    const fresh = now - born <= REACHED_CUE_FRESH_MS;
    if (localBatches.has(cue.batchId)) {
      // Not remote: this tab made the give. An old key is still skipped by the played set (a reload forgets the batch ids, so the gate applies then too).
      if (fresh) items.push({ ...cue, contextId, lessonId });
      else quiet.push(cue.key);
      continue;
    }
    const item: CelebrationItem = { ...cue, contextId, lessonId, auto: true };
    const mine = mineBefore.get(predictedKey(item));
    if (mine !== undefined && now - mine.at <= PREDICTED_MS) quiet.push(item.key);
    else if (fresh) items.push(item);
    else quiet.push(item.key);
  }
  enqueueCelebrations(items, now, quiet);
}

/**
 * Keeps the waiting line honest against what the server says now: a card of another lesson goes, and so does a waiting card
 * whose give is no longer listed (taken back with Undo or a void, or never reached). The card a watcher is showing is left
 * to be closed by the teacher. A card of this tab's own give is exempt only while the server has not answered its command
 * (pending); once confirmed it is judged like the others, but only by an answer asked for AFTER the confirmation and while the
 * cue window still lists gives (an older answer cannot know the give, and a later one no longer lists it). `liveKeys` are the
 * cue keys of the latest answer, `askedAt` when its request left (default: the latest one noted).
 */
export function reconcileWaiting(contextId: string, lessonId: string, liveKeys: ReadonlySet<string>, askedAt: number = lastRequestedAt, now: number = Date.now()): void {
  const showing = displayed.get(contextId);
  const keep = (i: CelebrationItem) => {
    if (i.contextId !== contextId) return true;
    if (i.lessonId !== lessonId) return false;
    if (i.batchId === showing || liveKeys.has(i.key)) return true;
    if (i.auto) return false;
    const own = localBatches.get(i.batchId);
    if (!own || own.state === 'pending') return true;
    return !(askedAt > own.at && now - own.at <= REACHED_CUE_WINDOW_MS);
  };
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
  displayed.clear();
  lastRequestedAt = 0;
  emit([]);
}
