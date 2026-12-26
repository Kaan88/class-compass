import { describe, expect, it } from 'vitest';
import { renderEmail } from '../../src/server/lib/emailTemplate.ts';

const origin = 'https://school.example.org';
const unsafe = `<script>alert("hi" & 'bye')</script>`;
const escaped = '&lt;script&gt;alert(&quot;hi&quot; &amp; &#39;bye&#39;)&lt;/script&gt;';
const url = `${origin}/teacher?a=1&b=%22`;

describe('the shared email layout (S54, D-316)', () => {
  it('escapes every HTML field and gives text readers the same content and links', () => {
    const mail = renderEmail(origin, {
      kind: 'signIn',
      locale: 'tr', subject: unsafe, preheader: unsafe, heading: unsafe,
      blocks: [
        { kind: 'paragraph', text: unsafe },
        { kind: 'list', heading: unsafe, items: [unsafe] },
        { kind: 'facts', rows: [{ label: unsafe, value: unsafe }] },
        { kind: 'code', value: unsafe },
        { kind: 'button', label: unsafe, url },
      ],
      footer: { reason: unsafe, settings: { label: unsafe, url } },
    });
    expect(mail.subject).toBe(unsafe);
    expect(mail.html).toContain('<html lang="tr">');
    expect(mail.html).toContain(`<title>${escaped}</title>`);
    expect(mail.html.match(/&lt;script&gt;/gu)).toHaveLength(13);
    expect(mail.html).not.toMatch(/<(script|img|iframe)\b/iu);
    expect(mail.html).toContain('mso-hide:all');
    expect(mail.html).toContain('<v:roundrect');
    expect(mail.html.match(/href="https:\/\/school\.example\.org\/teacher\?a=1&amp;b=%22"/gu)).toHaveLength(3);
    expect(mail.text).toContain(`- ${unsafe}`);
    expect(mail.text).toContain(`${unsafe}: ${unsafe}`);
    expect(mail.text).toContain(`${unsafe}: ${url}`);
    expect(mail.text).not.toContain('&lt;');
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,anything',
    'https://school.example.org.other.example.org/',
    'http://school.example.org/',
    'https://school.example.org:8443/',
    'https://reader:password@school.example.org/',
  ])('rejects invalid button and settings links (%s)', (badUrl) => {
    const link = { label: 'Settings', url };
    const content = { kind: 'signIn' as const, locale: 'en' as const, subject: 'Subject', preheader: 'Preheader', heading: 'Heading' };
    expect(() => renderEmail(origin, {
      ...content, blocks: [{ kind: 'button', ...link, url: badUrl }],
      footer: { reason: 'Reason', settings: link },
    })).toThrow();
    expect(() => renderEmail(origin, {
      ...content, blocks: [], footer: { reason: 'Reason', settings: { ...link, url: badUrl } },
    })).toThrow();
  });
});
