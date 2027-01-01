import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '../../lib/i18n.tsx';
import { ME_KEY, type Me } from '../../lib/session.ts';
import { Button } from '../../ui/Button.tsx';
import type { EditorProps } from './editor/LookEditor.tsx';

const LookEditor = lazy(() => import('./editor/LookEditor.tsx'));

export function EditLook({ startOpen = false, headingLevel = 3, onPending, onOpen, closedPreview, ...props }: EditorProps & {
  startOpen?: boolean; headingLevel?: 2 | 3; closedPreview?: ReactNode; onOpen?: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const account = useQueryClient().getQueryData<Me | null>(ME_KEY);
  const [resume] = useState(() => {
    try { return Boolean(account && sessionStorage.getItem(`cc-look.${account.id}.${props.role}.${props.kind}.${props.id}`)); }
    catch { return false; }
  });
  const [open, setOpen] = useState(startOpen || resume);
  const [pending, setPending] = useState(resume);
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLDivElement>(null);
  const requested = useRef(startOpen);
  const report = useCallback((busy: boolean) => {
    setPending(busy);
    onPending?.(busy);
  }, [onPending]);
  useLayoutEffect(() => { onOpen?.(open); }, [onOpen, open]);
  useLayoutEffect(() => {
    if (resume) onPending?.(true);
  }, [onPending, resume]);
  useEffect(() => {
    if (open && requested.current) {
      requested.current = false;
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [open]);
  return <div className="cc-stack" data-testid="theme-look-entry">
    {!open ? closedPreview : null}
    <div ref={trigger}><Button aria-expanded={open} isDisabled={open && pending} onPress={() => {
      if (open) { onOpen?.(false); setOpen(false); trigger.current?.querySelector('button')?.focus(); }
      else { onOpen?.(true); requested.current = true; setOpen(true); }
    }}>{t(open ? 'lookEditor.close' : props.readOnlyReason ? 'lookEditor.view' : 'lookEditor.heading')}</Button></div>
    {open ? <>
      <Heading className="cc-h3" ref={heading} tabIndex={-1}>{t('lookEditor.heading')}</Heading>
      <Suspense fallback={<p role="status">{t('common.loading')}</p>}>
        <LookEditor {...props} onPending={report} />
      </Suspense>
    </> : null}
  </div>;
}
