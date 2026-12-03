/**
 * "Stop these emails" (S56i, D-352): the public page an email's stop link opens (`/email-stop#t=<token>`), no
 * sign-in. The token is in the fragment, so opening the link never sends it to the server or into a log (like
 * reset links and the student page); the page reads it once and takes it out of the address bar. Opening it
 * changes nothing (link scanners fetch links); only the button POSTs, to the address a mail provider's RFC 8058
 * one-click request uses. The answer is the same for every token, so the page says "if the link was valid" and
 * never whether an account exists. Switching emails back on is only on the signed-in Emails page.
 *
 * Focus: the button stays enabled while the request runs (a disabled button would drop the keyboard focus); when
 * it is done the focus moves to the result, so a screen reader reads it and keyboard users are not left at the top.
 */
import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { EMAIL_STOP_API, kindOfStopToken } from '../../shared/emails.ts';
import { useI18n } from '../lib/i18n.tsx';
import { Button, buttonClass } from '../ui/Button.tsx';
import { Alert } from '../ui/Feedback.tsx';
import { AuthCard } from './AuthCard.tsx';

/** The token in the fragment (`#t=…`). */
const tokenInHash = () => (typeof window === 'undefined' ? '' : (new URLSearchParams(window.location.hash.slice(1)).get('t') ?? ''));

/** POST without cookies: the token in the address is the only credential (`emailLink` access). */
async function stop(token: string): Promise<boolean> {
  try {
    const res = await fetch(`${EMAIL_STOP_API}?${new URLSearchParams({ t: token }).toString()}`, { method: 'POST', credentials: 'omit', headers: { 'x-cc-csrf': '1' } });
    return res.ok;
  } catch {
    return false;
  }
}

export function EmailStopPage() {
  const { t } = useI18n();
  const [token] = useState(tokenInHash);
  // Read once, then out of the address bar (and so out of a screenshot or a shared address).
  useEffect(() => {
    if (window.location.hash) history.replaceState(history.state, '', window.location.pathname + window.location.search);
  }, []);
  const kind = kindOfStopToken(token);
  const [state, setState] = useState<'ask' | 'busy' | 'done' | 'failed'>('ask');
  const busy = useRef(false);
  const done = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state === 'done') done.current?.focus();
  }, [state]);
  if (state === 'done') {
    return (
      <AuthCard title={t('emailStop.doneTitle')}>
        <p ref={done} tabIndex={-1} data-testid="email-stop-done">
          {t('emailStop.doneBody')}
        </p>
        <Link to="/emails" className={buttonClass('secondary')}>
          {t('emails.open')}
        </Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={t('emailStop.title')}>
      <div className="cc-stack" data-testid="email-stop-page">
        {kind ? <p>{t('emailStop.kind', { kind: t(`emails.kind.${kind}`) })}</p> : null}
        <p>{t('emailStop.body')}</p>
        {state === 'failed' ? <Alert>{t('emailStop.failed')}</Alert> : null}
        <div>
          <Button
            variant="primary"
            size="big"
            onPress={async () => {
              if (busy.current) return;
              busy.current = true;
              setState('busy');
              const ok = await stop(token);
              busy.current = false;
              setState(ok ? 'done' : 'failed');
            }}
          >
            {t('emailStop.button')}
          </Button>
        </div>
      </div>
    </AuthCard>
  );
}
