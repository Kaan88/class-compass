// @vitest-environment jsdom
/**
 * Class Points on the classroom device (S38a, D-219, D-220; review fixes). Fictional data only.
 * - a give or Undo refreshes the give screen's list whatever the lesson id in its key (prefix match);
 * - a 30-second line is timed from when the answer arrived, not from the first render (D-220);
 * - choosing a group never ticks, counts or gives points to a child who is away.
 */
import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClassPointsLessonState, PointRule } from '../../src/shared/contracts/classPoints.ts';
import { MINUS_SHOWN_MS } from '../../src/shared/classPoints.ts';
import { en } from '../messages.ts';
import type { ClassroomContext } from '../../src/client/modules/types.ts';
import type { OutboxOp } from '../../src/client/lib/outbox.ts';

let outboxStatus: Record<string, unknown> = { pending: 1, rejected: [], online: true, retryAt: null };
const enqueue = vi.fn<(type: string, payload: unknown, meta: unknown) => string>(() => 'op-fictional-1');
vi.mock('../../src/client/lib/outbox-client.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/client/lib/outbox-client.ts')>();
  return { ...actual, getOutbox: () => ({ enqueue, getStatus: () => outboxStatus, subscribe: () => () => {}, onSuccess: () => () => {}, onResult: () => () => {} }) };
});
vi.mock('../../src/client/themes/index.tsx', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../src/client/themes/index.tsx')>()), playEvent: vi.fn() }));

const { queryClient } = await import('../../src/client/lib/queryClient.ts');
const { activeLessonsKey, lessonKey, lessonQueryOptions, receivedAtOf, rosterKey } = await import('../../src/client/modules/lessons/lessonClient.ts');
const { classPointsInvalidation, classPointsKey, forgetChanges, restoreAfterRefusedUndo, undoGive, useChanges, usePointsState, visibleChanges } = await import('../../src/client/modules/classPoints/classPointsClient.ts');
const { ClassPointsSlot } = await import('../../src/client/modules/classPoints/GiveScreen.tsx');

const CTX = 'context-fictional-1';
const LESSON = 'lesson-fictional-1';
const context = { id: CTX, modules: { classPoints: true } } as unknown as ClassroomContext;
const lesson = { id: LESSON, contextId: CTX } as never;

beforeEach(() => {
  enqueue.mockClear();
  forgetChanges();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity, refetchInterval: false, refetchOnMount: false } });
});
afterEach(() => {
  outboxStatus = { pending: 1, rejected: [], online: true, retryAt: null };
  cleanup();
  queryClient.clear();
});

describe('invalidation after a give or an Undo (CPT-1)', () => {
  it('marks the give screen query stale whatever lesson id its key ends in', () => {
    queryClient.setQueryData(classPointsKey(CTX, LESSON), { enabled: true, pointRules: [], gives: [] });
    queryClient.setQueryData(classPointsKey(CTX, null), { enabled: true, pointRules: [], gives: [] });
    queryClient.setQueryData(classPointsKey('other-context', LESSON), { enabled: true, pointRules: [], gives: [] });
    const keys = classPointsInvalidation.keys({ contextId: CTX, type: 'classPoints.give' } as OutboxOp);
    for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
    expect(queryClient.getQueryState(classPointsKey(CTX, LESSON))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(classPointsKey(CTX, null))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(classPointsKey('other-context', LESSON))?.isInvalidated).toBe(false);
    expect(keys).toContainEqual(lessonKey(CTX));
    expect(keys).toContainEqual(activeLessonsKey);
  });
});

describe('Undo is judged on the server (CPT-2)', () => {
  const batchId = '0190f0f0-0000-7000-8000-0000000000aa';

  it('the payload names the give only, offline or not (no tap time from the device)', async () => {
    for (const status of [{ online: true, pending: 0, retryAt: null }, { online: false, pending: 2, retryAt: 5 }]) {
      enqueue.mockClear();
      outboxStatus = { rejected: [], ...status };
      await undoGive({ contextId: CTX, lessonId: LESSON, batchId });
      expect(enqueue.mock.calls[0]![1]).toEqual({ contextId: CTX, lessonId: LESSON, batchId });
    }
  });

  it('a refused Undo makes the give list and the lesson state read again, so the give comes back', () => {
    queryClient.setQueryData(classPointsKey(CTX, LESSON), { enabled: true, pointRules: [], gives: [] });
    queryClient.setQueryData(lessonKey(CTX), { etag: null, data: {} });
    restoreAfterRefusedUndo(CTX);
    expect(queryClient.getQueryState(classPointsKey(CTX, LESSON))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(lessonKey(CTX))?.isInvalidated).toBe(true);
  });
});

