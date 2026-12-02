// @vitest-environment jsdom
/**
 * The teacher's Student page panel (S47, D-260 to D-262) and the student page following it: the cap of six
 * tiles in Simple says why instead of saving, a tile whose module is off is a note (D-233) and not a switch,
 * the order buttons move among the shown tiles, Full shows its hint instead of the Simple options, and the
 * student home keeps the teacher's order and leaves out tiles that are off. Fictional data only.
 */
import axe from 'axe-core';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { screensOf, tilesOf } from '../../src/client/student/sections.tsx';
import { DEFAULT_GOAL_OUTCOMES, type StudentPageSection } from '../../src/shared/contracts/goals.ts';
import { defaultStudentPageSettings, effectivePage, FULL_VIEW, type StudentPageSettings } from '../../src/shared/studentPage.ts';
import { en } from '../messages.ts';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, className }: { children: ReactNode; className?: string }) => (
    <a href="/teacher/classes" className={className}>
      {children}
    </a>
  ),
}));
const { StudentPageSettingsPage } = await import('../../src/client/routes/teacher/StudentPageSettings.tsx');

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CTX = '00000000-0000-7000-8000-0000000000c1';
const CLASS = '00000000-0000-7000-8000-0000000000c2';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
type Modules = { goals: boolean; classPoints: boolean; achievements: boolean; homework: boolean };
const owned = (over: Partial<Record<keyof Modules, 'on' | 'off' | 'school'>> = {}) => ({
  classId: CLASS,
  modules: { goals: 'on', classPoints: 'on', achievements: 'on', homework: 'on', ...over },
  media: { photos: true, audio: false, video: false, documents: true, avatarPictures: false },
  avatar: { locked: false, uploads: false },
  animations: true,
  classWritable: true,
  startLayout: 'simple',
});
const panelOf = (settings: StudentPageSettings, o = owned()) => ({
  settings,
  view: effectivePage(settings, { modules: Object.fromEntries(Object.entries(o.modules).map(([k, v]) => [k, v === 'on'])) as Modules, media: { photos: true, audio: false, video: false } }),
  owned: o,
});
const contexts = { contexts: [{ id: CTX, classId: CLASS, className: '2-D', subjectName: { en: 'English', tr: 'İngilizce' } }], media: {}, available: {}, timeUpClip: false };

function mount(panel: ReturnType<typeof panelOf>) {
  const puts: StudentPageSettings[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).endsWith('/api/teacher/contexts')) return json(contexts);
    if (init?.method === 'PUT') {
      const next = (JSON.parse(String(init.body)) as { settings: StudentPageSettings }).settings;
      puts.push(next);
      return json(panelOf(next, panel.owned));
    }
    return json(panel);
  });
  vi.stubGlobal('fetch', fetch);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <I18nProvider locale="en">
        <StudentPageSettingsPage />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return puts;
}

describe('Student page panel (UX-3, D-260, D-262)', () => {
  it('Simple: six tiles at most, said in words; a module that is off is a note, not a switch', async () => {
    const s = defaultStudentPageSettings('simple');
    const puts = mount(panelOf(s, owned({ homework: 'on' })));
    const panel = await screen.findByTestId('student-page-panel');
    expect(panel.dataset.layout).toBe('simple');
    // A child in two classes with this subject follows one class's settings (D-260): said under the intro (S49, D-298).
    expect(screen.getByTestId('student-page-two-classes').textContent).toBe(en['studentPage.twoClasses']);
    // My goals + How, Work, Points, Achievements, Avatar = 6 of 6.
    expect(within(panel).getByTestId('sp-tile-count').textContent).toBe('6 of 6 tiles');
    const homework = within(panel).getByRole('switch', { name: 'My homework' });
    await act(async () => fireEvent.click(homework));
    expect(within(panel).getByTestId('sp-limit').textContent).toBe(en['error.TOO_MANY_TILES']);
    expect(puts).toHaveLength(0);
    // New goal is an option in Simple, not a row; faces and ways are there.
    expect(within(panel).queryByRole('switch', { name: 'New goal' })).toBeNull();
    expect(within(panel).getByRole('switch', { name: en['studentPage.addGoal'] })).toBeTruthy();
    expect(within(panel).getByRole('button', { name: '3 faces' }).getAttribute('aria-pressed')).toBe('true');
    // Video is off for the whole school: its switch is off and says so.
    expect((within(panel).getByRole('switch', { name: en['studentPage.way.video'] }) as HTMLInputElement).checked).toBe(false);
    expect(within(panel).getAllByText(en['studentPage.wayOffSchool'])).toHaveLength(2);
    const r = await axe.run(panel, { rules: { 'color-contrast': { enabled: false } } });
    expect(r.violations.map((v) => v.id)).toEqual([]);
  });

  it('a module switched off shows a note with who can turn it on; switching a tile off saves at once', async () => {
    const s = defaultStudentPageSettings('full');
    const puts = mount(panelOf(s, owned({ classPoints: 'off', homework: 'school' })));
    const panel = await screen.findByTestId('student-page-panel');
    const notes = within(panel).getAllByTestId('sp-tile-off');
    expect(notes.map((n) => n.textContent)).toEqual([
      `${en['studentPage.moduleOff'].replace('{name}', en['module.classPoints'])} ${en['offHint.who.you']}`,
      `${en['studentPage.moduleOff'].replace('{name}', en['module.homework'])} ${en['offHint.who.adminModules']}`,
    ]);
    expect(within(panel).getByText(en['studentPage.fullHint'])).toBeTruthy();
    expect(within(panel).queryByTestId('sp-tile-count')).toBeNull();
    await act(async () => fireEvent.click(within(panel).getByRole('switch', { name: 'My achievements' })));
    expect(puts.at(-1)!.full.on.achievements).toBe(false);
    // Move "Show my work" up: it swaps with "How is it going?".
    await act(async () => fireEvent.click(within(panel).getByRole('button', { name: 'Move Show my work up' })));
    expect(puts.at(-1)!.full.order.slice(0, 3)).toEqual(['newGoal', 'showMyWork', 'howIsItGoing']);
    // The first row cannot move up, the last cannot move down.
    expect(within(panel).getByRole('button', { name: 'Move New goal up' }).hasAttribute('disabled')).toBe(true);
    expect(within(panel).getByRole('button', { name: 'Move My avatar down' }).hasAttribute('disabled')).toBe(true);
  });
});

