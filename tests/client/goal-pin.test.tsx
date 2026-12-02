// @vitest-environment jsdom
/**
 * Pin to home on the teacher's Goals page (S47, D-265): only an open goal the child can see offers
 * "Pin to home"; the pinned one says "Pinned to home" in words with an icon and offers Unpin; both send
 * the pin for that child and refresh the goals. Fictional data only.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Goal } from '../../src/shared/contracts/goals.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { PinGoal } from '../../src/client/routes/teacher/Goals.tsx';
import { en } from '../messages.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CTX = '00000000-0000-7000-8000-00000000c0a1';
const STUDENT = '00000000-0000-7000-8000-00000000c0a2';
const goal = (over: Partial<Goal> = {}): Goal => ({
  id: '00000000-0000-7000-8000-00000000c0a3',
  subjectId: '00000000-0000-7000-8000-00000000c0a4',
  category: { id: 'c1', name: { en: 'Reading', tr: 'Okuma' }, nameAtCreation: { en: 'Reading', tr: 'Okuma' } },
  authorType: 'student',
  presetId: null,
  presetText: null,
  text: 'I will read every week.',
  practiceChoices: [],
  reviewOn: null,
  status: 'active',
  createdAt: 1,
  updatedAt: 1,
  entries: [],
  assessments: [],
  pinned: false,
  ...over,
});

function show(g: Goal) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(qc, 'invalidateQueries');
  render(
    <QueryClientProvider client={qc}>
      <I18nProvider locale="en">
        <PinGoal goal={g} contextId={CTX} studentId={STUDENT} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return invalidate;
}

describe('Pin to home on the teacher Goals page (GOL-2, D-265)', () => {
  it('an open goal offers "Pin to home", which pins it for that child and refreshes the goals', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const invalidate = show(goal());
    expect(screen.queryByTestId('goal-pinned')).toBeNull();
    expect(screen.getByText(en['goals.pinHint'])).toBeTruthy();
    const button = screen.getByTestId('goal-pin-button');
    expect(button.getAttribute('aria-label')).toBe(en['goals.pinNamed'].replace('{goal}', 'I will read every week.'));
    expect(button.textContent).toBe(en['goals.pin']);
    await act(async () => fireEvent.click(button));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(url)).toContain(`/api/teacher/contexts/${CTX}/students/${STUDENT}/pinned-goal`);
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({ goalId: goal().id });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: expect.arrayContaining(['teacher', 'goals']) });
  });

  it('the pinned goal says so in words with an icon; Unpin sends no goal', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    show(goal({ pinned: true }));
    const chip = screen.getByTestId('goal-pinned');
    expect(chip.textContent).toBe(en['goals.pinned']);
    expect(chip.querySelector('svg')).toBeTruthy();
    expect(screen.queryByTestId('goal-pin-button')).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: en['goals.unpinNamed'].replace('{goal}', 'I will read every week.') })));
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ goalId: null });
  });

  it('a goal that is done, archived or hidden from the child offers no pin (the server would refuse it), pinned or not', () => {
    for (const over of [{ status: 'achieved' as const }, { status: 'archived' as const }, { hidden: true }, { status: 'achieved' as const, pinned: true }, { hidden: true, pinned: true }]) {
      show(goal(over));
      expect(screen.queryByTestId('goal-pin'), JSON.stringify(over)).toBeNull();
      cleanup();
    }
  });
});