describe('the 30-second line starts when the answer arrived (D-220)', () => {
  const change = (batchId: string, ageMs: number) => ({ batchId, label: { en: 'Did not listen' }, icon: 'star' as const, value: -1, studentIds: ['s1'], ageMs });

  it('a line seen first long after its answer is already gone or shorter, never a fresh 30 seconds', () => {
    const now = 1_000_000;
    // The answer came 29.5 s ago and the line was 1 s old then: it is over.
    expect(visibleChanges([change('late-box', 1000)], now, now - 29_500)).toEqual([]);
    // Answered 5 s ago at age 1 s: 24 s are left.
    expect(visibleChanges([change('fresh', 1000)], now, now - 5000)).toHaveLength(1);
    expect(visibleChanges([change('fresh', 1000)], now + 23_000, now - 5000)).toHaveLength(1);
    expect(visibleChanges([change('fresh', 1000)], now + 25_000, now - 5000)).toEqual([]);
    // A later answer carrying the same batch never moves its end.
    expect(visibleChanges([change('fresh', 20_000)], now + 25_000, now + 24_000)).toEqual([]);
    expect(MINUS_SHOWN_MS).toBe(30_000);
  });

  it('without an answer time the line counts from now (the tap on this device)', () => {
    expect(visibleChanges([change('tap', 0)], 5_000)).toHaveLength(1);
    expect(visibleChanges([change('tap', 0)], 5_000 + MINUS_SHOWN_MS + 1)).toEqual([]);
  });

  it('the stamp of the polled answer is looked up by the state object', () => {
    const s: ClassPointsLessonState = { totals: {}, recent: [], lastPlus: null, steps: [], reachedIds: {}, reached: [] };
    receivedAtOf.set(s, 123);
    expect(receivedAtOf.get({ ...s })).toBeUndefined();
    expect(receivedAtOf.get(s)).toBe(123);
  });
});

describe('a minus line keeps its end through real cache updates (CPT-8, D-220, Astra review 2026-11-30)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  const answer = (totals: Record<string, number>, ageMs: number) => ({
    lesson: { id: LESSON },
    serverNow: Date.now(),
    classPoints: {
      totals,
      recent: [{ batchId: 'minus-1', label: { en: 'Did not listen' }, icon: 'star', value: -1, studentIds: ['s1'], ageMs }],
      lastPlus: null,
      steps: [],
      reachedIds: {},
      reached: [],
    },
  });

  it('two real answers (the second changes the totals, so the cache copies the state) and a board mounted late still show an expired line as gone', async () => {
    outboxStatus = { pending: 0, rejected: [], online: true, retryAt: null };
    vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 });
    const bodies = [answer({ s1: 1 }, 1_000), answer({ s1: 1, s2: 2 }, 11_000)];
    let n = 0;
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(bodies[n++]), { status: 200, headers: { etag: `"e${n}"` } }));
    await queryClient.fetchQuery({ ...lessonQueryOptions(CTX), staleTime: 0 });
    vi.setSystemTime(1_010_000);
    await queryClient.fetchQuery({ ...lessonQueryOptions(CTX), staleTime: 0 });
    expect(n).toBe(2);
    // The line was 1 s old when the first answer came: it ends 29 s after that answer, whatever object the cache holds now.
    vi.setSystemTime(1_000_000 + 31_000);
    const late = renderHook(() => useChanges(usePointsState(CTX)), { wrapper });
    expect(late.result.current.shown).toEqual([]);
    // And at 20 s a board mounted then still shows it, with 9 s left.
    queryClient.clear();
    forgetChanges();
    vi.setSystemTime(2_000_000);
    n = 0;
    await queryClient.fetchQuery({ ...lessonQueryOptions(CTX), staleTime: 0 });
    vi.setSystemTime(2_000_000 + 10_000);
    await queryClient.fetchQuery({ ...lessonQueryOptions(CTX), staleTime: 0 });
    vi.setSystemTime(2_000_000 + 20_000);
    const early = renderHook(() => useChanges(usePointsState(CTX)), { wrapper });
    expect(early.result.current.shown.map((c) => c.batchId)).toEqual(['minus-1']);
  });
});

