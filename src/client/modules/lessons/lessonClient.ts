/**
 * Lesson data on the classroom device (LES-2, LES-4, UX-10/11, D-006):
 * - lesson state per context is polled every 5 s while the page is visible (and on focus) with
 *   If-None-Match, so an unchanged poll is a bodiless 304;
 * - every lesson/attendance write is an outbox command carrying contextId + lessonId, applied
 *   optimistically to the cached state; polling pauses while this device has unsent commands so a
 *   poll can never roll the screen back;
 * - the server clock offset from the last full answer drives the date, day and timer display.
 */
import { useQuery, type QueryKey } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { v7 as uuidv7 } from 'uuid';
import type { z } from 'zod';
import { submitCommands } from '../../../shared/contracts/commands.ts';
import { AssistantEndStepInput } from '../../../shared/contracts/assistant.ts';
import { LessonGoalEndInput } from '../../../shared/contracts/lessonGoals.ts';
import * as L from '../../../shared/contracts/lessons.ts';
import { SecretEndStepInput } from '../../../shared/contracts/secret.ts';
import type { LessonCommandPayload, LessonCommandType, LessonState } from '../../../shared/contracts/lessons.ts';
import { call, callConditional } from '../../lib/api.ts';
import type { OutboxOp } from '../../lib/outbox.ts';
import { getOutbox, type CommandInvalidation } from '../../lib/outbox-client.ts';
import type { MessageKey } from '../../../shared/i18n/index.ts';
import { queryClient } from '../../lib/queryClient.ts';

export type LessonStateData = z.infer<typeof L.getLessonState.output>;
export interface LessonQueryData {
  etag: string | null;
  data: LessonStateData;
}
export type RosterData = z.infer<typeof L.lessonRoster.output>;
export type RosterStudent = RosterData['students'][number];

export const lessonKey = (contextId: string) => ['classroom', 'lesson', contextId] as const;
export const rosterKey = (contextId: string, lessonId: string | null) => ['classroom', 'roster', contextId, lessonId ?? 'today'] as const;
export const activeLessonsKey = ['classroom', 'lessons', 'active'] as const;
export const routinesKey = (contextId: string) => ['classroom', 'routines', contextId] as const;

export const POLL_MS = 5000;

/**
 * When this device got the answer a part of the lesson state came from (S38a, D-220): keyed by the part's
 * object, which a spread of the state keeps, so a later render still knows how old a line really is.
 */
export const receivedAtOf = new WeakMap<object, number>();

/** When a lesson-state answer left (`requestedAt`) and arrived (`receivedAt`) on this device, in this device's own clock. */
export interface LessonAnswerTimes {
  requestedAt: number;
  receivedAt: number;
}
type LessonAnswerListener = (contextId: string, data: LessonStateData, times: LessonAnswerTimes) => void;
const answerListeners = new Set<LessonAnswerListener>();
/**
 * A module records what it needs of an answer AT ARRIVAL, before the query cache sees it. The cache's structural sharing can
 * replace the objects of an answer (a WeakMap keyed by one then loses its entry), so a time that must not move (a minus line's end,
 * a celebration's age) is stored by the module under its own key here, never looked up from the cached object (Astra review 2026-11-30).
 */
export function onLessonAnswer(fn: LessonAnswerListener): () => void {
  answerListeners.add(fn);
  return () => answerListeners.delete(fn);
}
const noteReceived = (contextId: string, data: LessonStateData, times: LessonAnswerTimes) => {
  if (data.classPoints) receivedAtOf.set(data.classPoints, times.receivedAt);
  answerListeners.forEach((fn) => fn(contextId, data, times));
};

// ---------------------------------------------------------------- server clock
let offsetMs = 0;
const clockListeners = new Set<() => void>();
/** Current server time estimated from the last full lesson-state answer. */
export const serverNow = () => Date.now() + offsetMs;
function learnOffset(serverMs: number, receivedAt: number) {
  const next = serverMs - receivedAt;
  if (Math.abs(next - offsetMs) > 1000) {
    offsetMs = next;
    clockListeners.forEach((l) => l());
  }
}
export const useServerOffset = () =>
  useSyncExternalStore(
    (fn) => {
      clockListeners.add(fn);
      return () => clockListeners.delete(fn);
    },
    () => offsetMs,
    () => offsetMs,
  );

