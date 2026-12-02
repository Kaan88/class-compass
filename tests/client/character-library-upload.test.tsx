// @vitest-environment jsdom
/**
 * "My characters" upload (S45 items 5 to 7; S46, D-244, CPT-20): uploads switched off are said in words; one flow for one,
 * many or a .zip: thumbnails at once with names from usable file names and "Name needed" otherwise, Remove, files too big
 * or not a picture shown with their reason and left out, a button that says what it does and a line that says what is
 * missing, requests of at most 50 pictures with a name each, "N pictures added" taking the focus and "New" in the library,
 * previews released. Fictional data only.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import JSZip from 'jszip';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CHARACTER_BATCH, CHARACTER_PICTURES_PER_MINUTE } from '../../src/shared/contracts/classPointCharacters.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { en, tr } from '../messages.ts';

let uploadsEnabled = true;
let library: Array<{ id: string; name: { en: string } }> = [];
type Sent = { path: string; input: Record<string, unknown>; files: string[]; types: string[]; names: string[] | null };
const uploads: Sent[] = [];
const allAdded = (sent: Sent) => ({ results: sent.files.map((f, i) => ({ file: f, reason: null, picture: { id: `pic-${uploads.length}-${i}`, name: { en: sent.names?.[i] ?? f } } })) });
let answer: (sent: Sent) => unknown = allAdded;
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/client/lib/api.ts')>();
  return {
    ...actual,
    call: vi.fn(async (ep: { path: string; method: string }) => {
      if (ep.path === '/api/teacher/contexts') return { contexts: [], media: {}, available: {} };
      if (ep.path === '/api/teacher/class-points/characters') return { uploadsEnabled, pictures: library.map((p) => ({ ...p, starting: false, archived: false, characterId: null, stage: null, uses: [] })), contexts: [], groups: [] };
      throw new Error(`unexpected ${ep.method} ${ep.path}`);
    }),
    upload: vi.fn(async (ep: { path: string }, input: Record<string, unknown>, file: File | File[], _name?: string, _progress?: unknown, fields?: Record<string, string>) => {
      const list = Array.isArray(file) ? file : [file];
      const sent: Sent = { path: ep.path, input, files: list.map((f) => f.name), types: list.map((f) => f.type), names: fields?.names ? (JSON.parse(fields.names) as string[]) : null };
      uploads.push(sent);
      const r = (await answer(sent)) as { results: Array<{ picture: { id: string; name: { en: string } } | null }> };
      for (const x of r.results) if (x.picture) library.push(x.picture);
      return r;
    }),
  };
});

/** While set, a .zip stays "opening" until it resolves (the real reader runs after it). */
let zipGate: Promise<void> | null = null;
/** While set, what the zip reader answers instead of reading the zip (fifth review: refusals a real zip of 100 MB would give). */
let zipAnswer: unknown = null;
/** The unpacking budget each zip was opened with (S49, D-293). */
const zipBudgets: Array<number | undefined> = [];
vi.mock('../../src/client/modules/classPoints/zipEntries.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/client/modules/classPoints/zipEntries.ts')>();
  return {
    ...actual,
    zipEntries: async (f: File, maxBytes?: number) => {
      zipBudgets.push(maxBytes);
      if (zipGate) await zipGate;
      if (zipAnswer) return zipAnswer;
      return actual.zipEntries(f, maxBytes);
    },
  };
});

const { CharacterLibrary } = await import('../../src/client/modules/classPoints/CharacterLibrary.tsx');
const { clearPacingLog, missingLine, paceDelay, requestsOf, ZIP_MEMORY_BYTES } = await import('../../src/client/modules/classPoints/CharacterUpload.tsx');

const created: string[] = [];
const revoked: string[] = [];
const renderPage = (locale: 'en' | 'tr' = 'en') => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><I18nProvider locale={locale}><CharacterLibrary /></I18nProvider></QueryClientProvider>);
};
const picture = (name: string, size = 9, type = 'image/png') => new File([new Uint8Array(size)], name, { type });
const choose = async (files: File[]) => {
  const input = (await screen.findByTestId('character-files')) as HTMLInputElement;
  await act(async () => {
    fireEvent.change(input, { target: { files } });
  });
};
const items = () => screen.queryAllByTestId('character-upload-item');
const nameField = (file: string) => screen.getByLabelText(en['classPoints.upload.nameLabel'].replace('{file}', file)) as HTMLInputElement;

