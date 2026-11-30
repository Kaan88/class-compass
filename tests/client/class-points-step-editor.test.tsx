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
/** What the preview answers: a result, 'fail' (an error) or 'pending' (never answers). */
let previewMode: { children: number; available: boolean } | 'fail' | 'pending' = { children: 0, available: true };
const previewed: string[] = [];
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/client/lib/api.ts')>();
  return {
    ...actual,
    call: vi.fn(async (ep: { path: string; method: string }, input: Record<string, unknown>) => {
      if (ep.path === '/api/teacher/contexts') return { contexts: [{ id: 'ctx-1', className: '3-A', subjectName: { en: 'English' }, subjectId: 's', mainLanguage: 'en', secondLanguageEnabled: false, studentPageMainLanguage: null, studentPageSecondLanguageEnabled: null, modules: {} }], media: {}, available: {} };
      if (ep.path.endsWith('/class-points/steps') && ep.method === 'GET') return { enabled: true, steps };
      if (ep.path.endsWith('/steps-preview')) {
        previewed.push(`${input.threshold}:${String(input.stepId ?? 'new')}`);
        if (previewMode === 'fail') throw new Error('preview failed');
        if (previewMode === 'pending') return new Promise(() => {});
        return previewMode;
      }
      if (ep.path === '/api/teacher/class-points/steps/:stepId/archive') {
        sent.push({ path: ep.path, input });
        return { step: step({}), quietly: 0 };
      }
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
  previewed.length = 0;
  previewMode = { children: 0, available: true };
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
    await waitFor(() => expect((screen.getByTestId('points-step-save') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId('points-step-save'));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.input).toEqual({ stepId: 'step-1', pictureIds: ['pic-1', 'pic-2'], pictureVersion: 'v1' });
  });

  it('a kind change (it clears the pictures) names the version the editor opened with, so an old tab cannot replace the links blind (third pass, M1)', async () => {
    renderPage(<ClassPointsStepsPage search={{}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the step at 3 points' }));
    fireEvent.change(await screen.findByLabelText('Reward'), { target: { value: 'privilege' } });
    const text = await screen.findByTestId('points-step-text');
    fireEvent.change(within(text).getAllByRole('textbox')[0]!, { target: { value: 'Pick the song' } });
    await waitFor(() => expect((screen.getByTestId('points-step-save') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId('points-step-save'));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.input).toMatchObject({ stepId: 'step-1', kind: 'privilege', pictureVersion: 'v1' });
  });

  it('a conflict closes the editor and says to open the step again', async () => {
    failWith = new ApiError(409, 'CONFLICT', 'changed', { reason: 'STEP_CHANGED' });
    renderPage(<ClassPointsStepsPage search={{}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the step at 3 points' }));
    fireEvent.click(await screen.findByLabelText(/Night Owl/u));
    await waitFor(() => expect((screen.getByTestId('points-step-save') as HTMLButtonElement).disabled).toBe(false));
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

describe('Save and Use again need a successful preview (CPT-5, Astra review 2026-11-30)', () => {
  const saveButton = () => screen.getByTestId('points-step-save') as HTMLButtonElement;

  it('Save is off while the preview is pending or failed, and on once it answered for the number in the box', async () => {
    previewMode = 'pending';
    renderPage(<ClassPointsStepsPage search={{}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the step at 3 points' }));
    fireEvent.click(await screen.findByLabelText(/Night Owl/u));
    await waitFor(() => expect(previewed).toContain('3:step-1'));
    expect(saveButton().disabled).toBe(true);
    cleanup();
    previewMode = 'fail';
    renderPage(<ClassPointsStepsPage search={{}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the step at 3 points' }));
    fireEvent.click(await screen.findByLabelText(/Night Owl/u));
    await screen.findByRole('alert');
    expect(saveButton().disabled).toBe(true);
  });

  it('a number typed after the preview has no preview yet, so Save waits for the new one', async () => {
    renderPage(<ClassPointsStepsPage search={{}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the step at 3 points' }));
    const points = await screen.findByTestId('points-step-points');
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    previewMode = 'pending';
    fireEvent.change(within(points).getByRole('textbox'), { target: { value: '5' } });
    await waitFor(() => expect(saveButton().disabled).toBe(true));
  });

  it('Use again asks for the preview first: nothing is restored when it fails, a taken number says so, children who would reach it are shown before it is confirmed', async () => {
    const restore = () => sent.filter((x) => x.path.endsWith('/archive'));
    previewMode = 'fail';
    renderPage(<ClassPointsStepsPage search={{}} />);
    fireEvent.click(await screen.findByText(/Removed steps/u));
    const useAgain = () => within(screen.getByTestId('points-steps-removed')).getByTestId('points-step-archive');
    fireEvent.click(useAgain());
    await waitFor(() => expect(previewed).toContain('8:step-2'));
    expect(restore()).toEqual([]);
    previewMode = { children: 2, available: true };
    fireEvent.click(useAgain());
    expect((await screen.findByTestId('points-step-restore-quiet')).textContent).toContain('2');
    expect(restore()).toEqual([]);
    fireEvent.click(screen.getByTestId('points-step-restore-ok'));
    await waitFor(() => expect(restore()).toHaveLength(1));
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
