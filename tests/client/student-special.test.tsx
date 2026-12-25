// @vitest-environment jsdom
/**
 * The student page's special states and Listen (S47d, D-274, D-275). Fictional data only.
 * - Listen: reads the screen's parts top to bottom with the device voice of the page's language, an
 *   outline on the part being read, a second tap stops; hidden when the teacher switched it off, when the
 *   device has no speech synthesis or no voice for the language (jsdom has none: a stand-in engine);
 * - Leave asks first; No stays; Yes forgets the session and shows "You left your page" without a
 *   reload (focus on its title); a Leave that could not reach the server keeps the page with Try again;
 * - Loading while the link is exchanged;
 * - the offline line follows the device's online / offline events;
 * - a save that could not reach the server keeps the words and offers Try again in place (role alert),
 *   which saves and goes on; a refusal of the words does not show it.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_GOAL_OUTCOMES, type Goal, type StudentGoalsSection } from '../../src/shared/contracts/goals.ts';
import { defaultStudentPageSettings, effectivePage, type StudentPageSettings } from '../../src/shared/studentPage.ts';
import { generatedAvatar } from '../../src/shared/avatarDefaults.ts';
import { StudentApp, type OpenResult } from '../../src/client/student/StudentApp.tsx';
import { preloadWritingScreens } from '../../src/client/student/sections.tsx';
import { LISTEN_START_WAIT_MS, partsOf, startReading } from '../../src/client/student/listen.ts';
import { voiceFor } from '../../src/client/student/listenVoice.ts';
import { setSaveFailure } from '../../src/client/student/run.ts';
import { audienceNow } from '../../src/client/lib/audience.ts';
import { clearAllToasts } from '../../src/client/lib/toast.ts';
import { setDisplay } from '../../src/client/lib/display.ts';
import { en, tr } from '../messages.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setSaveFailure(null);
  clearAllToasts();
  localStorage.clear();
  window.history.replaceState(null, '', '/s');
});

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
const goalsSection = (goals: Goal[]): StudentGoalsSection => ({
  goals,
  evidence: [],
  feedback: [],
  categories: [{ id: 'c1', name: { en: 'Reading', tr: 'Okuma' }, icon: 'book', subjectId: null, custom: false, archived: false, schoolArchived: false }],
  presets: [],
  outcomes: DEFAULT_GOAL_OUTCOMES,
  canWrite: true,
  textLimits: { minGoalWords: 1, minGoalLetters: 1 },
  starters: [],
  homeGoalId: goals[0]?.id ?? null,
});
const all = { modules: { goals: true, classPoints: true, achievements: true, homework: true }, media: { photos: true, audio: true, video: true } };
const page = (over: Partial<StudentPageSettings> = {}, goals: Goal[] = [goal('g1')]) => ({
  student: { fullName: 'Deniz Örnek', initials: 'DÖ', avatarHue: 120 },
  className: '3-Demo',
  theme: 'default',
  display: { animations: true, sounds: true, soundVolume: 80 },
  language: { mainLanguage: 'en', secondLanguageEnabled: true },
  media: { photos: false, audio: false, documents: false, video: false },
  subjects: [{ subjectId: 'sub-en', name: { en: 'English', tr: 'İngilizce' }, sections: [{ key: 'goals', data: goalsSection(goals) }], page: effectivePage({ ...defaultStudentPageSettings('full'), ...over }, all) }],
  avatar: { spec: null, generated: generatedAvatar('student-1'), locked: false, fallback: 'initials', earned: [], picture: { state: 'off', approvedUrl: null, pending: null, refused: null } },
  textLimits: { minGoalWords: 1, minGoalLetters: 1 },
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const serving = (body: unknown) => vi.fn(async () => json(body));

const app = (open?: (token: string) => Promise<OpenResult>, token: string | null = null) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <StudentApp token={token} {...(open ? { open } : {})} />
    </QueryClientProvider>,
  );

/** A stand-in for the device's speech synthesis: records what is said; the test plays an utterance's events. */
function fakeSpeech(voices: { lang: string; localService?: boolean; name?: string }[]) {
  const said: (SpeechSynthesisUtterance & { text: string })[] = [];
  const synth = {
    getVoices: () => voices.map((v) => ({ name: v.name ?? v.lang, localService: v.localService ?? true, lang: v.lang, default: false, voiceURI: v.lang })),
    speak: vi.fn((u: SpeechSynthesisUtterance & { text: string }) => said.push(u)),
    cancel: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  class Utterance {
    text: string;
    voice: unknown = null;
    lang = '';
    rate = 1;
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(text: string) {
      this.text = text;
    }
  }
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
  return { synth, said };
}

describe('Listen (UX-3, UX-6, D-274)', () => {
  it('picks a device voice of the page language, never an online one: Turkish tr-*, English en-GB first (D-287)', () => {
    const v = (lang: string, localService = true) => ({ lang, localService });
    expect(voiceFor([v('en-US'), v('tr-TR')], 'tr')?.lang).toBe('tr-TR');
    expect(voiceFor([v('en-US'), v('en-GB', false), v('en-GB')], 'en')).toEqual(v('en-GB'));
    expect(voiceFor([v('en_AU')], 'en')?.lang).toBe('en_AU');
    // Any voice on the device beats an online one, whatever the dialect (Chrome on Windows: Google UK
    // English online beside Microsoft Zira en-US on the device), so the screen's words stay on it.
    expect(voiceFor([v('en-GB', false), v('en-US')], 'en')).toEqual(v('en-US'));
    expect(voiceFor([v('en-GB', false), v('en-AU')], 'en')).toEqual(v('en-AU'));
    expect(voiceFor([v('tr-TR', false), v('tr-TR')], 'tr')).toEqual(v('tr-TR'));
    // Only online voices: no voice at all, so the button is not drawn (S49, D-287).
    expect(voiceFor([v('en-US', false), v('en-GB', false)], 'en')).toBeNull();
    expect(voiceFor([v('tr-TR', false)], 'tr')).toBeNull();
    expect(voiceFor([v('en-US')], 'tr')).toBeNull();
  });

  it('reads the parts in page order, once each, without icons or hidden parts', () => {
    const root = document.createElement('main');
    root.innerHTML = `<h1>Hello, Deniz!</h1><p>Class 3-Demo</p>
      <ul><li><a href="#"><span aria-hidden="true">7</span><span>My points</span><span class="cc-visually-hidden">7 points</span></a></li></ul>
      <p hidden>Not shown</p><div aria-hidden="true"><p>Decoration</p></div><p data-say="no">Skipped</p>
      <label>My words <textarea>typed text</textarea></label><button><svg><title>icon</title></svg>Save</button>`;
    document.body.append(root);
    expect(partsOf(root).map((p) => p.text)).toEqual(['Hello, Deniz!', 'Class 3-Demo', 'My points 7 points', 'My words', 'Save']);
    root.remove();
  });

  it('a button in a list item (Delete) is read on its own after the item, never as part of its words (D-280)', () => {
    const root = document.createElement('main');
    root.innerHTML = `<ul><li><p>OK</p><span>Me · 2 Dec 2026</span><div><button><svg></svg>Delete</button></div></li>
      <li class="cc-evidence"><span>Recording</span> <span>2 Dec 2026</span><button>Delete</button></li>
      <li><button>Read more</button></li></ul>`;
    document.body.append(root);
    const parts = partsOf(root);
    expect(parts.map((p) => p.text)).toEqual(['OK Me · 2 Dec 2026', 'Delete', 'Recording 2 Dec 2026', 'Delete', 'Read more']);
    expect(parts.map((p) => p.el.tagName)).toEqual(['LI', 'BUTTON', 'LI', 'BUTTON', 'BUTTON']);
    root.remove();
  });

  it("Delete's question in a list item, and Change my words, are read on their own, never with the entry's words (S47 fifth review)", () => {
    const root = document.createElement('main');
    root.innerHTML = `<ul><li><p>OK</p><span>Me · 2 Dec 2026</span><div class="cc-inline-confirm__wrap">
        <div class="cc-inline-confirm" role="group"><p>Delete this? You cannot get it back.</p>
          <div><button>Yes, delete</button><button>No, keep it</button></div></div></div></li>
      <li><p>I read every day.</p><div class="cc-student-edit" data-say-apart="">
        <div class="cc-field"><label>My words</label><textarea>I read</textarea><span class="cc-field__error">⚠ Add a few words.</span></div>
        <div><button>Save</button><button>Cancel</button></div></div></li></ul>`;
    document.body.append(root);
    const parts = partsOf(root);
    expect(parts.map((p) => p.text)).toEqual([
      'OK Me · 2 Dec 2026',
      'Delete this? You cannot get it back.',
      'Yes, delete',
      'No, keep it',
      'I read every day.',
      'My words',
      '⚠ Add a few words.',
      'Save',
      'Cancel',
    ]);
    expect(parts.map((p) => p.el.tagName)).toEqual(['LI', 'P', 'BUTTON', 'BUTTON', 'LI', 'LABEL', 'SPAN', 'BUTTON', 'BUTTON']);
    root.remove();
  });

  it('a field outside a list item reads its hint on its own; a group outside a list item changes nothing', () => {
    const root = document.createElement('main');
    root.innerHTML = `<div class="cc-field"><label>Tell us why</label><textarea></textarea><span class="cc-field__hint">A few words.</span></div>
      <div role="group"><p>Which class?</p><button>3-Demo</button></div>`;
    document.body.append(root);
    expect(partsOf(root).map((p) => p.text)).toEqual(['Tell us why', 'A few words.', 'Which class?', '3-Demo']);
    root.remove();
  });

  it('the engine says one part at a time with an outline; stop cancels and clears it', () => {
    const { synth, said } = fakeSpeech([{ lang: 'tr-TR' }]);
    const root = document.createElement('main');
    root.innerHTML = '<h1>Merhaba</h1><p>Sınıf</p>';
    document.body.append(root);
    const done = vi.fn();
    const stop = startReading(root, 'tr', done);
    expect(said.map((u) => u.text)).toEqual(['Merhaba', 'Sınıf']);
    expect(said[0]!.lang).toBe('tr-TR');
    said[0]!.onstart?.(new Event('start') as SpeechSynthesisEvent);
    expect(root.querySelector('h1')!.classList.contains('cc-say')).toBe(true);
    said[1]!.onstart?.(new Event('start') as SpeechSynthesisEvent);
    expect(root.querySelector('h1')!.classList.contains('cc-say')).toBe(false);
    expect(root.querySelector('p')!.classList.contains('cc-say')).toBe(true);
    stop();
    expect(synth.cancel).toHaveBeenCalled();
    expect(root.querySelector('.cc-say')).toBeNull();
    expect(done).toHaveBeenCalledTimes(1);
    root.remove();
  });

  it('a reading whose first part never starts ends by itself, so the button is not left pressed (S49, D-287)', () => {
    vi.useFakeTimers();
    try {
      const { synth, said } = fakeSpeech([{ lang: 'en-GB' }]);
      const root = document.createElement('main');
      root.innerHTML = '<h1>Hello</h1><p>Class</p>';
      document.body.append(root);
      const done = vi.fn();
      startReading(root, 'en', done);
      vi.advanceTimersByTime(LISTEN_START_WAIT_MS - 1);
      expect(done).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(done).toHaveBeenCalledTimes(1);
      expect(synth.cancel).toHaveBeenCalled();
      // A reading that started is never cut off by the watchdog.
      said.length = 0;
      const done2 = vi.fn();
      startReading(root, 'en', done2);
      said[0]!.onstart?.(new Event('start') as SpeechSynthesisEvent);
      vi.advanceTimersByTime(LISTEN_START_WAIT_MS * 3);
      expect(done2).not.toHaveBeenCalled();
      said[1]!.onend?.(new Event('end') as SpeechSynthesisEvent);
      expect(done2).toHaveBeenCalledTimes(1);
      root.remove();
    } finally {
      vi.useRealTimers();
    }
  });

  it('once the button is shown the engine is loaded, so the tap itself speaks (iOS Safari, S49, D-287)', async () => {
    const { said } = fakeSpeech([{ lang: 'en-GB' }]);
    vi.stubGlobal('fetch', serving(page()));
    app();
    const listen = await screen.findByRole('button', { name: en['student.listen'] });
    await act(async () => {
      await import('../../src/client/student/listen.ts');
      await Promise.resolve();
    });
    fireEvent.click(listen);
    expect(said.length).toBeGreaterThan(0);
    expect(said[0]!.text).toBe('Hello, Deniz Örnek!');
  });

  it('the top bar button reads the screen and a second tap stops; hidden when the teacher switched it off', async () => {
    const { synth, said } = fakeSpeech([{ lang: 'en-GB' }]);
    vi.stubGlobal('fetch', serving(page()));
    app();
    const listen = await screen.findByRole('button', { name: en['student.listen'] });
    expect(listen.getAttribute('aria-pressed')).toBe('false');
    await act(async () => fireEvent.click(listen));
    await waitFor(() => expect(said.length).toBeGreaterThan(0));
    expect(said[0]!.text).toBe('Hello, Deniz Örnek!');
    expect(screen.getByTestId('student-listen').getAttribute('aria-pressed')).toBe('true');
    await act(async () => fireEvent.click(screen.getByTestId('student-listen')));
    expect(synth.cancel).toHaveBeenCalled();
    expect(screen.getByTestId('student-listen').getAttribute('aria-pressed')).toBe('false');
    cleanup();
    vi.stubGlobal('fetch', serving(page({ listen: false })));
    app();
    await screen.findByRole('heading', { level: 1, name: 'Hello, Deniz Örnek!' });
    expect(screen.queryByTestId('student-listen')).toBeNull();
  });

  it('a subject switch on home stops the reading, as another screen does (S47 review)', async () => {
    const { synth, said } = fakeSpeech([{ lang: 'en-GB' }]);
    const p = page();
    const maths = { ...p.subjects[0]!, subjectId: 'sub-ma', name: { en: 'Maths', tr: 'Matematik' } };
    vi.stubGlobal('fetch', serving({ ...p, subjects: [p.subjects[0]!, maths] }));
    app();
    await act(async () => fireEvent.click(await screen.findByRole('button', { name: en['student.listen'] })));
    await waitFor(() => expect(said.length).toBeGreaterThan(0));
    synth.cancel.mockClear();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Maths' })));
    expect(synth.cancel).toHaveBeenCalled();
    expect(screen.getByTestId('student-listen').getAttribute('aria-pressed')).toBe('false');
  });

  it('scrolls to the part being read without movement while the class has Movement off (S47 review)', () => {
    fakeSpeech([{ lang: 'en-GB' }]);
    const root = document.createElement('main');
    root.innerHTML = '<h1>Hello</h1>';
    document.body.append(root);
    const h1 = root.querySelector('h1')!;
    const scroll = vi.fn();
    h1.scrollIntoView = scroll;
    try {
      for (const classAnimations of [false, true]) {
        setDisplay({ classAnimations });
        const said: { onstart?: ((e: Event) => void) | null }[] = [];
        (window.speechSynthesis.speak as unknown as ReturnType<typeof vi.fn>).mockImplementation((u: { onstart?: ((e: Event) => void) | null }) => said.push(u));
        const stop = startReading(root, 'en', () => undefined);
        said[0]!.onstart?.(new Event('start'));
        stop();
      }
      expect(scroll.mock.calls.map((c) => (c[0] as ScrollIntoViewOptions).behavior)).toEqual(['auto', 'smooth']);
    } finally {
      setDisplay({ classAnimations: true });
      root.remove();
    }
  });

  it('hidden without speech synthesis, or without a voice for the page language', async () => {
    vi.stubGlobal('fetch', serving(page()));
    app();
    await screen.findByRole('heading', { level: 1, name: 'Hello, Deniz Örnek!' });
    expect(screen.queryByTestId('student-listen')).toBeNull();
    cleanup();
    // Only an online voice of the device maker: never used, so no button (S49, D-287).
    fakeSpeech([{ lang: 'en-GB', localService: false }, { lang: 'en-US', localService: false }]);
    app();
    await screen.findByRole('heading', { level: 1, name: 'Hello, Deniz Örnek!' });
    expect(screen.queryByTestId('student-listen')).toBeNull();
    cleanup();
    fakeSpeech([{ lang: 'tr-TR' }]);
    app();
    await screen.findByRole('heading', { level: 1, name: 'Hello, Deniz Örnek!' });
    expect(screen.queryByTestId('student-listen')).toBeNull();
    // The same page in Turkish has a voice: Dinle.
    fireEvent.click(screen.getByRole('button', { name: 'Türkçe' }));
    expect(await screen.findByRole('button', { name: tr['student.listen'] })).toBeTruthy();
  });
});

describe('Leave, the left page and loading (UX-10, STU-1, D-275)', () => {
  it('Leave asks first; No stays; Yes shows "You left your page" without a reload, its title focused', async () => {
    let ended = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/api/student/session/end')) {
          ended += 1;
          return json({ ok: true });
        }
        return json(page());
      }),
    );
    window.history.replaceState(null, '', '/s?subject=sub-en');
    app();
    const leave = await screen.findByTestId('student-leave');
    fireEvent.click(leave);
    const ask = screen.getByTestId('inline-confirm');
    expect(ask.textContent).toContain(en['student.leaveAsk']);
    fireEvent.click(within(ask).getByRole('button', { name: en['student.leaveNo'] }));
    expect(ended).toBe(0);
    expect(screen.getByTestId('student-page')).toBeTruthy();
    // Leaving is a new audience: a celebration that waits is not shown to the next child (S56c, D-326).
    const child = audienceNow();
    fireEvent.click(screen.getByTestId('student-leave'));
    await act(async () => fireEvent.click(within(screen.getByTestId('inline-confirm')).getByRole('button', { name: en['student.leaveYes'] })));
    const left = await screen.findByTestId('student-left');
    expect(ended).toBe(1);
    expect(audienceNow()).not.toBe(child);
    const title = within(left).getByRole('heading', { level: 1 });
    expect(title.textContent).toBe(en['student.left.title']);
    expect(left.textContent).toContain(en['student.left.body']);
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(screen.queryByTestId('student-page')).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('a Leave that could not reach the server keeps the page and offers Try again', async () => {
    let online = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/api/student/session/end')) {
          if (!online) throw new TypeError('Failed to fetch');
          return json({ ok: true });
        }
        return json(page());
      }),
    );
    app();
    fireEvent.click(await screen.findByTestId('student-leave'));
    await act(async () => fireEvent.click(within(screen.getByTestId('inline-confirm')).getByRole('button', { name: en['student.leaveYes'] })));
    const failed = await screen.findByTestId('student-save-failed');
    expect(failed.getAttribute('role')).toBe('alert');
    // Its own words: the child has not left yet (not "could not be saved", S49, D-290).
    expect(failed.textContent).toContain(en['student.leaveFailed']);
    expect(failed.textContent).not.toContain(en['student.saveFailed']);
    expect(screen.getByTestId('student-page')).toBeTruthy();
    online = true;
    await act(async () => fireEvent.click(within(failed).getByRole('button', { name: en['student.retry.button'] })));
    expect(await screen.findByTestId('student-left')).toBeTruthy();
  });

  it('a Leave that could not reach the server is tried again by itself when the device is back online (S49, D-290)', async () => {
    let online = false;
    let ended = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/api/student/session/end')) {
          if (!online) throw new TypeError('Failed to fetch');
          ended += 1;
          return json({ ok: true });
        }
        return json(page());
      }),
    );
    app();
    fireEvent.click(await screen.findByTestId('student-leave'));
    await act(async () => fireEvent.click(within(screen.getByTestId('inline-confirm')).getByRole('button', { name: en['student.leaveYes'] })));
    await screen.findByTestId('student-save-failed');
    online = true;
    await act(async () => window.dispatchEvent(new Event('online')));
    expect(await screen.findByTestId('student-left')).toBeTruthy();
    expect(ended).toBe(1);
  });

  it('shows Loading while the link is exchanged, then the page', async () => {
    let opened: (r: OpenResult) => void = () => undefined;
    vi.stubGlobal('fetch', serving(page()));
    app(() => new Promise<OpenResult>((resolve) => (opened = resolve)), 'fictional-token');
    const loading = screen.getByTestId('student-loading');
    expect(within(loading).getByRole('status').textContent).toBe(en['common.loading']);
    await act(async () => opened('ok'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Hello, Deniz Örnek!' })).toBeTruthy();
    expect(screen.queryByTestId('student-loading')).toBeNull();
  });

  it('the link-stopped and could-not-open pages keep their test ids, with a title and a big Try again', async () => {
    app(async () => 'retry', 'fictional-token');
    const retry = await screen.findByTestId('student-link-retry');
    expect(within(retry).getByRole('alert')).toBeTruthy();
    expect(within(retry).getByRole('heading', { level: 1 }).textContent).toBe(en['student.retry.title']);
    expect(within(retry).getByRole('button', { name: en['student.retry.button'] }).className).toContain('cc-btn--big');
    cleanup();
    app(async () => 'invalid', 'fictional-token');
    const gone = await screen.findByTestId('student-link-gone');
    expect(within(gone).getByRole('heading', { level: 1 }).textContent).toBe(en['student.gone.title']);
  });
});

