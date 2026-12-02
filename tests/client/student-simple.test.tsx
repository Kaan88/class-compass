// @vitest-environment jsdom
/**
 * The Simple layout of the student page (S47c, D-271 to D-273). Fictional data only.
 * - home: at most five tiles after My goals, in the teacher's order; Simple's New goal is no tile;
 *   an odd last tile runs the full width;
 * - New goal in two steps: "This is my goal" says "Tap a goal first." before a choice; own words only
 *   when the teacher allows them; the save ends on the well-done card;
 * - How is it going?: three faces are 1, 3 and 5, five are 1 to 5; Done without a face says so and sends
 *   nothing; a face alone is saved (no words); Say why only while the school allows voice, and a
 *   recording whose save fails is kept with Try again, which sends only the recording, with the extras
 *   put away; Done while still recording keeps the recording; Say why with nothing says so; a refusal
 *   is no "could not be saved" (S47 review);
 * - Show my work: only the teacher's ways the school allows, as big tiles with short words; none left
 *   says so; the goals come before "For all my learning"; words left under "Write it" are never sent
 *   with another way; Save while recording says "Tap Stop first." (S47 review);
 * - the well-done card after "I did it!": "Great job, {name}!", the focus on it, OK back to the goal;
 * - My achievements as a grid with tap-to-see and two next achievements;
 * - My avatar without "Make my own", with Surprise me; Undo says when there is nothing to undo, and a
 *   save ends with the page's well-done card or Saved line, never a toast (S47 review).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_GOAL_OUTCOMES, type Goal, type StudentGoalsSection, type StudentPageSection } from '../../src/shared/contracts/goals.ts';
import { defaultStudentPageSettings, effectivePage, type StudentPageSettings, type StudentPageView } from '../../src/shared/studentPage.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { HOME, type NavApi, type StudentNav } from '../../src/client/student/nav.ts';
import { preloadSimpleScreens, preloadWritingScreens, screensOf, tilesOf } from '../../src/client/student/sections.tsx';
import { SimpleNewGoal } from '../../src/client/student/simple/NewGoal.tsx';
import { SimpleHowIsItGoing } from '../../src/client/student/simple/HowIsItGoing.tsx';
import { SimpleAchievements, SIMPLE_LOCKED_FIRST } from '../../src/client/student/simple/Achievements.tsx';
import { EvidenceAdder } from '../../src/client/modules/goals/EvidenceAdder.tsx';
import { AvatarPanel } from '../../src/client/student/AvatarPanel.tsx';
import { StudentApp } from '../../src/client/student/StudentApp.tsx';
import { generatedAvatar } from '../../src/shared/avatarDefaults.ts';
import { READY_MADE } from '../../src/shared/avatars.ts';
import { currentToasts } from '../../src/client/lib/toast.ts';
import { en, tr } from '../messages.ts';

// The recorder needs a microphone: a stand-in gives "Say why" a recording at a tap ("Fake record"), or
// starts one that runs until the form's control stops it ("Fake start").
const fakeSound = () => new Blob(['fictional sound'], { type: 'audio/webm' });
type FakeControl = { isRecording: () => boolean; finish: () => Promise<Blob | null> };
function FakeRecorder({ onChange, control }: { onChange: (b: Blob | null) => void; control?: Ref<FakeControl> }) {
  const running = useRef(false);
  useImperativeHandle(control, () => ({
    isRecording: () => running.current,
    finish: async () => {
      if (!running.current) return null;
      running.current = false;
      const b = fakeSound();
      onChange(b);
      return b;
    },
  }));
  return createElement(
    'div',
    null,
    createElement('button', { type: 'button', onClick: () => ((running.current = false), onChange(fakeSound())) }, 'Fake record'),
    createElement('button', { type: 'button', onClick: () => void (running.current = true) }, 'Fake start'),
  );
}
vi.mock('../../src/client/modules/goals/VoiceRecorder.tsx', () => ({ VoiceRecorder: FakeRecorder, clockText: () => '0:00' }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, '', '/s');
});

const wrap = (node: ReactNode, locale: 'en' | 'tr' = 'en') => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <I18nProvider locale={locale}>{node}</I18nProvider>
  </QueryClientProvider>
);

const goal = (id: string, over: Partial<Goal> = {}): Goal => ({
  id,
  subjectId: 'sub-en',
  category: { id: 'c1', name: { en: 'Reading', tr: 'Okuma' }, nameAtCreation: { en: 'Reading', tr: 'Okuma' } },
  authorType: 'student',
  presetId: null,
  presetText: null,
  text: 'I will read every week.',
  practiceChoices: [],
  reviewOn: null,
  status: 'active',
  createdAt: Date.UTC(2026, 10, 9),
  updatedAt: Date.UTC(2026, 10, 9),
  entries: [],
  assessments: [],
  pinned: false,
  ...over,
});
const section = (over: Partial<StudentGoalsSection> = {}): StudentGoalsSection => ({
  goals: [goal('g1')],
  evidence: [],
  feedback: [],
  categories: [
    { id: 'c1', name: { en: 'Reading', tr: 'Okuma' }, icon: 'book', subjectId: null, custom: false, archived: false, schoolArchived: false },
    { id: 'c2', name: { en: 'Writing', tr: 'Yazma' }, icon: 'pen', subjectId: null, custom: false, archived: false, schoolArchived: false },
  ],
  presets: [{ id: 'p1', categoryId: 'c1', text: { en: 'I read one book every week.', tr: 'Her hafta bir kitap okurum.' }, custom: false, archived: false, schoolArchived: false }],
  outcomes: DEFAULT_GOAL_OUTCOMES,
  canWrite: true,
  textLimits: { minGoalWords: 3, minGoalLetters: 12 },
  starters: [],
  homeGoalId: 'g1',
  ...over,
});
const media = { photos: false, audio: false, documents: true, video: false };
const all = { modules: { goals: true, classPoints: true, achievements: true, homework: true }, media: { photos: true, audio: true, video: true } };
const simpleView = (over: Partial<StudentPageSettings> = {}): StudentPageView => effectivePage({ ...defaultStudentPageSettings('simple'), ...over }, all);

/** A screen with the page's navigation kept in memory; `finish` records where it went and how. */
function Harness({ show, start, done }: { show: (p: { nav: StudentNav; go: NavApi['go']; finish: NavApi['finish'] }) => ReactNode; start: StudentNav; done?: (target: unknown, line?: string, opts?: unknown) => void }) {
  const [nav, setNav] = useState(start);
  const go: NavApi['go'] = (next) => setNav({ subject: null, goal: null, step: 1, ...next });
  const finish: NavApi['finish'] = (target, line, opts) => done?.(target, line, opts);
  return <div data-screen={nav.screen}>{show({ nav, go, finish })}</div>;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('Simple home (UX-2, UX-6, D-271, D-273)', () => {
  it('shows at most five tiles after My goals, in the teacher’s order; New goal is a button inside My goals, never a tile', () => {
    const order = ['avatar', 'achievements', 'homework', 'points', 'showMyWork', 'howIsItGoing', 'newGoal'] as const;
    const settings = defaultStudentPageSettings('simple');
    const view = effectivePage({ ...settings, simple: { order: [...order], on: { newGoal: true, howIsItGoing: true, showMyWork: true, points: true, achievements: true, homework: true, avatar: true } } }, all);
    // Six tiles on (a module switched on later): the page serves the first five.
    expect(view.tiles).toEqual(['avatar', 'achievements', 'homework', 'points', 'showMyWork']);
    const sections: StudentPageSection[] = [
      { key: 'goals', data: section() },
      { key: 'homework', data: { assignments: [] } },
      { key: 'achievements', data: { earned: [], locked: [], level: null } },
    ];
    // My points has no section here (no Class Points data), so it is not drawn.
    expect(tilesOf(sections, view).map((x) => x.screen)).toEqual(['avatar', 'achievements', 'homework', 'showMyWork']);
    expect(tilesOf(sections, view).map((x) => x.screen)).not.toContain('newGoal');
    expect(screensOf(sections, view).map((x) => x.screen)).toContain('newGoal');
    // An odd last tile runs the full width (no empty grid track).
    expect(readFileSync('src/client/styles/app.css', 'utf8')).toMatch(/\.cc-student-tiles > li:last-child:nth-child\(odd\) \{\s*grid-column: 1 \/ -1;/u);
  });
});

describe('Simple New goal (GOL-2, UX-3, D-271)', () => {
  it('two steps; "This is my goal" says "Tap a goal first." before a choice; a ready goal ends on the well-done card', async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push([url, init]);
        return json(goal('g2'));
      }),
    );
    const done = vi.fn();
    render(wrap(<Harness start={{ ...HOME, screen: 'newGoal' }} done={done} show={(p) => <SimpleNewGoal data={section()} subjectId="sub-en" media={media} titleId="t" view={simpleView()} {...p} />} />));
    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reading' }));
    expect(screen.getByText('Step 2 of 2')).toBeTruthy();
    const save = screen.getByRole('button', { name: en['student.simple.thisIsMyGoal'] });
    expect(save.hasAttribute('disabled')).toBe(false);
    fireEvent.click(save);
    expect(screen.getByText(en['student.missing.goal'])).toBeTruthy();
    expect(calls).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'I read one book every week.' }));
    await act(async () => fireEvent.click(save));
    expect(JSON.parse(String(calls[0]![1]!.body))).toEqual({ subjectId: 'sub-en', presetId: 'p1' });
    expect(done).toHaveBeenCalledWith({ screen: 'goals', subject: 'sub-en' }, en['student.toast.goalAdded'], { card: true });
  });

  it('own words only when the teacher allows them; without them a topic with no ready goal is not offered', () => {
    render(wrap(<Harness start={{ ...HOME, screen: 'newGoal' }} show={(p) => <SimpleNewGoal data={section()} subjectId="sub-en" media={media} titleId="t" view={simpleView({ ownGoal: false })} {...p} />} />));
    expect(screen.queryByRole('button', { name: 'Writing' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reading' }));
    expect(screen.queryByRole('button', { name: en['student.newGoal.own'] })).toBeNull();
    cleanup();
    render(wrap(<Harness start={{ ...HOME, screen: 'newGoal' }} show={(p) => <SimpleNewGoal data={section()} subjectId="sub-en" media={media} titleId="t" view={simpleView()} {...p} />} />, 'tr'));
    expect(screen.getByRole('button', { name: 'Yazma' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Okuma' }));
    expect(screen.getByRole('button', { name: tr['student.newGoal.own'] })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Hedefim bu' })).toBeTruthy();
  });
});

describe('Simple How is it going? (GOL-2, GOL-3, GOL-4, UX-6, UX-10, UX-11, D-263, D-264, D-271)', () => {
  const mount = (view: StudentPageView, m = media, done?: (...a: unknown[]) => void) =>
    render(wrap(<Harness start={{ ...HOME, screen: 'howIsItGoing' }} done={done} show={(p) => <SimpleHowIsItGoing data={section()} subjectId="sub-en" media={m} titleId="t" view={view} {...p} />} />));

  it('no goal yet: New goal while children may add one, otherwise "Your teacher will give you a goal." (D-262, S47 review)', () => {
    const none = section({ goals: [], homeGoalId: null });
    render(wrap(<Harness start={{ ...HOME, screen: 'howIsItGoing' }} show={(p) => <SimpleHowIsItGoing data={none} subjectId="sub-en" media={media} titleId="t" view={simpleView()} {...p} />} />));
    expect(screen.getByText(en['student.how.needGoal'])).toBeTruthy();
    expect(screen.getByRole('button', { name: en['student.tile.newGoal'] })).toBeTruthy();
    cleanup();
    render(wrap(<Harness start={{ ...HOME, screen: 'howIsItGoing' }} show={(p) => <SimpleHowIsItGoing data={none} subjectId="sub-en" media={media} titleId="t" view={{ ...simpleView(), newGoal: false }} {...p} />} />, 'tr'));
    expect(screen.queryByText(tr['student.how.needGoal'])).toBeNull();
    expect(screen.queryByRole('button', { name: tr['student.tile.newGoal'] })).toBeNull();
    expect(screen.getByText(tr['student.goals.none'])).toBeTruthy();
    expect(screen.getByText(tr['student.goals.teacherWill'])).toBeTruthy();
  });

  it('"Tap a face first." is said in a live region that is always on the page, and again on a second press (S47 review)', () => {
    vi.stubGlobal('fetch', vi.fn());
    mount(simpleView());
    const line = screen.getByTestId('missing-line');
    expect(line.getAttribute('role')).toBe('status');
    expect(line.textContent).toBe('');
    fireEvent.click(screen.getByTestId('simple-how-done'));
    expect(screen.getByTestId('missing-line')).toBe(line);
    const first = within(line).getByText(en['student.missing.face']);
    fireEvent.click(screen.getByTestId('simple-how-done'));
    // A new text node: the region announces it again.
    expect(within(line).getByText(en['student.missing.face'])).not.toBe(first);
  });

  it('three faces are 1, 3 and 5; five faces are 1 to 5; each with its word', () => {
    mount(simpleView({ faces: 3 }));
    const three = within(screen.getByRole('group', { name: en['student.how.what'] })).getAllByRole('button');
    expect(three.map((b) => b.getAttribute('data-testid'))).toEqual(['how-face-1', 'how-face-3', 'how-face-5']);
    expect(three.map((b) => b.textContent)).toEqual([en['student.how.face.1'], en['student.how.face.3'], en['student.how.face.5']]);
    cleanup();
    mount(simpleView({ faces: 5 }));
    expect(within(screen.getByRole('group', { name: en['student.how.what'] })).getAllByRole('button')).toHaveLength(5);
  });

  it('Done without a face says "Tap a face first." and sends nothing; a face alone is saved without words', async () => {
    const fetchMock = vi.fn(async () => json(goal('g1')));
    vi.stubGlobal('fetch', fetchMock);
    const done = vi.fn();
    mount(simpleView(), media, done);
    // One goal: no "Which goal?" and no step counter.
    expect(screen.queryByText(en['student.whichGoal'])).toBeNull();
    fireEvent.click(screen.getByTestId('simple-how-done'));
    expect(screen.getByText(en['student.missing.face'])).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('how-face-5'));
    expect(screen.getByTestId('how-face-5').getAttribute('aria-pressed')).toBe('true');
    await act(async () => fireEvent.click(screen.getByTestId('simple-how-done')));
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ kind: 'self_assessment', body: '', confidence: 5 });
    expect(done).toHaveBeenCalledWith({ screen: 'goal', subject: 'sub-en', goal: 'g1' }, en['student.work.saved'], { card: true });
  });

  it('Say why only while the school allows voice; a failed recording is kept, and Try again sends only the recording', async () => {
    mount(simpleView());
    fireEvent.click(screen.getByTestId('how-face-3'));
    expect(screen.getByRole('button', { name: en['student.simple.writeWhy'] })).toBeTruthy();
    expect(screen.queryByRole('button', { name: en['student.simple.sayWhy'] })).toBeNull();
    cleanup();

    const urls: string[] = [];
    let uploadFails = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(String(url));
        if (String(url).includes('/api/student/files')) return uploadFails ? json({ error: { code: 'INTERNAL', message: 'x' } }, 503) : json({ id: 'f1', kind: 'audio', name: 'recording.webm', mime: 'audio/webm', size: 10 });
        if (String(url).includes('/evidence')) return json({ ok: true });
        return json(goal('g1'));
      }),
    );
    const done = vi.fn();
    mount(simpleView(), { ...media, audio: true }, done);
    fireEvent.click(screen.getByTestId('how-face-3'));
    fireEvent.click(screen.getByRole('button', { name: en['student.simple.sayWhy'] }));
    fireEvent.click(screen.getByRole('button', { name: 'Fake record' }));
    await act(async () => fireEvent.click(screen.getByTestId('simple-how-done')));
    await waitFor(() => expect(screen.getByText(en['student.saveFailed'])).toBeTruthy());
    expect(urls.filter((u) => u.includes('/entries'))).toHaveLength(1);
    expect(done).not.toHaveBeenCalled();
    const again = screen.getByTestId('simple-how-done');
    expect(again.textContent).toContain(en['student.retry.button']);
    // The face is saved: the extras are put away, so nothing can change what Try again sends (S47 review).
    expect(screen.queryByRole('button', { name: en['student.simple.sayWhy'] })).toBeNull();
    expect(screen.queryByRole('button', { name: en['student.simple.writeWhy'] })).toBeNull();
    // The faces show as saved, not as buttons that do nothing when tapped (D-267, S47 review).
    expect(screen.queryByTestId('how-face-1')).toBeNull();
    expect(screen.getByTestId('how-face-saved').textContent).toContain(en['student.simple.faceSavedSound']);
    expect(screen.getByTestId('how-face-saved').textContent).toContain(en['student.how.face.3']);
    uploadFails = false;
    await act(async () => fireEvent.click(again));
    await waitFor(() => expect(done).toHaveBeenCalled());
    // The face was not saved twice.
    expect(urls.filter((u) => u.includes('/entries'))).toHaveLength(1);
    expect(urls.filter((u) => u.includes('/evidence'))).toHaveLength(1);
  });

  it('Done while still recording stops the recording and saves it; Say why with nothing recorded says so (S47 review)', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(String(url));
        if (String(url).includes('/api/student/files')) return json({ id: 'f1', kind: 'audio', name: 'recording.webm', mime: 'audio/webm', size: 10 });
        if (String(url).includes('/evidence')) return json({ ok: true });
        return json(goal('g1'));
      }),
    );
    const done = vi.fn();
    mount(simpleView(), { ...media, audio: true }, done);
    fireEvent.click(screen.getByTestId('how-face-5'));
    fireEvent.click(screen.getByRole('button', { name: en['student.simple.sayWhy'] }));
    await act(async () => fireEvent.click(screen.getByTestId('simple-how-done')));
    expect(screen.getByText(en['student.missing.recording'])).toBeTruthy();
    expect(urls).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Fake start' }));
    await act(async () => fireEvent.click(screen.getByTestId('simple-how-done')));
    await waitFor(() => expect(done).toHaveBeenCalledWith({ screen: 'goal', subject: 'sub-en', goal: 'g1' }, en['student.work.saved'], { card: true }));
    expect(urls.filter((u) => u.includes('/api/student/files'))).toHaveLength(1);
    expect(urls.filter((u) => u.includes('/evidence'))).toHaveLength(1);
  });

  it('a refusal is not "could not be saved": its toast says why, Done stays Done (S47 review, D-275)', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(String(url));
        return json({ error: { code: 'VALIDATION', message: 'x', details: { reason: 'FACE_NOT_OFFERED' } } }, 400);
      }),
    );
    const done = vi.fn();
    mount(simpleView(), media, done);
    fireEvent.click(screen.getByTestId('how-face-1'));
    await act(async () => fireEvent.click(screen.getByTestId('simple-how-done')));
    await waitFor(() => expect(urls).toHaveLength(1));
    expect(screen.queryByText(en['student.saveFailed'])).toBeNull();
    expect(screen.getByTestId('simple-how-done').textContent).toContain(en['student.simple.done']);
    expect(done).not.toHaveBeenCalled();
  });
});

