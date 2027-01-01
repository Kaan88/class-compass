/** THM-10 / THM-15, D-372 — both roles edit and publish a free copy without a provider. */
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { count, eq } from 'drizzle-orm';
import { openDatabase } from '../src/server/db/client.ts';
import { aiConnectionUsage, themeBuildJobs, themeBuilds } from '../src/server/db/schema.ts';
import type { AiConnectionSettings } from '../src/shared/contracts/aiConnections.ts';
import type { LookState } from '../src/shared/contracts/themeLooks.ts';
import { type z } from 'zod';
import { DEFAULT_THEME, THEME_KEYS, themeLabelKey } from '../src/shared/themes.ts';
import { en as themeEn, tr as themeTr } from '../src/shared/i18n/areas/theming.ts';
import { en, tr } from '../tests/messages.ts';
import { api, ensurePin, login, markThemeDecisionsRead, PIN } from './helpers.ts';
import { testClockFile } from './run-files.ts';

const settings = '/api/admin/ai-connection-settings';
const aiConnections = '/api/admin/ai-connections';
const adminThemes = '/api/admin/themes/';
const color = '#2aa36b';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function ok<T = unknown>(page: Page, method: string, path: string, payload?: unknown): Promise<T> {
  const r = await api(page, method, path, payload);
  expect(r.status, `${method} ${path}: ${r.status}`).toBe(200);
  return r.body as T;
}

