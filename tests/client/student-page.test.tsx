// @vitest-environment jsdom
/**
 * Personal student page (S10 review fixes; S14d home tiles and short steps, D-151; sentence starters,
 * D-152): only a refused link (401) shows "this link no longer works"; a busy server (429), a server
 * error or no connection offers "try again" with the token kept in memory (STU-1, STU-3, STU-4).
 * Screens live in the query string, never in the fragment that carries the token; tiles show only for
 * sections that exist; hints show when Save is pressed (STARTER_UNFINISHED included); a starter chip
 * fills the box and selects its blank, and asks before replacing the child's own words; deleting asks
 * in the page. Review dates are calendar dates in the page language (UX-3). Fictional data only.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Suspense, useRef, useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_GOAL_OUTCOMES, type Goal, type StudentGoalsSection, type StudentPageSection } from '../../src/shared/contracts/goals.ts';
import type { Locale } from '../../src/shared/i18n/index.ts';
import { en, tr } from '../messages.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { HOME, navHref, navSearch, readNav, type NavApi, type StudentNav } from '../../src/client/student/nav.ts';
import { chipText, SentenceStarters } from '../../src/client/student/SentenceStarters.tsx';
import { preloadWritingScreens, screensOf, tilesOf } from '../../src/client/student/sections.tsx';
import { defaultStudentPageSettings, effectivePage, FULL_VIEW } from '../../src/shared/studentPage.ts';
import { GoalScreen, MyGoals } from '../../src/client/student/screens/MyGoals.tsx';
import { HowIsItGoing } from '../../src/client/student/screens/HowIsItGoing.tsx';
import { EvidenceAdder } from '../../src/client/modules/goals/EvidenceAdder.tsx';
import { StudentFace } from '../../src/client/student/StudentFace.tsx';
import { readdirSync, readFileSync } from 'node:fs';
import { NewGoal } from '../../src/client/student/screens/NewGoal.tsx';
import { openLink, StudentApp, type OpenResult } from '../../src/client/student/StudentApp.tsx';
import { queueSeen, resetSeenQueueForTests, SEEN_RETRY_MS } from '../../src/client/student/AchievementsSection.tsx';
import { CELEBRATION_MS } from '../../src/client/themes/Celebration.tsx';
import { resetThemeLoader } from '../../src/client/themes/customLoader.ts';
import { installThemeStyles, sounds, themeOf } from '../../src/client/themes/index.tsx';
import { removeCustomTheme } from '../../src/client/themes/registry.ts';
import { getDisplay, setDisplay } from '../../src/client/lib/display.ts';
import { DEFAULT_THEME } from '../../src/shared/themes.ts';
import { generatedAvatar } from '../../src/shared/avatarDefaults.ts';

afterEach(() => {
  cleanup();
  // The "seen" queue and the visit's celebrations are module state: a test that ends with a retry waiting must not leave them stuck.
  resetSeenQueueForTests();
  vi.unstubAllGlobals();
});

const wrap = (node: ReactNode, locale: Locale = 'en') => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <I18nProvider locale={locale}>{node}</I18nProvider>
  </QueryClientProvider>
);

describe('opening a link (STU-1, STU-3, STU-4)', () => {
  const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

  it('maps only a 401 to "invalid"; 429, 5xx and network errors can be retried', async () => {
    vi.stubGlobal('fetch', answer(401, { error: { code: 'UNAUTHENTICATED', message: 'x', details: { reason: 'LINK_INVALID' } } }));
    expect(await openLink('t')).toBe('invalid');
    vi.stubGlobal('fetch', answer(429, { error: { code: 'RATE_LIMITED', message: 'x' } }));
    expect(await openLink('t')).toBe('retry');
    vi.stubGlobal('fetch', answer(503, null));
    expect(await openLink('t')).toBe('retry');
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    expect(await openLink('t')).toBe('retry');
    vi.stubGlobal('fetch', answer(200, { ok: true }));
    expect(await openLink('t')).toBe('ok');
  });

  it('a busy server shows "try again", which posts the same token again; a refused link shows the gone page', async () => {
    const results: OpenResult[] = ['retry', 'invalid'];
    const open = vi.fn<(token: string) => Promise<OpenResult>>(async () => results.shift()!);
    render(wrap(<StudentApp token="tok-123" open={open} />));
    expect(await screen.findByTestId('student-link-retry')).toBeTruthy();
    expect(screen.queryByTestId('student-link-gone')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: en['student.retry.button'] }));
    expect(await screen.findByTestId('student-link-gone')).toBeTruthy();
    expect(open.mock.calls).toEqual([['tok-123'], ['tok-123']]);
  });
});

describe('screens in the query string (D-151)', () => {
  const SUBJECT = '0190aaaa-0000-7000-8000-000000000001';

  it('reads only the query string: a token in the fragment is never a screen, unknown values fall back to home', () => {
    expect(readNav('')).toEqual(HOME);
    expect(readNav(`?screen=newGoal&subject=${SUBJECT}&step=2`)).toEqual({ screen: 'newGoal', subject: SUBJECT, goal: null, step: 2 });
    expect(readNav('?screen=admin')).toEqual(HOME);
    expect(readNav('?screen=goals&step=99&goal=../x').step).toBe(1);
    expect(readNav('?screen=goals&goal=<script>').goal).toBeNull();
    // What looks like a link token after "#" never reaches the screen state (main.tsx removes it first).
    expect(readNav(new URL('https://school.example.org/s?screen=homework#AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd').search).screen).toBe('homework');
  });

  it('writes screens as path + query, never with a fragment', () => {
    expect(navSearch(HOME)).toBe('');
    const href = navHref({ screen: 'howIsItGoing', subject: SUBJECT, goal: 'g1', step: 3 }, '/s');
    expect(href).toBe(`/s?screen=howIsItGoing&subject=${SUBJECT}&goal=g1&step=3`);
    expect(href).not.toContain('#');
  });
});

const goal = (id: string, subjectId: string, over: Partial<Goal> = {}): Goal => ({
  id,
  subjectId,
  category: { id: 'c1', name: { en: 'Reading', tr: 'Okuma' }, nameAtCreation: { en: 'Reading', tr: 'Okuma' } },
  authorType: 'student',
  presetId: null,
  presetText: null,
  text: 'I will read every week.',
  practiceChoices: [],
  reviewOn: '2026-11-20',
  status: 'active',
  createdAt: Date.UTC(2026, 10, 9),
  updatedAt: Date.UTC(2026, 10, 9),
  entries: [],
  assessments: [],
  pinned: false,
  ...over,
});
const section = (subjectId: string, over: Partial<StudentGoalsSection> = {}): StudentGoalsSection => ({
  goals: [goal(`g-${subjectId}`, subjectId)],
  evidence: [],
  feedback: [],
  categories: [{ id: 'c1', name: { en: 'Reading', tr: 'Okuma' }, icon: 'book', subjectId: null, custom: false, archived: false, schoolArchived: false }],
  presets: [],
  outcomes: DEFAULT_GOAL_OUTCOMES,
  canWrite: false,
  textLimits: { minGoalWords: 3, minGoalLetters: 12 },
  starters: [
    { id: 's1', kind: 'goal', categoryId: null, text: { en: 'I want to get better at ___.' } },
    { id: 's2', kind: 'goal', categoryId: null, text: { en: 'I will practise ___ every day.' } },
    { id: 's3', kind: 'practice', categoryId: null, text: { en: 'Read ___ at bedtime.' } },
  ],
  homeGoalId: null,
  ...over,
});
const media = { photos: false, audio: false, documents: true, video: false };

/** A screen with the page's navigation kept in memory. */
function Harness({ render: show, start }: { render: (p: { nav: StudentNav; go: NavApi['go'] }) => ReactNode; start: StudentNav }) {
  const [nav, setNav] = useState(start);
  const go: NavApi['go'] = (next) => setNav({ subject: null, goal: null, step: 1, ...next });
  return <div data-screen={nav.screen}>{show({ nav, go })}</div>;
}

