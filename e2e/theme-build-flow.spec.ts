/** S61, THM-10: make and publish a whole picture theme with the real app and a loopback-only fake. */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import type { AiConnectionSettings } from '../src/shared/contracts/aiConnections.ts';
import { BUILD_PICTURES, DERIVED_PICTURES, themeBuildPath, type ThemeBuild } from '../src/shared/contracts/themeBuilds.ts';
import * as assistant from '../src/shared/i18n/areas/assistantChat.ts';
import * as theming from '../src/shared/i18n/areas/theming.ts';
import { FAKE_KEYS, FakeProvider, type Recorded } from '../tests/ai-fake.ts';
import { en, tr } from '../tests/messages.ts';
import { api, ensurePin, login, openDock } from './helpers.ts';

const MODEL = 'fake-paper-illustrator';
const example = JSON.parse(readFileSync(new URL('../docs/examples/harbour.theme.json', import.meta.url), 'utf8'));
const KEY = 'paper-kite-garden';
const NAME = 'Paper Kite Garden';
// The specs share one server: leave room for the pictures other specs made today.
const LIMIT = 200;
const SETTINGS = '/api/admin/ai-connection-settings';
const CONNECTIONS = '/api/admin/ai-connections';
const BUILDS = '/api/admin/theme-builds';
const THEME = `/api/admin/themes/${KEY}`;
const OMIT = 'illustration.celebration';
// Resting mascot already made and one "No picture". Both counter pieces are in the bulk confirmation.
const BULK = BUILD_PICTURES.length - DERIVED_PICTURES.length - 2;

const svg = (w: number, h: number, art: string) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${art}</svg>`)).png().toBuffer();
const square = (art: string) => svg(600, 600, art);
const piece = '<circle cx="300" cy="300" r="150" fill="#b95135"/><circle cx="260" cy="248" r="35" fill="#f3bb6d"/>';
const green = '<rect width="600" height="600" fill="#00ff00"/>';
const paper = '<rect width="600" height="600" fill="#fbf7ee"/>';
const circle = (colour: string) => square(`${paper}<circle cx="300" cy="300" r="150" fill="${colour}"/>`);

async function pictures() {
  const [plain, cutOff, flat, vignette, ring, scene, band, tile, uploaded, probe, reference] = await Promise.all([
    square(piece),
    square('<rect x="180" y="-40" width="240" height="680" rx="25" fill="#b95135"/>'),
    square(green + piece),
    square('<defs><radialGradient id="key"><stop stop-color="#00ff00"/><stop offset="1" stop-color="#008000"/></radialGradient></defs>'
      + '<rect width="600" height="600" fill="url(#key)"/>' + piece),
    square(green + '<circle cx="300" cy="300" r="155" fill="none" stroke="#713655" stroke-width="48"/>'),
    svg(1200, 600, '<rect width="1200" height="600" fill="#f6e9d1"/><circle cx="1050" cy="450" r="60" fill="#437362"/><rect y="550" width="1200" height="50" fill="#87b38b"/>'),
    svg(1200, 600, '<rect width="1200" height="600" fill="#f6e9d1"/><ellipse cx="1040" cy="300" rx="90" ry="24" fill="#713655"/>'),
    square(paper + '<circle cx="175" cy="175" r="18" fill="#ebdfc8"/><circle cx="420" cy="400" r="18" fill="#ebdfc8"/>'),
    square('<path d="M300 105 492 300 300 495 108 300Z" fill="#713655"/>'),
    circle('#dd2424'), circle('#2446c9'),
  ]);
  return { plain, cutOff, flat, vignette, ring, scene, band, tile, uploaded, probe, reference };
}

const atRest = 'One mascot standing at rest';
const omittedPrompt = 'The joyful mascot with a few small party streamers';
const isImage = (r: Recorded) => /\/images\/(?:generations|edits)$/u.test(r.path);
const field = (r: Recorded, name: string): string => {
  if (!r.path.endsWith('/edits')) return String(r.body?.[name] ?? '');
  const value = new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`, 'u').exec(r.raw.toString('latin1'))?.[1] ?? '';
  return Buffer.from(value, 'latin1').toString('utf8');
};

function fakeMaker(art: Awaited<ReturnType<typeof pictures>>, rejectFirst = true) {
  const fake = new FakeProvider();
  const bulk = Promise.withResolvers<void>();
  const bar = Promise.withResolvers<void>();
  const calls: string[] = [];
  let inFlight = 0;
  let peak = 0;
  let resting = 0;
  let holdBulk = false;

  fake.override = (r, res) => {
    if (!isImage(r)) return false;
    const prompt = field(r, 'prompt');
    const build = prompt.startsWith('Friendly art for a primary school classroom.');
    const topBar = prompt.includes('Wide quiet top bar band.');
    const bytes = !build ? (r.path.endsWith('/edits') ? art.reference : art.probe)
      : prompt.includes(atRest) && ++resting === 1 && rejectFirst ? art.cutOff
      : prompt.includes('hand at the chin') ? art.vignette
      : prompt.includes('behind a card corner') ? art.flat
      : prompt.includes('empty outline') ? art.ring
      : prompt.includes('Wide landscape backdrop.') ? art.scene
      : topBar ? art.band
      : prompt.includes('Square seamless repeat') ? art.tile
      : art.plain;
    if (build) calls.push(prompt);
    peak = Math.max(peak, ++inFlight);
    res.once('close', () => { inFlight--; });
    // Hold the first wave until the browser has confirmed its extra retry; hold the band
    // until after the upload. No test sleeps or assumptions about the machine's speed.
    const ready = holdBulk && build ? (topBar ? bar.promise : bulk.promise) : Promise.resolve();
    void ready.then(() => {
      if (res.destroyed) return;
      fake.picture = bytes;
      fake.answer(r, res);
    });
    return true;
  };

  return {
    fake, calls, inFlight: () => inFlight, peak: () => peak,
    hold: () => { holdBulk = true; }, releaseBulk: () => bulk.resolve(), releaseBar: () => bar.resolve(),
  };
}