for (const locale of ['en', 'tr'] as const) test(`free copies in ${locale}: keyboard, edit, save or send, publish, classroom @mobile`,
  async ({ page: admin, browser, baseURL }, info) => {
    test.setTimeout(150_000);
    const words = locale === 'tr' ? { ...tr, ...themeTr } : { ...en, ...themeEn };
    const [width, height] = info.project.name === 'mobile' ? [375, 812] as const : [1536, 703] as const;
    const viewport = { width, height };
    await admin.setViewportSize(viewport);
    await admin.emulateMedia({ reducedMotion: 'reduce' });
    const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
    const teacher = await context.newPage();
    const output = process.env.CC_THEME_COPY_SHOTS;
    if (output) mkdirSync(output, { recursive: true });
    const shot = async (page: Page, name: string, focalPoint?: Locator) => {
      if (!output) return;
      await page.evaluate(async () => { await document.fonts.ready; });
      if (focalPoint) {
        await focalPoint.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await expect(focalPoint).toBeInViewport();
      }
      await page.screenshot({ path: join(output, `${locale}-${width}x${height}-${name}.png`), scale: 'css', animations: 'disabled' });
    };
    const axe = async (page: Page, scope: string) => {
      expect((await new AxeBuilder({ page }).include(scope).analyze()).violations).toEqual([]);
    };
    await login(admin, 'admin');
    await login(teacher, 'english');
    const staff = await ok<{ locale: string }>(admin, 'GET', '/api/auth/me');
    const me = await ok<{ id: string; locale: string; hasPin: boolean }>(teacher, 'GET', '/api/auth/me');
    const { settings: before } = await ok<{ settings: AiConnectionSettings }>(admin, 'GET', aiConnections);
    const db = openDatabase(join(dirname(testClockFile()), 'data', 'class-compass.db'));
    const spending = () => [db.select({ n: count() }).from(themeBuildJobs).get()?.n,
      db.select({ n: count() }).from(aiConnectionUsage).get()?.n];
    const spentBefore = spending();
    const created: { id: string; key: string }[] = [];
    let entered = false;
    let classId: string | undefined;
    let original: string | undefined;
    let lesson: { lessonId: string; contextId: string } | undefined;
    try {
      await ok(admin, 'PATCH', '/api/auth/preferences', { locale });
      await ok(teacher, 'PATCH', '/api/auth/preferences', { locale });
      await ok(admin, 'PUT', settings, { teacherPicturesAllowed: locale === 'tr', defaultConnectionId: null,
        defaultModel: null, pictureConnectionId: null, pictureModel: null });
      await ensurePin(teacher);
      await teacher.goto('/teacher');
      await teacher.getByTestId('menu-today').getByRole('link', { name: words['themeDesign.title'], exact: true }).press('Enter');

      const contexts = await ok<{ contexts: { id: string; className: string; classId: string; chosenTheme: string; subjectName: { en: string } }[] }>(
        teacher, 'GET', '/api/teacher/contexts');
      const entry = contexts.contexts.find((item) => item.className === '3-A' && item.subjectName.en === 'English')!;
      classId = entry.classId;
      original = entry.chosenTheme;
      for (const role of ['admin', 'teacher'] as const) {
        const page = role === 'admin' ? admin : teacher;
        if (role === 'admin') await admin.goto('/admin/themes');
        const section = role === 'admin' ? '#builtin-themes-title' : '#teacher-builtin-themes';
        const catalogue = page.getByRole('region').filter({ has: page.locator(section) });
        const label = (theme: (typeof THEME_KEYS)[number]) => words['themeCopy.makeNamed'].replace('{name}', words[themeLabelKey(theme)]);
        await expect(catalogue.getByRole('button', { name: new RegExp(`^${words['themeCopy.make']}`, 'u') })).toHaveCount(THEME_KEYS.length);
        await axe(page, `section[aria-labelledby="${section.slice(1)}"]`);
        const make = catalogue.getByRole('button', { name: label(DEFAULT_THEME), exact: true });
        await shot(page, role + '-catalogue-light', make);
        const [response] = await Promise.all([
          page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/${role}/theme-builds/copy`),
          make.press('Enter'),
        ]);
        expect(response.ok()).toBe(true);
        const { id } = await response.json() as { id: string };
        const state = await ok<{ key: string }>(admin, 'GET', '/api/admin/theme-builds/' + id);
        created.push({ id, key: state.key });
        // TanStack Router serializes the string "1" as JSON to distinguish it from the number.
        await expect.poll(() => new URL(page.url()).searchParams.get('look')).toBe(JSON.stringify('1'));
        const editor = page.getByTestId('theme-look-editor');
        const preview = page.getByTestId('theme-editor-preview');
        await expect(preview).toBeVisible();
        await expect(page.getByRole('heading', { name: words['lookEditor.heading'], exact: true })).toBeFocused();
        await axe(page, '[data-testid="theme-look-entry"]');
        await button(page, words['lookEditor.group.boxes']).press('Enter');
        await editor.getByText(words['lookEditor.all'], { exact: true }).press('Enter');
        await expect(editor.locator('[data-look-path="shape.radiusRem"] input')).toBeVisible();
        await expect(editor.locator('[data-look-path="shape.borrowCorners"]')).toHaveCount(0);
        await axe(page, '[data-testid="theme-look-editor"]');
        const load = () => ok<z.infer<typeof LookState>>(page, 'GET', `/api/${role}/theme-builds/${id}/look`);
        const scheme = editor.getByRole('combobox', { name: words['lookEditor.field.scheme'], exact: true });
        if (!await scheme.isVisible()) await button(page, words['lookEditor.group.colors']).press('Enter');
        await scheme.selectOption('dark');
        await expect.poll(async () => (await load()).look.scheme).toBe('dark');
        if (!await preview.isVisible()) await page.locator('.cc-look-sample > summary').press('Enter');
        await expect(preview).toHaveCSS('color-scheme', 'dark');
        await shot(page, role + '-editor-dark', preview);
        await axe(page, '[data-testid="theme-editor-preview"]');
        await scheme.selectOption('light');
        await expect.poll(async () => (await load()).look.scheme ?? 'light').toBe('light');
        await editor.getByRole('textbox', { name: words['lookEditor.color.deco-1'], exact: true }).fill(color);
        await expect.poll(async () => (await load()).look.colors['deco-1']).toBe(color);
        if (!await preview.isVisible()) await page.locator('.cc-look-sample > summary').press('Enter');
        // The default light look has no explicit color-scheme declaration.
        await expect(preview).toHaveCSS('--cc-deco-1', color);
        await shot(page, role + '-editor-light', preview);
        expect((await api(admin, 'GET', adminThemes + state.key)).status).toBe(404);
        if (role === 'teacher') {
          await expect(button(page, words['themeDesign.send'])).toBeEnabled();
          await button(page, words['themeDesign.send']).press('Enter');
          await page.getByRole('group', { name: words['lookEditor.sendAsk'], exact: true })
            .getByRole('button', { name: words['themeDesign.send'], exact: true }).press('Enter');
          await expect(page.getByText(words['themeDesign.state.waiting'], { exact: true })).toBeVisible();
          await admin.goto('/admin/themes?draft=' + state.key);
        } else {
          const save = button(page, words['themes.import.saveDraft']);
          await expect(save).toBeEnabled();
          await save.press('Enter');
        }
        const review = admin.getByTestId('theme-package-preview');
        const checked = review.getByRole('checkbox', { name: words['themes.bundle.review'], exact: true });
        await checked.press('Space');
        await expect(checked).toBeChecked();
        const { selectedRevision } = await ok<{ selectedRevision: number }>(admin, 'GET', adminThemes + state.key);
        await review.getByRole('button', { name: words['themes.bundle.publish'].replace('{revision}', String(selectedRevision)), exact: true }).press('Enter');
        await expect.poll(async () => (await api(admin, 'GET', '/api/themes/custom/' + state.key)).status).toBe(200);
        await ok(admin, 'PATCH', '/api/admin/classes/' + classId, { theme: state.key });
        const active = await ok<{ lessons: { contextId: string }[] }>(teacher, 'GET', '/api/classroom/lessons/active');
        if (!active.lessons.some((item) => item.contextId === entry.id)) {
          const started = await ok<{ results: { result: { lessonId: string } }[] }>(teacher, 'POST', '/api/commands', {
            commands: [{ opId: randomUUID(), type: 'lesson.start', contextId: entry.id, payload: { contextId: entry.id, othersPresent: true, attendance: [] } }],
          });
          lesson = { lessonId: started.results[0]!.result.lessonId, contextId: entry.id };
        }
        await teacher.goto('/classroom');
        entered = true;
        const switcher = teacher.getByRole('navigation', { name: en['classroom.switchClass'] })
          .getByRole('button').filter({ hasText: `${entry.className} · ${entry.subjectName.en}` });
        const dashboard = teacher.getByTestId('lesson-dashboard');
        await expect(dashboard.or(switcher).first()).toBeVisible();
        if (!await dashboard.isVisible()) await switcher.click();
        await expect(dashboard).toBeVisible();
        await expect(teacher.locator('html')).toHaveAttribute('data-theme', state.key);
        await expect(teacher.locator('html')).toHaveCSS('--cc-deco-1', color);
        await shot(teacher, role + '-published-light');
        await ok(teacher, 'POST', '/api/auth/pin/unlock', { pin: PIN });
        entered = false;
        await teacher.goto('/teacher/themes');
      }
      expect(spending()).toEqual(spentBefore);
    } finally {
      try {
        if (entered) await ok(teacher, 'POST', '/api/auth/pin/unlock', { pin: PIN });
        if (lesson) await ok(teacher, 'POST', '/api/commands', {
          commands: [{ opId: randomUUID(), type: 'lesson.cancel', contextId: lesson.contextId, lessonId: lesson.lessonId, payload: lesson }],
        });
        if (classId && original) await ok(admin, 'PATCH', '/api/admin/classes/' + classId, { theme: original });
        for (const { id, key } of created) {
          const url = adminThemes + key;
          if ((await api(admin, 'GET', url)).status === 200) await ok(admin, 'DELETE', url, { confirm: key });
          db.delete(themeBuilds).where(eq(themeBuilds.id, id)).run();
        }
        const { teacherPicturesAllowed, defaultConnectionId, defaultModel, pictureConnectionId, pictureModel } = before;
        await ok(admin, 'PUT', settings, { teacherPicturesAllowed, defaultConnectionId, defaultModel, pictureConnectionId, pictureModel });
        await ok(admin, 'PATCH', '/api/auth/preferences', { locale: staff.locale });
        await ok(teacher, 'PATCH', '/api/auth/preferences', { locale: me.locale });
        await markThemeDecisionsRead(teacher);
        if (!me.hasPin && (await ok<{ hasPin: boolean }>(teacher, 'GET', '/api/auth/me')).hasPin)
          await ok(admin, 'POST', '/api/admin/users/' + me.id + '/clear-pin', {});
      } finally {
        db.$client.close();
        await context.close();
      }
    }
  });
