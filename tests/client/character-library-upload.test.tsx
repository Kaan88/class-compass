// @vitest-environment jsdom
/**
 * "My characters" (S45 items 5 to 7, CPT-12): uploads switched off are said in words, a batch is one request with
 * one tick and every file's result is shown calmly, and the page shows no native file input. Fictional data only.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CHARACTER_BATCH } from '../../src/shared/contracts/classPointCharacters.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { en, tr } from '../messages.ts';

let uploadsEnabled = true;
const uploads: Array<{ path: string; input: Record<string, unknown>; files: string[] }> = [];
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/client/lib/api.ts')>();
  return {
    ...actual,
    call: vi.fn(async (ep: { path: string; method: string }) => {
      if (ep.path === '/api/teacher/contexts') return { contexts: [], media: {}, available: {} };
      if (ep.path === '/api/teacher/class-points/characters') return { uploadsEnabled, pictures: [], contexts: [], groups: [] };
      throw new Error(`unexpected ${ep.method} ${ep.path}`);
    }),
    upload: vi.fn(async (ep: { path: string }, input: Record<string, unknown>, file: File | File[]) => {
      uploads.push({ path: ep.path, input, files: (Array.isArray(file) ? file : [file]).map((f) => f.name) });
      return {
        results: [
          { file: 'kite_mouse.png', reason: null, picture: { id: 'pic-1', name: { en: 'kite mouse' } } },
          { file: 'notes.txt', reason: 'FILE_TYPE_NOT_ALLOWED', picture: null },
          { file: 'moving.webp', reason: 'IMAGE_ANIMATED', picture: null },
        ],
      };
    }),
  };
});

const { CharacterLibrary } = await import('../../src/client/modules/classPoints/CharacterLibrary.tsx');

const renderPage = (locale: 'en' | 'tr' = 'en') => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><I18nProvider locale={locale}><CharacterLibrary /></I18nProvider></QueryClientProvider>);
};
const picture = (name: string) => new File(['fictional'], name, { type: 'image/png' });

beforeEach(() => {
  uploadsEnabled = true;
  uploads.length = 0;
});
afterEach(cleanup);

it.each([['en', en], ['tr', tr]] as const)('S45 item 7: with uploads switched off the page says so and who can turn it on, instead of leaving the controls out (%s)', async (locale, messages) => {
  uploadsEnabled = false;
  renderPage(locale);
  const hint = await screen.findByTestId('character-uploads-off');
  expect(hint.getAttribute('role')).toBe('note');
  expect(hint.textContent).toContain(messages['classPoints.character.uploadsOff']);
  expect(hint.textContent).toContain(messages['offHint.who.adminModules']);
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(document.querySelector('input[type=file]')).toBeNull();
  // The rest of the library still works.
  expect(screen.getByRole('button', { name: messages['classPoints.character.makeGroup'] })).toBeTruthy();
});

it('S45 item 5: several files go up as one request with one tick; every file gets its result in words, in a status region', async () => {
  renderPage();
  const tick = await screen.findByRole('checkbox', { name: en['classPoints.character.confirm'] });
  expect(screen.queryByTestId('character-batch-files')).toBeNull(); // nothing to choose before the tick
  fireEvent.click(tick);
  const input = screen.getByTestId('character-batch-files') as HTMLInputElement;
  expect(input.multiple).toBe(true);
  expect(input.accept).toContain('.zip');
  expect(input.className).toContain('cc-visually-hidden'); // never the browser's own file input
  const send = screen.getByRole('button', { name: en['classPoints.character.uploadMany'] });
  expect(send.hasAttribute('disabled')).toBe(true);
  fireEvent.change(input, { target: { files: [picture('kite_mouse.png'), picture('notes.txt'), picture('moving.webp')] } });
  expect(screen.getByText('Files chosen: 3')).toBeTruthy();
  fireEvent.click(send);
  const results = await screen.findByTestId('character-batch-results');
  expect(uploads).toEqual([{ path: '/api/teacher/class-points/characters/picture-batches', input: { confirmed: true, en: true, tr: true }, files: ['kite_mouse.png', 'notes.txt', 'moving.webp'] }]);
  expect(results.getAttribute('role')).toBe('status');
  expect(results.textContent).toContain('Pictures added: 1. Not added: 2.');
  const rows = within(results).getAllByRole('listitem');
  expect(rows.map((r) => r.textContent)).toEqual([
    'kite_mouse.png Added as “kite mouse”.',
    `notes.txt ${en['classPoints.character.batch.reason.FILE_TYPE_NOT_ALLOWED']}`,
    `moving.webp ${en['classPoints.character.batch.reason.IMAGE_ANIMATED']}`,
  ]);
  expect(rows.map((r) => r.getAttribute('data-ok'))).toEqual(['true', 'false', 'false']);
  // The tick is asked again for the next batch.
  await waitFor(() => expect((screen.getByRole('checkbox', { name: en['classPoints.character.confirm'] }) as HTMLInputElement).checked).toBe(false));
  expect(screen.queryByTestId('character-batch-files')).toBeNull();
});

it('FR3: when an upload is over the focus is not lost with the controls that go: a batch puts it on the answer, one picture on the tick', async () => {
  renderPage();
  fireEvent.click(await screen.findByRole('checkbox', { name: en['classPoints.character.confirm'] }));
  fireEvent.change(screen.getByTestId('character-batch-files'), { target: { files: [picture('kite_mouse.png')] } });
  const send = screen.getByRole('button', { name: en['classPoints.character.uploadMany'] });
  send.focus();
  fireEvent.click(send);
  const results = await screen.findByTestId('character-batch-results');
  await waitFor(() => expect(document.activeElement).toBe(within(results).getByRole('heading', { name: en['classPoints.character.batch.title'] })));

  const tick = screen.getByRole('checkbox', { name: en['classPoints.character.confirm'] });
  await waitFor(() => expect((tick as HTMLInputElement).checked).toBe(false));
  fireEvent.click(tick);
  fireEvent.change(screen.getAllByRole('textbox')[0]!, { target: { value: 'Kite mouse' } });
  fireEvent.change(document.getElementById('cc-character-file')!, { target: { files: [picture('kite_mouse.png')] } });
  const one = screen.getByRole('button', { name: en['classPoints.character.uploadOne'] });
  await waitFor(() => expect(one.hasAttribute('disabled')).toBe(false));
  one.focus();
  fireEvent.click(one);
  await waitFor(() => expect(screen.queryByRole('button', { name: en['classPoints.character.uploadOne'] })).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(tick));
});

it('S45 item 5: more files than one batch holds are not sent; the page says how many fit', async () => {
  renderPage();
  fireEvent.click(await screen.findByRole('checkbox', { name: en['classPoints.character.confirm'] }));
  const many = Array.from({ length: CHARACTER_BATCH.maxPictures + 1 }, (_, i) => picture(`picture ${i}.png`));
  fireEvent.change(screen.getByTestId('character-batch-files'), { target: { files: many } });
  expect(screen.getByText(`Choose at most ${CHARACTER_BATCH.maxPictures} files at a time.`)).toBeTruthy();
  expect(screen.getByRole('button', { name: en['classPoints.character.uploadMany'] }).hasAttribute('disabled')).toBe(true);
  expect(uploads).toEqual([]);
});

it('S45 item 6: a picker and its upload button are the same big button in one row; the stage button shares a bottom-aligned row with the labelled select', async () => {
  renderPage();
  fireEvent.click(await screen.findByRole('checkbox', { name: en['classPoints.character.confirm'] }));
  for (const [pick, sendLabel] of [['cc-character-file', en['classPoints.character.uploadOne']], ['cc-character-files', en['classPoints.character.uploadMany']]] as const) {
    const label = document.querySelector(`label[for="${pick}"]`)!;
    const button = screen.getByRole('button', { name: sendLabel });
    expect(label.className).toContain('cc-btn--big');
    expect(button.className).toContain('cc-btn--big');
    const row = button.parentElement!;
    expect(row.className).toContain('cc-character-upload-row');
    expect(row.contains(label)).toBe(true);
  }
  const tools = screen.getByRole('button', { name: en['classPoints.character.makeGroup'] }).parentElement!;
  expect(tools.className).toContain('cc-character-tools');
  expect(within(tools).getByLabelText(en['classPoints.character.filter'])).toBeTruthy();
});
