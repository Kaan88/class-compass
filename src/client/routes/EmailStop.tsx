/**
 * "Stop these emails" (S56i, D-352): the public page an email's stop link opens (`/email-stop#t=<token>`), no
 * sign-in. The token is in the fragment, so opening the link never sends it to the server or into a log (like
 * reset links and the student page); the page takes it out of the address bar and keeps it in this tab's
 * session storage, so a reload, a restored session or a phone that reloads a discarded tab still has it. A
 * second link opened in the same tab only changes the fragment, so the page reads it again on `hashchange`
 * and starts over with that link (as the sign-in links do, `useFragmentToken`). Opening it changes nothing
 * (link scanners fetch links); only the button POSTs, to the address a mail provider's RFC 8058 one-click
 * request uses, so pressing it does put the token in that request's address. The answer is the same for every
 * token, so the page says "if the link was valid" and never whether an account exists. A page with no token,
 * or one that names no kind (a cut or copied address, "Open in browser" from a mail app), says the link is
 * incomplete and offers no button: pressing it could only ever say "Done" for nothing. Switching emails back
 * on is only on the signed-in Emails page.
 *
 * Focus: the button stays focusable while the request runs (a disabled button would drop the keyboard focus); it
 * is pending (React Aria: `aria-disabled`, presses ignored) and a polite status line says the request runs; when
 * it is done the focus moves to the result, so a screen reader reads it and keyboard users are not left at the top.
 */
import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { EMAIL_STOP_API, kindOfStopToken } from '../../shared/emails.ts';
import { useI18n } from '../lib/i18n.tsx';
import { Button, buttonClass } from '../ui/Button.tsx';
import { Alert } from '../ui/Feedback.tsx';
import { AuthCard } from './AuthCard.tsx';

/** This tab's copy of the token (session storage: gone when the tab closes, never shared with another tab). */
export const STOP_TOKEN_KEY = 'cc.emailStop.token';

/** The token in the fragment (`#t=…`), or null when the fragment has none. */
const tokenInHash = (): string | null => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.hash.slice(1)).get('t'));

function remembered(): string {
  try {
    return sessionStorage.getItem(STOP_TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

function remember(token: string): void {
  try {
    sessionStorage.setItem(STOP_TOKEN_KEY, token);
  } catch {
    // Storage off (a private window of some browsers): a reload then says the link is incomplete.
  }
}

/** The token of this visit: the fragment's (kept for a reload) or, after a reload, the one kept. */
const initialToken = (): string => {
  const fromHash = tokenInHash();
  if (fromHash === null) return remembered();
  remember(fromHash);
  return fromHash;
};

/** POST without cookies: the token in the address is the only credential (`emailLink` access). */
async function stop(token: string): Promise<boolean> {
  try {
    const res = await fetch(`${EMAIL_STOP_API}?${new URLSearchParams({ t: token }).toString()}`, { method: 'POST', credentials: 'omit', headers: { 'x-cc-csrf': '1' } });
    return res.ok;
  } catch {
    return false;
  }
}

type StopState = 'ask' | 'busy' | 'done' | 'failed';

export function EmailStopPage() {
  const { t } = useI18n();
  const [token, setToken] = useState(initialToken);
  const [state, setState] = useState<StopState>('ask');
  const busy = useRef(false);
  // Out of the address bar (and so out of a screenshot or a shared address); a second link in this tab starts over.
  useEffect(() => {
    const clear = () => {
      if (window.location.hash) history.replaceState(history.state, '', window.location.pathname + window.location.search);
    };
    clear();
    const onHash = () => {
      const next = tokenInHash();
      if (next === null) return;
      remember(next);
      setToken(next);
      setState('ask');
      clear();
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const kind = kindOfStopToken(token);
  const done = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state === 'done') done.current?.focus();
  }, [state]);
  if (!kind) {
    return (
      <AuthCard title={t('emailStop.title')}>
        <p data-testid="email-stop-incomplete">{t('emailStop.incomplete')}</p>
        <Link to="/emails" className={buttonClass('secondary')}>
          {t('emails.open')}
        </Link>
      </AuthCard>
    );
  }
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
        <p>{t('emailStop.kind', { kind: t(`emails.kind.${kind}`) })}</p>
        <p>{t('emailStop.body')}</p>
        {state === 'failed' ? <Alert>{t('emailStop.failed')}</Alert> : null}
        <div>
          <Button
            variant="primary"
            size="big"
            isPending={state === 'busy'}
            onPress={async () => {
              if (busy.current) return;
              busy.current = true;
              setState('busy');
              const ok = await stop(token);
              busy.current = false;
              // A second link opened while this one ran starts over; its answer is not this one's.
              setState((s) => (s === 'busy' ? (ok ? 'done' : 'failed') : s));
            }}
          >
            {t('emailStop.button')}
          </Button>
        </div>
        <p role="status" className="cc-muted" data-testid="email-stop-busy">
          {state === 'busy' ? t('emailStop.busy') : ''}
        </p>
      </div>
    </AuthCard>
  );
}
