// @vitest-environment jsdom
/**
 * Class Points reward steps on the classroom device (S38b, D-221, D-224). Fictional data only.
 * - CPT-4: a step is celebrated once per browser: the tap predicts it, the poll that brings the same cue plays nothing;
 * - CPT-18: a cue is queued only while it is fresh, an old one is only marked as played; several wait in line;
 * - a minus, a give below the number and a step already reached are not predicted.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ClassPointsLessonState, PointRule } from '../../src/shared/contracts/classPoints.ts';
import type { ReachedCue } from '../../src/shared/contracts/classPointsSteps.ts';
import { REACHED_CUE_FRESH_MS } from '../../src/shared/classPoints.ts';

const enqueue = vi.fn<(type: string, payload: unknown, meta: unknown) => Promise<string>>(async () => 'batch-fictional-1');
vi.mock('../../src/client/lib/outbox-client.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/client/lib/outbox-client.ts')>();
  return { ...actual, getOutbox: () => ({ enqueue, getStatus: () => ({ pending: 1, rejected: [], online: true, retryAt: null }), subscribe: () => () => {}, onSuccess: () => () => {}, onResult: () => () => {} }) };
});
const playEvent = vi.fn();
vi.mock('../../src/client/themes/index.tsx', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../src/client/themes/index.tsx')>()), playEvent }));

const { queryClient } = await import('../../src/client/lib/queryClient.ts');
const { lessonKey } = await import('../../src/client/modules/lessons/lessonClient.ts');
const { forgetChanges, giveToStudents } = await import('../../src/client/modules/classPoints/classPointsClient.ts');
const { acceptPolledCues, enqueueCelebration, forgetCelebrations, useCelebration } = await import('../../src/client/modules/classPoints/stepCelebrations.ts');

const CTX = 'context-fictional-1';
const LESSON = 'lesson-fictional-1';
const STEP = { id: 'step-1', threshold: 3, kind: 'privilege' as const, label: { en: 'Sit next to a friend' } };
const rule = (value: number): PointRule => ({ id: `rule-${value}`, label: { en: 'Great idea' }, icon: 'star', value, archived: false });
const cue = (over: Partial<ReachedCue> = {}): ReachedCue => ({ key: 'b1:s1:step-1', batchId: 'b1', studentId: 's1', stepId: 'step-1', kind: 'privilege', threshold: 3, label: STEP.label, ageMs: 0, ...over });
const putState = (over: Partial<ClassPointsLessonState> = {}) =>
  queryClient.setQueryData(lessonKey(CTX), { etag: null, data: { classPoints: { totals: { s1: 2 }, recent: [], lastPlus: null, steps: [STEP], reachedIds: {}, reached: [], ...over } } });
const waiting = () => renderHook(() => useCelebration(CTX)).result;

beforeEach(() => {
  enqueue.mockClear();
  playEvent.mockClear();
  forgetChanges();
  forgetCelebrations();
  window.sessionStorage.clear();
});
afterEach(() => queryClient.clear());

describe('the tap predicts the step it reaches (CPT-4, D-224)', () => {
  it('a plus that lifts a child to the number is celebrated at the tap, with no small point cue, and the cached state knows the row', async () => {
    putState();
    const view = waiting();
    const opId = await giveToStudents({ contextId: CTX, lessonId: LESSON, rule: rule(1), studentIds: ['s1', 's2'] });
    expect(view.current.item).toMatchObject({ key: `${opId}:s1:step-1`, studentId: 's1', threshold: 3, kind: 'privilege' });
    expect(playEvent).not.toHaveBeenCalled();
    const cached = queryClient.getQueryData<{ data: { classPoints: ClassPointsLessonState } }>(lessonKey(CTX))!.data.classPoints;
    expect(cached.reachedIds).toEqual({ s1: ['step-1'] });
    // The poll that brings the same cue plays nothing (the key was played at the tap).
    act(() => view.current.done());
    act(() => acceptPolledCues(CTX, [cue({ key: `${opId}:s1:step-1`, batchId: opId })], Date.now()));
    expect(view.current.item).toBeNull();
  });

  it('a minus, a plus below the number and a step the child already has are quiet; a plain plus keeps its small cue', async () => {
    putState({ totals: { s1: 5 }, reachedIds: { s1: ['step-1'] } });
    const view = waiting();
    await giveToStudents({ contextId: CTX, lessonId: LESSON, rule: rule(1), studentIds: ['s1'] });
    expect(view.current.item).toBeNull();
    expect(playEvent).toHaveBeenCalledWith('pointAwarded');
    putState({ totals: { s1: 1 } });
    playEvent.mockClear();
    await giveToStudents({ contextId: CTX, lessonId: LESSON, rule: rule(1), studentIds: ['s1'] });
    expect(view.current.item).toBeNull();
    putState({ totals: { s1: 3 } });
    await giveToStudents({ contextId: CTX, lessonId: LESSON, rule: rule(-1), studentIds: ['s1'] });
    expect(view.current.item).toBeNull();
  });
});

describe('the poll brings a step another device reached (CPT-18, D-224)', () => {
  it('a fresh cue is shown once; the same key again, or after the queue was lost, plays nothing', () => {
    const view = waiting();
    act(() => acceptPolledCues(CTX, [cue()], 1_000, 1_000));
    expect(view.current.item?.key).toBe('b1:s1:step-1');
    act(() => view.current.done());
    act(() => acceptPolledCues(CTX, [cue()], 2_000, 2_000));
    expect(view.current.item).toBeNull();
    // A new page of the same browser session: the queue is gone, the played keys stay in sessionStorage.
    const kept = window.sessionStorage.getItem('cc.classPoints.celebrated');
    expect(kept).toContain('b1:s1:step-1');
    forgetCelebrations();
    window.sessionStorage.setItem('cc.classPoints.celebrated', kept!);
    act(() => acceptPolledCues(CTX, [cue()], 3_000, 3_000));
    expect(view.current.item).toBeNull();
  });

  it('a cue that was already old when this device got it, or went stale on the way, is only marked as played', () => {
    const view = waiting();
    act(() => acceptPolledCues(CTX, [cue({ key: 'old', ageMs: REACHED_CUE_FRESH_MS + 1 })], 1_000, 1_000));
    expect(view.current.item).toBeNull();
    // Fresh when answered (age 5 s) but the device handles it 11 s later (a tab that slept): over the limit.
    act(() => acceptPolledCues(CTX, [cue({ key: 'slept', ageMs: 5_000 })], 1_000, 12_000));
    expect(view.current.item).toBeNull();
    // At the limit it still plays; and an old key stays quiet even if it comes again fresh.
    act(() => acceptPolledCues(CTX, [cue({ key: 'edge', ageMs: REACHED_CUE_FRESH_MS })], 1_000, 1_000));
    expect(view.current.item?.key).toBe('edge');
    act(() => view.current.done());
    act(() => acceptPolledCues(CTX, [cue({ key: 'old', ageMs: 0 })], 1_000, 1_000));
    expect(view.current.item).toBeNull();
  });

  it('several wait in line and are shown one after another, each only on the board of its own class', () => {
    const view = waiting();
    const other = renderHook(() => useCelebration('another-context')).result;
    const base = cue();
    act(() => {
      enqueueCelebration({ ...base, key: 'k1', contextId: CTX });
      enqueueCelebration({ ...base, key: 'k2', studentId: 's2', contextId: CTX });
      enqueueCelebration({ ...base, key: 'k3', contextId: 'another-context' });
    });
    expect(enqueueCelebration({ ...base, key: 'k1', contextId: CTX })).toBe(false);
    expect(view.current.item?.key).toBe('k1');
    expect(other.current.item?.key).toBe('k3');
    act(() => view.current.done());
    expect(view.current.item?.key).toBe('k2');
    act(() => view.current.done());
    expect(view.current.item).toBeNull();
  });

  it('works without sessionStorage (a blocked browser): the in-memory list still stops a repeat', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    try {
      const base = cue({ key: 'blocked' });
      expect(enqueueCelebration({ ...base, contextId: CTX })).toBe(true);
      expect(enqueueCelebration({ ...base, contextId: CTX })).toBe(false);
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });
});