describe('home keeps every way in (STU-2, S47 review)', () => {
  it('no goal, but the teacher wrote: "From my teacher" leads to My goals with the feedback', async () => {
    const base = page({}, []);
    const goals = base.subjects[0]!.sections[0]!.data as StudentGoalsSection;
    goals.feedback = [{ id: 'f1', goalId: null, body: 'Lovely reading this week.', teacherName: 'Ms Example', createdAt: 1, updatedAt: 1 }];
    vi.stubGlobal('fetch', serving(base));
    app();
    await screen.findByTestId('student-no-goals');
    expect(screen.queryByTestId('student-all-goals')).toBeNull();
    const link = screen.getByTestId('student-teacher-feedback');
    expect(link.textContent).toBe(en['student.goals.fromTeacher']);
    fireEvent.click(link);
    expect((await screen.findByTestId('student-feedback')).textContent).toContain('Lovely reading this week.');
  });

  it('no goal and no feedback: no link to an empty list', async () => {
    vi.stubGlobal('fetch', serving(page({}, [])));
    app();
    await screen.findByTestId('student-no-goals');
    expect(screen.queryByTestId('student-teacher-feedback')).toBeNull();
    expect(screen.queryByTestId('student-all-goals')).toBeNull();
  });

  it('only finished or archived goals: home still offers one next step, in its own words; My goals too (S47 fifth review)', async () => {
    for (const layout of ['simple', 'full'] as const) {
      const base = page({ layout }, [goal('g1', { status: 'archived', authorType: 'teacher' }), goal('g2', { status: 'achieved' })]);
      (base.subjects[0]!.sections[0]!.data as StudentGoalsSection).homeGoalId = null;
      vi.stubGlobal('fetch', serving(base));
      app();
      const none = await screen.findByTestId('student-no-goals');
      expect(none.textContent).toContain(en['student.goals.noneOpen']);
      expect(none.textContent).not.toContain(en['student.goals.none']);
      expect(within(none).getByRole('button', { name: en['student.goals.nextGoal'] })).toBeTruthy();
      // The older goals are still a tap away.
      fireEvent.click(screen.getByTestId('student-all-goals'));
      const list = await screen.findByTestId('student-goals');
      expect(within(list).getByTestId('student-no-goals').textContent).toContain(en['student.goals.noneOpen']);
      expect(within(list).queryByRole('button', { name: en['student.tile.newGoal'] })).toBeNull();
      cleanup();
      window.history.replaceState(null, '', '/s');
    }
    // New goal off: the teacher will give one.
    const off = page({ layout: 'simple' }, [goal('g1', { status: 'archived', authorType: 'teacher' })]);
    off.subjects[0]!.page.newGoal = false;
    (off.subjects[0]!.sections[0]!.data as StudentGoalsSection).homeGoalId = null;
    vi.stubGlobal('fetch', serving(off));
    app();
    expect((await screen.findByTestId('student-no-goals')).textContent).toContain(en['student.goals.teacherWillNext']);
  });

  it('a child with no subject yet still has the My avatar tile', async () => {
    vi.stubGlobal('fetch', serving({ ...page(), subjects: [] }));
    app();
    await screen.findByText(en['student.nothingYet']);
    expect(screen.getByTestId('student-tile-avatar').textContent).toContain(en['student.tile.avatar']);
  });
});