// ---------------------------------------------------------------- queries
async function fetchLesson(contextId: string): Promise<LessonQueryData> {
  const prev = queryClient.getQueryData<LessonQueryData>(lessonKey(contextId));
  const r = await callConditional(L.getLessonState, { contextId }, prev?.etag ?? null);
  if (r.notModified && prev) return keepWhilePending(contextId, prev);
  if (r.notModified) return fetchLessonFresh(contextId);
  learnOffset(r.data.serverNow, r.receivedAt);
  noteReceived(contextId, r.data, r);
  // A changed attendance stamp means someone (maybe another teacher) changed attendance.
  if (prev && prev.data.attendanceStamp !== r.data.attendanceStamp) void queryClient.invalidateQueries({ queryKey: ['classroom', 'roster', contextId] });
  return keepWhilePending(contextId, { etag: r.etag, data: r.data });
}

/**
 * A lesson read that answers while this device still has unsent commands (a refetch on focus or on
 * mount, a read that started before a tap) is older than the screen: keep the cached, optimistic
 * state. The outbox invalidates the lesson again once its queue is empty (D-045).
 */
function keepWhilePending(contextId: string, answer: LessonQueryData): LessonQueryData {
  if (getOutbox().getStatus().pending === 0) return answer;
  return queryClient.getQueryData<LessonQueryData>(lessonKey(contextId)) ?? answer;
}

async function fetchLessonFresh(contextId: string): Promise<LessonQueryData> {
  const r = await callConditional(L.getLessonState, { contextId }, null);
  if (r.notModified) throw new Error('unexpected 304');
  learnOffset(r.data.serverNow, r.receivedAt);
  noteReceived(contextId, r.data, r);
  return { etag: r.etag, data: r.data };
}

/** Pause polling while this device still has commands to send (they would be overwritten on screen). */
const pollInterval = () => (getOutbox().getStatus().pending > 0 ? false : POLL_MS);

/** Query options of the polled lesson state (exported for tests). */
export const lessonQueryOptions = (contextId: string | null) => ({
  queryKey: lessonKey(contextId ?? 'none'),
  queryFn: () => fetchLesson(contextId!),
  enabled: Boolean(contextId),
  refetchInterval: pollInterval,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: 'always' as const,
  staleTime: 0,
});

/**
 * Filling in End Lesson for a lesson that ended by itself (S37, D-218, `LateEndLesson`): its steps read
 * THAT lesson's state (sent by `lessonFillIn`), not today's polled one, which may be another lesson.
 */
export const LessonStateOverride = createContext<(LessonQueryData & { closedReview?: true }) | null>(null);

export function useLessonState(contextId: string | null) {
  const late = useContext(LessonStateOverride);
  const q = useQuery({ ...lessonQueryOptions(contextId), enabled: Boolean(contextId) && !late });
  return late ? ({ ...q, data: late } as typeof q) : q;
}

export function useActiveLessons(enabled: boolean) {
  return useQuery({ queryKey: activeLessonsKey, queryFn: () => call(L.activeLessons, {}), enabled, refetchInterval: 15_000, refetchOnWindowFocus: 'always' });
}

export function useLessonRoster(contextId: string | null, lessonId: string | null) {
  return useQuery({
    queryKey: rosterKey(contextId ?? 'none', lessonId),
    queryFn: () => call(L.lessonRoster, { contextId: contextId!, ...(lessonId ? { lessonId } : {}) }),
    enabled: Boolean(contextId),
    refetchOnWindowFocus: 'always',
  });
}

export function useRoutines(contextId: string | null) {
  return useQuery({ queryKey: routinesKey(contextId ?? 'none'), queryFn: () => call(L.lessonRoutines, { contextId: contextId! }), enabled: Boolean(contextId) });
}