beforeEach(() => {
  uploadsEnabled = true;
  library = [];
  uploads.length = 0;
  created.length = 0;
  revoked.length = 0;
  answer = allAdded;
  zipGate = null;
  zipAnswer = null;
  clearPacingLog();
  let n = 0;
  URL.createObjectURL = vi.fn(() => {
    const url = `blob:fictional-${(n += 1)}`;
    created.push(url);
    return url;
  });
  URL.revokeObjectURL = vi.fn((url: string) => void revoked.push(url));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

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

it('CPT-20: thumbnails come at once, before the tick; names from usable file names, "Name needed" otherwise; Remove; refused files with their reason, left out', async () => {
  renderPage();
  const input = (await screen.findByTestId('character-files')) as HTMLInputElement;
  expect(input.multiple).toBe(true);
  expect(input.accept).toContain('.zip');
  expect(input.className).toContain('cc-visually-hidden'); // never the browser's own file input
  expect(screen.queryByRole('checkbox')).toBeNull(); // the tick comes with the thumbnails
  expect(screen.getByText(en['classPoints.character.fileHint'])).toBeTruthy();
  expect(en['classPoints.character.fileHint']).toContain('circle');
  await choose([picture('Pebble_Bot.png'), picture('IMG_2041.jpg', 9, 'image/jpeg'), picture('night_owl_v2_final.png'), picture('big_drawing.png', 12.4 * 1024 * 1024 + 1), picture('notes.txt', 9, 'text/plain'), picture('fox-friend.webp', 9, 'image/webp')]);
  expect(items()).toHaveLength(6);
  // Round previews of the pictures that can be used (object URLs of the files).
  expect(document.querySelectorAll('img.cc-character-art')).toHaveLength(4);
  expect(nameField('Pebble_Bot.png').value).toBe('Pebble Bot');
  expect(nameField('night_owl_v2_final.png').value).toBe('Night owl');
  expect(nameField('fox-friend.webp').value).toBe('Fox friend');
  expect(nameField('IMG_2041.jpg').value).toBe('');
  expect(nameField('IMG_2041.jpg').getAttribute('aria-invalid')).toBe('true');
  expect(screen.getAllByTestId('character-name-needed')).toHaveLength(1);
  expect(screen.getByTestId('character-name-needed').textContent).toBe(en['classPoints.upload.nameNeeded']);
  const reasons = screen.getAllByTestId('character-upload-reason').map((r) => r.textContent);
  expect(reasons).toEqual([en['classPoints.upload.reason.tooBig'].replace('{size}', '12.4 MB').replace('{max}', '8 MB'), en['classPoints.upload.reason.notPicture']]);
  // A refused file has only Remove; the count leaves it out.
  const refused = items().filter((li) => li.hasAttribute('data-refused'));
  expect(refused).toHaveLength(2);
  for (const li of refused) expect(within(li).queryByTestId('character-adjust')).toBeNull();
  expect(screen.getByTestId('character-upload-count').textContent).toBe('4 pictures ready · 1 needs a name');
  expect(screen.getByTestId('character-add').textContent).toBe('Add 4 pictures');
  // The tick is the app's big tick, worded for many.
  const tick = screen.getByRole('checkbox', { name: en['classPoints.upload.confirm_other'] });
  expect(tick.closest('label')!.className).toBe('cc-tick cc-tick--choice');
  // Remove releases the preview.
  const before = revoked.length;
  fireEvent.click(within(items()[0]!).getByTestId('character-remove'));
  expect(items()).toHaveLength(5);
  expect(revoked.length).toBe(before + 1);
});

it('CPT-20: with something missing the button stays focusable, aria-disabled and described by the line that says what; pressing it moves the focus there', async () => {
  renderPage();
  await choose([picture('IMG_0001.png'), picture('DSC0042.png'), picture('kite_mouse.png')]);
  const add = screen.getByTestId('character-add');
  expect(add.hasAttribute('disabled')).toBe(false);
  expect(add.getAttribute('aria-disabled')).toBe('true');
  const line = screen.getByTestId('character-missing');
  expect(add.getAttribute('aria-describedby')).toBe(line.id);
  expect(line.textContent).toBe(en['classPoints.upload.missing.namesThenTick_other'].replace('{count}', '2'));
  fireEvent.click(add);
  expect(uploads).toHaveLength(0);
  await waitFor(() => expect(document.activeElement).toBe(nameField('IMG_0001.png')));
  expect(screen.getByTestId('character-missing').hasAttribute('data-emphasis')).toBe(true);
  fireEvent.change(nameField('IMG_0001.png'), { target: { value: 'Moon Moth' } });
  expect(screen.getByTestId('character-missing').textContent).toBe(en['classPoints.upload.missing.namesThenTick_one']);
  fireEvent.change(nameField('DSC0042.png'), { target: { value: 'Sun Cat' } });
  expect(screen.getByTestId('character-missing').textContent).toBe(en['classPoints.upload.missing.tick']);
  fireEvent.click(add);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('checkbox')));
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.queryByTestId('character-missing')).toBeNull();
  expect(add.hasAttribute('aria-disabled')).toBe(false);
});

it('CPT-20: adding sends the names with the pictures; "N pictures added" takes the focus, the thumbnails and the tick clear, the new pictures are marked New, previews released', async () => {
  renderPage();
  await choose([picture('Pebble_Bot.png'), picture('IMG_2041.png'), picture('fox-friend.webp', 9, 'image/webp')]);
  fireEvent.change(nameField('IMG_2041.png'), { target: { value: 'Kite Mouse' } });
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByTestId('character-add').textContent).toBe('Add 3 pictures');
  await act(async () => {
    fireEvent.click(screen.getByTestId('character-add'));
  });
  expect(uploads).toEqual([
    { path: '/api/teacher/class-points/characters/picture-batches', input: { confirmed: true, en: true, tr: true }, files: ['Pebble_Bot.png', 'IMG_2041.png', 'fox-friend.webp'], types: ['image/png', 'image/png', 'image/webp'], names: ['Pebble Bot', 'Kite Mouse', 'Fox friend'] },
  ]);
  const added = await screen.findByTestId('character-added');
  expect(added.textContent).toBe('3 pictures added to My characters.');
  await waitFor(() => expect(document.activeElement).toBe(added));
  expect(items()).toHaveLength(0);
  expect(screen.queryByRole('checkbox')).toBeNull();
  await waitFor(() => expect(screen.getAllByTestId('character-new')).toHaveLength(3));
  expect(screen.getAllByTestId('character-new')[0]!.textContent).toBe(en['classPoints.character.newMark']);
  for (const url of created) expect(revoked).toContain(url);
});