describe('offline and a save that could not be done (UX-10, UX-11, D-275)', () => {
  it('the offline line follows the device’s online and offline events', async () => {
    vi.stubGlobal('fetch', serving(page()));
    app();
    await screen.findByRole('heading', { level: 1, name: 'Hello, Deniz Örnek!' });
    expect(screen.queryByTestId('student-offline')).toBeNull();
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByTestId('student-offline').textContent).toBe(en['student.offline']);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByTestId('student-offline')).toBeNull();
  });

  it('keeps the words and offers Try again in place; Try again saves the words as they are now and goes back to the goal', async () => {
    await preloadWritingScreens();
    let reachable = false;
    let saved = 0;
    let body = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url).includes('/api/student/goals/g1/entries') && init?.method === 'POST') {
          if (!reachable) throw new TypeError('Failed to fetch');
          saved += 1;
          body = JSON.parse(String(init.body)).body;
          return json(goal('g1'));
        }
        return json(page());
      }),
    );
    window.history.replaceState(null, '', '/s?screen=howIsItGoing&subject=sub-en');
    app();
    fireEvent.click(await screen.findByTestId('how-face-4'));
    const box = await screen.findByLabelText(en['student.reflectionWords']);
    fireEvent.change(box, { target: { value: 'It is going well because I read at night.' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: en['student.how.save'] })));
    const failed = await screen.findByTestId('student-save-failed');
    expect(failed.getAttribute('role')).toBe('alert');
    expect(failed.textContent).toContain(en['student.saveFailed']);
    expect((screen.getByLabelText(en['student.reflectionWords']) as HTMLTextAreaElement).value).toBe('It is going well because I read at night.');
    expect(saved).toBe(0);
    // The child finishes the sentence before pressing Try again: the new words are what is saved (S47 review).
    fireEvent.change(screen.getByLabelText(en['student.reflectionWords']), { target: { value: 'It is going well because I read at night with my sister.' } });
    reachable = true;
    await act(async () => fireEvent.click(within(failed).getByRole('button', { name: en['student.retry.button'] })));
    await waitFor(() => expect(screen.getByTestId('student-page').getAttribute('data-screen')).toBe('goal'));
    expect(saved).toBe(1);
    expect(body).toBe('It is going well because I read at night with my sister.');
    expect(screen.queryByTestId('student-save-failed')).toBeNull();
    expect(screen.getByTestId('student-saved').textContent).toBe(en['student.toast.reflectionAdded']);
  });

  it('a layout switch by the teacher while the child types keeps the screen and its words until the child leaves it (S49, D-298)', async () => {
    await preloadWritingScreens();
    let current = page();
    vi.stubGlobal('fetch', vi.fn(async () => json(current)));
    window.history.replaceState(null, '', '/s?screen=howIsItGoing&subject=sub-en');
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <StudentApp token={null} />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByTestId('how-face-4'));
    fireEvent.change(await screen.findByLabelText(en['student.reflectionWords']), { target: { value: 'It is going well because I read at night.' } });
    expect(screen.getByTestId('student-page').getAttribute('data-layout')).toBe('full');
    // The teacher switches the class to Simple; the page refreshes.
    current = page({ layout: 'simple' });
    await act(async () => {
      await qc.invalidateQueries();
    });
    expect(screen.getByTestId('student-page').getAttribute('data-layout')).toBe('full');
    expect((screen.getByLabelText(en['student.reflectionWords']) as HTMLTextAreaElement).value).toBe('It is going well because I read at night.');
    // Leaving the screen (Back past its steps) shows home as the teacher set it now.
    for (let i = 0; i < 3 && screen.getByTestId('student-page').getAttribute('data-screen') !== 'home'; i++) {
      fireEvent.click(screen.getByTestId('student-back'));
      await act(async () => undefined);
    }
    await waitFor(() => expect(screen.getByTestId('student-page').getAttribute('data-screen')).toBe('home'));
    expect(screen.getByTestId('student-page').getAttribute('data-layout')).toBe('simple');
  });

  it('a refusal of the words is not a "could not be saved" failure', async () => {
    await preloadWritingScreens();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url).includes('/api/student/goals/g1/entries') && init?.method === 'POST') return json({ error: { code: 'FEATURE_DISABLED', message: 'off', details: { reason: 'TILE_OFF' } } }, 403);
        return json(page());
      }),
    );
    window.history.replaceState(null, '', '/s?screen=howIsItGoing&subject=sub-en');
    app();
    fireEvent.click(await screen.findByTestId('how-face-4'));
    fireEvent.change(await screen.findByLabelText(en['student.reflectionWords']), { target: { value: 'It is going well.' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: en['student.how.save'] })));
    await waitFor(() => expect(document.body.textContent).toContain(en['error.TILE_OFF']));
    expect(screen.queryByTestId('student-save-failed')).toBeNull();
  });
});
