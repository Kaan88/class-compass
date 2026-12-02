// @vitest-environment jsdom
/**
 * The student page's own history (S14d, D-151; S47 D-270, D-271, D-279; UX-2 Back always works).
 * A short-steps screen that finishes leaves its steps behind; when it returns to the very screen it was
 * opened from (New goal from My goals, Simple's only way to add a goal), it leaves that entry behind too,
 * so the first Back goes on to home and never shows the same screen twice. Fictional data only.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useStudentNav } from '../../src/client/student/nav.ts';

afterEach(() => {
  window.history.replaceState(null, '', '/s');
});

const where = () => new URLSearchParams(window.location.search).get('screen') ?? 'home';

async function popTo(result: { current: ReturnType<typeof useStudentNav> }, screen: string) {
  await waitFor(() => expect(result.current.nav.screen).toBe(screen));
}

describe('finish leaves the steps behind (UX-2, D-279)', () => {
  it('New goal from My goals (three steps): Back from My goals goes home, not to My goals again', async () => {
    window.history.replaceState(null, '', '/s');
    const { result } = renderHook(() => useStudentNav());
    act(() => result.current.go({ screen: 'goals', subject: 'sub-en' }));
    act(() => result.current.go({ screen: 'newGoal', subject: 'sub-en' }));
    act(() => result.current.go({ screen: 'newGoal', subject: 'sub-en', step: 2 }));
    act(() => result.current.go({ screen: 'newGoal', subject: 'sub-en', step: 3 }));
    act(() => result.current.finish({ screen: 'goals', subject: 'sub-en' }, 'Goal added'));
    await popTo(result, 'goals');
    expect(where()).toBe('goals');
    expect(result.current.saved).toBe('Goal added');
    act(() => result.current.back());
    await popTo(result, 'home');
    expect(where()).toBe('home');
  });

  it('Simple (two steps, the well-done card): the same, and the card is said on My goals', async () => {
    window.history.replaceState(null, '', '/s');
    const { result } = renderHook(() => useStudentNav());
    act(() => result.current.go({ screen: 'goals', subject: 'sub-en' }));
    act(() => result.current.go({ screen: 'newGoal', subject: 'sub-en' }));
    act(() => result.current.go({ screen: 'newGoal', subject: 'sub-en', step: 2 }));
    act(() => result.current.finish({ screen: 'goals', subject: 'sub-en' }, 'Great job!', { card: true }));
    await popTo(result, 'goals');
    expect(result.current.card).toBe('Great job!');
    act(() => result.current.back());
    await popTo(result, 'home');
  });

  it('steps opened from home that finish on another screen keep home behind them', async () => {
    window.history.replaceState(null, '', '/s');
    const { result } = renderHook(() => useStudentNav());
    act(() => result.current.go({ screen: 'newGoal', subject: 'sub-en' }));
    act(() => result.current.go({ screen: 'newGoal', subject: 'sub-en', step: 2 }));
    act(() => result.current.finish({ screen: 'goals', subject: 'sub-en' }));
    await popTo(result, 'goals');
    act(() => result.current.back());
    await popTo(result, 'home');
  });

  it('Add my work on one goal returns to that goal, and Back then goes to My goals', async () => {
    window.history.replaceState(null, '', '/s');
    const { result } = renderHook(() => useStudentNav());
    act(() => result.current.go({ screen: 'goals', subject: 'sub-en' }));
    act(() => result.current.go({ screen: 'goal', subject: 'sub-en', goal: 'g1' }));
    act(() => result.current.go({ screen: 'goal', subject: 'sub-en', goal: 'g1', step: 2 }));
    act(() => result.current.go({ screen: 'goal', subject: 'sub-en', goal: 'g1', step: 3 }));
    act(() => result.current.finish({ screen: 'goal', subject: 'sub-en', goal: 'g1' }));
    await waitFor(() => expect(result.current.nav).toMatchObject({ screen: 'goal', goal: 'g1', step: 1 }));
    act(() => result.current.back());
    await popTo(result, 'goals');
  });
});
