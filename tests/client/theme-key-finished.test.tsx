// @vitest-environment jsdom
/**
 * S56g (D-321; THM-2, THM-3): what S57f brings to the client when it deletes `strawberry-milk` from
 * `SKELETON_KEYS`: the finished built-in wins over a package stored under its key, on every screen and in
 * every picker. The same key while the built-in is a skeleton: theme-key-skeleton.test.tsx. Fictional data only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setDisplay } from '../../src/client/lib/display.ts';
import { installThemeStyles, STYLE_ELEMENT_ID } from '../../src/client/themes/css.ts';
import { definitionFromPackage, previewKey, registerThemePackage, resetThemeLoader } from '../../src/client/themes/custom.tsx';
import { getCustomTheme, removeCustomTheme, setCustomTheme, THEMES, themeOf } from '../../src/client/themes/registry.ts';
import { ThemePicker } from '../../src/client/ui/ThemePreview.tsx';
import { DEFAULT_THEME, isSelectableTheme } from '../../src/shared/themes.ts';
import { en } from '../messages.ts';

vi.mock('../../src/shared/themes.ts', async (load) => (await import('../theme-state.ts')).themeState(await load(), 'strawberry-milk', 'finished'));
vi.mock('@tanstack/react-router', async (load) => ({ ...(await load<typeof import('@tanstack/react-router')>()), useSearch: () => ({}) }));
const { ClassesPage } = await import('../../src/client/routes/admin/School.tsx');
const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');

const KEY = 'strawberry-milk';
const PACKAGE: Record<string, any> = { ...(JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'docs', 'examples', 'ocean.theme.json'), 'utf8')) as Record<string, any>), key: KEY, name: { en: 'Our milk', tr: 'Bizim süt' } };

/** What the server answers, by path; `packages`: the enabled ones. */
let packages: unknown[] = [];
let classes: unknown[] = [];
let publicPackage: () => Promise<Response> = async () => json({ error: { code: 'NOT_FOUND', message: 'Theme not found' } }, 404);
const asked: string[] = [];
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    if (url.startsWith('/api/themes/custom/')) return publicPackage();
    if (url.startsWith('/api/themes/available')) return json({ themes: packages });
    if (url.startsWith('/api/admin/years')) return json({ years: [{ id: YEAR, name: '2026–2027', startsOn: '2026-09-01', endsOn: '2027-06-30', archived: false, terms: [] }] });
    if (url.startsWith('/api/admin/classes')) return json({ classes });
    return json({});
  });
});
afterEach(() => {
  cleanup();
  setDisplay({ theme: DEFAULT_THEME });
  removeCustomTheme(KEY);
  removeCustomTheme(previewKey(KEY));
  resetThemeLoader();
  vi.unstubAllGlobals();
  packages = [];
  classes = [];
  publicPackage = async () => json({ error: { code: 'NOT_FOUND', message: 'Theme not found' } }, 404);
  asked.length = 0;
});

const YEAR = '00000000-0000-7000-8000-0000000000a1';
const schoolClass = (themeAvailable: boolean) => ({
  id: '00000000-0000-7000-8000-0000000000a2',
  schoolYearId: YEAR,
  name: '3-A',
  grade: 3,
  theme: KEY,
  themeAvailable,
  timezone: null,
  soundsEnabled: true,
  animationsEnabled: true,
  simpleLook: false,
  mainLanguage: 'en',
  secondLanguageEnabled: false,
  studentPageMainLanguage: null,
  studentPageSecondLanguageEnabled: null,
  soundVolume: 80,
  quoteEnabled: true,
  timeUpSound: 'voice',
  archived: false,
  yearArchived: false,
  studentCount: 12,
});
const wrap = (node: ReactNode, locale: 'en' | 'tr' = 'en') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <I18nProvider locale={locale}>{node}</I18nProvider>
    </QueryClientProvider>,
  );
/** The large preview in the class editor of a class that stores the key. */
async function editorPreview(themeAvailable: boolean) {
  classes = [schoolClass(themeAvailable)];
  wrap(<ClassesPage />);
  fireEvent.click(await screen.findByRole('button', { name: en['common.edit'] }));
  const dialog = await screen.findByRole('dialog');
  const preview = () => dialog.querySelector<HTMLElement>('.cc-theme-details .cc-preview')!;
  return { preview };
}
/** The page background a screen gets from the stylesheet for the display's theme. */
const pageBg = () => getComputedStyle(document.documentElement).getPropertyValue('--cc-bg').trim().toLowerCase();
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

describe('a finished built-in theme wins over a stored package of its key (S56g, D-321)', () => {
  it('a screen draws the built-in at once and never asks for the package', async () => {
    expect(isSelectableTheme(KEY)).toBe(true);
    publicPackage = async () => json(PACKAGE, 200, { etag: '"strawberry-milk-1"' });
    installThemeStyles();
    act(() => setDisplay({ theme: KEY }));
    await settle();
    expect(asked).toEqual([]);
    expect(themeOf(KEY).colors).toBe(THEMES[KEY].colors);
    expect(pageBg()).toBe(THEMES[KEY].colors.bg);
    expect(document.getElementById(STYLE_ELEMENT_ID)!.textContent!.split(`[data-theme='${KEY}'] {`)).toHaveLength(2);
  });

  it('the package never becomes a live theme; it can still be previewed', () => {
    expect(definitionFromPackage(PACKAGE, 'enabled')).toBeNull();
    expect(registerThemePackage(PACKAGE, 'enabled')).toBeNull();
    expect(getCustomTheme(KEY)).toBeUndefined();
    expect(() => setCustomTheme({ ...THEMES[DEFAULT_THEME], key: KEY })).toThrow(/built-in/u);
    expect(definitionFromPackage(PACKAGE, 'preview')?.key).toBe(previewKey(KEY));
  });

  it('pickers offer the built-in once, also when an older server still offers the package', async () => {
    packages = [PACKAGE];
    wrap(<ThemePicker label="Theme" value={KEY} onChange={() => undefined} />);
    await vi.waitFor(() => expect(asked).toContain('/api/themes/available'));
    await settle();
    expect(screen.getAllByTestId(`theme-option-${KEY}`)).toHaveLength(1);
    expect(screen.getByTestId(`theme-option-${KEY}`).textContent).toContain(en['theme.strawberry-milk']);
  });

  it('the class editor previews the built-in', async () => {
    const { preview } = await editorPreview(true);
    expect(preview().dataset.theme).toBe(KEY);
    expect(preview().textContent).toContain(en['theme.strawberry-milk']);
  });
});