it('CPT-20: more than 50 pictures go in several requests, one after another; refused ones stay listed with their reason and "Try these again"', async () => {
  renderPage();
  answer = (sent) => ({ results: sent.files.map((f, i) => (f === 'pic 07.png' ? { file: f, reason: 'IMAGE_ANIMATED', picture: null } : { file: f, reason: null, picture: { id: `pic-${uploads.length}-${i}`, name: { en: sent.names![i]! } } })) });
  await choose(Array.from({ length: CHARACTER_BATCH.maxPictures + 1 }, (_, i) => picture(`pic ${String(i).padStart(2, '0')}.png`)));
  expect(nameField('pic 00.png').value).toBe('Pic'); // "00" is a number and is left out
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('character-add'));
  });
  expect(uploads.map((u) => u.files.length)).toEqual([CHARACTER_BATCH.maxPictures, 1]);
  expect(uploads.every((u) => u.names!.length === u.files.length)).toBe(true);
  expect((await screen.findByTestId('character-added')).textContent).toBe(`${CHARACTER_BATCH.maxPictures} pictures added to My characters.`);
  const outcome = screen.getByTestId('character-upload-outcome');
  expect(outcome.textContent).toContain('pic 07.png');
  expect(outcome.textContent).toContain(en['classPoints.character.batch.reason.IMAGE_ANIMATED']);
  fireEvent.click(screen.getByTestId('character-retry'));
  expect(items()).toHaveLength(1);
  expect(nameField('pic 07.png').value).toBe('Pic');
});

it('CPT-20: a .zip opens into its pictures here, named from their file names; what is not a picture is shown with its reason', async () => {
  const zip = new JSZip();
  zip.file('animals/Moon_Moth.png', new Uint8Array([1, 2, 3]));
  zip.file('__MACOSX/._Moon_Moth.png', 'fork');
  zip.file('Screenshot 2026-11-30.png', new Uint8Array([4, 5]));
  zip.file('notes.txt', 'fictional');
  const data = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  renderPage();
  await choose([new File([data as BlobPart], 'my set.zip', { type: 'application/zip' })]);
  await waitFor(() => expect(items()).toHaveLength(3));
  expect(nameField('Moon_Moth.png').value).toBe('Moon Moth');
  expect(nameField('Screenshot 2026-11-30.png').value).toBe('');
  expect(screen.getAllByTestId('character-upload-reason').map((r) => r.textContent)).toEqual([en['classPoints.upload.reason.notPicture']]);
  expect(items()[0]!.textContent).toContain('my set.zip');
});

it('fifth review: pictures a .zip opened here holds beyond its unpacking limit, and a .zip that cannot be opened, say what to do (no "next group")', async () => {
  zipAnswer = { files: [picture('Moon_Moth.png')], refused: [{ name: 'Big_Owl.png', reason: 'BATCH_TOO_LARGE' }] };
  renderPage();
  await choose([new File([new Uint8Array(4)], 'my set.zip', { type: 'application/zip' })]);
  await waitFor(() => expect(items()).toHaveLength(2));
  const limit = en['classPoints.upload.reason.zipUnpackLimit'].replace('{size}', '100 MB');
  expect(screen.getAllByTestId('character-upload-reason').map((r) => r.textContent)).toEqual([en['classPoints.upload.reason.inZip'].replace('{zip}', 'my set.zip').replace('{reason}', limit)]);
  expect(limit).not.toContain('next group');
  cleanup();
  zipAnswer = 'ZIP_UNREADABLE';
  renderPage();
  await choose([new File([new Uint8Array(4)], 'broken.zip', { type: 'application/zip' })]);
  await waitFor(() => expect(items()).toHaveLength(1));
  expect(screen.getByTestId('character-upload-reason').textContent).toBe(en['classPoints.upload.reason.zipUnreadable']);
  expect(tr['classPoints.upload.reason.zipUnpackLimit']).toContain('{size}');
});

it('fifth review: the pacing log outlives the section: leaving the page and coming back within the minute still waits', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  renderPage();
  await choose(Array.from({ length: CHARACTER_PICTURES_PER_MINUTE }, (_, i) => picture(`owl ${i}.png`)));
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('character-add'));
  });
  await screen.findByTestId('character-added');
  expect(uploads).toHaveLength(3);
  // The teacher leaves the library and comes back: a new section, the same tab.
  cleanup();
  renderPage();
  await choose([picture('Moon_Moth.png')]);
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('character-add'));
  });
  await screen.findByTestId('character-upload-waiting');
  expect(uploads).toHaveLength(3);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(61_000);
  });
  await waitFor(() => expect(uploads).toHaveLength(4));
});

it('S49 (D-293): pictures unpacked from .zip files are held up to a page-wide budget; a .zip past it says to add those first', async () => {
  /** A picture of `mb` MB without allocating it (the size is all the page reads before sending). */
  const sized = (name: string, mb: number) => {
    const f = picture(name);
    Object.defineProperty(f, 'size', { value: mb * 1024 * 1024 });
    return f;
  };
  const MB_HELD = ZIP_MEMORY_BYTES / (1024 * 1024);
  zipAnswer = { files: Array.from({ length: Math.floor((MB_HELD - 40) / 8) }, (_, i) => sized(`Owl_${i}.png`, 8)), refused: [] };
  renderPage();
  await choose([new File([new Uint8Array(4)], 'first.zip', { type: 'application/zip' })]);
  await waitFor(() => expect(items().length).toBeGreaterThan(0));
  // The next .zip may unpack only what is left of the page's budget.
  zipAnswer = { files: [sized('Moth.png', 8)], refused: [{ name: 'Big_Moth.png', reason: 'BATCH_TOO_LARGE' }] };
  await choose([new File([new Uint8Array(4)], 'second.zip', { type: 'application/zip' })]);
  expect(zipBudgets.at(-1)).toBe(ZIP_MEMORY_BYTES - Math.floor((MB_HELD - 40) / 8) * 8 * 1024 * 1024);
  const full = en['classPoints.upload.reason.zipMemory'].replace('{size}', '200 MB');
  const cut = en['classPoints.upload.reason.zipMemoryPicture'].replace('{size}', '200 MB');
  await waitFor(() => expect(screen.getAllByTestId('character-upload-reason').map((r) => r.textContent)).toEqual([en['classPoints.upload.reason.inZip'].replace('{zip}', 'second.zip').replace('{reason}', cut)]));
  // Filled up: a further .zip is not opened at all.
  zipAnswer = { files: Array.from({ length: 5 }, (_, i) => sized(`Bat_${i}.png`, 8)), refused: [] };
  await choose([new File([new Uint8Array(4)], 'third.zip', { type: 'application/zip' })]);
  const opened = zipBudgets.length;
  await choose([new File([new Uint8Array(4)], 'fourth.zip', { type: 'application/zip' })]);
  expect(zipBudgets.length).toBe(opened);
  expect(screen.getAllByTestId('character-upload-reason').at(-1)!.textContent).toBe(full);
  // A file from a .zip is labelled with its own parameter, not as a reason.
  expect(items()[0]!.textContent).toContain(en['classPoints.upload.fileInZip'].replace('{zip}', 'first.zip').replace('{file}', 'Owl_0.png'));
});

