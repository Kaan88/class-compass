/**
 * "Adjust (optional)" for one character picture on the upload page (S46, D-244, CPT-20): the picture in the circle
 * children will see, moved with the pointer or the arrow keys and zoomed with a labelled slider; "Done" makes one
 * 512 × 512 PNG of the chosen square (the server re-encodes it like any picture); "Cancel" (or Escape) leaves the picture as it
 * was (S46 review). Without it a picture is centred
 * (the server's centre crop, which the round preview already shows). No brightness, turns or mirror: the teacher's
 * picture is not a photo of a child. The maths is the student editor's (`../../ui/pictureCrop.ts`).
 * S49 (D-297): four buttons move the picture too, so a screen reader in browse mode (which keeps the arrow keys for itself)
 * and a touch screen without dragging can move it.
 */
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { AVATAR_PICTURE_EDGE } from '../../../shared/avatarPictures.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { Button } from '../../ui/Button.tsx';
import { IconCheck, IconDown, IconNext, IconPrev, IconUp, IconX } from '../../ui/icons.tsx';
import { START, ZOOM_MAX, ZOOM_MIN, clampState, drawInto, keyMove, type EditState, type PictureSource } from '../../ui/pictureCrop.ts';

/** Opens a chosen picture the way the browser shows it (turned by its camera data); null when it cannot be read here. */
export async function openPicture(file: Blob): Promise<PictureSource | null> {
  if (typeof createImageBitmap !== 'function') return null;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { width: bmp.width, height: bmp.height, draw: bmp };
  } catch {
    return null;
  }
}

/** The 512 × 512 PNG of the square `state` cuts from `source`. */
export function exportSquare(source: PictureSource, state: EditState): Promise<Blob | null> {
  const c = document.createElement('canvas');
  drawInto(c, source, state, AVATAR_PICTURE_EDGE);
  return new Promise((resolve) => (typeof c.toBlob === 'function' ? c.toBlob((b) => resolve(b), 'image/png') : resolve(null)));
}

export function CircleAdjust({ source, fileName, initial = START, onDone, onCancel }: { source: PictureSource; fileName: string; initial?: EditState; onDone: (blob: Blob | null, state: EditState) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const id = useId();
  const [state, setState] = useState<EditState>(() => clampState(source.width, source.height, initial));
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; px: number } | null>(null);
  const update = useCallback((f: (s: EditState) => EditState) => setState((s) => clampState(source.width, source.height, f(s))), [source]);
  useEffect(() => {
    if (canvas.current) drawInto(canvas.current, source, state, AVATAR_PICTURE_EDGE);
  }, [source, state]);
  useEffect(() => {
    stage.current?.focus();
  }, []);
  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    drag.current = { x: e.clientX, y: e.clientY, px: AVATAR_PICTURE_EDGE / Math.max(1, box.width) };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) * d.px;
    const dy = (e.clientY - d.y) * d.px;
    drag.current = { ...d, x: e.clientX, y: e.clientY };
    update((s) => ({ ...s, x: s.x + dx, y: s.y + dy }));
  };
  const move = (key: string, shift = false) => {
    const m = keyMove(key, shift);
    if (!m) return false;
    update((s) => ({ ...s, x: s.x + m.dx, y: s.y + m.dy }));
    return true;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (move(e.key, e.shiftKey)) e.preventDefault();
  };
  const nudges = [
    { key: 'ArrowLeft', label: t('classPoints.upload.nudgeLeft'), Icon: IconPrev },
    { key: 'ArrowRight', label: t('classPoints.upload.nudgeRight'), Icon: IconNext },
    { key: 'ArrowUp', label: t('classPoints.upload.nudgeUp'), Icon: IconUp },
    { key: 'ArrowDown', label: t('classPoints.upload.nudgeDown'), Icon: IconDown },
  ] as const;
  return (
    <div
      className="cc-stack cc-circle-adjust"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        onCancel();
      }}
      data-testid="circle-adjust"
    >
      <p id={`${id}-help`} className="cc-muted">
        {t('classPoints.upload.adjustHint')}
      </p>
      <div
        ref={stage}
        className="cc-circle-adjust__stage"
        tabIndex={0}
        role="group"
        aria-label={t('classPoints.upload.stage', { file: fileName })}
        aria-describedby={`${id}-help`}
        onKeyDown={onKeyDown}
        data-testid="circle-adjust-stage"
      >
        <canvas
          ref={canvas}
          className="cc-circle-adjust__canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          aria-hidden="true"
        />
      </div>
      <div className="cc-row cc-wrap cc-circle-adjust__nudge" role="group" aria-label={t('classPoints.upload.nudge')}>
        {nudges.map(({ key, label, Icon }) => (
          <Button key={key} size="small" aria-label={label} onPress={() => move(key)} data-testid={`circle-adjust-${key}`}>
            <Icon />
          </Button>
        ))}
      </div>
      <div className="cc-field">
        <label htmlFor={`${id}-zoom`} className="cc-field__label">
          {t('classPoints.upload.zoom')}
        </label>
        <input
          id={`${id}-zoom`}
          className="cc-range cc-circle-adjust__range"
          type="range"
          min={ZOOM_MIN * 100}
          max={ZOOM_MAX * 100}
          step={5}
          value={Math.round(state.zoom * 100)}
          aria-valuetext={t('classPoints.upload.zoomValue', { n: Math.round(state.zoom * 100) })}
          onChange={(e) => update((s) => ({ ...s, zoom: Number(e.target.value) / 100 }))}
          data-testid="circle-adjust-zoom"
        />
      </div>
      <div className="cc-row cc-wrap">
        <Button variant="primary" onPress={() => void exportSquare(source, state).then((b) => onDone(b, state))} data-testid="circle-adjust-done">
          <IconCheck />
          {t('classPoints.upload.done')}
        </Button>
        <Button onPress={onCancel} data-testid="circle-adjust-cancel">
          <IconX />
          {t('classPoints.upload.cancel')}
        </Button>
      </div>
    </div>
  );
}