describe('home tiles (D-151) and the screens a child can open (S47, D-266)', () => {
  it('shows a tile only for a section that exists, in the home order; writing tiles only when the student may write; My goals is no tile', () => {
    const sections = (canWrite: boolean): StudentPageSection[] => [
      { key: 'homework', data: { assignments: [] } },
      { key: 'goals', data: section('s1', { canWrite }) },
    ];
    expect(tilesOf(sections(true)).map((x) => x.screen)).toEqual(['newGoal', 'howIsItGoing', 'showMyWork', 'homework', 'avatar']);
    expect(tilesOf(sections(false)).map((x) => x.screen)).toEqual(['showMyWork', 'homework', 'avatar']);
    expect(tilesOf([{ key: 'homework', data: { assignments: [] } }]).map((x) => x.screen)).toEqual(['homework', 'avatar']);
    expect(tilesOf([], { ...FULL_VIEW, tiles: FULL_VIEW.tiles.filter((x) => x !== 'avatar') })).toEqual([]);
    // My goals and the one-goal screen can always be opened while the subject has goals; they are reached from the goal card.
    expect(screensOf(sections(false)).map((x) => x.screen)).toEqual(['homework', 'goals', 'goal', 'showMyWork']);
    expect(screensOf(sections(true)).filter((x) => !x.tile).map((x) => x.screen)).toEqual(['goals', 'goal']);
  });

  it('marks the homework tile with what is still to do (not done or excused, not yet due)', () => {
    const due = (dueOn: string, kind: string | null) => ({ id: dueOn + kind, title: 'Read a page', details: null, assignedOn: '2026-01-01', dueOn, status: kind ? { key: kind, label: { en: kind }, kind } : null });
    const tile = tilesOf([{ key: 'homework', data: { assignments: [due('2999-01-01', null), due('2999-01-02', 'completed'), due('2999-01-03', 'excused'), due('2000-01-01', null)] } }]).find((x) => x.screen === 'homework')!;
    expect(tile.mark).toEqual({ kind: 'todo', count: 1 });
    expect(tilesOf([{ key: 'homework', data: { assignments: [] } }])[0]!.mark).toBeNull();
  });
});

describe('lazy writing screens (S26c, D-191)', () => {
  it('a writing screen opened after the preload renders at once, without a "Loading…" fallback', async () => {
    await preloadWritingScreens();
    const tiles = tilesOf([{ key: 'goals', data: section('sub-en', { canWrite: true }) }]);
    for (const screenKey of ['newGoal', 'howIsItGoing', 'showMyWork'] as const) {
      const tile = tiles.find((x) => x.screen === screenKey)!;
      // act() without awaiting: whatever is on screen right after the synchronous render.
      act(() => {
        render(
          wrap(
            <Suspense fallback={<p data-testid="fallback">{en['common.loading']}</p>}>
              <div data-testid="screen">{tile.render({ subjectId: 'sub-en', media, nav: { ...HOME, screen: screenKey }, go: () => undefined, finish: () => undefined, titleId: 't' })}</div>
            </Suspense>,
          ),
        );
      });
      expect(screen.queryByTestId('fallback'), screenKey).toBeNull();
      expect(screen.getByTestId('screen').textContent, screenKey).not.toBe('');
      cleanup();
    }
  });
});

