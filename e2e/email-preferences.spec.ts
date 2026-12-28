/**
 * Email preferences and the one-click stop link (S56i, D-352; THM-14) in the browser, with the e2e server's
 * file mailbox (CC_TEST_MAIL_DIR, test-only):
 * - a teacher opens Emails from Profile, switches the daily email on and off again; axe on the page;
 * - an administrator's theme approval email (a teacher proposes a draft) carries the RFC 8058 headers and a
 *   "Stop these emails" link; opened signed out, the page changes nothing until its button is pressed, which
 *   switches that one email off; the administrator switches it on again on the Emails page.
 * Every switch and the draft are put back in `finally`. Fictional demo data only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { api, login, markThemeDecisionsRead } from './helpers.ts';
import { mailsTo, waitForMail } from './mail.ts';

const ADMIN_MAIL = 'admin@demo.example';
const KEY = 'e2e-email-stop-draft';
const harbour = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'docs', 'examples', 'harbour.theme.json'), 'utf8')) as Record<string, unknown>;

type Kinds = Array<{ kind: string; on: boolean }>;
const switchOf = async (page: Page, kind: string) => ((await api(page, 'GET', '/api/account/emails')).body.kinds as Kinds).find((k) => k.kind === kind)!.on;

async function seriousViolations(page: Page) {
  const r = await new AxeBuilder({ page }).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
}

test('a teacher switches the daily email on and off again on the Emails page', async ({ page }) => {
  await login(page, 'english');
  try {
    await page.goto('/teacher/profile');
    await page.getByTestId('profile-emails').getByRole('link', { name: 'Choose your emails' }).click();
    await expect(page).toHaveURL(/\/teacher\/emails$/u);
    await expect(page.getByRole('heading', { level: 1, name: 'Emails' })).toBeVisible();
    const digest = page.getByTestId('email-kind-digest').getByRole('switch', { name: /Daily email about new notifications/u });
    await expect(digest).not.toBeChecked();
    await expect(page.getByTestId('emails-required')).toContainText('Sign-in links and codes');
    await expect(page.getByTestId('emails-required').getByRole('switch')).toHaveCount(0);
    expect(await seriousViolations(page)).toEqual([]);

    await digest.click({ force: true });
    await expect(digest).toBeChecked();
    await expect.poll(() => switchOf(page, 'digest')).toBe(true);
    await page.reload();
    await expect(digest).toBeChecked();
    await expect(page.getByTestId('email-kind-digest').getByRole('combobox', { name: 'Send after' })).toBeEnabled();

    await digest.click({ force: true });
    await expect(digest).not.toBeChecked();
    await expect.poll(() => switchOf(page, 'digest')).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await api(page, 'PUT', '/api/account/emails', { kinds: { digest: false } });
  }
});

test('the stop link of a captured email switches that email off; the page brings it back', async ({ browser }) => {
  const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const admin = await adminCtx.newPage();
  const teacherCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const teacher = await teacherCtx.newPage();
  const outCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await login(admin, 'admin');
  await login(teacher, 'english');
  const before = mailsTo(ADMIN_MAIL).length;
  try {
    expect(await switchOf(admin, 'themeApproval')).toBe(true);
    expect((await api(teacher, 'POST', '/api/teacher/themes/drafts', { source: JSON.stringify({ ...harbour, key: KEY, name: { en: 'E2E Meadow', tr: 'E2E Çayır' } }) })).status).toBe(200);
    const mail = await waitForMail(ADMIN_MAIL, before + 1);
    expect(mail.subject).toBe('Class Compass: a theme waits for your approval');
    // The footer's two links and the RFC 8058 headers, all for this one email and this account.
    // The token is in the fragment (never sent to the server when the link is opened, D-352).
    const stop = /https?:\/\/\S+\/email-stop#t=[A-Za-z0-9._-]+/u.exec(mail.text)![0];
    expect(mail.text).toContain(`Stop these emails: ${stop}`);
    expect(mail.text).toMatch(/Choose your emails: https?:\/\/\S+\/admin\/emails/u);
    const token = new URLSearchParams(new URL(stop).hash.slice(1)).get('t')!;
    expect(token.split('.')[1]).toBe('themeApproval');
    expect(mail.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(new URL(/^<(.+)>$/u.exec(mail.headers!['List-Unsubscribe']!)![1]!).searchParams.get('t')).toBe(token);

    // Signed out, on a phone: opening the link shows the question and changes nothing.
    const out = await outCtx.newPage();
    await out.goto(new URL(stop).pathname + new URL(stop).hash);
    await expect(out.getByRole('heading', { name: 'Stop these emails?' })).toBeVisible();
    await expect(out.getByText('The emails this link is for: A theme waits for approval')).toBeVisible();
    expect(await switchOf(admin, 'themeApproval')).toBe(true);
    expect(await seriousViolations(out)).toEqual([]);
    await out.getByRole('button', { name: 'Stop these emails' }).click();
    await expect(out.getByTestId('email-stop-done')).toBeVisible();
    // The focus moves to the result (a keyboard or screen reader user hears it, D-352).
    await expect(out.getByTestId('email-stop-done')).toBeFocused();
    await expect.poll(() => switchOf(admin, 'themeApproval')).toBe(false);
    // Only that email: the sign-in summary stays on.
    expect(await switchOf(admin, 'signInSummary')).toBe(true);

    // Back on only from the signed-in page.
    await admin.goto('/admin/notifications');
    await admin.getByTestId('admin-notification-emails').getByRole('link', { name: 'Choose your emails' }).click();
    await expect(admin).toHaveURL(/\/admin\/emails$/u);
    const approval = admin.getByTestId('email-kind-themeApproval').getByRole('switch', { name: /A theme waits for approval/u });
    await expect(approval).not.toBeChecked();
    await approval.click({ force: true });
    await expect(approval).toBeChecked();
    await expect.poll(() => switchOf(admin, 'themeApproval')).toBe(true);
  } finally {
    await api(admin, 'PUT', '/api/account/emails', { kinds: { themeApproval: true, signInSummary: true } });
    await api(admin, 'DELETE', `/api/admin/themes/${KEY}`, { confirm: KEY });
    await markThemeDecisionsRead(teacher);
    await outCtx.close();
    await adminCtx.close();
    await teacherCtx.close();
  }
});