describe('the panel and the Simple cap (UX-6, S47 review)', () => {
  const noMedia = () => ({ ...owned(), media: { photos: false, audio: false, video: false, documents: true, avatarPictures: false } });
  const panelNoMedia = (settings: StudentPageSettings) => ({ ...panelOf(settings, noMedia()), view: effectivePage(settings, { modules: { goals: true, classPoints: true, achievements: true, homework: true }, media: { photos: false, audio: false, video: false } }) });

  it('Show my work with no way the school allows: a note on its row, not counted; a way that brings it in over the cap is refused', async () => {
    const s = defaultStudentPageSettings('simple');
    s.simple.on.homework = true;
    const puts = mount(panelNoMedia(s));
    const panel = await screen.findByTestId('student-page-panel');
    expect(within(panel).getByTestId('sp-no-ways').textContent).toBe(en['studentPage.noWays']);
    // My goals + How, Points, Achievements, Avatar, Homework = 6 of 6 (Show my work does not count).
    expect(within(panel).getByTestId('sp-tile-count').textContent).toBe('6 of 6 tiles');
    await act(async () => fireEvent.click(within(panel).getByRole('switch', { name: en['studentPage.way.text'] })));
    expect(within(panel).getByTestId('sp-limit').textContent).toBe(en['error.TOO_MANY_TILES']);
    expect(puts).toHaveLength(0);
  });

  it('in Full, a Simple set a module pushed over the cap does not block other changes', async () => {
    const s = defaultStudentPageSettings('full');
    s.simple.on.homework = true;
    // Seven Simple tiles count with every module and the camera on; the panel only shows Full.
    const puts = mount(panelOf(s));
    const panel = await screen.findByTestId('student-page-panel');
    await act(async () => fireEvent.click(within(panel).getByRole('switch', { name: en['studentPage.listen'] })));
    expect(puts).toHaveLength(1);
    expect(puts[0]!.listen).toBe(false);
    await act(async () => fireEvent.click(within(panel).getByTestId('sp-layout-simple')));
    expect(puts.at(-1)!.layout).toBe('simple');
    expect(within(panel).getByTestId('sp-limit').textContent).toBe('');
  });
});

describe('the student home follows the view (STU-5, D-262)', () => {
  const goalsData = { goals: [], evidence: [], feedback: [], categories: [], presets: [], outcomes: DEFAULT_GOAL_OUTCOMES, canWrite: true, textLimits: { minGoalWords: 3, minGoalLetters: 12 }, starters: [], homeGoalId: null };
  const sections: StudentPageSection[] = [
    { key: 'goals', data: goalsData },
    { key: 'homework', data: { assignments: [] } },
    { key: 'achievements', data: { earned: [], locked: [], level: null } },
  ];
  it('keeps the teacher’s order and leaves out tiles that are off; My goals is reached from the goal card, never a tile (S47, D-266)', () => {
    expect(tilesOf(sections).map((x) => x.screen)).toEqual(['newGoal', 'howIsItGoing', 'showMyWork', 'achievements', 'homework', 'avatar']);
    const view = { ...FULL_VIEW, tiles: ['homework', 'showMyWork', 'achievements'] as typeof FULL_VIEW.tiles, newGoal: false, ownGoal: false };
    expect(tilesOf(sections, view).map((x) => x.screen)).toEqual(['homework', 'showMyWork', 'achievements']);
    // A screen whose tile is off cannot be opened either (D-262).
    expect(screensOf(sections, view).map((x) => x.screen)).toEqual(['goals', 'goal', 'showMyWork', 'homework', 'achievements']);
    const simple = effectivePage(defaultStudentPageSettings('simple'), { modules: { goals: true, classPoints: false, achievements: true, homework: true }, media: { photos: true, audio: true, video: false } });
    expect(simple.ways).toEqual(['camera', 'voice']);
    // Simple's New goal is the button inside My goals: a screen, never a home tile.
    expect(tilesOf(sections, simple).map((x) => x.screen)).toEqual(['howIsItGoing', 'showMyWork', 'achievements', 'avatar']);
    expect(screensOf(sections, simple).map((x) => x.screen)).toContain('newGoal');
  });
});