describe('my goals (UX-3, D-151)', () => {
  it.each([
    ['en', en['goals.reviewOn'].replace('{date}', '20 Nov 2026')],
    ['tr', tr['goals.reviewOn'].replace('{date}', '20 Kas 2026')],
  ] as const)('shows the review date as a calendar date in %s', (locale, text) => {
    render(wrap(<GoalScreen data={section('sub-en')} subjectId="sub-en" media={media} nav={{ ...HOME, screen: 'goal', goal: 'g-sub-en' }} go={() => undefined} finish={() => undefined} titleId="t" />, locale));
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByText(/2026-11-20/u)).toBeNull();
  });

  it('asks in the page before deleting a goal; No keeps it and gives the focus back', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const confirmSpy = vi.fn(() => true);
    vi.stubGlobal('confirm', confirmSpy);
    const back = vi.fn();
    render(wrap(<GoalScreen data={section('sub-en', { canWrite: true })} subjectId="sub-en" media={media} nav={{ ...HOME, screen: 'goal', goal: 'g-sub-en' }} go={() => undefined} finish={() => undefined} back={back} titleId="t" />));
    // "Change or delete" is folded away, so a small finger does not delete a goal (S47, D-266).
    expect(screen.queryByRole('button', { name: en['student.deleteGoal'] })).toBeNull();
    const fold = screen.getByRole('button', { name: en['student.goals.changeDelete'] });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(fold);
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: en['student.deleteGoal'] }));
    const box = screen.getByTestId('inline-confirm');
    expect(box.textContent).toContain(en['student.confirm.delete']);
    expect(document.activeElement?.textContent).toBe(en['student.confirm.no']);
    fireEvent.click(screen.getByRole('button', { name: en['student.confirm.no'] }));
    expect(screen.queryByTestId('inline-confirm')).toBeNull();
    expect(document.activeElement?.textContent).toBe(en['student.deleteGoal']);
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: en['student.deleteGoal'] }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: en['student.confirm.yes'] }));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain('/api/student/goals/g-sub-en');
    expect(confirmSpy).not.toHaveBeenCalled();
    // Back where the child came from, with a "Saved" line that says it is gone (D-270).
    expect(back).toHaveBeenCalledWith(en['student.toast.deleted']);
  });

  it('lists open goals as cards that open the goal, then the goals done; feedback about one goal sits with that goal', () => {
    const data = section('sub-en', {
      canWrite: true,
      goals: [goal('g-open', 'sub-en', { text: 'I will read comics.' }), goal('g-done', 'sub-en', { text: 'I will write a poem.', status: 'achieved' })],
      feedback: [
        { id: 'f1', goalId: null, body: 'Well read today.', teacherName: 'Ms Example', createdAt: 1, updatedAt: 1 },
        { id: 'f2', goalId: 'g-open', body: 'Try a new comic.', teacherName: 'Ms Example', createdAt: 2, updatedAt: 2 },
      ],
    });
    const go = vi.fn();
    render(wrap(<MyGoals data={data} subjectId="sub-en" media={media} nav={{ ...HOME, screen: 'goals' }} go={go} finish={() => undefined} titleId="t" />));
    const cards = screen.getAllByTestId('student-goal-card');
    expect(cards.map((c) => c.textContent)).toEqual([expect.stringContaining('I will read comics.'), expect.stringContaining('I will write a poem.')]);
    expect(screen.getByRole('heading', { name: en['student.goals.done'] })).toBeTruthy();
    expect(screen.getByTestId('student-feedback').textContent).toContain('Well read today.');
    expect(screen.getByTestId('student-feedback').textContent).not.toContain('Try a new comic.');
    expect(cards[0]!.getAttribute('href')).toContain('screen=goal');
    fireEvent.click(cards[0]!);
    expect(go).toHaveBeenCalledWith(expect.objectContaining({ screen: 'goal', goal: 'g-open' }));
    cleanup();
    // On the goal: the teacher's feedback about it is in its history, with the faces in words (no "Confidence n of 5").
    const withEntry = { ...data, goals: [goal('g-open', 'sub-en', { entries: [{ id: 'e1', kind: 'self_assessment', authorType: 'student', body: '', confidence: 4, createdAt: 3, updatedAt: 3 }] })] };
    render(wrap(<GoalScreen data={withEntry} subjectId="sub-en" media={media} nav={{ ...HOME, screen: 'goal', goal: 'g-open' }} go={go} finish={() => undefined} titleId="t" />));
    const goalScreen = screen.getByTestId('student-goal');
    expect(goalScreen.textContent).toContain('Try a new comic.');
    expect(goalScreen.textContent).toContain(en['student.how.face.4']);
    expect(goalScreen.textContent).not.toContain('Confidence');
  });

  it('hides "Tell how it is going" and "Add my work" when their tiles are off (D-262)', () => {
    const show = (tiles: typeof FULL_VIEW.tiles) =>
      render(wrap(<GoalScreen data={section('sub-en', { canWrite: true })} subjectId="sub-en" media={media} nav={{ ...HOME, screen: 'goal', goal: 'g-sub-en' }} go={() => undefined} finish={() => undefined} titleId="t" view={{ ...FULL_VIEW, tiles }} />));
    show(FULL_VIEW.tiles);
    expect(screen.getByRole('button', { name: en['student.goals.tell'] })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Add my work/u })).toBeTruthy();
    cleanup();
    show(FULL_VIEW.tiles.filter((x) => x !== 'howIsItGoing' && x !== 'showMyWork'));
    expect(screen.queryByRole('button', { name: en['student.goals.tell'] })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Add my work/u })).toBeNull();
    expect(screen.getByRole('button', { name: en['student.markAchieved'] })).toBeTruthy();
  });
});

describe('the one-goal screen follows the switches the server checks (S47 review)', () => {
  const words = { id: 'e1', kind: 'reflection' as const, authorType: 'student' as const, body: 'I read with my sister.', confidence: null, createdAt: 3, updatedAt: 3 };
  const show = (view: typeof FULL_VIEW) =>
    render(wrap(<GoalScreen data={section('sub-en', { canWrite: true, goals: [goal('g-sub-en', 'sub-en', { entries: [words] })] })} subjectId="sub-en" media={media} nav={{ ...HOME, screen: 'goal', goal: 'g-sub-en' }} go={() => undefined} finish={() => undefined} titleId="t" view={view} />));
  const change = () => screen.queryAllByRole('button', { name: en['student.edit.change'] });

  it('an entry is reworded only while How is it going? is on; it can still be deleted', () => {
    show(FULL_VIEW);
    expect(change()).toHaveLength(1);
    cleanup();
    show({ ...FULL_VIEW, tiles: FULL_VIEW.tiles.filter((x) => x !== 'howIsItGoing') });
    expect(change()).toHaveLength(0);
    expect(screen.getByRole('button', { name: en['student.delete'] })).toBeTruthy();
  });

  it('in Simple without "Also in their own words" the goal is not reworded; Full keeps it with New goal off', () => {
    const simple = effectivePage({ ...defaultStudentPageSettings('simple'), ownGoal: false }, { modules: { goals: true, classPoints: false, achievements: true, homework: true }, media: { photos: true, audio: true, video: false } });
    show(simple);
    fireEvent.click(screen.getByTestId('student-goal-more'));
    expect(change()).toHaveLength(0);
    expect(screen.getByRole('button', { name: en['student.deleteGoal'] })).toBeTruthy();
    cleanup();
    show({ ...FULL_VIEW, tiles: FULL_VIEW.tiles.filter((x) => x !== 'newGoal'), newGoal: false, ownGoal: false });
    fireEvent.click(screen.getByTestId('student-goal-more'));
    // The entry's and the goal's.
    expect(change()).toHaveLength(2);
  });

  it('Full "I did it!" and a delete leave the Saved line on this screen with the focus on its title, no toast', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(goal('g-sub-en', 'sub-en', { status: 'achieved' })), { status: 200, headers: { 'content-type': 'application/json' } })));
    const finish = vi.fn();
    render(
      wrap(
        <>
          <h1 id="t" tabIndex={-1}>
            My goal
          </h1>
          <GoalScreen data={section('sub-en', { canWrite: true, goals: [goal('g-sub-en', 'sub-en', { entries: [words] })] })} subjectId="sub-en" media={media} nav={{ ...HOME, screen: 'goal', goal: 'g-sub-en' }} go={() => undefined} finish={finish} titleId="t" />
        </>,
      ),
    );
    await act(async () => fireEvent.click(screen.getByRole('button', { name: en['student.markAchieved'] })));
    expect(finish).toHaveBeenCalledWith({ screen: 'goal', subject: 'sub-en', goal: 'g-sub-en' }, en['student.toast.achieved']);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'My goal' }));
    expect(document.body.textContent).not.toContain(en['student.toast.achieved']);
    fireEvent.click(screen.getByRole('button', { name: en['student.delete'] }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: en['student.confirm.yes'] })));
    expect(finish).toHaveBeenLastCalledWith({ screen: 'goal', subject: 'sub-en', goal: 'g-sub-en' }, en['student.toast.deleted']);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'My goal' }));
  });

  it('How is it going? with no goal offers New goal only while the child may add one', () => {
    const data = section('sub-en', { canWrite: true, goals: [] });
    const show2 = (view: typeof FULL_VIEW) => render(wrap(<Harness start={{ ...HOME, screen: 'howIsItGoing' }} render={({ nav, go }) => <HowIsItGoing data={data} subjectId="sub-en" media={media} nav={nav} go={go} finish={(target) => go(target)} titleId="t" view={view} />} />));
    show2(FULL_VIEW);
    expect(screen.getByRole('button', { name: en['student.tile.newGoal'] })).toBeTruthy();
    cleanup();
    show2({ ...FULL_VIEW, tiles: FULL_VIEW.tiles.filter((x) => x !== 'newGoal'), newGoal: false, ownGoal: false });
    expect(screen.queryByRole('button', { name: en['student.tile.newGoal'] })).toBeNull();
    expect(screen.getByText(en['student.goals.teacherWill'])).toBeTruthy();
    expect(screen.queryByText(en['student.how.needGoal'])).toBeNull();
  });
});

