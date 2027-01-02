// @vitest-environment jsdom
/** THM-15: an unfinished or refused field does not hold other edits hostage. */
import { readFileSync } from 'node:fs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/shared/i18n/areas/staff.ts';
import { en, tr } from '../messages.ts';
import { LookSettings, lookSettings, validateLook } from '../../src/shared/themePackage/customLook.ts';
import { ThemePackage } from '../../src/shared/themePackage/schema.ts';
import { teacherBuildLook, teacherEditBuildLook } from '../../src/shared/contracts/themeLooks.ts';
import * as D from '../../src/shared/contracts/themeDesigns.ts';
import { ApiError } from '../../src/client/lib/api.ts';
import { ME_KEY, resetSignedOut } from '../../src/client/lib/session.ts';
import { clearLookTab, lookTabGeneration, ownLookTab, readLookTab, writeLookTab } from '../../src/client/lib/lookTab.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { PictureSteps, type PictureStepsData } from '../../src/client/modules/themeDesign/PictureSteps.tsx';
import { separateSendButton, teacherSendCopy } from '../../src/client/modules/themeDesign/TeacherThemes.tsx';
import type { TeacherBuild } from '../../src/shared/contracts/themeBuilds.ts';
import { EditLook } from '../../src/client/modules/themeDesign/EditLook.tsx';
import { useState } from 'react';
import { ColorField } from '../../src/client/modules/themeDesign/editor/ColorField.tsx';
import { editorFloatPictures } from '../../src/client/modules/themeDesign/editor/EditorPreview.tsx';
import { LookField } from '../../src/client/modules/themeDesign/editor/LookFields.tsx';
import LookEditor from '../../src/client/modules/themeDesign/editor/LookEditor.tsx';
import { WordsPanel } from '../../src/client/modules/themeDesign/editor/WordsPanel.tsx';
import { prepareDraft } from '../../src/client/modules/themeDesign/editor/prepareDraft.ts';
import { atPath, keepDraft, readDraft, setAtPath, type SavedLook } from '../../src/client/modules/themeDesign/editor/draft.ts';

const fixture = ThemePackage.parse(JSON.parse(readFileSync('docs/examples/harbour.theme.json', 'utf8')));
const look = lookSettings(fixture);
const id = 'f9cf2f6c-b85d-4f6b-8d47-e18f5ddd98df';
const job = '37d17105-d9d7-4655-ba64-7d09a84ba432';
const initial: SavedLook = { id, editable: true, version: 1, look, pins: [], locked: [], original: look,
  previous: null, stalePictures: [], darkSwitchCancelsTexture: false };
const request = vi.hoisted(() => vi.fn());
vi.mock('../../src/client/lib/api.ts', async (original) => ({ ...await original<typeof import('../../src/client/lib/api.ts')>(), call: request }));

let saved: SavedLook;
let offline: boolean;
const qc = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(ME_KEY, { id: 'fictional-teacher', role: 'teacher', classroomMode: false });
  return client;
};
const view = (client: QueryClient, refreshToken = 1) => <QueryClientProvider client={client}><I18nProvider locale="en">
  <LookEditor role="teacher" kind="build" id={id} refreshToken={refreshToken} />
</I18nProvider></QueryClientProvider>;
async function mount() {
  const result = render(view(qc()));
  await screen.findByTestId('theme-editor-preview');
  return result;
}
const button = (name: string) => screen.getByRole('button', { name });
const enter = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
const savedField = (path: string, value: unknown) => waitFor(() => expect(atPath(saved.look, path)).toEqual(value), { timeout: 2200 });
const advanced = () => {
  const panel = screen.getByText(en['lookEditor.all'], { exact: true }).closest('details')!;
  panel.open = true;
  return within(panel);
};
beforeEach(() => {
  saved = initial;
  offline = false;
  ownLookTab('fictional-teacher');
  request.mockImplementation(async (endpoint, input) => {
    if (endpoint === teacherBuildLook) {
      if (offline) throw new TypeError('offline');
      return saved;
    }
    if (endpoint === teacherEditBuildLook) {
      expect(input.version).toBe(saved.version);
      const next = LookSettings.parse(input.edit.kind === 'set' ? input.edit.look : saved.original);
      if (next.name.en === 'Fictional learner') {
        throw new ApiError(400, 'VALIDATION', 'Name refused', { reason: 'NAME_IN_PROMPT', field: 'name.en' });
      }
      expect(validateLook(next).report.ok).toBe(true);
      saved = { ...saved, look: next, previous: saved.look, pins: input.edit.pins ?? [], version: saved.version + 1 };
      return saved;
    }
    if (endpoint === D.teacherDesignAvailability) return { open: false, reason: 'teacherPicturesOff', wordsOpen: true, messagesLeft: 4 };
    if (endpoint === D.teacherLatestWords) return { id: null };
    throw new Error('unexpected request');
  });
});
afterEach(() => { cleanup(); sessionStorage.clear(); request.mockReset(); vi.restoreAllMocks(); });

