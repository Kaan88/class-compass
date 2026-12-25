// @vitest-environment jsdom
/**
 * S56h (D-351; THM-13): Admin → Themes opened from a theme approval email or notice (`?draft=<key>`). The
 * draft's preview opens with keyboard focus on its heading and the draft's Enable and Delete beside it; the
 * parameter then leaves the address, so the administrator's own delete is not reported as "no longer here".
 * A link to a theme that is already gone says so. Whether the theme is there is the server's answer, never a
 * cached list (review fix: a list fetched before the proposal lacks the draft). After a decision from the
 * preview the keyboard focus lands on a heading, not on the page body. Fictional data only.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CustomThemeSummary } from '../../src/shared/contracts/themes.ts';
import type { Locale } from '../../src/shared/i18n/index.ts';
import { SELECTABLE_THEME_KEYS, SKELETON_KEYS, THEME_KEYS } from '../../src/shared/themes.ts';
import { en, tr } from '../messages.ts';

// One key is always a hidden skeleton here, also once S57 has finished them all (tests/theme-state.ts).
vi.mock('../../src/shared/themes.ts', async (load) => (await import('../theme-state.ts')).themeState(await load(), 'popstage', 'skeleton'));

const OCEAN = JSON.parse(readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'examples', 'ocean.theme.json'), 'utf8')) as Record<string, unknown>;
const KEY = 'teacher-autumn';
const PACKAGE = { ...OCEAN, key: KEY, name: { en: 'Autumn Leaves', tr: 'Sonbahar Yaprakları' } };

const calls: Array<{ path: string; method: string; input: Record<string, unknown> }> = [];
const navigations: unknown[] = [];
let search: { draft?: string } = {};
let themes: CustomThemeSummary[] = [];

const summary = (extra: Partial<CustomThemeSummary> = {}): CustomThemeSummary => ({
  key: KEY,
  status: 'draft',
  name: { en: 'Autumn Leaves', tr: 'Sonbahar Yaprakları' },
  base: 'ocean' as CustomThemeSummary['base'],
  classCount: 0,
  board: false,
  warnings: 0,
  bytes: 1000,
  createdAt: Date.UTC(2026, 11, 3, 9),
  updatedAt: Date.UTC(2026, 11, 3, 9),
  proposedBy: { id: 'u-deniz', name: 'Deniz Öğretmen' },
  ...extra,
});

vi.mock('../../src/client/lib/api.ts', async (importOriginal) => {
  const api = await importOriginal<typeof import('../../src/client/lib/api.ts')>();
  return {
    ...api,
    call: vi.fn(async (ep: { path: string; method: string }, input: Record<string, unknown>) => {
      calls.push({ path: ep.path, method: ep.method, input });
      if (ep.path === '/api/admin/themes' && ep.method === 'GET') return { themes, limit: 10 };
      if (ep.path === '/api/admin/themes/:key' && ep.method === 'GET') {
        const found = themes.find((x) => x.key === input.key);
        if (!found) throw new api.ApiError(404, 'NOT_FOUND', 'Theme not found');
        return { summary: found, package: PACKAGE };
      }
      if (ep.path === '/api/admin/themes/:key/enable') {
        themes = themes.map((x) => (x.key === input.key ? { ...x, status: 'enabled' } : x));
        return themes.find((x) => x.key === input.key);
      }
      if (ep.path === '/api/admin/themes/:key' && ep.method === 'DELETE') {
        themes = themes.filter((x) => x.key !== input.key);
        return { ok: true, movedClasses: 0, movedBoard: false };
      }
      return new Promise(() => undefined);
    }),
  };
});
const toasts: Array<{ message: string; kind?: string }> = [];
vi.mock('../../src/client/lib/toast.ts', async (importOriginal) => {
  const toast = await importOriginal<typeof import('../../src/client/lib/toast.ts')>();
  return {
    ...toast,
    showToast: (x: Parameters<typeof toast.showToast>[0]) => {
      toasts.push(x);
      return toast.showToast(x);
    },
  };
});
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useSearch: () => search,
  useNavigate: () => (to: { search?: { draft?: string } }) => {
    navigations.push(to);
    search = to.search ?? {};
    return Promise.resolve();
  },
}));

const { ThemesPage } = await import('../../src/client/routes/admin/Themes.tsx');
const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');
const { ADMIN } = await import('../../src/client/routes/admin/Admin.tsx');

/** A query client whose themes list was fetched earlier (still fresh: the page does not fetch it on mount). */
const cachedClient = (list: CustomThemeSummary[]) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  qc.setQueryData([...ADMIN, 'themes'], { themes: list, limit: 10 });
  return qc;
};

