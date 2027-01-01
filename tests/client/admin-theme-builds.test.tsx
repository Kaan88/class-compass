// @vitest-environment jsdom
/** S61, THM-10: the admin builds pictures with a mocked contract, never a real provider. */
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Build from '../../src/shared/contracts/themeBuilds.ts';
import * as Th from '../../src/shared/contracts/themes.ts';
import * as D from '../../src/shared/contracts/themeDesigns.ts';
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

import { ME_KEY } from '../../src/client/lib/session.ts';
import { purgeSensitive } from '../../src/client/lib/queryClient.ts';
import { ApiError } from '../../src/client/lib/api.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { clearAllToasts } from '../../src/client/lib/toast.ts';
import { Toaster } from '../../src/client/ui/Feedback.tsx';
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
  reference: null, prompt: Build.DERIVED_PICTURES.includes(id) ? null : `Exact provider prompt for ${id}\nNo lettering.`, attempts: 0, ...extra,
});
const work = (extra: Partial<Build.ThemeBuild> = {}): Build.ThemeBuild => ({
  id, key, name, ready: 0, total: Build.BUILD_PICTURES.length, working: 0, version: 1, savedRevision: null,
  createdAt: 0, updatedAt: 0, package: pkg, texts, pictures: Build.BUILD_PICTURES.map((id) => picture(id)), used: 0, limit: 60,
  left: { today: 20, month: 150, build: 60 }, maker: 'tested-maker', bandColor: null, ...extra,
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
afterEach(() => { cleanup(); clearAllToasts(); vi.useRealTimers(); vi.restoreAllMocks(); });

const wrap = (view: React.ReactNode, locale: Locale, client = new QueryClient()) => render(
  <QueryClientProvider client={client}>
    <I18nProvider locale={locale}>{view}</I18nProvider>
  </QueryClientProvider>,
);
const detail = async (locale: Locale = 'en') => {
  wrap(<main><ThemeBuild id={id} onSaved={saved} /></main>, locale);
  await screen.findByRole('heading', { name: name[locale] });
  await waitFor(() => expect(uses(Build.listThemeBuilds)).toHaveLength(1));
};
const card = (title: string) => within(screen.getByRole('article', { name: title }));
const named = (action: string, title: string) => `${action}: ${title}`;
const makeAll = () => screen.getByRole('button', { name: label('themes.build.makeAll') });
const click = (node: HTMLElement) => fireEvent.click(node);
const dialog = async () => within(await screen.findByRole('dialog'));
const acceptMake = async () => click((await dialog()).getByRole('button', { name: label('themes.build.make') }));

describe('Admin theme builds', () => {
  it.each([
    ['en', /older than the saved draft/u, /soft watercolours with clear outlines/u, 'Drawing style'],
    ['tr', /kayıtlı taslaktan daha eski/u, /belirgin çizgili, yumuşak sulu boya/u, 'Çizim tarzı'],
  ] as const)('THM-10: warns before editing an older build and gives a drawing-only style example (%s)', async (locale, old, hint, style) => {
    build = work({ olderThanDraft: true, savedRevision: 1 });
    await detail(locale);
    const warning = screen.getByText(old);
    const editor = screen.getByRole('textbox', { name: style });
    expect(warning.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(hint)).toBeTruthy();
    expect(uses(Build.saveThemeBuild)).toHaveLength(0);
  });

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

  it.each([
    ['en', '2 pictures couldn’t be made or used. The app does not retry automatically because each new attempt is paid.', 'Review: Board scene', 'Board scene', 'Top bar picture', en],
    ['tr', '2 resim yapılamadı veya kullanılamadı. Her yeni deneme ücretli olduğu için uygulama kendiliğinden yeniden denemez.', 'İncele: Sınıf panosu sahnesi', 'Sınıf panosu sahnesi', 'Üst çubuk resmi', tr],
  ] as const)('summarises refused pictures and links to their cards after a batch (%s)', async (locale, message, link, scene, band, words) => {
    const pictures = [
      picture('scene.back', { state: 'failed', failure: 'unusable', attempts: 2, repeatedRefusal: true }),
      picture('topBand', { state: 'failed', failure: 'provider', attempts: 1 }),
      picture('pattern', { state: 'failed', failure: 'cancelled' }),
    ];
    build = work({ version: 1, working: 1, pictures });
    const client = new QueryClient();
    wrap(<ThemeBuild id={id} onSaved={saved} />, locale, client);
    await screen.findByRole('heading', { name: name[locale] });
    expect(screen.queryByText(message)).toBeNull();
    act(() => client.setQueryData(['sensitive', 'theme-builds', id], work({ pictures, version: 2 })));
    const summary = await screen.findByText(message);
    expect(summary.closest('[role="status"]')).toBeTruthy();
    const review = screen.getByRole('link', { name: link });
    expect(document.getElementById(review.getAttribute('href')!.slice(1))).toBe(card(scene).getByRole('heading'));
    expect(card(scene).getByText(words['themes.build.repeatedRefusal'])).toBeTruthy();
    expect(card(band).queryByText(words['themes.build.repeatedRefusal'])).toBeNull();
    expect(uses(Build.makeBuildPictures)).toHaveLength(0);
  });

  it('D-373: keeps the card-texture quote and free choices without offering ignored words', async () => {
    build = work({ pictures: [picture('texture', { state: 'failed', failure: 'unusable', attempts: 2, repeatedRefusal: true, prompt: 'Plain grain only.' })] });
    await detail('en');
    const info = screen.getByText(en['themes.build.repeatedTextureRefusal']);
    expect(info.textContent).not.toContain('extra words');
    expect(screen.getByText('Plain grain only.', { selector: 'pre' }).closest('details')?.textContent).toContain(en['themes.build.prompt']);
    expect(screen.queryByText(/Extra words for/u)).toBeNull();
    expect(uses(Build.makeBuildPictures)).toHaveLength(0);
  });

  it('D-373, THM-10: a free built-in choice settles a refusal and leaves only the other picture to pay for', async () => {
    const target = 'ambient.sprites.0';
    const other = 'ambient.sprites.1';
    build = work({ pictures: [
      picture(target, { state: 'failed', failure: 'cutOff', repeatedRefusal: true, attempts: 2 }),
      picture(other),
    ] });
    api.mockImplementation(async (ep, input) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.getThemeBuild) return build;
      if (ep === Build.updateBuildPicture) {
        expect(input).toEqual({ id, picture: target, choice: 'base' });
        build = { ...build, version: 2, pictures: [picture(target, { baseChosen: true, attempts: 2 }), picture(other)] };
      }
      return build;
    });
    await detail();
    const controls = card('Floating picture 1');
    expect(controls.getByText(en['themes.build.repeatedRefusal'])).toBeTruthy();
    const choice = controls.getByRole<HTMLSelectElement>('combobox');
    expect(choice.value).not.toBe('base');
    fireEvent.change(choice, { target: { value: 'base' } });
    await waitFor(() => expect(choice.value).toBe('base'));
    expect(controls.queryByText(en['themes.build.repeatedRefusal'])).toBeNull();
    expect(uses(Build.makeBuildPictures)).toHaveLength(0);
    click(makeAll());
    expect((await dialog()).getByText(en['themes.build.cost_one'].replace('{count}', '1'))).toBeTruthy();
    await acceptMake();
    await waitFor(() => expect(uses(Build.makeBuildPictures)).toHaveLength(1));
    expect(uses(Build.makeBuildPictures)[0]![1]).toMatchObject({ pictures: [other], version: 2 });
  });

  it('lists builds and designs before the separate paid mascot confirmation', async () => {
    const left = work().left;
    const ready = { id, state: 'ready', left, maker: 'opaque-maker', preview: {
      name, mascot: { en: 'A fox in a scarf.', tr: 'Atkılı bir tilki.' }, adaptation: null,
      palette: [pkg.colors.accent], letters: pkg.typography, frame: pkg.outline, sounds: pkg.sounds, scheme: 'light',
    } };
    api.mockImplementation(async (ep) => {
      if (ep === Build.listThemeBuilds) return { builds: [work({ ready: 7, total: 27 })], notReady };
      if (ep === D.adminDesignAvailability) return { open: true, reason: null, latestId: null };
      if (ep === D.adminDesign) return { id, state: 'designing' };
      if (ep === D.adminDesignResult) return ready;
      return build;
    });
    wrap(<ThemeBuild id={undefined} onSaved={saved} />, 'en');
    expect(await screen.findByText('7 of 27 pictures ready')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Woodland Clearing' }).getAttribute('href')).toBe(Build.themeBuildPath(id));
    click(screen.getByRole('button', { name: label('themeDesign.start') }));
    const input = await screen.findByRole('textbox', { name: label('themeDesign.description') });
    expect((input as HTMLTextAreaElement).required).toBe(true);
    expect((input as HTMLTextAreaElement).maxLength).toBe(1600);
    expect(uses(D.adminDesign)).toHaveLength(0);
    fireEvent.change(input, { target: { value: '  An autumn clearing.  ' } });
    click(screen.getByRole('button', { name: label('themeDesign.design') }));
    expect(await screen.findByText('A fox in a scarf.')).toBeTruthy();
    expect(uses(D.adminDesign)[0]?.[1]).toEqual({ description: 'An autumn clearing.', scheme: 'light' });
    expect(uses(D.adminStartDesign)).toHaveLength(0);
    click(screen.getByRole('button', { name: label('themeDesign.buyMascot') }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/admin/themes', search: { build: id, guided: '1' } }));
    expect(uses(D.adminStartDesign)[0]?.[1]).toMatchObject({ id, count: 1, maker: 'opaque-maker' });
    expect(uses(Build.makeBuildPictures)).toHaveLength(0);
  });

  it('keeps the validated JSON file and editable key under closed administrator options', async () => {
    api.mockImplementation(async (ep) => ep === Build.listThemeBuilds ? { builds: [], notReady }
      : ep === D.adminDesignAvailability ? { open: true, reason: null, latestId: null } : build);
    wrap(<ThemeBuild id={undefined} onSaved={saved} />, 'en');
    click(screen.getByRole('button', { name: label('themeDesign.start') }));
    const more = await screen.findByText(label('themeDesign.more'), { selector: 'summary' });
    expect((more.parentElement as HTMLDetailsElement).open).toBe(false);
    click(more);
    const imported = { ...pkg, colors: { ...pkg.colors, 'scene-scrim': pkg.colors.surface } };
    const file = new File([JSON.stringify(imported)], 'woodland.theme.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => JSON.stringify(imported) });
    fireEvent.change(screen.getByLabelText(label('themes.build.file')), { target: { files: [file] } });
    const keyField = await screen.findByLabelText(label('themes.build.key')) as HTMLInputElement;
    expect(keyField.value).toBe(imported.key);
    fireEvent.change(keyField, { target: { value: 'woodland-test' } });
    for (const [field, value] of Object.entries(texts)) {
      fireEvent.change(screen.getByLabelText(label(`themes.build.${field}` as keyof typeof en)), { target: { value } });
    }
    click(screen.getByRole('button', { name: label('themes.build.start') }));
    await waitFor(() => expect(uses(Build.createThemeBuild)).toHaveLength(1));
    expect(JSON.parse(uses(Build.createThemeBuild)[0]?.[1].source)).toMatchObject({ ...imported, name, key: 'woodland-test' });
    expect(uses(Build.makeBuildPictures)).toHaveLength(0);
  });;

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
      ? picture(id) : id === 'celebration.sprites.2' ? picture(id, { state: 'queued' }) : picture(id, { state: 'ready', choice: 'own', sha })) });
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
    const stripName = label('themes.build.picture.scene.strip');
    const strip = card(stripName);
    expect(strip.getByText(label('themes.build.derived'))).toBeTruthy();
    expect(strip.queryByRole('button', { name: named(label('themes.build.make'), stripName) })).toBeNull();
  });

  it('makes the resting mascot first, shows the exact prompt and reuses the ID only on a lost reply', async () => {
    let attempts = 0;
    api.mockImplementation(async (ep) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.makeBuildPictures && ++attempts === 1) throw new TypeError('Lost reply');
      return build;
    });
    await detail();
    const mascot = within(screen.getByRole('region', { name: label('themes.build.group.mascot') }));
    const group = mascot.getByRole('button', { name: 'Make missing pictures in Mascot' });
    click(group);
    const confirm = await dialog();
    expect(confirm.getByText('This makes 1 picture. Your school pays the picture provider for it.')).toBeTruthy();
    click(confirm.getByText(label('themes.build.prompt')));
    expect(confirm.getByText('Exact provider prompt for mascot.idle No lettering.').textContent).toContain('mascot.idle\nNo lettering.');
    await acceptMake();
    expect(await mascot.findByText(label('themes.build.retryHint'))).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(group));
    const first = uses(Build.makeBuildPictures)[0]?.[1];
    expect(first).toMatchObject({ id, pictures: ['mascot.idle'], version: 1, maker: build.maker });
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

  it('unlocks other picture buttons after a fresh build makes a lost request unrepeatable', async () => {
    const scene = picture('scene.back');
    const empty = picture('counter.empty');
    build = work({ pictures: [scene, empty] });
    const client = new QueryClient();
    api.mockImplementation(async (ep) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.makeBuildPictures) throw new TypeError('Lost response');
      return build;
    });
    wrap(<ThemeBuild id={id} onSaved={saved} />, 'en', client);
    const trigger = (await screen.findByRole('article', { name: 'Board scene' })).querySelector<HTMLButtonElement>('button[aria-label="Make: Board scene"]')!;
    const other = () => card('Empty counter piece').getByRole('button', { name: 'Make: Empty counter piece' });
    await waitFor(() => expect(trigger.getAttribute('aria-disabled')).toBe('false'));
    click(trigger);
    await acceptMake();
    await screen.findByText(label('themes.build.retryHint'));
    expect(other().getAttribute('aria-disabled')).toBe('true');
    build = work({ version: 2, pictures: [{ ...scene, state: 'ready', sha, choice: 'own', attempts: 1 }, empty] });
    act(() => client.setQueryData(['sensitive', 'theme-builds', id], build));
    await waitFor(() => expect(other().getAttribute('aria-disabled')).toBe('false'));
    expect(screen.queryByText(label('themes.build.retryHint'))).toBeNull();
    expect(uses(Build.makeBuildPictures)).toHaveLength(1);
  });

  it('offers only the remaining allowance and holds other poses until idle is ready', async () => {
    build = work({ left: { today: 7, month: 3, build: 10 } });
    api.mockImplementation(async (ep) => ep === Build.listThemeBuilds ? { builds: [build], notReady } : build);
    await detail();
    expect(screen.getByText('Pictures left: 7 today, 3 this month, 10 in this build.')).toBeTruthy();
    click(makeAll());
    const confirm = await dialog();
    expect(confirm.getByText('Only 3 can be made now.')).toBeTruthy();
    expect(confirm.getByText(label('themeDesign.blocked.month'))).toBeTruthy();
    expect(confirm.getByText(label('themes.build.idleFirst'))).toBeTruthy();
    await acceptMake();
    expect(uses(Build.makeBuildPictures)[0]?.[1]).toMatchObject({
      version: 1,
      pictures: ['mascot.idle', 'illustration.lockScreen', 'illustration.emptyState'],
    });
  });

  it('confirms both counter pieces and quotes the same-batch reference', async () => {
    const empty = picture('counter.empty');
    const unpaired = picture('counter.filled', { reference: 'missing' });
    const prompt = `${unpaired.prompt}\nMatch the empty counter’s design.`;
    const filled = { ...unpaired, withAnchor: { id: empty.id, reference: 'sent' as const, prompt } };
    build = work({ pictures: [empty, filled] });
    api.mockImplementation(async (ep) => ep === Build.listThemeBuilds ? { builds: [build], notReady } : build);
    await detail();
    click(makeAll());
    const confirm = await dialog();
    expect(confirm.getByText(/This makes 2 pictures/u)).toBeTruthy();
    click(confirm.getByText(label('themes.build.prompt')));
    expect(confirm.getByText(prompt, { selector: 'pre', normalizer: (value) => value })).toBeTruthy();
    await acceptMake();
    expect(uses(Build.makeBuildPictures)[0]?.[1].pictures).toEqual(['counter.empty', 'counter.filled']);
    expect(uses(Build.makeBuildPictures)).toHaveLength(1);
  });

  it.each(['none', 'base'] as const)('can make the filled counter alone with the empty counter set to %s', async (choice) => {
    build = work({ pictures: [picture('counter.empty', { choice }), picture('counter.filled', { reference: 'missing' })] });
    api.mockImplementation(async (ep) => ep === Build.listThemeBuilds ? { builds: [build], notReady } : build);
    await detail();
    const title = label('themes.build.picture.counter.filled');
    click(choice === 'none' ? makeAll() : card(title).getByRole('button', { name: named(label('themes.build.make'), title) }));
    expect((await dialog()).getByText(`${title} will be made without the empty counter piece as a model and may look different.`)).toBeTruthy();
    await acceptMake();
    expect(uses(Build.makeBuildPictures)[0]?.[1].pictures).toEqual(['counter.filled']);
  });

  it('retries once with the same opId and exact pictures after unrelated progress', async () => {
    build = work({ pictures: [picture('scene.back', { state: 'failed' }), picture('pattern', { state: 'making' })] });
    api.mockImplementation(async (ep) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.makeBuildPictures && uses(Build.makeBuildPictures).length === 1) {
        build = work({ version: 2, pictures: [build.pictures[0]!, picture('pattern', { state: 'ready', sha }), picture('topBand')] });
        throw new ApiError(409, 'CONFLICT', 'Build changed', { reason: 'BUILD_CHANGED' });
      }
      return build;
    });
    await detail();
    const trigger = card(label('themes.build.picture.scene.back')).getByRole('button', { name: 'Make: Board scene' });
    click(trigger);
    await acceptMake();
    await waitFor(() => expect(uses(Build.makeBuildPictures)).toHaveLength(2));
    const [first, second] = uses(Build.makeBuildPictures).map(([, input]) => input);
    expect(first).toMatchObject({ version: 1, maker: 'tested-maker', pictures: ['scene.back'] });
    expect(second).toEqual({ ...first, version: 2 });
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it.each([
    ['picture ids', work({ pictures: [picture('pattern')] })],
    ['prompts', work({ pictures: [picture('scene.back', { prompt: 'Changed' })] })],
    ['states', work({ pictures: [picture('scene.back', { state: 'making' })] })],
    ['reference', work({ pictures: [picture('scene.back', { reference: 'missing' })] })],
    ['which reference', work({ pictures: [picture('scene.back', { state: 'ready', choice: 'own', sha, reference: 'sent', referenceKey: 'job:2' })] }),
      work({ pictures: [picture('scene.back', { state: 'ready', choice: 'own', sha, reference: 'sent', referenceKey: 'job:1' })] })],
    ['maker', work({ pictures: [picture('scene.back')], maker: 'another-maker' })],
    ['allowance', work({ pictures: [picture('scene.back')], left: { today: 0, month: 1, build: 1 } })],
    ['choice', work({ pictures: [picture('scene.back', { choice: 'none' })] })],
    ['picture contents', work({ pictures: [picture('scene.back', { state: 'ready', choice: 'own', origin: 'generated', sha: 'b'.repeat(64) })] }),
      work({ pictures: [picture('scene.back', { state: 'ready', choice: 'own', origin: 'generated', sha })] })],
  ] as const)('requires a fresh confirmation when %s changes', async (_condition, changed, before?: Build.ThemeBuild) => {
    build = before ?? work({ pictures: [picture('scene.back')] });
    api.mockImplementation(async (ep) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.makeBuildPictures) {
        build = { ...changed, version: 2 };
        throw new ApiError(409, 'CONFLICT', 'Build changed', { reason: 'BUILD_CHANGED' });
      }
      return build;
    });
    await detail();
    click(before ? card(label('themes.build.picture.scene.back')).getByRole('button', { name: 'Try again: Board scene' }) : makeAll());
    await acceptMake();
    expect(await screen.findByText(label('themes.build.error.BUILD_CHANGED'))).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(uses(Build.getThemeBuild)).toHaveLength(2);
    expect(uses(Build.makeBuildPictures)).toHaveLength(1);
  });

  it('does not apply a refreshed build or retry a paid request across an account change', async () => {
    build = work({ pictures: [picture('scene.back')] });
    const client = new QueryClient();
    const key = ['sensitive', 'theme-builds', id];
    client.setQueryData(ME_KEY, { id: 'admin-a', role: 'admin' });
    api.mockImplementation(async (ep) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.makeBuildPictures) throw new ApiError(409, 'CONFLICT', 'Changed', { reason: 'BUILD_CHANGED' });
      if (ep === Build.getThemeBuild && uses(Build.getThemeBuild).length === 2) {
        client.setQueryData(ME_KEY, { id: 'admin-b', role: 'admin' });
        return { ...build, version: 2 };
      }
      return build;
    });
    wrap(<ThemeBuild id={id} onSaved={saved} />, 'en', client);
    await screen.findByRole('heading', { name: name.en });
    await waitFor(() => expect(makeAll().getAttribute('aria-disabled')).toBe('false'));
    click(makeAll());
    await acceptMake();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(uses(Build.getThemeBuild)).toHaveLength(2);
    expect(uses(Build.makeBuildPictures)).toHaveLength(1);
    expect(client.getQueryData<Build.ThemeBuild>(key)?.version).toBe(1);
  });

  it.each(['BUILD_CHANGED', 'BUILD_MAKER_CHANGED'] as const)('does not automatically send a third time on %s', async (reason) => {
    build = work({ pictures: [picture('scene.back')] });
    api.mockImplementation(async (ep) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.makeBuildPictures && uses(Build.makeBuildPictures).length === 1) {
        build = { ...build, version: 2 };
        throw new ApiError(409, 'CONFLICT', 'Build changed', { reason: 'BUILD_CHANGED' });
      }
      if (ep === Build.makeBuildPictures && uses(Build.makeBuildPictures).length === 2) {
        build = { ...build, version: 3, ...(reason === 'BUILD_MAKER_CHANGED' ? { maker: 'replacement' } : {}) };
        throw new ApiError(409, 'CONFLICT', 'Build changed again', { reason });
      }
      return build;
    });
    await detail();
    const group = within(screen.getByRole('region', { name: label('themes.build.group.scene') }));
    const trigger = group.getByRole('button', { name: 'Make missing pictures in Scene and backgrounds' });
    click(trigger);
    await acceptMake();
    expect((await group.findByText(label(`themes.build.error.${reason}`))).closest('[role="status"]')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(uses(Build.makeBuildPictures)).toHaveLength(2);
    click(trigger);
    await acceptMake();
    const [, second, third] = uses(Build.makeBuildPictures).map(([, input]) => input);
    expect(third).toMatchObject({ maker: build.maker, version: 3, pictures: ['scene.back'] });
    expect(third.opId).not.toBe(second.opId);
  });

  it('excludes No picture in bulk but lets an administrator replace that choice on a single card', async () => {
    build = work({ pictures: [picture('mascot.idle', { choice: 'none' }), picture('mascot.cheer'), picture('pattern', { choice: 'none' }), picture('scene.back')] });
    api.mockImplementation(async (ep) => ep === Build.listThemeBuilds ? { builds: [build], notReady } : build);
    await detail();
    click(makeAll());
    await acceptMake();
    expect(uses(Build.makeBuildPictures)[0]?.[1].pictures).toEqual(['scene.back']);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const group = within(screen.getByRole('region', { name: label('themes.build.group.scene') }));
    click(group.getByRole('button', { name: 'Make missing pictures in Scene and backgrounds' }));
    await acceptMake();
    expect(uses(Build.makeBuildPictures)[1]?.[1].pictures).toEqual(['scene.back']);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    click(card(label('themes.build.picture.pattern')).getByRole('button', { name: 'Make: Background pattern' }));
    await acceptMake();
    expect(uses(Build.makeBuildPictures)[2]?.[1].pictures).toEqual(['pattern']);
  });

  it.each([false, true])('THM-10: explains why a pose cannot be bought with a built-in resting mascot (copy: %s)', async (copy) => {
    const pose = picture('mascot.cheer');
    build = work({ ...(copy ? { builtinCopy: true } : {}), pictures: [
      picture('mascot.idle', { baseChosen: true, state: 'ready', sha }), pose, picture('illustration.celebration'),
    ] });
    api.mockImplementation(async (ep) => ep === Build.listThemeBuilds ? { builds: [build], notReady } : build);
    await detail();
    const reason = label('themeCopy.poseNeedsOwnIdle');
    const button = card('Cheering mascot').getByRole('button', { name: 'Make: Cheering mascot', description: reason });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    click(button);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(uses(Build.makeBuildPictures)).toHaveLength(0);
    const art = label('themes.build.picture.illustration.celebration');
    click(card(art).getByRole('button', { name: named(label('themes.build.make'), art) }));
    expect((await dialog()).getByText('This makes 1 picture. Your school pays the picture provider for it.')).toBeTruthy();
    await acceptMake();
    expect(uses(Build.makeBuildPictures).map(([, input]) => input.pictures)).toEqual([['illustration.celebration']]);
  });

  it('does not offer dark card texture on the grid or in a bulk request', async () => {
    build = work({ package: { ...pkg, scheme: 'dark' }, pictures: [picture('scene.back'), picture('texture')] });
    api.mockImplementation(async (ep) => ep === Build.listThemeBuilds ? { builds: [build], notReady } : build);
    await detail();
    expect(screen.queryByRole('article', { name: label('themes.build.picture.texture') })).toBeNull();
    click(makeAll());
    await acceptMake();
    expect(uses(Build.makeBuildPictures)[0]?.[1].pictures).toEqual(['scene.back']);
  });

  it('warns before payment when the resting mascot or the empty counter is not sent', async () => {
    build = work({ pictures: [
      picture('mascot.idle', { state: 'ready', origin: 'uploaded', choice: 'own', sha }),
      picture('mascot.cheer', { reference: 'missing' }),
      picture('mascot.celebrate', { reference: 'sent' }),
      picture('counter.filled', { reference: 'missing' }),
    ] });
    await detail();
    click(makeAll());
    const confirm = await dialog();
    expect(confirm.getByText('Cheering mascot will be made without the resting mascot as a model and may look different.')).toBeTruthy();
    expect(confirm.getByText('Filled counter piece will be made without the empty counter piece as a model and may look different.')).toBeTruthy();
    expect(confirm.queryByText(/Celebrating mascot will be made/u)).toBeNull();
    expect(uses(Build.makeBuildPictures)).toHaveLength(0);
  });

  it('N1: previews the resting mascot for a missing pose, keeping scene edges and own top bar colour', async () => {
    const football = THEMES.football;
    const packageWithBase = { ...packageFromDefinition(football, { key, copyOf: (l) => name[l] }), key };
    build = work({ package: packageWithBase, bandColor: '#faf0de', pictures: Build.BUILD_PICTURES.map((id) =>
      id === 'mascot.idle' || id === 'topBand' ? picture(id, { state: 'ready', choice: 'own', sha }) : picture(id)) });
    await detail();
    expect(screen.getByText(label('themes.issue.BUILD_REUSE_IDLE_MASCOT'))).toBeTruthy();
    const preview = getCustomTheme(`cc-preview--${key}`)!;
    expect(preview.pictures['mascot.idle']).toContain('/pictures/mascot.idle/');
    expect(preview.pictures['mascot.cheer']).toBe(preview.pictures['mascot.idle']);
    expect(football.sceneEdges).toBeDefined();
    expect(preview.sceneEdges).toEqual(football.sceneEdges);
    expect(preview.derivedTokens?.band).toBe('#faf0de');
    expect(definitionFromPackage({ ...packageWithBase, pictures: { 'scene.back': { from: 'football' } } }, 'preview')?.sceneEdges)
      .toEqual(football.sceneEdges);
  });

  it.each([false, true])('THM-10 C2: preview keeps omitted or Football mascot poses (borrowed: %s)', async (borrowed) => {
    const poses = Build.BUILD_PICTURES.filter((id) => id.startsWith('mascot.'));
    const pkg = packageFromDefinition(THEMES.deepsea, { key, copyOf: (lang) => name[lang] });
    const pictures = borrowed ? Object.fromEntries(poses.map((id) => [id, { from: 'football' }])) : {};
    build = work({ package: { ...pkg, version: 2, pictures }, pictures: Build.BUILD_PICTURES.map((id) =>
      picture(id, { choice: borrowed && poses.includes(id) ? 'base' : 'none' })) });
    await detail();
    const preview = getCustomTheme(`cc-preview--${key}`)!;
    expect(preview.pictures['mascot.idle']).toBe(borrowed ? THEMES.football.pictures['mascot.idle'] : undefined);
    expect(screen.queryByText(label('themes.issue.BUILD_PARTIAL_MASCOT'))).toBeNull();
  });

  it('only sends replace after the administrator confirms the changed draft', async () => {
    api.mockImplementation(async (ep, input) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.saveThemeBuild) {
        if (input.replace !== 8) throw new ApiError(409, 'CONFLICT', 'Draft changed', {
          reason: 'THEME_REVISION_CHANGED', revision: input.replace === 6 ? 8 : 6,
        });
        return { theme: draft, report: ok };
      }
      return build;
    });
    await detail();
    click(screen.getByRole('button', { name: label('themes.import.saveDraft') }));
    const confirm = await dialog();
    expect(confirm.getByText(label('themes.build.error.THEME_REVISION_CHANGED'))).toBeTruthy();
    expect(uses(Build.saveThemeBuild)[0]?.[1]).toEqual({ id, version: build.version });
    expect(uses(Build.saveThemeBuild)).toHaveLength(1);
    expect(confirm.getByText('Replace draft revision 6?')).toBeTruthy();
    const replace = confirm.getByRole('button', { name: label('themes.build.replace') });
    click(replace);
    expect(await confirm.findByText('Replace draft revision 8?')).toBeTruthy();
    expect(uses(Build.saveThemeBuild)[1]?.[1]).toEqual({ id, version: build.version, replace: 6 });
    expect(saved).not.toHaveBeenCalled();
    click(replace);
    await waitFor(() => expect(saved).toHaveBeenCalledWith(key, ok));
    expect(uses(Build.saveThemeBuild)[2]?.[1]).toEqual({ id, version: build.version, replace: 8 });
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
    expect(tr['themes.build.stopHint']).toMatch(/Gönderilmiş resimler .* hakkından düşmeye devam eder/u);
    expect(en['themes.build.stopHint']).toMatch(/Pictures already sent .*still count/u);
    click(screen.getByRole('button', { name: tr['themes.build.stop'] }));
    expect(uses(Build.cancelBuildPictures)[0]?.[1]).toEqual({ id });
  });

  it('describes unusable full pictures without blaming their background', async () => {
    const full = ['scene.back', 'pattern', 'texture', 'topBand'] as const;
    build = work({ pictures: [...full, 'mascot.idle'].map((id) => picture(id, { state: 'failed', failure: 'unusable', attempts: 1 })) });
    await detail();
    for (const slot of full) {
      const controls = card(label(`themes.build.picture.${slot}`));
      expect(controls.getByText(label('themes.build.failure.unusableFull'))).toBeTruthy();
      expect(controls.queryByText(label('themes.build.failure.unusable'))).toBeNull();
    }
    expect(card(label('themes.build.picture.mascot.idle')).getByText(label('themes.build.failure.unusable'))).toBeTruthy();
  });

  it('requires the upload statement and shows the resulting picture even if the choice was No picture', async () => {
    build = work({ pictures: [picture('scene.back', { choice: 'none' })] });
    uploadApi.mockResolvedValue(work({ pictures: [picture('scene.back', { origin: 'uploaded', choice: 'own', sha })], version: 2 }));
    await detail();
    const title = label('themes.build.picture.scene.back');
    const trigger = card(title).getByRole('button', { name: named(label('themes.build.upload'), title) });
    click(trigger);
    const modal = await dialog();
    expect(modal.getByText(/8 MB .*12 megapixels .*10 uploads per minute/u)).toBeTruthy();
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
    expect((await card(title).findByText(label('common.saved'))).closest('[role="status"]')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    const def = getCustomTheme(`cc-preview--${key}`)!;
    const url = `/api/admin/theme-builds/${id}/pictures/scene.back/${sha}.webp`;
    expect(pictureVars(def)).toContainEqual(['--cc-pic-scene-back', `url("${url}")`]);
    expect(pictureVars({ ...def, custom: { ...def.custom!, status: 'enabled' } })).toContainEqual(['--cc-pic-scene-back', 'none']);
    expect(definitionFromPackage({ ...pkg, buildPictures: [url] }, 'enabled')?.custom?.buildPictures).toBeUndefined();
  });

  it('E4: shows save errors and warnings, then opens the saved draft without lending its report to the published revision', async () => {
    route.search = { build: id };
    const pending = { ...draft, status: 'enabled', revision: 2, publishedRevision: 1, pendingRevision: 2 };
    let attempts = 0;
    api.mockImplementation(async (ep, input) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.saveThemeBuild) return ++attempts === 1
        ? { theme: null, report: { ...ok, ok: false, errors: [{ code: 'NOT_JSON', path: '', message: '' }] } }
        : { theme: pending, report: ok };
      if (ep === Th.listCustomThemes) return { themes: [pending], limit: 30 };
      if (ep === Th.getCustomTheme) return {
        package: pkg, summary: pending, selectedRevision: input.revision ?? 2, reviewDigest: sha,
        report: input.revision === 1 ? { ...ok, warnings: [] } : ok,
      };
      return build;
    });
    const client = new QueryClient();
    const view = () => <QueryClientProvider client={client}>
      <I18nProvider locale="en"><ThemesPage /><Toaster /></I18nProvider>
    </QueryClientProvider>;
    const { rerender } = render(view());
    const save = await screen.findByRole('button', { name: en['themes.import.saveDraft'] });
    click(save);
    expect(await screen.findByText(label('themes.build.saveProblems'))).toBeTruthy();
    expect(within(screen.getByTestId('theme-report-errors')).getByText(en['themes.issue.NOT_JSON'])).toBeTruthy();
    expect(screen.getByTestId('theme-report-warnings')).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
    click(save);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/admin/themes', search: { draft: key }, replace: true }));
    // The mocked router changes search without notifying React; the real router rerenders here.
    rerender(view());
    expect(await screen.findByText(label('themes.build.savedDraft'))).toBeTruthy();
    expect(await screen.findByRole('button', { name: /publish revision 2/i })).toBeTruthy();
    expect(within(screen.getByTestId('theme-report')).getByTestId('theme-report-warnings')).toBeTruthy();
    click(screen.getByRole('button', { name: /preview published revision 1/i }));
    await waitFor(() => expect(within(screen.getByTestId('theme-report')).queryByTestId('theme-report-warnings')).toBeNull());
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

  it('warns before saving a draft and keeps unsubmitted inputs across Back and a PIN lock, but not sign-out', async () => {
    build = work({ pictures: [picture('scene.back')] });
    const client = new QueryClient();
    const me = { id: 'admin-a', role: 'admin', classroomMode: true, pinUnlocked: true };
    client.setQueryData(ME_KEY, me);
    const editor = <ThemeBuild id={id} onSaved={saved} />;
    const view = (node: React.ReactNode) => <QueryClientProvider client={client}>
      <I18nProvider locale="en">{node}</I18nProvider>
    </QueryClientProvider>;
    const { rerender } = render(view(editor));
    const mascot = () => screen.getByRole('textbox', { name: label('themes.build.mascot') }) as HTMLTextAreaElement;
    const note = () => screen.getByRole('textbox', { name: 'Extra words for this picture: Board scene' }) as HTMLTextAreaElement;
    await screen.findByRole('heading', { name: name.en });
    fireEvent.change(mascot(), { target: { value: 'Green squirrel' } });
    fireEvent.change(note(), { target: { value: 'Soft colours' } });
    expect(screen.getByText(label('themes.build.unsaved')).closest('[role="status"]')).toBeTruthy();
    const save = screen.getByRole('button', { name: label('themes.import.saveDraft') });
    expect(save.getAttribute('aria-disabled')).toBe('true');
    click(save);
    expect(uses(Build.saveThemeBuild)).toHaveLength(0);

    click(screen.getByRole('button', { name: label('themes.build.back') }));
    expect(navigate).toHaveBeenCalledWith({ to: '/admin/themes', search: {} });
    rerender(view(<ThemeBuild id={undefined} onSaved={saved} />));
    const list = await screen.findByRole('heading', { name: label('themes.build.heading') });
    expect(document.activeElement).toBe(list);
    click(await screen.findByRole('link', { name: 'Open Woodland Clearing' }));
    expect(navigate).toHaveBeenLastCalledWith({ to: '/admin/themes', search: { build: id } });
    rerender(view(editor));
    await screen.findByRole('heading', { name: name.en });
    expect(mascot().value).toBe('Green squirrel');
    expect(note().value).toBe('Soft colours');

    rerender(view(null));
    act(() => {
      client.setQueryData(ME_KEY, { ...me, pinUnlocked: false });
      purgeSensitive(client);
    });
    expect(screen.queryByDisplayValue('Green squirrel')).toBeNull();
    act(() => { client.setQueryData(ME_KEY, me); });
    rerender(view(editor));
    await screen.findByRole('heading', { name: name.en });
    expect(mascot().value).toBe('Green squirrel');
    expect(note().value).toBe('Soft colours');

    rerender(view(null));
    act(() => {
      client.setQueryData(ME_KEY, null);
      client.setQueryData(ME_KEY, { ...me, id: 'admin-b' });
      purgeSensitive(client);
    });
    rerender(view(editor));
    await screen.findByRole('heading', { name: name.en });
    expect(mascot().value).toBe(texts.mascot);
    expect(note().value).toBe('');
  });

  it('uses the original texts after a poll, preserves conflicts, and reloads only on request', async () => {
    build = work({ pictures: [picture('scene.back')] });
    const client = new QueryClient();
    const newTexts = { ...texts, scene: 'A seaside path' };
    api.mockImplementation(async (ep, input) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.updateThemeBuild) {
        if (input.was.scene !== newTexts.scene) throw new ApiError(409, 'CONFLICT', 'Conflict', { reason: 'BUILD_TEXTS_CHANGED' });
        build = { ...build, version: 3, texts: input.texts };
      }
      return build;
    });
    wrap(<ThemeBuild id={id} onSaved={saved} />, 'en', client);
    await screen.findByRole('heading', { name: name.en });
    const form = within(screen.getByRole('heading', { name: label('themes.build.texts') }).closest('form')!);
    const mascot = form.getByRole('textbox', { name: label('themes.build.mascot') }) as HTMLTextAreaElement;
    const save = form.getByRole('button', { name: label('themes.build.saveTexts') });
    fireEvent.change(mascot, { target: { value: 'A green squirrel' } });
    build = { ...build, texts: newTexts, version: 2 };
    act(() => { client.setQueryData(['sensitive', 'theme-builds', id], build); });
    click(save);
    expect((await form.findByText(label('themes.build.error.BUILD_TEXTS_CHANGED'))).closest('[role="status"]')).toBeTruthy();
    expect(uses(Build.updateThemeBuild)[0]?.[1]).toEqual({ id, texts: { ...texts, mascot: 'A green squirrel' }, was: texts });
    expect(mascot.value).toBe('A green squirrel');
    click(form.getByRole('button', { name: label('themes.build.loadTexts') }));
    await waitFor(() => expect(mascot.value).toBe(texts.mascot));
    expect((form.getByRole('textbox', { name: label('themes.build.scene') }) as HTMLTextAreaElement).value).toBe(newTexts.scene);
    expect(document.activeElement).toBe(save);
    fireEvent.change(mascot, { target: { value: 'A green squirrel' } });
    click(save);
    expect((await form.findByText(label('common.saved'))).closest('[role="status"]')).toBeTruthy();
    expect(screen.getAllByText(label('common.saved'))).toHaveLength(1);
    expect(uses(Build.updateThemeBuild)[1]?.[1].was).toEqual(newTexts);
  });

  it('explains beside Try again why this card is disabled until its extra words are saved', async () => {
    const scene = picture('scene.back', { state: 'ready', choice: 'own', sha, attempts: 1 });
    build = work({ pictures: [scene, picture('counter.empty')] });
    api.mockImplementation(async (ep) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.updateBuildPicture) {
        build = work({ version: 2, pictures: [{ ...scene, note: 'Soft colours' }, picture('counter.empty')] });
      }
      return build;
    });
    await detail();
    const controls = card(label('themes.build.picture.scene.back'));
    const action = 'Try again: Board scene';
    const retry = controls.getByRole('button', { name: action });
    expect(retry.getAttribute('aria-disabled')).not.toBe('true');
    click(controls.getByText('Extra words for this picture: Board scene', { selector: 'summary' }));
    fireEvent.change(controls.getByRole('textbox', { name: 'Extra words for this picture: Board scene' }), { target: { value: 'Soft colours' } });
    expect(retry.getAttribute('aria-disabled')).toBe('true');
    const note = label('themes.build.makeBlock.unsaved');
    expect(card(label('themes.build.picture.counter.empty')).getByRole('button', { name: 'Make: Empty counter piece', description: note })).toBeTruthy();
    expect(controls.getByText(note)).toBeTruthy();
    expect(controls.getByRole('button', { name: action, description: note })).toBe(retry);

    click(controls.getByRole('button', { name: 'Save extra words: Board scene' }));
    await waitFor(() => expect(retry.getAttribute('aria-disabled')).not.toBe('true'));
    expect(controls.queryByText(note)).toBeNull();
  });

  it('announces an extra-words error once beside the low card and keeps focus and the local edit', async () => {
    build = work({ pictures: [picture('mascot.idle'), picture('illustration.celebration')] });
    api.mockImplementation(async (ep) => {
      if (ep === Build.listThemeBuilds) return { builds: [build], notReady };
      if (ep === Build.updateBuildPicture) throw new ApiError(400, 'VALIDATION', 'private', { reason: 'NAME_IN_PROMPT', field: 'note' });
      return build;
    });
    await detail('tr');
    const title = tr['themes.build.picture.illustration.celebration'];
    const controls = card(title);
    click(controls.getByText(named(tr['themes.build.note'], title), { selector: 'summary' }));
    const input = controls.getByRole('textbox', { name: named(tr['themes.build.note'], title) }) as HTMLTextAreaElement;
    expect(controls.getByRole('combobox', { name: named(tr['themes.build.choice'], title) })).toBeTruthy();
    const save = controls.getByRole('button', { name: named(tr['themes.build.saveNote'], title) });
    fireEvent.change(input, { target: { value: 'Açık renkler' } });
    save.focus();
    click(save);
    const error = tr['themes.build.error.NAME_IN_FIELD'].replace('{field}', tr['themes.build.note']);
    expect((await controls.findByText(error)).closest('[role="status"][aria-atomic="true"]')).toBeTruthy();
    expect(screen.getAllByText(error)).toHaveLength(1);
    expect(document.activeElement).toBe(save);
    expect(input.value).toBe('Açık renkler');
    expect(screen.queryByText('private')).toBeNull();
  });

  it('explains a cut-off upload without saying that it cost a try', async () => {
    build = work({ pictures: [picture('mascot.idle')] });
    uploadApi.mockRejectedValue(new ApiError(400, 'VALIDATION', 'private', { reason: 'BUILD_PICTURE_CUT_OFF' }));
    await detail();
    click(card(label('themes.build.picture.mascot.idle')).getByRole('button', { name: 'Upload picture: Resting mascot' }));
    const modal = await dialog();
    fireEvent.change(modal.getByLabelText(label('themes.build.choosePicture')), {
      target: { files: [new File(['fake'], 'squirrel.webp', { type: 'image/webp' })] },
    });
    click(modal.getByRole('checkbox', { name: label('themes.build.rights') }));
    click(modal.getByRole('button', { name: label('themes.build.upload') }));
    const error = await modal.findByText(label('themes.build.error.BUILD_PICTURE_CUT_OFF'));
    expect(error.closest('[role="status"]')).toBeTruthy();
    expect(error.textContent).toMatch(/whole figure/u);
    expect(error.textContent).not.toMatch(/counted/u);
  });

  it('keeps tested button names, recovery instructions and administrator-only guidance in both languages', () => {
    for (const messages of [en, tr]) {
      expect(messages['themes.build.readiness.notTested']).toContain(messages['aiConn.testPictures'].split(':')[0]);
      expect(Object.hasOwn(messages, 'themes.build.budget')).toBe(false);
      expect(Object.hasOwn(messages, 'themes.build.changed')).toBe(false);
    }
    expect(en['themes.build.failure.cutOff']).toMatch(/ran off.*painted background.*counted.*small full figure.*upload/u);
    expect(tr['themes.build.failure.cutOff']).toMatch(/kenarından taştı.*boyalı arka plan.*hakkınızdan düştü.*ek tarif.*yükleyin/u);
    expect(en['themes.build.failure.unusable']).toMatch(/probably not plain.*counted.*Try again or upload/u);
    expect(tr['themes.build.failure.unusable']).toMatch(/muhtemelen düz değildi.*hakkınızdan düştü.*deneyin veya.*yükleyin/u);
    for (const failure of ['provider', 'budget', 'notReady'] as const) {
      expect(en[`themes.build.failure.${failure}`]).toContain('upload a picture');
      expect(tr[`themes.build.failure.${failure}`]).toContain('resim yükleyin');
    }
    expect(en['aiConn.pictures.intro']).toContain('Administrators can make them now');
    expect(tr['aiConn.pictures.intro']).toContain('Yöneticiler artık');
    expect(en['aiConn.pictures.teachersHint']).toContain('even with this setting on');
    expect(tr['aiConn.pictures.teachersHint']).toContain('ayar açık olsa bile');
    expect(tr['themes.build.privacy']).toContain('ek tarif');
  });

  it('documents the actual workflow and leaves the joined browser checks open', () => {
    for (const lang of ['en', 'tr'] as const) {
      const messages = lang === 'en' ? en : tr;
      const admin = readFileSync(`docs/guides/${lang}/admin.md`, 'utf8');
      const teacher = readFileSync(`docs/guides/${lang}/teacher.md`, 'utf8');
      for (const field of ['picture.mascot.idle', 'upload', 'choice.none', 'saveNote', 'stop'] as const) {
        expect(admin).toContain(`**${messages[`themes.build.${field}`]}**`);
      }
      expect(admin).toContain(`**${messages['themes.import.saveDraft']}**`);
      expect(admin).toMatch(/24 (pictures|resim)/u);
      expect(admin).toMatch(/60 (pictures|resim)/u);
      expect(teacher).toContain(lang === 'en' ? 'reopen it when the pictures are ready' : 'resimler hazır olunca yeniden açın');
    }
    expect(readFileSync('docs/ROADMAP.md', 'utf8')).toContain('- [ ] Run the joined S61/S62 fake-provider flow');
  });

  it.each(['explorer', 'football', 'popstage'] as const)('uses neutral strip placement for an own scene on %s without touching its base', (base) => {
    const original = THEMES[base];
    const built = definitionFromPackage({ ...pkg, base, pictures: { 'scene.back': { file: 'assets/scene.back.webp' },
      'scene.strip': { file: 'assets/scene.strip.webp' } }, assetHashes: { 'scene.back': sha, 'scene.strip': sha } }, 'enabled');
    expect(built?.pictures['scene.strip']).toContain('/theme-assets/');
    expect(built?.stripPosition).toBeUndefined();
    expect(built?.stripStrength).toBeUndefined();
    expect(definitionFromPackage({ ...pkg, base }, 'enabled')?.stripPosition).toBe(original.stripPosition);
  });

  it('has no axe violations in the Turkish editor and preview (jsdom cannot measure contrast)', async () => {
    build = work({ pictures: [picture('mascot.idle'), picture('scene.back'), picture('scene.strip')] });
    await detail('tr');
    const editor = screen.getByRole('region', { name: name.tr });
    const results = await axe.run(editor, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations).toEqual([]);
  });
});