it('3,5,22: saves another picture colour even when one entry in the same palette is unfinished', () => {
  const artPalette = Array<string>(5).fill('#332233');
  const base = { look: { ...look, artPalette }, pins: [] };
  const draft = { look: { ...look, artPalette: artPalette.with(0, '#').with(1, '#eeccee') }, pins: ['artPalette'] };
  const projected = prepareDraft(base, draft);
  expect(projected.blocked).toEqual(['artPalette']);
  expect(projected.snapshot.look.artPalette).toEqual(artPalette.with(1, '#eeccee'));
  expect(projected.snapshot.pins).toEqual(['artPalette']);
  expect(draft.look.artPalette[0]).toBe('#');
});

describe('Look editor review walk-throughs', () => {
  it('4: keeps a typed space through autosave and reload in names, descriptions and a colour code', async () => {
    const first = await mount();
    fireEvent.click(button('Name'));
    enter(en['lookEditor.field.name.en'], 'Paper ');
    await savedField('name.en', 'Paper');
    expect((screen.getByLabelText(en['lookEditor.field.name.en']) as HTMLInputElement).value).toBe('Paper ');
    first.unmount();
    await mount();
    fireEvent.click(button('Name'));
    const title = screen.getByLabelText(en['lookEditor.field.name.en']) as HTMLInputElement;
    enter(en['lookEditor.field.name.en'], title.value + 'Moon');
    enter(en['lookEditor.field.description.en'], 'Soft ');
    await savedField('name.en', 'Paper Moon');
    await savedField('description.en', 'Soft');
    const description = screen.getByLabelText(en['lookEditor.field.description.en']) as HTMLTextAreaElement;
    enter(en['lookEditor.field.description.en'], description.value + 'stars');
    fireEvent.click(button('Colours'));
    enter(en['lookEditor.color.deco-1'], '#2aa36b ');
    await savedField('description.en', 'Soft stars');
    await savedField('colors.deco-1', '#2aa36b');
    expect((screen.getByLabelText(en['lookEditor.color.deco-1']) as HTMLInputElement).value).toBe('#2aa36b ');
  });

  it('3,5: saves a colour after reload with an empty name, links to the field and can discard it', async () => {
    const first = await mount();
    fireEvent.click(button('Name'));
    enter(en['lookEditor.field.name.en'], '');
    fireEvent.click(button('Colours'));
    enter(en['lookEditor.color.deco-1'], '#2aa36b');
    first.unmount(); // reload before the debounce
    await mount();
    await savedField('colors.deco-1', '#2aa36b');
    expect(saved.look.name.en).toBe(look.name.en);
    expect(button('Name — Needs attention')).toBeTruthy();
    fireEvent.click(button('Go to Name in English · Name'));
    const name = screen.getByLabelText(en['lookEditor.field.name.en']) as HTMLInputElement;
    expect(name.value).toBe('');
    await waitFor(() => expect(document.activeElement).toBe(name));
    fireEvent.click(button(en['lookEditor.discardDraft']));
    expect(name.value).toBe(look.name.en);
    expect(saved.look.colors['deco-1']).toBe('#2aa36b');
  });

  it('2,3,5: refuses impossible exact sound, keeps letters through reload and offers a working sound', async () => {
    const first = await mount();
    fireEvent.click(button('Sounds'));
    fireEvent.change(advanced().getByLabelText('Loudness'), { target: { value: '0.2' } });
    expect(await screen.findByRole('button', { name: 'Sounds — Needs attention' })).toBeTruthy();
    fireEvent.click(button('Letters'));
    const body = look.typography.body === 'book' ? 'rounded' : 'book';
    enter('Body letters', body);
    first.unmount();
    await mount();
    await savedField('typography.body', body);
    expect(saved.look.sounds?.gain).toBe(look.sounds?.gain);
    fireEvent.click(button('Go to Loudness · Sounds'));
    const exact = screen.getByRole('spinbutton', { name: 'Loudness' }) as HTMLInputElement;
    expect(exact.value).toBe('0.2');
    await waitFor(() => expect(document.activeElement).toBe(exact));
    const choice = screen.getByRole('button', { name: /^Use 0\./u });
    const nearest = Number(choice.textContent?.replace('Use ', ''));
    fireEvent.click(choice);
    await savedField('sounds.gain', nearest);
    expect(saved.look.typography.body).toBe(body);
  });

  it('6,8: keeps the open field on a failed reread and never restores a refused label after sign-out', async () => {
    const client = qc();
    const { rerender } = render(view(client));
    await screen.findByTestId('theme-editor-preview');
    fireEvent.click(button('Name'));
    enter(en['lookEditor.field.name.en'], 'Fictional learner');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Name — Needs attention' })).toBeTruthy(), { timeout: 2200 });
    expect(sessionStorage.getItem(`cc-look.fictional-teacher.teacher.build.${id}`) ?? '').not.toContain('Fictional learner');
    offline = true;
    rerender(view(client, 2));
    await screen.findByRole('button', { name: en['themeDesign.tryAgain'] });
    expect((screen.getByLabelText(en['lookEditor.field.name.en']) as HTMLInputElement).value).toBe('Fictional learner');
    expect(screen.getByTestId('theme-editor-preview')).toBeTruthy();
    offline = false;
    fireEvent.click(button(en['themeDesign.tryAgain']));
    enter(en['lookEditor.field.name.tr'], 'Kâğıt Ay');
    await savedField('name.tr', 'Kâğıt Ay');
    expect(saved.look.name.en).toBe(look.name.en);
    sessionStorage.setItem('cc-look.other', 'draft');
    ownLookTab('fictional-admin');
    expect(sessionStorage.getItem('cc-look.other')).toBeNull();
    sessionStorage.setItem('cc-look.leftover', 'draft');
    act(() => resetSignedOut(client));
    expect(Object.keys(sessionStorage).filter((key) => key.startsWith('cc-look.'))).toEqual([]);
  });

  it('3,5,8: undo and redo keep the valid edit without bringing back a refused name', async () => {
    await mount();
    fireEvent.click(button('Name'));
    enter(en['lookEditor.field.name.en'], 'Fictional learner');
    await screen.findByRole('button', { name: 'Name — Needs attention' });
    enter(en['lookEditor.field.name.tr'], 'Kâğıt Ay');
    await savedField('name.tr', 'Kâğıt Ay');
    fireEvent.click(button(en['lookEditor.undo']));
    await savedField('name.tr', look.name.tr);
    expect((screen.getByLabelText(en['lookEditor.field.name.en']) as HTMLInputElement).value).toBe(look.name.en);
    fireEvent.click(button(en['lookEditor.redo']));
    await savedField('name.tr', 'Kâğıt Ay');
    expect((screen.getByLabelText(en['lookEditor.field.name.en']) as HTMLInputElement).value).toBe(look.name.en);
  });

  it('3,5: reapplies the valid edit against a newer version while keeping the unfinished field', async () => {
    const first = await mount();
    fireEvent.click(button('Name'));
    enter(en['lookEditor.field.name.en'], '');
    enter(en['lookEditor.field.name.tr'], 'Kâğıt Ay');
    first.unmount();
    const other = { ...look, description: { ...look.description, en: 'Saved in the other tab' } };
    saved = { ...initial, version: 2, look: other };
    await mount();
    fireEvent.click(button(en['lookEditor.reapply']));
    await savedField('name.tr', 'Kâğıt Ay');
    expect(saved.look.description?.en).toBe('Saved in the other tab');
    expect(saved.look.name.en).toBe(look.name.en);
    fireEvent.click(button('Name — Needs attention'));
    expect((screen.getByLabelText(en['lookEditor.field.name.en']) as HTMLInputElement).value).toBe('');
  });

  it('3,5,10: applies a proposal against the saved look without erasing an unfinished field', async () => {
    const ordinary = request.getMockImplementation()!;
    const proposed = setAtPath(look, 'typography.body', look.typography.body === 'book' ? 'rounded' : 'book');
    request.mockImplementation(async (endpoint, input) => {
      if (endpoint === D.teacherLatestWords) return { id: job };
      if (endpoint === D.teacherWordsResult) return { id: job, state: saved.version === 1 ? 'ready' : 'started',
        target: { id, kind: 'build', version: 1 }, look: proposed, changed: ['typography.body'], keptPins: [] };
      if (endpoint === D.teacherAcceptWords) {
        saved = { ...saved, version: saved.version + 1, look: proposed };
        return saved;
      }
      return ordinary(endpoint, input);
    });
    await mount();
    fireEvent.click(button('Name'));
    enter(en['lookEditor.field.name.en'], '');
    fireEvent.click(await screen.findByRole('button', { name: en['lookEditor.useProposal'] }));
    await savedField('typography.body', proposed.typography.body);
    await waitFor(() => expect(document.activeElement?.tagName).toBe('SUMMARY'));
    expect(screen.getByRole('button', { name: 'Name — Needs attention' })).toBeTruthy();
    expect((screen.getByLabelText(en['lookEditor.field.name.en']) as HTMLInputElement).value).toBe('');
  });

  it('13,17: returns to the exact light palette after autosave and reload without routine live announcements', async () => {
    const first = await mount();
    enter(en['lookEditor.field.scheme'], 'dark');
    await savedField('scheme', 'dark');
    const meaningful = screen.getByTestId('theme-look-editor').querySelector('p.cc-visually-hidden[role=status]');
    expect(meaningful?.textContent).toBe('');
    first.unmount();
    await mount();
    enter(en['lookEditor.field.scheme'], 'light');
    await savedField('colors', look.colors);
    expect(saved.look.scheme ?? 'light').toBe('light');
  });

  it.each([true, false])('1: pictures finish during editing; closing or reopening does not submit (teacher=%s)', async (teacher) => {
    const save = vi.fn(async () => true);
    const data: PictureStepsData = { id, working: 1, version: 1, maker: 'fake', scheme: 'light',
      review: 'making', ready: 1, total: 2, left: { today: 10, month: 10, build: 10 },
      pictures: [{ id: 'mascot.idle', choice: 'own', sha: 'a'.repeat(64), state: 'ready', attempts: 1, failure: null },
        { id: 'pattern', choice: 'own', sha: 'b'.repeat(64), state: 'ready', attempts: 1, failure: null }] };
    const steps = (editorOpen: boolean, lookPending: boolean, working: number, lookNeedsSave = false, picturesOff = false) => <I18nProvider locale="en">
      <PictureSteps data={{ ...data, working, lookNeedsSave, picturesOff, version: working ? 1 : 2 }} editorOpen={editorOpen} lookPending={lookPending}
        teacher={teacher} pictureUrl={() => ''} queue={vi.fn()} save={save} refresh={vi.fn()} />
    </I18nProvider>;
    const first = render(steps(true, true, 1));
    first.rerender(steps(true, true, 0));
    expect(screen.getByText(en['themeDesign.fixLookFirst'])).toBeTruthy();
    expect(screen.queryByText(en['themeDesign.saveWordsFirst'])).toBeNull();
    first.rerender(steps(true, false, 0));
    await screen.findByText(en['themeDesign.manualAfterLook']);
    expect(save).not.toHaveBeenCalled();
    first.rerender(steps(false, false, 0));
    expect(save).not.toHaveBeenCalled();
    first.unmount();
    render(steps(false, false, 0));
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(button(teacher ? en['themeDesign.send'] : en['themes.import.saveDraft']));
    expect(save).toHaveBeenCalledExactlyOnceWith(2);
    cleanup();
    save.mockClear();
    sessionStorage.clear();
    render(steps(false, false, 0, true));
    expect(screen.getByText(en['themeDesign.manualAfterChange'])).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(button(teacher ? en['themeDesign.send'] : en['themes.import.saveDraft']));
    expect(save).toHaveBeenCalledExactlyOnceWith(2);
    cleanup();
    if (teacher) {
      render(steps(false, false, 1, false, true));
      expect(screen.getByText(en['themeDesign.pictureWork'])).toBeTruthy();
      expect(screen.queryByText(en['themeDesign.manualAfterLook'])).toBeNull();
      expect(screen.queryByText(en['themeDesign.teacherAutoSend'])).toBeNull();
    }
  });
});