const wrap = (locale: Locale, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => (
  <QueryClientProvider client={client}>
    <I18nProvider locale={locale}>
      <ThemesPage />
    </I18nProvider>
  </QueryClientProvider>
);

afterEach(() => {
  cleanup();
  calls.length = 0;
  toasts.length = 0;
  navigations.length = 0;
  search = {};
  themes = [];
});

describe('Admin → Themes from a theme approval link (S56h, D-351)', () => {
  it.each([['en', en], ['tr', tr]] as const)('opens the draft with focus on its heading and its decision buttons, then clears the link (%s)', async (locale, messages) => {
    themes = [summary()];
    search = { draft: KEY };
    render(wrap(locale));
    const preview = await screen.findByTestId('theme-package-preview');
    const heading = within(preview).getByRole('heading', { level: 3, name: new RegExp(locale === 'en' ? 'Autumn Leaves' : 'Sonbahar Yaprakları', 'u') });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    const decide = within(preview).getByRole('group', { name: messages['themes.preview.decide'] });
    expect(within(decide).getByRole('button', { name: messages['themes.action.enable'] })).toBeTruthy();
    expect(within(decide).getByRole('button', { name: new RegExp(messages['themes.action.delete'], 'u') })).toBeTruthy();
    expect(navigations).toEqual([{ to: '/admin/themes', search: {}, replace: true, resetScroll: false }]);
    expect(screen.queryByText(messages['themes.draftGone'].replace('{key}', KEY))).toBeNull();
  });

  it('enabling from the preview approves the draft; the decision buttons then go', async () => {
    themes = [summary()];
    search = { draft: KEY };
    render(wrap('en'));
    const enable = await screen.findByTestId('theme-preview-enable');
    fireEvent.click(enable);
    await waitFor(() => expect(calls.some((c) => c.path === '/api/admin/themes/:key/enable' && c.input.key === KEY)).toBe(true));
    await waitFor(() => expect(screen.queryByTestId('theme-preview-decide')).toBeNull());
    const preview = screen.getByTestId('theme-package-preview');
    // The focused Enable button has gone: the focus is back on the preview's heading, not on the page body.
    expect(document.activeElement).toBe(within(preview).getByRole('heading', { level: 3, name: /Autumn Leaves/u }));
  });

  it("the administrator's own delete from the preview is not reported as a theme that is gone", async () => {
    themes = [summary()];
    search = { draft: KEY };
    render(wrap('en'));
    fireEvent.click(await screen.findByTestId('theme-preview-delete'));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: KEY } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: en['themes.action.delete'] }));
    });
    await waitFor(() => expect(calls.some((c) => c.path === '/api/admin/themes/:key' && c.method === 'DELETE')).toBe(true));
    await waitFor(() => expect(screen.getByText(en['themes.imported.empty'])).toBeTruthy());
    expect(screen.queryByTestId('theme-package-preview')).toBeNull();
    expect(screen.queryByText(en['themes.draftGone'].replace('{key}', KEY))).toBeNull();
    // The preview and its Delete button have gone: the focus is on the custom themes heading.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: en['themes.imported.heading'] })));
  });

  it.each([['en', en], ['tr', tr]] as const)('a link to a theme that is already gone says so and opens nothing (%s)', async (locale, messages) => {
    themes = [summary({ key: 'another-theme' })];
    search = { draft: KEY };
    render(wrap(locale));
    expect(await screen.findByText(messages['themes.draftGone'].replace('{key}', KEY))).toBeTruthy();
    expect(screen.queryByTestId('theme-package-preview')).toBeNull();
    // The server said "not found": no error toast on top of the warning.
    expect(toasts.filter((x) => x.kind === 'error')).toEqual([]);
    expect(navigations).toEqual([{ to: '/admin/themes', search: {}, replace: true, resetScroll: false }]);
  });

  it('opens a draft proposed after the themes list was fetched (a cached list without it)', async () => {
    themes = [summary()];
    search = { draft: KEY };
    render(wrap('en', cachedClient([])));
    const preview = await screen.findByTestId('theme-package-preview');
    await waitFor(() => expect(document.activeElement).toBe(within(preview).getByRole('heading', { level: 3, name: /Autumn Leaves/u })));
    expect(within(preview).getByTestId('theme-preview-decide')).toBeTruthy();
    expect(screen.queryByText(en['themes.draftGone'].replace('{key}', KEY))).toBeNull();
    // The table catches up: the new draft's row appears.
    expect(await screen.findByTestId(`theme-proposed-${KEY}`)).toBeTruthy();
  });

  it('says a draft is gone when the cached list still holds it but the server deleted it', async () => {
    themes = [];
    search = { draft: KEY };
    render(wrap('en', cachedClient([summary()])));
    expect(await screen.findByText(en['themes.draftGone'].replace('{key}', KEY))).toBeTruthy();
    expect(screen.queryByTestId('theme-package-preview')).toBeNull();
    expect(toasts.filter((x) => x.kind === 'error')).toEqual([]);
    await waitFor(() => expect(screen.getByText(en['themes.imported.empty'])).toBeTruthy());
  });

  it('a delete from the table also leaves the focus on the custom themes heading', async () => {
    themes = [summary()];
    render(wrap('en'));
    await screen.findByText('Autumn Leaves');
    const deletes = screen.getAllByRole('button', { name: new RegExp(en['themes.action.delete'], 'u') });
    fireEvent.click(deletes[deletes.length - 1]!);
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: KEY } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: en['themes.action.delete'] }));
    });
    await waitFor(() => expect(screen.getByText(en['themes.imported.empty'])).toBeTruthy());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: en['themes.imported.heading'] })));
  });

  it('after an enable from the linked preview, a preview opened later from the table leaves the focus on its button (review fix)', async () => {
    themes = [summary()];
    search = { draft: KEY };
    render(wrap('en'));
    fireEvent.click(await screen.findByTestId('theme-preview-enable'));
    await waitFor(() => expect(screen.queryByTestId('theme-preview-decide')).toBeNull());
    fireEvent.click(within(screen.getByTestId('theme-package-preview')).getByRole('button', { name: en['themes.preview.close'] }));
    expect(screen.queryByTestId('theme-package-preview')).toBeNull();
    const previews = screen.getAllByRole('button', { name: en['themes.action.preview'] });
    const button = previews[previews.length - 1]!;
    button.focus();
    fireEvent.click(button);
    const preview = await screen.findByTestId('theme-package-preview');
    await act(async () => undefined);
    expect(document.activeElement).toBe(button);
    expect(within(preview).queryByTestId('theme-preview-state')).toBeNull();
  });

  it.each([
    ['en', 'enabled', en],
    ['tr', 'enabled', tr],
    ['en', 'disabled', en],
  ] as const)('a link to a theme that was already decided says so in the preview (%s, %s; review fix)', async (locale, status, messages) => {
    themes = [summary({ status })];
    search = { draft: KEY };
    render(wrap(locale));
    const preview = await screen.findByTestId('theme-package-preview');
    expect(within(preview).queryByTestId('theme-preview-decide')).toBeNull();
    expect(within(preview).getByTestId('theme-preview-state').textContent).toBe(messages[`notifications.admin.themeState.${status}`]);
  });

  it('after an enable from the linked preview the preview says the theme is enabled', async () => {
    themes = [summary()];
    search = { draft: KEY };
    render(wrap('en'));
    fireEvent.click(await screen.findByTestId('theme-preview-enable'));
    expect((await screen.findByTestId('theme-preview-state')).textContent).toBe(en['notifications.admin.themeState.enabled']);
  });

  it('a preview opened from the table takes no focus and shows no decision buttons', async () => {
    themes = [summary()];
    render(wrap('en'));
    await screen.findByText('Autumn Leaves');
    const previews = screen.getAllByRole('button', { name: en['themes.action.preview'] });
    fireEvent.click(previews[previews.length - 1]!);
    const preview = await screen.findByTestId('theme-package-preview');
    expect(within(preview).queryByTestId('theme-preview-decide')).toBeNull();
    expect(document.activeElement).not.toBe(within(preview).getByRole('heading', { level: 3, name: /Autumn Leaves/u }));
    expect(navigations).toEqual([]);
  });
});

