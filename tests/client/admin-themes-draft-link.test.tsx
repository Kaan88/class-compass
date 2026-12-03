// @vitest-environment jsdom
/**
 * S56h (D-351; THM-13): Admin → Themes opened from a theme approval email or notice (`?draft=<key>`). The
 * draft's preview opens with keyboard focus on its heading and the draft's Enable and Delete beside it; the
 * parameter then leaves the address, so the administrator's own delete is not reported as "no longer here".
 * A link to a theme that is already gone says so. Fictional data only.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CustomThemeSummary } from '../../src/shared/contracts/themes.ts';
import type { Locale } from '../../src/shared/i18n/index.ts';
import { en, tr } from '../messages.ts';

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

vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/api.ts')>()),
  call: vi.fn(async (ep: { path: string; method: string }, input: Record<string, unknown>) => {
    calls.push({ path: ep.path, method: ep.method, input });
    if (ep.path === '/api/admin/themes' && ep.method === 'GET') return { themes, limit: 10 };
    if (ep.path === '/api/admin/themes/:key' && ep.method === 'GET') return { package: PACKAGE };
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
}));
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

const wrap = (locale: Locale) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <I18nProvider locale={locale}>
      <ThemesPage />
    </I18nProvider>
  </QueryClientProvider>
);

afterEach(() => {
  cleanup();
  calls.length = 0;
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
    expect(screen.getByTestId('theme-package-preview')).toBeTruthy();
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
  });

  it.each([['en', en], ['tr', tr]] as const)('a link to a theme that is already gone says so and opens nothing (%s)', async (locale, messages) => {
    themes = [summary({ key: 'another-theme' })];
    search = { draft: KEY };
    render(wrap(locale));
    expect(await screen.findByText(messages['themes.draftGone'].replace('{key}', KEY))).toBeTruthy();
    expect(screen.queryByTestId('theme-package-preview')).toBeNull();
    expect(calls.some((c) => c.path === '/api/admin/themes/:key' && c.method === 'GET')).toBe(false);
    expect(navigations).toEqual([{ to: '/admin/themes', search: {}, replace: true, resetScroll: false }]);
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