it('THM-15: trailing spaces and line breaks leave saved actions enabled, a real edit disables them at once', async () => {
  const Work = () => {
    const [pending, setPending] = useState(false);
    return <><EditLook role="teacher" kind="build" id={id} startOpen onPending={setPending} />
      <button disabled={pending}>Send</button><button disabled={pending}>Make pictures</button></>;
  };
  render(<QueryClientProvider client={qc()}><I18nProvider locale="en"><Work /></I18nProvider></QueryClientProvider>);
  await screen.findByTestId('theme-editor-preview');
  fireEvent.click(button('Name'));
  const actionNames = [en['lookEditor.close'], 'Send', 'Make pictures'];
  enter(en['lookEditor.field.description.en'], 'Paper stars');
  for (const action of actionNames) expect(button(action).matches(':disabled')).toBe(true);
  await savedField('description.en', 'Paper stars');
  for (const value of ['Paper stars ', 'Paper stars\n']) {
    enter(en['lookEditor.field.description.en'], value);
    expect(screen.getByTestId('theme-look-status').textContent).toBe(en['common.saved']);
    for (const action of actionNames) expect(button(action).matches(':disabled')).toBe(false);
  }
});

it.each([' ', '\n'])('THM-15: no false conflict on submission with trailing whitespace %j', async (tail) => {
  const client = qc();
  const first = render(view(client));
  await screen.findByTestId('theme-editor-preview');
  fireEvent.click(button('Name'));
  enter(en['lookEditor.field.description.en'], 'Paper stars' + tail);
  await savedField('description.en', 'Paper stars');
  await waitFor(() => expect(screen.getByTestId('theme-look-status').textContent).toBe(en['common.saved']));
  saved = { ...saved, editable: false, version: saved.version + 1 };
  first.rerender(view(client, 2));
  await screen.findByText(en['lookEditor.readOnly']);
  expect(screen.queryByText(en['lookEditor.conflict'])).toBeNull();
});

