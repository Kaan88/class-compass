// @vitest-environment jsdom
/** S61, THM-10: the admin builds pictures with a mocked contract, never a real provider. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Build from '../../src/shared/contracts/themeBuilds.ts';
import * as Th from '../../src/shared/contracts/themes.ts';
import type { Locale } from '../../src/shared/i18n/index.ts';
import { en, tr } from '../messages.ts';

const { api, uploadApi, navigate, route } = vi.hoisted(() => ({
  api: vi.fn(),
  uploadApi: vi.fn(),
  navigate: vi.fn(),
  route: { search: {} as { build?: string; draft?: string } },
}));
vi.mock('../../src/client/lib/api.ts', async (original) => ({
  ...(await original<typeof import('../../src/client/lib/api.ts')>()),
  call: api,
  upload: uploadApi,
}));
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useSearch: () => route.search,
  useNavigate: () => navigate,
}));

import { ApiError } from '../../src/client/lib/api.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import ThemeBuild from '../../src/client/routes/admin/ThemeBuild.tsx';
import { ThemesPage } from '../../src/client/routes/admin/Themes.tsx';
import { pictureVars } from '../../src/client/themes/css.ts';
import { definitionFromPackage, packageFromDefinition } from '../../src/client/themes/custom.tsx';
import { getCustomTheme } from '../../src/client/themes/registry.ts';
import { THEMES } from '../../src/client/themes/index.tsx';

const id = 'work-1';
const key = 'woodland-clearing';
const name = { en: 'Woodland Clearing', tr: 'Orman Açıklığı' };
const pkg = { ...packageFromDefinition(THEMES.deepsea, { key, copyOf: (l) => name[l] }), key };
const sha = 'a'.repeat(64);
const texts = { mascot: 'A red squirrel', scene: 'A woodland clearing', style: 'Watercolour' };
const picture = (id: string, extra: Partial<Build.BuildPicture> = {}): Build.BuildPicture => ({
  id, state: 'empty', choice: 'base', sha: null, origin: null, failure: null, note: '',
  prompt: Build.DERIVED_PICTURES.includes(id) ? null : `Exact provider prompt for ${id}\nNo lettering.`, attempts: 0, ...extra,
});
const work = (extra: Partial<Build.ThemeBuild> = {}): Build.ThemeBuild => ({
  id, key, name, ready: 0, total: Build.BUILD_PICTURES.length, working: 0, version: 1, savedRevision: null,
  createdAt: 0, updatedAt: 0, package: pkg, texts, pictures: Build.BUILD_PICTURES.map((id) => picture(id)), used: 0, limit: 60,
  left: { today: 20, month: 150, build: 60 }, bandColor: null, ...extra,
});
const warning = { code: 'SILENT' as const, path: '', message: '' };
const ok = { ok: true, key, errors: [], warnings: [warning], stats: { bytes: 100 } };
const draft: Th.CustomThemeSummary = {
  key, name, base: 'deepsea', status: 'draft', classCount: 0, board: false, warnings: 1, bytes: 100,
  createdAt: 0, updatedAt: 0, proposedBy: null, revision: 1, publishedRevision: null, bundle: true,
};
let build: Build.ThemeBuild;
let notReady: 'noConnection' | 'notReady' | 'notTested' | null;
const uses = (ep: unknown) => api.mock.calls.filter(([endpoint]) => endpoint === ep);
const saved = vi.fn();
const label = (k: keyof typeof en) => en[k];

beforeEach(() => {
  route.search = {};
  build = work();
  notReady = null;
  api.mockReset().mockImplementation(async (ep) => {
    if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
    if (ep === Build.getThemeBuild) return build;
    if (ep === Th.listCustomThemes) return { themes: [draft], limit: 30 };
    if (ep === Th.getCustomTheme) return { package: pkg, summary: draft, selectedRevision: 1, report: ok };
    throw new Error(`Unexpected endpoint: ${ep.method} ${ep.path}`);
  });
  uploadApi.mockReset();
  navigate.mockReset().mockImplementation(async ({ search }) => { route.search = search; });
  saved.mockReset();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const wrap = (view: React.ReactNode, locale: Locale) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <I18nProvider locale={locale}>{view}</I18nProvider>
  </QueryClientProvider>,
);
const detail = async (locale: Locale = 'en') => {
  wrap(<main><ThemeBuild id={id} onSaved={saved} /></main>, locale);
  await screen.findByRole('heading', { name: name[locale] });
  await waitFor(() => expect(uses(Build.listThemeBuilds)).toHaveLength(1));
};
const card = (title: string) => within(screen.getByRole('article', { name: title }));
const makeAll = () => screen.getByRole('button', { name: label('themes.build.makeAll') });
const click = (node: HTMLElement) => fireEvent.click(node);
const dialog = async () => within(await screen.findByRole('dialog'));
const acceptMake = async () => click((await dialog()).getByRole('button', { name: label('themes.build.make') }));

describe('Admin theme builds', () => {
  it.each([
    ['en', en, 'noConnection'], ['tr', tr, 'notReady'], ['tr', tr, 'notTested'],
  ] as const)('reports picture readiness and leaves editing open (%s, %s, %s)', async (locale, messages, reason) => {
    notReady = reason;
    await detail(locale);
    expect(await screen.findByText(messages[`themes.build.readiness.${reason}`])).toBeTruthy();
    expect(screen.getByRole('link', { name: messages['themes.build.readiness.link'] }).getAttribute('href')).toBe('/admin/ai-tools');
    expect(screen.getByRole('textbox', { name: messages['themes.build.mascot'] })).toBeTruthy();
    const make = screen.getByRole('button', { name: messages['themes.build.makeAll'] });
    expect(make.getAttribute('aria-disabled')).toBe('true');
    click(make);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(uses(Build.makeBuildPictures)).toHaveLength(0);
  });

  it('lists builds and starts one with a suggested, editable key without buying pictures', async () => {
    notReady = 'notTested';
    api.mockImplementation(async (ep) => ep === Build.listThemeBuilds ? { builds: [work({ ready: 7, total: 27 })], notReady } : build);
    wrap(<ThemeBuild id={undefined} onSaved={saved} />, 'en');
    expect(await screen.findByText('7 of 27 pictures ready')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Woodland Clearing' }).getAttribute('href')).toBe(Build.themeBuildPath(id));
    click(screen.getByRole('button', { name: label('themes.build.start') }));
    const fill = (name: keyof typeof en, value: string) => fireEvent.change(screen.getByLabelText(label(name)), { target: { value } });
    fill('themes.build.name.en', 'Woodland Clearing!');
    expect((screen.getByLabelText(label('themes.build.key')) as HTMLInputElement).value).toBe(key);
    fill('themes.build.key', 'woodland-test');
    fill('themes.build.name.tr', name.tr);
    fill('themes.build.mascot', texts.mascot);
    fill('themes.build.scene', texts.scene);
    fill('themes.build.style', texts.style);
    fireEvent.change(screen.getByLabelText(label('themes.build.base')), { target: { value: 'deepsea' } });
    expect(screen.getByText(label('themes.build.privacy'))).toBeTruthy();
    click(screen.getByRole('button', { name: label('themes.build.start') }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/admin/themes', search: { build: id } }));
    const [, input] = uses(Build.createThemeBuild)[0]!;
    expect(input.texts).toEqual(texts);
    expect(JSON.parse(input.source)).toMatchObject({
      key: 'woodland-test', name: { en: 'Woodland Clearing!', tr: name.tr },
      base: 'deepsea', colors: pkg.colors, outline: pkg.outline, sounds: pkg.sounds,
    });
    expect(uses(Build.makeBuildPictures)).toHaveLength(0);
  });

  it('uses a recolour JSON file to fill the package and the empty names', async () => {
    api.mockImplementation(async (ep) => ep === Build.listThemeBuilds ? { builds: [], notReady } : build);
    wrap(<ThemeBuild id={undefined} onSaved={saved} />, 'en');
    click(screen.getByRole('button', { name: label('themes.build.start') }));
    const imported = { ...pkg, colors: { ...pkg.colors, 'scene-scrim': pkg.colors.surface } };
    const file = new File([JSON.stringify(imported)], 'woodland.theme.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => JSON.stringify(imported) });
    fireEvent.change(screen.getByLabelText(label('themes.build.file')), { target: { files: [file] } });
    await waitFor(() => expect((screen.getByLabelText(label('themes.build.name.en')) as HTMLInputElement).value).toBe(name.en));
    expect((screen.getByLabelText(label('themes.build.base')) as HTMLSelectElement).value).toBe('deepsea');
    for (const [field, value] of Object.entries(texts)) {
      fireEvent.change(screen.getByLabelText(label(`themes.build.${field}` as keyof typeof en)), { target: { value } });
    }
    click(screen.getByRole('button', { name: label('themes.build.start') }));
    await waitFor(() => expect(uses(Build.createThemeBuild)).toHaveLength(1));
    expect(JSON.parse(uses(Build.createThemeBuild)[0]?.[1].source)).toMatchObject({ ...imported, name });
  });

  it('deletes a build only after confirmation', async () => {
    api.mockImplementation(async (ep) => {
      if (ep === Build.deleteThemeBuild) return { ok: true };
      return { builds: uses(Build.deleteThemeBuild).length ? [] : [build], notReady };
    });
    wrap(<ThemeBuild id={undefined} onSaved={saved} />, 'en');
    click(await screen.findByRole('button', { name: 'Delete Woodland Clearing' }));
    const modal = within(await screen.findByRole('alertdialog'));
    const erase = modal.getByRole('button', { name: en['themes.action.delete'] }) as HTMLButtonElement;
    expect(erase.disabled).toBe(true);
    expect(uses(Build.deleteThemeBuild)).toHaveLength(0);
    fireEvent.change(modal.getByRole('textbox'), { target: { value: key } });
    click(erase);
    expect(await screen.findByText(label('themes.build.empty'))).toBeTruthy();
    expect(uses(Build.deleteThemeBuild)[0]?.[1]).toEqual({ id });
  });

  it('confirms the exact number and excludes derived, working and already-made pictures', async () => {
    const paid = Build.BUILD_PICTURES.filter((id) => !id.startsWith('mascot.') && !Build.DERIVED_PICTURES.includes(id)).slice(0, 12);
    build = work({ pictures: Build.BUILD_PICTURES.map((id) => paid.includes(id) || id === 'scene.strip'
      ? picture(id) : id === 'celebration.sprites.2' ? picture(id, { state: 'queued' }) : picture(id, { state: 'ready', sha })) });
    api.mockImplementation(async (ep) => ep === Build.listThemeBuilds ? { builds: [build], notReady } : build);
    await detail();
    click(makeAll());
    expect((await dialog()).getByText('This makes 12 pictures. Your school pays the picture provider for each one.')).toBeTruthy();
    expect(uses(Build.makeBuildPictures)).toHaveLength(0);
    click((await dialog()).getByRole('button', { name: en['common.cancel'] }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(uses(Build.makeBuildPictures)).toHaveLength(0);
    click(makeAll());
    await acceptMake();
    expect(uses(Build.makeBuildPictures)[0]?.[1].pictures).toEqual(paid);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const strip = card(label('themes.build.picture.scene.strip'));
    expect(strip.getByText(label('themes.build.derived'))).toBeTruthy();
    expect(strip.queryByRole('button', { name: label('themes.build.make') })).toBeNull();
  });

  it('makes the resting mascot first, shows the exact prompt and reuses the ID only on a lost reply', async () => {
    let attempts = 0;
    api.mockImplementation(async (ep) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.makeBuildPictures && ++attempts === 1) throw new TypeError('Lost reply');
      return build;
    });
    await detail();
    const group = screen.getByRole('button', { name: 'Make missing pictures in Mascot' });
    click(group);
    const confirm = await dialog();
    expect(confirm.getByText('This makes 1 picture. Your school pays the picture provider for it.')).toBeTruthy();
    click(confirm.getByText(label('themes.build.prompt')));
    expect(confirm.getByText('Exact provider prompt for mascot.idle No lettering.').textContent).toContain('mascot.idle\nNo lettering.');
    await acceptMake();
    await screen.findByText(label('themes.build.retryHint'));
    const first = uses(Build.makeBuildPictures)[0]?.[1];
    expect(first).toMatchObject({ id, pictures: ['mascot.idle'] });
    expect(Build.makeBuildPictures.input.safeParse(first).success).toBe(true);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    build = work({ version: 2, pictures: build.pictures.map((p) => p.id === 'mascot.idle' ? { ...p, state: 'ready', choice: 'own', sha } : p) });
    click(group);
    await acceptMake();
    expect(uses(Build.makeBuildPictures)[1]?.[1]).toEqual(first);
    await screen.findByText(label('themes.build.idleReview'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    click(group);
    await acceptMake();
    const third = uses(Build.makeBuildPictures)[2]?.[1];
    expect(third.pictures).toEqual(['mascot.cheer', 'mascot.thinking', 'mascot.celebrate', 'mascot.sleepy']);
    expect(third.opId).not.toBe(first.opId);
  });

  it('offers only the remaining allowance and holds illustrations and other poses until idle is ready', async () => {
    build = work({ left: { today: 7, month: 3, build: 10 } });
    api.mockImplementation(async (ep) => ep === Build.listThemeBuilds ? { builds: [build], notReady } : build);
    await detail();
    expect(screen.getByText('Pictures left: 7 today, 3 this month, 10 in this build.')).toBeTruthy();
    click(makeAll());
    const confirm = await dialog();
    expect(confirm.getByText('Only 3 can be made now. Change the picture limits in Admin → AI tools.')).toBeTruthy();
    expect(confirm.getByText(label('themes.build.idleFirst'))).toBeTruthy();
    await acceptMake();
    expect(uses(Build.makeBuildPictures)[0]?.[1]).toMatchObject({
      version: 1,
      pictures: ['mascot.idle', 'scene.back', 'pattern'],
    });
  });

  it('refreshes a stale confirmation and submits the new version only after a second confirmation', async () => {
    api.mockImplementation(async (ep) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.makeBuildPictures && uses(Build.makeBuildPictures).length === 1) {
        build = work({ version: 2 });
        throw new ApiError(409, 'CONFLICT', 'Build changed', { reason: 'BUILD_CHANGED' });
      }
      return build;
    });
    await detail();
    click(makeAll());
    await acceptMake();
    expect(await screen.findByText(label('themes.build.error.BUILD_CHANGED'))).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(uses(Build.getThemeBuild)).toHaveLength(2);
    const first = uses(Build.makeBuildPictures)[0]?.[1];
    expect(first.version).toBe(1);
    expect(uses(Build.makeBuildPictures)).toHaveLength(1);
    click(makeAll());
    await acceptMake();
    expect(uses(Build.makeBuildPictures)[1]?.[1]).toMatchObject({ version: 2 });
    expect(uses(Build.makeBuildPictures)[1]?.[1].opId).not.toBe(first.opId);
  });

  it('warns about a partial mascot and previews the base poses, scene edges and own top bar colour', async () => {
    const football = THEMES.football;
    const packageWithBase = { ...packageFromDefinition(football, { key, copyOf: (l) => name[l] }), key };
    build = work({ package: packageWithBase, bandColor: '#faf0de', pictures: Build.BUILD_PICTURES.map((id) =>
      id === 'mascot.idle' || id === 'topBand' ? picture(id, { state: 'ready', choice: 'own', sha }) : picture(id)) });
    await detail();
    expect(screen.getByText(label('themes.issue.BUILD_PARTIAL_MASCOT'))).toBeTruthy();
    const preview = getCustomTheme(`cc-preview--${key}`)!;
    expect(preview.pictures['mascot.idle']).toBe(football.pictures['mascot.idle']);
    expect(preview.pictures['mascot.cheer']).toBe(football.pictures['mascot.cheer']);
    expect(football.sceneEdges).toBeDefined();
    expect(preview.sceneEdges).toEqual(football.sceneEdges);
    expect(preview.derivedTokens?.band).toBe('#faf0de');
    expect(definitionFromPackage({ ...packageWithBase, pictures: { 'scene.back': { from: 'football' } } }, 'preview')?.sceneEdges)
      .toEqual(football.sceneEdges);
  });

  it('only sends replace after the administrator confirms the changed draft', async () => {
    api.mockImplementation(async (ep, input) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.saveThemeBuild) {
        if (!input.replace) throw new ApiError(409, 'CONFLICT', 'Draft changed', { reason: 'THEME_REVISION_CHANGED' });
        return { theme: draft, report: ok };
      }
      return build;
    });
    await detail();
    click(screen.getByRole('button', { name: label('themes.import.saveDraft') }));
    const confirm = await dialog();
    expect(confirm.getByText(label('themes.build.error.THEME_REVISION_CHANGED'))).toBeTruthy();
    expect(uses(Build.saveThemeBuild)[0]?.[1]).toEqual({ id });
    expect(uses(Build.saveThemeBuild)).toHaveLength(1);
    click(confirm.getByRole('button', { name: label('themes.build.replace') }));
    await waitFor(() => expect(saved).toHaveBeenCalledWith(key, ok));
    expect(uses(Build.saveThemeBuild)[1]?.[1]).toEqual({ id, replace: true });
  });

  it('polls every three seconds only while visible and working, then stops', async () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    build = work({ working: 2 });
    const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    const change = (state: DocumentVisibilityState) => {
      visibility.mockReturnValue(state);
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    };
    wrap(<ThemeBuild id={id} onSaved={saved} />, 'en');
    await advance(10);
    expect(uses(Build.getThemeBuild)).toHaveLength(1);
    expect(screen.getByText('2 pictures waiting or being made')).toBeTruthy();
    await advance(3000);
    expect(uses(Build.getThemeBuild)).toHaveLength(2);
    change('hidden');
    await advance(6000);
    expect(uses(Build.getThemeBuild)).toHaveLength(2);
    build = work({ working: 0, version: 2 });
    change('visible');
    await advance(3010);
    expect(uses(Build.getThemeBuild)).toHaveLength(3);
    expect(screen.queryByText('2 pictures waiting or being made')).toBeNull();
    await advance(6000);
    expect(uses(Build.getThemeBuild)).toHaveLength(3);
  });

  it('shows each failure in words and asks the server to stop waiting work', async () => {
    build = work({ working: 1, pictures: Build.BUILD_FAILURES.map((failure, i) =>
      picture(Build.BUILD_PICTURES[i]!, { state: 'failed', failure, attempts: 1 })) });
    api.mockImplementation(async (ep) => ep === Build.listThemeBuilds ? { builds: [build], notReady }
      : ep === Build.cancelBuildPictures ? { ...build, version: 2, working: 0 } : build);
    await detail('tr');
    for (const failure of Build.BUILD_FAILURES) expect(screen.getByText(tr[`themes.build.failure.${failure}`])).toBeTruthy();
    click(screen.getByRole('button', { name: tr['themes.build.stop'] }));
    expect(uses(Build.cancelBuildPictures)[0]?.[1]).toEqual({ id });
  });

  it('requires the upload statement before sending the file', async () => {
    build = work({ pictures: [picture('scene.back')] });
    uploadApi.mockResolvedValue(work({ pictures: [picture('scene.back', { origin: 'uploaded', choice: 'own', sha })], version: 2 }));
    await detail();
    click(card(label('themes.build.picture.scene.back')).getByRole('button', { name: label('themes.build.upload') }));
    const modal = await dialog();
    const file = new File(['fake'], 'woodland.webp', { type: 'image/webp' });
    fireEvent.change(modal.getByLabelText(label('themes.build.choosePicture')), { target: { files: [file] } });
    const send = modal.getByRole('button', { name: label('themes.build.upload') }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    click(send);
    expect(uploadApi).not.toHaveBeenCalled();
    click(modal.getByRole('checkbox', { name: label('themes.build.rights') }));
    expect(send.disabled).toBe(false);
    click(send);
    expect(uploadApi).toHaveBeenCalledWith(Build.uploadBuildPicture, { id, picture: 'scene.back', rights: 'yes' }, file);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const def = getCustomTheme(`cc-preview--${key}`)!;
    const url = `/api/admin/theme-builds/${id}/pictures/scene.back/${sha}.webp`;
    expect(pictureVars(def)).toContainEqual(['--cc-pic-scene-back', `url("${url}")`]);
    expect(pictureVars({ ...def, custom: { ...def.custom!, status: 'enabled' } })).toContainEqual(['--cc-pic-scene-back', 'none']);
    expect(definitionFromPackage({ ...pkg, buildPictures: [url] }, 'enabled')?.custom?.buildPictures).toBeUndefined();
  });

  it('shows save errors and warnings, then opens the saved draft with the existing publish control', async () => {
    route.search = { build: id };
    let attempts = 0;
    api.mockImplementation(async (ep) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.saveThemeBuild) return ++attempts === 1
        ? { theme: null, report: { ...ok, ok: false, errors: [{ code: 'NOT_JSON', path: '', message: '' }] } }
        : { theme: draft, report: ok };
      if (ep === Th.listCustomThemes) return { themes: [draft], limit: 30 };
      if (ep === Th.getCustomTheme) return { package: pkg, summary: draft, selectedRevision: 1, report: ok };
      return build;
    });
    wrap(<ThemesPage />, 'en');
    const save = await screen.findByRole('button', { name: en['themes.import.saveDraft'] });
    click(save);
    expect(await screen.findByText(label('themes.build.saveProblems'))).toBeTruthy();
    expect(within(screen.getByTestId('theme-report-errors')).getByText(en['themes.issue.NOT_JSON'])).toBeTruthy();
    expect(screen.getByTestId('theme-report-warnings')).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
    click(save);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/admin/themes', search: { draft: key }, replace: true }));
    expect(await screen.findByText(label('themes.build.savedDraft'))).toBeTruthy();
    expect(screen.getByRole('button', { name: /publish revision 1/i })).toBeTruthy();
    expect(uses(Th.publishThemeRevision)).toHaveLength(0);
  });

  it('shows a translated business error instead of provider or private text', async () => {
    api.mockImplementation(async (ep) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.updateThemeBuild) throw new ApiError(400, 'VALIDATION', 'private', { reason: 'NAME_IN_PROMPT' });
      return build;
    });
    await detail();
    fireEvent.change(screen.getByRole('textbox', { name: label('themes.build.mascot') }), { target: { value: 'A green squirrel' } });
    click(screen.getByRole('button', { name: label('themes.build.saveTexts') }));
    expect(await screen.findByText(label('themes.build.error.NAME_IN_PROMPT'))).toBeTruthy();
    expect(screen.queryByText('private')).toBeNull();
  });

  it('has no axe violations in the Turkish editor and preview (jsdom cannot measure contrast)', async () => {
    build = work({ pictures: [picture('mascot.idle'), picture('scene.back'), picture('scene.strip')] });
    await detail('tr');
    const editor = screen.getByRole('region', { name: name.tr });
    const results = await axe.run(editor, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations).toEqual([]);
  });
});
