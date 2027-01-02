// @vitest-environment jsdom
/** THM-10: the same design and purchase states in both languages, with no model or player. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { ApiError } from '../../src/client/lib/api.ts';
import * as B from '../../src/shared/contracts/themeBuilds.ts';
import { CopyThemeButton } from '../../src/client/modules/themeDesign/CopyThemeButton.tsx';
import { DEFAULT_THEME } from '../../src/shared/themes.ts';
import { PictureChanges } from '../../src/client/modules/themeDesign/TeacherThemes.tsx';
import * as D from '../../src/shared/contracts/themeDesigns.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { purgeSensitive } from '../../src/client/lib/queryClient.ts';
import { DesignPanel } from '../../src/client/modules/themeDesign/DesignPanel.tsx';
import { PictureSteps, type PictureStepsData } from '../../src/client/modules/themeDesign/PictureSteps.tsx';
import { en, tr } from '../messages.ts';

const api = vi.hoisted(() => vi.fn());
vi.mock('../../src/client/lib/api.ts', async (original) => ({
  ...await original<typeof import('../../src/client/lib/api.ts')>(),
  call: api,
}));
afterEach(() => { cleanup(); api.mockReset(); });
const wrap = (node: React.ReactNode, locale: 'en' | 'tr', qc = new QueryClient()) => render(
  <QueryClientProvider client={qc}><I18nProvider locale={locale}>{node}</I18nProvider></QueryClientProvider>,
);
it.each([['admin', 'en'], ['teacher', 'tr']] as const)('D-372: on-button retry uses one free operation (%s, %s)', async (role, locale) => {
  const words = locale === 'en' ? en : tr;
  const endpoint = role === 'admin' ? B.copyBuiltinTheme : B.teacherCopyBuiltinTheme;
  const reply = Promise.withResolvers<{ id: string }>();
  api.mockReturnValueOnce(reply.promise).mockResolvedValueOnce({ id: 'copy-id' });
  const onOpen = vi.fn();
  wrap(<CopyThemeButton theme={DEFAULT_THEME} name={words[`theme.${DEFAULT_THEME}`]} role={role} onOpen={onOpen} />, locale);
  const user = userEvent.setup();
  const button = screen.getByRole('button', { name: words['themeCopy.makeNamed'].replace('{name}', words[`theme.${DEFAULT_THEME}`]) });
  button.focus();
  await user.keyboard('{Enter}{Enter}');
  expect(api).toHaveBeenCalledTimes(1);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(onOpen).not.toHaveBeenCalled();
  await act(async () => { reply.reject(new Error('lost reply')); });
  const error = screen.getByRole('alert');
  expect(error.textContent).toBe(words['themeCopy.error']);
  if (locale === 'tr') expect(error.textContent).toBe('Kopyanız hazırlanamadı. Tekrar deneyin.');
  expect(button.getAttribute('aria-describedby')).toBe(error.id);
  const [ep, input] = api.mock.calls[0]!;
  expect(ep).toBe(endpoint);
  expect(endpoint.input.parse(input)).toEqual({ key: DEFAULT_THEME, opId: input.opId });
  await user.click(button);
  expect(api.mock.calls).toEqual([[endpoint, input], [endpoint, input]]);
  expect(onOpen).toHaveBeenCalledExactlyOnceWith('copy-id');
  expect(screen.queryByRole('alert')).toBeNull();
});

const blankActions = { onCancel: vi.fn(), onStarted: vi.fn(), onOpenBuild: vi.fn() };

it.each(['en', 'tr'] as const)('THM-10: closed design has words for a teacher and a connection link only for an admin (%s)', async (locale) => {
  const words = locale === 'en' ? en : tr;
  api.mockResolvedValue({ open: false, reason: 'noChat', latestId: null });
  const teacher = wrap(<DesignPanel role="teacher" {...blankActions} />, locale);
  await screen.findByText(words['themeDesign.closed.noChat']);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('link')).toBeNull();
  teacher.unmount();
  wrap(<DesignPanel role="admin" {...blankActions} />, locale);
  expect((await screen.findByRole('link', { name: words['themeDesign.connections'] })).getAttribute('href')).toBe('/admin/ai-tools');
  expect(api.mock.calls.map(([ep]) => ep)).toEqual([D.teacherDesignAvailability, D.adminDesignAvailability]);
});

it.each(['admin', 'teacher'] as const)('THM-10 N5: a failed design cannot reopen the form with no chat (%s)', async (role) => {
  api.mockImplementation(async (ep) => ep === D.teacherDesignAvailability || ep === D.adminDesignAvailability
    ? { open: false, reason: 'noChat', latestId: 'failed-id' } : { state: 'failed', failure: 'provider' });
  wrap(<DesignPanel role={role} {...blankActions} />, 'en');
  await screen.findByText(en['themeDesign.closed.noChat']);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryAllByRole('link', { name: en['themeDesign.connections'] })).toHaveLength(role === 'admin' ? 1 : 0);
});

it.each(['en', 'tr'] as const)('THM-10: a preview without adaptation explains the original-idea rule (%s)', async (locale) => {
  const words = locale === 'en' ? en : tr;
  api.mockImplementation(async (ep) => ep === D.teacherDesignAvailability
    ? { open: true, reason: null, latestId: 'preview' }
    : { id: 'preview', state: 'ready', left: { today: 30, month: 30, build: 30 }, needed: 24, blocked: null,
      preview: { name: { en: 'Kite Garden', tr: 'Uçurtma Bahçesi' }, mascot: { en: 'A fox.', tr: 'Bir tilki.' },
        adaptation: null, palette: [], letters: { display: 'rounded', weightHeading: 700 }, sounds: null } });
  wrap(<DesignPanel role="teacher" {...blankActions} />, locale);
  const expected = locale === 'tr'
    ? 'Tanınmış bir film, kitap, oyun veya marka yazarsanız, ondan esinlenen özgün bir tema tasarlanır.'
    : words['themeDesign.originalIdeas'];
  expect(await screen.findByText(expected)).toBeTruthy();
});

it('THM-10: closing and reopening keeps the description and a returned failure does not buy anything', async () => {
  api.mockImplementation(async (ep) => ep === D.teacherDesignAvailability
    ? { open: true, reason: null, latestId: null } : { id: 'job-id', state: ep === D.teacherDesign ? 'designing' : 'failed', failure: 'invalid' });
  const qc = new QueryClient();
  const view = <DesignPanel role="teacher" {...blankActions} />;
  const first = wrap(view, 'en', qc);
  await screen.findByText(en['themeDesign.noNames']);
  const text = 'Quiet kite garden';
  fireEvent.change(await screen.findByRole('textbox', { name: en['themeDesign.description'] }), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: en['common.cancel'] }));
  first.unmount();
  wrap(view, 'en', qc);
  expect((await screen.findByRole('textbox', { name: en['themeDesign.description'] }) as HTMLTextAreaElement).value).toBe(text);
  fireEvent.click(screen.getByRole('button', { name: en['themeDesign.design'] }));
  await screen.findByText(en['themeDesign.failed.invalid']);
  expect(api.mock.calls.some(([ep]) => ep === D.teacherStartDesign)).toBe(false);
  expect((screen.getByRole('textbox', { name: en['themeDesign.description'] }) as HTMLTextAreaElement).value).toBe(text);
});

it('THM-10: a working design can be closed, returning to its preview costs nothing, and only its own build gets its words back', async () => {
  const qc = new QueryClient();
  const id = 'design-id';
  const left = { today: 30, month: 40, build: 50, teacherMonth: 29 };
  const designing = { id, state: 'designing' };
  const ready = {
    id, state: 'ready', maker: 'opaque', left, needed: 24, blocked: null,
    preview: {
      name: { en: 'Kite Garden', tr: 'Uçurtma Bahçesi' },
      mascot: { en: 'A fox watches the kites.', tr: 'Bir tilki uçurtmaları seyrediyor.' },
      adaptation: null, palette: [], letters: { display: 'rounded', weightHeading: 700 }, sounds: null,
    },
  };
  let complete = false;
  let networkFailure = false;
  api.mockImplementation(async (ep) => {
    if (ep === D.teacherDesignAvailability) return { open: !complete, reason: complete ? 'budget' : null, latestId: complete ? id : null };
    if (ep === D.teacherDesign) return designing;
    if (ep === D.teacherDesignResult) {
      if (networkFailure) throw new Error('offline');
      return complete ? ready : designing;
    }
    if (ep === D.teacherStartDesign) return { id };
    throw new Error('Unexpected endpoint');
  });
  const actions = { onCancel: vi.fn(), onOpenBuild: vi.fn(), onStarted: vi.fn() };
  const content = (redesignOf?: string) => <DesignPanel role="teacher" {...actions} redesignOf={redesignOf} />;
  const idea = 'A calm garden with paper kites';
  const box = () => screen.findByRole('textbox', { name: en['themeDesign.description'] });
  const first = wrap(content(), 'en', qc);
  fireEvent.change(await box(), { target: { value: idea } });
  fireEvent.click(screen.getByRole('button', { name: en['themeDesign.design'] }));
  await screen.findByText(en['themeDesign.working']);
  fireEvent.click(screen.getByRole('button', { name: en['common.close'] }));
  expect(actions.onCancel).toHaveBeenCalledOnce();
  first.unmount();

  complete = true;
  const reopened = wrap(content(), 'en', qc);
  await screen.findByRole('heading', { name: 'Kite Garden' });
  expect(screen.getByRole('group', { name: en['themeDesign.sampleBeforePictures'] })).toBeTruthy();
  expect(screen.getByText(en['themeDesign.leftOwn'].replace('{count}', '29'))).toBeTruthy();
  expect(qc.getQueryCache().find({ queryKey: ['sensitive', 'theme-design-words', 'teacher', id] })?.gcTime).toBe(Infinity);
  networkFailure = true;
  await act(() => qc.invalidateQueries({ queryKey: ['sensitive', 'theme-design-job'] }));
  const tryAgain = await screen.findByRole('button', { name: en['themeDesign.tryAgain'] });
  expect(screen.getByRole('heading', { name: 'Kite Garden' })).toBeTruthy();
  networkFailure = false;
  fireEvent.click(tryAgain);
  await waitFor(() => expect(screen.queryByRole('button', { name: en['themeDesign.tryAgain'] })).toBeNull());
  expect(api.mock.calls.some(([ep]) => ep === D.teacherStartDesign)).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: en['themeDesign.buyMascot'] }));
  await waitFor(() => expect(actions.onStarted).toHaveBeenCalledOnce());
  expect(api.mock.calls.filter(([ep]) => ep === D.teacherStartDesign)).toEqual([
    [D.teacherStartDesign, { id, maker: 'opaque', count: 1, opId: expect.any(String) }],
  ]);
  reopened.unmount();

  complete = false;
  await qc.setQueryData(['sensitive', 'theme-design-availability', 'teacher'], { open: true, reason: null, latestId: null });
  const other = wrap(content('different-build'), 'en', qc);
  expect((await box() as HTMLTextAreaElement).value).toBe('');
  other.unmount();
  await qc.setQueryData(['sensitive', 'theme-design-availability', 'teacher'], { open: true, reason: null, latestId: null });
  complete = false;
  wrap(content(id), 'en', qc);
  expect((await box() as HTMLTextAreaElement).value).toBe(idea);
});

it('THM-10: an in-flight design cannot restore the description after the PIN lock purges it', async () => {
  const qc = new QueryClient();
  const pending = Promise.withResolvers<{ id: string; state: 'designing' }>();
  api.mockImplementation(async (ep) => ep === D.teacherDesignAvailability
    ? { open: true, reason: null, latestId: null } : pending.promise);
  const view = wrap(<DesignPanel role="teacher" {...blankActions} />, 'en', qc);
  fireEvent.change(await screen.findByRole('textbox', { name: en['themeDesign.description'] }), { target: { value: 'A quiet kite garden' } });
  fireEvent.click(screen.getByRole('button', { name: en['themeDesign.design'] }));
  expect(api).toHaveBeenCalledWith(D.teacherDesign, { description: 'A quiet kite garden', scheme: 'light' });
  view.unmount();
  purgeSensitive(qc);
  await act(async () => { pending.resolve({ id: 'design-id', state: 'designing' }); });
  expect(qc.getQueriesData({ queryKey: ['sensitive'] })).toEqual([]);
});

it('THM-10: the other pictures have a single exact quote; finishing them sends the draft without another click', async () => {
  const queue = vi.fn().mockResolvedValue({});
  const save = vi.fn().mockResolvedValue(true);
  const refresh = vi.fn().mockResolvedValue({});
  const data: PictureStepsData = { id: 'build', version: 6, maker: 'opaque',
    left: { today: 30, month: 99, build: 35, teacherMonth: 55 }, ready: 1, total: 2, working: 0,
    review: 'making', scheme: 'light', pictures: [
      { id: 'mascot.idle', sha: 'mascot', state: 'ready', choice: 'own', attempts: 1, failure: null },
      { id: 'scene.back', sha: null, state: 'empty', choice: 'base', attempts: 0, failure: null },
      { id: 'scene.strip', sha: null, state: 'empty', choice: 'base', attempts: 0, failure: null },
    ] };
  const content = (next: PictureStepsData) => <I18nProvider locale="en"><PictureSteps teacher data={next}
    queue={queue} save={save} refresh={refresh} pictureUrl={() => '/fictional.webp'} /></I18nProvider>;
  const result = render(content(data));
  expect(screen.getByRole('img', { name: en['themes.build.picture.mascot.idle'] })).toBeTruthy();
  expect(screen.getByText(en['themeDesign.left'].replace('{count}', '30'))).toBeTruthy();
  expect(screen.queryByText(en['themeDesign.leftOwn'].replace('{count}', '55'))).toBeNull();
  expect(screen.getByRole('button', { name: en['themeDesign.retryMascot'] })).toBeTruthy();
  expect(screen.getByText(en['themeDesign.teacherAutoSend'])).toBeTruthy();
  expect(screen.queryByText(en['themeDesign.limitDetails'])).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: en['themeDesign.buyOtherOne'] }));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(queue).toHaveBeenCalledOnce();
  expect(queue.mock.calls[0]?.[0]).toMatchObject({ pictures: ['scene.back'], maker: 'opaque', version: 6, opId: expect.any(String) });
  expect(save).not.toHaveBeenCalled();
  result.rerender(content({ ...data, version: 7, ready: 2, pictures: data.pictures.map((p) => p.id === 'scene.back'
    ? { ...p, state: 'ready', sha: 'scene', attempts: 1 } : p) }));
  await waitFor(() => expect(save).toHaveBeenCalledWith(7));
  expect(save).toHaveBeenCalledOnce();
  expect(queue).toHaveBeenCalledOnce();
});

it.each(['today', 'month', 'teacherMonth', 'build'] as const)('THM-10 N3: a mascot remake cannot spend the last picture needed by the batch (%s)', (key) => {
  const queue = vi.fn();
  const data: PictureStepsData = {
    id: 'build', version: 6, maker: 'opaque', ready: 1, total: 2, working: 0, scheme: 'light', review: 'making',
    left: { today: 30, month: 30, build: 30, teacherMonth: 30, [key]: 1 },
    pictures: [
      { id: 'mascot.idle', sha: 'mascot', choice: 'own', state: 'ready', attempts: 1, failure: null },
      { id: 'scene.back', sha: null, choice: 'base', state: 'empty', attempts: 0, failure: null },
    ],
  };
  const content = (next: PictureStepsData) => <I18nProvider locale="en"><PictureSteps teacher data={next}
    queue={queue} save={vi.fn()} refresh={vi.fn()} pictureUrl={() => '/fake.webp'} /></I18nProvider>;
  const view = render(content(data));
  expect(screen.getByRole('button', { name: en['themeDesign.buyOtherOne'] })).not.toHaveProperty('disabled', true);
  expect(screen.getByRole('button', { name: en['themeDesign.retryMascot'] })).toHaveProperty('disabled', true);
  expect(screen.getByText(new RegExp(en['themeDesign.remakeNeedsRoom'].slice(0, -1), 'u')).textContent).toContain(en[`themeDesign.blocked.${key}`]);
  view.rerender(content({ ...data, left: { ...data.left, [key]: 0 } }));
  expect(screen.getByRole('button', { name: en['themeDesign.buyOtherOne'] })).toHaveProperty('disabled', true);
  expect(screen.getByText(en[`themeDesign.blocked.${key}`])).toBeTruthy();
  expect(queue).not.toHaveBeenCalled();
});

it('THM-10 N8: even a fresh allowance cannot cover a batch over the fixed teacher cap', () => {
  expect(B.pictureLimitBlock({ today: 90, month: 90, build: 90, teacherMonth: 60,
    limits: { today: 90, month: 90, build: 90, teacherMonth: 60 } }, 61)).toBe('teacherMonthLimit');
  expect(en['themeDesign.blocked.teacherMonthLimit']).not.toMatch(/raise|next month/u);
});

it('THM-10 R3: names failed pictures and explains when a charge is uncertain', () => {
  const data: PictureStepsData = {
    id: 'build', version: 7, review: 'making', scheme: 'light', maker: 'opaque',
    left: { today: 9, month: 9, build: 9 }, ready: 1, total: 3, working: 0,
    pictures: [
      { id: 'mascot.idle', sha: 'mascot', choice: 'own', state: 'ready', attempts: 1, failure: null },
      { id: 'pattern', sha: null, choice: 'base', state: 'failed', attempts: 1, failure: 'blocked' },
      { id: 'texture', sha: null, choice: 'base', state: 'failed', attempts: 1, failure: 'uncertain' },
    ],
  };
  const queue = vi.fn().mockResolvedValue({});
  wrap(<PictureSteps teacher data={data} queue={queue} save={vi.fn()}
    refresh={vi.fn().mockResolvedValue({})} pictureUrl={() => '/fake.webp'} />, 'en');
  expect(screen.getByText(en['themes.build.picture.pattern']).parentElement?.textContent).toContain(en['themeDesign.failure.blocked']);
  expect(screen.getByText(en['themes.build.picture.texture'])).toBeTruthy();
  expect(screen.getByText(/may already have been charged:/u).textContent).toContain(en['themes.build.picture.texture']);
  expect(queue).not.toHaveBeenCalled();
});

it.each([['en', false], ['tr', true]] as const)('THM-10: the guided mascot status distinguishes No picture from the off-switch fallback (%s)', (locale, teacher) => {
  const words = locale === 'en' ? en : tr;
  const idle = { id: 'mascot.idle', sha: null, choice: 'base', state: 'empty', attempts: 0, failure: null } as const;
  const data: PictureStepsData = { id: 'mascot-choice', version: 1, review: 'making', scheme: 'light',
    maker: null, left: { today: 9, month: 9, build: 9 }, ready: 0, total: 1, working: 0, pictures: [idle] };
  const view = (next: PictureStepsData) => <I18nProvider locale={locale}>
    <PictureSteps teacher={teacher} data={next} canEdit={false}
      queue={vi.fn()} save={vi.fn()} refresh={vi.fn()} pictureUrl={() => '/fake.webp'} />
  </I18nProvider>;
  const page = render(view({ ...data, picturesOff: true }));
  expect(screen.getByText((value) => value.startsWith(words['themeDesign.usingBaseMascot']))).toBeTruthy();
  const noPicture = { ...data, pictures: [{ ...idle, choice: 'none' as const, sha: 'remembered' }] };
  for (const picturesOff of [false, true]) {
    page.rerender(view({ ...noPicture, picturesOff }));
    expect(screen.getByText((value) => value.startsWith(words['themeDesign.noRestingMascot']))).toBeTruthy();
    expect(screen.queryByText((value) => value.startsWith(words['themeDesign.usingBaseMascot']))).toBeNull();
    expect(screen.queryByRole('img', { name: words['themes.build.picture.mascot.idle'] })).toBeNull();
  }
});

it('THM-10 R18: Stop makes no paid request and a lost save reply does not offer a second Send', async () => {
  const queue = vi.fn();
  const stop = vi.fn().mockResolvedValue({});
  const save = vi.fn().mockRejectedValue(new Error('lost reply'));
  const refresh = vi.fn().mockResolvedValue({});
  const data: PictureStepsData = {
    id: 'build', version: 6, review: 'making', scheme: 'light', maker: 'opaque',
    left: { today: 9, month: 9, build: 9, teacherMonth: 9 }, ready: 1, total: 2, working: 1,
    pictures: [
      { id: 'mascot.idle', sha: 'mascot', choice: 'own', state: 'ready', attempts: 1, failure: null },
      { id: 'scene.back', sha: null, choice: 'base', state: 'queued', attempts: 0, failure: null },
    ],
  };
  const content = (next: PictureStepsData) => <PictureSteps teacher data={next}
    queue={queue} save={save} refresh={refresh} stop={stop} pictureUrl={() => '/fake.webp'} />;
  const view = wrap(content(data), 'en');
  const stopButton = screen.getByRole('button', { name: en['themeDesign.stop'] });
  expect(stopButton.classList.contains('cc-btn--primary')).toBe(false);
  fireEvent.click(stopButton);
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(stop).toHaveBeenCalledOnce();
  expect(queue).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  const ready: PictureStepsData = { ...data, working: 0, ready: 2, pictures: data.pictures.map((p) => p.id === 'scene.back'
    ? { ...p, state: 'ready', sha: 'scene', attempts: 1 } : p) };
  const inEnglish = (next: PictureStepsData, qc: QueryClient) =>
    <QueryClientProvider client={qc}><I18nProvider locale="en">{content(next)}</I18nProvider></QueryClientProvider>;
  const qc = new QueryClient();
  view.rerender(inEnglish(ready, qc));
  await screen.findByRole('alert');
  view.rerender(inEnglish({ ...ready, review: 'waiting' }, qc));
  expect(screen.getByText(en['themeDesign.state.waiting'])).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('button', { name: en['themeDesign.send'] })).toBeNull();
  expect(save).toHaveBeenCalledOnce();
});

it.each(['declined', 'superseded'] as const)('THM-10 R2: %s themes only send again on an explicit press', async (review) => {
  const save = vi.fn().mockResolvedValue(true);
  const data: PictureStepsData = { id: 'build', version: 4, maker: 'opaque',
    left: { today: 30, month: 99, build: 40, teacherMonth: 60 }, ready: 2, total: 2, working: 0, scheme: 'light', review,
    pictures: [
      { id: 'mascot.idle', sha: 'mascot', state: 'ready', choice: 'own', attempts: 1, failure: null },
      { id: 'scene.back', sha: 'scene', state: 'ready', choice: 'own', attempts: 1, failure: null },
    ] };
  wrap(<PictureSteps teacher data={data} queue={vi.fn()} save={save} refresh={vi.fn().mockResolvedValue({})} pictureUrl={() => '/fake.webp'} />, 'en');
  expect(screen.getByText(en[`themeDesign.state.${review}`])).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: en['themeDesign.send'] }));
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith(4));
});

it('THM-10 N4/N6: refuses payment until extra words are saved, and recovers a lost reply', async () => {
  const pictures: B.TeacherBuild['pictures'] = [
    { id: 'mascot.idle', sha: 'mascot', choice: 'own', state: 'ready', attempts: 1, failure: null, note: '' },
    { id: 'scene.back', sha: null, choice: 'base', state: 'empty', attempts: 0, failure: null, note: '' },
  ];
  const fixture = { id: 'build', version: 1, maker: 'opaque', working: 0, ready: 1, total: 2,
    look: { scheme: 'light' }, left: { today: 10, month: 20, build: 20, teacherMonth: 20 },
    review: { state: 'making' }, pictures } as B.TeacherBuild;
  const queue = vi.fn();
  let applies = false;
  api.mockImplementation(async () => {
    if (!applies) throw new ApiError(400, 'VALIDATION_ERROR', 'fictional diagnostic', { reason: 'NAME_IN_PROMPT' });
    throw new TypeError('lost reply');
  });
  const scene = () => screen.getByRole('button', { name: en['themeDesign.buyOtherOne'] });
  function Sample() {
    const [build, setBuild] = useState(fixture);
    const refresh = async () => {
      if (applies) setBuild({ ...fixture, version: 2, pictures: [{ ...pictures[0]!, note: 'blue scarf' }, pictures[1]!] });
    };
    return <PictureChanges build={build} update={setBuild} refresh={refresh} disabled={false}
      steps={(dirty, busy) => <PictureSteps teacher data={{ ...build, scheme: 'light', review: 'making' }} notePending={dirty} pictureBusy={busy}
        queue={queue} save={vi.fn()} refresh={refresh} pictureUrl={() => '/fake.webp'} />} />;
  }
  wrap(<Sample />, 'en');
  screen.getByText(en['themeDesign.editPictures'], { selector: 'summary' }).parentElement!.setAttribute('open', '');
  const note = screen.getByRole('textbox', { name: en['themeDesign.pictureNote'] });
  expect(screen.getByText(en['themeDesign.noNames'])).toBeTruthy();
  fireEvent.change(note, { target: { value: 'blue scarf' } });
  expect(scene()).toHaveProperty('disabled', true);
  expect(screen.getByText(en['themeDesign.saveWordsFirst'])).toBeTruthy();
  const saveNote = screen.getByRole('button', { name: en['common.save'] });
  fireEvent.click(saveNote);
  await screen.findByText(/Remove.*names/iu);
  expect(scene()).toHaveProperty('disabled', true);
  applies = true;
  fireEvent.click(saveNote);
  await waitFor(() => expect(scene()).not.toHaveProperty('disabled', true));
  expect(note).toHaveProperty('value', 'blue scarf');
  expect(saveNote).toHaveProperty('disabled', true);
  expect(queue).not.toHaveBeenCalled();
});

const extraWordsBuild = {
  id: 'build', version: 1, working: 0, maker: 'opaque', ready: 2, total: 3,
  left: { today: 10, month: 20, build: 20, teacherMonth: 20 }, look: { scheme: 'light' }, review: { state: 'making' },
  pictures: [
    { id: 'mascot.idle', note: 'blue scarf', sha: 'mascot', choice: 'own', state: 'ready', attempts: 1, failure: null },
    { id: 'pattern', note: '', sha: 'pattern', choice: 'own', state: 'ready', attempts: 1, failure: null },
    { id: 'scene.back', note: '', sha: null, choice: 'base', state: 'empty', attempts: 0, failure: null },
  ],
} as B.TeacherBuild;

function changePictures(build: B.TeacherBuild, queue = vi.fn()) {
  return <PictureChanges build={build} update={vi.fn()} refresh={vi.fn().mockResolvedValue({})} disabled={false}
    steps={(dirty, busy) => <PictureSteps teacher data={{ ...build, scheme: 'light', review: 'making' }} notePending={dirty} pictureBusy={busy}
      queue={queue} save={vi.fn()} refresh={vi.fn()} pictureUrl={() => '/fake.webp'} />} />;
}

function openExtraWords() {
  screen.getByText(en['themeDesign.editPictures'], { selector: 'summary' }).parentElement!.setAttribute('open', '');
  return screen.getByRole<HTMLTextAreaElement>('textbox', { name: en['themeDesign.pictureNote'] });
}

it.each([false, true])('D-372: the teacher cannot buy a pose before their own resting mascot (copy: %s)', async (copy) => {
  const user = userEvent.setup();
  const b = { ...extraWordsBuild, ...(copy ? { builtinCopy: true as const } : {}), pictures: [
    ...extraWordsBuild.pictures.map((p) => p.id === 'mascot.idle'
      ? { ...p, choice: 'base' as const, ...(copy ? { baseChosen: true as const } : { sha: null, state: 'empty' as const }) } : p),
    { ...extraWordsBuild.pictures[2]!, id: 'mascot.cheer' },
  ] };
  api.mockResolvedValue(b);
  wrap(<PictureChanges build={b} update={vi.fn()} refresh={vi.fn()} disabled={false} />, 'en');
  openExtraWords();
  const pay = screen.getByRole('button', { name: en[copy ? 'themeCopy.replaceOne' : 'themeDesign.retryOne'] });
  const select = screen.getByRole('combobox', { name: en['themeDesign.editPictures'] });
  expect(pay).toHaveProperty('disabled', false);
  await user.selectOptions(select, 'mascot.cheer');
  expect(pay).toHaveProperty('disabled', true);
  expect(screen.getByText(en['themeCopy.poseNeedsOwnIdle'])).toBeTruthy();
  await user.click(pay);
  expect(api).not.toHaveBeenCalled();
  await user.selectOptions(select, 'illustration.celebration');
  await user.click(pay);
  expect(api).toHaveBeenCalledExactlyOnceWith(B.teacherMakeBuildPictures, expect.objectContaining({ pictures: ['illustration.celebration'] }));
});

it('THM-10 C1: typing spaces and newlines preserves the exact extra words until Save', async () => {
  const user = userEvent.setup();
  api.mockResolvedValue(extraWordsBuild);
  wrap(changePictures(extraWordsBuild), 'en');
  const field = openExtraWords();
  const save = screen.getByRole('button', { name: en['common.save'] });
  await user.click(field);
  field.setSelectionRange(field.value.length, field.value.length);
  await user.keyboard(' ');
  expect(field.value).toBe('blue scarf ');
  expect(save).toHaveProperty('disabled', true);
  expect(screen.getByRole('button', { name: en['themeDesign.buyOtherOne'] })).toHaveProperty('disabled', false);
  await user.keyboard('{Enter}');
  expect(field.value).toBe('blue scarf \n');
  expect(save).toHaveProperty('disabled', true);
  await user.keyboard('{Backspace}and hat');
  expect(field.value).toBe('blue scarf and hat');
  await user.click(save);
  expect(api).toHaveBeenCalledExactlyOnceWith(B.teacherUpdateBuildPicture, { id: 'build', picture: 'mascot.idle', note: 'blue scarf and hat', was: 'blue scarf' });
});

it('THM-10 C4: remaking a finished pattern cannot spend the last picture needed by the batch', async () => {
  const user = userEvent.setup();
  wrap(changePictures({ ...extraWordsBuild, left: { ...extraWordsBuild.left, today: 1 } }), 'en');
  openExtraWords();
  await user.selectOptions(screen.getByRole('combobox', { name: en['themeDesign.editPictures'] }), 'pattern');
  expect(screen.getByRole('button', { name: en['themeDesign.retryOne'] })).toHaveProperty('disabled', true);
  expect(screen.getByText(en['themeDesign.remakePictureNeedsRoom'] + ' ' + en['themeDesign.blocked.today'])).toBeTruthy();
  expect(screen.getByRole('button', { name: en['themeDesign.buyOtherOne'] })).toHaveProperty('disabled', false);
  expect(api).not.toHaveBeenCalled();
});

it('THM-10 D2: a left-out texture does not get the last picture; restarting the mascot counts it once', async () => {
  const user = userEvent.setup();
  wrap(changePictures({ ...extraWordsBuild, left: { ...extraWordsBuild.left, today: 2 }, pictures: [
    { ...extraWordsBuild.pictures[0]!, choice: 'none', sha: null }, extraWordsBuild.pictures[2]!,
    { ...extraWordsBuild.pictures[2]!, id: 'texture', choice: 'none' },
  ] }), 'en');
  openExtraWords();
  const pay = screen.getByRole('button', { name: en['themeDesign.retryOne'] });
  expect(pay).toHaveProperty('disabled', false);
  await user.selectOptions(screen.getByRole('combobox', { name: en['themeDesign.editPictures'] }), 'texture');
  cleanup();
  wrap(changePictures({ ...extraWordsBuild, left: { ...extraWordsBuild.left, today: 1 }, pictures: [
    ...extraWordsBuild.pictures, { ...extraWordsBuild.pictures[2]!, id: 'texture', choice: 'none' },
  ] }), 'en');
  openExtraWords();
  await user.selectOptions(screen.getByRole('combobox', { name: en['themeDesign.editPictures'] }), 'texture');
  expect(screen.getByRole('button', { name: en['themeDesign.retryOne'] })).toHaveProperty('disabled', true);
});

it('THM-10 D5/D6: explains the borrowed poses and does not sell one while the resting mascot is left out', async () => {
  const user = userEvent.setup();
  wrap(changePictures({ ...extraWordsBuild, pictures: [
    { ...extraWordsBuild.pictures[0]!, choice: 'none' }, ...extraWordsBuild.pictures.slice(1),
    { ...extraWordsBuild.pictures[2]!, id: 'mascot.cheer' },
  ] }), 'en');
  openExtraWords();
  await user.selectOptions(screen.getByRole('combobox', { name: en['themeDesign.editPictures'] }), 'mascot.cheer');
  expect(screen.getByText(en['themeDesign.baseMascotElsewhere'])).toBeTruthy();
  expect(screen.getByText(en['themeCopy.poseNeedsOwnIdle'])).toBeTruthy();
  expect(screen.getByRole('button', { name: en['themeDesign.retryOne'] })).toHaveProperty('disabled', true);
});

it('THM-10 D7: picture selection retains drafts and a lost paid reply stays an error', async () => {
  const user = userEvent.setup();
  const saved = { ...extraWordsBuild, pictures: [{ ...extraWordsBuild.pictures[0]!, note: 'a new scarf' }, ...extraWordsBuild.pictures.slice(1)] };
  function Sample() {
    const [build, update] = useState(extraWordsBuild);
    return <PictureChanges build={build} update={update} refresh={async () => update(saved)} disabled={false}
      steps={(dirty) => <span data-testid="dirty">{String(dirty)}</span>} />;
  }
  api.mockRejectedValueOnce(new TypeError('lost reply'));
  wrap(<Sample />, 'en');
  const field = openExtraWords();
  const picker = screen.getByRole('combobox');
  fireEvent.change(field, { target: { value: 'a new scarf' } });
  await user.selectOptions(picker, 'pattern');
  expect(field.value).toBe('');
  expect(screen.getByTestId('dirty').textContent).toBe('true');
  await user.selectOptions(picker, 'mascot.idle');
  expect(field.value).toBe('a new scarf');
  await user.click(screen.getByRole('button', { name: en['common.save'] }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toBeTruthy());
  expect(screen.getByRole('status').textContent).not.toBe(en['common.saved']);
  expect(api).toHaveBeenCalledTimes(1);
});

it('THM-10 C5: a choice save is not unsaved words; stale words disable payment', async () => {
  const queue = vi.fn();
  let finish!: (data: B.TeacherBuild) => void;
  api.mockImplementationOnce(() => new Promise<B.TeacherBuild>((resolve) => { finish = resolve; }));
  const host = (build: B.TeacherBuild) => <I18nProvider locale="en">{changePictures(build, queue)}</I18nProvider>;
  const view = render(host(extraWordsBuild));
  const note = openExtraWords();
  const main = () => screen.getByRole('button', { name: en['themeDesign.buyOtherOne'] });
  fireEvent.click(screen.getByRole('button', { name: en['themeDesign.keepPicture'] }));
  expect(main()).toHaveProperty('disabled', true);
  expect(screen.queryByText(en['themeDesign.saveWordsFirst'])).toBeNull();
  await act(async () => finish(extraWordsBuild));
  expect(main()).toHaveProperty('disabled', false);
  fireEvent.change(note, { target: { value: 'yellow scarf' } });
  view.rerender(host({ ...extraWordsBuild, version: 2, pictures: extraWordsBuild.pictures.map((p) =>
    p.id === 'mascot.idle' ? { ...p, note: 'red scarf' } : p) }));
  fireEvent.change(note, { target: { value: 'blue scarf' } });
  expect(main()).toHaveProperty('disabled', true);
  expect(screen.getByText(en['themeDesign.saveWordsFirst'])).toBeTruthy();
  expect(screen.getByRole('button', { name: en['themeDesign.retryOne'] })).toHaveProperty('disabled', true);
  expect(queue).not.toHaveBeenCalled();
});

it.each(['build', 'todayLimit', 'monthLimit'] as const)('THM-10 C6: administrators can raise the %s limit in AI tools', (reason) => {
  const limits = { today: reason === 'todayLimit' ? 0 : 2, month: reason === 'monthLimit' ? 0 : 2, build: reason === 'build' ? 0 : 2 };
  wrap(<PictureSteps data={{ ...extraWordsBuild, scheme: 'light', review: 'making', left: { ...limits, limits } }}
    queue={vi.fn()} save={vi.fn()} refresh={vi.fn()} pictureUrl={() => '/fake.webp'} />, 'en');
  expect(screen.getByText(en[`themeDesign.adminBlocked.${reason}`], { exact: false })).toBeTruthy();
  expect(screen.getByRole('link', { name: en['themes.build.readiness.link'] })).toHaveProperty('pathname', '/admin/ai-tools');
  expect(screen.queryByText(/Ask an administrator/u)).toBeNull();
});

it.each(['en', 'tr'] as const)('D-373: tells teachers only about their free options after repeated refusals (%s)', (locale) => {
  const words = locale === 'en' ? en : tr;
  const queue = vi.fn();
  const data: PictureStepsData = { ...extraWordsBuild, scheme: 'light', review: 'making', pictures: [
    { id: 'mascot.idle', sha: null, choice: 'base', state: 'failed', attempts: 2, failure: 'cutOff', repeatedRefusal: true },
  ] };
  wrap(<PictureSteps teacher data={data} queue={queue} save={vi.fn()} refresh={vi.fn()} pictureUrl={() => '/fake.webp'} />, locale);
  expect(screen.getByText(words['themeDesign.failure.cutOff'], { exact: false })).toBeTruthy();
  const advice = screen.getByText(words['themeDesign.repeatedRefusal']);
  expect(advice.textContent).toContain(words['themeDesign.noPicture']);
  expect(advice.textContent).toContain(locale === 'tr' ? 'ek açıklama' : 'extra words');
  expect(advice.textContent?.toLowerCase()).not.toContain(words['themes.build.upload'].toLowerCase());
  expect(advice.textContent).not.toContain(words['themes.build.choice.base']);
  expect(queue).not.toHaveBeenCalled();
});

it.each(['en', 'tr'] as const)('D-373: shows guided administrators the actual retry quote and their free choices (%s)', (locale) => {
  const words = locale === 'en' ? en : tr;
  const queue = vi.fn();
  const prompt = 'Draw it much smaller this time.';
  const data: PictureStepsData = { ...extraWordsBuild, working: 0, scheme: 'light', review: 'making', pictures: [
    { id: 'mascot.idle', sha: null, choice: 'base', state: 'failed', attempts: 2, failure: 'cutOff', repeatedRefusal: true, prompt },
  ] };
  wrap(<PictureSteps data={data} queue={queue} save={vi.fn()} refresh={vi.fn()} pictureUrl={() => '/fake.webp'} />, locale);
  expect(screen.getByText(words['themes.build.failure.cutOff'], { exact: false })).toBeTruthy();
  const advice = screen.getByText(words['themeDesign.adminRefusalChoices'], { exact: false });
  for (const option of ['themeDesign.editPictures', 'themes.build.choice.base', 'themes.build.choice.none', 'themes.build.upload'] as const) {
    expect(advice.textContent).toContain(words[option]);
  }
  expect(screen.getByText(prompt, { selector: 'pre' }).closest('details')?.textContent).toContain(words['themes.build.prompt']);
  expect(queue).not.toHaveBeenCalled();
});

it('D-373: card texture has a quote and free omission, but no extra words editor or advice', async () => {
  const user = userEvent.setup();
  const build: B.TeacherBuild = { ...extraWordsBuild, pictures: [...extraWordsBuild.pictures, {
    id: 'texture', choice: 'base', state: 'failed', attempts: 2, failure: 'unusable', repeatedRefusal: true,
    sha: null, note: 'an old note', prompt: 'Plain near-white grain.',
  }] };
  wrap(changePictures(build), 'en');
  openExtraWords();
  await user.selectOptions(screen.getByRole('combobox', { name: en['themeDesign.editPictures'] }), 'texture');
  expect(screen.queryByRole('textbox', { name: en['themeDesign.pictureNote'] })).toBeNull();
  expect(screen.queryByRole('button', { name: en['common.save'] })).toBeNull();
  expect(screen.getByRole('button', { name: en['themeDesign.noPicture'] })).toBeTruthy();
  expect(screen.getAllByText('Plain near-white grain.', { selector: 'pre' }).length).toBeGreaterThan(0);
  expect(screen.getByText(en['themeDesign.repeatedTextureRefusal']).textContent).not.toContain('extra words');
  expect(api).not.toHaveBeenCalled();
});

it.each([false, true])('THM-10 N9/N4: a refused teacher save explains the next step without placeholders (waiting limit: %s)', async (limit) => {
  const data: PictureStepsData = { id: 'build', version: 6, maker: null, ready: 1, total: 1, working: 0, scheme: 'light', review: 'returned',
    left: { today: 0, month: 0, build: 0 }, pictures: [{ id: 'mascot.idle', sha: 'mascot', choice: 'own', state: 'ready', attempts: 1, failure: null }] };
  const save = limit ? vi.fn().mockRejectedValue(new ApiError(409, 'CONFLICT', 'fictional', { reason: 'THEME_DRAFT_LIMIT', limit: 5 }))
    : vi.fn().mockResolvedValue(false);
  wrap(<PictureSteps teacher data={data} queue={vi.fn()} save={save} refresh={vi.fn().mockResolvedValue({})} pictureUrl={() => '/fake.webp'} />, 'en');
  fireEvent.click(screen.getByRole('button', { name: en['themeDesign.send'] }));
  const err = await screen.findByRole('alert');
  expect(err.textContent).toBe(limit ? en['themeDesign.waitingOwn'].replace('{limit}', '5') : en['themeDesign.notSent']);
});

it('THM-10 R4: a paid retry waits for the new note to save and quotes its new prompt and version', async () => {
  const fixture = {
    id: 'build', version: 4, working: 0, maker: 'opaque', left: { today: 12, month: 50, build: 50, teacherMonth: 60 },
    look: { scheme: 'light' }, pictures: [{ id: 'mascot.idle', note: 'old words', sha: 'mascot' }],
  } as B.TeacherBuild;
  let refuses = true;
  api.mockImplementation(async (ep) => {
    if (ep === B.teacherUpdateBuildPicture && refuses) throw new Error('rejected');
    return { ...fixture, version: 5, pictures: [{ ...fixture.pictures[0]!, note: '', prompt: 'Draw it much smaller this time.' }] };
  });
  const refresh = vi.fn().mockResolvedValue({});
  function Sample() {
    const [build, update] = useState(fixture);
    return <PictureChanges build={build} update={update} refresh={refresh} disabled={false} />;
  }
  wrap(<Sample />, 'en');
  const details = screen.getByText(en['themeDesign.editPictures'], { selector: 'summary' }).parentElement!;
  details.setAttribute('open', '');
  const note = screen.getByRole('textbox', { name: en['themeDesign.pictureNote'] }) as HTMLTextAreaElement;
  expect(note.value).toBe('old words');
  fireEvent.change(note, { target: { value: '' } });
  const pay = screen.getByRole('button', { name: en['themeDesign.retryOne'] });
  expect(pay).toHaveProperty('disabled', true);
  fireEvent.click(screen.getByRole('button', { name: en['common.save'] }));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(api.mock.calls).toEqual([[B.teacherUpdateBuildPicture, { id: 'build', picture: 'mascot.idle', note: '', was: 'old words' }]]);
  expect(screen.getByRole('button', { name: en['common.save'] })).toHaveProperty('disabled', false);
  refuses = false;
  fireEvent.click(screen.getByRole('button', { name: en['common.save'] }));
  await screen.findByText('Draw it much smaller this time.', { selector: 'pre' });
  expect(api.mock.calls.every(([ep]) => ep === B.teacherUpdateBuildPicture)).toBe(true);
  fireEvent.click(pay);
  await waitFor(() => expect(api).toHaveBeenCalledWith(B.teacherMakeBuildPictures, { id: 'build', version: 5, maker: 'opaque', pictures: ['mascot.idle'], opId: expect.any(String) }));
});
