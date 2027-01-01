import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useI18n } from '../../../lib/i18n.tsx';

export function ColorField({ label, value, fallback, onPick, onLive, onCancelPick, onText, issue, opaque = true, showSwatch = false }: {
  label: string; value: string; fallback: string; onPick: (value: string) => void; onLive?: (value: string) => void;
  onCancelPick?: () => void;
  onText: (value: string) => void; issue?: ReactNode; opaque?: boolean; showSwatch?: boolean;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLInputElement>(null);
  const handlers = useRef({ onPick, onLive, alpha: opaque ? '' : fallback.slice(7) });
  const id = useId();
  const valid = (opaque ? /^#[0-9a-f]{6}$/iu : /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu).test(value.trim());
  useEffect(() => { handlers.current = { onPick, onLive, alpha: opaque ? '' : fallback.slice(7) }; }, [onPick, onLive, opaque, fallback]);
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    const live = () => handlers.current.onLive?.(input.value + handlers.current.alpha);
    const commit = () => handlers.current.onPick(input.value + handlers.current.alpha);
    input.addEventListener('input', live);
    input.addEventListener('change', commit);
    return () => {
      input.removeEventListener('input', live);
      input.removeEventListener('change', commit);
    };
  }, []);
  useEffect(() => { if (ref.current) ref.current.value = fallback.slice(0, 7); }, [fallback]);
  return <div className="cc-stack cc-look-field">
    {showSwatch ? <span className="cc-look-tone" aria-hidden="true" style={{ backgroundColor: fallback }} /> : null}
    <div className="cc-look-color">
      <label className="cc-look-color__label" htmlFor={id + '-code'}>{label}</label>
      <input ref={ref} type="color" aria-label={t('lookEditor.colorPicker', { label })} defaultValue={fallback.slice(0, 7)} onBlur={(event) => {
        onCancelPick?.();
        event.currentTarget.value = fallback.slice(0, 7);
      }} />
      <input id={id + '-code'} value={value} onChange={(event) => onText(event.currentTarget.value)} spellCheck={false} autoComplete="off"
        aria-invalid={Boolean(issue) || !valid && Boolean(value)} aria-describedby={id} />
    </div>
    <div id={id}>{!valid && value ? <p>{t(opaque ? 'lookEditor.hexOpaque' : 'lookEditor.hexAlpha')}</p> : null}{issue}</div>
  </div>;
}
