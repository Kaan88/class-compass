/**
 * The picture editor of "Use my own picture" (S24, D-184): a lazy chunk of the student page, drawn on a
 * canvas on the device. Drag (or the arrow keys) moves the picture inside the circle, Zoom and
 * Brightness are labelled sliders, Turn left / Turn right / Mirror / Start again are buttons, and the
 * picture is previewed at the large and small card sizes. "Send to my teacher" makes ONE square
 * 512 px picture and uploads it once; the server checks and re-encodes it again.
 *
 * The maths (`clampState`, `keyMove`, `scaleOf`, `pictureMatrix`, `turned`) is pure and unit-tested (in ../ui/pictureCrop.ts since S46);
 * the component only draws and listens.
 */
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { AVATAR_PICTURE_EDGE } from '../../shared/avatarPictures.ts';
import { useI18n } from '../lib/i18n.tsx';
import { Button } from '../ui/Button.tsx';
import { IconUndo, IconUpload } from '../ui/icons.tsx';
import { START, ZOOM_MIN, ZOOM_MAX, clampState, keyMove, drawInto, turned, type EditState, type PictureSource } from '../ui/pictureCrop.ts';

// The maths moved to ../ui/pictureCrop.ts (S46) so the teacher's character upload uses it too; re-exported for the student page and its tests.
export { START, ZOOM_MIN, ZOOM_MAX, KEY_STEP, turnedSize, scaleOf, clampState, keyMove, pictureMatrix, applyMatrix, turned, drawInto } from '../ui/pictureCrop.ts';
export type { EditState, PictureSource, Matrix } from '../ui/pictureCrop.ts';

export default function PictureEditor({ source, busy, onSend, onCancel }: { source: PictureSource; busy: boolean; onSend: (blob: Blob) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const id = useId();
  const [state, setState] = useState<EditState>(START);
  const main = useRef<HTMLCanvasElement>(null);
  const large = useRef<HTMLCanvasElement>(null);
  const small = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; px: number } | null>(null);
  const update = useCallback((f: (s: EditState) => EditState) => setState((s) => clampState(source.width, source.height, f(s))), [source]);

  useEffect(() => {
    if (main.current) drawInto(main.current, source, state, AVATAR_PICTURE_EDGE);
    if (large.current) drawInto(large.current, source, state, 144);
    if (small.current) drawInto(small.current, source, state, 72);
  }, [source, state]);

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
  const onPointerUp = () => {
    drag.current = null;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const m = keyMove(e.key, e.shiftKey);
    if (!m) return;
    e.preventDefault();
    update((s) => ({ ...s, x: s.x + m.dx, y: s.y + m.dy }));
  };
  const send = () => {
    // Busy: a second press is ignored (`aria-busy`, never a grey button, D-267).
    if (busy) return;
    const c = document.createElement('canvas');
    drawInto(c, source, state, AVATAR_PICTURE_EDGE);
    c.toBlob((b) => b && onSend(b), 'image/png');
  };

  return (
    <section className="cc-card cc-stack cc-picture-editor" aria-labelledby={`${id}-title`} data-testid="picture-editor" data-cc-solid="">
      <h2 id={`${id}-title`} className="cc-h2">
        {t('avatar.picture.editor.title')}
      </h2>
      <p id={`${id}-help`} className="cc-muted">
        {t('avatar.picture.editor.help')}
      </p>
      <div className="cc-picture-editor__layout">
        <div
          className="cc-picture-editor__stage"
          tabIndex={0}
          role="group"
          aria-label={t('avatar.picture.editor.area')}
          aria-describedby={`${id}-help`}
          onKeyDown={onKeyDown}
          data-testid="picture-stage"
        >
          <canvas
            ref={main}
            className="cc-picture-editor__canvas"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            aria-hidden="true"
          />
        </div>
        <div className="cc-stack cc-picture-editor__controls">
          <div className="cc-field">
            <label htmlFor={`${id}-zoom`} className="cc-field__label">
              {t('avatar.picture.editor.zoom')}
            </label>
            <input
              id={`${id}-zoom`}
              className="cc-range cc-picture-editor__range"
              type="range"
              min={ZOOM_MIN * 100}
              max={ZOOM_MAX * 100}
              step={5}
              value={Math.round(state.zoom * 100)}
              aria-valuetext={`${Math.round(state.zoom * 100)} %`}
              onChange={(e) => update((s) => ({ ...s, zoom: Number(e.target.value) / 100 }))}
              data-testid="picture-zoom"
            />
          </div>
          <div className="cc-field">
            <label htmlFor={`${id}-bright`} className="cc-field__label">
              {t('avatar.picture.editor.brightness')}
            </label>
            <input
              id={`${id}-bright`}
              className="cc-range cc-picture-editor__range"
              type="range"
              min={50}
              max={150}
              step={5}
              value={state.brightness}
              aria-valuetext={`${state.brightness} %`}
              onChange={(e) => update((s) => ({ ...s, brightness: Number(e.target.value) }))}
              data-testid="picture-brightness"
            />
          </div>
          <div className="cc-picture-editor__buttons">
            <Button onPress={() => update((s) => turned(s, -1))} data-testid="picture-turn-left">
              {t('avatar.picture.editor.turnLeft')}
            </Button>
            <Button onPress={() => update((s) => turned(s, 1))} data-testid="picture-turn-right">
              {t('avatar.picture.editor.turnRight')}
            </Button>
            <Button aria-pressed={state.mirror} onPress={() => update((s) => ({ ...s, mirror: !s.mirror, x: -s.x }))} data-testid="picture-mirror">
              {t('avatar.picture.editor.mirror')}
            </Button>
            <Button onPress={() => setState(START)} data-testid="picture-reset">
              <IconUndo />
              {t('avatar.picture.editor.reset')}
            </Button>
          </div>
        </div>
      </div>
      <div className="cc-stack">
        <h3 className="cc-h3">{t('avatar.picture.editor.preview')}</h3>
        <div className="cc-picture-editor__previews">
          <figure className="cc-picture-editor__preview">
            <span className="cc-avatar cc-avatar--lg cc-avatar--picture">
              <canvas ref={large} aria-hidden="true" />
            </span>
            <figcaption className="cc-muted">{t('avatar.picture.editor.previewLarge')}</figcaption>
          </figure>
          <figure className="cc-picture-editor__preview">
            <span className="cc-avatar cc-avatar--sm cc-avatar--picture">
              <canvas ref={small} aria-hidden="true" />
            </span>
            <figcaption className="cc-muted">{t('avatar.picture.editor.previewSmall')}</figcaption>
          </figure>
        </div>
      </div>
      <div className="cc-row">
        <Button onPress={onCancel} data-testid="picture-choose-another">
          {t('avatar.picture.chooseAnother')}
        </Button>
        <Button variant="primary" className="cc-push-right" aria-busy={busy || undefined} onPress={send} data-testid="picture-send">
          <IconUpload />
          {busy ? t('avatar.picture.editor.sending') : t('avatar.picture.editor.send')}
        </Button>
      </div>
    </section>
  );
}