it.each([' ', '\n'])('THM-15: no false conflict when a sent look is opened again with trailing whitespace %j', async (tail) => {
  const first = await mount();
  fireEvent.click(button('Name'));
  enter(en['lookEditor.field.description.en'], 'Paper stars' + tail);
  await savedField('description.en', 'Paper stars');
  await waitFor(() => expect(screen.getByTestId('theme-look-status').textContent).toBe(en['common.saved']));
  first.unmount();
  saved = { ...saved, editable: false, version: saved.version + 1 };
  await mount();
  await screen.findByText(en['lookEditor.readOnly']);
  expect(screen.queryByText(en['lookEditor.conflict'])).toBeNull();
});

it('THM-15: a cleared optional field survives storage beside an unfinished edit', () => {
  const base = { look: setAtPath(look, 'description', { en: 'Paper stars', tr: 'Kâğıt yıldızlar' }), pins: [] };
  const draft = { ...base, look: setAtPath(setAtPath(base.look, 'description', undefined), 'name.en', '') };
  keepDraft('cc-look.optional', { version: 1, base, draft, committed: base });
  const recovered = readDraft('cc-look.optional');
  expect(recovered?.draft.look.name.en).toBe('');
  expect(recovered?.draft.look.description).toBeUndefined();
});

const releaseAction = () => screen.queryByRole('button', { name: /change and try again$/u });

