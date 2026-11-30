// @vitest-environment jsdom
/**
 * The reward step editor sends only what the teacher changed, and a picture list only with the version of the
 * list it opened (CPT-12, D-223 second review): a stale tab can never write back an old list. A removed
 * character step opens for its pictures only. A conflict (`STEP_CHANGED`) closes the editor with the calm
 * message. The character library names every picture with a short reference. Fictional data only.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pictureRef } from '../../src/shared/classPoints.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { en } from '../messages.ts';

const step = (over: Record<string, unknown>) => ({ id: 'step-1', threshold: 3, kind: 'character', label: {}, archived: false, reachedBy: 0, pictureIds: ['pic-1'], pictureVersion: 'v1', ...over });
let steps: Array<ReturnType<typeof step>> = [];
const sent: Array<{ path: string; input: Record<string, unknown> }> = [];
let failWith: unknown = null;
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/client/lib/api.ts')>();
  return {
    ...actual,
    call: vi.fn(async (ep: { path: string; method: string }, input: Record<string, unknown>) => {
      if (ep.path === '/api/teacher/contexts') return { contexts: [{ id: 'ctx-1', className: '3-A', subjectName: { en: 'English' }, subjectId: 's', mainLanguage: 'en', secondLanguageEnabled: false, studentPageMainLanguage: null, studentPageSecondLanguageEnabled: null, modules: {} }], media: {}, available: {} };
      if (ep.path.endsWith('/class-points/steps') && ep.method === 'GET') return { enabled: true, steps };
      if (ep.path.endsWith('/steps-preview')) return { children: 0, available: true };
      if (ep.path === '/api/teacher/class-points/characters') {
        const art = (id: string, en: string) => ({ id, name: { en }, characterId: null, stage: null, starting: true, archived: false, uses: [] });
        return { uploadsEnabled: false, pictures: [art('pic-1', 'Kite Mouse'), art('pic-2', 'Night Owl')], contexts: [], groups: [] };
      }
      if (ep.path === '/api/teacher/class-points/steps/:stepId') {
        sent.push({ path: ep.path, input });
        if (failWith) throw failWith;
        return { step: step({}), quietly: 0 };
      }
      throw new Error(`unexpected ${ep.method} ${ep.path}`);
    }),
  };
});

const { ApiError } = await import('../../src/client/lib/api.ts');
const { ClassPointsStepsPage } = await import('../../src/client/routes/teacher/ClassPointsSteps.tsx');
const { CharacterLibrary } = await import('../../src/client/modules/classPoints/CharacterLibrary.tsx');

const renderPage = (node: React.ReactNode) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><I18nProvider locale="en">{node}</I18nProvider></QueryClientProvider>);
};

beforeEach(() => {
  sent.length = 0;
  failWith = null;
  steps = [step({}), step({ id: 'step-2', threshold: 8, archived: true, pictureIds: [], pictureVersion: 'v0' })];
});
afterEach(cleanup);

describe('the step editor sends only the changed fields (CPT-12)', () => {
  it('a new number alone sends no picture list; a changed list sends it with the version the editor opened', async () => {
    renderPage(<ClassPointsStepsPage search={{}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the step at 3 points' }));
    const points = await screen.findByTestId('points-step-points');
    fireEvent.change(within(points).getByRole('textbox'), { target: { value: '4' } });
    await waitFor(() => expect((screen.getByTestId('points-step-save') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId('points-step-save'));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.input).toEqual({ stepId: 'step-1', threshold: 4 });

    fireEvent.click(await screen.findByRole('button', { name: 'Edit the step at 3 points' }));
    fireEvent.click(await screen.findByLabelText(/Night Owl/u));
    fireEvent.click(screen.getByTestId('points-step-save'));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.input).toEqual({ stepId: 'step-1', pictureIds: ['pic-1', 'pic-2'], pictureVersion: 'v1' });
  });

  it('a conflict closes the editor and says to open the step again', async () => {
    failWith = new ApiError(409, 'CONFLICT', 'changed', { reason: 'STEP_CHANGED' });
    renderPage(<ClassPointsStepsPage search={{}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the step at 3 points' }));
    fireEvent.click(await screen.findByLabelText(/Night Owl/u));
    fireEvent.click(screen.getByTestId('points-step-save'));
    await waitFor(() => expect(screen.queryByTestId('points-step-dialog')).toBeNull());
    expect(en['error.STEP_CHANGED']).toMatch(/Open it again/u);
  });

  it('a removed character step opens for its pictures only: the number is fixed and only the picture list (with its version) is sent', async () => {
    renderPage(<ClassPointsStepsPage search={{}} />);
    fireEvent.click(await screen.findByText(/Removed steps/u));
    fireEvent.click(await screen.findByRole('button', { name: /Edit the pictures of the removed step at 8 points/u }));
    const points = await screen.findByTestId('points-step-points');
    expect((within(points).getByRole('textbox') as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(await screen.findByLabelText(/Kite Mouse/u));
    fireEvent.click(screen.getByTestId('points-step-save'));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.input).toEqual({ stepId: 'step-2', pictureIds: ['pic-1'], pictureVersion: 'v0' });
  });
});

describe('the library shows a short reference for each picture (D-223 second review)', () => {
  it('two pictures with the same name can be told apart', async () => {
    renderPage(<CharacterLibrary />);
    const refs = await screen.findAllByTestId('character-ref');
    expect(refs.map((r) => r.textContent)).toEqual([`Ref. ${pictureRef('pic-1')}`, `Ref. ${pictureRef('pic-2')}`].sort());
    expect(pictureRef('0190f0f0-0000-7000-8000-0000000000aa')).toBe('0000AA');
  });
});