it('CPT-20: the page holds at most the per-minute budget of pictures and says so', async () => {
  renderPage();
  await choose(Array.from({ length: CHARACTER_PICTURES_PER_MINUTE + 3 }, (_, i) => picture(`owl ${i}.png`)));
  expect(items()).toHaveLength(CHARACTER_PICTURES_PER_MINUTE);
  expect(screen.getByText(en['classPoints.upload.tooMany'].replace('{max}', String(CHARACTER_PICTURES_PER_MINUTE)))).toBeTruthy();
});

it('review: the size of a picture that is too big is written the Turkish way on a Turkish page (12,4 MB)', async () => {
  renderPage('tr');
  await choose([picture('buyuk_resim.png', 12.4 * 1024 * 1024 + 1)]);
  expect(screen.getByTestId('character-upload-reason').textContent).toBe(tr['classPoints.upload.reason.tooBig'].replace('{size}', '12,4 MB').replace('{max}', '8 MB'));
});

it('review: pictures chosen while an upload runs stay in the list, and only the pictures sent are cleared', async () => {
  renderPage();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  answer = (sent) => gate.then(() => allAdded(sent));
  await choose([picture('Pebble_Bot.png')]);
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('character-add'));
  });
  expect(uploads).toHaveLength(1);
  // Dropped while the first request runs.
  await act(async () => {
    fireEvent.drop(screen.getByTestId('character-drop'), { dataTransfer: { files: [picture('fox-friend.webp', 9, 'image/webp')] } });
  });
  await act(async () => {
    release();
    await gate;
  });
  expect((await screen.findByTestId('character-added')).textContent).toBe('1 picture added to My characters.');
  expect(items()).toHaveLength(1);
  expect(nameField('fox-friend.webp').value).toBe('Fox friend');
  expect(uploads.map((u) => u.files)).toEqual([['Pebble_Bot.png']]);
  // The preview of the picture still in the list stays; the sent one's is released.
  expect(revoked).toEqual([created[0]]);
});

it('review: Add waits while a .zip is still opening, and says so under the button', async () => {
  const zip = new JSZip();
  zip.file('Moon_Moth.png', new Uint8Array([1, 2, 3]));
  const data = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  renderPage();
  await choose([picture('Pebble_Bot.png')]);
  fireEvent.click(screen.getByRole('checkbox'));
  let open!: () => void;
  zipGate = new Promise<void>((r) => (open = r));
  await choose([new File([data as BlobPart], 'set.zip', { type: 'application/zip' })]);
  expect(screen.getByTestId('character-opening-zip').textContent).toBe(en['classPoints.upload.openingZip']);
  const add = screen.getByTestId('character-add');
  expect(add.getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByTestId('character-missing').textContent).toBe(en['classPoints.upload.missing.opening']);
  fireEvent.click(add);
  expect(uploads).toHaveLength(0);
  await act(async () => open());
  await waitFor(() => expect(items()).toHaveLength(2));
  expect(screen.queryByTestId('character-opening-zip')).toBeNull();
  await act(async () => {
    fireEvent.click(screen.getByTestId('character-add'));
  });
  expect(uploads.map((u) => u.files)).toEqual([['Pebble_Bot.png', 'Moon_Moth.png']]);
});

it('review: answers that do not match the pictures one to one are listed by their own file names, never put on other thumbnails', async () => {
  renderPage();
  answer = () => ({ results: [{ file: 'inside_a.png', reason: null, picture: { id: 'pic-x', name: { en: 'Inside a' } } }, { file: 'inside_b.png', reason: 'IMAGE_ANIMATED', picture: null }, { file: 'other.png', reason: 'IMAGE_ANIMATED', picture: null }] });
  await choose([picture('Pebble_Bot.png'), picture('Kite_Mouse.png')]);
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('character-add'));
  });
  expect((await screen.findByTestId('character-added')).textContent).toBe('1 picture added to My characters.');
  const outcome = screen.getByTestId('character-upload-outcome');
  expect(outcome.textContent).toContain('inside_b.png');
  expect(outcome.textContent).not.toContain('Kite_Mouse.png');
});

