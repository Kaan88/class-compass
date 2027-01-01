import { useEffect, useId, useRef, useState } from 'react';
import { copyBuiltinTheme, teacherCopyBuiltinTheme } from '../../../shared/contracts/themeBuilds.ts';
import type { BuiltinThemeKey } from '../../../shared/themes.ts';
import { call } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { Button } from '../../ui/Button.tsx';

export function CopyThemeButton({ theme, name, role, onOpen }: {
  theme: BuiltinThemeKey; name: string; role: 'admin' | 'teacher'; onOpen: (id: string) => void | Promise<void>;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const errorId = useId();
  const locked = useRef(false);
  const operation = useRef<string | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const make = async () => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError(false);
    try {
      // A lost reply is retried with the same id; returning to the list starts a new operation.
      operation.current ??= crypto.randomUUID();
      const copy = await call(role === 'admin' ? copyBuiltinTheme : teacherCopyBuiltinTheme, { key: theme, opId: operation.current });
      if (mounted.current) await onOpen(copy.id);
    } catch {
      if (mounted.current) setError(true);
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  return <div>
    <Button size="small" isPending={busy} aria-label={t('themeCopy.makeNamed', { name })}
      aria-describedby={error ? errorId : undefined} onPress={() => void make()}>{t(busy ? 'themeCopy.busy' : 'themeCopy.make')}</Button>
    {error ? <p id={errorId} role="alert">{t('themeCopy.error')}</p> : null}
  </div>;
}
