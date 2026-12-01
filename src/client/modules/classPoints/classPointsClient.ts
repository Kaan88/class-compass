/**
 * Class Points on the classroom device (S38a, D-219, D-220). Gives and Undo are outbox commands naming
 * the lesson, applied optimistically to the cached lesson state (polling pauses while they are pending,
 * D-045). The give screen's rules and "Given this lesson" list come from the module's own classroom GET.
 *
 * The rule 7 exception (D-220): a change line (plus or minus) is shown for 30 seconds. The server says
 * how old a change was when it answered (`ageMs`); the first time a batch is seen here its end time is
 * fixed from the moment this device RECEIVED the answer (`receivedAt`, not the first render, so a box
 * that mounts late does not lengthen a line), and a later poll of the same batch never moves it, so a
 * line never comes back and is never lengthened by a slow answer. Nothing is drawn from the age of the
 * server's clock. Minus points make no sound and no animation; a plus plays the existing
 * `pointAwarded` cue, only on the device where the teacher tapped, at the tap.
 */
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { applyPoints, reachedByGive } from '../../../domain/classPoints.ts';
import { MINUS_SHOWN_MS } from '../../../shared/classPoints.ts';
import { classroomClassPoints, type PointChange, type PointGive, type PointRule } from '../../../shared/contracts/classPoints.ts';
import type { ClassPointsLessonState } from '../../../shared/contracts/classPoints.ts';
import { call } from '../../lib/api.ts';
import type { BoardWatcherProps } from '../types.ts';
import { getOutbox, type CommandInvalidation } from '../../lib/outbox-client.ts';
import { queryClient } from '../../lib/queryClient.ts';
import { playEvent } from '../../themes/index.tsx';
import { activeLessonsKey, awaitCommand, lessonKey, onLessonAnswer, receivedAtOf, serverNow, useLessonState, type LessonQueryData } from '../lessons/lessonClient.ts';
import { confirmedUndo, dropCelebrations, enqueueCelebrations, noteCues, rememberLocalBatch, settleLocalBatch, type CelebrationItem } from './stepCelebrations.ts';

const classPointsPrefix = (contextId: string) => ['classroom', 'classPoints', contextId] as const;
export const classPointsKey = (contextId: string, lessonId?: string | null) => ['classroom', 'classPoints', contextId, lessonId ?? null] as const;
export const characterOptionsKey = (contextId: string, lessonId: string, studentId: string) => ['classroom', 'characterOptions', contextId, lessonId, studentId] as const;
export const CHARACTER_LIBRARY_KEY = ['sensitive', 'classPoints', 'characters'] as const;

/** Listed in the manifest: a give or an Undo refreshes the lesson state and the give screen's list. */
export const classPointsInvalidation: CommandInvalidation = {
  prefix: 'classPoints.',
  // By prefix: the real key ends in the lesson id (or null), so a key ending in null would match only one of them.
  keys: (op) => {
    const keys = op.contextId ? [classPointsPrefix(op.contextId), lessonKey(op.contextId), activeLessonsKey] : [['classroom', 'classPoints'], ['classroom', 'lesson']];
    // Give and Undo can change which pictures a chooser that is already open may offer.
    return op.contextId ? [...keys, ['classroom', 'studentCard', op.contextId], ['classroom', 'characterOptions', op.contextId]] : keys;
  },
};

export interface ClassPointsView {
  enabled: boolean;
  pointRules: PointRule[];
  gives: PointGive[];
}

export function useClassPointsView(contextId: string, lessonId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: classPointsKey(contextId, lessonId),
    queryFn: () => call(classroomClassPoints, { contextId, ...(lessonId ? { lessonId } : {}) }),
    refetchInterval: 30_000,
    enabled,
  });
}

/** How often an open card or chooser asks again (an administrator can remove a picture while it is open). */
export const OPEN_REVALIDATE_MS = 10_000;