async function ok<T>(page: Page, method: string, path: string, body?: unknown): Promise<T> {
  const result = await api(page, method, path, body);
  expect(result.status, `${method} ${path}: ${JSON.stringify(result.body?.error ?? '')}`).toBe(200);
  return result.body as T;
}

const button = (where: Page | Locator, name: string) => where.getByRole('button', { name, exact: true });

async function expectLoaded(img: Locator, src: string) {
  await expect(img).toBeVisible();
  await expect(img).toHaveAttribute('src', src);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
}

test('S61: an administrator makes, reviews and publishes a picture theme', async ({ page, browser, baseURL }) => {
  test.setTimeout(180_000);
  const art = await pictures();
  const maker = fakeMaker(art);
  const fakeUrl = await maker.fake.start();
  const cleanup: (() => Promise<unknown>)[] = [];
  const errors: string[] = [];
  const watch = (p: Page) => {
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(`${m.location().url}: ${m.text()}`);
    });
    p.on('pageerror', (err) => errors.push(err.message));
  };

  try {
    await test.step('Choose and test the fake school picture connection', async () => {
      await login(page, 'admin');
      // Anonymous /login deliberately gets a 401 from /api/auth/me. Watch the signed-in flow.
      watch(page);
      const { settings } = await ok<{ settings: AiConnectionSettings }>(page, 'GET', CONNECTIONS);
      const before = {
        pictureConnectionId: settings.pictureConnectionId, pictureModel: settings.pictureModel,
        defaultConnectionId: settings.defaultConnectionId, defaultModel: settings.defaultModel,
        pictureMonthlyLimit: settings.pictureMonthlyLimit, pictureDailyLimit: settings.pictureDailyLimit, pictureBuildLimit: settings.pictureBuildLimit,
      };
      const { id } = await ok<{ id: string }>(page, 'POST', CONNECTIONS, {
        name: 'Fake paper pictures', type: 'openaiCompatible', models: [MODEL],
        baseUrl: `${fakeUrl}/v1`, apiKey: FAKE_KEYS.compatible, localNetwork: true, kvkkConfirmed: true,
      });
      cleanup.push(() => ok(page, 'DELETE', `${CONNECTIONS}/${id}`));
      cleanup.push(() => ok(page, 'PUT', SETTINGS, before));
      await ok(page, 'PUT', SETTINGS, {
        defaultConnectionId: id, defaultModel: MODEL, pictureConnectionId: id, pictureModel: MODEL, pictureMonthlyLimit: LIMIT, pictureDailyLimit: LIMIT, pictureBuildLimit: LIMIT,
      });
      expect(await ok(page, 'POST', `${CONNECTIONS}/${id}/test-pictures`, { model: MODEL }))
        .toMatchObject({ ok: true, image: true, imageReference: true });
    });
    const shots = process.env.CC_THEME_BUILD_SHOTS;
    if (shots) await page.setViewportSize({ width: 1366, height: 768 });
    const setupCalls = maker.fake.requests.filter(isImage).length;
    expect(setupCalls).toBe(2);
    const { pictures: { monthImages: initialMonthUsed } } =
      await ok<{ pictures: { monthImages: number } }>(page, 'GET', CONNECTIONS);

    const build = await test.step('Start the theme in Admin → Themes', async () => {
      await page.goto('/admin/themes');
      await button(page, en['themeDesign.start']).click();
      await page.getByText(en['themeDesign.more'], { exact: true }).click();
      const packageInput = { ...example, key: KEY, name: { en: NAME, tr: 'Kâğıt Uçurtma Bahçesi' },
        description: { en: 'A quiet garden of paper kites.', tr: 'Kâğıt uçurtmalarla dolu sakin bir bahçe.' } };
      await page.locator('details[open] input[type="file"]').last().setInputFiles({
        name: 'kite-garden.theme.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(packageInput)),
      });
      const start = button(page, 'Start a new theme');
      const fields = {
        Mascot: 'a red fox with a golden scarf',
        Scene: 'a quiet garden with paper kites',
        'Drawing style': 'warm cut paper and gentle curves',
      };
      for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value);
      await expect(page.getByLabel('Theme key', { exact: true })).toHaveValue(KEY);
      const created = page.waitForResponse((r) => r.url().endsWith(BUILDS) && r.request().method() === 'POST');
      await start.click();
      const response = await created;
      expect(response.status()).toBe(200);
      const result: ThemeBuild = await response.json();
      cleanup.push(() => ok(page, 'DELETE', `${BUILDS}/${result.id}`));
      await expect(page.getByRole('heading', { name: NAME, exact: true })).toBeVisible();
      return result;
    });

    const path = `${BUILDS}/${build.id}`;
    const card = (name: string) => page.getByRole('article', { name, exact: true });
    const idle = card('Resting mascot');
    const corner = card('Frame corner');
    const ready = (item: Locator) => item.getByText('Ready to look at', { exact: true });
    const count = (n: number, total = BUILD_PICTURES.length - DERIVED_PICTURES.length) => page.getByText(`${n} of ${total} pictures ready`, { exact: true });
    const left = (used: number) => page.getByText(
      `Pictures left: ${build.left.today - used} today, ${build.left.month - used} this month, ${build.left.build - used} in this build.`, { exact: true });
    const confirm = page.getByRole('dialog', { name: 'Make these pictures?' });
    let confirmed = 0;
    const make = async (trigger: Locator, n: number) => {
      await trigger.click();
      await expect(confirm.getByText(new RegExp(`^This makes ${n} pictures?\\.`, 'u'))).toBeVisible();
      await button(confirm, 'Make').click();
      confirmed += n;
      await expect(confirm).toBeHidden();
    };

    await test.step('Reject a cut-off mascot in words, then make a whole resting mascot', async () => {
      await make(button(idle, 'Make: Resting mascot'), 1);
      await expect(idle.getByText(/ran off the edge, or the painted background.*This try counted\./u)).toBeVisible();
      await expect(page.getByText(/^1 picture couldn’t be made or used\./u)).toBeVisible();
      const review = page.getByRole('link', { name: 'Review: Resting mascot' });
      if (shots) {
        await review.scrollIntoViewIfNeeded();
        await page.screenshot({ path: join(shots, 'build-1366-en.png') });
      }
      await review.focus();
      await page.keyboard.press('Enter');
      await expect(idle.getByRole('heading')).toBeFocused();
      await expect(ready(idle)).toHaveCount(0);
      await expect(idle.getByRole('img', { name: 'Refused picture — not used in the theme' })).toBeVisible();
      await expect(count(0)).toBeVisible();
      await expect(left(1)).toBeVisible();
      await button(idle, 'Try again: Resting mascot').click();
      await expect(confirm.getByText(/^This makes 1 picture\./u)).toBeVisible();
      await confirm.locator('summary').and(confirm.getByText(en['themes.build.prompt'], { exact: true })).click();
      const quoted = await confirm.locator('pre').textContent();
      expect(quoted).toContain('much smaller this time');
      await button(confirm, 'Make').click();
      confirmed++;
      await expect(confirm).toBeHidden();
      await expect(ready(idle)).toBeVisible();
      expect(maker.calls[1]).toBe(quoted);
      await expect(count(1)).toBeVisible();
      await expect(left(2)).toBeVisible();
    });

    await test.step('Omit one picture, confirm the bulk request and retry while it runs', async () => {
      const omitted = card('Celebration illustration');
      const choice = omitted.getByRole('combobox', { name: 'What the theme uses: Celebration illustration' });
      await choice.selectOption({ label: 'No picture' });
      await expect(choice).toHaveValue('none');

      maker.hold();
      await make(button(page, 'Make all missing pictures'), BULK);
      await expect.poll(maker.inFlight).toBe(3);
      // Wait until the page has the running version of the build, not just the queued reply.
      await expect(page.getByRole('article').getByText('Being made', { exact: true })).toHaveCount(3);
      await expect(ready(idle)).toBeVisible();
      await make(button(idle, 'Try again: Resting mascot'), 1);
      await expect(idle.getByText('Waiting', { exact: true })).toBeVisible();
      expect(maker.inFlight()).toBe(3);
      maker.releaseBulk();
    });

    await test.step('Upload a replacement and verify the final counts', async () => {
      await expect(ready(corner)).toBeVisible({ timeout: 60_000 });
      await button(corner, 'Upload picture: Frame corner').click();
      const upload = page.getByRole('dialog', { name: 'Upload picture: Frame corner' });
      await upload.getByLabel('Choose a PNG, JPEG or WebP picture').setInputFiles({
        name: 'paper-kite.png', mimeType: 'image/png', buffer: art.uploaded,
      });
      await upload.getByRole('checkbox', { name: 'I confirm that the school may use this picture.' }).check();
      await button(upload, 'Upload picture').click();
      await expect(upload).toBeHidden();
      maker.releaseBar();

      await expect(ready(card('Empty counter piece'))).toBeVisible({ timeout: 60_000 });
      await expect(ready(card('Filled counter piece'))).toBeVisible({ timeout: 60_000 });
      await expect(count(BULK + 1, BULK + 1)).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText(/pictures waiting or being made$/u)).toHaveCount(0, { timeout: 60_000 });
      await expect(left(confirmed)).toBeVisible();
      const current = await ok<ThemeBuild>(page, 'GET', path);
      expect(current).toMatchObject({ working: 0, used: confirmed, ready: BULK + 1 });
      expect(current.pictures.filter((p) => p.id !== OMIT && p.state !== 'ready')).toEqual([]);
      expect(current.pictures.find((p) => p.id === OMIT)).toMatchObject({ state: 'empty', choice: 'none', attempts: 0 });
      expect(current.pictures.find((p) => p.id === 'frame.cornerAccent')).toMatchObject({ origin: 'uploaded', choice: 'own' });
      expect(current.pictures.find((p) => p.id === 'scene.strip')).toMatchObject({ origin: 'derived' });
      expect(maker.calls.filter((p) => p.includes(atRest))).toHaveLength(3);
      expect(maker.calls.some((p) => p.includes(omittedPrompt))).toBe(false);
      expect(maker.calls).toHaveLength(confirmed);
      expect(maker.peak()).toBe(3);
      const paid = maker.fake.requests.filter(isImage);
      expect(paid).toHaveLength(setupCalls + confirmed);
      for (const request of paid) {
        expect(field(request, 'model')).toBe(MODEL);
        expect(field(request, 'background')).toBe('');
        expect(field(request, 'quality')).toBe('');
      }
      expect(await ok(page, 'GET', CONNECTIONS)).toMatchObject({ pictures: { monthImages: initialMonthUsed + confirmed } });
    });

    const hashes = await test.step('Save a private draft, preview, attest and publish it in the catalogue', async () => {
      const saved = page.waitForResponse((r) => r.url().endsWith(`${path}/save`) && r.request().method() === 'POST');
      await button(page, 'Save as draft').click();
      const result = await saved;
      expect(result.status()).toBe(200);
      const body = await result.json();
      if (body.theme) cleanup.push(() => ok(page, 'DELETE', THEME, { confirm: KEY }));
      expect(body.report.errors).toEqual([]);
      expect(body.theme).toMatchObject({ key: KEY, status: 'draft', revision: 1 });
      const preview = page.getByTestId('theme-package-preview');
      await expect(preview.getByText('Unpublished revision 1', { exact: true })).toBeVisible();
      const publish = button(preview, 'Publish revision 1');
      await expect(publish).toBeDisabled();
      const { package: { assetHashes } } =
        await ok<{ package: { assetHashes: Record<string, string> } }>(page, 'GET', THEME);
      expect(Object.keys(assetHashes).sort()).toEqual(BUILD_PICTURES.filter((slot) => slot !== OMIT).sort());
      const sceneSha = assetHashes['scene.back'];
      const sample = preview.getByTestId('theme-sample-classroom');
      await button(preview, 'Calm').click();
      await expect(sample.locator('.cc-scene__picture')).toHaveCount(0);
      await button(preview, 'Balanced').click();
      await expectLoaded(sample.locator('.cc-scene__picture'), `${THEME}/revisions/1/pictures/${sceneSha}.webp`);
      await button(preview, 'Full').click();
      await expect(button(preview, 'Full')).toHaveAttribute('aria-pressed', 'true');
      await expect(button(preview, 'Full')).toHaveClass(/cc-btn--primary/u);
      await expect(sample.locator('.cc-mascot')).toHaveCount(0);
      if (shots) {
        await sample.scrollIntoViewIfNeeded();
        await page.screenshot({ path: join(shots, 'preview-1366-en.png') });
        const student = preview.getByTestId('theme-sample-student');
        await student.scrollIntoViewIfNeeded();
        const strip = student.getByTestId('student-strip');
        await expectLoaded(strip.locator('.cc-student-strip__scene'), `${THEME}/revisions/1/pictures/${assetHashes['scene.strip']}.webp`);
        await strip.screenshot({ path: join(shots, 'student-strip-kites-en.png') });
      }
      // The miniature board can be too narrow for ten pieces; the review gallery shows the originals.
      const counter = preview.locator('figure').filter({ has: page.getByText('counter.empty', { exact: true }) }).locator('img');
      await counter.scrollIntoViewIfNeeded();
      await expectLoaded(counter, `${THEME}/revisions/1/pictures/${assetHashes['counter.empty']}.webp`);
      expect((await page.request.get(`/theme-assets/${KEY}/${sceneSha}.webp`)).status()).toBe(404);
      await preview.getByRole('checkbox', { name: /^I reviewed every picture at all levels\./u }).check();
      await publish.click();
      await expect(preview.getByText('Published revision 1', { exact: true })).toBeVisible();
      return assetHashes;
    });
    const asset = (slot: string) => `/theme-assets/${KEY}/${hashes[slot]}.webp`;

    await test.step('Draw the published theme on a classroom display', async () => {
      const classroom = await browser.newContext({ baseURL, viewport: { width: 1920, height: 1080 }, hasTouch: true, reducedMotion: 'reduce' });
      cleanup.push(() => classroom.close());
      const display = await classroom.newPage();
      await login(display, 'english');
      watch(display);
      const { id: teacherId, hasPin } = await ok<{ id: string; hasPin: boolean }>(display, 'GET', '/api/auth/me');
      if (!hasPin) {
        cleanup.push(() => ok(page, 'POST', `/api/admin/users/${teacherId}/clear-pin`, {}));
        await ensurePin(display);
      }
      type Context = {
        id: string; classId: string; className: string; subjectName: { en: string };
        theme: string; simpleLook: boolean; quoteEnabled: boolean;
      };
      const { contexts } = await ok<{ contexts: Context[] }>(display, 'GET', '/api/teacher/contexts');
      const context = contexts.find((c) => c.className === '3-A' && c.subjectName.en === 'English');
      expect(context).toBeDefined();
      const { id: contextId, classId, theme, simpleLook, quoteEnabled } = context!;
      const classPath = `/api/admin/classes/${classId}`;
      cleanup.push(() => ok(page, 'PATCH', classPath, { theme, simpleLook, quoteEnabled }));
      // Full art needs Simple look off. Leave a stable gap for the band, independent of the daily quote.
      await ok(page, 'PATCH', classPath, { theme: KEY, simpleLook: false, quoteEnabled: false });

      const command = async (type: string, payload: object) => {
        const { results } = await ok<{ results: { ok: boolean; result: { lessonId: string } }[] }>(display, 'POST', '/api/commands', {
          commands: [{ opId: randomUUID(), type, contextId, payload }],
        });
        expect(results[0]).toMatchObject({ ok: true });
        return results[0]!.result;
      };
      const { lessons } = await ok<{ lessons: { contextId: string }[] }>(display, 'GET', '/api/classroom/lessons/active');
      if (!lessons.some((l) => l.contextId === contextId)) {
        const { lessonId } = await command('lesson.start', { contextId, othersPresent: true, attendance: [] });
        cleanup.push(() => command('lesson.cancel', { contextId, lessonId }));
      }
      await display.goto('/classroom');
      await display.getByRole('button', { name: /^3-A · English/u }).click();
      await expect(display.getByTestId('lesson-dashboard')).toBeVisible();
      await expect(display.locator('html')).toHaveAttribute('data-theme', KEY);
      await expectLoaded(display.getByTestId('theme-scene').locator('.cc-scene__picture'), asset('scene.back'));
      const band = display.getByTestId('top-band');
      await expect(band).toBeVisible();
      const bandSrc = asset('topBand');
      await expect(band).toHaveCSS('background-image', `url("${new URL(bandSrc, display.url())}")`);
      await band.evaluate(async (_el, src) => {
        const picture = new Image();
        picture.src = src;
        await picture.decode();
      }, bandSrc);

      const emptySrc = asset('counter.empty');
      const empty = display.locator(`img.cc-counterbar__piece[src="${emptySrc}"]`).first();
      await expectLoaded(empty, emptySrc);
      const pixels = await empty.evaluate((img: HTMLImageElement) => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        const x = Math.floor(canvas.width / 2), y = Math.floor(canvas.height / 2);
        const alpha = (row: number) => ctx.getImageData(x, row, 1, 1).data[3];
        return { hole: alpha(y), rim: alpha(Math.round(y * 0.28)), outside: alpha(0) };
      });
      expect(pixels).toEqual({ hole: 0, rim: 255, outside: 0 });

      const secret = await openDock(display, 'secret');
      await expectLoaded(secret.locator('img.cc-mascot[data-pose="idle"]'), asset('mascot.idle'));
    });
    if (shots) await test.step('Capture the student preview strip with two more scenes', async () => {
      const samples = [
        ['dunes', '<rect width="1200" height="600" fill="#ecd4ac"/><path d="M0 490 Q330 285 690 510 Q860 410 1200 470 V600 H0Z" fill="#b57848"/>'],
        ['lake', '<rect width="1200" height="600" fill="#bedcec"/><path d="M0 540 L300 370 570 520 890 340 1200 515 V600 H0Z" fill="#537e83"/><rect y="535" width="1200" height="65" fill="#79b3bc"/>'],
      ] as const;
      await page.goto(themeBuildPath(build.id));
      for (const [scene, drawing] of samples) {
        const sceneCard = card('Board scene');
        await button(sceneCard, 'Upload picture: Board scene').click();
        const dialog = page.getByRole('dialog', { name: 'Upload picture: Board scene' });
        await dialog.getByLabel('Choose a PNG, JPEG or WebP picture').setInputFiles({
          name: `${scene}.png`, mimeType: 'image/png', buffer: await svg(1200, 600, drawing),
        });
        await dialog.getByRole('checkbox', { name: 'I confirm that the school may use this picture.' }).check();
        const uploaded = page.waitForResponse((response) => response.url().includes(`${path}/pictures/scene.back/upload`) &&
          response.request().method() === 'POST');
        await button(dialog, 'Upload picture').click();
        const response = await uploaded;
        expect(response.status()).toBe(200);
        await expect(dialog).toBeHidden();
        const result: ThemeBuild = await response.json();
        const sha = result.pictures.find((p) => p.id === 'scene.strip')?.sha;
        expect(sha).toEqual(expect.any(String));
        const preview = page.locator('#theme-build-preview');
        await button(preview, 'Full').click();
        const strip = preview.getByTestId('student-strip');
        await expectLoaded(strip.locator('.cc-student-strip__scene'), `${path}/pictures/scene.strip/${sha}.webp`);
        await strip.screenshot({ path: join(shots, `student-strip-${scene}-en.png`) });
      }
    });
    expect(errors).toEqual([]);
  } finally {
    maker.releaseBulk();
    maker.releaseBar();
    const failures: unknown[] = [];
    for (const undo of cleanup.reverse()) {
      try { await undo(); } catch (error) { failures.push(error); }
    }
    await maker.fake.close();
    expect(failures, 'restore the shared Playwright server').toEqual([]);
  }
});


