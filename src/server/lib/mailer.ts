import nodemailer from 'nodemailer';
import type { Config } from '../config.ts';
import type { AppDeps } from './context.ts';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  /**
   * Extra headers (S56i, D-352): only `List-Unsubscribe` and `List-Unsubscribe-Post` (RFC 8058), which
   * `renderEmail` sets on optional kinds. Nodemailer writes them as given; the file transport keeps them.
   */
  headers?: Readonly<Record<string, string>>;
}

/** Outgoing mail. Injected through AppDeps so tests use a fake transport (D-015). */
export interface Mailer {
  send(msg: MailMessage): Promise<void>;
}

/**
 * SMTP transport options. Port 465 uses implicit TLS; any other port must upgrade with STARTTLS
 * (`requireTLS`), so an on-path attacker cannot strip STARTTLS and read the SMTP credentials or the
 * reset links. Certificate verification stays on (nodemailer default `rejectUnauthorized: true`).
 * With `SMTP_CONNECT_HOST` the connection goes to that address, but the certificate is still checked
 * against `SMTP_HOST` (TLS `servername`), e.g. a mail server on the same host as the container (D-192).
 */
export function smtpTransportOptions(config: Config) {
  const secure = config.SMTP_PORT === 465;
  const connectHost = config.SMTP_CONNECT_HOST;
  return {
    host: connectHost || config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure,
    requireTLS: !secure,
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' as const, ...(connectHost ? { servername: config.SMTP_HOST } : {}) },
    ...(config.SMTP_USER ? { auth: { user: config.SMTP_USER, pass: config.SMTP_PASS } } : {}),
  };
}

/** Real SMTP mailer, created only when SMTP_HOST is configured. */
export function createSmtpMailer(config: Config): Mailer {
  const transport = nodemailer.createTransport(smtpTransportOptions(config));
  return {
    async send(msg) {
      await transport.sendMail({ from: config.SMTP_FROM || config.SMTP_USER, ...msg });
    },
  };
}

/** Email password reset is offered only when SMTP is configured and a mailer exists (D-015). */
export const emailResetEnabled = (deps: Pick<AppDeps, 'config' | 'mailer'>) => Boolean(deps.config.smtpEnabled && deps.mailer);

/**
 * Test-only fake transport for the e2e server (S13b): each email becomes one JSON file in `dir`
 * (`<time>-<n>.json` with to/subject/text/html). Used only when NODE_ENV=test and CC_TEST_MAIL_DIR is set;
 * no real SMTP is ever contacted by tests.
 */
export function createFileMailer(dir: string): Mailer {
  let n = 0;
  return {
    async send(msg) {
      const fs = await import('node:fs/promises');
      const path = await import('node:path');
      await fs.mkdir(dir, { recursive: true });
      n += 1;
      await fs.writeFile(path.join(dir, `${Date.now()}-${String(n).padStart(4, '0')}.json`), JSON.stringify(msg));
    },
  };
}

/** The mailer for this configuration: SMTP, the e2e file transport (tests only), or none. */
export function mailerFor(config: Config): Mailer | null {
  if (config.NODE_ENV === 'test' && config.CC_TEST_MAIL_DIR) return createFileMailer(config.CC_TEST_MAIL_DIR);
  return config.SMTP_HOST ? createSmtpMailer(config) : null;
}
