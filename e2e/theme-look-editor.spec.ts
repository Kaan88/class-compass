/** S61 / THM-15 — look edits pay for nothing; the picture-completion race uses one explicit loopback fake. */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route, type TestInfo, type Browser } from '@playwright/test';
import { and, eq, count } from 'drizzle-orm';
import sharp from 'sharp';
import { openDatabase } from '../src/server/db/client.ts';
import { themeBuilds, themeBuildJobs, themeBuildPictures, themeDesigns } from '../src/server/db/schema.ts';
import { ThemePackage } from '../src/shared/themePackage/schema.ts';
import { BUILD_PICTURES } from '../src/shared/contracts/themeBuilds.ts';
import type { AiConnectionSettings } from '../src/shared/contracts/aiConnections.ts';
import type { SavedLook } from '../src/client/modules/themeDesign/editor/draft.ts';
import { en as english, tr } from '../tests/messages.ts';
import { FAKE_KEYS, FakeProvider } from '../tests/ai-fake.ts';
import { api, ensurePin, login, markThemeDecisionsRead, PIN } from './helpers.ts';
import { testClockFile } from './run-files.ts';

const model = 'fake-look-editor';
const connections = '/api/admin/ai-connections';
const settings = '/api/admin/ai-connection-settings';
const builds = '/api/teacher/theme-builds';
const art = { mascot: 'a paper telescope', scene: 'an observatory with cut paper stars', style: 'soft ink and paper' };
const example = ThemePackage.parse(JSON.parse(readFileSync(new URL('../docs/examples/harbour.theme.json', import.meta.url), 'utf8')));
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function ok<T = unknown>(page: Page, method: string, path: string, payload?: unknown): Promise<T> {
  const response = await api(page, method, path, payload);
  expect(response.status, `${method} ${path}`).toBe(200);
  return response.body as T;
}

const captureDir = process.env.CC_THEME_EDITOR_SHOTS;
test('THM-15: design, customise without picture work, resolve another tab and publish @mobile', async ({ page, browser, baseURL }, info) => {
  await walkThrough(page, browser, baseURL, info, 'en');
});
if (captureDir) test('THM-15: Turkish screenshot walk-through @mobile', async ({ page, browser, baseURL }, info) => {
  await walkThrough(page, browser, baseURL, info, 'tr');
});

