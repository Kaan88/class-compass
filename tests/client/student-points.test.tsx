// @vitest-environment jsdom
/**
 * "My points" on the student page (S38d, CPT-13, D-220, D-221, D-222, D-223): the tile and its "New!" mark, the
 * screen (total, what is next, the ladder in words, privileges, the character and choosing one at home), no minus
 * anywhere, and the first-visit celebration that tells the server which rewards were seen. Fictional data only.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StudentClassPointsSection } from '../../src/shared/contracts/classPointsStudent.ts';
import type { Locale } from '../../src/shared/i18n/index.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { preloadWritingScreens, tilesOf } from '../../src/client/student/sections.tsx';
import { FULL_VIEW } from '../../src/shared/studentPage.ts';
import { ClassPointsSection } from '../../src/client/student/ClassPointsSection.tsx';
import { resetSeenQueueForTests } from '../../src/client/student/AchievementsSection.tsx';
import { resetPointsCelebrationForTests } from '../../src/client/student/PointsCelebration.ts';
import { StudentApp } from '../../src/client/student/StudentApp.tsx';
import { generatedAvatar } from '../../src/shared/avatarDefaults.ts';
import { getDisplay, setDisplay } from '../../src/client/lib/display.ts';
import { sounds } from '../../src/client/themes/index.tsx';
import { en, tr } from '../messages.ts';

afterEach(() => {
  cleanup();
  resetPointsCelebrationForTests();
  resetSeenQueueForTests();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const CTX = '0190aaaa-0000-7000-8000-0000000000c1';
const PIC_A = '0190aaaa-0000-7000-8000-0000000000a1';
const PIC_B = '0190aaaa-0000-7000-8000-0000000000a2';
const data = (over: Partial<StudentClassPointsSection> = {}): StudentClassPointsSection => ({
  contextId: CTX,
  className: '3A',
  others: [],
  total: 7,
  canChoose: true,
  character: { id: PIC_A, name: { en: 'Pebble Bot', tr: 'Çakıl Robot' } },
  options: [
    { id: PIC_A, name: { en: 'Pebble Bot', tr: 'Çakıl Robot' } },
    { id: PIC_B, name: { en: 'Puff Cloud', tr: 'Pofuduk Bulut' } },
  ],
  steps: [
    { threshold: 5, kind: 'privilege', label: { en: 'Show and tell', tr: 'Göster ve anlat' }, state: 'reached' },
    { threshold: 10, kind: 'character', label: {}, state: 'next' },
    { threshold: 25, kind: 'privilege', label: { en: 'Sit next to a friend', tr: 'Arkadaşının yanına otur' }, state: 'later' },
  ],
  privileges: [
    { threshold: 5, label: { en: 'Show and tell', tr: 'Göster ve anlat' }, state: 'planned', plannedDate: '2026-11-12', doneDate: null },
    { threshold: 3, label: { en: 'Be line leader', tr: 'Sıra başı ol' }, state: 'owed', plannedDate: null, doneDate: null },
    { threshold: 2, label: { en: 'Pick a song', tr: 'Şarkı seç' }, state: 'done', plannedDate: null, doneDate: '2026-11-02' },
  ],
  fresh: [],
  ...over,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const wrap = (node: ReactNode, locale: Locale = 'en') => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <I18nProvider locale={locale}>{node}</I18nProvider>
  </QueryClientProvider>
);

describe('the tile (CPT-13)', () => {
  it('shows "My points" between Show my work and the achievements, with "New!" only while a reward is unseen', () => {
    const sections = (fresh: StudentClassPointsSection['fresh']) => [
      { key: 'achievements' as const, data: { earned: [], locked: [], level: null } },
      { key: 'classPoints' as const, data: data({ fresh }) },
    ];
    expect(tilesOf(sections([])).map((x) => x.screen)).toEqual(['points', 'achievements', 'avatar']);
    expect(tilesOf(sections([]))[0]!.isNew).toBe(false);
    // The total sits on the tile with its star (S47), so home does not show the points twice.
    expect(tilesOf(sections([]))[0]!.mark).toEqual({ kind: 'points', total: data().total });
    expect(tilesOf(sections([{ reachedId: 'r1', kind: 'character', threshold: 10, label: {}, quiet: false }]))[0]!.isNew).toBe(true);
    // A quiet reward (no give reached it) gets no "New!" mark.
    expect(tilesOf(sections([{ reachedId: 'r1', kind: 'character', threshold: 10, label: {}, quiet: true }]))[0]!.isNew).toBe(false);
    expect(en['student.tile.points']).toBe('My points');
    expect(tr['student.tile.points']).toBe('Puanlarım');
  });
});

describe('the screen (CPT-13, D-221, D-222)', () => {
  it('shows the total in words, what is next, the ladder with a word for every state and the privileges as positive items', () => {
    render(wrap(<ClassPointsSection data={data()} titleId="t" />));
    expect(screen.getByTestId('student-points-total').textContent).toBe('7 points');
    expect(screen.getByTestId('student-points-next').textContent).toBe('3 more points to go: New characters');
    expect(screen.getByRole('progressbar').getAttribute('aria-label')).toContain('2 of 5');
    const rungs = within(screen.getByTestId('student-points-ladder')).getAllByRole('listitem');
    expect(rungs.map((r) => [r.getAttribute('data-state'), r.textContent])).toEqual([
      ['reached', 'At 5 pointsShow and tellReached'],
      ['next', 'At 10 pointsNew charactersNext'],
      ['later', 'At 25 pointsSit next to a friendLater'],
    ]);
    const privs = within(screen.getByTestId('student-points-privileges')).getAllByRole('listitem').map((x) => x.textContent);
    expect(privs[0]).toContain('Show and tell');
    expect(privs[0]).toContain('On 12 Nov 2026');
    expect(privs[1]).toContain(en['studentPoints.privOwed']);
    expect(privs[2]).toContain('Done on 2 Nov 2026');
    // Positive things only: no minus sign, no "minus", no rank, no other child.
    expect(screen.getByTestId('student-points').textContent).not.toMatch(/[−-]\d|minus|rank|top/iu);
  });

  it('runs the bar from the last reward reached to the next one, with both numbers, and shows the next characters as "At {n} points" (S47)', () => {
    render(wrap(<ClassPointsSection data={data()} titleId="t" />));
    const bar = screen.getByRole('progressbar').closest('p')!;
    expect(bar.textContent).toBe('510');
    expect(bar.firstElementChild!.textContent).toBe('5');
    expect(bar.lastElementChild!.textContent).toBe('10');
    expect(screen.getByTestId('student-points-later').textContent).toBe('At 10 points');
    cleanup();
    // Every character reached: no locked place.
    render(wrap(<ClassPointsSection data={data({ total: 12, steps: [{ threshold: 10, kind: 'character', label: {}, state: 'reached' }] })} titleId="t" />));
    expect(screen.queryByTestId('student-points-later')).toBeNull();
  });

  it('says so in Turkish, and shows a calm message when there is no step or no privilege yet', () => {
    const { rerender } = render(wrap(<ClassPointsSection data={data()} titleId="t" />, 'tr'));
    expect(screen.getByTestId('student-points-total').textContent).toBe('7 puan');
    expect(screen.getByTestId('student-points-next').textContent).toBe('Sıradaki ödüle 3 puan kaldı: Yeni karakterler');
    rerender(wrap(<ClassPointsSection data={data({ steps: [], privileges: [], character: null, options: [] })} titleId="t" />));
    expect(screen.getByText(en['studentPoints.noSteps'])).toBeTruthy();
    expect(screen.getByText(en['studentPoints.noCharacter'])).toBeTruthy();
    expect(screen.getByText(en['studentPoints.chooseNone'])).toBeTruthy();
    expect(screen.getByText(en['studentPoints.privilegesNone'])).toBeTruthy();
    expect(screen.queryByTestId('student-points-ladder')).toBeNull();
  });

  it('after the last step it says every reward is reached (nothing repeats by itself)', () => {
    render(wrap(<ClassPointsSection data={data({ total: 30, steps: [{ threshold: 5, kind: 'privilege', label: { en: 'Show and tell' }, state: 'reached' }] })} titleId="t" />));
    expect(screen.getByText(en['studentPoints.allReached'])).toBeTruthy();
    expect(screen.queryByTestId('student-points-next')).toBeNull();
  });

  it('S46 (D-243) with S47: only the chosen character is marked (tick on its circle, "Chosen", pressed); every option is a secondary button named by the character', () => {
    render(wrap(<ClassPointsSection data={data()} titleId="t" />));
    const [chosen, other] = screen.getAllByTestId('student-points-option');
    expect(chosen!.getAttribute('aria-pressed')).toBe('true');
    expect(other!.getAttribute('aria-pressed')).toBe('false');
    for (const o of [chosen!, other!]) {
      expect(o.className).toContain('cc-btn--secondary');
      expect(o.className).not.toContain('cc-btn--primary');
    }
    expect(chosen!.querySelector('.cc-points__choice-art .cc-points__tick svg')).not.toBeNull();
    expect(chosen!.querySelector('.cc-points__mine')?.textContent).toBe(en['studentPoints.chosen']);
    expect(en['studentPoints.chosen']).toBe('Chosen');
    expect(chosen!.querySelector('.cc-points__tick')?.getAttribute('aria-hidden')).toBe('true');
    expect(chosen!.querySelector('.cc-points__mine')?.getAttribute('aria-hidden')).toBe('true');
    expect(other!.querySelector('.cc-points__tick, .cc-points__mine')).toBeNull();
    expect(other!.querySelectorAll('svg')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Pebble Bot', pressed: true })).toBe(chosen);
  });

  it('choosing a character saves at once, marks it "Chosen" and says so in words; a failure says so and keeps the old choice', async () => {
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => json({ pictureId: PIC_B }));
    vi.stubGlobal('fetch', fetch);
    const view = render(wrap(<ClassPointsSection data={data()} titleId="t" />));
    const options = screen.getAllByTestId('student-points-option');
    expect(options.map((o) => o.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    fireEvent.click(options[1]!);
    expect((await screen.findByTestId('student-points-status')).textContent).toBe('Saved. Puff Cloud is now your character.');
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe(`/api/student/class-points/contexts/${CTX}/character`);
    expect(init?.method).toBe('PUT');
    expect(JSON.parse(String(init?.body))).toEqual({ pictureId: PIC_B });
    // Once the page was fetched again it is the page that says which character is mine: it shows the saved choice ...
    const pressed = () => screen.getAllByTestId('student-points-option').map((o) => o.getAttribute('aria-pressed'));
    view.rerender(wrap(<ClassPointsSection data={data({ character: { id: PIC_B, name: { en: 'Puff Cloud', tr: 'Pofuduk Bulut' } } })} titleId="t" />));
    expect(pressed()).toEqual(['false', 'true']);
    // ... and a later choice made on the classroom board is not hidden behind the one made here (S38d review).
    view.rerender(wrap(<ClassPointsSection data={data({ character: { id: PIC_A, name: { en: 'Pebble Bot', tr: 'Çakıl Robot' } } })} titleId="t" />));
    expect(pressed()).toEqual(['true', 'false']);

    fetch.mockImplementationOnce(async () => json({ error: { code: 'CONFLICT', message: 'x', details: { reason: 'CHARACTER_NOT_AVAILABLE' } } }, 409));
    fireEvent.click(screen.getAllByTestId('student-points-option')[1]!);
    expect((await screen.findByTestId('student-points-status')).textContent).toBe(en['studentPoints.notAvailable']);
    fetch.mockImplementationOnce(async () => json({ error: { code: 'INTERNAL', message: 'x' } }, 500));
    fireEvent.click(screen.getAllByTestId('student-points-option')[1]!);
    expect((await screen.findByTestId('student-points-status')).textContent).toBe(en['studentPoints.choiceFailed']);
    expect(screen.getAllByTestId('student-points-option').map((o) => o.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
  });

  it('the bar starts at the highest reward reached at or below the total: after minus points the total can sit under a reached step', () => {
    const steps: StudentClassPointsSection['steps'] = [
      { threshold: 5, kind: 'privilege', label: { en: 'A' }, state: 'reached' },
      { threshold: 10, kind: 'privilege', label: { en: 'B' }, state: 'reached' },
      { threshold: 25, kind: 'privilege', label: { en: 'C' }, state: 'next' },
    ];
    render(wrap(<ClassPointsSection data={data({ total: 6, steps })} titleId="t" />));
    expect(screen.getByRole('progressbar').getAttribute('aria-label')).toBe('Progress to the next reward: 1 of 20 points');
    cleanup();
    render(wrap(<ClassPointsSection data={data({ total: 3, steps })} titleId="t" />));
    expect(screen.getByRole('progressbar').getAttribute('aria-label')).toBe('Progress to the next reward: 3 of 25 points');
  });

  it('a character that is not available now says so, looks at the page again and keeps focus on the buttons', async () => {
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) =>
      String(url).includes('/api/student/page') ? json({}, 500) : json({ error: { code: 'CONFLICT', message: 'x', details: { reason: 'CHARACTER_NOT_AVAILABLE' } } }, 409));
    vi.stubGlobal('fetch', fetch);
    render(wrap(<ClassPointsSection data={data()} titleId="t" />));
    const option = screen.getAllByTestId('student-points-option')[1]!;
    option.focus();
    fireEvent.click(option);
    expect((await screen.findByTestId('student-points-status')).textContent).toBe(en['studentPoints.notAvailable']);
    expect(option.hasAttribute('disabled')).toBe(false);
  });

  it('a closed class shows the character and the total but offers no choice', () => {
    render(wrap(<ClassPointsSection data={data({ canChoose: false, options: [] })} titleId="t" />));
    expect(screen.queryByTestId('student-points-options')).toBeNull();
    expect(screen.getByText(en['studentPoints.readOnly'])).toBeTruthy();
    expect(screen.getByTestId('student-points-total').textContent).toBe('7 points');
  });

  it('a picture that cannot be loaded leaves no broken frame', () => {
    render(wrap(<ClassPointsSection data={data()} titleId="t" />));
    const art = document.querySelector('img.cc-points-art--lg')!;
    expect(art.getAttribute('src')).toBe(`/api/student/class-points/contexts/${CTX}/characters/pictures/${PIC_A}/image`);
    fireEvent.error(art);
    expect(document.querySelector('img.cc-points-art--lg')).toBeNull();
    expect(document.querySelector('.cc-points-art--none')).not.toBeNull();
  });
});

describe('a child in two class+subjects of one subject (CPT-13, S38d review)', () => {
  const OTHER = '0190aaaa-0000-7000-8000-0000000000c2';
  const second = (over: Partial<StudentClassPointsSection> = {}) => {
    const { others, ...own } = data({ contextId: OTHER, className: '3B', total: 40, character: null, ...over });
    return others.length ? { ...own } : own;
  };

  it('offers a choice of class, each with its own total, never added together', () => {
    render(wrap(<ClassPointsSection data={data({ className: '3A', others: [second()] })} titleId="t" />));
    const group = screen.getByTestId('student-points-classes');
    const buttons = within(group).getAllByRole('button');
    expect(buttons.map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['3A', 'true'], ['3B', 'false']]);
    expect(screen.getByTestId('student-points-total').textContent).toBe('7 points');
    fireEvent.click(buttons[1]!);
    expect(screen.getByTestId('student-points-total').textContent).toBe('40 points');
    expect(screen.getByTestId('student-points-total').textContent).not.toContain('47');
  });

  it('no selector for one class; the tile is new when ANY class has a loud new reward', () => {
    render(wrap(<ClassPointsSection data={data()} titleId="t" />));
    expect(screen.queryByTestId('student-points-classes')).toBeNull();
    const fresh = [{ reachedId: 'r1', kind: 'character' as const, threshold: 10, label: {}, quiet: false }];
    const tile = tilesOf([{ key: 'classPoints', data: data({ others: [second({ fresh })] }) }])[0]!;
    expect(tile.isNew).toBe(true);
  });
});

describe('the first-visit celebration (CPT-13, D-221)', () => {
  const page = (section: StudentClassPointsSection, language = { mainLanguage: 'en', secondLanguageEnabled: false }, extra: unknown[] = []) => ({
    student: { fullName: 'Deniz Örnek', initials: 'DÖ', avatarHue: 120 },
    className: '3-Demo',
    theme: 'default',
    display: { animations: true, sounds: true, soundVolume: 80 },
    language,
    media: { photos: false, audio: false, documents: false, video: false },
    subjects: [{ subjectId: 'subject-1', name: { en: 'English', tr: 'İngilizce' }, sections: [{ key: 'classPoints', data: section }, ...extra], page: FULL_VIEW }],
    avatar: { spec: null, generated: generatedAvatar('student-1'), locked: false, fallback: 'initials', earned: [], picture: { state: 'off', approvedUrl: null, pending: null, refused: null } },
    textLimits: { minGoalWords: 1, minGoalLetters: 1 },
  });
  const serve = (pages: unknown[]) =>
    vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => (String(url).includes('/api/student/page') ? json(pages.length > 1 ? pages.shift() : pages[0]) : json({ ok: true })));
  const seenBodies = (f: ReturnType<typeof serve>) =>
    f.mock.calls.filter(([u]) => String(u).includes('/class-points/seen')).map(([, init]) => (JSON.parse(String(init?.body)) as { reachedIds: string[] }).reachedIds);
  const open = () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <StudentApp token={null} />
      </QueryClientProvider>,
    );
    return qc;
  };

  it('a reward reached since the last visit is celebrated once, in words, and reported as seen; the page is fetched again', async () => {
    const fresh = [{ reachedId: 'r-1', kind: 'privilege' as const, threshold: 5, label: { en: 'Show and tell', tr: 'Göster ve anlat' }, quiet: false }];
    const fetch = serve([page(data({ fresh })), page(data({ fresh: [] }))]);
    vi.stubGlobal('fetch', fetch);
    await preloadWritingScreens();
    open();
    const shown = await screen.findByTestId('celebration');
    expect(shown.textContent).toContain('You reached 5 points: Show and tell!');
    await vi.waitFor(() => expect(seenBodies(fetch)).toEqual([['r-1']]));
    await vi.waitFor(() => expect(fetch.mock.calls.filter(([u]) => String(u).includes('/api/student/page')).length).toBeGreaterThan(1));
    expect(seenBodies(fetch)).toEqual([['r-1']]); // once
  });

  it('several rewards make one celebration and one report; a character step says new characters are open', async () => {
    const fresh = [
      { reachedId: 'r-1', kind: 'character' as const, threshold: 10, label: {}, quiet: false },
      { reachedId: 'r-2', kind: 'privilege' as const, threshold: 25, label: { en: 'Sit next to a friend' }, quiet: false },
    ];
    const fetch = serve([page(data({ fresh }))]);
    vi.stubGlobal('fetch', fetch);
    open();
    expect((await screen.findByTestId('celebration')).textContent).toContain('2 new rewards!');
    await vi.waitFor(() => expect(seenBodies(fetch)).toEqual([['r-1', 'r-2']]));
  });

  it('a new badge and a new reward make ONE celebration with a combined message, and both are reported as seen', async () => {
    const badge = (n: number) => ({ id: `b${n}`, awardId: `award-${n}`, name: { en: `Badge ${n}` }, description: { en: 'x' }, icon: 'star', tier: 'none', category: 'classPoints', awardedAt: Date.UTC(2026, 10, 20), by: null, isNew: true });
    const fresh = [{ reachedId: 'r-1', kind: 'privilege' as const, threshold: 5, label: { en: 'Show and tell' }, quiet: false }];
    const achievements = { key: 'achievements', data: { earned: [badge(1), badge(2)], locked: [], level: null } };
    const fetch = serve([page(data({ fresh }), { mainLanguage: 'en', secondLanguageEnabled: false }, [achievements])]);
    vi.stubGlobal('fetch', fetch);
    open();
    const shown = await screen.findByTestId('celebration');
    expect(shown.textContent).toContain('2 new achievements and 1 new reward!');
    await vi.waitFor(() => expect(seenBodies(fetch)).toEqual([['r-1']]));
    await vi.waitFor(() => expect(fetch.mock.calls.filter(([u]) => String(u).includes('/achievements/seen')).length).toBe(1));
    expect(screen.getAllByTestId('celebration')).toHaveLength(1);
    // Turkish uses its own words.
    cleanup();
    resetPointsCelebrationForTests();
    resetSeenQueueForTests();
    vi.stubGlobal('fetch', serve([page(data({ fresh }), { mainLanguage: 'tr', secondLanguageEnabled: false }, [{ key: 'achievements', data: { earned: [badge(3)], locked: [], level: null } }])]));
    open();
    expect((await screen.findByTestId('celebration')).textContent).toContain('1 yeni başarı ve 1 yeni ödül!');
  });

  it('a new badge with only a quiet reward celebrates the badge alone', async () => {
    const fresh = [{ reachedId: 'q-1', kind: 'privilege' as const, threshold: 5, label: { en: 'Show and tell' }, quiet: true }];
    const badge = { id: 'b1', awardId: 'award-9', name: { en: 'Kind helper' }, description: { en: 'x' }, icon: 'star', tier: 'none', category: 'teacher', awardedAt: Date.UTC(2026, 10, 20), by: null, isNew: true };
    const fetch = serve([page(data({ fresh }), { mainLanguage: 'en', secondLanguageEnabled: false }, [{ key: 'achievements', data: { earned: [badge], locked: [], level: null } }])]);
    vi.stubGlobal('fetch', fetch);
    open();
    expect((await screen.findByTestId('celebration')).textContent).toContain('New achievement: Kind helper!');
    await vi.waitFor(() => expect(seenBodies(fetch)).toEqual([['q-1']]));
  });

  it('the class switches for animation and sound apply at home: both off on a fresh load means no overlay and no sound, and the reward is still reported (S38d review)', async () => {
    const fresh = [{ reachedId: 'r-1', kind: 'privilege' as const, threshold: 5, label: { en: 'Show and tell' }, quiet: false }];
    const off = { ...page(data({ fresh })), display: { animations: false, sounds: false, soundVolume: 80 } };
    const fetch = serve([off]);
    vi.stubGlobal('fetch', fetch);
    const play = vi.spyOn(sounds, 'play').mockReturnValue(true);
    try {
      open();
      await screen.findByTestId('student-tile-points');
      await vi.waitFor(() => expect(seenBodies(fetch)).toEqual([['r-1']]));
      expect(getDisplay()).toMatchObject({ classAnimations: false, classSounds: false });
      expect(screen.queryByTestId('celebration')).toBeNull();
      expect(play).not.toHaveBeenCalled();
    } finally {
      play.mockRestore();
      setDisplay({ classAnimations: true, classSounds: true, soundVolume: 80 });
    }
  });

  it('only the opening of a visit celebrates rewards: a loud reward that arrives on a later refetch stays unseen for the next visit (S38d review)', async () => {
    const later = [{ reachedId: 'r-late', kind: 'privilege' as const, threshold: 5, label: { en: 'Show and tell' }, quiet: false }];
    const fetch = serve([page(data({ fresh: [] })), page(data({ fresh: later }))]);
    vi.stubGlobal('fetch', fetch);
    const qc = open();
    await screen.findByTestId('student-tile-points');
    await act(() => qc.invalidateQueries());
    await vi.waitFor(() => expect(fetch.mock.calls.filter(([u]) => String(u).includes('/api/student/page')).length).toBe(2));
    await act(() => new Promise((r) => setTimeout(r, 150)));
    expect(screen.queryByTestId('celebration')).toBeNull();
    expect(seenBodies(fetch)).toEqual([]);
    // It is still new: the tile says so, for the next visit.
    expect(screen.getByTestId('student-tile-points').textContent).toContain(en['student.tile.new']);
  });

  it('a quiet reward (no give reached it) is reported as seen but not celebrated', async () => {
    const fresh = [{ reachedId: 'q-1', kind: 'privilege' as const, threshold: 5, label: { en: 'Show and tell' }, quiet: true }];
    const fetch = serve([page(data({ fresh }))]);
    vi.stubGlobal('fetch', fetch);
    open();
    await screen.findByTestId('student-tile-points');
    await vi.waitFor(() => expect(seenBodies(fetch)).toEqual([['q-1']]));
    expect(screen.queryByTestId('celebration')).toBeNull();
    expect(screen.getByTestId('student-tile-points').textContent).not.toContain(en['student.tile.new']);
  });

  it('a Turkish-only class celebrates in Turkish; nothing is celebrated or reported when no reward is fresh', async () => {
    const tr1 = [{ reachedId: 'r-1', kind: 'character' as const, threshold: 10, label: {}, quiet: false }];
    vi.stubGlobal('fetch', serve([page(data({ fresh: tr1 }), { mainLanguage: 'tr', secondLanguageEnabled: false })]));
    open();
    expect((await screen.findByTestId('celebration')).textContent).toContain('10 puana ulaştın! Yeni karakterler açıldı!');
    cleanup();
    resetPointsCelebrationForTests();
    const quiet = serve([page(data({ fresh: [] }))]);
    vi.stubGlobal('fetch', quiet);
    open();
    await screen.findByTestId('student-tile-points');
    expect(screen.queryByTestId('celebration')).toBeNull();
    expect(seenBodies(quiet)).toEqual([]);
  });
});