describe('buttons never go dead on the student page (S47, D-267)', () => {
  it('no screen of the student page has a disabled button: what is missing is said instead (Simple, avatar and picture screens too)', () => {
    // Every file of the page (S47 review: the list once left out the avatar, picture and Simple screens).
    const files = readdirSync('src/client/student', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'));
    for (const must of ['AvatarPanel.tsx', 'PictureEditor.tsx', 'AvatarPictureScreen.tsx', 'StudentApp.tsx']) expect(files).toContain(must);
    expect(files.filter((f) => /^simple[\\/]/u.test(f)).length).toBeGreaterThanOrEqual(4);
    for (const f of files) expect(readFileSync(`src/client/student/${f}`, 'utf8'), f).not.toMatch(/isDisabled/u);
    // Shared with the teacher area, but part of the page: the evidence form and the avatar creator (D-355).
    for (const f of ['src/client/modules/goals/EvidenceAdder.tsx', 'src/client/avatars/AvatarCreator.tsx']) expect(readFileSync(f, 'utf8'), f).not.toMatch(/isDisabled/u);
  });

  it('How is it going? (Full): with one goal the faces come first ("Step 1 of 2"); Save with no words says so and sends nothing', async () => {
    await preloadWritingScreens();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const data = section('sub-en', { canWrite: true });
    render(wrap(<Harness start={{ ...HOME, screen: 'howIsItGoing' }} render={({ nav, go }) => <HowIsItGoing data={data} subjectId="sub-en" media={media} nav={nav} go={go} finish={(target) => go(target)} titleId="t" />} />));
    expect(screen.queryByText(en['student.whichGoal'])).toBeNull();
    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    // Five different faces, each with its word.
    const faces = [1, 2, 3, 4, 5].map((n) => screen.getByTestId(`how-face-${n}`));
    expect(new Set(faces.map((f) => f.querySelector('svg.cc-face')!.innerHTML)).size).toBe(5);
    expect(faces.map((f) => f.textContent)).toEqual([1, 2, 3, 4, 5].map((n) => en[`student.how.face.${n}` as 'student.how.face.1']));
    fireEvent.click(faces[3]!);
    expect(screen.getByText('Step 2 of 2')).toBeTruthy();
    const save = screen.getByRole('button', { name: en['student.how.save'] });
    expect(save.hasAttribute('disabled')).toBe(false);
    fireEvent.click(save);
    expect(screen.getByText(en['student.missing.words'], { exact: false })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText(en['student.reflectionWords']));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('How is it going? asks "Which goal?" with two or more goals ("Step 1 of 3")', () => {
    const data = section('sub-en', { canWrite: true, goals: [goal('g1', 'sub-en'), goal('g2', 'sub-en', { text: 'I will write a story.' })] });
    render(wrap(<Harness start={{ ...HOME, screen: 'howIsItGoing' }} render={({ nav, go }) => <HowIsItGoing data={data} subjectId="sub-en" media={media} nav={nav} go={go} finish={(target) => go(target)} titleId="t" />} />));
    expect(screen.getByText(en['student.whichGoal'])).toBeTruthy();
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
  });

  it('Show my work: Save pressed too early says what is missing for the way chosen', () => {
    const props = { goals: [], media: { photos: true, audio: true, documents: true, video: false }, idPrefix: 'w', upload: vi.fn(), add: vi.fn(), run: vi.fn(), layout: 'steps' as const };
    render(wrap(<EvidenceAdder {...props} />));
    // The ways come in groups (S47).
    expect(screen.getByRole('group', { name: en['evidence.group.pictures'] })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: en['evidence.mode.text'] }));
    fireEvent.click(screen.getByRole('button', { name: en['student.work.save'] }));
    expect(screen.getByText(en['student.missing.words'], { exact: false })).toBeTruthy();
    cleanup();
    render(wrap(<EvidenceAdder {...props} />));
    fireEvent.click(screen.getByRole('button', { name: en['evidence.mode.document'] }));
    fireEvent.click(screen.getByRole('button', { name: en['student.work.save'] }));
    expect(screen.getByRole('status').textContent).toContain(en['student.missing.file']);
    cleanup();
    render(wrap(<EvidenceAdder {...props} />));
    fireEvent.click(screen.getByRole('button', { name: en['evidence.mode.voice'] }));
    fireEvent.click(screen.getByRole('button', { name: en['student.work.save'] }));
    expect(screen.getByText(en['student.missing.recording'])).toBeTruthy();
    expect(props.run).not.toHaveBeenCalled();
  });

  it('the student faces are five different drawings in theme tokens only (D-268)', () => {
    const { container } = render(
      <div>
        {[1, 2, 3, 4, 5].map((n) => (
          <StudentFace key={n} value={n} />
        ))}
      </div>,
    );
    const svgs = [...container.querySelectorAll('svg')];
    expect(svgs.map((s) => s.getAttribute('data-face'))).toEqual(['1', '2', '3', '4', '5']);
    expect(new Set(svgs.map((s) => s.innerHTML)).size).toBe(5);
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{3,6}\b|rgb\(/iu);
  });
});

function StarterBox({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  return (
    <>
      <SentenceStarters starters={['I want to get better at ___.', 'Today I learned ___.']} value={value} onChange={setValue} target={ref} />
      <textarea aria-label="box" ref={ref} value={value} onChange={(e) => setValue(e.target.value)} />
    </>
  );
}

describe('changing the words of a goal: the focus goes back to "Change my words" (UX-3, STU)', () => {
  const mine = () => section('sub-en', { canWrite: true, goals: [goal('g-own', 'sub-en', { authorType: 'student' })] });
  const editButton = () => document.querySelector<HTMLButtonElement>('[data-edit-for="g-own"]');
  const show = () => {
    render(wrap(<GoalScreen data={mine()} subjectId="sub-en" media={media} nav={{ ...HOME, screen: 'goal', goal: 'g-own' }} go={() => undefined} finish={() => undefined} titleId="t" />));
    // Change my words for the goal sits in the "Change or delete" fold (S47, D-266).
    fireEvent.click(screen.getByRole('button', { name: en['student.goals.changeDelete'] }));
  };

  // The browser may paint (and run animation-frame callbacks) before React has put the button back on
  // the page. An animation frame that fires at once is that order of events, every time.
  const frameBeforeCommit = () =>
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });

  it('after Cancel, also when the next frame comes before the page has redrawn', async () => {
    frameBeforeCommit();
    show();
    fireEvent.click(editButton()!);
    await screen.findByTestId('student-edit-words');
    expect(editButton()).toBeNull(); // the button is not on the page while the editor is open
    fireEvent.click(screen.getByRole('button', { name: en['common.cancel'] }));
    expect(screen.queryByTestId('student-edit-words')).toBeNull();
    expect(editButton()).not.toBeNull();
    expect(document.activeElement).toBe(editButton());
  });

  it('after Save, also when the next frame comes before the page has redrawn', async () => {
    frameBeforeCommit();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    show();
    fireEvent.click(editButton()!);
    const editor = await screen.findByTestId('student-edit-words');
    fireEvent.change(editor.querySelector('textarea')!, { target: { value: 'I will read two short comics every week.' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: en['student.edit.save'] }));
    });
    expect(fetchMock).toHaveBeenCalled();
    expect(screen.queryByTestId('student-edit-words')).toBeNull();
    expect(document.activeElement).toBe(editButton());
  });
});