describe('Simple Show my work (GOL-4, D-271)', () => {
  const props = { media: { photos: false, audio: true, documents: true, video: false }, idPrefix: 'w', upload: vi.fn(), add: vi.fn(), run: vi.fn(), layout: 'steps' as const, simple: true };

  it('only the teacher’s ways the school allows, as big tiles with short words; none left says so', () => {
    render(wrap(<EvidenceAdder {...props} goals={[]} ways={['camera', 'voice', 'text']} />));
    const tiles = screen.getAllByRole('button');
    expect(tiles.map((b) => b.textContent)).toEqual([en['evidence.simple.voice'], en['evidence.simple.text']]);
    cleanup();
    render(wrap(<EvidenceAdder {...props} goals={[]} ways={['camera']} />));
    expect(screen.getByTestId('evidence-no-ways').textContent).toBe(en['student.work.noWays']);
    expect(screen.queryByText('Step 1 of 2')).toBeNull();
  });

  it('two or more goals: the goals first, then "For all my learning"; "Write it" has its box and no caption', () => {
    const goals = [
      { id: 'g1', label: 'I will read every week.' },
      { id: 'g2', label: 'I will write a story.' },
    ];
    render(wrap(<EvidenceAdder {...props} goals={goals} ways={['text', 'voice']} />));
    fireEvent.click(screen.getByRole('button', { name: en['evidence.simple.text'] }));
    const list = screen.getAllByRole('button').map((b) => b.textContent);
    expect(list).toEqual([...goals.map((g) => g.label), en['student.work.all']]);
    fireEvent.click(screen.getByRole('button', { name: goals[1]!.label }));
    expect(screen.getByLabelText(en['student.work.words'])).toBeTruthy();
    expect(screen.queryByLabelText(en['student.work.caption'])).toBeNull();
  });

  /** The steps follow the page address as on the page, with the page's Back. */
  function Steps(p: { add: (x: unknown) => Promise<unknown>; upload: () => Promise<{ id: string }> }) {
    const [step, setStep] = useState(1);
    return (
      <>
        <button type="button" onClick={() => setStep(1)}>
          Page back
        </button>
        <EvidenceAdder {...props} add={p.add} upload={p.upload} run={async (fn) => fn()} check={() => ({ send: false, hint: 'Finish your sentence.' })} goals={[]} ways={['text', 'voice']} step={step} onStep={setStep} />
      </>
    );
  }

  it('words left under "Write it" are never sent (or checked) with "Say it"; Save while recording says "Tap Stop first." (S47 review)', async () => {
    const add = vi.fn(async () => ({ ok: true }));
    const upload = vi.fn(async () => ({ id: 'f1' }));
    render(wrap(<Steps add={add} upload={upload} />));
    fireEvent.click(screen.getByRole('button', { name: en['evidence.simple.text'] }));
    fireEvent.change(screen.getByLabelText(en['student.work.words']), { target: { value: 'I think that' } });
    fireEvent.click(screen.getByRole('button', { name: 'Page back' }));
    fireEvent.click(screen.getByRole('button', { name: en['evidence.simple.voice'] }));
    expect(screen.queryByLabelText(en['student.work.words'])).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Fake start' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: en['student.work.save'] })));
    expect(screen.getByText(en['student.missing.stop'])).toBeTruthy();
    expect(upload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Fake record' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: en['student.work.save'] })));
    // The refusing check would have stopped Save had the hidden words been checked; none are sent.
    await waitFor(() => expect(add).toHaveBeenCalledWith({ kind: 'audio', fileId: 'f1' }));
  });
});

describe('the well-done card (UX-10, D-271)', () => {
  const simplePage = (goals: Goal[]) => ({
    student: { fullName: 'Deniz Örnek', initials: 'DÖ', avatarHue: 120 },
    className: '2-Demo',
    theme: 'default',
    display: { animations: true, sounds: true, soundVolume: 80 },
    language: { mainLanguage: 'en', secondLanguageEnabled: false },
    media: { photos: false, audio: false, documents: false, video: false },
    subjects: [{ subjectId: 'sub-en', name: { en: 'English', tr: 'İngilizce' }, sections: [{ key: 'goals', data: section({ goals }) }], page: simpleView() }],
    avatar: { spec: null, generated: generatedAvatar('student-1'), locked: false, fallback: 'initials', earned: [], picture: { state: 'off', approvedUrl: null, pending: null, refused: null } },
    textLimits: { minGoalWords: 1, minGoalLetters: 1 },
  });

  it('after "I did it!": "Great job, {name}!" with the focus on it; OK shows the goal again', async () => {
    await preloadWritingScreens();
    await preloadSimpleScreens();
    let achieved = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url).includes('/api/student/goals/g1') && init?.method === 'PATCH') {
          achieved = true;
          return json(goal('g1', { status: 'achieved' }));
        }
        return json(simplePage([goal('g1', achieved ? { status: 'achieved' } : {})]));
      }),
    );
    window.history.replaceState(null, '', '/s?screen=goal&subject=sub-en&goal=g1');
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <StudentApp token={null} />
      </QueryClientProvider>,
    );
    const did = await screen.findByRole('button', { name: en['student.markAchieved'] });
    await act(async () => fireEvent.click(did));
    const card = await screen.findByTestId('student-done');
    const title = within(card).getByRole('heading', { level: 1 });
    expect(title.textContent).toBe('Great job, Deniz Örnek!');
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(card.textContent).toContain(en['student.toast.achieved']);
    expect(card.textContent).toContain(en['student.done.teacherSees']);
    expect(screen.getByTestId('student-page').getAttribute('data-screen')).toBe('done');
    fireEvent.click(screen.getByTestId('student-done-ok'));
    await waitFor(() => expect(screen.getByTestId('student-page').getAttribute('data-screen')).toBe('goal'));
    expect(screen.queryByTestId('student-done')).toBeNull();
  });
});

