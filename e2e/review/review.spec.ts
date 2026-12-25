/**
 * Theme review tool (S56a, D-323; run with `npm run theme:review`, never in the e2e suite): for each
 * screen of `screens.ts` it opens the fictional demo class 3-A in the screen's theme at the screen's
 * level, with the class counter at the mockup's value, takes the actual screenshot and writes a sheet
 * "mockup | actual" at the same size into `CC_REVIEW_DIR` (outside the repository; refused inside it).
 *
 * How the theme is shown before its art is committed: a review fixture (`fixtures.ts`) patches a
 * definition (outline, level, pictures, colours) and a level is forced. Both travel on the signed-in
 * account's boot response (`GET /api/auth/me`; for the phone screens the student page's, S56d), which this spec rewrites with `page.route`; the client
 * honours them only because the test server says `testHooks: true` (NODE_ENV=test). Pictures under
 * `/__review-art/` are served here from `CC_MOCKUP_DIR`. A theme key that is not registered yet (before
 * S56g) is shown on the Explorer key with the fixture's values.
 *
 * The server runs with the demo history at the round 4 mockups' clock (03:49 in Istanbul) with fixed
 * ids (playwright.review.config.ts), and every lesson starts with the whole class present, so the
 * routine, the labels and the attendance line are the mockups' content, and so is the clock on the
 * sheets whose mockup is a round 4 shot (`shots4/`); the server's test clock is pinned again before each
 * screen and the browser runs at the same fixed moment. Known differences are named in the sheet's
 * second caption line (`knownDifferences` in screens.ts): the star totals and counts on the cards and the
 * quote of the day (chosen from the class id), which the tool cannot reproduce (the spike's database is
 * gone and its seed was never recorded), and the clock and date where the mockup is not a round 4 shot
 * (the Explorer `shots2/` boards read 03:07). They are content, not layout: the "same place" checks of
 * S56b–d compare boxes, not these numbers and words.
 *
 * Screen kinds whose engine is not built yet (`needs`) are skipped with the stage named. A sheet shot on
 * a host key (a theme not registered, or a hidden skeleton in the picker) says so in its caption: the picker card then
 * reads "Explorer". Fictional data only; the class theme is put back at the end.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { themeOf } from '../../src/client/themes/registry.ts';
import { FONT_PRESETS, presetName, SHADOW_PRESETS } from '../../src/shared/themePackage/presets.ts';
import { SLOTS } from '../../src/shared/themePackage/slots.ts';
import { DEFAULT_THEME, drawnKey, isSelectableTheme, THEME_KEYS } from '../../src/shared/themes.ts';
import { api, celebrateOn, drawSkeleton, ensurePin, login, putClassTheme, studentLinkUrl, withVoices } from '../helpers.ts';
import { FIXTURES, PHONE_FIXTURES, type ReviewPatchJson } from './fixtures.ts';
import { knownDifferences, SCREENS, SHOT_KINDS, type ReviewScreen } from './screens.ts';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const MOCKUPS = path.resolve(process.env.CC_MOCKUP_DIR ?? path.join(os.homedir(), 'Documents', 'class-compass-art', 'theme-spike'));
const REPO_MASCOTS = path.join(REPO, 'src', 'client', 'themes', 'mascots');
const FIXED_NOW = Date.parse(process.env.E2E_FIXED_NOW ?? '');
const CLOCK_FILE = path.join(os.tmpdir(), `cc-e2e-clock-${process.env.E2E_PORT}`);

/** The server's test clock back at the fixed moment (it moves on with real time between screens). */
function pinServerClock() {
  if (Number.isFinite(FIXED_NOW)) fs.writeFileSync(CLOCK_FILE, String(FIXED_NOW - Date.now()));
}

/** The sheet folder: required, and never inside the repository (sheets are never committed). */
function reviewDir(): string {
  const dir = process.env.CC_REVIEW_DIR;
  if (!dir) throw new Error('Set CC_REVIEW_DIR to a folder outside the repository (sheets are never committed).');
  const abs = path.resolve(dir);
  const rel = path.relative(REPO, abs);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error(`CC_REVIEW_DIR ${abs} is inside the repository; choose a folder outside it.`);
  fs.mkdirSync(abs, { recursive: true });
  return abs;
}

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };

