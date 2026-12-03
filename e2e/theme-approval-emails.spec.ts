/**
 * Theme approvals by email (S56h, D-351; THM-13) in the browser, with the e2e server's file mailbox
 * (CC_TEST_MAIL_DIR, test-only). The English teacher proposes a theme; the administrator gets an email
 * whose button opens Admin → Themes with the draft's preview open, and a notice on Admin → Notifications
 * beside the "Email me when a theme waits for approval" switch. Enabling the draft emails the teacher, whose
 * notifications page lists it under "Your themes" with a button to Class settings. The theme is deleted
 * and both notices are marked read in `finally`. Fictional demo data only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { api, login } from './helpers.ts';
import { mailsTo, waitForMail } from './mail.ts';

const KEY = 'e2e-harvest-draft';
const ADMIN_MAIL = 'admin@demo.example';
const TEACHER_MAIL = 'english@demo.example';
const ocean = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'docs', 'examples', 'ocean.theme.json'), 'utf8')) as Record<string, unknown>;
const pkg = { ...ocean, key: KEY, name: { en: 'E2E Harvest', tr: 'E2E Hasat' } };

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
    expect((await api(admin, 'GET', '/api/admin/notification-settings')).body).toMatchObject({ themeApprovalEmail: true, emailReady: true, hasEmail: true });
    expect((await api(teacher, 'POST', '/api/teacher/themes/drafts', { source: JSON.stringify(pkg) })).status).toBe(200);

    // The administrator's email: the theme, the teacher, one button to the draft on this server.
    const mail = await waitForMail(ADMIN_MAIL, adminBefore + 1);
    expect(mail.subject).toBe('Class Compass: a theme waits for your approval');
    expect(mail.text).toContain('E2E Harvest');
    expect(mail.text).toContain('Deniz Akın (English)');
    const link = /https?:\/\/\S+\/admin\/themes\?draft=[A-Za-z0-9-]+/u.exec(mail.text)![0];
    expect(new URL(link).searchParams.get('draft')).toBe(KEY);
    await admin.goto(new URL(link).pathname + new URL(link).search);
    const preview = admin.getByTestId('theme-package-preview');
    await expect(preview).toBeVisible();
    await expect(preview.getByRole('heading', { name: 'Preview: E2E Harvest' })).toBeVisible();
    await expect(admin.getByTestId(`theme-proposed-${KEY}`)).toContainText('Deniz Akın (English)');

    // The notice on Admin → Notifications, with the switch below the list.
    await admin.goto('/admin/notifications');
    const row = admin.getByTestId('admin-notification-item').filter({ hasText: 'E2E Harvest' });
    await expect(row).toContainText('Deniz Akın (English) proposed a theme that waits for your approval');
    await expect(row).toContainText('Still waiting');
    await expect(row.getByRole('link', { name: 'Open the draft' })).toHaveAttribute('href', `/admin/themes?draft=${KEY}`);
    const settings = admin.getByTestId('admin-notification-settings');
    await expect(settings.getByRole('switch', { name: /Email me when a theme waits for approval/u })).toBeChecked();

    // Approve on Admin → Themes: the teacher gets an email and a notice in "Your themes".
    await row.getByRole('link', { name: 'Open the draft' }).click();
    await expect(admin).toHaveURL(new RegExp(`/admin/themes\\?draft=${KEY}`, 'u'));
    await admin.getByTestId(`theme-enable-${KEY}`).click();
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
    const mine = (await api(teacher, 'GET', '/api/teacher/notifications')).body?.items as Array<{ id: string; category: string }> | undefined;
    const ids = (mine ?? []).filter((i) => i.category === 'themeDecided').map((i) => i.id);
    if (ids.length) await api(teacher, 'POST', '/api/teacher/notifications/read', { ids });
    await adminCtx.close();
    await teacherCtx.close();
  }
});
