/**
 * SPIKE (throw-away): screenshots and measurements of themes drawn as pictures.
 * Run: npx playwright test -c playwright.spike.config.ts
 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, ensurePin, login, studentLinkUrl } from './helpers.ts';

const OUT = process.env.SPIKE_OUT ?? 'C:/Users/kaank/AppData/Local/Temp/claude/278afe826572befd/6eff9ff6-9f12-47e6-a28a-4599a792ef18/scratchpad/theme-spike/shots';
fs.mkdirSync(OUT, { recursive: true });
const THEMES = [
  { name: 'explorer-code', key: 'explorer' },
  { name: 'explorer-pictures', key: 'explorerpics' },
  { name: 'deepsea', key: 'deepsea' },
] as const;
const index: Array<{ file: string; caption: string }> = [];

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };

async function endActiveLessons(page: Page) {
  const active = await api(page, 'GET', '/api/classroom/lessons/active');
  for (const l of (active.body?.lessons ?? []) as Array<{ contextId: string; lessonId: string }>) {
    await api(page, 'POST', '/api/commands', {
      commands: [{ opId: randomUUID(), type: 'lesson.end', contextId: l.contextId, lessonId: l.lessonId, payload: { contextId: l.contextId, lessonId: l.lessonId, steps: {} } }],
    });
  }
}
async function startLesson(page: Page, contextId: string) {
  const r = await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.start', contextId, payload: { contextId, othersPresent: true, attendance: [] } }] });
  expect(r.body.results[0].ok).toBe(true);
}
async function openClassroom(page: Page, cls: string) {
  await page.goto('/classroom');
  await page.getByRole('button', { name: new RegExp(`${cls} · (English|İngilizce)`, 'u') }).first().click();
  await expect(page.getByTestId('lesson-dashboard')).toBeVisible();
}
async function snap(page: Page, theme: string, n: number, what: string, caption: string, opts: { clipTo?: string } = {}) {
  await page.addStyleTag({ content: '.cc-toast { visibility: hidden !important; }' });
  const file = `${theme}-${n}-${what}.png`;
  if (opts.clipTo) await page.locator(opts.clipTo).first().screenshot({ path: `${OUT}/${file}`, caret: 'hide' });
  else await page.screenshot({ path: `${OUT}/${file}`, caret: 'hide' });
  index.push({ file, caption });
}

test('theme picture screenshots', async ({ browser }) => {
  test.setTimeout(900_000);
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await login(admin, 'admin');
  const tctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const teacher = await tctx.newPage();
  await login(teacher, 'english');
  await ensurePin(teacher);
  await endActiveLessons(teacher);
  const ctxs = (await api(teacher, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[];
  const c3A = ctxs.find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
  const classes = (await api(admin, 'GET', '/api/admin/classes')).body.classes as Array<{ id: string; theme: string }>;
  const original = classes.find((c) => c.id === c3A.classId)!.theme;
  try {
    for (const th of THEMES) {
      expect((await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme: th.key })).status).toBe(200);
      await endActiveLessons(teacher);
      await startLesson(teacher, c3A.id);
      const dctx = await browser.newContext({ viewport: { width: 1536, height: 703 }, deviceScaleFactor: 1.25, hasTouch: true });
      const d = await dctx.newPage();
      await login(d, 'english');
      await openClassroom(d, '3-A');
      await expect(d.locator('html')).toHaveAttribute('data-theme', th.key);
      await d.waitForTimeout(2500);
      await snap(d, th.name, 1, 'classroom-pc', 'Classroom screen, 3-A (19 students) in a lesson, 1536x703 at 1.25x');
      await d.setViewportSize({ width: 1280, height: 900 });
      await d.waitForTimeout(1200);
      await d.screenshot({ path: `${OUT}/${th.name}-2-classroom-1280.png` });
      index.push({ file: `${th.name}-2-classroom-1280.png`, caption: 'Same classroom screen at 1280x900' });
      // Celebration (the same celebrate() the Class Points give screen calls).
      await d.setViewportSize({ width: 1536, height: 703 });
      await d.waitForTimeout(500);
      await d.evaluate(() => (window as unknown as { __ccCelebrate: (m: string) => void }).__ccCelebrate('Well done!'));
      await d.waitForTimeout(1100);
      await snap(d, th.name, 3, 'celebration', 'Celebration burst on the classroom screen about 1.1 s in, mascot visible');
      await d.waitForTimeout(2000);
      // End-of-lesson screen: the "all done" illustration.
      await d.getByRole('button', { name: 'End lesson', exact: true }).click();
      await expect(d.getByTestId('end-lesson')).toBeVisible();
      await d.waitForTimeout(800);
      await snap(d, th.name, 5, 'end-lesson', 'End lesson screen (the endLesson illustration slot; all-done picture in picture themes)');
      await dctx.close();
      await endActiveLessons(teacher);

      // Student page on a phone.
      const students = (await api(teacher, 'GET', `/api/teacher/classes/${c3A.classId}/student-links`)).body.students as Array<{ id: string; link: { url: string | null } | null }>;
      const sid = students.find((s) => s.link?.url)!.id;
      const url = await studentLinkUrl(teacher, c3A.classId, sid);
      const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
      const sp = await phone.newPage();
      await sp.goto(url);
      await expect(sp.getByTestId('student-page')).toBeVisible();
      await sp.waitForTimeout(1500);
      await snap(sp, th.name, 4, 'student-phone', 'Student home page on a phone, 390x844 at 2x');
      await phone.close();

      // Theme picker (teacher, class display).
      await teacher.setViewportSize({ width: 1280, height: 900 });
      await teacher.goto('/teacher/classes');
      await teacher.getByRole('combobox', { name: 'Class', exact: true }).selectOption({ label: '3-A · English' });
      const card = teacher.locator('section.cc-card, div.cc-card').filter({ hasText: 'classroom screen of 3-A' }).last();
      await expect(card).toBeVisible();
      await card.scrollIntoViewIfNeeded();
      await teacher.waitForTimeout(800);
      await card.screenshot({ path: `${OUT}/${th.name}-6-theme-picker.png` });
      index.push({ file: `${th.name}-6-theme-picker.png`, caption: 'Teacher: Classroom display card of 3-A with the theme picker (small previews are code-drawn; class is on this theme)' });
      // Component catalogue panel of this theme (a whole-theme preview).
      await teacher.goto('/dev/catalog');
      const cat = teacher.getByTestId(`catalog-${th.key}-en`);
      await cat.screenshot({ path: `${OUT}/${th.name}-8-catalog-panel.png` });
      index.push({ file: `${th.name}-8-catalog-panel.png`, caption: 'Component catalogue panel of the theme (cards, buttons, mascot, illustrations on the theme background)' });

      // Empty state with illustration: the component catalogue panel of this theme.
      const panel = teacher.getByTestId(`catalog-${th.key}-en`);
      await expect(panel).toBeVisible();
      const empty = panel.locator('[data-illustration="emptyState"]').first();
      await empty.scrollIntoViewIfNeeded();
      await teacher.waitForTimeout(600);
      await snap(teacher, th.name, 7, 'empty-state', 'Empty state card with the emptyState illustration (component catalogue panel)', { clipTo: `[data-testid="catalog-${th.key}-en"] .cc-card:has([data-illustration="emptyState"])` });
    }
  } finally {
    await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme: original });
    await endActiveLessons(teacher);
    fs.writeFileSync(`${OUT}/index.json`, JSON.stringify(index, null, 2));
  }
});

async function measure(browser: Browser, themeKey: string, ctxId: string) {
  const ctx = await browser.newContext({ viewport: { width: 1536, height: 703 }, deviceScaleFactor: 1.25, hasTouch: true });
  await ctx.addInitScript(() => {
    (window as unknown as { __lt: Array<{ s: number; d: number }> }).__lt = [];
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) (window as unknown as { __lt: Array<{ s: number; d: number }> }).__lt.push({ s: e.startTime, d: e.duration });
      }).observe({ type: 'longtask', buffered: true });
    } catch {
      /* none */
    }
  });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await login(p, 'english');
  await p.goto('/classroom');
  await cdp.send('Network.enable');
  await cdp.send('Performance.enable');
  const types = new Map<string, { type: string; url: string }>();
  let imageBytes = 0;
  let imageCount = 0;
  let totalBytes = 0;
  cdp.on('Network.responseReceived', (e) => types.set(e.requestId, { type: e.type, url: e.response.url }));
  cdp.on('Network.loadingFinished', (e) => {
    totalBytes += e.encodedDataLength;
    const t = types.get(e.requestId);
    if (t?.type === 'Image') {
      imageBytes += e.encodedDataLength;
      imageCount += 1;
    }
  });
  const t0 = await p.evaluate(() => performance.now());
  await p.getByRole('button', { name: /4-C · (English|İngilizce)/u }).first().click();
  await expect(p.getByTestId('lesson-dashboard')).toBeVisible();
  await p.waitForTimeout(5000);
  const lt = await p.evaluate(([from]) => (window as unknown as { __lt: Array<{ s: number; d: number }> }).__lt.filter((e) => e.s >= (from as number) && e.d > 50 && e.s < (from as number) + 5000).map((e) => Math.round(e.d)), [t0]);
  const heap = await p.evaluate(() => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null);
  const metrics = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const dom = await cdp.send('Memory.getDOMCounters').catch(() => null);
  // Frames per second over 3 s with drifting sprites running.
  const fps = await p.evaluate(
    () =>
      new Promise<number>((res) => {
        let n = 0;
        const s = performance.now();
        const f = () => {
          n += 1;
          if (performance.now() - s < 3000) requestAnimationFrame(f);
          else res(Math.round((n / 3) * 10) / 10);
        };
        requestAnimationFrame(f);
      }),
  );
  const res = await p.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map((e) => e as PerformanceResourceTiming)
      .filter((e) => /\.(png|webp|jpe?g|gif|svg)(\?|$)/iu.test(e.name))
      .map((e) => ({ n: e.name.split('/').pop()!, enc: e.encodedBodySize, dec: e.decodedBodySize })),
  );
  const resImageBytes = res.reduce((a, e) => a + e.enc, 0);
  const students = await p.locator('.cc-student-card').count();
  const sprites = await p.locator('.cc-pic-sprite').count();
  await ctx.close();
  return { themeKey, students, sprites, resImageFiles: res.length, resImageBytes, resImages: res.map((e) => `${e.n}:${e.enc}`), imageCount, imageBytes, totalBytes, longTasksOver50msFirst5s: lt, usedJSHeapSize: heap, JSHeapUsedSize: metrics.JSHeapUsedSize, JSHeapTotalSize: metrics.JSHeapTotalSize, domNodes: dom?.nodes ?? null, layoutCount: metrics.LayoutCount, recalcStyleCount: metrics.RecalcStyleCount, fpsOver3s: fps };
}