it('review: "Adjust" says the picture is opening (not that it failed), Cancel and Escape leave it as it was, and the focus goes back to its Adjust button', async () => {
  const ctx = { clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(), setTransform: vi.fn(), filter: 'none' };
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx) as never);
  HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) {
    cb(new Blob(['png'], { type: 'image/png' }));
  };
  let decode!: (v: unknown) => void;
  let fail!: (e: unknown) => void;
  const bitmap = vi.fn(() => new Promise((res, rej) => ((decode = res), (fail = rej))));
  (globalThis as { createImageBitmap?: unknown }).createImageBitmap = bitmap;
  /** A decoded picture that can be released (fifth review: closed when its editor closes). */
  const decoded = () => ({ width: 800, height: 400, close: vi.fn() });
  try {
    renderPage();
    await choose([picture('Pebble_Bot.png'), picture('Kite_Mouse.png')]);
    const first = () => items()[0]!;
    const adjustOf = () => within(first()).getByTestId('character-adjust');
    const original = first().querySelector('img')?.getAttribute('src');
    // Fifth review: the pressed button stays (busy) while the picture opens, so the focus stays on it.
    adjustOf().focus();
    fireEvent.click(adjustOf());
    expect(within(first()).getByTestId('character-adjust-opening').textContent).toBe(en['classPoints.upload.openingPicture']);
    expect(within(first()).queryByTestId('character-adjust-failed')).toBeNull();
    expect(adjustOf().getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(adjustOf());
    fireEvent.click(adjustOf()); // pressed again while it opens: nothing new
    expect(bitmap).toHaveBeenCalledTimes(1);
    const firstPicture = decoded();
    await act(async () => decode(firstPicture));
    const editor = within(first()).getByTestId('circle-adjust');
    const urlsBefore = created.length;
    fireEvent.click(within(editor).getByTestId('circle-adjust-cancel'));
    expect(within(first()).queryByTestId('circle-adjust')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(adjustOf()));
    expect(created.length).toBe(urlsBefore); // no adjusted square was made
    expect(firstPicture.close).toHaveBeenCalledTimes(1); // the decoded picture is released
    // Escape cancels too.
    fireEvent.click(adjustOf());
    await act(async () => decode({ width: 800, height: 400 }));
    fireEvent.keyDown(within(first()).getByTestId('circle-adjust-stage'), { key: 'Escape' });
    expect(within(first()).queryByTestId('circle-adjust')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(adjustOf()));
    // Done keeps the square and gives the focus back as well.
    fireEvent.click(adjustOf());
    await act(async () => decode({ width: 800, height: 400 }));
    await act(async () => {
      fireEvent.click(within(first()).getByTestId('circle-adjust-done'));
    });
    expect(within(first()).queryByTestId('circle-adjust')).toBeNull();
    expect(created.length).toBe(urlsBefore + 1);
    // Fifth review: the original picture's preview is released when the adjusted square's replaces it.
    expect(original).toBeTruthy();
    expect(revoked).toContain(original);
    expect(revoked).not.toContain(created.at(-1));
    await waitFor(() => expect(document.activeElement).toBe(adjustOf()));
    // A picture that cannot be opened here: the message says so, takes the focus on its Close button and can be closed.
    adjustOf().focus();
    fireEvent.click(adjustOf());
    await act(async () => fail(new Error('fictional decode error')));
    expect(within(first()).getByTestId('character-adjust-failed').textContent).toBe(en['classPoints.upload.cannotOpen']);
    expect(within(first()).queryByTestId('character-adjust')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(within(first()).getByTestId('character-adjust-close')));
    fireEvent.click(within(first()).getByTestId('character-adjust-close'));
    expect(within(first()).queryByTestId('character-adjust-failed')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(adjustOf()));
  } finally {
    delete (globalThis as { createImageBitmap?: unknown }).createImageBitmap;
    getContext.mockRestore();
  }
});

it('sixth review: on a Turkish page with English and Turkish name fields, names from file names get English casing (as the server gives a .zip)', async () => {
  renderPage('tr');
  await choose([picture('MIKE_the_owl.png'), picture('pink_IGUANA.png'), picture('ılık_rüzgar.png')]);
  const field = (file: string) => screen.getByLabelText(tr['classPoints.upload.nameLabel'].replace('{file}', file)) as HTMLInputElement;
  expect(field('MIKE_the_owl.png').value).toBe('Mike the owl');
  expect(field('pink_IGUANA.png').value).toBe('Pink iguana');
  // A name with ı or İ keeps Turkish casing whatever the fields.
  expect(field('ılık_rüzgar.png').value).toBe('Ilık rüzgar');
});

it('sixth review: a HEIC picture, chosen or inside a .zip, says to save it as a JPG; a .gz is not a .zip', async () => {
  zipAnswer = { files: [new File([new Uint8Array(9)], 'IMG_0001.HEIC')], refused: [] };
  renderPage();
  await choose([picture('phone.heic', 9, 'image/heic'), new File([new Uint8Array(4)], 'iphone.zip', { type: 'application/zip' }), new File([new Uint8Array(4)], 'set.tar.gz', { type: 'application/x-gzip' })]);
  await waitFor(() => expect(items()).toHaveLength(3));
  expect(screen.getAllByTestId('character-upload-reason').map((r) => r.textContent)).toEqual([
    en['classPoints.character.batch.reason.IMAGE_HEIC'],
    en['classPoints.character.batch.reason.IMAGE_HEIC'],
    en['classPoints.upload.reason.notPicture'],
  ]);
  expect(items()[1]!.textContent).toContain('iphone.zip');
});

it('sixth review: a .zip sent as it is (no zip reader here) says to split it for pictures past its limits, never "the next group"', async () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'DecompressionStream');
  (globalThis as { DecompressionStream?: unknown }).DecompressionStream = undefined;
  try {
    answer = () => ({
      results: [
        { file: 'Moon_Moth.png', reason: null, picture: { id: 'pic-zip-0', name: { en: 'Moon Moth' } } },
        { file: 'Owl 51.png', reason: 'BATCH_FULL', picture: null },
        { file: 'Huge.png', reason: 'BATCH_TOO_LARGE', picture: null },
      ],
    });
    renderPage();
    await choose([new File([new Uint8Array(4)], 'my set.zip', { type: 'application/zip' })]);
    fireEvent.click(screen.getByRole('checkbox'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('character-add'));
    });
    await screen.findByTestId('character-added');
    const outcome = screen.getByTestId('character-upload-outcome').textContent!;
    expect(outcome).toContain(en['classPoints.upload.reason.zipPictureLimit'].replace('{max}', String(CHARACTER_BATCH.maxPictures)));
    expect(outcome).toContain(en['classPoints.upload.reason.zipUnpackLimit'].replace('{size}', '100 MB'));
    expect(outcome).not.toContain('next group');
    expect(screen.queryByTestId('character-retry')).toBeNull();
    expect(tr['classPoints.upload.reason.zipPictureLimit']).toContain('{max}');
  } finally {
    if (had) Object.defineProperty(globalThis, 'DecompressionStream', had);
    else delete (globalThis as { DecompressionStream?: unknown }).DecompressionStream;
  }
});