async function walkThrough(admin: Page, browser: Browser, baseURL: string | undefined, info: TestInfo, locale: 'en' | 'tr') {
  const en = locale === 'tr' ? tr : english;
  test.setTimeout(captureDir ? 360_000 : 150_000);
  const width = info.project.name === 'mobile' ? 375 : 1536;
  const height = width === 375 ? 812 : 703;
  const shots = captureDir;
  if (shots) mkdirSync(shots, { recursive: true });
  const capture = async (page: Page, name: string, fullPage = false) => {
    if (shots) await page.screenshot({ path: join(shots, name + '.png'), scale: 'css', fullPage });
  };
  const context = await browser.newContext({ baseURL, viewport: { width, height }, reducedMotion: 'reduce' });
  const teacher = await context.newPage();
  await login(admin, 'admin');
  await login(teacher, 'english');
  const me = await ok<{ id: string; locale: 'en' | 'tr'; hasPin: boolean }>(teacher, 'GET', '/api/auth/me');
  const adminMe = await ok<{ locale: 'en' | 'tr' }>(admin, 'GET', '/api/auth/me');
  const before = (await ok<{ settings: AiConnectionSettings }>(admin, 'GET', connections)).settings;
  const db = openDatabase(join(dirname(testClockFile()), 'data', 'class-compass.db'));
  const initialJobs = db.select({ total: count() }).from(themeBuildJobs).get()?.total;
  const build = randomUUID();
  const finishing = randomUUID();
  const heldKey = 'paper-pattern-workshop';
  const screenshotBuild = randomUUID();
  const releasePicture = Promise.withResolvers<void>();
  const key = 'paper-observatory';
  const theme = '/api/admin/themes/' + key;
  const ownedKey = 'paper-moon-workshop';
  const ownedTheme = '/api/admin/themes/' + ownedKey;
  const work = '/teacher/themes?build=' + build;
  const lookUrl = `${builds}/${build}/look`;
  const draftPackage = { ...example, key, name: { en: 'Paper Observatory', tr: 'Kâğıt Gözlemevi' },
    description: { en: 'A quiet workshop looking at stars.', tr: 'Kâğıt yıldızlarla dolu sakin bir atölye.' } };
  const fake = new FakeProvider();
  const fixture = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#fbf7ee"/><circle cx="175" cy="175" r="18" fill="#ebdfc8"/><circle cx="420" cy="400" r="18" fill="#ebdfc8"/></svg>')).png().toBuffer();
  fake.override = (request, response) => {
    if (/\/images\/(generations|edits)$/u.test(request.path)) {
      void releasePicture.promise.then(() => {
        if (response.destroyed) return;
        fake.picture = fixture;
        fake.answer(request, response);
      });
      return true;
    }
    if (!request.path.endsWith('/chat/completions')) return false;
    const content = JSON.stringify(request.body);
    const reply = content.includes('currentLook') && content.includes('paths.you.changed')
      ? { fields: ['typography.trackingBody'], patch: { typography: { trackingBody: 0.03 } } }
      : { package: draftPackage, texts: art, mascot: { en: 'A paper telescope.', tr: 'Kâğıttan bir teleskop.' }, adaptation: null };
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.end([
      { choices: [{ index: 0, delta: { content: JSON.stringify(reply) }, finish_reason: null }] },
      { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
      { choices: [], usage: { prompt_tokens: 1000, completion_tokens: 2000 } },
    ].map((part) => 'data: ' + JSON.stringify(part) + '\n\n').join('') + 'data: [DONE]\n\n');
    return true;
  };
  const fakeUrl = await fake.start();
  let connection: string | undefined, designId: string | undefined, wordsId: string | undefined;
  let classroomEntered = false;
  let ownedCreated = false;
  let classId: string | undefined, originalTheme: string | undefined;
  let lesson: { lessonId: string; contextId: string } | undefined;
  try {
    await ok(admin, 'PATCH', '/api/auth/preferences', { locale: 'en' });
    await ok(teacher, 'PATCH', '/api/auth/preferences', { locale });
    connection = (await ok<{ id: string }>(admin, 'POST', connections, {
      name: 'Fake paper telescope', type: 'openaiCompatible', models: [model],
      localNetwork: true, baseUrl: fakeUrl + '/v1', apiKey: FAKE_KEYS.compatible, kvkkConfirmed: true, dailyMessageLimit: 12,
    })).id;
    // Mark only this new fixture model ready instead of running an image test.
    // All provider traffic still goes to the loopback fake and is asserted below.
    db.$client.prepare("update ai_connections set models_json = ? where id = ?").run(JSON.stringify([{ name: model, testedAt: Date.now(), text: true, tools: false, imageTestedAt: Date.now(), image: true }]), connection);
    await ok(admin, 'PUT', settings, { teacherPicturesAllowed: true, defaultConnectionId: connection, defaultModel: model,
      pictureConnectionId: connection, pictureModel: model, pictureDailyLimit: 100, pictureMonthlyLimit: 100, pictureBuildLimit: 100 });
    await teacher.goto('/teacher/themes?design=1');
    const description = teacher.getByRole('textbox', { name: en['themeDesign.description'] });
    const tryDifferent = btn(teacher, en['themeDesign.tryDifferent']);
    await expect(description.or(tryDifferent).first()).toBeVisible();
    if (await tryDifferent.isVisible() && !await description.isVisible()) await tryDifferent.click();
    await description.fill(locale === 'en' ? 'A quiet workshop with paper telescopes and stars' : 'Kâğıttan teleskopların olduğu sakin bir atölye');
    await teacher.getByText(en['lookEditor.startChoices'], { exact: true }).click();
    await teacher.getByRole('combobox', { name: en['lookEditor.field.letters'], exact: true }).selectOption('book');
    await teacher.getByRole('combobox', { name: en['lookEditor.field.edge'], exact: true }).selectOption('straight');
    await capture(teacher, `${locale}-${width}x${height}-start-choices`, true);
    const [designRequest] = await Promise.all([
      teacher.waitForResponse((res) => new URL(res.url()).pathname === builds + '/design' && res.request().method() === 'POST'),
      btn(teacher, en['themeDesign.design']).click(),
    ]);
    expect(designRequest.ok()).toBe(true);
    designId = (await designRequest.json() as { id: string }).id;
    await expect(teacher.getByTestId('theme-look-preview')).toBeVisible({ timeout: 20_000 });
    await btn(teacher, en['lookEditor.heading']).click();
    await expect(teacher.getByTestId('theme-editor-preview')).toBeVisible();
    expect(fake.requests.some((request) => {
      const messages = request.body?.messages as Array<{ role: string; content: string }> | undefined;
      const input = messages?.find((message) => message.role === 'user')?.content;
      return input ? JSON.parse(input).choices?.letters === 'book' && JSON.parse(input).choices?.edge === 'straight' : false;
    })).toBe(true);

    // Hold the last fake picture while the teacher opens and edits this separate build.
    db.transaction((tx) => {
      const now = Date.now();
      tx.insert(themeBuilds).values({ id: finishing, key: heldKey, ownerUserId: me.id,
        packageJson: { ...draftPackage, key: heldKey, name: { en: 'Paper Pattern Workshop', tr: 'Kâğıt Desen Atölyesi' } },
        textsJson: art, createdAt: now, updatedAt: now }).run();
      tx.insert(themeBuildPictures).values(BUILD_PICTURES.map((picture) => ({
        buildId: finishing, picture, choice: picture === 'pattern' ? null : 'none' as const,
      }))).run();
    });
    const heldUrl = builds + '/' + finishing;
    const quote = await ok<{ maker: string; version: number }>(teacher, 'GET', heldUrl);
    await ok(teacher, 'POST', heldUrl + '/make', { version: quote.version, maker: quote.maker, opId: randomUUID(), pictures: ['pattern'] });
    await teacher.goto('/teacher/themes?build=' + finishing);
    await btn(teacher, en['lookEditor.heading']).click();
    await expect(teacher.getByTestId('theme-editor-preview')).toBeVisible();
    await teacher.getByRole('textbox', { name: en['lookEditor.color.deco-1'], exact: true }).fill('#2aa36b');
    releasePicture.resolve();
    await expect.poll(async () => (await ok<{ working: number }>(teacher, 'GET', heldUrl)).working).toBe(0);
    await expect.poll(async () => (await ok<SavedLook>(teacher, 'GET', heldUrl + '/look')).look.colors['deco-1']).toBe('#2aa36b');
    await expect(btn(teacher, en['themeDesign.send'])).toBeEnabled();
    await btn(teacher, en['lookEditor.close']).click();
    await expect(btn(teacher, en['themeDesign.send'])).toBeEnabled();
    expect((await ok<{ review: { state: string }; pictures: { id: string; sha: string | null }[] }>(teacher, 'GET', heldUrl)).review.state).toBe('making');
    expect(db.select().from(themeBuildPictures).where(eq(themeBuildPictures.buildId, finishing)).all().find((p) => p.picture === 'pattern')?.sha).toBeTruthy();

    const freshTab = await context.newPage();
    try {
      await freshTab.goto('/teacher/themes?build=' + finishing);
      await expect(freshTab.getByText(en['themeDesign.manualAfterChange'], { exact: true })).toBeVisible();
      await expect(btn(freshTab, en['themeDesign.send'])).toBeEnabled();
      expect((await ok<{ review: { state: string } }>(teacher, 'GET', heldUrl)).review.state).toBe('making');
      await capture(freshTab, `${locale}-${width}x${height}-changed-fresh-tab`, true);
    } finally {
      await freshTab.close();
    }

    // Start the ordinary look walk-through from borrowed pictures; these changes never queue a picture.
    db.transaction((tx) => {
      const now = Date.now();
      tx.insert(themeBuilds).values({ id: build, key, ownerUserId: me.id, packageJson: draftPackage, textsJson: art,
        createdAt: now, updatedAt: now }).run();
      tx.insert(themeBuildPictures).values(BUILD_PICTURES.map((picture) => ({ buildId: build, picture, choice: 'base' as const }))).run();
    });

    const open = async (page: Page, words: Record<keyof typeof en, string> = en, url = work) => {
      await page.goto(url);
      await expect(page.getByTestId('theme-look-entry')).toBeVisible();
      if (await btn(page, words['lookEditor.heading']).count()) await btn(page, words['lookEditor.heading']).click();
      await expect(page.getByTestId('theme-editor-preview')).toBeVisible();
    };
    const load = () => ok<SavedLook>(teacher, 'GET', lookUrl);
    const editor = teacher.getByTestId('theme-look-editor');
    await open(teacher);
    await btn(teacher, en['lookEditor.group.name']).click();
    const name = teacher.getByRole('textbox', { name: en['lookEditor.field.name.en'], exact: true });
    await name.fill('');
    await name.pressSequentially('Paper ');
    await expect.poll(async () => (await load()).look.name.en).toBe('Paper');
    await open(teacher);
    await btn(teacher, en['lookEditor.group.name']).click();
    await expect(name).toHaveValue('Paper ');
    await name.press('End');
    await name.pressSequentially('Observatory');
    await expect.poll(async () => (await load()).look.name.en).toBe('Paper Observatory');
    await name.fill('');
    await btn(teacher, en['lookEditor.group.colors']).click();
    await editor.getByRole('textbox', { name: en['lookEditor.color.deco-1'], exact: true }).fill('#2aa36b');
    await open(teacher);
    await expect.poll(async () => (await load()).look.colors['deco-1']).toBe('#2aa36b');
    await btn(teacher, en['lookEditor.discardDraft']).click();

    await btn(teacher, en['lookEditor.group.sounds']).click();
    await editor.getByText(en['lookEditor.all'], { exact: true }).click();
    await editor.getByRole('spinbutton', { name: en['lookEditor.field.gain'], exact: true }).fill('0.2');
    await btn(teacher, en['lookEditor.group.letters']).click();
    await editor.getByRole('combobox', { name: en['lookEditor.field.body'], exact: true }).selectOption('book');
    await open(teacher);
    await expect.poll(async () => (await load()).look.typography.body).toBe('book');
    await expect(btn(teacher, `${en['lookEditor.group.sounds']} — ${en['lookEditor.groupProblem']}`)).toBeVisible();
    if (shots) {
      await btn(teacher, en['lookEditor.goToProblem'].replace('{field}', en['lookEditor.field.gain']).replace('{group}', en['lookEditor.group.sounds'])).click();
      await expect(editor.getByRole('spinbutton', { name: en['lookEditor.field.gain'], exact: true })).toBeFocused();
      await capture(teacher, `${locale}-${width}x${height}-refused-sound`, true);
      await btn(teacher, en['lookEditor.group.colors']).click();
    }
    await btn(teacher, en['lookEditor.discardDraft']).click();
    const original = await load();
    // An unpinned page does not prevent a new ink colour. Pin a page colour first so
    // deliberately asking for identical ink and paper requires a genuine alternative.
    const pageColor = editor.getByRole('textbox', { name: en['lookEditor.color.bg'], exact: true });
    const pinnedPage = '#cfe8ff';
    await pageColor.fill(pinnedPage);
    await expect.poll(async () => (await load()).pins).toContain('colors.bg');
    const pinned = await load();
    const text = editor.getByRole('textbox', { name: en['lookEditor.color.text'], exact: true });
    await text.fill(pinnedPage);
    await expect(text).toHaveValue(pinnedPage);
    await expect(editor.getByTestId('theme-look-status')).toHaveText(en['lookEditor.fixFirst']);
    await editor.getByRole('button', { name: /#[0-9A-F]{6}/iu }).first().click();
    await expect.poll(async () => (await load()).version).toBeGreaterThan(pinned.version);

    await btn(teacher, en['lookEditor.group.sounds']).click();
    const instrument = editor.getByRole('combobox', { name: en['lookEditor.field.sounds.style'], exact: true });
    await instrument.selectOption('bells');
    await expect(editor.getByRole('slider', { name: en['lookEditor.simple.sounds.root'], exact: true })).toBeVisible();
    await btn(teacher, en['lookEditor.listenSample']).click();
    await expect.poll(async () => (await load()).look.sounds?.style).toBe('bells');
    await btn(teacher, en['lookEditor.group.movement']).click();
    await editor.getByRole('combobox', { name: en['lookEditor.floatNumber'].replace('{number}', '1'), exact: true }).selectOption('sway');
    await editor.getByRole('combobox', { name: en['lookEditor.field.motion.celebrate.preset'], exact: true }).selectOption('dance');
    await expect.poll(async () => (await load()).look.motion.celebrate.preset).toBe('dance');
    await btn(teacher, en['lookEditor.undo']).click();
    await expect.poll(async () => (await load()).look.motion.celebrate.preset).toBe(original.look.motion.celebrate.preset);
    await btn(teacher, en['lookEditor.redo']).click();
    await expect.poll(async () => (await load()).look.ambient?.moves?.[0]).toBe('sway');
    await expect.poll(async () => (await load()).look.motion.celebrate.preset).toBe('dance');
    await btn(teacher, en['themes.preview.playCelebration']).click();
    await expect(editor.getByText(en['lookEditor.motionOff'])).toBeVisible();

    await ok(admin, 'PUT', settings, { teacherPicturesAllowed: false });
    await teacher.goto('/teacher');
    await teacher.getByTestId('teacher-menu').getByRole('link', { name: en['themeDesign.title'], exact: true }).click();
    await expect(teacher.getByText(en['themeDesign.closed.teacherPicturesOff'], { exact: true })).toBeVisible();
    await expect(btn(teacher, en['themeDesign.start'])).toHaveCount(0);
    await expect(btn(teacher, en['themes.build.open'].replace('{name}', (await load()).look.name[locale]))).toBeVisible();
    await capture(teacher, `${locale}-${width}x${height}-pictures-off`, true);
    db.update(themeBuildPictures).set({ choice: null }).where(and(
      eq(themeBuildPictures.buildId, finishing), eq(themeBuildPictures.picture, 'texture'),
    )).run();
    await teacher.goto('/teacher/themes?build=' + finishing);
    await expect(teacher.getByText(en['themeDesign.missingPicturesFromBase'], { exact: true })).toBeVisible();
    const sendSteps = teacher.getByTestId('theme-picture-steps');
    await expect(sendSteps.getByRole('heading', { name: en['themeDesign.stepSend'], exact: true })).toBeFocused();
    await expect(sendSteps.getByRole('button', { name: en['themeDesign.send'], exact: true })).toBeVisible();
    await expect(btn(teacher, en['lookEditor.sendVersion'])).toHaveCount(0);
    await expect(btn(teacher, en['themeDesign.send'])).toBeEnabled();
    expect((await ok<{ review: { state: string } }>(teacher, 'GET', heldUrl)).review.state).toBe('making');
    await capture(teacher, `${locale}-${width}x${height}-partial-pictures-off`, true);
    await btn(teacher, en['themeDesign.send']).click();
    await teacher.getByRole('group', { name: en['lookEditor.sendAsk'], exact: true })
      .getByRole('button', { name: en['themeDesign.send'], exact: true }).click();
    await expect.poll(async () => (await ok<{ review: { state: string } }>(teacher, 'GET', heldUrl)).review.state).toBe('waiting');
    await open(teacher);
    await editor.getByText(en['lookEditor.words'], { exact: true }).click();
    await editor.getByRole('textbox', { name: en['lookEditor.wordsLabel'] }).fill(locale === 'en' ? 'Give normal text a little more space between letters' : 'Gövde yazısında harf aralığını biraz artır');
    const [wordsRequest] = await Promise.all([
      teacher.waitForResponse((res) => new URL(res.url()).pathname === builds + '/design/words' && res.request().method() === 'POST'),
      btn(teacher, en['lookEditor.ask']).click(),
    ]);
    expect(wordsRequest.ok()).toBe(true);
    wordsId = (await wordsRequest.json() as { id: string }).id;
    await expect(btn(teacher, en['lookEditor.useProposal'])).toBeVisible({ timeout: 20_000 });
    expect((await load()).look.typography.trackingBody).not.toBe(0.03);
    await open(teacher);
    await expect(btn(teacher, en['lookEditor.useProposal'])).toBeVisible();
    await btn(teacher, en['lookEditor.showAfter']).click();
    await capture(teacher, `${locale}-${width}x${height}-words-proposal`, true);
    await btn(teacher, en['lookEditor.useProposal']).click();
    await expect.poll(async () => (await load()).look.typography.trackingBody).toBe(0.03);

    const second = await context.newPage();
    await open(second);
    await btn(teacher, en['lookEditor.group.name']).click();
    await teacher.getByRole('textbox', { name: en['lookEditor.field.name.en'], exact: true }).fill('Paper Telescope Workshop');
    await expect.poll(async () => (await load()).look.name.en).toBe('Paper Telescope Workshop');
    await btn(second, en['lookEditor.group.name']).click();
    const stale = await load();
    // Use the second tab's old version even if its browser immediately refreshes on focus.
    let rejectNextSave = true;
    const rejectFirstSave = async (route: Route) => {
      if (!rejectNextSave || route.request().method() !== 'PATCH') return route.continue();
      rejectNextSave = false;
      await route.continue({ postData: { ...route.request().postDataJSON(), version: stale.version - 1 } });
    };
    await second.route('**' + lookUrl, rejectFirstSave);
    await second.getByRole('textbox', { name: en['lookEditor.field.description.en'], exact: true }).fill('A telescope workshop with paper stars.');
    await expect(second.getByText(en['lookEditor.conflict'], { exact: true })).toBeVisible();
    await capture(second, `${locale}-${width}x${height}-conflict`, true);
    await btn(second, en['lookEditor.reapply']).click();
    await expect.poll(async () => (await load()).look.description.en).toBe('A telescope workshop with paper stars.');
    expect((await load()).look.name.en).toBe('Paper Telescope Workshop');
    await second.close();

    // Keep a valid edit in the debounce buffer while the PIN wall removes the private page.
    if (!me.hasPin) await ensurePin(teacher);
    await ok(teacher, 'POST', '/api/classroom/enter', {});
    classroomEntered = true;
    await ok(teacher, 'POST', '/api/auth/pin/unlock', { pin: PIN });
    await open(teacher);
    await btn(teacher, en['lookEditor.group.name']).click();
    await teacher.route('**' + lookUrl, (route) => route.request().method() === 'PATCH' ? route.abort() : route.continue());
    await teacher.getByRole('textbox', { name: en['lookEditor.field.name.tr'], exact: true }).fill('Kâğıt Teleskop Atölyesi');
    await ok(teacher, 'POST', '/api/auth/lock', {});
    await teacher.reload();
    await expect(teacher.getByTestId('theme-look-editor')).toHaveCount(0);
    await teacher.unroute('**' + lookUrl);
    await ok(teacher, 'POST', '/api/auth/pin/unlock', { pin: PIN });
    await open(teacher);
    await expect.poll(async () => (await load()).look.name.tr).toBe('Kâğıt Teleskop Atölyesi');
    const checkWidth = async () => expect(await teacher.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await checkWidth();
    const layout = editor.locator('.cc-look-layout');
    await layout.evaluate((node) => node.scrollIntoView({ block: 'start' }));
    const previewTop = await editor.locator('.cc-look-sample > summary').evaluate((node) => node.getBoundingClientRect().top);
    const bannerBottom = await teacher.getByTestId('display-banner').evaluate((node) => node.getBoundingClientRect().bottom);
    expect(previewTop).toBeGreaterThanOrEqual(bannerBottom);
    const groups = ['colors', 'letters', 'boxes', 'sounds', 'movement', 'name'] as const;
    const scan = () => new AxeBuilder({ page: teacher }).include('[data-testid="theme-look-editor"]').analyze();
    for (const group of groups) {
      const tab = btn(teacher, en[`lookEditor.group.${group}`]);
      await tab.focus();
      await teacher.keyboard.press('Enter');
      await expect(tab).toHaveAttribute('aria-pressed', 'true');
      await checkWidth();
      expect((await scan()).violations).toEqual([]);
    }
    if (shots && width === 1536) {
      await teacher.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      try {
        await btn(teacher, en['lookEditor.group.name']).focus();
        await capture(teacher, `${locale}-${width}x${height}-200-percent-text`, true);
      } finally {
        await teacher.evaluate(() => { document.documentElement.style.removeProperty('font-size'); });
      }
    }
    await teacher.emulateMedia({ forcedColors: 'active' });
    await teacher.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    try {
      for (const group of groups) {
        await btn(teacher, en[`lookEditor.group.${group}`]).click();
        await checkWidth();
        const smallest = await editor.locator('button:visible, input:visible, select:visible, textarea:visible, summary:visible')
          .evaluateAll((controls) => Math.min(...controls.map((control) => control.getBoundingClientRect().height)));
        expect(smallest).toBeGreaterThanOrEqual(44);
      }
    } finally {
      await teacher.evaluate(() => { document.documentElement.style.removeProperty('font-size'); });
      await teacher.emulateMedia({ forcedColors: 'none' });
    }

    await admin.goto('/admin/themes?build=' + build);
    await btn(admin, english['lookEditor.view']).click();
    await expect(admin.getByText(english['lookEditor.teacherOwned'], { exact: true })).toBeVisible();
    await expect(admin.getByRole('textbox', { name: english['lookEditor.color.text'], exact: true })).toBeDisabled();
    await btn(teacher, en['themeDesign.send']).click();
    await teacher.getByRole('group', { name: en['lookEditor.sendAsk'], exact: true })
      .getByRole('button', { name: en['themeDesign.send'], exact: true }).click();
    await expect(teacher.getByText(en['lookEditor.waiting'], { exact: true })).toBeVisible();
    const pending = await ok<{ selectedRevision: number; reviewDigest: string }>(admin, 'GET', theme);
    await ok(admin, 'POST', theme + '/publish', { revision: pending.selectedRevision, reviewed: true, reviewDigest: pending.reviewDigest });

    const classes = await ok<{ contexts: { id: string; classId: string; theme: string; className: string; subjectName: { en: string; tr: string }; chosenTheme: string }[] }>(
      teacher, 'GET', '/api/teacher/contexts');
    const entry = classes.contexts.find((item) => item.className === '3-A' && item.subjectName.en === 'English')!;
    classId = entry.classId;
    originalTheme = entry.chosenTheme;
    await ok(admin, 'PATCH', '/api/admin/classes/' + classId, { theme: key });
    const active = await ok<{ lessons: { contextId: string }[] }>(teacher, 'GET', '/api/classroom/lessons/active');
    if (!active.lessons.some((item) => item.contextId === entry.id)) {
      const started = await ok<{ results: { result: { lessonId: string } }[] }>(teacher, 'POST', '/api/commands', {
        commands: [{ opId: randomUUID(), type: 'lesson.start', contextId: entry.id, payload: { contextId: entry.id, othersPresent: true, attendance: [] } }],
      });
      lesson = { lessonId: started.results[0]!.result.lessonId, contextId: entry.id };
    }
    await teacher.goto('/classroom');
    // The demo class speaks English even when the teacher’s own pages are Turkish (D-099).
    const switcher = teacher.getByRole('navigation', { name: english['classroom.switchClass'] })
      .getByRole('button').filter({ hasText: `${entry.className} · ${entry.subjectName.en}` });
    const dashboard = teacher.getByTestId('lesson-dashboard');
    await expect(dashboard.or(switcher).first()).toBeVisible();
    if (!await dashboard.isVisible()) await switcher.click();
    await expect(dashboard).toBeVisible();
    await expect(teacher.locator('html')).toHaveAttribute('data-theme', key);
    expect(await teacher.locator('html').evaluate((root) => getComputedStyle(root).getPropertyValue('--cc-tracking-body').trim())).toBe('0.03em');
    // The saved-theme entry opens the same editable component for an administrator's own theme.
    await ok(admin, 'POST', '/api/admin/themes', { source: JSON.stringify({ ...example, key: ownedKey,
      name: { en: 'Paper Moon Workshop', tr: 'Kâğıt Ay Atölyesi' } }) });
    ownedCreated = true;
    await admin.goto('/admin/themes');
    await admin.getByRole('row').filter({ hasText: ownedKey }).getByRole('button', {
      name: english['themes.build.changeSaved'], exact: true,
    }).click();
    await expect(admin.getByTestId('theme-editor-preview')).toBeVisible();
    await btn(admin, english['lookEditor.group.name']).click();
    await admin.getByRole('textbox', { name: english['lookEditor.field.name.en'], exact: true }).fill('Paper Moon Studio');
    const adminBuild = new URL(admin.url()).searchParams.get('build');
    expect(adminBuild).toBeTruthy();
    await expect.poll(async () => (await ok<SavedLook>(admin, 'GET', `/api/admin/theme-builds/${adminBuild}/look`)).look.name.en)
      .toBe('Paper Moon Studio');
    await btn(admin, english['themes.import.saveDraft']).click();
    await expect.poll(async () => (await ok<{ summary: { name: { en: string } } }>(admin, 'GET', ownedTheme)).summary.name.en)
      .toBe('Paper Moon Studio');
    expect(db.select({ total: count() }).from(themeBuildJobs).get()?.total).toBe(initialJobs! + 1);
    expect(db.select().from(themeBuildJobs).where(eq(themeBuildJobs.buildId, build)).all()).toEqual([]);
    expect(fake.requests.filter((request) => /\/images\/(generations|edits)$/u.test(request.path))).toHaveLength(1);

    if (shots) {
      // Back from the classroom screen, unlock before reopening the private teacher page.
      await ok(teacher, 'POST', '/api/auth/pin/unlock', { pin: PIN });
      // Unpinned fictional fixture for the capture matrix; do not alter the theme just published.
      const shotKey = 'paper-sample-room';
      db.transaction((tx) => {
        const now = Date.now();
        tx.insert(themeBuilds).values({ id: screenshotBuild, key: shotKey, ownerUserId: me.id,
          packageJson: { ...draftPackage, key: shotKey }, textsJson: art, createdAt: now, updatedAt: now }).run();
        tx.insert(themeBuildPictures).values(BUILD_PICTURES.map((picture) => ({
          buildId: screenshotBuild, picture, choice: 'base' as const,
        }))).run();
      });
      const shotWork = '/teacher/themes?build=' + screenshotBuild;
      const loadSample = () => ok<SavedLook>(teacher, 'GET', `${builds}/${screenshotBuild}/look`);
      const schemeSelect = editor.getByRole('combobox', { name: en['lookEditor.field.scheme'], exact: true });
      for (const scheme of ['light', 'dark'] as const) {
        await open(teacher, en, shotWork);
        if (scheme === 'dark') {
          // Keep a known pale background and dark ink, not the result of a palette suggestion.
          await editor.getByRole('textbox', { name: en['lookEditor.color.bg'], exact: true }).fill('#cfe8ff');
          await editor.getByRole('textbox', { name: en['lookEditor.color.text'], exact: true }).fill('#111827');
          await expect.poll(async () => (await loadSample()).pins).toEqual(expect.arrayContaining(['colors.bg', 'colors.text']));
          await expect(editor.getByTestId('theme-look-status')).toHaveText(en['common.saved']);
          await schemeSelect.selectOption(scheme);
          const release = btn(teacher, en['lookEditor.schemeReleaseOne']).or(btn(teacher, en['lookEditor.schemeReleaseMany']));
          await expect(release).toBeVisible();
          await expect(schemeSelect).toHaveValue('light');
          await capture(teacher, `${locale}-${width}x${height}-scheme-blocked`, true);
          await release.click();
        }
        await expect.poll(async () => (await loadSample()).look.scheme ?? 'light').toBe(scheme);
        await expect(editor.getByTestId('theme-look-status')).toHaveText(en['common.saved']);
        const prefix = `${locale}-${width}x${height}-${scheme}`;
        await editor.locator('.cc-look-layout').evaluate((node) => node.scrollIntoView({ block: 'start' }));
        await capture(teacher, prefix + '-opening');
        for (const group of groups) {
          await btn(teacher, en[`lookEditor.group.${group}`]).click();
          if (group === 'colors') await editor.getByText(en['lookEditor.all'], { exact: true }).click();
          await editor.locator('.cc-look-controls-fieldset > legend').evaluate((node) => node.scrollIntoView({ block: 'nearest' }));
          await capture(teacher, prefix + '-' + group, group === 'colors');
        }
      }
      expect(db.select().from(themeBuildJobs).where(eq(themeBuildJobs.buildId, screenshotBuild)).all()).toEqual([]);
    }
  } finally {
    releasePicture.resolve();
    try {
      if (classroomEntered) await ok(teacher, 'POST', '/api/auth/pin/unlock', { pin: PIN });
      if (lesson) await ok(teacher, 'POST', '/api/commands', {
        commands: [{ opId: randomUUID(), type: 'lesson.cancel', contextId: lesson.contextId, lessonId: lesson.lessonId, payload: lesson }],
      });
      if (classId && originalTheme) await ok(admin, 'PATCH', '/api/admin/classes/' + classId, { theme: originalTheme });
      if ((await api(admin, 'GET', theme)).status === 200) await ok(admin, 'DELETE', theme, { confirm: key });
      const heldTheme = '/api/admin/themes/' + heldKey;
      if ((await api(admin, 'GET', heldTheme)).status === 200) await ok(admin, 'DELETE', heldTheme, { confirm: heldKey });
      db.delete(themeBuilds).where(eq(themeBuilds.id, build)).run();
      db.delete(themeBuilds).where(eq(themeBuilds.id, finishing)).run();
      db.delete(themeBuilds).where(eq(themeBuilds.id, screenshotBuild)).run();
      if (designId) db.delete(themeDesigns).where(eq(themeDesigns.id, designId)).run();
      if (wordsId) db.delete(themeDesigns).where(eq(themeDesigns.id, wordsId)).run();
      if (ownedCreated) {
        await ok(admin, 'DELETE', ownedTheme, { confirm: ownedKey });
        db.delete(themeBuilds).where(eq(themeBuilds.key, ownedKey)).run();
      }
      await ok(teacher, 'PATCH', '/api/auth/preferences', { locale: me.locale });
      await markThemeDecisionsRead(teacher);
      if (!me.hasPin && (await ok<{ hasPin: boolean }>(teacher, 'GET', '/api/auth/me')).hasPin)
        await ok(admin, 'POST', '/api/admin/users/' + me.id + '/clear-pin', {});
      await ok(admin, 'PATCH', '/api/auth/preferences', { locale: adminMe.locale });
      if (connection) {
        const { defaultConnectionId, defaultModel, teacherPicturesAllowed, pictureConnectionId, pictureModel,
          pictureDailyLimit, pictureMonthlyLimit, pictureBuildLimit } = before;
        await ok(admin, 'PUT', settings, { defaultConnectionId, defaultModel, teacherPicturesAllowed, pictureConnectionId, pictureModel,
          pictureDailyLimit, pictureMonthlyLimit, pictureBuildLimit });
        await ok(admin, 'DELETE', connections + '/' + connection);
      }
    } finally { db.$client.close(); await fake.close(); await context.close(); }
  }
}