describe('Simple My achievements (STU-2, D-273)', () => {
  const badge = (id: string, isNew = false) => ({ id, awardId: `a-${id}`, key: id, name: { en: `Badge ${id}` }, description: { en: `For ${id}` }, icon: 'star', tier: 'bronze' as const, category: 'teacher' as const, awardedAt: Date.UTC(2026, 10, 20), by: 'Ms Example', isNew });
  const locked = (id: string, current: number) => ({ id, key: id, name: { en: `Next ${id}` }, description: { en: `Do ${id}` }, icon: 'star', tier: 'silver' as const, category: 'goals' as const, progress: { current, target: 5 } });

  it('a grid with tap-to-see; two next achievements, closest first, the rest behind Show all', () => {
    const data = { earned: [badge('b1', true), badge('b2')], locked: [locked('l1', 1), locked('l2', 4), locked('l3', 2)], level: { level: 1, name: { en: 'Explorer' }, stars: 3, nextAt: 10 } };
    render(wrap(<SimpleAchievements data={data as never} titleId="t" />));
    expect(screen.getByText(en['achievements.tapBadge'])).toBeTruthy();
    // No level line in Simple.
    expect(screen.queryByText('Explorer')).toBeNull();
    const first = screen.getAllByTestId('student-badge')[0]!;
    expect(first.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('For b1')).toBeNull();
    fireEvent.click(first);
    expect(first.getAttribute('aria-expanded')).toBe('true');
    expect(within(first).getByText('For b1')).toBeTruthy();
    expect(within(first).getByText(en['achievements.givenBy'].replace('{name}', 'Ms Example'))).toBeTruthy();
    const next = screen.getAllByTestId('student-badge-locked');
    expect(next).toHaveLength(SIMPLE_LOCKED_FIRST);
    expect(next.map((b) => within(b).getByText(/^Next /u).textContent)).toEqual(['Next l2', 'Next l3']);
    fireEvent.click(screen.getByTestId('student-badges-all'));
    expect(screen.getAllByTestId('student-badge-locked')).toHaveLength(3);
  });
});