it.each([
  { pins: ['colors.text'] },
  { pins: ['colors.bg', 'colors.text'] },
  { pins: ['colors.bg', 'colors.surface', 'colors.text'] },
])('THM-15: one press releases the blocking colours and Undo restores them ($pins)', async ({ pins }) => {
  const startingPins = [...pins, 'typography.body'];
  saved = { ...saved, pins: startingPins };
  await mount();
  enter(en['lookEditor.field.scheme'], 'dark');
  const release = releaseAction();
  expect(release).not.toBeNull();
  expect(saved.look.scheme ?? 'light').toBe('light');
  const firstNeeded = pins.includes('colors.bg') ? en['lookEditor.color.bg'] : en['lookEditor.color.text'];
  expect(screen.getByText((line) => line.startsWith('To switch to a dark page') && line.includes(firstNeeded))).toBeTruthy();
  fireEvent.click(release!);
  await savedField('scheme', 'dark');
  expect(releaseAction()).toBeNull();
  expect(saved.pins).toContain('typography.body');
  fireEvent.click(button(en['lookEditor.undo']));
  await savedField('scheme', look.scheme);
  expect(saved.pins).toEqual(startingPins);
  expect(saved.look.colors).toEqual(look.colors);
});

it('THM-15: a blocked scheme notice is dismissed on a group change, value change or Undo', async () => {
  saved = { ...saved, pins: ['colors.text'] };
  await mount();
  enter(en['lookEditor.field.scheme'], 'dark');
  expect(releaseAction()).not.toBeNull();
  fireEvent.click(button(en['lookEditor.group.letters']));
  fireEvent.click(button(en['lookEditor.group.colors']));
  expect(releaseAction()).toBeNull();
  enter(en['lookEditor.field.scheme'], 'dark');
  expect(releaseAction()).not.toBeNull();
  enter(en['lookEditor.color.deco-1'], '#2aa36b');
  await savedField('colors.deco-1', '#2aa36b');
  expect(releaseAction()).toBeNull();
  enter(en['lookEditor.field.scheme'], 'dark');
  expect(releaseAction()).not.toBeNull();
  fireEvent.click(button(en['lookEditor.undo']));
  expect(releaseAction()).toBeNull();
});