describe('Admin → Themes and built-in keys (S56g, D-321)', () => {
  it.each([['en', en], ['tr', tr]] as const)('lists only finished built-in themes, and a package whose key a finished built-in has can only be previewed, exported or deleted (%s)', async (locale, messages) => {
    themes = [summary({ key: 'explorer', status: 'enabled' }), summary({ status: 'enabled' })];
    render(wrap(locale));
    expect((await screen.findByTestId('theme-builtin-key-explorer')).textContent).toBe(messages['themes.builtinKey']);
    // One Disable button: the other package's. No Enable for either.
    expect(screen.getAllByRole('button', { name: messages['themes.action.disable'] })).toHaveLength(1);
    expect(screen.queryByTestId('theme-enable-explorer')).toBeNull();
    expect(screen.getAllByRole('button', { name: new RegExp(messages['themes.action.delete'], 'u') })).toHaveLength(2);
    for (const key of SELECTABLE_THEME_KEYS) expect(screen.getByTestId(`theme-preview-${key}`)).toBeTruthy();
    for (const key of SKELETON_KEYS) expect(screen.queryByTestId(`theme-preview-${key}`)).toBeNull();
  });

  it('a link to a waiting draft of such a key says why it cannot be enabled and still offers Delete', async () => {
    themes = [summary({ key: 'explorer' })];
    search = { draft: 'explorer' };
    render(wrap('en'));
    const decide = await screen.findByTestId('theme-preview-decide');
    expect(decide.textContent).toContain(en['themes.builtinKey']);
    expect(within(decide).queryByTestId('theme-preview-enable')).toBeNull();
    expect(within(decide).getByTestId('theme-preview-delete')).toBeTruthy();
  });

  it.each([['en', en], ['tr', tr]] as const)('deleting a package under any built-in’s key, finished or a hidden skeleton, warns that it cannot be imported again; another package’s dialog does not (%s)', async (locale, messages) => {
    expect(SKELETON_KEYS).toContain('popstage');
    for (const key of [KEY, ...THEME_KEYS]) {
      themes = [summary({ key, status: 'enabled' })];
      render(wrap(locale));
      fireEvent.click(await screen.findByRole('button', { name: new RegExp(messages['themes.action.delete'], 'u') }));
      const text = (await screen.findByRole('alertdialog')).textContent;
      expect(text.includes(messages['themes.delete.reservedKey'].replace('{key}', key))).toBe(key !== KEY);
      cleanup();
    }
  });

  it.each(['enabled', 'disabled'] as const)('a package stored under a hidden skeleton’s key is an ordinary imported theme (%s): no note, Disable or Enable as usual', async (status) => {
    expect(SKELETON_KEYS).toContain('popstage');
    themes = SKELETON_KEYS.map((key) => summary({ key, status }));
    render(wrap('en'));
    await waitFor(() => expect(screen.queryAllByRole('button', { name: new RegExp(en['themes.action.delete'], 'u') })).toHaveLength(SKELETON_KEYS.length));
    for (const key of SKELETON_KEYS) expect(screen.queryByTestId(`theme-builtin-key-${key}`), key).toBeNull();
    expect(screen.queryAllByRole('button', { name: en['themes.action.disable'] })).toHaveLength(themes.filter((x) => x.status === 'enabled').length);
    expect(screen.queryAllByRole('button', { name: en['themes.action.enable'] })).toHaveLength(themes.filter((x) => x.status === 'disabled').length);
  });
});