for (const locale of ['en', 'tr'] as const) {
  test('T1/T3: teacher design, two picture confirmations and administrator review (' + locale + ') @mobile', async ({ page, browser, baseURL }, info) => {
    test.setTimeout(180_000);
    const words = { ...(locale === 'en' ? en : tr), ...assistant[locale], ...theming[locale] };
    const width = info.project.name === 'mobile' ? 375 : 1366;
    const dir = process.env.CC_THEME_DESIGN_SHOTS;
    if (dir) mkdirSync(dir, { recursive: true });
    const shot = async (target: Page, state: string) => {
      expect(await target.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      if (dir) await target.screenshot({ path: join(dir, locale + '-' + width + '-' + state + '.png'), scale: 'css', fullPage: true });
    };
    await page.setViewportSize({ width, height: 880 });
    await login(page, 'admin');
    const teacher = await browser.newContext({ baseURL, viewport: { width, height: 880 }, reducedMotion: 'reduce' });
    const t = await teacher.newPage();
    await login(t, locale === 'en' ? 'english' : 'classroom3a');
    const adminMe = await ok<{ locale: string }>(page, 'GET', '/api/auth/me');
    const teacherMe = await ok<{ locale: string; displayName: string }>(t, 'GET', '/api/auth/me');
    const art = await pictures();
    const maker = fakeMaker(art, false);
    const draw = maker.fake.override;
    const gate = Promise.withResolvers<void>();
    const label = { en: width === 375 ? locale === 'en' ? 'Strawberry Milk' : 'Deepsea' : locale === 'en' ? 'Football' : 'Arena', tr: 'Bakır Rüzgâr Bahçesi' };
    // The format example mentions Derin Deniz, which matches a demo teacher's given name.
    const formReply = { package: { ...example, name: label, description: {
      en: 'A quiet garden with paper windmills.', tr: 'Kâğıt yel değirmenleriyle dolu sakin bir bahçe.',
    } },
      texts: { mascot: 'a fox in a copper scarf', scene: 'a garden with paper windmills', style: 'soft inks and clear outlines' },
      mascot: { en: 'A fox wears a copper scarf.', tr: 'Bir tilkinin bakır renkli atkısı var.' },
      adaptation: locale === 'en' ? { en: 'This is an original garden adventure.', tr: 'Bu, bahçede geçen özgün bir macera.' } : null };
    const adaptationText = formReply.adaptation?.[locale] ?? words['themeDesign.originalIdeas'];
    maker.fake.override = (r, res) => {
      if (r.path.endsWith('/chat/completions')) {
        void gate.promise.then(() => {
          if (res.destroyed) return;
          res.writeHead(200, { 'content-type': 'text/event-stream' });
          res.end([
            { choices: [{ index: 0, delta: { content: JSON.stringify(formReply) }, finish_reason: null }] },
            { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
            { choices: [], usage: { prompt_tokens: 8000, completion_tokens: 10000 } },
          ].map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join('') + 'data: [DONE]\n\n');
        });
        return true;
      }
      return draw?.(r, res) ?? false;
    };
    const address = await maker.fake.start();
    const before = (await ok<{ settings: AiConnectionSettings }>(page, 'GET', CONNECTIONS)).settings;
    let modelId: string | undefined;
    let workId: string | undefined;
    const themeKey = label.en.toLowerCase().replace(/ /gu, '-') + '-2';
    const themePath = '/api/admin/themes/' + themeKey;
    try {
      await ok(page, 'PATCH', '/api/auth/preferences', { locale });
      await ok(t, 'PATCH', '/api/auth/preferences', { locale });
      await ok(page, 'PUT', SETTINGS, { teacherPicturesAllowed: false });
      await t.goto('/teacher');
      await expect(t.getByTestId('menu-today')).toBeVisible();
      await expect(t.getByTestId('menu-today').getByRole('link', { name: words['themeDesign.title'] })).toHaveCount(0);
      await t.goto('/teacher/themes');
      await expect(t.getByText(words['themeDesign.closed.teacherPicturesOff'])).toBeVisible();
      await shot(t, 'teacher-switch-off');
      modelId = (await ok<{ id: string }>(page, 'POST', CONNECTIONS, {
        name: 'Fictional garden workshop', type: 'openaiCompatible', models: [MODEL], baseUrl: address + '/v1',
        apiKey: FAKE_KEYS.compatible, localNetwork: true, kvkkConfirmed: true,
      })).id;
      await ok(page, 'PUT', SETTINGS, {
        teacherPicturesAllowed: true, defaultConnectionId: null, pictureConnectionId: modelId, pictureModel: MODEL,
        pictureDailyLimit: LIMIT, pictureMonthlyLimit: LIMIT, pictureBuildLimit: LIMIT,
      });
      await ok(page, 'POST', CONNECTIONS + '/' + modelId + '/test-pictures', { model: MODEL });
      const adminDesign = '/api/admin/theme-builds/design';
      const openAdminDesign = async () => {
        const availability = await ok<{ latestId: string | null }>(page, 'GET', adminDesign);
        await page.goto('/admin/themes?design=1');
        // The same administrator account is used by all four cases; start a fresh design.
        if (availability.latestId) await button(page, words['themeDesign.tryDifferent']).press('Enter');
      };
      await openAdminDesign();
      await expect(page.getByRole('link', { name: words['themeDesign.connections'] })).toBeVisible();
      await shot(page, 'admin-no-chat');
      await t.goto('/teacher/themes?design=1');
      await expect(t.getByText(words['themeDesign.closed.noChat'])).toBeVisible();
      await expect(t.getByRole('link', { name: words['themeDesign.connections'] })).toHaveCount(0);
      await shot(t, 'teacher-no-chat');
      await ok(page, 'PUT', SETTINGS, { defaultConnectionId: modelId, defaultModel: MODEL });
      await openAdminDesign();
      await expect(page.getByRole('textbox', { name: words['themeDesign.description'] })).toBeVisible();
      await shot(page, 'admin-description');
      const moreLabel = page.getByText(words['themeDesign.more'], { exact: true });
      const fileDisclosure = page.getByTestId('theme-design').locator('details').filter({ has: moreLabel });
      const moreOptions = fileDisclosure.locator('summary');
      await moreOptions.press('Enter');
      await expect(fileDisclosure).toHaveAttribute('open', '');
      const fileOptions = fileDisclosure.locator('summary + div');
      expect(await fileOptions.evaluate((el) => parseFloat(getComputedStyle(el).marginBlockStart))).toBeGreaterThan(0);
      await shot(page, 'admin-more-options');
      await moreOptions.press('Enter');
      await t.reload();
      const description = t.getByRole('textbox', { name: words['themeDesign.description'] });
      const idea = locale === 'en' ? 'A quiet garden full of paper windmills' : 'Kâğıt yel değirmenleriyle dolu sakin bir bahçe';
      await expect(t.getByRole('heading', { level: 2, name: words['assistantChat.flow.stepDesign'] })).toBeFocused();
      await t.keyboard.press('Tab');
      await expect(description).toBeFocused();
      await t.keyboard.insertText(idea);
      await shot(t, 'teacher-description');
      expect((await new AxeBuilder({ page: t }).include('[data-testid="theme-design"]').analyze()).violations).toEqual([]);
      await button(t, words['themeDesign.design']).press('Enter');
      await expect(t.getByText(words['themeDesign.working'])).toBeVisible();
      await shot(t, 'teacher-designing');
      gate.resolve();
      await expect(t.getByText(adaptationText)).toBeVisible();
      const designPreview = t.getByTestId('theme-design');
      await expect(designPreview.getByRole('group', { name: words['themeDesign.sampleBeforePictures'] })).toBeVisible();
      await expect(designPreview.getByText(words['themeDesign.needsPictures'].replace('{count}', '24'))).toBeVisible();
      for (const cue of ['lessonStart', 'lessonEnd', 'timeUp'] as const) await expect(button(designPreview, words[`sound.${cue}`])).toBeVisible();
      expect((await new AxeBuilder({ page: t }).include('[data-testid="theme-design"]').analyze()).violations).toEqual([]);
      await shot(t, 'teacher-design-ready');
      await page.getByRole('textbox', { name: words['themeDesign.description'] }).fill(idea);
      await button(page, words['themeDesign.design']).press('Enter');
      const adminPreview = page.getByTestId('theme-design');
      await expect(adminPreview.getByRole('group', { name: words['themeDesign.sampleBeforePictures'] })).toBeVisible();
      await shot(page, 'admin-design-ready');
      await ok(page, 'PUT', SETTINGS, { defaultConnectionId: null });
      const withoutChat = await teacher.newPage();
      try {
        // Opening a new tab exercises recovery from the saved result without losing the original tab's words.
        await withoutChat.goto('/teacher/themes?design=1');
        expect(await ok(withoutChat, 'GET', '/api/teacher/theme-builds/design')).toMatchObject({ open: false, reason: 'noChat' });
        await expect(withoutChat.getByText(adaptationText)).toBeVisible();
        await expect(button(withoutChat, words['themeDesign.buyMascot'])).toBeEnabled();
        await shot(withoutChat, 'teacher-design-ready-without-chat');
        await ok(page, 'PUT', SETTINGS, { pictureDailyLimit: 20 });
        await withoutChat.reload();
        await expect(withoutChat.getByText(words['themeDesign.blocked.todayLimit'])).toBeVisible();
        await expect(button(withoutChat, words['themeDesign.buyMascot'])).toBeDisabled();
        await shot(withoutChat, 'teacher-daily-limit-too-low');
        await ok(page, 'PUT', SETTINGS, { pictureDailyLimit: LIMIT, pictureBuildLimit: 24 });
      } finally {
        await withoutChat.close();
      }
      await ok(page, 'PUT', SETTINGS, { defaultConnectionId: modelId, defaultModel: MODEL });
      expect(maker.calls).toHaveLength(0);
      maker.hold();
      await button(t, words['themeDesign.buyMascot']).press('Enter');
      await expect(t).toHaveURL(/build=/u);
      workId = new URL(t.url()).searchParams.get('build')!;
      const steps = t.getByTestId('theme-picture-steps');
      await expect(steps.getByText(words['themeDesign.pictureWork'])).toBeVisible();
      // One picture is already with the fake provider. Nothing is waiting to be stopped.
      await expect.poll(maker.inFlight).toBe(1);
      await expect(button(steps, words['themeDesign.stop'])).toHaveCount(0);
      await shot(t, 'teacher-making-mascot');
      await t.route('**/api/teacher/theme-builds/' + workId, (route) => route.fulfill({ status: 503, json: {} }), { times: 1 });
      const retryRead = button(t, words['themeDesign.tryAgain']);
      await expect(retryRead).toBeVisible();
      await expect(steps.getByText(words['themeDesign.pictureWork'])).toBeVisible();
      await expect(button(t, words['common.back'])).toBeVisible();
      await shot(t, 'teacher-offline-with-pictures-running');
      await retryRead.press('Enter');
      await expect(retryRead).toBeHidden();
      maker.releaseBulk();
      await expect(steps.getByRole('img')).toBeVisible({ timeout: 25_000 });
      await expect(button(steps, words['themeDesign.retryMascot'])).toBeDisabled();
      const remakeReason = steps.getByText(words['themeDesign.remakeNeedsRoom'], { exact: false });
      await expect(remakeReason).toBeVisible();
      if (t.viewportSize()?.width === 1366) {
        const remake = await button(steps, words['themeDesign.retryMascot']).boundingBox();
        const reason = await remakeReason.boundingBox();
        expect(remake!.width).toBeLessThan(reason!.width);
      }
      await expect(t.locator('summary').filter({ hasText: words['themeDesign.editPictures'] })).toBeVisible();
      await shot(t, 'teacher-mascot-and-other-quote');
      expect(maker.calls).toHaveLength(1);
      const rest = BUILD_PICTURES.length - DERIVED_PICTURES.length - 1;
      const buyOther = button(t, words['themeDesign.buyOther'].replace('{count}', String(rest)));
      await expect(steps.getByText(words['themeDesign.teacherAutoSend'])).toBeVisible();
      const extra = t.locator('summary').filter({ hasText: words['themeDesign.editPictures'] });
      await extra.press('Enter');
      const extraWords = t.getByRole('textbox', { name: words['themeDesign.pictureNote'] });
      await expect(extraWords).toHaveAccessibleDescription(words['themeDesign.noNames']);
      await extraWords.fill('a copper scarf');
      await expect(buyOther).toBeDisabled();
      await expect(steps.getByText(words['themeDesign.saveWordsFirst'])).toBeVisible();
      await shot(t, 'teacher-unsaved-words');
      await button(t, words['themeDesign.discardWords']).press('Enter');
      await expect(extraWords).toHaveValue('');
      await extra.press('Enter');
      const request = steps.locator('summary').and(steps.getByText(words['themes.build.prompt'], { exact: true }));
      await request.press('Enter');
      const quoted = await request.locator('..').locator('pre').allTextContents();
      expect(quoted).toHaveLength(rest);
      await request.press('Enter');
      await buyOther.press('Enter');
      await expect(steps.getByText(words['themeDesign.pictureWork'])).toBeVisible();
      await expect(steps.getByText(words['themeDesign.teacherAutoSend'])).toBeVisible();
      await shot(t, 'teacher-making-other-pictures');
      const reopen = button(t, words['themes.build.open'].replace('{name}', label[locale]));
      await button(t, words['common.back']).press('Enter');
      await expect(reopen).toBeVisible();
      maker.releaseBar();
      const listing = () => ok<{ builds: Array<{ id: string; readyToSend?: boolean }> }>(t, 'GET', '/api/teacher/theme-builds');
      await expect.poll(async () => (await listing()).builds.find((b) => b.id === workId)?.readyToSend, { timeout: 70_000 }).toBe(true);
      expect((await api(page, 'GET', themePath)).status).toBe(404);
      await expect(t.getByText(words['themeDesign.readyToSend'])).toBeVisible({ timeout: 12_000 });
      await expect(t.getByText(words['themeDesign.retention'])).toBeVisible();
      await shot(t, 'teacher-ready-to-send');
      await reopen.press('Enter');
      await expect(steps.getByText(words['themeDesign.state.waiting'], { exact: true })).toBeVisible({ timeout: 70_000 });
      expect(maker.calls).toHaveLength(rest + 1);
      expect(maker.calls.slice(1).sort()).toEqual(quoted.sort());
      await shot(t, 'teacher-waiting');
      const gallery = t.locator('summary').filter({ hasText: words['themeDesign.finishedPictures'] });
      await expect(steps.locator('figure')).toHaveCount(0);
      await gallery.press('Enter');
      await expect(steps.locator('figcaption').filter({ hasText: words['themes.build.picture.pattern'] })).toBeVisible();
      await expect(steps.locator('figure')).toHaveCount(BUILD_PICTURES.length);
      await shot(t, 'teacher-finished-pictures');
      await button(t, words['common.back']).press('Enter');
      await expect(reopen).toBeVisible();
      await page.goto('/admin/themes?draft=' + themeKey);
      const preview = page.getByTestId('theme-package-preview');
      await expect(preview.getByText(words['themeDesign.used'].replace('{count}', String(rest + 1)), { exact: true })).toBeVisible();
      await expect(preview.getByText(words['themes.proposedBy'].replace('{name}', teacherMe.displayName), { exact: true })).toBeVisible();
      await shot(page, 'admin-review');
      await button(preview, words['themeDesign.sendBack']).press('Enter');
      const note = locale === 'en' ? 'Please leave the pattern out.\nThanks! 👩‍🏫' : 'Lütfen deseni kullanmayın.\nTeşekkürler! 👩‍🏫';
      const dialog = page.getByRole('dialog', { name: words['themeDesign.sendBack'] });
      await expect(dialog.getByText(words['themeDesign.returnNoteHint'])).toBeVisible();
      await dialog.getByRole('textbox', { name: words['themeDesign.returnNote'] }).fill(note);
      await shot(page, 'admin-send-back');
      expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);
      await button(dialog, words['themeDesign.sendBack']).press('Enter');
      await expect(dialog).toBeHidden();
      const catalogue = page.getByRole('region', { name: words['themes.imported.heading'] });
      await expect(catalogue.getByText(words['themeDesign.state.returned'], { exact: true })).toBeVisible();
      await expect(button(catalogue, words['themes.build.changeSaved'])).toHaveCount(0);
      await expect(button(catalogue, words['themes.action.enable'])).toHaveCount(0);
      await expect(catalogue.getByText(words['themeDesign.teacherOwnedWaiting'].replace('{name}', teacherMe.displayName))).toHaveCount(0);
      await shot(page, 'admin-returned');
      await page.goto(themeBuildPath(workId));
      await expect(page.getByRole('heading', { name: label[locale], exact: true })).toBeVisible();
      await expect(page.getByText(words['themeDesign.teacherOwned'].replace('{name}', teacherMe.displayName))).toBeVisible();
      await expect(page.getByRole('status').filter({ hasText: words['themeDesign.state.returned'] })).toBeVisible();
      await expect(button(page, words['themes.import.saveDraft'])).toHaveCount(0);
      await shot(page, 'admin-teacher-theme-read-only');
      await reopen.press('Enter');
      await expect(t.getByText(note.split('\n')[0]!, { exact: false })).toHaveCSS('white-space', 'pre-line');
      await shot(t, 'teacher-returned');
      expect((await new AxeBuilder({ page: t }).include('main').analyze()).violations).toEqual([]);
      await button(t, words['themeDesign.tryDifferent']).press('Enter');
      await expect(description).toHaveValue(idea);
      await shot(t, 'teacher-redesign');
      await t.reload();
      await expect(description).toHaveValue('');
      await button(t, words['common.cancel']).press('Enter');
      await reopen.press('Enter');
      await t.locator('summary').filter({ hasText: words['themeDesign.editPictures'] }).press('Enter');
      const choicePicker = t.getByRole('combobox', { name: words['themeDesign.editPictures'], exact: true });
      const leaveOut = button(t, words['themeDesign.noPicture']);
      const savedChoice = t.getByText(words['common.saved'], { exact: true });
      for (const slot of ['pattern', 'mascot.sleepy']) {
        // The saved notice arrives before the refresh releases the picture editor.
        await expect(leaveOut).toBeEnabled();
        await choicePicker.selectOption(slot);
        await expect(choicePicker).toHaveValue(slot);
        await expect(savedChoice).toBeHidden();
        await leaveOut.press('Enter');
        await expect(savedChoice).toBeVisible();
      }
      await gallery.press('Enter');
      await expect(steps.getByText(words['themes.issue.BUILD_REUSE_IDLE_MASCOT'])).toBeVisible();
      const sleepy = steps.locator('figure').filter({ hasText: words['themes.build.picture.mascot.sleepy'] });
      await expect(sleepy.locator('img')).toHaveAttribute('src', /\/pictures\/mascot\.idle\//u);
      await shot(t, 'teacher-change-pictures');
      await button(t, words['themeDesign.send']).press('Enter');
      await expect(steps.getByText(words['themeDesign.state.waiting'], { exact: true })).toBeVisible();
      await page.goto('/admin/themes?draft=' + themeKey);
      await preview.getByRole('checkbox', { name: words['themes.bundle.review'] }).check();
      await button(preview, words['themes.bundle.publish'].replace('{revision}', '2')).press('Enter');
      await expect(preview.getByText(words['themes.bundle.labelPublished'].replace('{revision}', '2'), { exact: true })).toBeVisible();
      await shot(page, 'admin-published');
      const { package: published } = await ok<{ package: { assetHashes: Record<string, string> } }>(page, 'GET', themePath);
      expect(published.assetHashes['mascot.sleepy']).toBe(published.assetHashes['mascot.idle']);
      await t.reload();
      await expect(steps.getByText(words['themeDesign.state.published'], { exact: true })).toBeVisible();
      await shot(t, 'teacher-published');
      await ok(page, 'DELETE', themePath, { confirm: themeKey });
      await t.reload();
      await expect(steps.getByText(words['themeDesign.state.superseded'])).toBeVisible();
      await expect(button(steps, words['themeDesign.send'])).toBeVisible();
      expect((await api(page, 'GET', themePath)).status).toBe(404);
      await shot(t, 'teacher-no-longer-in-use');
      await button(steps, words['themeDesign.send']).press('Enter');
      await expect(steps.getByText(words['themeDesign.state.waiting'], { exact: true })).toBeVisible();
      await ok(page, 'DELETE', themePath, { confirm: themeKey });
      await t.reload();
      await expect(steps.getByText(words['themeDesign.state.declined'])).toBeVisible();
      await expect(button(steps, words['themeDesign.send'])).toBeVisible();
      await shot(t, 'teacher-not-approved');
      expect(maker.calls).toHaveLength(rest + 1);
    } finally {
      gate.resolve();
      maker.releaseBulk();
      maker.releaseBar();
      try {
        await api(page, 'DELETE', themePath, { confirm: themeKey });
        if (workId) await api(page, 'DELETE', BUILDS + '/' + workId);
        await ok(page, 'PUT', SETTINGS, before);
        if (modelId) await api(page, 'DELETE', CONNECTIONS + '/' + modelId);
        await ok(page, 'PATCH', '/api/auth/preferences', { locale: adminMe.locale });
        await ok(t, 'PATCH', '/api/auth/preferences', { locale: teacherMe.locale });
      } finally {
        await teacher.close();
        await maker.fake.close();
      }
    }
  });
}