it('sixth review: a picture decoded for an Adjust that was superseded while it opened is released, never shown', async () => {
  const decodes: Array<(v: unknown) => void> = [];
  (globalThis as { createImageBitmap?: unknown }).createImageBitmap = vi.fn(() => new Promise((res) => decodes.push(res)));
  const decoded = () => ({ width: 800, height: 400, close: vi.fn() });
  try {
    renderPage();
    await choose([picture('Pebble_Bot.png'), picture('Kite_Mouse.png')]);
    // Adjust on the first picture, then on the second before the first has opened.
    fireEvent.click(within(items()[0]!).getByTestId('character-adjust'));
    fireEvent.click(within(items()[1]!).getByTestId('character-adjust'));
    const first = decoded();
    await act(async () => decodes[0]!(first));
    expect(first.close).toHaveBeenCalledTimes(1);
    expect(within(items()[0]!).queryByTestId('circle-adjust')).toBeNull();
    // The second opens; Remove of a picture that is opening releases its decode too.
    const second = decoded();
    await act(async () => decodes[1]!(second));
    expect(within(items()[1]!).getByTestId('circle-adjust')).toBeTruthy();
    expect(second.close).not.toHaveBeenCalled();
    fireEvent.click(within(within(items()[1]!).getByTestId('circle-adjust')).getByTestId('circle-adjust-cancel'));
    expect(second.close).toHaveBeenCalledTimes(1);
    fireEvent.click(within(items()[0]!).getByTestId('character-adjust'));
    fireEvent.click(within(items()[0]!).getByTestId('character-remove'));
    const third = decoded();
    await act(async () => decodes[2]!(third));
    expect(third.close).toHaveBeenCalledTimes(1);
    // The page left while a picture opens: released as well.
    fireEvent.click(within(items()[0]!).getByTestId('character-adjust'));
    cleanup();
    const fourth = decoded();
    await act(async () => decodes[3]!(fourth));
    expect(fourth.close).toHaveBeenCalledTimes(1);
  } finally {
    delete (globalThis as { createImageBitmap?: unknown }).createImageBitmap;
  }
});

it('requestsOf splits by count and by bytes; missingLine names what is missing', () => {
  const sizes = Array.from({ length: 51 }, () => 1);
  expect(requestsOf(sizes, (x) => x).map((g) => g.length)).toEqual([50, 1]);
  const big = 40 * 1024 * 1024;
  expect(requestsOf([big, big, big], (x) => x).map((g) => g.length)).toEqual([2, 1]);
  const item = (name: string, refused = false) => ({ id: name, file: new File([], name), kind: 'picture' as const, url: null, name, refused: refused ? { key: 'classPoints.upload.reason.notPicture' as const } : null, adjusted: null, edit: null });
  expect(missingLine([], false)).toBeNull();
  expect(missingLine([item('', true)], true)).toEqual({ key: 'classPoints.upload.missing.none' });
  expect(missingLine([item('Owl')], false)).toEqual({ key: 'classPoints.upload.missing.tick' });
  expect(missingLine([item('Owl')], true)).toBeNull();
  expect(missingLine([item(''), item('Owl')], true)).toEqual({ key: 'classPoints.upload.missing.names', values: { count: 1 } });
  expect(missingLine([item('Owl')], true, true)).toEqual({ key: 'classPoints.upload.missing.opening' });
  expect(missingLine([], true, true)).toBeNull();
});

it.each([['en', en], ['tr', tr]] as const)('the upload words exist in both languages and say circle, not square (%s)', (_locale, messages) => {
  expect(messages['classPoints.character.fileHint']).not.toMatch(/square|kare/iu);
  for (const k of ['classPoints.upload.add_one', 'classPoints.upload.add_other', 'classPoints.upload.confirm_one', 'classPoints.upload.confirm_other', 'classPoints.upload.added_one', 'classPoints.upload.added_other', 'classPoints.upload.nameNeeded', 'classPoints.upload.adjust', 'classPoints.character.newMark'] as const) {
    expect(messages[k], k).toBeTruthy();
  }
});

it('review: paceDelay keeps every minute under the route\'s requests and the picture budget', () => {
  const at = (ms: number, pictures = 1) => ({ at: ms, pictures });
  expect(paceDelay([], 0, 50)).toBe(0);
  const six = Array.from({ length: CHARACTER_BATCH.requestsPerMinute }, (_, i) => at(i * 1000));
  // A seventh request waits until the first has left the window (a minute and a second).
  expect(paceDelay(six.slice(0, 5), 5000, 1)).toBe(0);
  expect(paceDelay(six, 6000, 1)).toBe(61_000 - 6000);
  // The picture budget: 150 pictures in the last minute, so one more waits until enough have left.
  const full = [at(0, 50), at(1000, 50), at(2000, 50)];
  expect(paceDelay(full, 3000, 1)).toBe(61_000 - 3000);
  expect(paceDelay(full, 3000, 0)).toBe(0);
  expect(paceDelay([at(0, 50), at(1000, 50), at(2000, 40)], 3000, 10)).toBe(0);
  expect(paceDelay([at(0, 50), at(1000, 50), at(2000, 40)], 3000, 11)).toBe(61_000 - 3000);
  // Old requests do not count.
  expect(paceDelay(six, 70_000, 50)).toBe(0);
});