describe('sentence starters (D-152)', () => {
  it('shows the blank as "…"; a tap fills the empty box and selects the blank', () => {
    render(wrap(<StarterBox />));
    expect(chipText('I want to get better at ___.')).toBe('I want to get better at …');
    fireEvent.click(screen.getByRole('button', { name: 'I want to get better at …' }));
    const box = screen.getByLabelText('box') as HTMLTextAreaElement;
    expect(box.value).toBe('I want to get better at ___.');
    expect(document.activeElement).toBe(box);
    expect([box.selectionStart, box.selectionEnd]).toEqual([24, 27]);
    // Still only a starter: another tap replaces it without asking.
    fireEvent.click(screen.getByRole('button', { name: 'Today I learned …' }));
    expect(box.value).toBe('Today I learned ___.');
  });

  it('asks "Replace your words?" before replacing the child’s own words; after No the focus is back on the chip', () => {
    render(wrap(<StarterBox initial="I like foxes." />));
    fireEvent.click(screen.getByRole('button', { name: 'Today I learned …' }));
    expect(screen.getByTestId('inline-confirm').textContent).toContain(en['starters.replace']);
    expect(document.activeElement?.textContent).toBe(en['starters.replaceNo']);
    fireEvent.click(screen.getByRole('button', { name: en['starters.replaceNo'] }));
    expect((screen.getByLabelText('box') as HTMLTextAreaElement).value).toBe('I like foxes.');
    expect(screen.queryByTestId('inline-confirm')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Today I learned …' }));
    fireEvent.click(screen.getByRole('button', { name: 'Today I learned …' }));
    fireEvent.click(screen.getByRole('button', { name: en['starters.replaceYes'] }));
    expect((screen.getByLabelText('box') as HTMLTextAreaElement).value).toBe('Today I learned ___.');
  });

  it('new goal: own words with starters; the hint shows only when Next is pressed, an unfinished starter never reaches the server', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const data = section('sub-en', { canWrite: true });
    render(wrap(<Harness start={{ ...HOME, screen: 'newGoal' }} render={({ nav, go }) => <NewGoal data={data} subjectId="sub-en" media={media} nav={nav} go={go} finish={(target) => go(target)} titleId="t" />} />));
    fireEvent.click(screen.getByRole('button', { name: /Reading/u }));
    // No presets in this category: own words straight away, with the goal starters.
    expect(screen.getByTestId('new-goal-own')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'I want to get better at …' }));
    expect(screen.queryByText(en['textCheck.STARTER_UNFINISHED'], { exact: false })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: en['student.next'] }));
    expect(screen.getByText(en['textCheck.STARTER_UNFINISHED'], { exact: false })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    // Only the end blank deleted: still unfinished, and the hint does not talk about a ___ that is gone.
    fireEvent.change(screen.getByLabelText(en['student.myGoalWords']), { target: { value: 'I want to get better at.' } });
    fireEvent.click(screen.getByRole('button', { name: en['student.next'] }));
    expect(screen.getByText(en['starters.addWords'], { exact: false })).toBeTruthy();
    expect(screen.queryByText(en['textCheck.STARTER_UNFINISHED'], { exact: false })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    // Typing clears the hint; a finished sentence moves on to the practice ideas.
    fireEvent.change(screen.getByLabelText(en['student.myGoalWords']), { target: { value: 'I want to get better at reading stories.' } });
    expect(screen.queryByText(en['textCheck.STARTER_UNFINISHED'], { exact: false })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: en['student.next'] }));
    expect(screen.getByRole('heading', { name: en['student.newGoal.practice'] })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Read … at bedtime.' })).toBeTruthy();
    // A real practice idea that is a starter without its middle blank is accepted (S14d review, D-123).
    fireEvent.change(screen.getByLabelText(en['student.newGoal.idea']), { target: { value: 'Read at bedtime' } });
    fireEvent.click(screen.getByRole('button', { name: en['student.newGoal.addIdea'] }));
    expect(screen.getByRole('list', { name: en['student.newGoal.ideas'] }).textContent).toContain('Read at bedtime');
    expect(screen.queryByText(en['starters.addWords'], { exact: false })).toBeNull();
  });
});

