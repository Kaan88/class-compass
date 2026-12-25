// @vitest-environment jsdom
/**
 * Simple look on the client (S56f, D-330, THM-7): `setDisplay({ simpleLook })` marks <html> with
 * `data-deco="simple"` (the value S56a's D-323 names); the Display switch shows only for a picture theme until S58a (an old theme or an
 * imported package draws the same at every level, so the switch would do nothing for it), and saving
 * it sends `simpleLook` through `setClassDisplay`. Fictional data only.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MyContext } from '../../src/shared/contracts/school.ts';
import { defaultStudentPageSettings, effectivePage } from '../../src/shared/studentPage.ts';
import { THEME_KEYS } from '../../src/shared/themes.ts';
import { getDisplay, setDisplay } from '../../src/client/lib/display.ts';
import { THEMES, removeCustomTheme, setCustomTheme } from '../../src/client/themes/registry.ts';
import { simpleLookApplies } from '../../src/client/themes/simpleLook.ts';
import type { ThemeDefinition } from '../../src/client/themes/types.ts';
import { en } from '../messages.ts';

const calls = vi.hoisted(() => [] as Array<{ path: string; method: string; body: unknown }>);
/** Answers by `METHOD path` (the contract's path pattern); anything else answers `{}`. */
const answers = vi.hoisted(() => new Map<string, unknown>());
vi.mock('../../src/client/lib/api.ts', async (orig) => {
  const real = await orig<typeof import('../../src/client/lib/api.ts')>();
  return {
    ...real,
    call: async (ep: { path: string; method: string }, body: unknown) => {
      calls.push({ path: ep.path, method: ep.method, body });
      return answers.get(`${ep.method} ${ep.path}`) ?? {};
    },
  };
});
vi.mock('@tanstack/react-router', async (orig) => ({
  ...(await orig<typeof import('@tanstack/react-router')>()),
  Link: ({ children, className }: { children: ReactNode; className?: string }) => (
    <a href="/teacher/classes" className={className}>
      {children}
    </a>
  ),
  useSearch: () => ({}),
}));
const { ClassDisplaySection } = await import('../../src/client/routes/teacher/ClassDisplay.tsx');
const { ClassesPage } = await import('../../src/client/routes/admin/School.tsx');
const { StudentPageSettingsPage } = await import('../../src/client/routes/teacher/StudentPageSettings.tsx');

const PICTURE_KEY = 'simple-look-fixture';
/** A stand-in picture theme: S56a gives definitions a `pictures` map; the switch only asks whether one is there. */
const pictureTheme = { ...THEMES.explorer, key: PICTURE_KEY, pictures: { 'scene.back': '/assets/scene-back.webp' } } as ThemeDefinition;

afterEach(() => {
  cleanup();
  removeCustomTheme(PICTURE_KEY);
  setDisplay({ simpleLook: false });
  calls.length = 0;
  answers.clear();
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
  it('marks <html> with data-deco: simple while on, the theme\'s own level otherwise', () => {
    setDisplay({});
    expect(getDisplay().simpleLook).toBe(false);
    expect(document.documentElement.dataset.deco).toBe('theme');
    setDisplay({ simpleLook: true });
    expect(document.documentElement.dataset.deco).toBe('simple');
    setDisplay({ simpleLook: false });
    expect(document.documentElement.dataset.deco).toBe('theme');
  });
});

describe('Simple look switch (THM-7, D-330)', () => {
  it('applies to finished picture themes only until S58a: not to an old theme or a hidden skeleton', () => {
    const isPictureTheme = (key: string) => existsSync(join(import.meta.dirname, '../../src/client/themes', key, 'pictures.ts'));
    for (const key of THEME_KEYS) expect(simpleLookApplies(THEMES[key]), key).toBe(isPictureTheme(key));
    expect([simpleLookApplies(THEMES.deepsea), simpleLookApplies(THEMES.animals)]).toEqual([true, false]);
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
    await vi.waitFor(() => expect(saves()).toEqual([{ path: '/api/teacher/classes/:classId/display', method: 'PUT', body: { classId: 'class-1', simpleLook: true } }]));
  });

  it('shows a class that has it on as on', () => {
    setCustomTheme(pictureTheme);
    wrap(<ClassDisplaySection ctx={ctx(PICTURE_KEY, true)} hasClip={false} />);
    expect((simpleSwitch() as HTMLInputElement).checked).toBe(true);
  });
});

