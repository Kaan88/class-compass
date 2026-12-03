// @vitest-environment jsdom
/**
 * Simple look on the client (S56f, D-330, THM-7): `setDisplay({ simpleLook })` marks <html> with
 * `data-deco="calm"`; the Display switch shows only for a picture theme until S58a (an old theme or an
 * imported package draws the same at every level, so the switch would do nothing for it), and saving
 * it sends `simpleLook` through `setClassDisplay`. Fictional data only.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MyContext } from '../../src/shared/contracts/school.ts';
import { THEME_KEYS } from '../../src/shared/themes.ts';
import { getDisplay, setDisplay } from '../../src/client/lib/display.ts';
import { THEMES, removeCustomTheme, setCustomTheme } from '../../src/client/themes/registry.ts';
import { simpleLookApplies } from '../../src/client/themes/simpleLook.ts';
import type { ThemeDefinition } from '../../src/client/themes/types.ts';
import { en } from '../messages.ts';

const calls = vi.hoisted(() => [] as Array<{ path: string; body: unknown }>);
vi.mock('../../src/client/lib/api.ts', async (orig) => {
  const real = await orig<typeof import('../../src/client/lib/api.ts')>();
  return {
    ...real,
    call: async (ep: { path: string }, body: unknown) => {
      calls.push({ path: ep.path, body });
      return {};
    },
  };
});
const { ClassDisplaySection } = await import('../../src/client/routes/teacher/ClassDisplay.tsx');

const PICTURE_KEY = 'simple-look-fixture';
/** A stand-in picture theme: S56a gives definitions a `pictures` map; the switch only asks whether one is there. */
const pictureTheme = { ...THEMES.explorer, key: PICTURE_KEY, pictures: { 'scene.back': '/assets/scene-back.webp' } } as ThemeDefinition;

afterEach(() => {
  cleanup();
  removeCustomTheme(PICTURE_KEY);
  setDisplay({ simpleLook: false });
  calls.length = 0;
});

const ctx = (theme: string, simpleLook: boolean): MyContext => ({
  id: 'ctx-1',
  classId: 'class-1',
  className: '3-A',
  subjectId: 'subject-en',
  subjectName: { en: 'English', tr: 'İngilizce' },
  theme,
  chosenTheme: theme,
  timezone: 'Europe/Istanbul',
  soundsEnabled: true,
  animationsEnabled: true,
  simpleLook,
  mainLanguage: 'en',
  secondLanguageEnabled: false,
  studentPageMainLanguage: null,
  studentPageSecondLanguageEnabled: null,
  soundVolume: 80,
  quoteEnabled: true,
  timeUpSound: 'voice',
  modules: {} as MyContext['modules'],
});
const wrap = (node: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);
const simpleSwitch = () => screen.queryByRole('switch', { name: en['classDisplay.simpleLook'] });

describe('Simple look display state (THM-7, D-330)', () => {
  it('marks <html> with data-deco: calm while on, the theme\'s own level otherwise', () => {
    setDisplay({});
    expect(getDisplay().simpleLook).toBe(false);
    expect(document.documentElement.dataset.deco).toBe('theme');
    setDisplay({ simpleLook: true });
    expect(document.documentElement.dataset.deco).toBe('calm');
    setDisplay({ simpleLook: false });
    expect(document.documentElement.dataset.deco).toBe('theme');
  });
});

describe('Simple look switch (THM-7, D-330)', () => {
  it('applies to picture themes only until S58a: every built-in today is an old theme', () => {
    for (const key of THEME_KEYS) expect(simpleLookApplies(THEMES[key])).toBe(false);
    expect(simpleLookApplies(pictureTheme)).toBe(true);
  });

  it('is hidden on Class settings for an old theme', () => {
    wrap(<ClassDisplaySection ctx={ctx('explorer', false)} hasClip={false} />);
    expect(screen.getByRole('switch', { name: en['classDisplay.animations'] })).toBeTruthy();
    expect(simpleSwitch()).toBeNull();
  });

  it('shows for a picture theme with its hint and its state, and saves simpleLook', async () => {
    setCustomTheme(pictureTheme);
    wrap(<ClassDisplaySection ctx={ctx(PICTURE_KEY, false)} hasClip={false} />);
    const sw = simpleSwitch();
    expect(sw).toBeTruthy();
    expect((sw as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText(en['classDisplay.simpleLookHint'])).toBeTruthy();
    fireEvent.click(sw!);
    const saves = () => calls.filter((c) => c.path === '/api/teacher/classes/:classId/display');
    await vi.waitFor(() => expect(saves()).toEqual([{ path: '/api/teacher/classes/:classId/display', body: { classId: 'class-1', simpleLook: true } }]));
  });

  it('shows a class that has it on as on', () => {
    setCustomTheme(pictureTheme);
    wrap(<ClassDisplaySection ctx={ctx(PICTURE_KEY, true)} hasClip={false} />);
    expect((simpleSwitch() as HTMLInputElement).checked).toBe(true);
  });
});