it('review: a second upload within the minute waits (and says so) instead of running into the server\'s limit', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  renderPage();
  answer = (sent) => ({ results: sent.files.map((f, i) => (f === 'owl 7.png' ? { file: f, reason: 'IMAGE_ANIMATED', picture: null } : { file: f, reason: null, picture: { id: `pic-${uploads.length}-${i}`, name: { en: sent.names![i]! } } })) });
  await choose(Array.from({ length: CHARACTER_PICTURES_PER_MINUTE }, (_, i) => picture(`owl ${i}.png`)));
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('character-add'));
  });
  await screen.findByTestId('character-added');
  expect(uploads).toHaveLength(3);
  expect(screen.queryByTestId('character-upload-waiting')).toBeNull();
  // The one refused picture again, at once: 150 pictures went in the last minute, so the page waits and says when it goes.
  fireEvent.click(screen.getByTestId('character-retry'));
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('character-add'));
  });
  const waiting = await screen.findByTestId('character-upload-waiting');
  // Sixth review: the visible figure counts down; the status line says the figure the wait started with, once.
  const status = within(waiting).getByRole('status');
  const countdown = within(waiting).getByTestId('character-upload-countdown');
  expect(countdown.getAttribute('aria-hidden')).toBe('true');
  expect(status.textContent).toMatch(/the next part goes in about \d+ seconds/u);
  const said = status.textContent;
  const first = Number(/about (\d+) seconds/u.exec(countdown.textContent!)![1]);
  expect(first).toBeGreaterThan(5);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3_000);
  });
  expect(Number(/about (\d+) seconds/u.exec(countdown.textContent!)![1])).toBeLessThan(first);
  expect(status.textContent).toBe(said);
  expect(uploads).toHaveLength(3);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(58_000);
  });
  await waitFor(() => expect(uploads).toHaveLength(4));
  expect(uploads[3]!.files).toEqual(['owl 7.png']);
  expect(screen.queryByTestId('character-upload-waiting')).toBeNull();
  // One second left is said in the singular.
  expect(en['classPoints.upload.waiting_one']).not.toContain('{count}');
  expect(tr['classPoints.upload.waiting_one']).toBeTruthy();
});

it('third review: a request counts for pacing from when its answer came (the server spends the budget while it works), not from when it went', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  renderPage();
  // The first request is slow (its pictures are spent on the server up to 30 seconds after it went); the others are quick.
  answer = async (sent) => {
    if (uploads.length === 1) await new Promise((res) => setTimeout(res, 30_000));
    return { results: sent.files.map((f, i) => (f === 'owl 7.png' ? { file: f, reason: 'IMAGE_ANIMATED', picture: null } : { file: f, reason: null, picture: { id: `pic-${uploads.length}-${i}`, name: { en: sent.names![i]! } } })) };
  };
  await choose(Array.from({ length: CHARACTER_PICTURES_PER_MINUTE }, (_, i) => picture(`owl ${i}.png`)));
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('character-add'));
  });
  expect(uploads).toHaveLength(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30_000);
  });
  await screen.findByTestId('character-added');
  expect(uploads).toHaveLength(3);
  fireEvent.click(screen.getByTestId('character-retry'));
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('character-add'));
  });
  await screen.findByTestId('character-upload-waiting');
  // A minute after the first request WENT (and 40 s after its answer) the server may still hold its 50 pictures: still waiting.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(40_000);
  });
  expect(uploads).toHaveLength(3);
  expect(screen.getByTestId('character-upload-waiting')).toBeTruthy();
  // A minute (and a second) after its answer it goes.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(22_000);
  });
  await waitFor(() => expect(uploads).toHaveLength(4));
  expect(uploads[3]!.files).toEqual(['owl 7.png']);
});

it(`third review: Remove gives the focus to the next picture's Remove button, else the one before, else the file picker; "Try these again" to the result line`, async () => {
  renderPage();
  await choose([picture('Pebble_Bot.png'), picture('Kite_Mouse.png'), picture('fox-friend.webp', 9, 'image/webp')]);
  const removeOf = (i: number) => within(items()[i]!).getByTestId('character-remove');
  removeOf(0).focus();
  fireEvent.click(removeOf(0));
  await waitFor(() => expect(document.activeElement).toBe(removeOf(0)));
  expect(nameField('Kite_Mouse.png')).toBeTruthy();
  // The last one: the one before it.
  removeOf(1).focus();
  fireEvent.click(removeOf(1));
  await waitFor(() => expect(document.activeElement).toBe(removeOf(0)));
  expect(nameField('Kite_Mouse.png')).toBeTruthy();
  // None left: the file picker (never the top of the page).
  fireEvent.click(removeOf(0));
  expect(items()).toHaveLength(0);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('character-files')));
  // "Try these again" unmounts itself: the result line (still there) takes the focus.
  answer = (sent) => ({ results: sent.files.map((f, i) => (f === 'Kite_Mouse.png' ? { file: f, reason: 'IMAGE_ANIMATED', picture: null } : { file: f, reason: null, picture: { id: `pic-${uploads.length}-${i}`, name: { en: sent.names![i]! } } })) });
  await choose([picture('Pebble_Bot.png'), picture('Kite_Mouse.png')]);
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('character-add'));
  });
  const retry = await screen.findByTestId('character-retry');
  retry.focus();
  fireEvent.click(retry);
  expect(screen.queryByTestId('character-retry')).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('character-added')));
});

