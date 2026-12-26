// @vitest-environment jsdom
/**
 * "Change avatar" on the teacher's Avatars page (D-355, STU-9; D-124, D-169): the editor opens with the
 * child's avatar, saves for that child and refreshes the avatar directory; locked parts say what unlocks
 * them in a teacher's words; an own picture in use is named before saving; a failed save keeps the avatar
 * being made; keyboard, focus back to the button, English and Turkish. Fictional data only.
 */
import axe from 'axe-core';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Locale } from '../../src/shared/i18n/index.ts';
import { READY_MADE, describeAvatar, type AvatarSpecValue, type CreatureSpec } from '../../src/shared/avatars.ts';

type Call = { key: string; input: Record<string, unknown> };
let calls: Call[] = [];
let answers: Record<string, (input: Record<string, unknown>) => unknown> = {};
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/api.ts')>()),
  call: async (ep: { path: string; method: string }, input: Record<string, unknown>) => {
    const key = `${ep.method} ${ep.path}`;
    calls.push({ key, input });
    const a = answers[key];
    return a ? a(input) : new Promise(() => undefined);
  },
}));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => () => Promise.resolve(),
}));

const { ApiError } = await import('../../src/client/lib/api.ts');
const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');
const { ME_KEY, markLocked, resetSignedOut } = await import('../../src/client/lib/session.ts');
const { clearAllToasts, currentToasts } = await import('../../src/client/lib/toast.ts');
const { Toaster } = await import('../../src/client/ui/Feedback.tsx');
const { AVATARS_KEY } = await import('../../src/client/avatars/AvatarDirectory.tsx');
const { AvatarsPage } = await import('../../src/client/modules/avatars/AvatarsPage.tsx');
const School = await import('../../src/shared/contracts/school.ts');
const Students = await import('../../src/shared/contracts/students.ts');
const Av = await import('../../src/shared/contracts/avatars.ts');
const { en } = await import('../../src/shared/i18n/areas/staff/en.ts');
const { en: mainEn } = await import('../../src/shared/i18n/en.ts');
const { tr } = await import('../../src/shared/i18n/areas/staff/tr.ts');

const key = (ep: { method: string; path: string }) => `${ep.method} ${ep.path}`;
const cat: CreatureSpec = { v: 1, type: 'creature', family: 'animals', species: 'bunny', color: 'blue', eyes: 'dots', eyeColor: 'honey', mouth: 'smile', hat: 'cap', accessory: 'scarf', accentColor: 'red', bg: 'circle', bgColor: 'yellow' };
/** Bora's avatar, unlike Ada's. */
const robot = READY_MADE.find((a) => a.family === 'robots')!;
const kid = (id: string, fullName: string) => ({ id, fullName, initials: 'AK', avatarHue: 120, photoUrl: null });
const GET = key(Av.getStudentAvatar);
const PUT = key(Av.setStudentAvatar);
const saves = () => calls.filter((c) => c.key === PUT);
let info: { spec: AvatarSpecValue | null; generated: AvatarSpecValue; earned: string[]; pictureInUse: boolean };

function mount(locale: Locale = 'en') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ME_KEY, { id: 'u1', role: 'teacher', displayName: 'Deniz Öğretmen', classroomMode: false, pinUnlocked: true, locale });
  const invalidate = vi.spyOn(qc, 'invalidateQueries');
  render(
    <QueryClientProvider client={qc}>
      <I18nProvider locale={locale}>
        <AvatarsPage search={{}} />
        <Toaster />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { invalidate, qc };
}
/** A press with the button focused, as a real press leaves it (the dialog gives the focus back to it). */
async function press(el: HTMLElement) {
  await act(async () => {
    el.focus();
    fireEvent.click(el);
  });
}
async function type(k: string) {
  await act(async () => {
    fireEvent.keyDown(document.activeElement!, { key: k });
    fireEvent.keyUp(document.activeElement!, { key: k });
  });
}
/** Opens the editor of the first student (Ada) and waits for the creator. */
async function openEditor() {
  const button = (await screen.findAllByTestId('avatar-teacher-change'))[0]!;
  await press(button);
  return { button, dialog: await screen.findByRole('dialog'), creator: await screen.findByTestId('avatar-creator') };
}

const shown = () => screen.getByTestId('avatar-creator').querySelector('.cc-avatar-preview canvas[role="img"]')!.getAttribute('aria-label');
/** The next saves wait until the test answers them. */
function slowSaves() {
  const waiting: Array<{ works: () => void; fails: (e: unknown) => void }> = [];
  answers[PUT] = (input) => new Promise((resolve, reject) => waiting.push({ works: () => resolve({ ...info, spec: input.spec }), fails: reject }));
  return waiting;
}