it('THM-15: a blocked scheme notice stays when an earlier change finishes saving, and never comes back after a change', async () => {
  saved = { ...saved, pins: ['colors.text'] };
  await mount();
  enter(en['lookEditor.color.deco-1'], '#2aa36b');
  enter(en['lookEditor.field.scheme'], 'dark');
  expect(releaseAction()).not.toBeNull();
  await savedField('colors.deco-1', '#2aa36b');
  await waitFor(() => expect(screen.getByTestId('theme-look-status').textContent).toBe(en['common.saved']));
  expect(releaseAction()).not.toBeNull();
  enter(en['lookEditor.color.deco-1'], '#2a9f68');
  expect(releaseAction()).toBeNull();
  fireEvent.click(button(en['lookEditor.undo']));
  expect(releaseAction()).toBeNull();
});

it('7,20: the native picker keeps alpha on preview and commit, and blur ends a drag', () => {
  const onLive = vi.fn(), onPick = vi.fn(), onCancelPick = vi.fn();
  render(<ColorField label="Overlay" opaque={false} value="#1824408c" fallback="#1824408c" onPick={onPick}
    onLive={onLive} onCancelPick={onCancelPick} onText={vi.fn()} />);
  const swatch = screen.getByLabelText('Pick: Overlay') as HTMLInputElement;
  const caption = screen.getByText('Overlay', { exact: true }) as HTMLLabelElement;
  expect(caption.control).toBe(screen.getByRole('textbox', { name: 'Overlay' }));
  expect(screen.queryByText('Pick: Overlay', { exact: true })).toBeNull();
  fireEvent.input(swatch, { target: { value: '#3b4266' } });
  expect(onLive).toHaveBeenCalledWith('#3b42668c');
  fireEvent.blur(swatch);
  expect(onCancelPick).toHaveBeenCalledOnce();
  expect(swatch.value).toBe('#182440');
  fireEvent.change(swatch, { target: { value: '#3b4266' } });
  expect(onPick).toHaveBeenCalledWith('#3b42668c');
});