/** The key the class shows: the theme itself once registered (a hidden skeleton through `drawSkeleton`, S56g), else Explorer carrying the fixture. */
const hostKey = (theme: string) => ((THEME_KEYS as readonly string[]).includes(theme) ? theme : 'explorer');

/**
 * A finished picture theme (its folder has `pictures.ts`, from S57) is shot as it is committed: a fixture over it
 * would show the fixture's values instead of the theme's.
 */
const isFinished = (theme: string) => fs.existsSync(path.join(REPO, 'src', 'client', 'themes', theme, 'pictures.ts'));

/** A theme's own picture under the review address (`_own-<key>/<file>`), served from its folder by `artFile`. */
const OWN_ART = /^_own-([a-z-]+)$/u;
const ownUrl = (key: string, url: string) => `/__review-art/_own-${key}/${path.basename(url)}`;
/**
 * A finished theme's committed definition as a patch, for a screen that shows it on another key (the empty state:
 * a classroom without a class shows the default theme). The patch takes no translucent colours and no long decimals.
 */
function ownPatch(key: string): ReviewPatchJson {
  const def = themeOf(key);
  const px = (v: string) => (v.endsWith('rem') ? `${Math.round(Number.parseFloat(v) * 1600) / 100}px` : v);
  const { shape, typography } = def;
  return {
    level: def.level,
    outline: def.outline,
    pictures: Object.fromEntries(Object.entries((def.pictures ?? {}) as Record<string, string | readonly string[]>).map(([slot, v]) => [slot, typeof v === 'string' ? ownUrl(key, v) : v.map((u) => ownUrl(key, u))])),
    colors: Object.fromEntries(Object.entries(def.colors).filter(([, v]) => /^#[0-9a-f]{6}$/iu.test(v))),
    shape: {
      radius: px(shape.radius),
      radiusSm: px(shape.radiusSm),
      ...(shape.radiusButton ? { radiusButton: px(shape.radiusButton) } : {}),
      ...(shape.radiusStudent ? { radiusStudent: px(shape.radiusStudent) } : {}),
      shadow: presetName(SHADOW_PRESETS, shape.shadow),
      shadowRaised: presetName(SHADOW_PRESETS, shape.shadowRaised),
    },
    typography: { body: presetName(FONT_PRESETS, typography.body), display: presetName(FONT_PRESETS, typography.display), weightHeading: typography.weightHeading, weightDisplay: typography.weightDisplay },
    patternOpacity: def.patternOpacity,
  } as ReviewPatchJson;
}

/** Why a sheet is shot on another theme's key, for its caption. */
const hostNote = (s: ReviewScreen, host: string) =>
  s.kind === 'emptyState' && isFinished(s.theme) ? `its own definition on the ${host} key: a classroom without a class shows the default theme` : `shown on the ${host} key until ${s.theme} is finished`;

/** A file under the mockup root (or the repo's mascots), never outside them. */
function artFile(rel: string): string | null {
  const [first, ...rest] = rel.split('/');
  const own = OWN_ART.exec(first ?? '')?.[1];
  const root = own ? path.join(REPO, 'src', 'client', 'themes', own, 'pictures') : first === '_repo-mascots' ? REPO_MASCOTS : MOCKUPS;
  const file = path.resolve(root, own || first === '_repo-mascots' ? rest.join('/') : rel);
  const inside = path.relative(root, file);
  if (inside.startsWith('..') || path.isAbsolute(inside) || !fs.existsSync(file)) return null;
  return file;
}

async function endActiveLessons(page: Page) {
  const active = await api(page, 'GET', '/api/classroom/lessons/active');
  for (const l of (active.body?.lessons ?? []) as Array<{ contextId: string; lessonId: string }>) {
    await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.end', contextId: l.contextId, lessonId: l.lessonId, payload: { contextId: l.contextId, lessonId: l.lessonId, steps: {} } }] });
  }
}

/**
 * Starts a lesson of 3-A English with every child present and sets the English reminders counter to
 * `value` (class taps only). The attendance is sent child by child: the demo history has a day record
 * for the fixed date (a sick week can fall on it), which `othersPresent` alone would keep, while the
 * mockups show the whole class present ("19 Present", no Absent chip).
 */
async function prepareLesson(teacher: Page, ctx: Ctx, value: number) {
  await endActiveLessons(teacher);
  const roster = (await api(teacher, 'GET', `/api/classroom/contexts/${ctx.id}/roster`)).body.students as Array<{ id: string }>;
  expect(roster.length).toBeGreaterThan(0);
  const attendance = roster.map((st) => ({ studentId: st.id, status: 'present' as const }));
  const started = await api(teacher, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.start', contextId: ctx.id, payload: { contextId: ctx.id, othersPresent: true, attendance } }] });
  expect(started.body.results[0].ok).toBe(true);
  const lessonId = started.body.results[0].result.lessonId as string;
  const counters = (await api(teacher, 'GET', `/api/teacher/contexts/${ctx.id}/counters`)).body.counters as Array<{ id: string; kind: string }>;
  const english = counters.find((c) => c.kind === 'english_reminders');
  if (english && value > 0) {
    const tap = () => ({ opId: randomUUID(), type: 'counter.tap', contextId: ctx.id, lessonId, payload: { contextId: ctx.id, lessonId, counterId: english.id } });
    const r = await api(teacher, 'POST', '/api/commands', { commands: Array.from({ length: value }, tap) });
    expect(r.body.results.every((x: { ok: boolean }) => x.ok)).toBe(true);
  }
}

/** A display context whose boot response carries the review hooks and which serves the review art. */
async function reviewPage(browser: Browser, s: ReviewScreen, host: string, patch: ReviewPatchJson | undefined) {
  const ctx = await browser.newContext({ viewport: { width: s.viewport.width, height: s.viewport.height }, deviceScaleFactor: s.viewport.scale, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
  if (Number.isFinite(FIXED_NOW)) await ctx.clock.setFixedTime(FIXED_NOW);
  const review = { level: s.level, patches: patch ? { [drawnKey(host)]: patch } : {} };
  await ctx.route(/\/api\/(?:auth\/me|student\/page)$/u, async (route) => {
    const res = await route.fetch();
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || body.testHooks !== true) return route.fulfill({ response: res });
    // A hidden skeleton cannot be the class's theme: the student page is given the key it is drawn under.
    const theme = s.kind === 'phone' ? { theme: drawnKey(host) } : {};
    return route.fulfill({ response: res, json: { ...body, ...theme, review } });
  });
  await ctx.route('**/__review-art/**', async (route) => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/__review-art\//u, ''));
    const strip = /^_strip\/([a-z0-9]+)\.webp$/u.exec(rel);
    const file = artFile(strip ? `${strip[1]!}/scene-wide.webp` : rel);
    if (!file) return route.fulfill({ status: 404, body: '' });
    // The student page's strip as the art pipeline makes it (S56e): the scene at the slot's size.
    if (strip) return route.fulfill({ body: await sharp(file).resize(SLOTS['scene.strip'].size.w, SLOTS['scene.strip'].size.h, { fit: 'cover', position: 'bottom' }).webp({ quality: 90 }).toBuffer(), contentType: 'image/webp' });
    return route.fulfill({ path: file, contentType: file.endsWith('.png') ? 'image/png' : 'image/webp' });
  });
  return ctx;
}

/** Fonts loaded, toasts hidden, every picture decoded, then a short pause for layout. */
async function settle(page: Page) {
  await page.addStyleTag({ content: '.cc-toast { visibility: hidden !important; }' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  await page.waitForTimeout(400);
}

/** Writes `<id>-actual.png` and `<id>-sheet.png` (mockup | actual, same height, a caption bar on top). */
async function writeSheet(dir: string, s: ReviewScreen, actual: Buffer, host: string) {
  fs.writeFileSync(path.join(dir, `${s.id}-actual.png`), actual);
  const meta = await sharp(actual).metadata();
  const w = meta.width!;
  const h = meta.height!;
  const refs = s.refs.map((r) => ({ r, file: artFile(r) }));
  const left = refs.find((x) => x.file);
  const mock = left ? await sharp(left.file!).resize(w, h, { fit: 'contain', background: '#ffffff' }).png().toBuffer() : await sharp({ create: { width: w, height: h, channels: 3, background: '#eeeeee' } }).png().toBuffer();
  const esc = (t: string) => t.replace(/[&<>"]/gu, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const caption = `${s.id} | ${s.compare === 'match' ? 'match (same level)' : s.compare === 'layout' ? 'layout and level behaviour (substitute reference)' : 'no mockup: owner sign-off'} | mockup: ${left?.r ?? 'none'}${refs.length > 1 ? ` (also ${refs.filter((x) => x !== left).map((x) => x.r).join(', ')})` : ''} | actual: ${s.theme} at ${s.level}, counter ${s.counter} of 10, ${s.viewport.width}x${s.viewport.height}@${s.viewport.scale}${host !== s.theme ? ` | ${hostNote(s, host)} (labels read ${host})` : ''}`;
  const known = knownDifferences(s, left?.r);
  const second = known.length ? `Known content differences (not layout): ${known.join('; ')}` : '';
  const bar = second ? 100 : 64;
  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${bar}"><rect width="100%" height="100%" fill="#1d2033"/><text x="16" y="40" font-family="Segoe UI, sans-serif" font-size="24" fill="#ffffff">${esc(caption)}</text>${second ? `<text x="16" y="78" font-family="Segoe UI, sans-serif" font-size="22" fill="#ffd98a">${esc(second)}</text>` : ''}</svg>`,
  );
  const sheet = await sharp({ create: { width: w * 2, height: h + bar, channels: 3, background: '#ffffff' } })
    .composite([
      { input: svg, top: 0, left: 0 },
      { input: mock, top: bar, left: 0 },
      { input: actual, top: bar, left: w },
    ])
    .png()
    .toBuffer();
  fs.writeFileSync(path.join(dir, `${s.id}-sheet.png`), sheet);
  return { missing: refs.filter((x) => !x.file).map((x) => x.r) };
}

test.describe('theme review sheets (S56a, D-323)', () => {
  let dir = '';
  let teacher: Page;
  let admin: Page;
  let c3A: Ctx;
  let original = '';

  test.beforeAll(async ({ browser }) => {
    dir = reviewDir();
    expect(Number.isFinite(FIXED_NOW), 'E2E_FIXED_NOW is set by playwright.review.config.ts').toBe(true);
    pinServerClock();
    admin = await (await browser.newContext()).newPage();
    await login(admin, 'admin');
    teacher = await (await browser.newContext()).newPage();
    await login(teacher, 'english');
    await ensurePin(teacher);
    c3A = ((await api(teacher, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
    const classes = (await api(admin, 'GET', '/api/admin/classes')).body.classes as Array<{ id: string; theme: string }>;
    original = classes.find((c) => c.id === c3A.classId)!.theme;
  });

  test.afterAll(async () => {
    if (original) await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme: original });
    await endActiveLessons(teacher);
  });

  for (const s of SCREENS) {
    test(s.id, async ({ browser }) => {
      test.skip(Boolean(s.needs), `${s.kind} is drawn by ${s.needs}`);
      test.skip(!SHOT_KINDS.has(s.kind), `${s.kind} is not shot yet`);
      // A finished theme is shot as committed; its empty state is drawn on the default theme's key, so it carries its own definition there.
      const patch = isFinished(s.theme) ? (s.kind === 'emptyState' && s.theme !== DEFAULT_THEME ? ownPatch(s.theme) : undefined) : (FIXTURES[s.theme] ?? (s.kind === 'phone' ? PHONE_FIXTURES[s.theme] : undefined));
      const registered = (THEME_KEYS as readonly string[]).includes(s.theme);
      test.skip(!registered && !patch, `${s.theme} is neither registered nor a fixture`);
      // The empty state is a classroom with no class: the page shows the default theme, so the fixture is
      // put on the default key there (a registered theme without a fixture cannot be shown on it).
      test.skip(s.kind === 'emptyState' && !patch && s.theme !== DEFAULT_THEME, `${s.kind} of ${s.theme} needs a fixture (the page without a class shows the default theme)`);
      // The picker offers no hidden skeleton (S56g): its card is shown on Explorer's until S57.
      const host = s.kind === 'emptyState' ? DEFAULT_THEME : s.kind === 'picker' && !isSelectableTheme(s.theme) ? 'explorer' : hostKey(s.theme);
      if (s.kind !== 'emptyState') await putClassTheme(admin, c3A.classId, host);
      pinServerClock();
      await prepareLesson(teacher, c3A, s.counter);
      const ctx = await reviewPage(browser, s, host, patch);
      await drawSkeleton(ctx, host);
      try {
        const page = await ctx.newPage();
        let shot: Buffer;
        if (s.kind === 'phone') {
          // The home of the mockups' student (the first of the class list), with a device voice for Listen.
          await withVoices(ctx);
          const roster = (await api(teacher, 'GET', `/api/classroom/contexts/${c3A.id}/roster`)).body.students as Array<{ id: string; fullName: string }>;
          await page.goto(await studentLinkUrl(teacher, c3A.classId, (roster.find((st) => st.fullName === 'Asya Şimşek') ?? roster[0]!).id));
          await expect(page.getByTestId('student-page')).toBeVisible();
          await expect(page.locator('html')).toHaveAttribute('data-theme', drawnKey(host));
          await settle(page);
          // The demo history has news for the child: its first visit plays a celebration over the page.
          await expect(page.locator('.cc-celebration')).toHaveCount(0, { timeout: 15_000 });
          shot = await page.screenshot();
          const { missing } = await writeSheet(dir, s, shot, host);
          if (missing.length) test.info().annotations.push({ type: 'missing mockup', description: missing.join(', ') });
          return;
        }
        await login(page, 'english');
        if (s.kind === 'picker') {
          // The theme picker of the class's Display section (teacher area), the fixture on its host's card.
          await page.goto('/teacher/classes');
          await page.getByLabel('Class', { exact: true }).selectOption({ label: '3-A · English' });
          const section = page.getByTestId('class-display');
          await expect(section.getByTestId(`theme-option-${host}`)).toHaveAttribute('aria-checked', 'true');
          // Far down the page: a picture is painted only once it is on screen, so it is there before the pause of settle.
          await section.scrollIntoViewIfNeeded();
          await settle(page);
          shot = await section.screenshot();
        } else if (s.kind === 'emptyState') {
          // "No classes yet": the classroom of a teacher without classes (the class list answered empty here).
          await ctx.route('**/api/teacher/contexts', (route) => route.fulfill({ json: { contexts: [] } }));
          await page.goto('/classroom');
          await expect(page.locator('html')).toHaveAttribute('data-theme', host);
          const empty = page.locator('.cc-classroom__main > .cc-card').first();
          await expect(empty).toBeVisible();
          await settle(page);
          shot = await page.screenshot();
        } else {
          await page.goto('/classroom');
          await page.getByRole('button', { name: /^3-A · (English|İngilizce)/u }).first().click();
          await expect(page.getByTestId('lesson-dashboard')).toBeVisible();
          await expect(page.locator('.cc-student-card').first()).toBeVisible();
          await expect(page.locator('html')).toHaveAttribute('data-theme', drawnKey(host));
          if (s.kind === 'endLesson') {
            await page.getByRole('button', { name: 'End lesson', exact: true }).click();
            await expect(page.getByTestId('end-lesson')).toBeVisible();
          }
          if (s.kind === 'freeRect') {
            await page.getByRole('button', { name: 'Hide students', exact: true }).click();
            await expect(page.locator('.cc-student-card')).toHaveCount(0);
          }
          await settle(page);
          if (s.kind === 'celebration' || s.kind === 'freeRect') {
            // Under reduced motion (this tool's setting) it is one still picture, so the shot has no best moment (S56c, D-326).
            await celebrateOn(page);
            await expect(page.getByTestId('celebration')).toBeVisible();
            await page.waitForFunction(() => [...document.images].every((i) => i.complete));
          }
          if (s.kind === 'closeup') {
            const b = (await page.locator('[data-box="routine"]').first().boundingBox())!;
            shot = await page.screenshot({ clip: { x: Math.max(0, b.x - 18), y: Math.max(0, b.y - 18), width: b.width + 36, height: b.height + 36 } });
          } else shot = await page.screenshot();
        }
        const { missing } = await writeSheet(dir, s, shot, host);
        if (missing.length) test.info().annotations.push({ type: 'missing mockup', description: missing.join(', ') });
        if (host !== s.theme) test.info().annotations.push({ type: 'host key', description: hostNote(s, host) });
      } finally {
        await ctx.close();
      }
    });
  }
});