beforeEach(() => {
  calls = [];
  info = { spec: cat, generated: READY_MADE[0]!, earned: [], pictureInUse: false };
  answers = {
    [key(School.myContexts)]: () => ({ contexts: [{ id: 'ctx1', classId: 'c1', className: '3-A', subjectId: 's1', subjectName: { en: 'English' }, timezone: 'Europe/Istanbul', modules: {} }], media: {}, available: {}, timeUpClip: false }),
    // Paused for the class: the teacher's button and editor are there all the same.
    [key(Av.getAvatarSettings)]: () => ({ locked: true, fallback: 'generated', uploads: false, picturesAvailable: true }),
    [key(Students.classroomRoster)]: () => ({ students: [kid('st1', 'Ada Kurgu'), kid('st2', 'Bora Kurgu')] }),
    [GET]: (input) => (input.studentId === 'st1' ? info : { ...info, spec: robot }),
    [PUT]: (input) => ({ ...info, spec: input.spec }),
  };
});
afterEach(() => {
  cleanup();
  clearAllToasts();
  onlineManager.setOnline(true);
});

describe("the teacher's avatar editor (D-355, STU-9)", () => {
  it("opens with the child's avatar while changes are paused, saves for that child, refreshes the directory and gives the focus back", async () => {
    const { invalidate } = mount();
    const { button, dialog, creator } = await openEditor();
    expect(button.getAttribute('aria-label')).toBe('Change avatar: Ada Kurgu');
    expect(within(dialog).getByRole('heading', { name: 'Change Ada Kurgu’s avatar' })).toBeTruthy();
    expect(calls.find((c) => c.key === GET)!.input).toEqual({ studentId: 'st1' });
    expect(creator.querySelector('.cc-avatar-preview canvas[role="img"]')?.getAttribute('aria-label')).toBe(describeAvatar(cat, 'en'));
    // A teacher's words, never the child's.
    for (const s of ['Save my avatar', 'Make my own', 'Your avatar']) expect(dialog.textContent).not.toContain(s);
    await press(within(creator).getByTestId('avatar-ready-family-space'));
    const ready = within(creator).getAllByTestId('avatar-ready');
    await press(ready[0]!);
    await press(within(creator).getByRole('button', { name: en['avatar.teacher.save'] }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(saves()).toEqual([{ key: PUT, input: { studentId: 'st1', spec: READY_MADE.filter((a) => a.family === 'space')[0] } }]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: AVATARS_KEY });
    expect(await screen.findByText('Ada Kurgu’s avatar is saved.')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it('works by keyboard: Enter opens, Escape closes without saving and gives the focus back', async () => {
    mount();
    const button = (await screen.findAllByTestId('avatar-teacher-change'))[0]!;
    button.focus();
    await type('Enter');
    const dialog = await screen.findByRole('dialog');
    await screen.findByTestId('avatar-creator');
    expect(dialog.contains(document.activeElement)).toBe(true);
    await type('Escape');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(saves()).toEqual([]);
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it('a part the child has not earned is disabled and says what unlocks it; an earned one can be chosen (EN, TR)', async () => {
    info.earned = ['goals.getter3']; // the crown
    for (const locale of ['en', 'tr'] as const) {
      mount(locale);
      const { creator } = await openEditor();
      await press(within(creator).getByRole('button', { name: (locale === 'en' ? en : tr)['avatar.teacher.makeOwn'] }));
      const hat = within(creator).getByTestId('avatar-part-hat');
      const radio = (value: string) => hat.querySelector<HTMLInputElement>(`input[value="${value}"]`)!;
      expect(radio('wizard').disabled).toBe(true);
      expect(radio('crown').disabled).toBe(false);
      expect(hat.textContent).toMatch(locale === 'en' ? /unlocks when the student earns “.+”/u : /öğrenci “.+” başarısını kazanınca açılır/u);
      fireEvent.click(radio('crown'));
      expect(radio('crown').checked).toBe(true);
      const r = await axe.run(screen.getByTestId('change-avatar'), { rules: { 'color-contrast': { enabled: false } } });
      expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
      cleanup();
    }
  });

  it('says before saving that an own picture stays, and again after it', async () => {
    mount();
    expect((await openEditor()).creator.textContent).not.toContain('uses their own picture');
    cleanup();
    info.pictureInUse = true;
    mount();
    const { creator } = await openEditor();
    expect(within(creator).getByTestId('avatar-saved-for-later').textContent).toContain(en['avatar.teacher.pictureInUse'].replace('{name}', 'Ada Kurgu'));
    await press(within(creator).getByTestId('avatar-save'));
    expect(await screen.findByText(en['avatar.teacher.savedForLater'].replace('{name}', 'Ada Kurgu'))).toBeTruthy();
  });

  it('a failed save keeps the avatar being made and says why; saving again works', async () => {
    mount();
    const { creator } = await openEditor();
    await press(within(creator).getByTestId('avatar-randomise'));
    const made = creator.querySelector('.cc-avatar-preview canvas[role="img"]')!.getAttribute('aria-label');
    const works = answers[PUT]!;
    answers[PUT] = () => {
      throw new TypeError('Failed to fetch');
    };
    await press(within(creator).getByTestId('avatar-save'));
    expect((await within(creator).findByRole('alert')).textContent).toContain('connection');
    answers[PUT] = () => {
      throw new ApiError(403, 'FORBIDDEN', 'x', { reason: 'AVATAR_PART_LOCKED' });
    };
    await press(within(creator).getByTestId('avatar-save'));
    await waitFor(() => expect(within(creator).getByRole('alert').textContent).toBe(en['avatar.teacher.partLocked']));
    expect(creator.querySelector('.cc-avatar-preview canvas[role="img"]')!.getAttribute('aria-label')).toBe(made);
    answers[PUT] = works;
    await press(within(creator).getByTestId('avatar-save'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(saves()).toHaveLength(3);
  });

  it('opening another student starts from that student; an avatar that cannot be read offers Try again', async () => {
    mount();
    await openEditor();
    await type('Escape');
    const works = answers[GET]!;
    answers[GET] = () => {
      throw new TypeError('Failed to fetch');
    };
    await press((await screen.findAllByTestId('avatar-teacher-change'))[1]!);
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
    answers[GET] = works;
    await press(within(dialog).getByRole('button', { name: /again/iu }));
    await screen.findByTestId('avatar-creator');
    expect(shown()).toBe(describeAvatar(robot, 'en'));
    expect(shown()).not.toBe(describeAvatar(cat, 'en'));
    expect(calls.filter((c) => c.key === GET).map((c) => c.input.studentId)).toEqual(['st1', 'st2', 'st2']);
  });

  it('a save that fails after the dialog was closed is told in a toast, with the name and the reason', async () => {
    const waiting = slowSaves();
    mount();
    const { creator } = await openEditor();
    await press(within(creator).getByTestId('avatar-save'));
    await type('Escape');
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => waiting[0]!.fails(new TypeError('Failed to fetch')));
    expect(await screen.findByText(`Ada Kurgu’s avatar was not saved. ${mainEn['error.NETWORK']}`)).toBeTruthy();
  });

  it('while the dialog is open a failed save is told in it only, not in a toast too', async () => {
    const waiting = slowSaves();
    mount();
    const { creator } = await openEditor();
    await press(within(creator).getByTestId('avatar-save'));
    await act(async () => waiting[0]!.fails(new TypeError('Failed to fetch')));
    expect((await within(creator).findByRole('alert')).textContent).toBe(mainEn['error.NETWORK']);
    expect(currentToasts()).toEqual([]);
  });

  it.each([
    ['the same student', 0],
    ['another student', 1],
  ])('a late answer of a slow save leaves the dialog opened since for %s alone, but is told and refreshes the directory', async (_who, row) => {
    const waiting = slowSaves();
    const { invalidate } = mount();
    const { creator } = await openEditor();
    await press(within(creator).getByTestId('avatar-save'));
    await type('Escape');
    await press(screen.getAllByTestId('avatar-teacher-change')[row]!);
    const again = await screen.findByTestId('avatar-creator');
    expect(shown()).toBe(describeAvatar(row === 0 ? cat : robot, 'en'));
    await press(within(again).getByTestId('avatar-ready-family-space'));
    await press(within(again).getAllByTestId('avatar-ready')[0]!);
    const made = shown();
    invalidate.mockClear();
    await act(async () => waiting[0]!.works());
    expect(await screen.findByText('Ada Kurgu’s avatar is saved.')).toBeTruthy();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: AVATARS_KEY });
    expect(screen.queryByRole('dialog')).not.toBeNull();
    expect(shown()).toBe(made);
  });

  it.each([
    ['locked', 'works'],
    ['locked', 'fails'],
    ['signed out', 'works'],
    ['signed out', 'fails'],
  ] as const)('PIN-3: once the teacher area is %s, a late answer (%s) puts no name on the screen', async (state, answer) => {
    const waiting = slowSaves();
    const { qc } = mount();
    qc.setQueryData(ME_KEY, (m: object | undefined) => ({ ...m, classroomMode: true }));
    const { creator } = await openEditor();
    await press(within(creator).getByTestId('avatar-save'));
    await type('Escape');
    await act(async () => (state === 'locked' ? markLocked(qc) : resetSignedOut(qc)));
    await act(async () => (answer === 'works' ? waiting[0]!.works() : waiting[0]!.fails(new TypeError('Failed to fetch'))));
    expect(currentToasts()).toEqual([]);
  });

  it('offline the editor says so and offers Try again instead of loading for ever', async () => {
    mount();
    const button = (await screen.findAllByTestId('avatar-teacher-change'))[0]!;
    const works = answers[GET]!;
    answers[GET] = () => {
      throw new TypeError('Failed to fetch');
    };
    act(() => onlineManager.setOnline(false));
    await press(button);
    const dialog = await screen.findByRole('dialog');
    expect((await within(dialog).findByRole('alert')).textContent).toBe(mainEn['error.NETWORK']);
    answers[GET] = works;
    await press(within(dialog).getByRole('button', { name: /again/iu }));
    expect(await screen.findByTestId('avatar-creator')).toBeTruthy();
  });
});
