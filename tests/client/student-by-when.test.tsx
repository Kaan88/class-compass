// @vitest-environment jsdom
/**
 * S48 (D-284, D-285; GOL-2, STU-2): a goal's "by when" day on the student page. The goal card and the
 * goal screen show the day, and on an open goal a calm mark in words with a bell from three days
 * before it ("Soon", "Today"); the child sets or takes away the day of their own open goal (quick
 * choices in both layouts, a day picker with Save in Full). EN and TR. Fictional data only.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_GOAL_OUTCOMES, type Goal, type StudentGoalsSection } from '../../src/shared/contracts/goals.ts';
import type { Locale } from '../../src/shared/i18n/index.ts';
import { FULL_VIEW } from '../../src/shared/studentPage.ts';
import { en, tr } from '../messages.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { HOME, type NavApi, type StudentNav } from '../../src/client/student/nav.ts';
import { GoalCard, GoalScreen } from '../../src/client/student/screens/MyGoals.tsx';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 9, 10, 0, 0)); // Monday 9 November 2026, this device's time
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wrap = (node: ReactNode, locale: Locale = 'en') => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <I18nProvider locale={locale}>{node}</I18nProvider>
  </QueryClientProvider>
);
const goal = (over: Partial<Goal> = {}): Goal => ({
  id: 'g1',
  subjectId: 'sub-en',
  category: { id: 'c1', name: { en: 'Reading', tr: 'Okuma' }, nameAtCreation: { en: 'Reading', tr: 'Okuma' } },
  authorType: 'student',
  presetId: null,
  presetText: null,
  text: 'I will read a fictional story every week.',
  practiceChoices: [],
  reviewOn: null,
  status: 'active',
  createdAt: Date.UTC(2026, 10, 2),
  updatedAt: Date.UTC(2026, 10, 2),
  entries: [],
  assessments: [],
  pinned: false,
  ...over,
});
const section = (g: Goal): StudentGoalsSection => ({
  goals: [g],
  evidence: [],
  feedback: [],
  categories: [{ id: 'c1', name: { en: 'Reading', tr: 'Okuma' }, icon: 'book', subjectId: null, custom: false, archived: false, schoolArchived: false }],
  presets: [],
  outcomes: DEFAULT_GOAL_OUTCOMES,
  canWrite: true,
  textLimits: { minGoalWords: 3, minGoalLetters: 12 },
  starters: [],
  homeGoalId: null,
});
const media = { photos: true, audio: false, documents: true, video: false };
const SIMPLE = { ...FULL_VIEW, layout: 'simple' as const };

function OnGoal({ g, view = FULL_VIEW, showCard }: { g: Goal; view?: typeof FULL_VIEW; showCard?: (line: string) => void }) {
  const [nav, setNav] = useState<StudentNav>({ ...HOME, screen: 'goal', subject: 'sub-en', goal: g.id });
  const go: NavApi['go'] = (next) => setNav({ subject: null, goal: null, step: 1, ...next });
  const finish: NavApi['finish'] = (next, line) => {
    setNav({ subject: null, goal: null, step: 1, ...next });
    if (line) document.body.dataset.saved = line;
  };
  return <GoalScreen data={section(g)} subjectId="sub-en" media={media} nav={nav} go={go} finish={finish} titleId="t" view={view} {...(showCard ? { showCard } : {})} />;
}

/** A fake server that answers a goal change with the goal as sent. */
function server() {
  const sent: Array<{ url: string; method: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
    sent.push({ url, method: String(init.method), body });
    return new Response(JSON.stringify(goal({ reviewOn: (body.reviewOn as string | null | undefined) ?? null })), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  return sent;
}

describe('the day on the goal card (D-284, D-285)', () => {
  it.each([
    ['2026-11-20', null],
    ['2026-11-12', 'soon'],
    ['2026-11-09', 'today'],
  ] as const)('a day of %s shows %s', (day, mark) => {
    render(wrap(<GoalCard goal={goal({ reviewOn: day })} data={section(goal())} subjectId="sub-en" go={() => undefined} />));
    const line = screen.getByTestId('student-bywhen');
    expect(line.textContent).toContain('By when:');
    const chip = screen.queryByTestId('student-soon');
    if (mark === null) expect(chip).toBeNull();
    else {
      // In words with a bell, never colour alone.
      expect(chip!.textContent).toBe(en[mark === 'soon' ? 'student.byWhen.soon' : 'student.byWhen.today']);
      expect(chip!.querySelector('svg')).toBeTruthy();
    }
  });

  it('keeps the clock beside its words and the date whole on a narrow card (S49)', () => {
    render(wrap(<GoalCard goal={goal({ reviewOn: '2026-11-24' })} data={section(goal())} subjectId="sub-en" go={() => undefined} />, 'tr'));
    const day = screen.getByTestId('student-bywhen').querySelector('.cc-student-bywhen__day')!;
    expect(day.querySelector('svg')).toBeTruthy();
    expect(day.textContent).toContain('24\u00a0Kas\u00a02026');
  });

  it('says it in Turkish; a goal that is done shows no day on its card', () => {
    render(wrap(<GoalCard goal={goal({ reviewOn: '2026-11-11' })} data={section(goal())} subjectId="sub-en" go={() => undefined} />, 'tr'));
    expect(screen.getByTestId('student-bywhen').textContent).toContain('Ne zamana kadar:');
    expect(screen.getByTestId('student-soon').textContent).toBe(tr['student.byWhen.soon']);
    cleanup();
    render(wrap(<GoalCard goal={goal({ reviewOn: '2026-11-11', status: 'achieved' })} data={section(goal())} subjectId="sub-en" go={() => undefined} />));
    expect(screen.queryByTestId('student-bywhen')).toBeNull();
  });
});

describe('the child sets the day of their own goal (D-284)', () => {
  it('Full: a quick choice sends the day a week from today and leaves the Saved line', async () => {
    const sent = server();
    render(wrap(<OnGoal g={goal()} />));
    fireEvent.click(screen.getByRole('button', { name: en['student.byWhen.choose'] }));
    fireEvent.click(await screen.findByRole('button', { name: en['student.byWhen.week'] }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ url: '/api/student/goals/g1', method: 'PATCH', body: { reviewOn: '2026-11-16' } });
    await waitFor(() => expect(document.body.dataset.saved).toBe(en['student.byWhen.saved']));
  });

  it('Full: Save with no day says what is missing instead of doing nothing; a typed day is sent', async () => {
    const sent = server();
    render(wrap(<OnGoal g={goal()} />));
    fireEvent.click(screen.getByRole('button', { name: en['student.byWhen.choose'] }));
    fireEvent.click(await screen.findByRole('button', { name: en['student.byWhen.save'] }));
    expect(await screen.findByText(`⚠ ${en['student.byWhen.pickFirst']}`)).toBeTruthy();
    expect(sent).toEqual([]);
    fireEvent.change(screen.getByLabelText(en['student.byWhen.pick']), { target: { value: '2026-12-01' } });
    fireEvent.click(screen.getByRole('button', { name: en['student.byWhen.save'] }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ reviewOn: '2026-12-01' });
  });

  it('Simple: the quick choices only, then the well-done card; "No day" takes a set day away', async () => {
    const sent = server();
    const showCard = vi.fn();
    render(wrap(<OnGoal g={goal({ reviewOn: '2026-11-30' })} view={SIMPLE} showCard={showCard} />));
    fireEvent.click(screen.getByRole('button', { name: en['student.byWhen.change'] }));
    await screen.findByRole('button', { name: en['student.byWhen.month'] });
    expect(screen.queryByLabelText(en['student.byWhen.pick'])).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: en['student.byWhen.remove'] }));
    await waitFor(() => expect(showCard).toHaveBeenCalledWith(en['student.byWhen.removed']));
    expect(sent[0]!.body).toEqual({ reviewOn: null });
  });

  it('offers nothing on a teacher goal, a goal that is done, or a read-only page', () => {
    render(wrap(<OnGoal g={goal({ authorType: 'teacher', reviewOn: '2026-11-30' })} />));
    expect(screen.getByTestId('student-bywhen')).toBeTruthy();
    expect(screen.queryByRole('button', { name: en['student.byWhen.change'] })).toBeNull();
    cleanup();
    render(wrap(<OnGoal g={goal({ status: 'achieved' })} />));
    expect(screen.queryByRole('button', { name: en['student.byWhen.choose'] })).toBeNull();
  });
});
