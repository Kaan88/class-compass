import { isOptionalEmailKind, type OptionalEmailKind, type RequiredEmailKind } from '../../shared/emails.ts';
import type { EmailLinks } from './emails.ts';
import { translate, type Locale } from './i18n.ts';

interface EmailLink {
  label: string;
  url: string;
}

export type EmailBlock =
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: readonly string[]; heading?: string }
  | { kind: 'facts'; rows: ReadonlyArray<{ label: string; value: string }> }
  | ({ kind: 'button' } & EmailLink)
  | { kind: 'code'; value: string };

interface CommonContent {
  locale: Locale;
  subject: string;
  preheader: string;
  heading: string;
  blocks: readonly EmailBlock[];
}

/**
 * Every email names its kind in the registry (`shared/emails.ts`, S56i, D-352). A required kind (security and
 * account mail) keeps its own footer link. An optional kind takes the links of the sender's `mayEmail` answer:
 * its footer gets "Stop these emails" (the signed confirmation page) and "Choose your emails" (the Emails page),
 * and the message gets the RFC 8058 headers `List-Unsubscribe` and `List-Unsubscribe-Post`.
 */
export type EmailContent = CommonContent &
  ({ kind: RequiredEmailKind; footer: { reason: string; settings: EmailLink } } | { kind: OptionalEmailKind; footer: { reason: string }; links: EmailLinks });

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
  /** Only on optional kinds: `List-Unsubscribe` (the HTTPS one-click address) and `List-Unsubscribe-Post` (RFC 8058). */
  headers?: Record<string, string>;
}

