// @vitest-environment jsdom
/**
 * Class Points reward steps on the classroom device (S38b, D-221, D-224). Fictional data only.
 * - CPT-4: a step is celebrated once per tab: the tap predicts it, the poll that brings the same cue plays nothing;
 * - CPT-18: a cue is queued only while it is fresh, an old one is only marked as played; the steps of one give are
 *   ONE card; a cue from the poll closes by itself, the giving tab's waits for OK; an Undo drops what is still in line;
 *   a step this tab predicted is not celebrated again when another device's give brings the same child and step;
 * - a minus, a give below the number and a step already reached are not predicted.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import type { BoardWatcherProps } from '../../src/client/modules/types.ts';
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
vi.mock('../../src/client/themes/Celebration.tsx', () => ({ CELEBRATION_MS: 1_000, celebrate: vi.fn() }));
vi.mock('../../src/client/ui/Students.tsx', () => ({ Avatar: () => null }));
vi.mock('../../src/client/modules/lessons/lessonClient.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/modules/lessons/lessonClient.ts')>()),
  useLessonState: () => ({ data: { data: { lesson: { id: LESSON }, ...(lessonState === undefined ? {} : { classPoints: lessonState }) } } }),
  useLessonRoster: () => ({ data: rosterLoaded ? { students: [{ id: 's1', fullName: 'Ada Kurgu' }, { id: 's2', fullName: 'Bora Kurgu' }] } : undefined }),
}));
vi.mock('../../src/client/modules/classPoints/CharacterChooser.tsx', () => ({
  CharacterChooser: ({ studentId, lessonId, onClose, onChosen }: { studentId: string; lessonId: string; onClose: () => void; onChosen: () => void }) => (
    <>
      <div data-testid="embedded-chooser">{lessonId}/{studentId}</div>
      <button type="button" onClick={onChosen}>Confirm test choice</button>
      <button type="button" onClick={onClose}>Cancel test choice</button>
    </>
  ),
}));

/** What the mocked polled lesson state carries as `classPoints` (undefined: nothing, as before the poll answered). */
let lessonState: unknown;
/** False: the roster has not arrived yet (a board that has only just opened). */
let rosterLoaded = true;

const { queryClient } = await import('../../src/client/lib/queryClient.ts');
const { lessonKey } = await import('../../src/client/modules/lessons/lessonClient.ts');
const { forgetChanges, giveToStudents, undoGive } = await import('../../src/client/modules/classPoints/classPointsClient.ts');
const celebration = await import('../../src/client/themes/Celebration.tsx');
const cele = await import('../../src/client/modules/classPoints/stepCelebrations.ts');
const { acceptPolledCues: acceptCues, confirmedUndo, claimFanfare, dropCelebrations, dropContext, enqueueCelebration: enqueue1, enqueueCelebrations, forgetCelebrations, markDisplayed, noteCues, PLAYED_TTL_MS, reconcileWaiting, rememberLocalBatch, settleLocalBatch, useCelebration } = cele;
const { StepCelebrationWatcher } = await import('../../src/client/modules/classPoints/StepCelebration.tsx');

const CTX = 'context-fictional-1';
const LESSON = 'lesson-fictional-1';
const STEP = { id: 'step-1', threshold: 3, kind: 'privilege' as const, label: { en: 'Sit next to a friend' } };
const rule = (value: number): PointRule => ({ id: `rule-${value}`, label: { en: 'Great idea' }, icon: 'star', value, archived: false });
const cue = (over: Partial<ReachedCue> = {}): ReachedCue => ({ key: 'b1:s1:step-1', batchId: 'b1', studentId: 's1', stepId: 'step-1', kind: 'privilege', threshold: 3, label: STEP.label, ageMs: 0, ...over });
const putState = (over: Partial<ClassPointsLessonState> = {}) =>
  queryClient.setQueryData(lessonKey(CTX), { etag: null, data: { classPoints: { totals: { s1: 2 }, recent: [], lastPlus: null, steps: [STEP], reachedIds: {}, reached: [], ...over } } });