/**
 * Keeps a mounted card or chooser true (D-223 second review): refetches `refetch` when the polled lesson state's
 * picture of this child changes (a removal by an administrator or the owner drops the choice from that map),
 * and `OPEN_REVALIDATE_MS` is the interval the caller's own query uses for everything the map cannot show (an
 * earned or starting picture nobody had chosen). Skips the first render: the query just ran.
 */
export function useRefetchOnPictureChange(contextId: string, studentId: string, refetch: () => unknown): void {
  const pictureId = usePointsState(contextId)?.characterPictures?.[studentId] ?? null;
  const last = useRef(pictureId);
  useEffect(() => {
    if (last.current === pictureId) return;
    last.current = pictureId;
    void refetch();
  }, [pictureId, refetch]);
}

/**
 * A board watcher that renders nothing: while a lesson of a class+subject with Class Points runs, it reads the give screen's rules once
 * (and again when they are older than five minutes) so the offline copy of the classroom (`offlineClassroom.ts`) holds them even if the give
 * screen was never opened; a reload without a connection can then still give points. Only the rules are copied to the device, never the
 * named "Given this lesson" list.
 */
export function RulesWarmWatcher({ context }: BoardWatcherProps): null {
  const q = useLessonState(context.id);
  const lessonId = q.data?.data.lesson?.id;
  const on = Boolean(lessonId && q.data?.data.classPoints);
  useEffect(() => {
    if (!on || !lessonId) return;
    void queryClient.prefetchQuery({ queryKey: classPointsKey(context.id, lessonId), queryFn: () => call(classroomClassPoints, { contextId: context.id, lessonId }), staleTime: 5 * 60_000 });
  }, [on, context.id, lessonId]);
  return null;
}

// ---------------------------------------------------------------- the 30-second lines
/** batch id -> the local time (ms) from which the line is hidden. Set once, the first time it is seen. */
const endsAt = new Map<string, number>();

/**
 * Fixes the end of every change not seen before, counted from `from` (the conservative moment: when the request left, see
 * `onLessonAnswer`); returns those still shown at `now`. `from = null` registers nothing: a change that was never recorded at
 * arrival gets no new lifetime from a cached object (third pass 2026-11-30).
 */
export function visibleChanges(changes: readonly PointChange[], now: number, from: number | null = now): PointChange[] {
  if (from !== null) for (const c of changes) if (!endsAt.has(c.batchId)) endsAt.set(c.batchId, from + MINUS_SHOWN_MS - c.ageMs);
  if (endsAt.size > 500) for (const [k, t] of endsAt) if (t < now - 120_000) endsAt.delete(k);
  return changes.filter((c) => (endsAt.get(c.batchId) ?? 0) > now);
}

/**
 * What a lesson-state answer says is recorded AT ARRIVAL, under the batch id, before the query cache sees it: the cache's structural
 * sharing may hand a later render another object than the one the answer came in, so nothing here is looked up from the cached
 * object (Astra review 2026-11-30). A line's end and a celebration cue's age are both counted from the moment the REQUEST LEFT:
 * the server's `ageMs` was taken at some instant after that, so `requestedAt` never lets a slow answer lengthen the
 * 30 seconds (adding the server's remaining time to the arrival time would, third pass 2026-11-30).
 */
onLessonAnswer((_contextId, data, times) => {
  const state = data.classPoints;
  if (!state) return;
  visibleChanges(state.recent, times.receivedAt, times.requestedAt);
  noteCues(state.reached ?? [], times);
});

/** When the line of a change goes (local ms), or null when it was never shown: the board card fades a plus out just before (S46, D-242). */
export const lineEndsAt = (batchId: string): number | null => endsAt.get(batchId) ?? null;

/** The test hook: forget every line (a new lesson in a test). */
export const forgetChanges = () => endsAt.clear();