it('S45 item 6 (D-236): the stage button shares a bottom-aligned row with the labelled select', async () => {
  renderPage();
  const tools = (await screen.findByRole('button', { name: en['classPoints.character.makeGroup'] })).parentElement!;
  expect(tools.className).toContain('cc-character-tools');
  expect(within(tools).getByLabelText(en['classPoints.character.filter'])).toBeTruthy();
  const css = readFileSync('src/client/styles/app.css', 'utf8');
  expect(css).toMatch(/\.cc-character-tools \{\s*align-items: flex-end;/u);
  // The rows of the old upload forms are gone with them (S46, D-244).
  expect(css).not.toContain('.cc-character-upload-row');
});

it('review: pictures waiting for "Try these again" stay listed when more files are chosen, and their previews are kept', async () => {
  renderPage();
  answer = (sent) => ({ results: sent.files.map((f, i) => (f === 'Kite_Mouse.png' ? { file: f, reason: 'IMAGE_ANIMATED', picture: null } : { file: f, reason: null, picture: { id: `pic-${uploads.length}-${i}`, name: { en: sent.names![i]! } } })) });
  await choose([picture('Pebble_Bot.png'), picture('Kite_Mouse.png')]);
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('character-add'));
  });
  await screen.findByTestId('character-retry');
  const kiteUrl = created[1]!;
  expect(revoked).not.toContain(kiteUrl);
  await choose([picture('fox-friend.webp', 9, 'image/webp')]);
  // The result with its reason and "Try these again" is still there; the new picture is in the list.
  expect(screen.getByTestId('character-upload-outcome').textContent).toContain('Kite_Mouse.png');
  expect(screen.getByTestId('character-retry')).toBeTruthy();
  expect(items()).toHaveLength(1);
  // Another upload that ends keeps it listed too (before its own result).
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('character-add'));
  });
  await waitFor(() => expect(uploads).toHaveLength(2));
  await waitFor(() => expect(screen.getByTestId('character-added').textContent).toBe('1 picture added to My characters.'));
  expect(screen.getByTestId('character-upload-outcome').textContent).toContain('Kite_Mouse.png');
  expect(revoked).not.toContain(kiteUrl);
  fireEvent.click(screen.getByTestId('character-retry'));
  expect(items()).toHaveLength(1);
  expect(nameField('Kite_Mouse.png').value).toBe('Kite Mouse');
  expect((items()[0]!.querySelector('img') as HTMLImageElement).getAttribute('src')).toBe(kiteUrl);
});

it.each([['en', en], ['tr', tr]] as const)('review: when nothing was added the line says so with a warning icon, never the success tick (%s)', async (locale, messages) => {
  renderPage(locale);
  answer = (sent) => ({ results: sent.files.map((f) => ({ file: f, reason: 'RATE_LIMITED', picture: null })) });
  await choose([picture('Pebble_Bot.png'), picture('Kite_Mouse.png')]);
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('character-add'));
  });
  const line = await screen.findByTestId('character-added');
  expect(line.textContent).toBe(messages['classPoints.upload.noneAdded']);
  expect(line.hasAttribute('data-none')).toBe(true);
  await waitFor(() => expect(document.activeElement).toBe(line));
  const css = readFileSync('src/client/styles/app.css', 'utf8');
  expect(css).toMatch(/\.cc-upload-added\[data-none\] > svg \{\s*color: var\(--cc-warning\);/u);
});

it('D-243 (owner item 3): character and avatar pictures are circles everywhere; no rule makes them square again', () => {
  const css = readFileSync('src/client/styles/app.css', 'utf8');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].map((m) => ({ selector: m[1]!.trim(), body: m[2]! }));
  // Library, chooser, steps and upload thumbnails (.cc-character-art), the give screen and student page (.cc-points-art), board cards
  // and the hall board (.cc-avatar, .cc-avatar-art).
  for (const cls of ['cc-character-art', 'cc-points-art', 'cc-avatar', 'cc-avatar-art']) {
    const own = new RegExp(`\\.${cls}(?![\\w-])`, 'u');
    const radii = rules.filter((r) => own.test(r.selector)).flatMap((r) => [...r.body.matchAll(/border-radius:\s*([^;]+);/gu)].map((m) => m[1]!.trim()));
    expect(radii.length, cls).toBeGreaterThan(0);
    for (const v of radii) expect(['50%', '999px'], `${cls}: ${v}`).toContain(v);
  }
});

it('S49 (D-297): the picture moves with four buttons too (a screen reader in browse mode keeps the arrow keys for itself)', async () => {
  const ctx = { clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(), setTransform: vi.fn(), filter: 'none' };
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx) as never);
  HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) {
    cb(new Blob(['png'], { type: 'image/png' }));
  };
  try {
    const { CircleAdjust } = await import('../../src/client/modules/classPoints/CircleAdjust.tsx');
    const done = vi.fn();
    render(
      <I18nProvider locale="en">
        <CircleAdjust source={{ width: 800, height: 400, draw: {} as CanvasImageSource }} fileName="Pebble_Bot.png" onDone={done} onCancel={() => undefined} />
      </I18nProvider>,
    );
    const group = screen.getByRole('group', { name: en['classPoints.upload.nudge'] });
    for (const k of ['nudgeLeft', 'nudgeRight', 'nudgeUp', 'nudgeDown'] as const) expect(within(group).getByRole('button', { name: en[`classPoints.upload.${k}`] })).toBeTruthy();
    // A wide picture moves sideways: right twice, left once is one step right of the centre, the same as one arrow key.
    fireEvent.click(within(group).getByRole('button', { name: en['classPoints.upload.nudgeRight'] }));
    fireEvent.click(within(group).getByRole('button', { name: en['classPoints.upload.nudgeRight'] }));
    fireEvent.click(within(group).getByRole('button', { name: en['classPoints.upload.nudgeLeft'] }));
    await act(async () => {
      fireEvent.click(screen.getByTestId('circle-adjust-done'));
    });
    const byButtons = done.mock.calls[0]![1] as { x: number };
    cleanup();
    const keys = vi.fn();
    render(
      <I18nProvider locale="en">
        <CircleAdjust source={{ width: 800, height: 400, draw: {} as CanvasImageSource }} fileName="Pebble_Bot.png" onDone={keys} onCancel={() => undefined} />
      </I18nProvider>,
    );
    fireEvent.keyDown(screen.getByTestId('circle-adjust-stage'), { key: 'ArrowRight' });
    await act(async () => {
      fireEvent.click(screen.getByTestId('circle-adjust-done'));
    });
    expect((keys.mock.calls[0]![1] as { x: number }).x).toBe(byButtons.x);
    expect(byButtons.x).not.toBe(0);
  } finally {
    getContext.mockRestore();
  }
});