/**
 * S25a (D-185): the groups shown in this lesson (the grouping module's lesson groups in the polled lesson
 * state: a saved option the teacher applied, shuffled or changed by hand), as a shortcut in the award
 * dialog. Only members on the lesson roster count; a group with none is left out. Nothing while no
 * groups are shown or the grouping module is off (the lesson state then has no groups). Classroom-safe:
 * group names, icons and members only, as on the group screen (GRP-7).
 */
export function useLessonGroups(contextId: string, roster: readonly { id: string }[]) {
  const st = useLessonState(contextId).data?.data.grouping ?? null;
  if (!st?.applied) return [];
  const here = new Set(roster.map((s) => s.id));
  return st.groups.map((g) => ({ id: g.id, name: g.name, icon: g.icon, memberIds: g.members.map((m) => m.id).filter((id) => here.has(id)) })).filter((g) => g.memberIds.length > 0);
}

// ---------------------------------------------------------------- commands
/** Refresh what a lesson command touches once the server accepted it. */
const refreshFor = (contextId: string | undefined): QueryKey[] =>
  contextId ? [lessonKey(contextId), ['classroom', 'roster', contextId], activeLessonsKey] : [['classroom', 'lesson'], ['classroom', 'roster'], activeLessonsKey];
export const endStepsOf = (payload: unknown) => (payload as { steps?: Record<string, unknown> } | null)?.steps;

/** An answer must be carried again, not just the key of the step. Keep unknown or invalid values for review. */
export function coversEndStep(key: string, old: unknown, next: unknown): boolean {
  if (old == null) return true;
  if (key === 'reflection') {
    const a = L.ReflectionStepInput.safeParse(old);
    const b = L.ReflectionStepInput.safeParse(next);
    if (a.success) return (a.data.rating === null || (b.success && b.data.rating !== null)) &&
      (!a.data.note || (b.success && Boolean(b.data.note)));
  } else if (key === 'secretStudents') {
    const a = SecretEndStepInput.safeParse(old);
    const b = SecretEndStepInput.safeParse(next);
    if (a.success) return (a.data.outcomes ?? []).every((answer) => b.success && b.data.outcomes?.some((candidate) =>
      candidate.selectionId === answer.selectionId &&
      (answer.expectedRevision === undefined || candidate.expectedRevision !== undefined) &&
      (answer.outcome === undefined || candidate.outcome !== undefined) &&
      (answer.note === undefined || candidate.note !== undefined) &&
      (answer.celebration === undefined || candidate.celebration !== undefined)));
  } else if (key === 'lessonGoal') {
    const a = LessonGoalEndInput.safeParse(old);
    const b = LessonGoalEndInput.safeParse(next);
    if (a.success) return a.data.outcome === null || (b.success && b.data.outcome !== null);
  } else if (key === 'assistantThanks') {
    const a = AssistantEndStepInput.safeParse(old);
    const b = AssistantEndStepInput.safeParse(next);
    if (a.success) return !a.data.thanked || (b.success && b.data.thanked);
  } else if (key === 'achievementsWellDone' && JSON.stringify(old) === '{}') return true;
  return false;
}

/** A complete receipt also settles explicit choices made about a refused draft. Other receipts need to carry the answers. */
const answersLesson: NonNullable<CommandInvalidation['settles']> = (op, old, receipt) => {
  if (op.type !== 'lesson.end') return false;
  const before = endStepsOf(old.payload);
  const next = endStepsOf(op.payload);
  if (!before || !next) return false;
  const skipped = (receipt?.result as { notApplied?: unknown } | null | undefined)?.notApplied;
  if (receipt?.ok && (skipped === undefined || (Array.isArray(skipped) && skipped.length === 0)) && op.reviewedEndIds?.includes(old.opId)) return true;
  return Object.entries(before).every(([key, value]) =>
    coversEndStep(key, value, Array.isArray(skipped) && skipped.includes(key) ? undefined : next[key]));
};
/** The words for deleting a refused end: it holds what the teacher typed. */
export const endRemoveWords = (op: OutboxOp, t: (key: MessageKey) => string) =>
  op.type === 'lesson.end' ? { label: t('lessonFillIn.deleteKept'), question: t('lessonFillIn.deleteKeptConfirm'), cancel: t('common.cancel') } : undefined;
