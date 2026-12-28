/**
 * Theme approvals by email (S56h, D-351; THM-13) in the browser, with the e2e server's file mailbox
 * (CC_TEST_MAIL_DIR, test-only). The English teacher proposes a theme; the administrator gets an email
 * whose button opens Admin → Themes with the draft's preview open (signed out: after signing in, D-318; the
 * preview's heading takes focus and holds the draft's Enable and Delete), and a notice on Admin → Notifications
 * above the link to the Emails page (S56i, D-352), where "A theme waits for approval" is switched; followed inside the app, the notice's link opens
 * the draft even though the page's themes list was fetched before the proposal. Enabling the draft (by
 * keyboard: the focus then returns to the preview's heading) emails the teacher, whose
 * notifications page lists it under "Your themes" with a button to Class settings. The theme is deleted
 * and both notices are marked read in `finally`. Fictional demo data only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { api, login, markThemeDecisionsRead, PASSWORD, submitSignIn } from './helpers.ts';
import { mailsTo, waitForMail } from './mail.ts';

const KEY = 'e2e-harvest-draft';
const ADMIN_MAIL = 'admin@demo.example';
const TEACHER_MAIL = 'english@demo.example';
const harbour = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'docs', 'examples', 'harbour.theme.json'), 'utf8')) as Record<string, unknown>;
const pkg = { ...harbour, key: KEY, name: { en: 'E2E Harvest', tr: 'E2E Hasat' } };

test('a proposed theme reaches the administrator by email and notice; the teacher hears the approval', async ({ browser }) => {
  const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const admin = await adminCtx.newPage();
  const teacherCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const teacher = await teacherCtx.newPage();
  await login(admin, 'admin');
  await login(teacher, 'english');
  const adminBefore = mailsTo(ADMIN_MAIL).length;
  const teacherBefore = mailsTo(TEACHER_MAIL).length;
  try {
    // The switch is on the Emails page (S56i, D-352).
    const emails = (await api(admin, 'GET', '/api/account/emails')).body as { kinds: Array<{ kind: string; on: boolean }>; emailReady: boolean; hasEmail: boolean };
    expect(emails).toMatchObject({ emailReady: true, hasEmail: true });
    expect(emails.kinds.find((k) => k.kind === 'themeApproval')?.on).toBe(true);
    // The administrator has Admin → Themes open before the proposal: the page keeps a list without the draft.
    await admin.goto('/admin/themes');
    await expect(admin.getByTestId('admin-themes')).toBeVisible();
    await expect(admin.getByTestId(`theme-proposed-${KEY}`)).toHaveCount(0);
    expect((await api(teacher, 'POST', '/api/teacher/themes/drafts', { source: JSON.stringify(pkg) })).status).toBe(200);

    // The administrator's email: the theme, the teacher, one button to the draft on this server.
    const mail = await waitForMail(ADMIN_MAIL, adminBefore + 1);
    expect(mail.subject).toBe('Class Compass: a theme waits for your approval');
    expect(mail.text).toContain('E2E Harvest');
    expect(mail.text).toContain('Deniz Akın (English)');
    const link = /https?:\/\/\S+\/admin\/themes\?draft=[A-Za-z0-9-]+/u.exec(mail.text)![0];
    expect(new URL(link).searchParams.get('draft')).toBe(KEY);
    const linkPath = new URL(link).pathname + new URL(link).search;

    // Inside the app (no reload), the notice's link opens the draft although the cached list predates it.
    await admin.getByRole('link', { name: 'Notifications', exact: true }).first().click();
    const inApp = admin.getByTestId('admin-notification-item').filter({ hasText: 'E2E Harvest' });
    await inApp.getByRole('link', { name: 'Open the draft' }).click();
    await expect(admin.getByTestId('theme-package-preview').getByRole('heading', { name: 'Preview: E2E Harvest' })).toBeFocused();
    await expect(admin.getByText(`The theme “${KEY}” is no longer here`)).toHaveCount(0);
    await expect(admin.getByTestId(`theme-proposed-${KEY}`)).toBeVisible();

    // Signed out (a fresh browser), the button leads through sign-in and back to the draft (D-318).
    const outCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      const out = await outCtx.newPage();
      await out.goto(linkPath);
      await expect(out).toHaveURL(/\/login\?next=/u);
      await out.getByLabel('Username').fill('admin');
      await out.getByLabel('Password').fill(PASSWORD);
      await submitSignIn(out);
      const outPreview = out.getByTestId('theme-package-preview');
      await expect(outPreview).toBeVisible();
      await expect(outPreview.getByRole('heading', { name: 'Preview: E2E Harvest' })).toBeFocused();
      await expect(out.getByTestId('theme-preview-decide')).toBeVisible();
    } finally {
      await outCtx.close();
    }

    await admin.goto(linkPath);
    const preview = admin.getByTestId('theme-package-preview');
    await expect(preview).toBeVisible();
    await expect(preview.getByRole('heading', { name: 'Preview: E2E Harvest' })).toBeFocused();
    await expect(preview.getByTestId('theme-preview-enable')).toBeInViewport();
    // The link is taken out of the address once the draft is open.
    await expect(admin).toHaveURL(/\/admin\/themes$/u);
    await expect(admin.getByTestId(`theme-proposed-${KEY}`)).toContainText('Deniz Akın (English)');

    // The notice on Admin → Notifications; below the list, the link to the Emails page (S56i, D-352).
    await admin.goto('/admin/notifications');
    const row = admin.getByTestId('admin-notification-item').filter({ hasText: 'E2E Harvest' });
    await expect(row).toContainText('Deniz Akın (English) proposed a theme');
    await expect(row).toContainText('Still waiting');
    await expect(row.getByRole('link', { name: 'Open the draft' })).toHaveAttribute('href', `/admin/themes?draft=${KEY}`);
    await expect(admin.getByTestId('admin-notification-emails').getByRole('link', { name: 'Choose your emails' })).toHaveAttribute('href', '/admin/emails');

    // Approve from the draft's preview: the teacher gets an email and a notice in "Your themes".
    await row.getByRole('link', { name: 'Open the draft' }).click();
    await admin.getByTestId('theme-preview-enable').focus();
    await admin.keyboard.press('Enter');
    await expect(admin.getByTestId('theme-preview-decide')).toHaveCount(0);
    // The Enable button has gone: the keyboard focus is back on the preview's heading, not on the page.
    await expect(admin.getByTestId('theme-package-preview').getByRole('heading', { name: 'Preview: E2E Harvest' })).toBeFocused();
    const decided = await waitForMail(TEACHER_MAIL, teacherBefore + 1);
    expect(decided.subject).toBe('Class Compass: your theme was approved');
    expect(decided.text).toContain('E2E Harvest');
    await teacher.goto('/teacher/notifications');
    const themes = teacher.getByTestId('notification-themes');
    await expect(themes.getByRole('heading', { name: 'Your themes' })).toBeVisible();
    await expect(themes).toContainText('Your theme “E2E Harvest” was approved');
    await expect(themes.getByRole('link', { name: 'Choose a theme' })).toHaveAttribute('href', '/teacher/classes');
    expect(await teacher.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await api(admin, 'DELETE', `/api/admin/themes/${KEY}`, { confirm: KEY });
    await markThemeDecisionsRead(teacher);
    await adminCtx.close();
    await teacherCtx.close();
  }
});

test('deleting a draft from its preview by keyboard declines it and leaves the focus on the themes list', async ({ browser }) => {
  const DECLINE = 'e2e-harvest-decline';
  const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const admin = await adminCtx.newPage();
  const teacherCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const teacher = await teacherCtx.newPage();
  await login(admin, 'admin');
  await login(teacher, 'english');
  const teacherBefore = mailsTo(TEACHER_MAIL).length;
  try {
    const draft = { ...pkg, key: DECLINE, name: { en: 'E2E Frost', tr: 'E2E Kırağı' } };
    expect((await api(teacher, 'POST', '/api/teacher/themes/drafts', { source: JSON.stringify(draft) })).status).toBe(200);
    await admin.goto(`/admin/themes?draft=${DECLINE}`);
    await expect(admin.getByTestId('theme-package-preview').getByRole('heading', { name: 'Preview: E2E Frost' })).toBeFocused();
    await admin.getByTestId('theme-preview-delete').focus();
    await admin.keyboard.press('Enter');
    const dialog = admin.getByRole('alertdialog');
    await dialog.getByRole('textbox').fill(DECLINE);
    await dialog.getByRole('button', { name: 'Delete' }).focus();
    await admin.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(admin.getByTestId('theme-package-preview')).toHaveCount(0);
    // The preview and its Delete button have gone: the focus is on the custom themes heading, not the page body.
    await expect(admin.getByRole('heading', { level: 2, name: 'Imported themes' })).toBeFocused();
    const declined = await waitForMail(TEACHER_MAIL, teacherBefore + 1);
    expect(declined.subject).toBe('Class Compass: your theme was not approved');
    expect(declined.text).toContain('E2E Frost');
  } finally {
    await api(admin, 'DELETE', `/api/admin/themes/${DECLINE}`, { confirm: DECLINE });
    await markThemeDecisionsRead(teacher);
    await adminCtx.close();
    await teacherCtx.close();
  }
});