/** The lesson's Class Points state from the polled lesson state (null while off or without a lesson). */
export function usePointsState(contextId: string): ClassPointsLessonState | null {
  return useLessonState(contextId).data?.data.classPoints ?? null;
}

/**
 * The changes to draw right now (plus and minus, newest first, each for 30 seconds) and the lesson's
 * last plus. Re-renders when the next line is due to go.
 */
export function useChanges(state: ClassPointsLessonState | null): { shown: PointChange[]; lastPlus: PointChange | null } {
  const [, tick] = useState(0);
  const now = Date.now();
  // Lines were fixed at arrival (or at the tap); a cached object that was never recorded gets no new lifetime here.
  const shown = state ? visibleChanges(state.recent, now, null) : [];
  const next = Math.min(...shown.map((c) => endsAt.get(c.batchId) ?? Infinity));
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => tick((n) => n + 1), Math.max(50, next - Date.now() + 20));
    return () => clearTimeout(timer);
  }, [next]);
  return { shown, lastPlus: state?.lastPlus ?? null };
}

// ---------------------------------------------------------------- give and undo
function patchState(contextId: string, fn: (s: ClassPointsLessonState) => ClassPointsLessonState) {
  queryClient.setQueryData<LessonQueryData>(lessonKey(contextId), (q) => {
    if (!q?.data.classPoints) return q;
    const next = fn(q.data.classPoints);
    const at = receivedAtOf.get(q.data.classPoints); // the older lines keep the time their answer came
    if (at !== undefined) receivedAtOf.set(next, at);
    return { etag: null, data: { ...q.data, classPoints: next } };
  });
}

/** The steps a give to `studentIds` would reach on the cached lesson state (nothing without state, steps or a plus rule). */
function predictReached(contextId: string, lessonId: string, rule: PointRule, studentIds: readonly string[], batchId: string): CelebrationItem[] {
  const state = queryClient.getQueryData<LessonQueryData>(lessonKey(contextId))?.data.classPoints;
  if (!state || !state.steps?.length || !(rule.value > 0)) return [];
  const totals = new Map(studentIds.map((id) => [id, applyPoints(state.totals[id] ?? 0, rule.value)] as const));
  const have = Object.entries(state.reachedIds ?? {}).flatMap(([studentId, ids]) => ids.map((stepId) => ({ studentId, stepId })));
  return reachedByGive(state.steps, totals, have, batchId, rule.value).flatMap((r) => {
    const step = state.steps.find((x) => x.id === r.stepId);
    return step ? [{ key: `${batchId}:${r.studentId}:${r.stepId}`, contextId, lessonId, batchId, studentId: r.studentId, stepId: r.stepId, kind: step.kind, threshold: step.threshold, label: step.label, ...(step.hasPictures ? { hasPictures: true } : {}) }] : [];
  });
}

/**
 * Gives `rule` to `studentIds` from the classroom: queued first (so it counts as pending at once),
 * the cached totals and lines changed at the tap, the cue played for a plus only. Resolves with the
 * command's opId (the give's batch id).
 */