/** The teacher menu's notices about lessons (`LessonNotices`): an accepted end takes its lesson off them. */
export const LESSON_NOTICES_KEY = ['sensitive', 'lessonNotices'] as const;
/** Listed in the lessons and attendance manifests. */
export const lessonInvalidation: CommandInvalidation = { prefix: 'lesson.', keys: (op) => [...refreshFor(op.contextId), ...(op.type === 'lesson.end' ? [LESSON_NOTICES_KEY] : [])], settles: answersLesson };
export const attendanceInvalidation: CommandInvalidation = { prefix: 'attendance.', keys: (op) => refreshFor(op.contextId) };

/** Change the cached lesson state right away (optimistic). The ETag is dropped so the next poll is a full read. */
export function patchLesson(contextId: string, fn: (l: LessonState) => LessonState) {
  queryClient.setQueryData<LessonQueryData>(lessonKey(contextId), (q) => (q?.data.lesson ? { etag: null, data: { ...q.data, lesson: fn(q.data.lesson) } } : q));
}

/** The lesson was cancelled (D-360): the cached state holds no lesson from now on, also before the next poll. */
export function dropLesson(contextId: string, lessonId: string) {
  queryClient.setQueryData<LessonQueryData>(lessonKey(contextId), (q) => (q?.data.lesson?.id === lessonId ? { etag: null, data: { ...q.data, lesson: null } } : q));
}

export function patchRoster(contextId: string, lessonId: string | null, fn: (s: RosterStudent) => RosterStudent) {
  queryClient.setQueryData<RosterData>(rosterKey(contextId, lessonId), (r) => (r ? { ...r, students: r.students.map(fn) } : r));
  queryClient.setQueryData<LessonQueryData>(lessonKey(contextId), (q) => (q ? { ...q, etag: null } : q));
}

/**
 * Queue a lesson command for this device's account (D-039). contextId/lessonId travel in the
 * envelope too, so the server can refuse anything aimed at another lesson (LES-4).
 */
export async function sendLessonCommand<T extends LessonCommandType>(type: T, payload: LessonCommandPayload<T>, reviewedEndIds?: readonly string[]): Promise<string> {
  const p = payload as { contextId: string; lessonId?: string };
  // Queued before anything is awaited, so it counts as pending at once (see sendCounterCommand).
  const queued = getOutbox().enqueue(type, payload, { contextId: p.contextId, lessonId: p.lessonId, reviewedEndIds });
  await queryClient.cancelQueries({ queryKey: lessonKey(p.contextId) });
  return queued;
}

/**
 * The keep-alive of an open End Lesson (S37, D-218): "Still teaching" as a best-effort signal, not a
 * classroom change worth keeping. Sent only while online, straight to the command endpoint (the same
 * command and server checks, never the outbox), and dropped silently on any failure (offline, network
 * error, refusal): it is never queued, counted as waiting, shown in Needs attention or replayed after
 * the lesson's end was queued. Resolves true when the server accepted it.
 */
export async function sendKeepAlive(p: { contextId: string; lessonId: string }): Promise<boolean> {
  return (await sendStillTeachingNow(p)).ok;
}

/** What a direct "Still teaching" got: accepted, refused (with the server's error), or not sent / no answer (`network`). */
export type StillTeachingOutcome = { ok: true } | { ok: false; network: true } | { ok: false; network: false; error: { code: string; reason?: string | undefined } | undefined };

/**
 * "Still teaching" sent now or not at all (S37, D-218): straight to the command endpoint while online,
 * never through the outbox (it only means something at this moment, so it is never queued or replayed).
 * The same command and server checks as a queued one.
 */
export async function sendStillTeachingNow(p: { contextId: string; lessonId: string }): Promise<StillTeachingOutcome> {
  if (!getOutbox().getStatus().online) return { ok: false, network: true };
  try {
    const r = await call(submitCommands, { commands: [{ opId: uuidv7(), type: 'lesson.stillTeaching', payload: p, contextId: p.contextId, lessonId: p.lessonId, clientTime: Date.now() }] });
    const res = r.results[0];
    return res?.ok ? { ok: true } : { ok: false, network: false, error: res?.error };
  } catch {
    return { ok: false, network: true };
  }
}