test('measure classroom with most students', async ({ browser }) => {
  test.setTimeout(300_000);
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await login(admin, 'admin');
  const tctx = await browser.newContext();
  const teacher = await tctx.newPage();
  await login(teacher, 'english');
  await ensurePin(teacher);
  await endActiveLessons(teacher);
  const ctxs = (await api(teacher, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[];
  const c4C = ctxs.find((c) => c.className === '4-C' && c.subjectName.en === 'English')!;
  const classes = (await api(admin, 'GET', '/api/admin/classes')).body.classes as Array<{ id: string; theme: string }>;
  const original = classes.find((c) => c.id === c4C.classId)!.theme;
  const results: unknown[] = [];
  try {
    await startLesson(teacher, c4C.id);
    for (const key of ['explorer', 'deepsea', 'explorerpics', 'explorer', 'deepsea']) {
      expect((await api(admin, 'PATCH', `/api/admin/classes/${c4C.classId}`, { theme: key })).status).toBe(200);
      results.push(await measure(browser, key, c4C.id));
    }
  } finally {
    await endActiveLessons(teacher);
    await api(admin, 'PATCH', `/api/admin/classes/${c4C.classId}`, { theme: original });
    fs.writeFileSync(`${OUT}/measurements.json`, JSON.stringify(results, null, 2));
  }
});