describe('a slow answer never lengthens a minus line (CPT-8, D-220, third pass 2026-11-30)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;

  it('an answer that left with 5 s of the line to run and took 10 s to arrive shows nothing more: the end counts from when the request left', async () => {
    outboxStatus = { pending: 0, rejected: [], online: true, retryAt: null };
    vi.useFakeTimers({ toFake: ['Date'], now: 3_000_000 });
    queryClient.clear();
    forgetChanges();
    const body = { lesson: { id: LESSON }, serverNow: 3_000_000, classPoints: { totals: {}, recent: [{ batchId: 'minus-slow', label: { en: 'Did not listen' }, icon: 'star', value: -1, studentIds: ['s1'], ageMs: 25_000 }], lastPlus: null, steps: [], reachedIds: {}, reached: [] } };
    // The network is slow: the answer arrives 10 s after the request left.
    vi.stubGlobal('fetch', async () => {
      vi.setSystemTime(3_010_000);
      return new Response(JSON.stringify(body), { status: 200, headers: { etag: '"slow"' } });
    });
    await queryClient.fetchQuery({ ...lessonQueryOptions(CTX), staleTime: 0 });
    // 2 s after arrival the line is already over (it was due to end 5 s after the request left); arrival time plus 5 s would still show it.
    vi.setSystemTime(3_012_000);
    const board = renderHook(() => useChanges(usePointsState(CTX)), { wrapper });
    expect(board.result.current.shown).toEqual([]);
  });

  it('a cached state that was never recorded at arrival gets no new 30 seconds from a late render', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 4_000_000 });
    queryClient.clear();
    forgetChanges();
    const state: ClassPointsLessonState = { totals: {}, recent: [{ batchId: 'minus-cached', label: { en: 'Did not listen' }, icon: 'star', value: -1, studentIds: ['s1'], ageMs: 0 }], lastPlus: null, steps: [], reachedIds: {}, reached: [] };
    expect(renderHook(() => useChanges(state), { wrapper }).result.current.shown).toEqual([]);
  });
});

