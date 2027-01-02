// @vitest-environment jsdom
/**
 * An imported theme on the client (D-158, S56g; THM-2, THM-3): before the package has loaded and without a connection
 * the default theme is drawn, then the package. The loader and the stylesheet are the ones every entry installs
 * (classroom, student page, board, scorer). A package under a built-in's key: theme-key-builtin.test.tsx.
 * Fictional data only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setDisplay } from '../../src/client/lib/display.ts';
import { playEvent, sounds } from '../../src/client/themes/index.tsx';
import { allThemesCss, installThemeStyles } from '../../src/client/themes/css.ts';
import { previewKey, registerThemePackage, resetThemeLoader } from '../../src/client/themes/custom.tsx';
import { getCustomTheme, pickerThemes, removeCustomTheme, THEMES, themeOf } from '../../src/client/themes/registry.ts';
import { ThemePicker } from '../../src/client/ui/ThemePreview.tsx';
import { DEFAULT_THEME } from '../../src/shared/themes.ts';
import { en, tr } from '../messages.ts';

vi.mock('@tanstack/react-router', async (load) => ({ ...(await load<typeof import('@tanstack/react-router')>()), useSearch: () => ({}) }));
const { ClassesPage } = await import('../../src/client/routes/admin/School.tsx');
const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');

const KEY = 'our-milk';
const PACKAGE: Record<string, any> = { ...(JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'docs', 'examples', 'harbour.theme.json'), 'utf8')) as Record<string, any>), key: KEY, name: { en: 'Our milk', tr: 'Bizim süt' } };
const PACKAGE_BG = PACKAGE.colors.bg as string;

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
  vi.restoreAllMocks();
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
  return { dialog, preview };
}
/** The page background a screen gets from the stylesheet for the display's theme. */
const pageBg = () => getComputedStyle(document.documentElement).getPropertyValue('--cc-bg').trim().toLowerCase();
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

describe('an imported theme (D-158, S56g)', () => {
  it('keeps the default colours but not its audio while loading, then uses the package cues (D-363)', async () => {
    let arrive: (r: Response) => void = () => undefined;
    publicPackage = () => new Promise((r) => (arrive = r));
    installThemeStyles();
    const played = vi.spyOn(sounds, 'play').mockReturnValue(true);
    act(() => setDisplay({ theme: KEY, classSounds: true, deviceSounds: true, soundVolume: 80 }));
    // First load: the class list names the key, the package is on its way.
    expect(document.documentElement.dataset.theme).toBe(KEY);
    expect(asked).toEqual([`/api/themes/custom/${KEY}?pair=2`]);
    expect(themeOf(KEY).key).toBe(DEFAULT_THEME);
    expect(pageBg()).toBe(THEMES[DEFAULT_THEME].colors.bg);
    expect(playEvent('tap')).toBe(false);
    expect(played).not.toHaveBeenCalled();
    arrive(json(PACKAGE, 200, { etag: '"our-milk-1"' }));
    await vi.waitFor(() => expect(getCustomTheme(KEY)).toBeDefined());
    expect(themeOf(KEY).custom?.labels.name.en).toBe('Our milk');
    expect(pageBg()).toBe(PACKAGE_BG);
    expect(played).not.toHaveBeenCalled();
    expect(playEvent('tap')).toBe(true);
    expect(played.mock.calls[0]?.[0]).toBe(getCustomTheme(KEY)?.sounds?.tap);
  });

  it('a stalled first load allows the default sound test after ten seconds, then uses the late theme (D-363)', async () => {
    vi.useFakeTimers();
    let arrive: (r: Response) => void = () => undefined;
    publicPackage = () => new Promise((r) => (arrive = r));
    installThemeStyles();
    const played = vi.spyOn(sounds, 'play').mockReturnValue(true);
    try {
      act(() => setDisplay({ theme: KEY, classSounds: true, deviceSounds: true, soundVolume: 80 }));
      await vi.advanceTimersByTimeAsync(9_999);
      expect(playEvent('soundTest')).toBe(false);
      expect(played).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(getCustomTheme(KEY)).toBeUndefined();
      expect(playEvent('soundTest')).toBe(true);
      expect(played.mock.calls[0]?.[0]).toBe(THEMES[DEFAULT_THEME].sounds?.soundTest);
      expect(asked).toEqual([`/api/themes/custom/${KEY}?pair=2`]);
    } finally {
      vi.useRealTimers();
    }

    arrive(json(PACKAGE));
    await vi.waitFor(() => expect(getCustomTheme(KEY)).toBeDefined());
    expect(pageBg()).toBe(PACKAGE_BG);
    expect(playEvent('soundTest')).toBe(true);
    expect(played.mock.calls[1]?.[0]).toBe(getCustomTheme(KEY)?.sounds?.soundTest);
  });

  it('without a connection a cached class list shows the default theme', async () => {
    publicPackage = () => Promise.reject(new TypeError('Failed to fetch'));
    installThemeStyles();
    act(() => setDisplay({ theme: KEY }));
    await settle();
    expect(asked).toEqual([`/api/themes/custom/${KEY}?pair=2`]);
    expect(themeOf(KEY).key).toBe(DEFAULT_THEME);
    expect(pageBg()).toBe(THEMES[DEFAULT_THEME].colors.bg);
  });

  it('the stylesheet has a block for the key once the package is there', () => {
    const blocks = (key: string) => allThemesCss().split(`[data-theme='${key}'] {`).length - 1;
    expect(blocks(KEY)).toBe(0);
    registerThemePackage(PACKAGE, 'enabled');
    expect(blocks(KEY)).toBe(1);
  });

  it('pickers offer it once, under its own name, while the server offers it; not at all without a package', async () => {
    expect(pickerThemes().map((d) => d.key)).not.toContain(KEY);
    packages = [PACKAGE];
    wrap(<ThemePicker label="Theme" value={KEY} onChange={() => undefined} />);
    const option = await screen.findByTestId(`theme-option-${KEY}`);
    expect(screen.getAllByTestId(`theme-option-${KEY}`)).toHaveLength(1);
    expect(option.getAttribute('aria-checked')).toBe('true');
    expect(option.textContent).toContain('Our milk');
    expect(pickerThemes().filter((d) => d.key === KEY)).toHaveLength(1);
  });

  it('the class editor previews the stored package while it is served', async () => {
    packages = [PACKAGE];
    const { preview } = await editorPreview(true);
    await vi.waitFor(() => expect(preview().dataset.theme).toBe(KEY));
    expect(preview().textContent).toContain('Our milk');
  });

  it('the class editor previews the default theme when the key cannot be used, like the note above it', async () => {
    const { dialog, preview } = await editorPreview(false);
    expect(preview().dataset.theme).toBe(DEFAULT_THEME);
    expect(within(dialog).getByTestId('theme-picker-off').textContent).toContain(en['themes.off.picker'].replace('{key}', KEY));
    // Also when this page still holds a package the school has disabled since.
    act(() => void registerThemePackage(PACKAGE, 'enabled'));
    expect(preview().dataset.theme).toBe(DEFAULT_THEME);
  });

  it.each([['en', en, /switched off|enabled again/iu], ['tr', tr, /kapalı|açıldığında/iu]] as const)('the note on a choice that cannot be used does not promise that the theme can be enabled again (%s)', (locale, messages, promise) => {
    wrap(<ThemePicker label="Theme" value={KEY} onChange={() => undefined} switchedOff />, locale);
    const note = screen.getByTestId('theme-picker-off').textContent ?? '';
    expect(note).toContain(messages['themes.off.picker'].replace('{key}', KEY));
    expect(note).not.toMatch(promise);
  });
});
