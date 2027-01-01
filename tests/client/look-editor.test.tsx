// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../src/shared/i18n/areas/staff.ts';
import { lookSettings, LOOK_PATHS } from '../../src/shared/themePackage/customLook.ts';
import { Sounds, StoredThemePackage, ThemePackage } from '../../src/shared/themePackage/schema.ts';
import { packageColors } from '../../src/shared/themePackage/art.ts';
import { PackageDto } from '../../src/shared/contracts/themes.ts';
import { teacherBuildLook, teacherEditBuildLook } from '../../src/shared/contracts/themeLooks.ts';
import { definitionFromPackage } from '../../src/client/themes/custom.tsx';
import { getCustomTheme } from '../../src/client/themes/registry.ts';
import { en, tr } from '../messages.ts';
import { editColor } from '../../src/client/modules/themeDesign/editor/editColor.ts';
import { BoxControls, SoundControls } from '../../src/client/modules/themeDesign/editor/SoundAndMotion.tsx';
import { validateThemePackage } from '../../src/shared/themePackage/validate.ts';
import { makeSoundPack, muteCues, soundPackProblems } from '../../src/shared/themePackage/sound.ts';
import { ColorField } from '../../src/client/modules/themeDesign/editor/ColorField.tsx';
import { editOf, keepDraft, readDraft, reapply, setAtPath, type SavedLook } from '../../src/client/modules/themeDesign/editor/draft.ts';
import { useLookDraft, type Target } from '../../src/client/modules/themeDesign/editor/useLookDraft.ts';
import { StartChoices } from '../../src/client/modules/themeDesign/StartChoices.tsx';
import { ME_KEY } from '../../src/client/lib/session.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import LookEditor from '../../src/client/modules/themeDesign/editor/LookEditor.tsx';
import { WordsPanel } from '../../src/client/modules/themeDesign/editor/WordsPanel.tsx';
import * as D from '../../src/shared/contracts/themeDesigns.ts';

const example = (key: string) => ThemePackage.parse(JSON.parse(readFileSync(`docs/examples/${key}.theme.json`, 'utf8')));
const pkg = example('harbour');
const look = lookSettings(pkg);
const initial: SavedLook = { id: 'f9cf2f6c-b85d-4f6b-8d47-e18f5ddd98df', editable: true, version: 1, look,
  pins: [], locked: [], original: null, previous: null, stalePictures: [], darkSwitchCancelsTexture: false };
const target: Target = { role: 'teacher', kind: 'build', id: initial.id };
const fetch = vi.hoisted(() => vi.fn());
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/client/lib/api.ts')>(), call: fetch,
}));
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  fetch.mockReset();
  vi.restoreAllMocks();
});

function mountEditor(saved = initial, locale: 'en' | 'tr' = 'en') {
  const qc = new QueryClient();
  qc.setQueryData(ME_KEY, { id: 'fictional-teacher', role: 'teacher', classroomMode: false });
  fetch.mockImplementation(async (endpoint, input) => {
    if (endpoint === teacherBuildLook) return saved;
    if (endpoint === D.teacherDesignAvailability) return { open: false, reason: 'noChat' };
    if (endpoint === D.teacherLatestWords) return { id: null };
    if (endpoint === teacherEditBuildLook) return { ...saved, ...input.edit, version: saved.version + 1 };
    throw new Error('unexpected request');
  });
  return render(<QueryClientProvider client={qc}><I18nProvider locale={locale}><LookEditor {...target} /></I18nProvider></QueryClientProvider>);
}