export async function giveToStudents(p: { contextId: string; lessonId: string; rule: PointRule; studentIds: string[] }): Promise<string> {
  const { contextId, lessonId, rule, studentIds } = p;
  const at = serverNow();
  const queued = getOutbox().enqueue('classPoints.give', { contextId, lessonId, ruleId: rule.id, studentIds, givenAt: at, ruleValue: rule.value }, { contextId, lessonId });
  const opId = await queued;
  rememberLocalBatch(opId); // its confirmed cue is this tab's own, whether or not the tap predicted a step
  // The server's answer settles what waits for it: a refusal takes the card away, an acceptance lets the polled list judge it (third pass 2026-11-30).
  awaitCommand(opId).then(() => settleLocalBatch(opId, true), () => settleLocalBatch(opId, false));
  // The steps this give reaches, predicted from the lesson state with the same rule as the server (D-224): the
  // board celebrates them at the tap, in the path of the action; the poll that brings the same key plays nothing.
  const reachedNow = predictReached(contextId, lessonId, rule, studentIds, opId);
  // The same running sum as the server (a minus at 0 stays 0, so it never shows -1 for a moment).
  patchState(contextId, (s) => {
    const totals = { ...s.totals };
    for (const id of studentIds) {
      const next = applyPoints(totals[id] ?? 0, rule.value);
      if (next > 0) totals[id] = next;
      else delete totals[id];
    }
    const reachedIds = { ...(s.reachedIds ?? {}) };
    for (const r of reachedNow) reachedIds[r.studentId] = [...(reachedIds[r.studentId] ?? []), r.stepId];
    const change: PointChange = { batchId: opId, label: rule.label, icon: rule.icon, value: rule.value, studentIds, ageMs: 0 };
    return { ...s, totals, reachedIds, recent: [change, ...(s.recent ?? [])], lastPlus: rule.value > 0 ? change : s.lastPlus };
  });
  endsAt.set(opId, Date.now() + MINUS_SHOWN_MS); // the line this tap made is shown from the tap
  const give: PointGive = { batchId: opId, ruleId: rule.id, label: rule.label, icon: rule.icon, value: rule.value, studentIds, undoable: true };
  queryClient.setQueryData<ClassPointsView>(classPointsKey(contextId, lessonId), (v) => (v ? { ...v, gives: [give, ...v.gives] } : v));
  enqueueCelebrations(reachedNow);
  // A step reached has its own fanfare; the point's small cue is for a plain plus.
  if (rule.value > 0 && !reachedNow.length) playEvent('pointAwarded');
  void queryClient.cancelQueries({ queryKey: lessonKey(contextId) });
  return opId;
}

/** The server accepted an Undo: this tab's predicted steps of that give are forgotten (D-224). */
export const undoConfirmed = (batchId: string) => confirmedUndo(batchId);

/** An Undo was refused (too late, or it failed): the give is still there, so read the list and the state again. */
export function restoreAfterRefusedUndo(contextId: string) {
  void queryClient.invalidateQueries({ queryKey: classPointsPrefix(contextId) });
  void queryClient.invalidateQueries({ queryKey: lessonKey(contextId) });
}

export async function undoGive(p: { contextId: string; lessonId: string; batchId: string }): Promise<string> {
  const { contextId, lessonId, batchId } = p;
  // The 10 minutes are counted on the server (give arrival to Undo arrival): an Undo that waited offline
  // past them is refused, and `restoreAfterRefusedUndo` brings the give back into the list.
  const queued = getOutbox().enqueue('classPoints.undo', { contextId, lessonId, batchId }, { contextId, lessonId });
  const opId = await queued;
  queryClient.setQueryData<ClassPointsView>(classPointsKey(contextId, lessonId), (v) => (v ? { ...v, gives: v.gives.filter((g) => g.batchId !== batchId) } : v));
  endsAt.set(batchId, 0);
  dropCelebrations(batchId); // a step this give reached and that is still waiting in line is not celebrated (D-224)
  patchState(contextId, (s) => ({ ...s, recent: s.recent.filter((c) => c.batchId !== batchId), lastPlus: s.lastPlus?.batchId === batchId ? null : s.lastPlus }));
  void queryClient.cancelQueries({ queryKey: lessonKey(contextId) });
  return opId;
}

/** Up to this many names are said; more are counted. */
export const NAMED_MAX = 3;

/**
 * "Up to three names, else a count" for the give screen and the points box. Empty names (a child who left the class) are
 * left out, so the line never shows a stray comma; `countText` says the count for more than three children.
 */
export function namesOrCount(ids: readonly string[], nameOf: (id: string) => string, countText: (count: number) => string): string {
  return ids.length <= NAMED_MAX ? ids.map(nameOf).filter(Boolean).join(', ') : countText(ids.length);
}