it('9,10,14,16,21,22: edits nested values with focus, picture-slot identity and real picture colour controls', async () => {
  const { container } = await mount();
  fireEvent.click(button('Boxes'));
  const controls = advanced();
  fireEvent.change(controls.getByLabelText(en['lookEditor.field.amp']), { target: { value: '5' } });
  await savedField('outline.amp', 5);
  expect(saved.pins).toEqual(['outline.amp']);
  const release = screen.getAllByRole('button', { name: /Let this change:/u })[0]!;
  release.focus();
  fireEvent.click(release);
  await waitFor(() => expect(document.activeElement?.tagName).not.toBe('BODY'));

  fireEvent.click(button('Movement'));
  expect(screen.queryByText('Celebration palette')).toBeNull();
  const sprites = editorFloatPictures(look, { bandColor: null, pictures: [
    { id: 'ambient.sprites.0', choice: 'none', sha: null },
    { id: 'ambient.sprites.1', choice: 'own', sha: 'a'.repeat(64) },
  ] }, 'teacher', id);
  expect(sprites).toHaveLength(3);
  expect(sprites[0]).toBeUndefined();
  expect(sprites[1]).toContain('ambient.sprites.1');

  const sample = container.querySelector<HTMLDetailsElement>('.cc-look-sample')!;
  vi.spyOn(sample, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 150));
  const movement = screen.getByRole('button', { name: 'Movement' });
  vi.spyOn(movement, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 60, 150, 44));
  movement.focus();
  await waitFor(() => expect(sample.open).toBe(false));

  cleanup();
  const set = vi.fn();
  render(<LookField path="artPalette" look={setAtPath(look, 'artPalette', Array(5).fill('#332233'))}
    defaults={look} set={set} pins={[]} release={vi.fn()} issue={() => null} />);
  expect(screen.getByText(en['lookEditor.artPaletteHint'])).toBeTruthy();
  const picker = document.querySelector('input[type=color]')!;
  fireEvent.change(picker, { target: { value: '#eeccee' } });
  expect(set.mock.calls[0]?.[0]).toBe('artPalette');
  expect(set.mock.calls[0]?.[1]?.[0]).toBe('#eeccee');
});

it.each([['en', en], ['tr', tr]] as const)('THM-15: visible action text starts the accessible name in %s', (locale, words) => {
  render(<I18nProvider locale={locale}><LookField path="artPalette"
    look={setAtPath(look, 'artPalette', Array(6).fill('#332233'))} defaults={look}
    set={vi.fn()} pins={['artPalette']} release={vi.fn()} issue={() => null} /></I18nProvider>);
  for (const [visible, accessible] of [
    [words['lookEditor.release'], words['lookEditor.releaseLabel'].replace('{label}', words['lookEditor.field.artPalette'])],
    [words['lookEditor.moveUp'], words['lookEditor.moveUpNumber'].replace('{number}', '2')],
    [words['lookEditor.remove'], words['lookEditor.removeNumber'].replace('{number}', '2')],
  ] as const) {
    expect(accessible.startsWith(visible)).toBe(true);
    expect(button(accessible).textContent).toBe(visible);
  }
});

it('18,19,25: dismisses a proposal across reload and words use the chat gate, not the pictures gate', async () => {
  request.mockImplementation(async (endpoint) => {
    if (endpoint === D.teacherDesignAvailability) return { open: false, reason: 'teacherPicturesOff', wordsOpen: true, messagesLeft: 3 };
    if (endpoint === D.teacherLatestWords) return { id: job };
    if (endpoint === D.teacherWordsResult) return { id: job, state: 'ready', target: { id, kind: 'build', version: 1 },
      look, changed: ['outline.border.weight'], keptPins: [] };
    if (endpoint === D.teacherWords) throw new ApiError(400, 'VALIDATION', 'Refused', { reason: 'NAME_IN_PROMPT', field: 'description' });
    throw new Error('unexpected request');
  });
  const panel = () => <QueryClientProvider client={qc()}><I18nProvider locale="en">
    <WordsPanel target={{ id, role: 'teacher', kind: 'build' }} saved={initial} disabled={false} accept={vi.fn()}
      onPreview={vi.fn()} onName={vi.fn()} onLag={vi.fn()} proposal={null} />
  </I18nProvider></QueryClientProvider>;
  const first = render(panel());
  await screen.findByText(/Box frame.*Thickness/u);
  fireEvent.click(button(en['lookEditor.leaveProposal']));
  expect(document.activeElement?.tagName).toBe('SUMMARY');
  first.unmount();
  render(panel());
  await screen.findByText(/Messages left today: 3/u);
  const words = screen.getByText(en['lookEditor.words']).closest('details')!;
  expect(words.open).toBe(false);
  words.open = true;
  enter(en['lookEditor.wordsLabel'], 'Fictional learner');
  fireEvent.click(button(en['lookEditor.ask']));
  await screen.findByText(en['lookEditor.wordsNoNames']);
  expect(words.open).toBe(true);
});

