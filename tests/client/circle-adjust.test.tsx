// @vitest-environment jsdom
/**
 * "Adjust (optional)" of a character picture (S46, D-244, CPT-20): the default is the centre square; the arrow keys move
 * the picture inside the circle (never showing an empty edge); "Done" makes one 512 × 512 PNG. The canvas is a stub
 * (jsdom draws nothing); the maths is the student editor's, shared in `ui/pictureCrop.ts`.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CircleAdjust, exportSquare } from '../../src/client/modules/classPoints/CircleAdjust.tsx';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { KEY_STEP, START, clampState, pictureMatrix } from '../../src/client/ui/pictureCrop.ts';
import * as StudentEditor from '../../src/client/student/PictureEditor.tsx';
import { en, tr } from '../messages.ts';

const transforms: number[][] = [];
const sizes: Array<[number, number]> = [];
beforeEach(() => {
  transforms.length = 0;
  sizes.length = 0;
  const ctx = { clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(), setTransform: vi.fn((...m: number[]) => transforms.push(m)), filter: 'none' };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    sizes.push([this.width, this.height]);
    return ctx as unknown as CanvasRenderingContext2D;
  } as never);
  HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback, type?: string) {
    cb(new Blob(['png'], { type: type ?? 'image/png' }));
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const source = { width: 800, height: 400, draw: {} as CanvasImageSource };

it('the maths is shared with the student editor, and its default is the centre square', () => {
  expect(StudentEditor.clampState).toBe(clampState);
  expect(START).toMatchObject({ zoom: 1, x: 0, y: 0, turns: 0, mirror: false });
  const m = pictureMatrix(source.width, source.height, START, 512);
  expect([m.e, m.f]).toEqual([256, 256]); // the picture's centre on the circle's centre
});

it('the exported picture is one 512 × 512 PNG', async () => {
  const blob = await exportSquare(source, START);
  expect(blob?.type).toBe('image/png');
  expect(sizes.at(-1)).toEqual([512, 512]);
});

it('arrow keys move the picture inside the circle, clamped to its edges; Done gives the square and the state', async () => {
  const done = vi.fn();
  render(
    <I18nProvider locale="en">
      <CircleAdjust source={source} fileName="kite_mouse.png" onDone={done} onCancel={() => undefined} />
    </I18nProvider>,
  );
  const stage = screen.getByRole('group', { name: en['classPoints.upload.stage'].replace('{file}', 'kite_mouse.png') });
  expect(document.activeElement).toBe(stage);
  expect(transforms.at(-1)![4]).toBe(256);
  fireEvent.keyDown(stage, { key: 'ArrowRight' });
  expect(transforms.at(-1)![4]).toBe(256 + KEY_STEP);
  // A wide picture moves sideways only up to its edge, and not at all up and down at zoom 1.
  for (let i = 0; i < 40; i += 1) fireEvent.keyDown(stage, { key: 'ArrowRight', shiftKey: true });
  const maxX = clampState(source.width, source.height, { ...START, x: 1e9 }).x;
  expect(transforms.at(-1)![4]).toBe(256 + maxX);
  fireEvent.keyDown(stage, { key: 'ArrowDown' });
  expect(transforms.at(-1)![5]).toBe(256);
  // The zoom is a labelled slider; its value is read in the page's language.
  fireEvent.change(screen.getByLabelText(en['classPoints.upload.zoom']), { target: { value: '200' } });
  expect(screen.getByLabelText(en['classPoints.upload.zoom']).getAttribute('aria-valuetext')).toBe('200%');
  await act(async () => {
    fireEvent.click(screen.getByTestId('circle-adjust-done'));
  });
  expect(done).toHaveBeenCalledTimes(1);
  const [blob, state] = done.mock.calls[0]!;
  expect((blob as Blob).type).toBe('image/png');
  expect(state).toMatchObject({ zoom: 2 });
});

it('the zoom value is read the Turkish way on a Turkish page (%150), Cancel and Escape call onCancel and never onDone (S46 review)', () => {
  const done = vi.fn();
  const cancel = vi.fn();
  render(
    <I18nProvider locale="tr">
      <CircleAdjust source={source} fileName="uçurtma.png" onDone={done} onCancel={cancel} />
    </I18nProvider>,
  );
  const zoom = screen.getByLabelText(tr['classPoints.upload.zoom']);
  fireEvent.change(zoom, { target: { value: '150' } });
  expect(zoom.getAttribute('aria-valuetext')).toBe('%150');
  fireEvent.keyDown(zoom, { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: tr['classPoints.upload.cancel'] }));
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(done).not.toHaveBeenCalled();
});