const waiting = () => renderHook(() => useCelebration(CTX, LESSON)).result;
/** An answer that left at `at` and arrived at `receivedAt`, accepted at `now` (the watcher's effect). */
/** The times of the tests are small offsets from this test's start (the stores forget by real expiry). */
let t0 = 0;
const acceptPolledCues = (ctx: string, cues: ReachedCue[], receivedAt: number, now: number = receivedAt, requestedAt: number = receivedAt) => {
  noteCues(cues, { requestedAt: t0 + requestedAt, receivedAt: t0 + receivedAt });
  acceptCues(ctx, LESSON, cues, t0 + now);
};
const enqueueCelebration = (item: Parameters<typeof enqueue1>[0] extends infer T ? Omit<T & object, 'lessonId'> & { lessonId?: string } : never, now?: number) => enqueue1({ lessonId: LESSON, ...item } as Parameters<typeof enqueue1>[0], now === undefined ? undefined : t0 + now);
const keysOf = (view: { current: { items: Array<{ key: string }> } }) => view.current.items.map((i) => i.key);

beforeEach(() => {
  t0 = Date.now();
  enqueue.mockClear();
  playEvent.mockClear();
  forgetChanges();
  forgetCelebrations();
  lessonState = undefined;
  rosterLoaded = true;
  window.sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  queryClient.clear();
});

describe('the tap predicts the step it reaches (CPT-4, D-224)', () => {
  it('a plus that lifts a child to the number is celebrated at the tap, with no small point cue, and the cached state knows the row', async () => {
    putState();
    const view = waiting();
    const opId = await giveToStudents({ contextId: CTX, lessonId: LESSON, rule: rule(1), studentIds: ['s1', 's2'] });
    expect(view.current.items).toMatchObject([{ key: `${opId}:s1:step-1`, studentId: 's1', threshold: 3, kind: 'privilege' }]);
    // The giving tab's card waits for OK (it did not come from the poll).
    expect(view.current.items[0]!.auto).toBeFalsy();
    expect(playEvent).not.toHaveBeenCalled();
    const cached = queryClient.getQueryData<{ data: { classPoints: ClassPointsLessonState } }>(lessonKey(CTX))!.data.classPoints;
    expect(cached.reachedIds).toEqual({ s1: ['step-1'] });
    // The poll that brings the same cue plays nothing (the key was played at the tap).
    act(() => view.current.done());
    act(() => acceptPolledCues(CTX, [cue({ key: `${opId}:s1:step-1`, batchId: opId })], 0));
    expect(view.current.items).toEqual([]);
  });

  it('a minus, a plus below the number and a step the child already has are quiet; a plain plus keeps its small cue', async () => {
    putState({ totals: { s1: 5 }, reachedIds: { s1: ['step-1'] } });
    const view = waiting();
    await giveToStudents({ contextId: CTX, lessonId: LESSON, rule: rule(1), studentIds: ['s1'] });
    expect(view.current.items).toEqual([]);
    expect(playEvent).toHaveBeenCalledWith('pointAwarded');
    putState({ totals: { s1: 1 } });
    playEvent.mockClear();
    await giveToStudents({ contextId: CTX, lessonId: LESSON, rule: rule(1), studentIds: ['s1'] });
    expect(view.current.items).toEqual([]);
    putState({ totals: { s1: 3 } });
    await giveToStudents({ contextId: CTX, lessonId: LESSON, rule: rule(-1), studentIds: ['s1'] });
    expect(view.current.items).toEqual([]);
  });

  it('a reach the tap could not predict (stale totals) still has "Choose now": the confirmed cue of this tab’s own batch is local, not remote (D-223 second review)', async () => {
    // Another board gave since this phone's last poll: the cached total (0) says this plus reaches nothing.
    putState({ totals: { s1: 0 }, steps: [{ ...STEP, threshold: 3, kind: 'character', hasPictures: true }] });
    const view = waiting();
    const opId = await giveToStudents({ contextId: CTX, lessonId: LESSON, rule: rule(1), studentIds: ['s1'] });
    expect(view.current.items).toEqual([]); // nothing predicted
    // The poll brings the confirmed cue for the batch this tab sent, while it is fresh.
    act(() => acceptPolledCues(CTX, [cue({ key: `${opId}:s1:step-1`, batchId: opId, kind: 'character', ageMs: 500 })], 1_000));
    expect(view.current.items).toMatchObject([{ key: `${opId}:s1:step-1`, studentId: 's1' }]);
    expect(view.current.items[0]!.auto).toBeFalsy(); // it waits for OK and offers Choose now, like a predicted one
    // And a cue of a batch this tab did not send stays remote.
    act(() => view.current.done());
    act(() => acceptPolledCues(CTX, [cue({ key: 'theirs:s2:step-1', batchId: 'theirs', studentId: 's2' })], 1_000, 1_000));
    expect(view.current.items[0]!.auto).toBe(true);
  });

  it('third pass M3: the age gate applies to this tab own give too: a confirmation that arrives long after the tap is only marked as played', async () => {
    putState({ totals: { s1: 0 }, steps: [{ ...STEP, threshold: 3, kind: 'character', hasPictures: true }] });
    const view = waiting();
    const opId = await giveToStudents({ contextId: CTX, lessonId: LESSON, rule: rule(1), studentIds: ['s1'] });
    // An offline give uploaded late: the cue is older than the freshness limit when it comes.
    act(() => acceptPolledCues(CTX, [cue({ key: `${opId}:s1:step-1`, batchId: opId, kind: 'character', ageMs: REACHED_CUE_FRESH_MS + 1_000 })], 1_000));
    expect(view.current.items).toEqual([]);
    // And it stays played: the same cue again plays nothing either.
    act(() => acceptPolledCues(CTX, [cue({ key: `${opId}:s1:step-1`, batchId: opId, kind: 'character', ageMs: 0 })], 2_000));
    expect(view.current.items).toEqual([]);
  });

  it('an Undo drops what the give reached while it is still waiting in line (L2)', async () => {
    putState();
    const view = waiting();
    // Something else is on the screen first, so the give's card is still queued behind it.
    act(() => {
      enqueueCelebration({ ...cue({ key: 'earlier', batchId: 'earlier' }), contextId: CTX });
    });
    const opId = await giveToStudents({ contextId: CTX, lessonId: LESSON, rule: rule(1), studentIds: ['s1'] });
    expect(keysOf(view)).toEqual(['earlier']);
    await undoGive({ contextId: CTX, lessonId: LESSON, batchId: opId });
    act(() => view.current.done());
    expect(view.current.items).toEqual([]);
  });
});