/** The administrator's class editor (Admin → Classes → Edit). Fictional classes only. */
const YEAR = '00000000-0000-7000-8000-0000000000a1';
const CLASS = '00000000-0000-7000-8000-0000000000a2';
const schoolClass = (theme: string, simpleLook: boolean) => ({
  id: CLASS,
  schoolYearId: YEAR,
  name: '3-A',
  grade: 3,
  theme,
  themeAvailable: true,
  timezone: null,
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
  archived: false,
  yearArchived: false,
  studentCount: 12,
});
async function openEditor(theme: string, simpleLook: boolean) {
  answers.set('GET /api/admin/years', { years: [{ id: YEAR, name: '2026–2027', startsOn: '2026-09-01', endsOn: '2027-06-30', archived: false, terms: [] }] });
  answers.set('GET /api/admin/classes', { classes: [schoolClass(theme, simpleLook)] });
  wrap(<ClassesPage />);
  fireEvent.click(await screen.findByRole('button', { name: en['common.edit'] }));
  return screen.findByRole('dialog');
}
const saveEditor = async (dialog: HTMLElement) => {
  fireEvent.click(within(dialog).getByRole('button', { name: en['common.save'] }));
  await vi.waitFor(() => expect(calls.some((c) => c.path === '/api/admin/classes/:classId')).toBe(true));
  return calls.find((c) => c.path === '/api/admin/classes/:classId')!.body as Record<string, unknown>;
};

describe('Simple look in the administrator\'s class editor (THM-7, D-330)', () => {
  it('has no switch for an old theme, and saving another field does not send the hidden value', async () => {
    const dialog = await openEditor('explorer', true);
    expect(within(dialog).getByRole('switch', { name: en['classes.animations'] })).toBeTruthy();
    expect(within(dialog).queryByRole('switch', { name: en['classDisplay.simpleLook'] })).toBeNull();
    const body = await saveEditor(dialog);
    expect(body.classId).toBe(CLASS);
    expect(body.simpleLook).toBeUndefined();
  });

  it('shows the switch for a picture theme and sends the value only when it was changed', async () => {
    setCustomTheme(pictureTheme);
    const dialog = await openEditor(PICTURE_KEY, false);
    const sw = within(dialog).getByRole('switch', { name: en['classDisplay.simpleLook'] }) as HTMLInputElement;
    expect(sw.checked).toBe(false);
    fireEvent.click(sw);
    expect((await saveEditor(dialog)).simpleLook).toBe(true);
  });

  it('a picture theme whose switch is left alone keeps a value a teacher set meanwhile', async () => {
    setCustomTheme(pictureTheme);
    const dialog = await openEditor(PICTURE_KEY, true);
    expect((within(dialog).getByRole('switch', { name: en['classDisplay.simpleLook'] }) as HTMLInputElement).checked).toBe(true);
    expect((await saveEditor(dialog)).simpleLook).toBeUndefined();
  });
});

/** The teacher's Student page panel: the class's Simple look as a read-only line beside Movement. */
const CTX = '00000000-0000-7000-8000-0000000000b1';
function mountPanel(theme: string, simpleLook: boolean) {
  const settings = defaultStudentPageSettings('simple');
  const owned = {
    classId: CLASS,
    modules: { goals: 'on', classPoints: 'on', achievements: 'on', homework: 'on' },
    media: { photos: true, audio: false, video: false, documents: true, avatarPictures: false },
    avatar: { locked: false, uploads: false },
    animations: true,
    simpleLook,
    classWritable: true,
    startLayout: 'simple',
  };
  const view = effectivePage(settings, { modules: { goals: true, classPoints: true, achievements: true, homework: true }, media: { photos: true, audio: false, video: false } });
  answers.set('GET /api/teacher/contexts', { contexts: [{ ...ctx(theme, simpleLook), id: CTX, classId: CLASS }], media: {}, available: {}, timeUpClip: false });
  answers.set('GET /api/teacher/contexts/:contextId/student-page', { settings, view, owned });
  wrap(<StudentPageSettingsPage />);
  return screen.findByTestId('student-page-panel');
}

describe('Simple look on the Student page panel (THM-7, D-330)', () => {
  it('shows the class value read-only for a picture theme', async () => {
    setCustomTheme(pictureTheme);
    const panel = await mountPanel(PICTURE_KEY, true);
    const term = within(panel).getByText(en['studentPage.simpleLook']);
    expect(term.tagName).toBe('DT');
    expect(term.nextElementSibling?.textContent).toBe(en['common.on']);
    expect(within(panel).queryByRole('switch', { name: en['studentPage.simpleLook'] })).toBeNull();
  });

  it('has no Simple look line for an old theme', async () => {
    const panel = await mountPanel('explorer', true);
    expect(within(panel).queryByText(en['studentPage.simpleLook'])).toBeNull();
  });
});