describe('new achievement celebration in the class language (D-099, D-122)', () => {
  // `celebrated` in AchievementsSection.tsx is module-level on purpose (one visit = one page load); the
  // file's cleanup resets it, and every test still takes fresh ids so none depends on the reset.
  let next = 0;
  const badge = (name = { en: 'Kind helper', tr: 'Nazik yardımcı' }) => ({
    id: `badge-${++next}`,
    awardId: `award-${next}`,
    name,
    description: { en: 'Helped a classmate', tr: 'Bir arkadaşına yardım etti' },
    icon: 'star',
    tier: 'none',
    category: 'teacher',
    awardedAt: Date.UTC(2026, 10, 20),
    by: null,
    isNew: true,
  });
  type Language = { mainLanguage: 'en' | 'tr'; secondLanguageEnabled: boolean };
  const page = (language: Language, earned: unknown[] = [badge()], theme = 'default') => ({
    student: { fullName: 'Deniz Örnek', initials: 'DÖ', avatarHue: 120 },
    className: '3-Demo',
    theme,
    display: { animations: true, sounds: true, soundVolume: 80 },
    language,
    media: { photos: false, audio: false, documents: false, video: false },
    subjects: [{ subjectId: 'subject-1', name: { en: 'English', tr: 'İngilizce' }, sections: [{ key: 'achievements', data: { earned, locked: [], level: null } }], page: FULL_VIEW }],
    avatar: {
      spec: null,
      generated: generatedAvatar('student-1'),
      locked: false,
      fallback: 'initials',
      earned: [],
      picture: { state: 'off', approvedUrl: null, pending: null, refused: null },
    },
    textLimits: { minGoalWords: 1, minGoalLetters: 1 },
  });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  /** Serves the pages in turn (the last one again and again) and the "seen" answers in turn (then ok). */
  const serve = (pages: unknown[], seen: Array<() => Response | Promise<Response>> = []) =>
    vi.fn(async (url: string) => {
      if (String(url).includes('/api/student/page')) return json(pages.length > 1 ? pages.shift() : pages[0]);
      return (seen.shift() ?? (() => json({ ok: true })))();
    });
  const seenRequests = (f: ReturnType<typeof serve>) => (f.mock.calls as unknown as Array<[string, RequestInit?]>).filter(([u]) => String(u).includes('/achievements/seen'));
  const seenCalls = (f: ReturnType<typeof serve>) => seenRequests(f).length;
  /** The award ids each "seen" request named, in order. */
  const seenBodies = (f: ReturnType<typeof serve>) => seenRequests(f).map(([, init]) => (JSON.parse(String(init?.body)) as { awardIds: string[] }).awardIds);
  const pageCalls = (f: ReturnType<typeof serve>) => f.mock.calls.filter(([u]) => String(u).includes('/api/student/page')).length;
  const newBadge = (locale: Locale, name: string) => (locale === 'tr' ? tr : en)['achievements.newBadge'].replace('{name}', name);
  /** Like the student page: the StudentApp in its own QueryClient (returned for refetches). */
  const renderPage = () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <StudentApp token={null} />
      </QueryClientProvider>,
    );
    return qc;
  };
  const english = { mainLanguage: 'en', secondLanguageEnabled: false } as const;

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('a Turkish-only class celebrates in Turkish even when this device last showed English', async () => {
    localStorage.clear(); // a fresh device: the saved student locale is English
    const fetch = serve([page({ mainLanguage: 'tr', secondLanguageEnabled: false })]);
    vi.stubGlobal('fetch', fetch);
    renderPage();
    const shown = await screen.findByTestId('celebration');
    expect(shown.textContent).toContain(newBadge('tr', 'Nazik yardımcı'));
    expect(shown.textContent).not.toContain('New achievement');
    await vi.waitFor(() => expect(seenCalls(fetch)).toBe(1));
  });

  it('a class with two languages celebrates at once in the language this device saved (Turkish)', async () => {
    localStorage.setItem('cc.studentLocale', 'tr');
    const fetch = serve([page({ mainLanguage: 'en', secondLanguageEnabled: true })]);
    vi.stubGlobal('fetch', fetch);
    renderPage();
    const shown = await screen.findByTestId('celebration');
    expect(shown.textContent).toContain(newBadge('tr', 'Nazik yardımcı'));
    expect(document.documentElement.lang).toBe('tr');
    await vi.waitFor(() => expect(seenCalls(fetch)).toBe(1));
  });

  it('a Simple page celebrates a new achievement the same way and reports it seen once (S47d)', async () => {
    const all = { modules: { goals: true, classPoints: true, achievements: true, homework: true }, media: { photos: true, audio: true, video: true } };
    const base = page(english);
    const simple = { ...base, subjects: base.subjects.map((s) => ({ ...s, page: effectivePage(defaultStudentPageSettings('simple'), all) })) };
    const fetch = serve([simple]);
    vi.stubGlobal('fetch', fetch);
    renderPage();
    const shown = await screen.findByTestId('celebration');
    expect(shown.textContent).toContain(newBadge('en', 'Kind helper'));
    expect(screen.getByTestId('student-page').getAttribute('data-layout')).toBe('simple');
    await vi.waitFor(() => expect(seenCalls(fetch)).toBe(1));
  });

  it('an English-only class waits for English when this device saved Turkish', async () => {
    localStorage.setItem('cc.studentLocale', 'tr');
    const fetch = serve([page(english)]);
    vi.stubGlobal('fetch', fetch);
    renderPage();
    const shown = await screen.findByTestId('celebration');
    expect(shown.textContent).toContain(newBadge('en', 'Kind helper'));
    expect(shown.textContent).not.toContain('Nazik yardımcı');
    await vi.waitFor(() => expect(seenCalls(fetch)).toBe(1));
  });

  it('a badge that arrives on a later refetch is celebrated and reported as seen too, each badge once', async () => {
    const first = badge();
    const later = badge({ en: 'Brave reader', tr: 'Cesur okur' });
    const old = (b: typeof first) => ({ ...b, isNew: false });
    // The first page brings one new badge; the refetch after "seen" has none; a later refetch brings another.
    const fetch = serve([page(english, [first]), page(english, [old(first)]), page(english, [later, old(first)]), page(english, [old(later), old(first)])]);
    vi.stubGlobal('fetch', fetch);
    const qc = renderPage();
    expect((await screen.findByTestId('celebration')).textContent).toContain(newBadge('en', 'Kind helper'));
    await vi.waitFor(() => expect(seenCalls(fetch)).toBe(1));
    await vi.waitFor(() => expect(fetch.mock.calls.length).toBe(3)); // page, seen, page again
    await act(() => qc.invalidateQueries());
    // It waits for its turn while the first is on screen (D-326).
    await vi.waitFor(() => expect(screen.getByTestId('celebration').textContent).toContain(newBadge('en', 'Brave reader')), { timeout: 5000 });
    await vi.waitFor(() => expect(seenCalls(fetch)).toBe(2));
    // The page after the second report has nothing new: wait for it and a while after it, then no third report.
    await vi.waitFor(() => expect(pageCalls(fetch)).toBe(4));
    await act(() => qc.invalidateQueries());
    await vi.waitFor(() => expect(pageCalls(fetch)).toBe(5));
    await act(() => new Promise((r) => setTimeout(r, 100)));
    expect(seenBodies(fetch)).toEqual([[first.awardId], [later.awardId]]);
  });

  // FR2 (STU-3, STU-4): a slow or dropped connection at home must not cost the child the screen they are on.
  it('a refetch that fails keeps the page the child is on; only a refused link (401) replaces it', async () => {
    let answer: () => Response | Promise<Response> = () => json(page(english, []));
    const fetch = vi.fn(async (url: string) => (String(url).includes('/api/student/page') ? answer() : json({ ok: true })));
    vi.stubGlobal('fetch', fetch);
    const qc = renderPage();
    await screen.findByTestId('student-page');
    answer = () => Promise.reject(new TypeError('Failed to fetch'));
    await act(() => qc.invalidateQueries());
    await vi.waitFor(() => expect(fetch.mock.calls.length).toBe(2));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(screen.getByTestId('student-page')).toBeTruthy();
    expect(screen.queryByText(en['common.error'])).toBeNull();
    answer = () => json({ error: { code: 'INTERNAL', message: 'x' } }, 500);
    await act(() => qc.invalidateQueries());
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(screen.getByTestId('student-page')).toBeTruthy();
    answer = () => json({ error: { code: 'UNAUTHENTICATED', message: 'x' } }, 401);
    await act(() => qc.invalidateQueries());
    await screen.findByTestId('student-link-gone');
    expect(screen.queryByTestId('student-page')).toBeNull();
  });

  it('a first load that fails offers "Try again", which fetches the page again (no dead end)', async () => {
    let answer: () => Response | Promise<Response> = () => Promise.reject(new TypeError('Failed to fetch'));
    const fetch = vi.fn(async (url: string) => (String(url).includes('/api/student/page') ? answer() : json({ ok: true })));
    vi.stubGlobal('fetch', fetch);
    renderPage();
    const retry = await screen.findByTestId('student-link-retry');
    expect(retry.querySelector('[role="alert"]')).toBeTruthy();
    answer = () => json(page(english, []));
    fireEvent.click(screen.getByRole('button', { name: en['student.retry.button'] }));
    await screen.findByTestId('student-page');
  });

  it('a failed "seen" report is tried again (no unhandled rejection, no second celebration); a refused one is given up', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // A busy server, then no connection, then success.
    const fetch = serve([page(english)], [() => json({ error: { code: 'RATE_LIMITED', message: 'x' } }, 429), () => Promise.reject(new TypeError('Failed to fetch'))]);
    vi.stubGlobal('fetch', fetch);
    renderPage();
    await screen.findByTestId('celebration');
    await vi.waitFor(() => expect(seenCalls(fetch)).toBe(1));
    await act(() => vi.advanceTimersByTimeAsync(SEEN_RETRY_MS[0]));
    await vi.waitFor(() => expect(seenCalls(fetch)).toBe(2));
    await act(() => vi.advanceTimersByTimeAsync(SEEN_RETRY_MS[1]));
    await vi.waitFor(() => expect(seenCalls(fetch)).toBe(3));
    // Success refetches the page (this server still says "new"): not celebrated again this visit, no more reports.
    await act(() => vi.advanceTimersByTimeAsync(CELEBRATION_MS + 100));
    expect(screen.queryByTestId('celebration')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(SEEN_RETRY_MS[2] * 2));
    expect(screen.queryByTestId('celebration')).toBeNull();
    expect(seenCalls(fetch)).toBe(3);
    cleanup();

    // A refused request (the link was revoked) is not retried.
    const refused = serve([page(english)], [() => json({ error: { code: 'UNAUTHENTICATED', message: 'x' } }, 401)]);
    vi.stubGlobal('fetch', refused);
    renderPage();
    await screen.findByTestId('celebration');
    await vi.waitFor(() => expect(seenCalls(refused)).toBe(1));
    await act(() => vi.advanceTimersByTimeAsync(SEEN_RETRY_MS.reduce((a, x) => a + x, 0) + 1000));
    expect(seenCalls(refused)).toBe(1);
  });

  it('draws no pattern before the child’s theme is known, so the default theme’s picture is never loaded for nothing; a page that cannot be read has it (D-328, S58a)', async () => {
    setDisplay({ theme: DEFAULT_THEME });
    let send!: (r: Response) => void;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).includes('/api/student/page') ? new Promise<Response>((done) => (send = done)) : json({ ok: true }))));
    try {
      renderPage();
      await vi.waitFor(() => expect(send).toBeTypeOf('function'));
      expect(screen.queryByTestId('theme-pattern')).toBeNull();
      send(json(page(english, [], 'deepsea')));
      await screen.findByTestId('student-page');
      expect(await screen.findByTestId('theme-pattern')).toBeTruthy();
      expect(getDisplay().theme).toBe('deepsea');
    } finally {
      setDisplay({ theme: DEFAULT_THEME });
    }
    cleanup();
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    renderPage();
    await screen.findByTestId('student-link-retry');
    expect(await screen.findByTestId('theme-pattern')).toBeTruthy();
  });

  it.each([
    ['arrives', 'deepsea'],
    ['is not there (404)', DEFAULT_THEME],
    ['cannot be fetched', DEFAULT_THEME],
  ] as const)('an imported theme on its way: no picture of the default theme, only the strip’s place; then the package %s (S58a review, D-328)', async (how, drawn) => {
    const imported = JSON.parse(readFileSync('docs/examples/harbour.theme.json', 'utf8')) as { key: string };
    let answer!: { send: (r: Response) => void; fail: (e: Error) => void };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/api/themes/custom/')) return new Promise<Response>((send, fail) => (answer = { send, fail }));
        return json(String(url).includes('/api/student/page') ? page(english, [], imported.key) : { ok: true });
      }),
    );
    // Every address an <img> of the page ever had.
    const seen = new Set<string>();
    const watch = new MutationObserver(() => document.querySelectorAll('img').forEach((i) => seen.add(i.getAttribute('src') ?? '')));
    watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
    const pictures = (key: 'deepsea' | typeof DEFAULT_THEME) => Object.values(themeOf(key).pictures).flat() as string[];
    try {
      setDisplay({ theme: DEFAULT_THEME });
      installThemeStyles();
      renderPage();
      await screen.findByTestId('student-page');
      await vi.waitFor(() => expect(answer).toBeDefined());
      await act(async () => void (await new Promise((r) => setTimeout(r, 30))));
      expect(getDisplay().theme).toBe(imported.key);
      expect(screen.queryByTestId('theme-pattern')).toBeNull();
      expect(document.querySelector('.cc-student-strip')).not.toBeNull();
      expect([...seen]).toEqual([]);
      if (how === 'arrives') answer.send(json(imported));
      else if (how === 'cannot be fetched') answer.fail(new TypeError('Failed to fetch'));
      else answer.send(json({ error: { code: 'NOT_FOUND', message: 'Theme not found' } }, 404));
      expect(await screen.findByTestId('theme-pattern')).toBeTruthy();
      await vi.waitFor(() => expect(document.querySelector('.cc-student-strip__scene')?.getAttribute('src')).toBe(themeOf(drawn).pictures['scene.strip']));
      expect([...seen].filter((src) => !pictures(drawn).includes(src))).toEqual([]);
    } finally {
      watch.disconnect();
      cleanup();
      setDisplay({ theme: DEFAULT_THEME });
      removeCustomTheme(imported.key);
      resetThemeLoader();
    }
  });

  it('the sounds use the class theme the overlay shows, also when the page is ready at once', async () => {
    const fetch = serve([page(english, [badge()], 'deepsea')]);
    vi.stubGlobal('fetch', fetch);
    const play = vi.spyOn(sounds, 'play').mockReturnValue(true);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPage();
      await screen.findByTestId('celebration');
      await act(() => vi.advanceTimersByTimeAsync(1000));
      const own = themeOf('deepsea').sounds!;
      expect(own.fanfare).not.toEqual(themeOf(DEFAULT_THEME).sounds!.fanfare);
      expect(play.mock.calls.map(([sound, , event]) => [event, sound])).toEqual([
        ['fanfare', own.fanfare],
        ['clapping', own.clapping],
        ['fireworks', own.fireworks],
      ]);
      expect(getDisplay().theme).toBe('deepsea');
      await vi.waitFor(() => expect(seenCalls(fetch)).toBe(1));
    } finally {
      play.mockRestore();
      setDisplay({ theme: DEFAULT_THEME });
    }
  });
});

