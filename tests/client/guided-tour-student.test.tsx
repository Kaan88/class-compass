// @vitest-environment jsdom
/**
 * The guided tour on the student page itself (D-359; UX-3, UX-6, STU-1): the offer on a first visit, a tour
 * that waits while the child uses the page, Listen reading the note, the start from Help, and a part of the
 * page that could not be loaded. jsdom has no layout, so every element gets a size here. Fictional data only.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generatedAvatar } from '../../src/shared/avatarDefaults.ts';
import { defaultStudentPageSettings, effectivePage } from '../../src/shared/studentPage.ts';
import type { OpenResult } from '../../src/client/student/StudentApp.tsx';
import { en } from '../messages.ts';

const chunk = vi.hoisted(() => ({ fails: false, tries: 0 }));
vi.mock('../../src/client/student/tourChunk.ts', async (original) => {
  const real = await original<typeof import('../../src/client/student/tourChunk.ts')>();
  return {
    importTour: () => {
      chunk.tries += 1;
      return chunk.fails ? Promise.reject(new TypeError('Failed to fetch dynamically imported module')) : real.importTour();
    },
  };
});

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const page = {
  student: { fullName: 'Deniz Örnek', initials: 'DÖ', avatarHue: 120 },
  className: '3-Demo',
  theme: 'default',
  display: { animations: true, sounds: true, soundVolume: 80 },
  language: { mainLanguage: 'en', secondLanguageEnabled: false },
  media: { photos: false, audio: false, documents: false, video: false },
  subjects: [
    {
      subjectId: 'sub-en',
      name: { en: 'English', tr: 'İngilizce' },
      sections: [],
      page: effectivePage(defaultStudentPageSettings('full'), { modules: { goals: true, classPoints: true, achievements: true, homework: true }, media: { photos: true, audio: true, video: true } }),
    },
  ],
  avatar: { spec: null, generated: generatedAvatar('student-1'), locked: false, fallback: 'initials', earned: [], picture: { state: 'off', approvedUrl: null, pending: null, refused: null } },
  textLimits: { minGoalWords: 1, minGoalLetters: 1 },
};

let said: string[];
let cancel: ReturnType<typeof vi.fn>;
beforeEach(() => {
  chunk.fails = false;
  chunk.tries = 0;
  said = [];
  cancel = vi.fn();
  vi.resetModules(); // the page keeps a loaded tour for the next start
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 20, 200, 60));
  vi.stubGlobal('fetch', vi.fn(async () => json(page)));
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [{ name: 'en-GB', localService: true, lang: 'en-GB', default: false, voiceURI: 'en-GB' }],
    speak: (u: { text: string }) => said.push(u.text),
    cancel,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal(
    'SpeechSynthesisUtterance',
    class {
      text: string;
      constructor(text: string) {
        this.text = text;
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, '', '/s');
});

async function open(result: OpenResult) {
  const { StudentApp } = await import('../../src/client/student/StudentApp.tsx');
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <StudentApp token="fictional-token-0123456789" open={async () => result} />
    </QueryClientProvider>,
  );
  await screen.findByTestId('student-tile-avatar', {}, { timeout: 10_000 });
}
const note = () => screen.findByTestId('tour');
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const settled = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
/** To the stop with this key. */
async function goTo(key: string) {
  for (let i = 0; i < 5 && (await note()).dataset.stop !== key; i++) press('Next');
  expect((await note()).dataset.stop).toBe(key);
}
async function fromHelp() {
  fireEvent.click(document.querySelector('[data-tour="help"]')!);
  return screen.findByTestId('student-tour', {}, { timeout: 10_000 });
}

describe('the tour on the student page', () => {
  it('is offered on the first visit only', async () => {
    await open('first');
    await screen.findByTestId('tour-offer');
    cleanup();
    await open('ok');
    await settled();
    expect(screen.queryByTestId('tour-offer')).toBeNull();
  });

  it('waits while the child opens a tile, and goes on at the next stop back on home', async () => {
    await open('first');
    await screen.findByTestId('tour-offer');
    press('Show me');
    await goTo('tile');
    fireEvent.click(document.querySelector('[data-tour="tile"]')!);
    const back = await screen.findByTestId('student-back');
    expect(screen.queryByTestId('tour')).toBeNull();
    // The note names the button the child sees now.
    expect(en['tour.student.tiles']).toContain(`“${back.textContent}”`);
    fireEvent.click(back);
    expect((await note()).dataset.stop).toBe('listen');
    // Skipped: another tile and back does not bring it back.
    press('Skip the tour');
    fireEvent.click(document.querySelector('[data-tour="tile"]')!);
    fireEvent.click(await screen.findByTestId('student-back'));
    await settled();
    expect(screen.queryByTestId('tour')).toBeNull();
  });

  it('Listen reads the note, title and words only, and stops with the stop and with the tour', async () => {
    await open('first');
    await screen.findByTestId('tour-offer');
    press('Show me');
    await goTo('listen');
    await settled();
    const listen = screen.getByTestId('student-listen');
    fireEvent.click(listen);
    await waitFor(() => expect(said).toEqual([en['student.listen'], en['tour.student.listen']]));
    expect(listen.getAttribute('aria-pressed')).toBe('true');
    cancel.mockClear();
    press('Next');
    await waitFor(() => expect(listen.getAttribute('aria-pressed')).toBe('false'));
    expect(cancel).toHaveBeenCalled();

    said.length = 0;
    fireEvent.click(listen);
    await waitFor(() => expect(said).toEqual([en['help.link'], en['tour.student.help']]));
    press('Done');
    await waitFor(() => expect(listen.getAttribute('aria-pressed')).toBe('false'));
    // Without the tour the page itself is read again.
    said.length = 0;
    fireEvent.click(listen);
    await waitFor(() => expect(said.length).toBeGreaterThan(2));
    expect(said).not.toContain(en['tour.student.help']);
  });

  it('starts again from Help, at the first stop', async () => {
    await open('ok');
    fireEvent.click(await fromHelp());
    const n = await note();
    expect(within(n).queryByRole('button', { name: 'Back' })).toBeNull();
    expect(n.textContent).toContain('1 of');
  });

  it('says so in Help when the tour could not be loaded, and the next tap loads it again', async () => {
    chunk.fails = true;
    await open('first');
    await settled();
    expect(screen.queryByTestId('tour-offer')).toBeNull();
    const button = await fromHelp();
    fireEvent.click(button);
    expect((await screen.findByRole('alert')).textContent).toBe(en['tour.student.failed']);
    chunk.fails = false;
    const before = chunk.tries;
    fireEvent.click(button);
    await note();
    expect(chunk.tries).toBe(before + 1);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
