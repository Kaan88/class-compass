/**
 * "Stop these emails" (S56i, D-352): the public page an email's stop link opens (`/email-stop?t=<token>`), no
 * sign-in. Opening it changes nothing (link scanners fetch links); only the button POSTs, to the same address a
 * mail provider's RFC 8058 one-click request uses. The answer is the same for every token, so the page says
 * "if the link was valid" and never whether an account exists. Switching emails back on is only on the
 * signed-in Emails page.
 */
import { Link, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { EMAIL_STOP_API, kindOfStopToken } from '../../shared/emails.ts';
import { useI18n } from '../lib/i18n.tsx';
import { Button, buttonClass } from '../ui/Button.tsx';
import { Alert } from '../ui/Feedback.tsx';
import { AuthCard } from './AuthCard.tsx';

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
  const { t: token } = useSearch({ strict: false }) as { t?: unknown };
  const value = typeof token === 'string' ? token : '';
  const kind = kindOfStopToken(value);
  const [state, setState] = useState<'ask' | 'busy' | 'done' | 'failed'>('ask');
  if (state === 'done') {
    return (
      <AuthCard title={t('emailStop.doneTitle')}>
        <p role="status" data-testid="email-stop-done">{t('emailStop.doneBody')}</p>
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
            isDisabled={state === 'busy'}
            onPress={async () => {
              setState('busy');
              setState((await stop(value)) ? 'done' : 'failed');
            }}
          >
            {t('emailStop.button')}
          </Button>
        </div>
      </div>
    </AuthCard>
  );
}
