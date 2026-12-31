// @vitest-environment jsdom
/** THM-10: the same design and purchase states in both languages, with no model or player. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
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

it('THM-10: closing and reopening keeps the description and a returned failure does not buy anything', async () => {
  api.mockImplementation(async (ep) => ep === D.teacherDesignAvailability
    ? { open: true, reason: null, latestId: null } : { id: 'job-id', state: ep === D.teacherDesign ? 'designing' : 'failed', failure: 'invalid' });
  const qc = new QueryClient();
  const view = <DesignPanel role="teacher" {...blankActions} />;
  const first = wrap(view, 'en', qc);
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
  const left = { today: 6, month: 20, build: 10, teacherMonth: 59 };
  const designing = { id, state: 'designing' };
  const ready = {
    id, state: 'ready', maker: 'opaque', left,
    preview: {
      name: { en: 'Kite Garden', tr: 'Uçurtma Bahçesi' },
      mascot: { en: 'A fox watches the kites.', tr: 'Bir tilki uçurtmaları seyrediyor.' },
      adaptation: null, palette: [], letters: { display: 'rounded', weightHeading: 700 }, sounds: null,
    },
  };
  let complete = false;
  api.mockImplementation(async (ep) => {
    if (ep === D.teacherDesignAvailability) return { open: true, reason: null, latestId: complete ? id : null };
    if (ep === D.teacherDesign) return designing;
    if (ep === D.teacherDesignResult) return complete ? ready : designing;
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
  expect(api.mock.calls.some(([ep]) => ep === D.teacherStartDesign)).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: en['themeDesign.buyMascot'] }));
  await waitFor(() => expect(actions.onStarted).toHaveBeenCalledOnce());
  expect(api.mock.calls.filter(([ep]) => ep === D.teacherStartDesign)).toEqual([
    [D.teacherStartDesign, { id, maker: 'opaque', count: 1, opId: expect.any(String) }],
  ]);
  reopened.unmount();

  const other = wrap(content('different-build'), 'en', qc);
  expect((await box() as HTMLTextAreaElement).value).toBe('');
  other.unmount();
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
  expect(screen.getByText(/55 of 60 pictures left/u)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: en['themeDesign.buyOther'].replace('{count}', '1') }));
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