describe('the poll brings a step another device reached (CPT-18, D-224)', () => {
  it('a fresh cue is shown once and closes by itself; the same key again, or after the queue was lost, plays nothing', () => {
    const view = waiting();
    act(() => acceptPolledCues(CTX, [cue()], 1_000, 1_000));
    expect(keysOf(view)).toEqual(['b1:s1:step-1']);
    expect(view.current.items[0]!.auto).toBe(true);
    act(() => view.current.done());
    act(() => acceptPolledCues(CTX, [cue()], 2_000, 2_000));
    expect(view.current.items).toEqual([]);
    // A new page of the same tab: the queue is gone, the played keys stay in sessionStorage.
    const kept = window.sessionStorage.getItem('cc.classPoints.celebrated');
    expect(kept).toContain('b1:s1:step-1');
    forgetCelebrations();
    window.sessionStorage.setItem('cc.classPoints.celebrated', kept!);
    act(() => acceptPolledCues(CTX, [cue()], 3_000, 3_000));
    expect(view.current.items).toEqual([]);
  });

  it('a cue that was already old when this device got it, or went stale on the way, is only marked as played', () => {
    const view = waiting();
    act(() => acceptPolledCues(CTX, [cue({ key: 'old', ageMs: REACHED_CUE_FRESH_MS + 1 })], 1_000, 1_000));
    expect(view.current.items).toEqual([]);
    // Fresh when answered (age 5 s) but the device handles it 11 s later (a tab that slept): over the limit.
    act(() => acceptPolledCues(CTX, [cue({ key: 'slept', ageMs: 5_000 })], 1_000, 12_000));
    expect(view.current.items).toEqual([]);
    // At the limit it still plays; and an old key stays quiet even if it comes again fresh.
    act(() => acceptPolledCues(CTX, [cue({ key: 'edge', ageMs: REACHED_CUE_FRESH_MS })], 1_000, 1_000));
    expect(keysOf(view)).toEqual(['edge']);
    act(() => view.current.done());
    act(() => acceptPolledCues(CTX, [cue({ key: 'old', ageMs: 0 })], 1_000, 1_000));
    expect(view.current.items).toEqual([]);
  });

  it('the steps of one give are ONE card (every child and step of that batch), the next give comes after it, each only on the board of its own class (M2)', () => {
    const view = waiting();
    const other = renderHook(() => useCelebration('another-context', LESSON)).result;
    act(() => {
      acceptPolledCues(CTX, [cue({ key: 'g1:s1:a', batchId: 'g1', stepId: 'a' }), cue({ key: 'g1:s2:a', batchId: 'g1', studentId: 's2', stepId: 'a' }), cue({ key: 'g1:s3:b', batchId: 'g1', studentId: 's3', stepId: 'b', threshold: 5 })], 1_000, 1_000);
      acceptPolledCues(CTX, [cue({ key: 'g2:s1:b', batchId: 'g2', stepId: 'b', threshold: 5 })], 1_000, 1_000);
      enqueueCelebration({ ...cue({ key: 'k3', batchId: 'g3' }), contextId: 'another-context' });
    });
    expect(keysOf(view)).toEqual(['g1:s1:a', 'g1:s2:a', 'g1:s3:b']);
    expect(other.current.items.map((i) => i.key)).toEqual(['k3']);
    expect(enqueueCelebration({ ...cue({ key: 'g1:s1:a', batchId: 'g1' }), contextId: CTX })).toBe(false);
    act(() => view.current.done());
    expect(keysOf(view)).toEqual(['g2:s1:b']);
    act(() => view.current.done());
    expect(view.current.items).toEqual([]);
  });

  it('a step this tab predicted a moment ago is not celebrated again when another device gives the same child and step (L1)', () => {
    const view = waiting();
    act(() => {
      enqueueCelebration({ ...cue({ key: 'mine:s1:step-1', batchId: 'mine' }), contextId: CTX }, 10_000);
    });
    act(() => view.current.done());
    // The other device's give reached it first on the server: its cue names another batch for the same child and step.
    act(() => acceptPolledCues(CTX, [cue({ key: 'theirs:s1:step-1', batchId: 'theirs' })], 12_000, 12_000));
    expect(view.current.items).toEqual([]);
    // Another child is not confused with it.
    act(() => acceptPolledCues(CTX, [cue({ key: 'elsewhere:s2:step-1', batchId: 'elsewhere', studentId: 's2' })], 12_500, 12_500));
    expect(keysOf(view)).toEqual(['elsewhere:s2:step-1']);
    act(() => view.current.done());
    // After the window the same pair counts as new again.
    act(() => acceptPolledCues(CTX, [cue({ key: 'later:s1:step-1', batchId: 'later' })], 40_000, 40_000));
    expect(keysOf(view)).toEqual(['later:s1:step-1']);
  });

  it('dropCelebrations takes a give out of the line and leaves the others (L2)', () => {
    const view = waiting();
    act(() => {
      acceptPolledCues(CTX, [cue({ key: 'g1:s1:a', batchId: 'g1' }), cue({ key: 'g2:s2:a', batchId: 'g2', studentId: 's2' })], 1_000, 1_000);
      dropCelebrations('g1');
    });
    expect(keysOf(view)).toEqual(['g2:s2:a']);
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

describe('CPT-12: choosing from a character celebration', () => {
  const renderBoard = (locale: 'en' | 'tr' = 'en') => render(
    <I18nProvider locale={locale}>
      <StepCelebrationWatcher context={{ id: CTX } as BoardWatcherProps['context']} layoutSource="default" />
    </I18nProvider>,
  );
  const character = { ...cue({ kind: 'character' }), contextId: CTX, hasPictures: true };
  beforeEach(() => {
    lessonState = { totals: {}, recent: [], lastPlus: null, steps: [], reachedIds: {}, reached: [] }; // the module is on
  });

  it('opens the chooser once per child across steps, marks a confirmed child done and refocuses the card', () => {
    enqueueCelebration(character);
    enqueueCelebration({ ...character, key: 'b1:s2:step-1', studentId: 's2' });
    enqueueCelebration({ ...character, key: 'b1:s2:step-2', studentId: 's2', stepId: 'step-2', threshold: 4 });
    renderBoard();
    fireEvent.click(screen.getByRole('button', { name: 'Choose now: Bora Kurgu' }));
    expect(screen.getByTestId('embedded-chooser').textContent).toBe(`${LESSON}/s2`);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm test choice' }));
    expect(document.activeElement).toBe(screen.getByTestId('step-celebration-card'));
    expect(screen.getByText('Bora Kurgu chose a character')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Choose now: Bora Kurgu' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Choose now: Ada Kurgu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel test choice' }));
    expect(screen.getByRole('button', { name: 'Choose now: Ada Kurgu' })).toBeTruthy();
    expect(screen.queryByText('Ada Kurgu chose a character')).toBeNull();
  });

  it('Later dismisses the giving tab in Turkish; a card another device brought also offers Choose now (D-223 second review), and an untouched one closes itself', () => {
    enqueueCelebration(character);
    const local = renderBoard('tr');
    expect(screen.getByRole('button', { name: 'Şimdi seç' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sonra' }));
    expect(screen.queryByTestId('step-celebration')).toBeNull();
    local.unmount();
    vi.useFakeTimers();
    try {
      enqueueCelebration({ ...character, key: 'another-batch:s1:step-1', batchId: 'another-batch', auto: true });
      renderBoard();
      expect(screen.getByText('A new character reward!')).toBeTruthy();
      // The child may walk up to the celebrating board.
      expect(screen.getByRole('button', { name: 'Choose now' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Later' })).toBeTruthy();
      act(() => vi.advanceTimersByTime(5_000));
      expect(screen.queryByTestId('step-celebration')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('starting to choose on a card another device brought stops its timer for good; Later then closes it', () => {
    vi.useFakeTimers();
    try {
      enqueueCelebration({ ...character, key: 'remote:s1:step-1', batchId: 'remote', auto: true });
      enqueueCelebration({ ...character, key: 'remote:s2:step-1', batchId: 'remote', studentId: 's2', auto: true });
      renderBoard();
      act(() => vi.advanceTimersByTime(3_000));
      fireEvent.click(screen.getByRole('button', { name: 'Choose now: Ada Kurgu' }));
      expect(screen.getByTestId('embedded-chooser').textContent).toBe(`${LESSON}/s1`);
      act(() => vi.advanceTimersByTime(60_000));
      expect(screen.getByTestId('embedded-chooser')).toBeTruthy();
      // Back to the card without choosing: the timer does not start again.
      fireEvent.click(screen.getByRole('button', { name: 'Cancel test choice' }));
      act(() => vi.advanceTimersByTime(60_000));
      expect(screen.getByTestId('step-celebration-card')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Later' }));
      expect(screen.queryByTestId('step-celebration')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not offer Choose now when the predicted step has no live picture', async () => {
    putState({ steps: [{ ...STEP, kind: 'character', hasPictures: false }] });
    await giveToStudents({ contextId: CTX, lessonId: LESSON, rule: rule(1), studentIds: ['s1'] });
    renderBoard();
    expect(screen.getByTestId('step-celebration-step').getAttribute('data-kind')).toBe('character');
    expect(screen.queryByRole('button', { name: 'Choose now' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Great!' })).toBeTruthy();
  });
});

describe('second review (Astra, 2026-11-30): the celebration queue (CPT-4, CPT-18, D-224)', () => {
  const renderBoard = () =>
    render(
      <I18nProvider locale="en">
        <StepCelebrationWatcher context={{ id: CTX } as BoardWatcherProps['context']} layoutSource="default" />
      </I18nProvider>,
    );

  it('an answer that sat in transit is judged from when its request left: the age the server said is not the whole age', () => {
    const view = waiting();
    // The server said "3 s old", but the request left 14 s before the answer arrived: counted from the request it is 17 s old.
    act(() => acceptPolledCues(CTX, [cue({ key: 'slow', ageMs: 3_000 })], 14_000, 14_000, 0));
    expect(view.current.items).toEqual([]);
    // The same age answered promptly (request and answer together) plays.
    act(() => acceptPolledCues(CTX, [cue({ key: 'prompt', ageMs: 3_000 })], 14_000, 14_000, 13_900));
    expect(keysOf(view)).toEqual(['prompt']);
  });

  it('the age is fixed by the first answer that carried the cue: a later answer never makes it younger', () => {
    const view = waiting();
    noteCues([cue({ key: 'again', ageMs: 14_000 })], { requestedAt: t0, receivedAt: t0 });
    noteCues([cue({ key: 'again', ageMs: 0 })], { requestedAt: t0 + 10_000, receivedAt: t0 + 10_000 });
    act(() => acceptCues(CTX, LESSON, [cue({ key: 'again', ageMs: 0 })], t0 + 16_000));
    expect(view.current.items).toEqual([]);
  });

  it('a reload remembers what this tab predicted: another device’s give for the same child and step is quiet afterwards (race + reload)', async () => {
    const view = waiting();
    act(() => {
      enqueueCelebration({ ...cue({ key: 'mine:s1:step-1', batchId: 'mine' }), contextId: CTX }, 10_000);
    });
    // "Reload": the page's memory is gone, the tab's sessionStorage stays.
    vi.resetModules();
    const fresh = await import('../../src/client/modules/classPoints/stepCelebrations.ts');
    expect(fresh.acceptPolledCues).not.toBe(acceptCues);
    fresh.noteCues([cue({ key: 'theirs:s1:step-1', batchId: 'theirs' })], { requestedAt: t0 + 12_000, receivedAt: t0 + 12_000 });
    fresh.acceptPolledCues(CTX, LESSON, [cue({ key: 'theirs:s1:step-1', batchId: 'theirs' })], t0 + 12_000);
    const reloaded = renderHook(() => fresh.useCelebration(CTX, LESSON)).result;
    expect(reloaded.current.items).toEqual([]);
    expect(view.current.items).toHaveLength(1); // the old module instance still shows its own card
  });

  it('a played key is kept until it expires, however many keys came since (40 children over 10 steps is 400 keys)', () => {
    const view = waiting();
    act(() => {
      for (let i = 0; i < 400; i += 1) enqueueCelebration({ ...cue({ key: `big:${i}:step-1`, batchId: 'big', studentId: `c${i}`, stepId: `st${i % 10}` }), contextId: CTX }, 1_000 + i);
    });
    act(() => view.current.done());
    expect(enqueueCelebration({ ...cue({ key: 'big:0:step-1', batchId: 'big' }), contextId: CTX }, 5_000)).toBe(false);
    // After the expiry the key counts as new again.
    expect(enqueueCelebration({ ...cue({ key: 'big:0:step-1', batchId: 'big' }), contextId: CTX }, 5_000 + PLAYED_TTL_MS + 1)).toBe(true);
  });

  it('a confirmed Undo forgets the prediction: another device’s give for that child and step then celebrates', () => {
    const view = waiting();
    act(() => {
      enqueueCelebration({ ...cue({ key: 'mine:s1:step-1', batchId: 'mine' }), contextId: CTX }, 10_000);
    });
    act(() => view.current.done());
    act(() => confirmedUndo('mine', t0 + 10_500));
    act(() => acceptPolledCues(CTX, [cue({ key: 'theirs:s1:step-1', batchId: 'theirs' })], 12_000, 12_000));
    expect(keysOf(view)).toEqual(['theirs:s1:step-1']);
  });

  it('the queue is keyed by lesson: a card of an earlier lesson is never shown in the next one, and leaving it is dropped', () => {
    const view = waiting();
    const next = renderHook(() => useCelebration(CTX, 'lesson-fictional-2')).result;
    act(() => {
      enqueue1({ ...cue({ key: 'old:s1:step-1', batchId: 'old' }), contextId: CTX, lessonId: LESSON });
    });
    expect(keysOf(view)).toEqual(['old:s1:step-1']);
    expect(next.current.items).toEqual([]);
    // The watcher of the next lesson reconciles: nothing of the first lesson stays in line.
    act(() => reconcileWaiting(CTX, 'lesson-fictional-2', new Set()));
    expect(view.current.items).toEqual([]);
  });

  it('a waiting card another device brought goes when the next answer no longer lists its give (Undo, a void); the card on screen stays', () => {
    const view = waiting();
    act(() => acceptPolledCues(CTX, [cue({ key: 'g1:s1:a', batchId: 'g1', stepId: 'a' }), cue({ key: 'g2:s2:a', batchId: 'g2', studentId: 's2', stepId: 'a' })], 1_000));
    expect(keysOf(view)).toEqual(['g1:s1:a']); // the first give's card is the one on screen
    markDisplayed(CTX, 'g1'); // a mounted watcher says so (the head of the queue alone is not "on screen")
    act(() => reconcileWaiting(CTX, LESSON, new Set(['g1:s1:a', 'g2:s2:a'])));
    act(() => reconcileWaiting(CTX, LESSON, new Set(['g1:s1:a']))); // g2 was taken back
    act(() => view.current.done());
    expect(view.current.items).toEqual([]);
    markDisplayed(CTX, null);
    // The giving tab's own waiting card (not from the poll) is not touched by what the poll says while its give is pending.
    act(() => {
      rememberLocalBatch('mine');
      rememberLocalBatch('mine2');
      enqueueCelebration({ ...cue({ key: 'mine:s1:b', batchId: 'mine', stepId: 'b' }), contextId: CTX });
      enqueueCelebration({ ...cue({ key: 'mine2:s2:b', batchId: 'mine2', studentId: 's2', stepId: 'b' }), contextId: CTX });
      reconcileWaiting(CTX, LESSON, new Set());
    });
    expect(keysOf(view)).toEqual(['mine:s1:b']);
    act(() => view.current.done());
    expect(keysOf(view)).toEqual(['mine2:s2:b']);
  });

  it('the fanfare plays once per give for the tab, not once per mount: leaving the board and coming back before OK is silent', () => {
    lessonState = { totals: {}, recent: [], lastPlus: null, steps: [], reachedIds: {}, reached: [] };
    vi.mocked(celebration.celebrate).mockClear();
    enqueueCelebration({ ...cue({ key: 'one:s1:step-1', batchId: 'one' }), contextId: CTX });
    const first = renderBoard();
    expect(celebration.celebrate).toHaveBeenCalledTimes(1);
    first.unmount();
    renderBoard();
    expect(screen.getByTestId('step-celebration-card')).toBeTruthy(); // the card is still there
    expect(celebration.celebrate).toHaveBeenCalledTimes(1); // but no second fanfare
    expect(claimFanfare(CTX, 'one')).toBe(false);
    expect(claimFanfare(CTX, 'other')).toBe(true);
  });

  it('FR3: a board whose roster has not arrived yet waits: no card and no fanfare without the child’s name, then one of each with it', () => {
    // The cue comes with the polled state, as on a second board (a card not on screen stays only while the server lists its give).
    lessonState = { totals: {}, recent: [], lastPlus: null, steps: [], reachedIds: {}, reached: [cue({ key: 'early:s1:step-1', batchId: 'early' })] };
    vi.mocked(celebration.celebrate).mockClear();
    rosterLoaded = false;
    const board = renderBoard();
    expect(screen.queryByTestId('step-celebration-card')).toBeNull();
    expect(celebration.celebrate).not.toHaveBeenCalled();
    rosterLoaded = true;
    board.rerender(
      <I18nProvider locale="en">
        <StepCelebrationWatcher context={{ id: CTX } as BoardWatcherProps['context']} layoutSource="default" />
      </I18nProvider>,
    );
    expect(screen.getByTestId('step-celebration-text').textContent).toBe('Ada Kurgu reached 3 points!');
    expect(celebration.celebrate).toHaveBeenCalledTimes(1);
    expect(celebration.celebrate).toHaveBeenCalledWith('Ada Kurgu reached 3 points!', { cause: expect.any(String) });
  });

  it('a lesson state from an older version of the app (no steps, no cues) does not break the board', () => {
    lessonState = { totals: { s1: 1 }, recent: [], lastPlus: null };
    enqueueCelebration({ ...cue({ key: 'safe:s1:step-1', batchId: 'safe' }), contextId: CTX });
    expect(() => renderBoard()).not.toThrow();
    expect(screen.getByTestId('step-celebration-card')).toBeTruthy();
  });
});

describe('third pass (Astra, 2026-11-30): waiting, confirmed, refused and displayed cards (M3), one storage pass per answer (M4)', () => {
  const renderBoard = () =>
    render(
      <I18nProvider locale="en">
        <StepCelebrationWatcher context={{ id: CTX } as BoardWatcherProps['context']} layoutSource="default" />
      </I18nProvider>,
    );
  beforeEach(() => {
    lessonState = { totals: {}, recent: [], lastPlus: null, steps: [], reachedIds: {}, reached: [] };
  });

  it('a card of this tab own give stays while the give is pending and goes when the server refuses the give', () => {
    const view = waiting();
    rememberLocalBatch('mine', t0);
    act(() => {
      enqueueCelebration({ ...cue({ key: 'mine:s1:step-1', batchId: 'mine' }), contextId: CTX });
      reconcileWaiting(CTX, LESSON, new Set(), t0 + 5_000, t0 + 5_000); // nothing listed yet: the command has not been answered
    });
    expect(keysOf(view)).toEqual(['mine:s1:step-1']);
    act(() => settleLocalBatch('mine', false)); // refused: nothing was given
    expect(view.current.items).toEqual([]);
  });

  it('a confirmed card of this tab own give goes when a LATER answer, still inside the cue window, no longer lists it (another device took the give back); an earlier answer proves nothing', () => {
    const view = waiting();
    rememberLocalBatch('mine', t0);
    act(() => {
      enqueueCelebration({ ...cue({ key: 'mine:s1:step-1', batchId: 'mine' }), contextId: CTX });
      settleLocalBatch('mine', true, t0 + 2_000);
      // An answer whose request left BEFORE the confirmation cannot know the give.
      reconcileWaiting(CTX, LESSON, new Set(), t0 + 1_000, t0 + 3_000);
    });
    expect(keysOf(view)).toEqual(['mine:s1:step-1']);
    // A listed cue keeps it.
    act(() => reconcileWaiting(CTX, LESSON, new Set(['mine:s1:step-1']), t0 + 4_000, t0 + 5_000));
    expect(keysOf(view)).toEqual(['mine:s1:step-1']);
    // Asked for after the confirmation and no longer listed: taken back elsewhere.
    act(() => reconcileWaiting(CTX, LESSON, new Set(), t0 + 4_000, t0 + 5_000));
    expect(view.current.items).toEqual([]);
  });

  it('the head of the queue is not "on screen" until a mounted watcher says so: with no watcher a waiting card another device brought is dropped when its give is gone', () => {
    const view = waiting();
    act(() => acceptPolledCues(CTX, [cue({ key: 'g1:s1:a', batchId: 'g1', stepId: 'a' })], 1_000));
    expect(keysOf(view)).toEqual(['g1:s1:a']);
    act(() => reconcileWaiting(CTX, LESSON, new Set()));
    expect(view.current.items).toEqual([]);
  });

  it('switching the module off (no Class Points state any more) leaves nothing renderable for the class, and a mounted watcher clears the queue', () => {
    enqueueCelebration({ ...cue({ key: 'off:s1:step-1', batchId: 'off' }), contextId: CTX });
    const board = renderBoard();
    expect(screen.getByTestId('step-celebration-card')).toBeTruthy();
    lessonState = undefined; // the module was switched off
    board.rerender(
      <I18nProvider locale="en">
        <StepCelebrationWatcher context={{ id: CTX } as BoardWatcherProps['context']} layoutSource="default" />
      </I18nProvider>,
    );
    expect(screen.queryByTestId('step-celebration-card')).toBeNull();
    const view = waiting();
    expect(view.current.items).toEqual([]);
    enqueueCelebration({ ...cue({ key: 'two:s1:step-1', batchId: 'two' }), contextId: CTX });
    act(() => dropContext(CTX));
    expect(view.current.items).toEqual([]);
  });

  it('M4: a whole class reaching a step (400 children) costs one write of each remembered set and one change of the queue', () => {
    const view = waiting();
    const writes = vi.spyOn(Storage.prototype, 'setItem');
    const items = Array.from({ length: 400 }, (_, i) => ({ ...cue({ key: `big:c${i}:step-1`, batchId: 'big', studentId: `c${i}` }), contextId: CTX, lessonId: LESSON }));
    let queued = 0;
    act(() => {
      queued = enqueueCelebrations(items, t0).length;
    });
    expect(queued).toBe(400);
    // played + predicted: two sets, one write each.
    expect(writes.mock.calls.length).toBeLessThanOrEqual(2);
    expect(view.current.items).toHaveLength(400);
    // The same batch again queues nothing and writes nothing.
    writes.mockClear();
    act(() => {
      queued = enqueueCelebrations(items, t0 + 1).length;
    });
    expect(queued).toBe(0);
    expect(writes).not.toHaveBeenCalled();
    writes.mockRestore();
  });

  it('M4: a poll that brings 400 cues is one pass: the keys of the answer are marked and queued with one write', () => {
    const view = waiting();
    const writes = vi.spyOn(Storage.prototype, 'setItem');
    const cues = Array.from({ length: 400 }, (_, i) => cue({ key: `poll:c${i}:step-1`, batchId: 'poll', studentId: `c${i}` }));
    act(() => acceptPolledCues(CTX, cues, 1_000));
    expect(view.current.items).toHaveLength(400);
    expect(writes.mock.calls.length).toBeLessThanOrEqual(1);
    writes.mockRestore();
  });
});