const ACCENT = '#305f4d'; // The default theme's accent (Explorer, D-339), fixed here for email clients (D-316). White on it, and it on white, is 7.3:1.
const INK = '#17213b';
const MUTED = '#46536d';
const BACKGROUND = '#eef2f9';
const LINE = '#d4ddec';
const TINT = '#edf2ff';
const FONT = 'system-ui,-apple-system,BlinkMacSystemFont,Segoe UI,Arial,sans-serif';
const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (value: string) => value.replace(/[&<>"']/g, (char) => escapes[char]!);
const prose = (value: string) => escape(value).replace(/\r?\n/g, '<br>');
const paragraph = (value: string) => `<p style="margin:0 0 16px;font-size:16px;line-height:25px;overflow-wrap:anywhere;">${prose(value)}</p>`;

function webUrl(value: string): URL {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid email link');
  return url;
}

/** Render the same content into both parts of a multipart email. Links stay on PUBLIC_ORIGIN. */
export function renderEmail(origin: string, content: EmailContent): RenderedEmail {
  const emailOrigin = webUrl(origin).origin;
  const urlOf = (value: string) => {
    const url = webUrl(value);
    if (url.origin !== emailOrigin) throw new Error('Email link must use the configured origin');
    return url.href;
  };
  const linkText = (link: EmailLink) => `${link.label}: ${urlOf(link.url)}`;
  // A caller that bypasses the types (a cast, plain JavaScript) still cannot send an optional kind without its
  // stop link, nor give a required kind one.
  const optional = isOptionalEmailKind(content.kind);
  const links = 'links' in content ? content.links : null;
  if (optional !== Boolean(links)) throw new Error(optional ? 'An optional email needs the links of its mayEmail answer' : 'A required email has no stop link');
  const footerLinks: EmailLink[] = links
    ? [{ label: translate(content.locale, 'email.footer.stop'), url: links.stop }, { label: translate(content.locale, 'email.footer.choose'), url: links.choose }]
    : 'settings' in content.footer ? [content.footer.settings] : [];
  const textBlocks = content.blocks.map((block) => {
    switch (block.kind) {
      case 'paragraph': return block.text;
      case 'list': return [...(block.heading ? [block.heading] : []), ...block.items.map((item) => `- ${item}`)].join('\n');
      case 'facts': return block.rows.map((row) => `${row.label}: ${row.value}`).join('\n');
      case 'button': return linkText(block);
      case 'code': return block.value;
    }
  });
  const text = [
    'Class Compass', content.heading,
    ...(content.preheader === content.heading ? [] : [content.preheader]),
    ...textBlocks, [content.footer.reason, ...footerLinks.map(linkText)].join('\n'),
  ].join('\n\n');

  const body = content.blocks.map((block) => {
    switch (block.kind) {
      case 'paragraph':
        return paragraph(block.text);
      case 'list':
        return `${block.heading ? `<h2 style="margin:0 0 8px;font-size:16px;line-height:25px;font-weight:700;">${prose(block.heading)}</h2>` : ''}<ul style="margin:0 0 18px;padding-left:24px;font-size:16px;line-height:25px;">
          ${block.items.map((item) => `<li style="margin:0 0 4px;overflow-wrap:anywhere;">${prose(item)}</li>`).join('')}
        </ul>`;
      case 'facts':
        return `<table class="cc-email-tint" width="100%" cellpadding="0" cellspacing="0" style="background:${TINT};border-radius:8px;margin:0 0 18px;font-size:15px;line-height:22px;">
          ${block.rows.map((row) => `<tr><th scope="row" align="left" valign="top" style="padding:8px 12px;width:36%;font-weight:600;">${prose(row.label)}</th><td valign="top" style="padding:8px 12px;overflow-wrap:anywhere;">${prose(row.value)}</td></tr>`).join('')}
        </table>`;
      case 'code':
        return `<p class="cc-email-tint" style="background:${TINT};margin:0 0 18px;padding:12px;border-radius:8px;text-align:center;font:700 26px/34px Consolas,monospace;letter-spacing:0.16em;overflow-wrap:anywhere;">${escape(block.value)}</p>`;
      case 'button': {
        const href = escape(urlOf(block.url));
        const label = escape(block.label);
        // Outlook's VML button needs a fixed width: about 9.5 px per character of 16 px bold text plus padding.
        const msoWidth = Math.min(520, Math.max(200, Math.round(block.label.length * 9.5 + 48)));
        return `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="padding:2px 0 20px;">
          <!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${href}" style="height:46px;v-text-anchor:middle;width:${msoWidth}px;" arcsize="16%" stroke="f" fillcolor="${ACCENT}"><w:anchorlock/><center style="color:#ffffff;font-family:Segoe UI,Arial,sans-serif;font-size:16px;font-weight:bold;">${label}</center></v:roundrect><![endif]-->
          <!--[if !mso]><!--><a href="${href}" style="display:inline-block;background:${ACCENT};color:#ffffff;border-radius:8px;padding:12px 20px;font-size:16px;line-height:22px;font-weight:700;text-decoration:none;text-align:center;overflow-wrap:anywhere;">${label}</a><!--<![endif]-->
        </td></tr></table>`;
      }
    }
  }).join('\n');

  const html = `<!doctype html>
<html lang="${escape(content.locale)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escape(content.subject)}</title>
<style>
  @media (max-width:420px) { .cc-email-padding { padding:22px !important; } }
  @media (prefers-color-scheme:dark) {
    .cc-email-bg { background:#12192b !important; }
    .cc-email-card { background:#1e2942 !important; color:#f3f6ff !important; border-color:#435273 !important; }
    .cc-email-tint { background:#293958 !important; }
    .cc-email-muted { color:#d0dcf6 !important; border-color:#435273 !important; }
    .cc-email-link { color:#bed0ff !important; }
  }
</style>
</head>
<body class="cc-email-bg" style="margin:0;padding:0;background:${BACKGROUND};">
<div aria-hidden="true" style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;">${escape(content.preheader)}</div>
<table role="presentation" class="cc-email-bg" width="100%" cellpadding="0" cellspacing="0" style="background:${BACKGROUND};">
  <tr><td align="center" style="padding:24px 12px;">
    <!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
    <table role="presentation" class="cc-email-card" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid ${LINE};border-radius:16px;color:${INK};font-family:${FONT};">
      <tr><td class="cc-email-padding" style="padding:30px;">
        <p class="cc-email-link" style="margin:0 0 22px;color:${ACCENT};font-size:17px;line-height:23px;font-weight:700;">Class Compass</p>
        <h1 style="margin:0 0 16px;font-size:26px;line-height:33px;font-weight:700;overflow-wrap:anywhere;">${escape(content.heading)}</h1>
        ${body}
        <div class="cc-email-muted" style="margin-top:4px;padding-top:16px;border-top:1px solid ${LINE};color:${MUTED};font-size:14px;line-height:21px;">
          <p style="margin:0 0 6px;overflow-wrap:anywhere;">${prose(content.footer.reason)}</p>
          ${footerLinks.map((link) => `<a class="cc-email-link" href="${escape(urlOf(link.url))}" style="color:${ACCENT};text-decoration:underline;">${escape(link.label)}</a>`).join('<span aria-hidden="true"> &middot; </span>')}
        </div>
      </td></tr>
    </table>
    <!--[if mso]></td></tr></table><![endif]-->
  </td></tr>
</table>
</body>
</html>`;
  return links
    ? { subject: content.subject, html, text, headers: { 'List-Unsubscribe': `<${urlOf(links.oneClick)}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }
    : { subject: content.subject, html, text };
}