describe('Simple My avatar (STU-2, D-272)', () => {
  const info = { spec: READY_MADE[0]!, generated: READY_MADE[0]!, locked: false, fallback: 'generated' as const, earned: [], picture: { state: 'open' as const, approvedUrl: null, pending: null, refused: null } };
  it('ready-made avatars and Surprise me, no "Make my own"; the own picture stays (with approval)', async () => {
    render(wrap(<AvatarPanel info={info} name="Ada" mode="simple" onPicture={() => {}} />));
    expect(screen.getByTestId('avatar-picture-open')).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByTestId('avatar-change')));
    expect(screen.queryByTestId('avatar-tab-make')).toBeNull();
    expect(screen.queryByTestId('avatar-tab-ready')).toBeNull();
    expect(screen.queryByTestId('avatar-randomise')).toBeNull();
    expect(screen.getByTestId('avatar-ready-list')).toBeTruthy();
    const pressed = () => screen.getAllByTestId('avatar-ready').findIndex((b) => b.getAttribute('aria-pressed') === 'true');
    const before = pressed();
    fireEvent.click(screen.getByTestId('avatar-surprise'));
    expect(pressed()).not.toBe(before);
    expect(pressed()).toBeGreaterThanOrEqual(0);
    cleanup();
    // Full keeps "Make my own".
    render(wrap(<AvatarPanel info={info} name="Ada" />));
    await act(async () => fireEvent.click(screen.getByTestId('avatar-change')));
    expect(screen.getByTestId('avatar-tab-make')).toBeTruthy();
  });

  it('Undo with nothing to undo says so; Save ends with the page (well-done card or Saved line), the focus on the title, no toast (S47 review)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(info)),
    );
    const onSaved = vi.fn();
    render(
      wrap(
        <>
          <h1 id="t" tabIndex={-1}>
            My avatar
          </h1>
          <AvatarPanel info={info} name="Ada" mode="simple" titleId="t" onSaved={onSaved} />
        </>,
      ),
    );
    await act(async () => fireEvent.click(screen.getByTestId('avatar-change')));
    const undo = screen.getByTestId('avatar-undo');
    expect(undo.hasAttribute('disabled')).toBe(false);
    fireEvent.click(undo);
    expect(screen.getByTestId('avatar-nothing-to-undo').textContent).toBe(en['avatar.nothingToUndo']);
    fireEvent.click(screen.getByTestId('avatar-surprise'));
    expect(screen.queryByTestId('avatar-nothing-to-undo')).toBeNull();
    const save = screen.getByTestId('avatar-save');
    expect(save.hasAttribute('disabled')).toBe(false);
    await act(async () => fireEvent.click(save));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(en['avatar.saved']));
    await waitFor(() => expect(document.activeElement?.id).toBe('t'));
    expect(screen.queryByTestId('avatar-creator')).toBeNull();
    expect(currentToasts().map((x) => x.message)).not.toContain(en['avatar.saved']);
  });
});
