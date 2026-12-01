// @vitest-environment jsdom
/**
 * An open student card and an open character chooser stay true (CPT-12, D-223 second review). A picture an
 * administrator removes while either is open must not stay on screen: the card drops the character (and its
 * image) when the polled lesson state's picture map no longer holds it, the chooser stops offering it, and both
 * ask again on their own every few seconds for what the map cannot show. Fictional data only.
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { classroomCharacterOptions } from '../../src/shared/contracts/classPointCharacters.ts';
import { classroomStudentCard } from '../../src/shared/contracts/classroomCard.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { en } from '../messages.ts';

const calls: string[] = [];
let cardCharacter: { id: string; name: { en: string } } | null = null;
let options: Array<{ id: string; name: { en: string } }> = [];
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/client/lib/api.ts')>();
  return {
    ...actual,
    call: vi.fn(async (ep: { path: string }) => {
      calls.push(ep.path);
      if (ep.path === classroomStudentCard.path) return { items: [{ key: 'classPoints', data: { total: 1, ...(cardCharacter ? { character: cardCharacter } : {}), next: null, rewards: [] } }] };
      if (ep.path === classroomCharacterOptions.path) return { options, current: cardCharacter };
      throw new Error(`unexpected ${ep.path}`);
    }),
  };
});
vi.mock('../../src/client/lib/outbox-client.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/client/lib/outbox-client.ts')>();
  return { ...actual, getOutbox: () => ({ enqueue: vi.fn(), getStatus: () => ({ pending: 0, rejected: [], online: true, retryAt: null }), subscribe: () => () => {}, onSuccess: () => () => {}, onResult: () => () => {} }) };
});

const { queryClient } = await import('../../src/client/lib/queryClient.ts');
const { lessonKey } = await import('../../src/client/modules/lessons/lessonClient.ts');
const { StudentCardDialog } = await import('../../src/client/modules/lessons/board/StudentCardDialog.tsx');
const { CharacterChooser } = await import('../../src/client/modules/classPoints/CharacterChooser.tsx');
const { OPEN_REVALIDATE_MS } = await import('../../src/client/modules/classPoints/classPointsClient.ts');

const CTX = 'context-fictional-1';
const LESSON = 'lesson-fictional-1';
const kite = { id: 'picture-kite', name: { en: 'Kite Mouse' } };
const owl = { id: 'picture-owl', name: { en: 'Night Owl' } };
const putPictures = (map: Record<string, string>) => queryClient.setQueryData(lessonKey(CTX), {
  etag: null,
  data: { classPoints: { totals: {}, recent: [], lastPlus: null, steps: [], reachedIds: {}, reached: [], characterPictures: map } },
});
const wrap = (node: React.ReactNode) => (
  <QueryClientProvider client={queryClient}><I18nProvider locale="en">{node}</I18nProvider></QueryClientProvider>
);
const cardImages = () => [...document.querySelectorAll('img')].map((i) => i.getAttribute('src') ?? '').filter((src) => src.includes('picture-'));

beforeEach(() => {
  calls.length = 0;
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity, refetchOnMount: false } });
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  queryClient.clear();
});

describe('the open student card (CPT-12)', () => {
  const student = { id: 's1', fullName: 'Ada Kurgu' };

  it('drops the character and its image when the board\'s picture map loses it (an administrator took the picture down)', async () => {
    cardCharacter = kite;
    putPictures({ s1: kite.id });
    render(wrap(<StudentCardDialog contextId={CTX} lessonId={LESSON} student={student} onClose={() => {}} />));
    await screen.findByText('Character: Kite Mouse');
    expect(cardImages().some((src) => src.includes(kite.id))).toBe(true);
    // Removed from a second session: the next poll's map has no entry for the child; the card asks again.
    cardCharacter = null;
    act(() => putPictures({}));
    await waitFor(() => expect(screen.queryByText('Character: Kite Mouse')).toBeNull());
    expect(cardImages()).toEqual([]);
  });

  it('asks again on its own while open (what the map cannot show)', async () => {
    cardCharacter = null;
    putPictures({});
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(wrap(<StudentCardDialog contextId={CTX} lessonId={LESSON} student={student} onClose={() => {}} />));
    await waitFor(() => expect(calls.filter((c) => c === classroomStudentCard.path)).toHaveLength(1));
    await act(async () => { await vi.advanceTimersByTimeAsync(OPEN_REVALIDATE_MS + 100); });
    expect(calls.filter((c) => c === classroomStudentCard.path).length).toBeGreaterThanOrEqual(2);
  });
});

describe('the open character chooser (CPT-12)', () => {
  it('S46 (D-243): only the chosen character is marked (tick on its circle, "Chosen", pressed); no picture icon on the others; the name is the button name', async () => {
    cardCharacter = kite;
    options = [kite, owl];
    putPictures({ s1: kite.id });
    render(wrap(<CharacterChooser contextId={CTX} lessonId={LESSON} studentId="s1" onClose={() => {}} />));
    const chosen = await screen.findByRole('button', { name: 'Kite Mouse' });
    const other = screen.getByRole('button', { name: 'Night Owl' });
    expect(chosen.getAttribute('aria-pressed')).toBe('true');
    expect(other.getAttribute('aria-pressed')).toBe('false');
    expect(chosen.querySelector('.cc-character-choice__tick svg')).not.toBeNull();
    expect(chosen.querySelector('.cc-character-choice__chosen')?.textContent).toBe(en['classPoints.character.chosenMark']);
    expect(chosen.querySelector('.cc-character-choice__chosen')?.getAttribute('aria-hidden')).toBe('true');
    expect(other.querySelector('.cc-character-choice__tick, .cc-character-choice__chosen')).toBeNull();
    // Only the circle and the name on the others: no picture icon under the name.
    expect(other.querySelectorAll('svg')).toHaveLength(0);
    expect(other.querySelector('img.cc-character-art')).not.toBeNull();
    // Picking another moves the mark.
    fireEvent.click(other);
    expect(other.getAttribute('aria-pressed')).toBe('true');
    expect(other.querySelector('.cc-character-choice__tick')).not.toBeNull();
    expect(chosen.querySelector('.cc-character-choice__tick')).toBeNull();
  });

  it('stops offering a picture that was removed: when the child\'s own picture leaves the map, and on the interval', async () => {
    cardCharacter = kite;
    options = [kite, owl];
    putPictures({ s1: kite.id });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(wrap(<CharacterChooser contextId={CTX} lessonId={LESSON} studentId="s1" onClose={() => {}} />));
    await screen.findByRole('button', { name: /Kite Mouse/u });
    expect(screen.getByRole('button', { name: /Night Owl/u })).toBeTruthy();
    // The child's own picture is taken down: the map loses it and the chooser reads its options again.
    cardCharacter = null;
    options = [owl];
    act(() => putPictures({}));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Kite Mouse/u })).toBeNull());
    // A picture nobody had chosen is taken down: only the interval can tell.
    options = [];
    await act(async () => { await vi.advanceTimersByTimeAsync(OPEN_REVALIDATE_MS + 100); });
    await waitFor(() => expect(screen.queryByRole('button', { name: /Night Owl/u })).toBeNull());
  });
});