describe('a group on the give screen leaves out the children who are away (CPT-3)', () => {
  const rule: PointRule = { id: 'rule-1', label: { en: 'Raised hand' }, icon: 'star', value: 1, archived: false };
  const student = (id: string, fullName: string, effective: 'present' | 'absent') => ({ id, fullName, initials: fullName.slice(0, 2), avatarHue: 10, daily: null, exception: null, effective });

  it('does not tick, count or give to an absent member of a chosen group', async () => {
    queryClient.setQueryData(classPointsKey(CTX, LESSON), { enabled: true, pointRules: [rule], gives: [] });
    queryClient.setQueryData(rosterKey(CTX, LESSON), {
      localDate: '2026-11-30',
      attendanceEnabled: true,
      students: [student('s1', 'Ada Example', 'present'), student('s2', 'Ben Example', 'absent'), student('s3', 'Cem Example', 'present')],
    });
    queryClient.setQueryData(lessonKey(CTX), {
      etag: null,
      data: {
        grouping: {
          applied: true,
          arrangementId: null,
          groupingId: null,
          upperCaseNames: false,
          notPlaced: [],
          excludedCount: 0,
          notPlacedCount: 0,
          groups: [{ id: 'g1', name: { en: 'Blue team' }, icon: 'star', members: ['s1', 's2', 's3'].map((id) => ({ id, fullName: id, initials: id, avatarHue: 1, role: null })) }],
        },
      },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <ClassPointsSlot context={context} lesson={lesson} presentation="dock" />
      </QueryClientProvider>,
    );
    const group = await screen.findByTestId('points-group');
    expect(group.textContent).toContain(en['classPoints.children_other'].replace('{count}', '2'));
    fireEvent.click(group);
    expect(screen.getByTestId('points-picked').textContent).toBe(en['classPoints.picked'].replace('{count}', '2'));
    const boxes = screen.getAllByTestId('points-student') as HTMLInputElement[];
    expect(boxes.map((b) => b.checked)).toEqual([true, false, true]);
    expect(group.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('points-rule'));
    await vi.waitFor(() => expect(enqueue).toHaveBeenCalled());
    const payload = enqueue.mock.calls[0]![1] as { studentIds: string[] };
    expect([...payload.studentIds].sort()).toEqual(['s1', 's3']);
  });
});

describe('the give screen’s receipt (CPT-1, CPT-8, D-220, Astra review 2026-11-30)', () => {
  const plus: PointRule = { id: 'rule-plus', label: { en: 'Raised hand' }, icon: 'star', value: 1, archived: false };
  const minus: PointRule = { id: 'rule-minus', label: { en: 'Did not listen' }, icon: 'bell', value: -1, archived: false };
  const student = (id: string, fullName: string) => ({ id, fullName, initials: fullName.slice(0, 2), avatarHue: 10, daily: null, exception: null, effective: 'present' as const });
  const open = async () => {
    queryClient.setQueryData(classPointsKey(CTX, LESSON), { enabled: true, pointRules: [plus, minus], gives: [] });
    queryClient.setQueryData(rosterKey(CTX, LESSON), { localDate: '2026-11-30', attendanceEnabled: false, students: [student('s1', 'Ada Example'), student('s2', 'Ben Example')] });
    queryClient.setQueryData(lessonKey(CTX), { etag: null, data: { grouping: null, classPoints: null } });
    render(
      <QueryClientProvider client={queryClient}>
        <ClassPointsSlot context={context} lesson={lesson} presentation="dock" />
      </QueryClientProvider>,
    );
    await screen.findAllByTestId('points-student');
  };
  const tick = (ids: string[]) => {
    const boxes = screen.getAllByTestId('points-student') as HTMLInputElement[];
    ids.forEach((id) => fireEvent.click(boxes[['s1', 's2'].indexOf(id)]!));
  };

  it('a give carries the rule value shown at the tap, so a rule changed in the meantime is refused by the server', async () => {
    await open();
    tick(['s1']);
    fireEvent.click(screen.getAllByTestId('points-rule').find((b) => b.getAttribute('data-sign') === 'plus')!);
    await vi.waitFor(() => expect(enqueue).toHaveBeenCalled());
    expect(enqueue.mock.calls[0]![1]).toMatchObject({ ruleId: 'rule-plus', ruleValue: 1, studentIds: ['s1'] });
  });

  it('a minus is received without a name or the rule in the banner (the live list below says who); a plus names who got it', async () => {
    await open();
    tick(['s1', 's2']);
    fireEvent.click(screen.getAllByTestId('points-rule').find((b) => b.getAttribute('data-sign') === 'minus')!);
    const receipt = await screen.findByTestId('points-result-text');
    expect(receipt.textContent).toBe(en['classPoints.savedNeutral']);
    expect(screen.getByTestId('points-result').textContent).not.toContain('Ada');
    expect(screen.getByTestId('points-result').textContent).not.toContain('Did not listen');
    // The give screen's own list (the rule 7 exception) is where the named line is.
    expect(screen.getByTestId('points-given').textContent).toContain('Ada Example');
    cleanup();
    queryClient.clear();
    enqueue.mockClear();
    await open();
    tick(['s1', 's2']);
    fireEvent.click(screen.getAllByTestId('points-rule').find((b) => b.getAttribute('data-sign') === 'plus')!);
    expect((await screen.findByTestId('points-result-text')).textContent).toContain('Ada Example, Ben Example');
    // One child's line taken back in the teacher area: the next read of the list drops it, and the receipt follows the live list.
    const gives = queryClient.getQueryData<{ gives: Array<{ batchId: string; studentIds: string[] }> }>(classPointsKey(CTX, LESSON))!.gives;
    queryClient.setQueryData(classPointsKey(CTX, LESSON), { enabled: true, pointRules: [plus, minus], gives: [{ ...gives[0]!, studentIds: ['s2'], undoable: true, label: plus.label, icon: 'star', ruleId: plus.id, value: 1 }] });
    await vi.waitFor(() => expect(screen.getByTestId('points-result-text').textContent).not.toContain('Ada'));
    expect(screen.getByTestId('points-result-text').textContent).toContain('Ben Example');
  });
});