describe('THM-15: editor working copy', () => {
  it.each(['harbour', 'deepsea', 'football'])('fits gentle single-colour edits without repainting the %s palette', (key) => {
    const source = example(key);
    const original = packageColors(source);
    for (const [token, value] of [['bg', '#cfe8ff'], ['surface', '#fff1f6'], ['text', '#3a1d5c'], ['deco-1', '#2aa36b']] as const) {
      const result = editColor(source, [], token, value);
      expect(result.witness).not.toBeNull();
      const expected = { ...original, [token]: value };
      if (token === 'surface') {
        if (original['surface-2'] === original.surface) expected['surface-2'] = value;
        if (original['scene-scrim'] === original.surface) expected['scene-scrim'] = value;
      }
      expect(packageColors(result.witness!)).toEqual(expected);
      expect(result.witness?.avatar).toEqual(source.avatar);
      expect(validateThemePackage({ ...source, ...result.witness }).report.ok).toBe(true);
    }
  });

  it('fits a navy page by changing unpinned neighbours; the drag back returns the exact original palette', () => {
    const source = example('deepsea');
    const moved = editColor(source, ['colors.deco-1'], 'bg', '#14213d', true);
    expect(moved.witness?.colors).toMatchObject({ bg: '#14213d', 'deco-1': source.colors['deco-1'] });
    expect(moved.witness?.colors.text).not.toBe(source.colors.text);
    expect(editColor(source, ['colors.deco-1'], 'bg', source.colors.bg, true).witness?.colors).toBe(source.colors);
    const renamed = editColor(source, [], 'accent', '#c02a5a');
    expect(renamed.witness?.colors['accent-strong']).not.toBe(source.colors['accent-strong']);
    expect(renamed.witness?.colors['accent-soft']).not.toBe(source.colors['accent-soft']);
    expect(renamed.witness?.colors['avatar-skin-3']).toBe(source.colors['avatar-skin-3']);
  });

  it('previews drag samples from the original palette without saving intermediate colours', async () => {
    mountEditor();
    const preview = await screen.findByTestId('theme-editor-preview');
    const previewKey = preview.getAttribute('data-theme')!;
    const starting = getCustomTheme(previewKey)!.colors;
    const swatch = screen.getByLabelText('Pick: Page background');
    fireEvent.input(swatch, { target: { value: '#14213d' } });
    await waitFor(() => expect(getCustomTheme(previewKey)?.colors.bg).toBe('#14213d'));
    expect(getCustomTheme(previewKey)?.colors.text).not.toBe(starting.text);
    fireEvent.input(swatch, { target: { value: starting.bg } });
    await waitFor(() => expect(getCustomTheme(previewKey)?.colors).toEqual(starting));
    fireEvent.change(swatch, { target: { value: starting.bg } });
    expect(fetch.mock.calls.some(([ep]) => ep === teacherEditBuildLook)).toBe(false);
    expect(screen.queryByText('Not saved yet.')).toBeNull();
  });

  it('renders every checked repair for a conflicting pin and applies the explicitly chosen palette', async () => {
    const pins = ['colors.bg'];
    mountEditor({ ...initial, pins });
    const field = await screen.findByRole('textbox', { name: 'Text' });
    fireEvent.change(field, { target: { value: look.colors.bg } });
    expect((field as HTMLInputElement).value).toBe(look.colors.bg);
    const result = editColor(look, pins, 'text', look.colors.bg);
    expect(result.witness).toBeNull();
    expect(result.alternatives.length).toBeGreaterThan(1);
    expect(fetch.mock.calls.some(([ep]) => ep === teacherEditBuildLook)).toBe(false);
    const offers = screen.getAllByRole('button', { name: /^Use .*#[0-9a-f]{6}/iu });
    expect(offers).toHaveLength(result.alternatives.length);
    for (const { witness } of result.alternatives) expect(validateThemePackage({ ...pkg, ...witness }).report.ok).toBe(true);
    fireEvent.click(offers.at(-1)!);
    await waitFor(() => expect(fetch.mock.calls.find(([ep]) => ep === teacherEditBuildLook)?.[1]).toMatchObject({
      edit: { look: result.alternatives.at(-1)?.witness, pins: ['colors.bg', 'colors.text'] },
    }));
  });

  it('coalesces fast name and colour typing, and starts a new undo step on another field or after a pause', () => {
    let now = 100;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { result } = renderHook(() => useLookDraft(target, initial, 'keep'));
    const type = (path: string, value: string) => {
      now += 20;
      const old = result.current.draft;
      act(() => result.current.change({ look: setAtPath(old.look, path, value), pins: [...new Set([...old.pins, path])] }, path));
    };
    for (const part of ['T', 'Te', 'Tel', 'Telescope']) type('name.en', part);
    const name = result.current.draft;
    for (const part of ['#', '#c', '#cf', '#cfe8ff']) type('colors.bg', part);
    const firstColor = result.current.draft;
    now += 1000;
    type('colors.bg', '#ffe08a');
    act(() => result.current.undo());
    expect(result.current.draft).toEqual(firstColor);
    act(() => result.current.undo());
    expect(result.current.draft).toEqual(name);
    act(() => result.current.undo());
    expect(result.current.draft.look).toEqual(look);
    expect(result.current.canUndo).toBe(false);
  });

  it.each([['en', en], ['tr', tr]] as const)('D-372: Boxes never exposes a raw borrowing field (%s)', (locale, words) => {
    const copy = { ...look, shape: { ...look.shape, borrowCorners: true as const } };
    const fields = { look: copy, defaults: copy, pins: [], set: vi.fn(), release: vi.fn(), issue: () => null };
    const { container, rerender } = render(<I18nProvider locale={locale}><BoxControls {...fields} /></I18nProvider>);
    const check = () => {
      const extra = screen.getByText(words['lookEditor.all'], { exact: true }).closest('details')!;
      extra.open = true;
      expect(extra.querySelector('input[type="number"]')).not.toBeNull();
      expect(extra.querySelector('input[type="text"]')).toBeNull();
      expect(container.querySelector('[data-look-path="shape.borrowCorners"]')).toBeNull();
    };
    check();
    rerender(<I18nProvider locale={locale}><BoxControls {...fields} look={look} /></I18nProvider>);
    check();
  });

  it('puts qualitative sliders and a sample button first and leaves numeric input under All settings', () => {
    const set = vi.fn();
    const fields = { look, defaults: look, pins: [], set, release: vi.fn(), issue: () => null };
    const { container, rerender } = render(<SoundControls {...fields} />);
    for (const label of ['Pitch', 'Speed', 'Loudness']) {
      expect(screen.getByRole('slider', { name: label }).getAttribute('aria-valuetext')).toMatch(/^[a-z]+$/iu);
    }
    expect(screen.getByRole('button', { name: 'Listen to a sample' })).toBeTruthy();
    fireEvent.change(screen.getByRole('slider', { name: 'Pitch' }), { target: { value: '650' } });
    expect(set).toHaveBeenCalledWith('sounds.root', 650, 'sounds.root');
    expect(screen.getByRole('slider', { name: 'Pitch' }).getAttribute('max')).toBe('660');
    expect(screen.getByRole('slider', { name: 'Loudness' }).getAttribute('max')).toBe('0.14');
    expect(screen.getByRole('slider', { name: 'Speed' }).getAttribute('min')).toBe('0.85');
    const extra = screen.getByText('All settings', { exact: true }).closest('details')!;
    expect(extra.open).toBe(false);
    expect((within(extra).getByLabelText('Pitch (Hz)') as HTMLInputElement).type).toBe('number');
    rerender(<BoxControls {...fields} />);
    for (const label of ['Box corners', 'Border thickness']) {
      expect(screen.getByRole('slider', { name: label }).getAttribute('aria-valuetext')).toBeTruthy();
    }
    expect(container.querySelector('details input[type="number"]')).toBeTruthy();
  });

  it('explains an empty name and gives the exact accepted range for a pitch', async () => {
    mountEditor();
    await screen.findByTestId('theme-editor-preview');
    fireEvent.click(screen.getByRole('button', { name: 'Name' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name in English' }), { target: { value: '' } });
    expect(within(screen.getByRole('group', { name: 'Name' })).getByText('Enter a value for Name in English.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sounds' }));
    const advanced = screen.getByText('All settings', { exact: true }).closest('details')!;
    advanced.open = true;
    fireEvent.change(within(advanced).getByLabelText('Pitch (Hz)'), { target: { value: '1200' } });
    expect(within(advanced).getByText('Pitch (Hz) must be between 150 and 1000.')).toBeTruthy();
  });

  it('shows the actual package colour beside each numbered skin tone', async () => {
    const { container } = mountEditor();
    await screen.findByTestId('theme-editor-preview');
    const advanced = screen.getByText('All settings', { exact: true }).closest('details')!;
    advanced.open = true;
    fireEvent(advanced, new Event('toggle'));
    const people = (await screen.findByText('Avatars and achievements', { exact: true })).closest('details')!;
    people.open = true;
    fireEvent(people, new Event('toggle'));
    expect(await within(people).findByLabelText('Avatar skin tone 1', { exact: true })).toBeTruthy();
    const swatches = [...container.querySelectorAll<HTMLElement>('.cc-look-tone')];
    expect(swatches).toHaveLength(12);
    expect(swatches[0]?.style.backgroundColor).not.toBe(swatches[11]?.style.backgroundColor);
  });
  it('keeps direct pins and releases separately, and can reapply a draft without overwriting another tab', () => {
    const edited = { look: setAtPath(look, 'sounds.style', 'bells'), pins: ['sounds.style'] };
    const newer = { ...initial, version: 5, look: setAtPath(look, 'name.en', 'Paper Observatory'), pins: ['name.en'] };
    const pending = { base: initial, version: 1, draft: edited };
    expect(keepDraft('one-tab', pending)).toBe(true);
    expect(readDraft('another-tab')).toBeNull();
    const reapplied = reapply(readDraft('one-tab')!, newer);
    expect(reapplied.look.name.en).toBe('Paper Observatory');
    expect(reapplied.look.sounds?.style).toBe('bells');
    expect(editOf(newer, reapplied)).toMatchObject({ version: 5, edit: { pins: ['name.en', 'sounds.style'], releasePins: [] } });
    expect(editOf(newer, { ...reapplied, pins: ['sounds.style'] }).edit).toMatchObject({ releasePins: ['name.en'] });
  });

  it('persists the draft before any request and remembers multiple edits and their pins for undo and redo', async () => {
    const { result, unmount } = renderHook(() => useLookDraft(target, initial, 'keep'));
    const one = { look: { ...look, patternOpacity: 0.04 }, pins: ['patternOpacity'] };
    const two = { look: { ...one.look, scheme: 'dark' as const }, pins: [...one.pins, 'scheme'] };
    act(() => result.current.change(one));
    act(() => result.current.change(two));
    act(() => result.current.undo());
    expect(result.current.draft).toEqual(one);
    act(() => result.current.undo());
    expect(result.current.draft.look).toEqual(look);
    act(() => result.current.redo());
    expect(fetch).not.toHaveBeenCalled();
    expect(readDraft('keep')?.draft).toEqual(one);
    unmount();
    const restored = renderHook(() => useLookDraft(target, initial, 'keep'));
    expect(restored.result.current.draft).toEqual(one);
    fetch.mockResolvedValueOnce({ ...initial, ...one, version: 2 });
    await act(async () => restored.result.current.flush());
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ version: 1, edit: { pins: ['patternOpacity'] } });
    expect(readDraft('keep')).toBeNull();
  });

  it('shows the newer saved look first when recovering a stale draft; reapply is explicit', () => {
    keepDraft('keep', { base: initial, version: 1, draft: { look: { ...look, patternOpacity: 0.04 }, pins: ['patternOpacity'] } });
    const newer = { ...initial, version: 2, look: { ...look, name: { ...look.name, en: 'Paper Observatory' } } };
    const { result } = renderHook(() => useLookDraft(target, newer, 'keep'));
    expect(result.current.draft.look).toEqual(newer.look);
    expect(result.current.conflict).not.toBeNull();
    act(() => result.current.flush());
    expect(fetch).not.toHaveBeenCalled();
    act(() => result.current.clearConflict(true));
    expect(result.current.draft.look).toMatchObject({ name: { en: 'Paper Observatory' }, patternOpacity: 0.04 });
  });

  it('keeps a locally pending edit even if that version has become read-only while the page was closed', () => {
    const local = { look: { ...look, patternOpacity: 0.04 }, pins: ['patternOpacity'] };
    keepDraft('keep', { base: initial, version: initial.version, draft: local });
    const waiting = { ...initial, editable: false };
    const { result, rerender } = renderHook(({ editable }) => useLookDraft(target, editable ? initial : waiting, 'keep'), {
      initialProps: { editable: false },
    });
    expect(result.current.draft.look).toEqual(look);
    expect(result.current.conflict?.draft).toEqual(local);
    act(() => result.current.flush());
    expect(fetch).not.toHaveBeenCalled();
    rerender({ editable: true });
    act(() => result.current.clearConflict(true));
    expect(result.current.draft).toEqual(local);
  });

  it('previews swatch input separately from the native commit', () => {
    const live = vi.fn(), pick = vi.fn(), text = vi.fn();
    render(<ColorField label="Page" value="#334455" fallback="#334455" onText={text} onPick={pick} onLive={live} />);
    const swatch = screen.getByLabelText('Pick: Page');
    fireEvent.input(swatch, { target: { value: '#112233' } });
    expect(live).toHaveBeenCalledWith('#112233');
    expect(pick).not.toHaveBeenCalled();
    fireEvent.change(swatch, { target: { value: '#223344' } });
    expect(pick).toHaveBeenCalledWith('#223344');
    fireEvent.change(screen.getByRole('textbox', { name: 'Page' }), { target: { value: '#123' } });
    expect(text).toHaveBeenCalledWith('#123');
  });

  it('uses folded and unset design choices and never substitutes a refused colour without a click', () => {
    const onChange = vi.fn();
    const { container, rerender } = render(<StartChoices onChange={onChange} problem={null} />);
    expect(container.querySelector('details')?.open).toBe(false);
    expect((screen.getByLabelText('Instrument') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Corners') as HTMLSelectElement).value).toBe('');
    rerender(<StartChoices onChange={onChange} choices={{ mainColors: { text: '#ffffff' } }} problem={{
      details: { issues: [{ kind: 'contrast', tokens: ['text', 'bg'], minimum: 4.5 }],
        alternatives: [{ replacement: { text: '#112233' } }] },
    }} />);
    expect((screen.getByRole('textbox', { name: 'Text' }) as HTMLInputElement).value).toBe('#ffffff');
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Use Text #112233' }));
    expect(onChange).toHaveBeenCalledWith({ mainColors: { text: '#112233' } });
  });

  it('shows the same classroom preview and bilingual read-only controls after a successful authorized read', async () => {
    const qc = new QueryClient();
    qc.setQueryData(ME_KEY, { id: 'fictional-admin', role: 'admin', classroomMode: false });
    fetch.mockResolvedValue({ ...initial, editable: false });
    render(<QueryClientProvider client={qc}><I18nProvider locale="tr">
      <LookEditor {...target} role="admin" readOnlyReason="waiting" />
    </I18nProvider></QueryClientProvider>);
    expect(await screen.findByTestId('theme-editor-preview')).toBeTruthy();
    expect(screen.getByText('Bu sürüm incelendikten sonra görünümü yeniden değiştirebilirsiniz.')).toBeTruthy();
    const textColors = screen.getAllByRole('textbox', { name: 'Yazı rengi' });
    expect(textColors.length).toBeGreaterThan(0);
    for (const field of textColors) expect(field.matches(':disabled')).toBe(true);
    expect(fetch.mock.calls.some(([ep]) => ep === D.adminWords)).toBe(false);
  });

  it('requires explicit confirmation for a dark words proposal and refuses to apply a stale one', async () => {
    const jobId = '37d17105-d9d7-4655-ba64-7d09a84ba432';
    const proposed = { ...look, scheme: 'dark' as const };
    const ready = { state: 'ready', id: jobId, target: { kind: target.kind, id: target.id, version: initial.version },
      look: proposed, changed: ['scheme'], keptPins: ['sounds.style'], nameNotChanged: true };
    fetch.mockImplementation(async (endpoint) => {
      if (endpoint === D.teacherDesignAvailability) return { open: true, messagesLeft: 3 };
      if (endpoint === D.teacherLatestWords) return { id: jobId };
      if (endpoint === D.teacherWordsResult) return ready;
      if (endpoint === D.teacherAcceptWords) return { ...initial, look: proposed, version: initial.version + 1 };
      throw new Error('unexpected request');
    });
    const qc = new QueryClient();
    const onPreview = vi.fn(), onName = vi.fn();
    const accept = vi.fn((apply: () => Promise<SavedLook>) => { void apply(); });
    const view = (version: number) => <QueryClientProvider client={qc}><I18nProvider locale="en">
      <WordsPanel target={target} saved={{ ...initial, version, darkSwitchCancelsTexture: true }} disabled={false}
        accept={accept} proposal={null} onPreview={onPreview} onName={onName} onLag={vi.fn()} />
    </I18nProvider></QueryClientProvider>;
    const { rerender } = render(view(initial.version));
    await screen.findByRole('button', { name: 'Use it' });
    expect(screen.getByText(/Messages left today: 3/u)).toBeTruthy();
    expect(screen.getByPlaceholderText('Warmer colours, and Bells instead of Chimes')).toBeTruthy();
    expect(screen.getByText('Re-enter your request to try again with these settings open to change.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Allow these to change' }));
    expect(fetch.mock.calls.some(([ep]) => ep === D.teacherWords)).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Show after' }));
    expect(onPreview).toHaveBeenLastCalledWith(proposed);
    fireEvent.click(screen.getByRole('button', { name: 'Use it' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    expect(accept).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use it' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Use it' })));
    expect(fetch.mock.calls.filter(([ep]) => ep === D.teacherAcceptWords)).toEqual([[D.teacherAcceptWords, { id: jobId }]]);
    rerender(view(initial.version + 1));
    const stale = screen.getByRole('button', { name: 'Use it' });
    expect(stale.getAttribute('aria-disabled') === 'true' || stale.matches(':disabled')).toBe(true);
  });

  it('uses the Turkish instrument menu names in the words example', async () => {
    const qc = new QueryClient();
    fetch.mockImplementation(async (endpoint) => endpoint === D.teacherDesignAvailability ?
      { open: true, messagesLeft: 3 } : { id: null });
    render(<QueryClientProvider client={qc}><I18nProvider locale="tr">
      <WordsPanel target={target} saved={initial} disabled={false} accept={vi.fn()}
        proposal={null} onPreview={vi.fn()} onName={vi.fn()} onLag={vi.fn()} />
    </I18nProvider></QueryClientProvider>);
    expect(await screen.findByPlaceholderText('Daha sıcak renkler; Rüzgâr çanı yerine Çan')).toBeTruthy();
  });

  it('preserves untouched packages byte for byte and documents the strict old-package boundary', () => {
    const oldSounds = Sounds.unwrap().omit({ muted: true }).nullable();
    const beforeEditor = StoredThemePackage.extend({ sounds: oldSounds });
    const beforeFloats = beforeEditor.extend({ ambient: ThemePackage.shape.ambient.unwrap().pick({ behaviour: true }).optional() });
    expect(JSON.stringify(StoredThemePackage.parse(pkg))).toBe(JSON.stringify(beforeEditor.parse(pkg)));
    expect(JSON.stringify(PackageDto.parse(pkg))).toBe(JSON.stringify(pkg));
    const floats = { ...pkg, ambient: { density: 'few', moves: ['sway'] } };
    const muted = { ...floats, sounds: { ...pkg.sounds!, muted: ['lessonStart'] } };
    expect(beforeFloats.safeParse(floats).success).toBe(false);
    expect(beforeEditor.safeParse(floats).success).toBe(true);
    expect(beforeEditor.safeParse(muted).success).toBe(false);
    expect(definitionFromPackage(PackageDto.parse(muted), 'preview')?.sounds?.lessonStart).toEqual([]);
    const set = vi.fn();
    render(<SoundControls look={{ ...look, sounds: { ...look.sounds!, muted: ['lessonStart'] } }} defaults={look}
      set={set} pins={[]} release={vi.fn()} issue={() => null} />);
    fireEvent.click(screen.getByRole('checkbox', { name: en['sound.lessonStart'] }));
    expect(set).toHaveBeenCalledWith('sounds.muted', undefined);
  });

  it('renders muted sounds without relaxing the original sound limits', () => {
    const settings = pkg.sounds!;
    const pack = makeSoundPack(settings, settings.overrides);
    const playable = muteCues(pack, ['tap', 'lessonStart']);
    expect(playable.tap).toEqual([]);
    expect(playable.lessonStart).toEqual([]);
    expect(playable.lessonEnd).toBe(pack.lessonEnd);
    expect(soundPackProblems(pack)).toEqual([]);
    const bad = validateThemePackage({ ...pkg, sounds: { ...settings, muted: ['tap'], overrides: { tap: [] } } });
    expect(bad.pkg).toBeNull();
  });

  it('the joined validator keeps native ambient fields, drops old drawings, and knows the new celebration moves', () => {
    const ambient = { behaviour: 'rise', density: 'many', moves: ['automatic', 'spin'] } as const;
    for (const preset of ['doubleJump', 'dance', 'wiggle']) {
      const native = validateThemePackage({ ...pkg, ambient, motion: { ...pkg.motion, celebrate: { ...pkg.motion.celebrate, preset } } });
      expect(native.pkg?.ambient).toEqual(ambient);
      expect(native.pkg?.motion.celebrate.preset).toBe(preset);
      expect(native.report.warnings.some((issue) => issue.code === 'AMBIENT_DROPPED')).toBe(false);
    }
    const legacy = validateThemePackage({ ...pkg, version: 1, ambient: { preset: 'obsolete' } });
    expect(legacy.pkg?.ambient).toBeUndefined();
    expect(legacy.report.warnings.some((issue) => issue.code === 'AMBIENT_DROPPED')).toBe(true);
    expect(LOOK_PATHS).toEqual(expect.arrayContaining(['ambient.density', 'ambient.moves', 'motion.celebrate.preset', 'sounds.muted']));
  });
});