/** Resolves with the server's result for `opId` once it was accepted; rejects if it was refused. */
export function awaitCommand(opId: string): Promise<unknown> {
  const box = getOutbox();
  return new Promise((resolve, reject) => {
    const offOk = box.onSuccess((op, r) => {
      if (op.opId !== opId) return;
      cleanup();
      resolve(r.result);
    });
    const offStatus = box.subscribe(() => {
      const rejected = box.getStatus().rejected.find((o) => o.opId === opId);
      if (rejected) {
        cleanup();
        reject(Object.assign(new Error(rejected.error?.reason ?? rejected.error?.code ?? 'REJECTED'), { step: rejected.error?.step }));
      }
    });
    const cleanup = () => {
      offOk();
      offStatus();
    };
  });
}

// ---------------------------------------------------------------- a start or end that waits (S26b, D-190)
export type QueuedOutcome = { queued: true } | { queued: false; result: unknown };

/**
 * The server's result for a queued 'lesson.start' or 'lesson.end', or `{ queued: true }` as soon as it
 * cannot be sent now (this device is offline, or a try failed and waits for the next one). Rejects
 * when the server refused it. A queued command stays in the outbox and is sent, in order, when the
 * connection returns.
 */
export function awaitOrQueued(opId: string): Promise<QueuedOutcome> {
  const box = getOutbox();
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      offStatus();
      fn();
    };
    const check = () => {
      const s = box.getStatus();
      if (!s.online || s.failures > 0) finish(() => resolve({ queued: true }));
    };
    const offStatus = box.subscribe(check);
    awaitCommand(opId).then(
      (result) => finish(() => resolve({ queued: false, result })),
      (err: unknown) => finish(() => reject(err instanceof Error ? err : new Error(String(err)))),
    );
    check();
  });
}

export interface QueuedLessonOp {
  opId: string;
  createdAt: number;
  /** The lesson an end or a cancel is for (null for a start). */
  lessonId: string | null;
}

/** The start of a lesson in this class that waits in this account's outbox, or null. */
export const useQueuedStart = (contextId: string | null, ownerId: string | null) => useQueuedLessonOp('lesson.start', contextId, ownerId);

/**
 * The end of a lesson in this class that waits in this account's outbox, or null. After a reload
 * offline the device copy still shows that lesson running: the classroom shows the saved end instead
 * of its board (anything done on the board would be refused once the end is sent).
 */
export const useQueuedEnd = (contextId: string | null, ownerId: string | null) => useQueuedLessonOp('lesson.end', contextId, ownerId);

/** A "Cancel this lesson" that waits in this account's outbox (D-360): its card is shown instead of the board, like a waiting end. */
export const useQueuedCancel = (contextId: string | null, ownerId: string | null) => useQueuedLessonOp('lesson.cancel', contextId, ownerId);

function useQueuedLessonOp(type: 'lesson.start' | 'lesson.end' | 'lesson.cancel', contextId: string | null, ownerId: string | null): QueuedLessonOp | null {
  const [queued, setQueued] = useState<QueuedLessonOp | null>(null);
  // Every outbox change (a new status object), not only the count: an enqueue first counts as
  // reserved and then as stored, with the same count.
  const status = useSyncExternalStore(
    (fn) => getOutbox().subscribe(fn),
    () => getOutbox().getStatus(),
    () => null,
  );
  const pending = status?.pending ?? 0;
  useEffect(() => {
    let live = true;
    if (!contextId || !ownerId || pending === 0) {
      setQueued(null);
      return;
    }
    void getOutbox()
      .all()
      .then((ops) => {
        const op = ops.find((o) => o.type === type && o.state === 'pending' && o.ownerId === ownerId && o.contextId === contextId);
        if (live) setQueued((prev) => (op ? (prev?.opId === op.opId ? prev : { opId: op.opId, createdAt: op.createdAt, lessonId: op.lessonId ?? null }) : null));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [type, contextId, ownerId, pending, status]);
  return queued;
}
