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
  useLessonState: () => ({ data: { data: { lesson: { id: LESSON } } } }),
  useLessonRoster: () => ({ data: { students: [{ id: 's1', fullName: 'Ada Kurgu' }, { id: 's2', fullName: 'Bora Kurgu' }] } }),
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

const { queryClient } = await import('../../src/client/lib/queryClient.ts');
const { lessonKey } = await import('../../src/client/modules/lessons/lessonClient.ts');
const { forgetChanges, giveToStudents, undoGive } = await import('../../src/client/modules/classPoints/classPointsClient.ts');
const { acceptPolledCues, dropCelebrations, enqueueCelebration, forgetCelebrations, useCelebration } = await import('../../src/client/modules/classPoints/stepCelebrations.ts');
const { StepCelebrationWatcher } = await import('../../src/client/modules/classPoints/StepCelebration.tsx');

const CTX = 'context-fictional-1';
const LESSON = 'lesson-fictional-1';
const STEP = { id: 'step-1', threshold: 3, kind: 'privilege' as const, label: { en: 'Sit next to a friend' } };
const rule = (value: number): PointRule => ({ id: `rule-${value}`, label: { en: 'Great idea' }, icon: 'star', value, archived: false });
const cue = (over: Partial<ReachedCue> = {}): ReachedCue => ({ key: 'b1:s1:step-1', batchId: 'b1', studentId: 's1', stepId: 'step-1', kind: 'privilege', threshold: 3, label: STEP.label, ageMs: 0, ...over });
const putState = (over: Partial<ClassPointsLessonState> = {}) =>
  queryClient.setQueryData(lessonKey(CTX), { etag: null, data: { classPoints: { totals: { s1: 2 }, recent: [], lastPlus: null, steps: [STEP], reachedIds: {}, reached: [], ...over } } });
const waiting = () => renderHook(() => useCelebration(CTX)).result;
const keysOf = (view: { current: { items: Array<{ key: string }> } }) => view.current.items.map((i) => i.key);

beforeEach(() => {
  enqueue.mockClear();
  playEvent.mockClear();
  forgetChanges();
  forgetCelebrations();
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
    act(() => acceptPolledCues(CTX, [cue({ key: `${opId}:s1:step-1`, batchId: opId })], Date.now()));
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
    // The poll brings the confirmed cue for the batch this tab sent (old enough that a remote one would be dropped).
    act(() => acceptPolledCues(CTX, [cue({ key: `${opId}:s1:step-1`, batchId: opId, kind: 'character', ageMs: REACHED_CUE_FRESH_MS })], 1_000, 20_000));
    expect(view.current.items).toMatchObject([{ key: `${opId}:s1:step-1`, studentId: 's1' }]);
    expect(view.current.items[0]!.auto).toBeFalsy(); // it waits for OK and offers Choose now, like a predicted one
    // And a cue of a batch this tab did not send stays remote.
    act(() => view.current.done());
    act(() => acceptPolledCues(CTX, [cue({ key: 'theirs:s2:step-1', batchId: 'theirs', studentId: 's2' })], 1_000, 1_000));
    expect(view.current.items[0]!.auto).toBe(true);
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
    const other = renderHook(() => useCelebration('another-context')).result;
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