it('23: only the guided Send is offered on a returned build with finished pictures', () => {
  const build: Pick<TeacherBuild, 'review' | 'pictures' | 'look' | 'working'> = {
    review: { state: 'returned', note: 'Please make it calmer.' },
    pictures: [{ id: 'mascot.idle', choice: 'own', sha: 'a'.repeat(64), state: 'ready', attempts: 1, failure: null, note: '' }],
    look: { scheme: 'light' } as TeacherBuild['look'],
    working: 0,
  };
  expect(separateSendButton(build)).toBe(false);
  expect(separateSendButton({ ...build, pictures: [] })).toBe(true);
  const partial: typeof build = { ...build, review: { state: 'making' }, pictures: [
    ...build.pictures, { id: 'pattern', choice: 'base', sha: null, state: 'empty', attempts: 0, failure: null, note: '' },
  ] };
  expect(separateSendButton(partial)).toBe(false);
  expect(separateSendButton(partial, true)).toBe(true);
  expect(teacherSendCopy(partial)).toEqual({ action: 'themeDesign.send', missing: 'themeDesign.missingPicturesWithMascot' });
  expect(teacherSendCopy({ ...partial, pictures: [] })).toEqual({ action: 'themeDesign.send', missing: 'themeDesign.missingPicturesFromBase' });
  expect(teacherSendCopy(build).action).toBe('lookEditor.sendVersion');
});

it('THM-15: the look editor measures available room below the classroom warning', async () => {
  const banner = document.createElement('div');
  banner.className = 'cc-display-banner';
  document.body.append(banner);
  vi.spyOn(banner, 'getBoundingClientRect').mockReturnValue({ height: 123 } as DOMRect);
  try {
    await mount();
    const layout = screen.getByTestId('theme-editor-preview').closest<HTMLElement>('.cc-look-layout');
    expect(layout?.style.getPropertyValue('--cc-look-banner')).toBe('123px');
  } finally { banner.remove(); }
});

it.each([
  ['base', null, 'empty', 'themeDesign.usingBaseMascot', 'themeDesign.noRestingMascot'],
  ['none', 'a'.repeat(64), 'ready', 'themeDesign.noRestingMascot', 'themeDesign.usingBaseMascot'],
] as const)('THM-15: the pictures-off step directs the teacher to Send and describes the mascot choice (%s)', (choice, sha, state, shown, hidden) => {
  const data: PictureStepsData = { id, version: 1, working: 0, maker: null, scheme: 'light',
    picturesOff: true, review: 'making', ready: 0, total: 1, left: { today: 10, month: 10, build: 10 },
    pictures: [{ id: 'mascot.idle', choice, sha, state, attempts: sha ? 1 : 0, failure: null },
      { id: 'pattern', choice: 'base', sha: null, state: 'empty', attempts: 0, failure: null }] };
  const save = vi.fn(async () => true);
  render(<I18nProvider locale="en"><PictureSteps teacher data={data} pictureUrl={() => '/fictional.png'}
    queue={vi.fn()} save={save} refresh={vi.fn()} manualSend={<button>Send this theme</button>} /></I18nProvider>);
  const heading = screen.getByRole('heading', { name: en['themeDesign.stepSend'] });
  expect(document.activeElement).toBe(heading);
  expect(heading.compareDocumentPosition(button('Send this theme')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText((line) => line.startsWith(en[shown]))).toBeTruthy();
  expect(screen.queryByText((line) => line.startsWith(en[hidden]))).toBeNull();
  expect(screen.queryByRole('img')).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

it('11: returned-theme copy points to changing the look in both languages', () => {
  expect(en['themeDesign.canChange']).toMatch(/Change the look/u);
  expect(tr['themeDesign.canChange']).toMatch(/Görünümü/u);
});

it('THM-15: signing in leaves nothing in the tab; the account is named with the first thing kept', () => {
  clearLookTab();
  sessionStorage.clear();
  ownLookTab('fictional-teacher');
  const generation = lookTabGeneration();
  ownLookTab('fictional-teacher'); // The account is asked for again and again: an open editor goes on.
  expect(lookTabGeneration()).toBe(generation);
  expect(sessionStorage.length).toBe(0);
  writeLookTab('manual.teacher.fictional', '1');
  expect(readLookTab('account')).toBe('fictional-teacher');
  ownLookTab('fictional-teacher');
  expect(readLookTab('manual.teacher.fictional')).toBe('1');
  ownLookTab('fictional-admin');
  expect(sessionStorage.length).toBe(0);
  sessionStorage.setItem('cc-look.leftover', 'draft');
  clearLookTab();
  ownLookTab('fictional-teacher');
  expect(sessionStorage.length).toBe(0);
});