describe('the "seen" queue: one request at a time, one retry chain (D-122)', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const busy = () => json({ error: { code: 'INTERNAL', message: 'x' } }, 503);
  /** Each "seen" request waits for the test to answer it; returns the requests' award ids and the answer hooks. */
  const manual = () => {
    const bodies: string[][] = [];
    const answers: Array<(r: Response) => void> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        bodies.push((JSON.parse(String(init?.body)) as { awardIds: string[] }).awardIds);
        return new Promise<Response>((resolve) => answers.push(resolve));
      }),
    );
    const answer = async (r: Response) => {
      answers.shift()!(r);
      await vi.advanceTimersByTimeAsync(0);
    };
    return { bodies, answer };
  };
  let n = 0;
  const id = () => `queue-award-${++n}`;

  afterEach(() => void vi.useRealTimers());

  it('a badge celebrated while a retry waits joins that retry: no second chain, the backoff is kept, three retries in all', async () => {
    vi.useFakeTimers();
    const { bodies, answer } = manual();
    const [a, b] = [id(), id()];
    const seen = vi.fn();
    queueSeen([a], seen);
    expect(bodies).toEqual([[a]]);
    await answer(json({ error: { code: 'RATE_LIMITED', message: 'x' } }, 429));
    // During the wait: queued, but no request of its own and the wait is not cut short.
    queueSeen([b], seen);
    await vi.advanceTimersByTimeAsync(SEEN_RETRY_MS[0] - 1);
    expect(bodies).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(bodies).toEqual([[a], [a, b]]);
    await answer(busy());
    await vi.advanceTimersByTimeAsync(SEEN_RETRY_MS[1]);
    await answer(busy());
    await vi.advanceTimersByTimeAsync(SEEN_RETRY_MS[2]);
    expect(bodies).toHaveLength(4);
    await answer(busy()); // the last try: given up
    await vi.advanceTimersByTimeAsync(120_000);
    expect(bodies).toHaveLength(4);
    expect(seen).not.toHaveBeenCalled();
    // The next celebration reports at once with a fresh count, only its own badge.
    const c = id();
    queueSeen([c], seen);
    expect(bodies[4]).toEqual([c]);
    await answer(json({ ok: true }));
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('a badge added during the last failing request is sent after the give-up; one added during a successful request after it', async () => {
    vi.useFakeTimers();
    const { bodies, answer } = manual();
    const [a, b, c] = [id(), id(), id()];
    const seen = vi.fn();
    queueSeen([a], seen);
    await answer(busy());
    for (const wait of SEEN_RETRY_MS) {
      await vi.advanceTimersByTimeAsync(wait);
      if (wait !== SEEN_RETRY_MS[2]) await answer(busy());
    }
    expect(bodies).toEqual([[a], [a], [a], [a]]);
    queueSeen([b], seen); // while the last try runs
    expect(bodies).toHaveLength(4);
    await answer(busy());
    expect(bodies[4]).toEqual([b]);
    queueSeen([c], seen); // while that one runs
    await answer(json({ ok: true }));
    expect(bodies[5]).toEqual([c]);
    await answer(json({ ok: true }));
    expect(seen).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(bodies).toHaveLength(6);
  });

  it('the test reset clears a waiting retry and ignores a request still running', async () => {
    vi.useFakeTimers();
    const { bodies, answer } = manual();
    const [a, b, c, d] = [id(), id(), id(), id()];
    const seen = vi.fn();
    queueSeen([a], seen);
    await answer(busy()); // a retry now waits
    resetSeenQueueForTests();
    queueSeen([b], seen);
    expect(bodies).toEqual([[a], [b]]); // at once, not after the wait
    resetSeenQueueForTests(); // b still running
    queueSeen([c], seen);
    expect(bodies).toEqual([[a], [b], [c]]);
    await answer(json({ ok: true })); // b's late answer: ignored
    expect(seen).not.toHaveBeenCalled();
    queueSeen([d], seen); // c still running: d waits for it
    expect(bodies).toHaveLength(3);
    await answer(json({ ok: true }));
    expect(bodies[3]).toEqual([d]);
    await answer(json({ ok: true }));
    expect(seen).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(bodies).toHaveLength(4);
  });

  it('a refused request is given up at once, and the queue keeps working', async () => {
    vi.useFakeTimers();
    const { bodies, answer } = manual();
    const [a, b] = [id(), id()];
    queueSeen([a], () => undefined);
    await answer(json({ error: { code: 'UNAUTHENTICATED', message: 'x' } }, 401));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(bodies).toEqual([[a]]);
    queueSeen([b], () => undefined);
    await answer(json({ ok: true }));
    expect(bodies).toEqual([[a], [b]]);
  });
});
