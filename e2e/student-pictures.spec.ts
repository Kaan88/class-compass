/**
 * The student page of a picture theme on a phone (S56d, D-328; THM-7, UX-2, UX-6), at 390×844:
 * - the picture budget, measured from what the page asks for: at Balanced the strip and the pattern, at Full the
 *   idle mascot too, together at most 200 KB; none blocks the first render; never the classroom's scene, and no
 *   celebration picture. The review fixtures are measured with every slot at its byte limit (`pictureFixture.ts`),
 *   every finished picture theme (from S57) with its own files;
 * - the strip and the mascot stand in the flow above the greeting and under no text; axe clean; with 200 % text in
 *   English and Turkish nothing runs off the side; hidden in print and in forced colours.
 * Fictional demo data only; the class's language and theme are put back.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { PICTURE_BUDGETS } from '../src/shared/themePackage/slots.ts';
import { isSelectableTheme } from '../src/shared/themes.ts';
import { THEMES } from '../src/client/themes/registry.ts';
import { api, ensurePin, login, setTextScale, studentLinkUrl } from './helpers.ts';
import { drawPictureTheme, slotOfUrl } from './pictureFixture.ts';
import { FIXTURES } from './review/fixtures.ts';

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };
type Level = 'balanced' | 'full';
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'en-GB' } as const;

let teacher: Page;
let c3A: Ctx;
let url = '';

test.beforeAll(async ({ browser }) => {
  teacher = await (await browser.newContext()).newPage();
  await login(teacher, 'english');
  await ensurePin(teacher);
  c3A = ((await api(teacher, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
  const roster = (await api(teacher, 'GET', `/api/classroom/contexts/${c3A.id}/roster`)).body.students as Array<{ id: string }>;
  url = await studentLinkUrl(teacher, c3A.classId, roster[0]!.id);
});
test.afterAll(async () => {
  await teacher.context().close();
});

/** Opens the student's home and returns it with the pictures it asked for: address and bytes. */
async function openHome(browser: Browser, draw?: { fixture: string; level: Level }) {
  const ctx = await browser.newContext(PHONE);
  if (draw) await drawPictureTheme(ctx, draw);
  const page = await ctx.newPage();
  const loads: Array<Promise<{ url: string; bytes: number }>> = [];
  page.on('response', (r) => {
    if (r.request().resourceType() === 'image') loads.push(r.body().then((b) => ({ url: r.url(), bytes: b.length }), () => ({ url: r.url(), bytes: 0 })));
  });
  await page.goto(url);
  await expect(page.getByTestId('student-page')).toBeVisible();
  if (draw) await expect(page.getByTestId('student-strip').locator('img').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  return { ctx, page, pictures: () => Promise.all(loads) };
}

/** Pictures the browser held the first render back for. */
const blocking = (page: Page) =>
  page.evaluate(() =>
    (performance.getEntriesByType('resource') as Array<PerformanceResourceTiming & { renderBlockingStatus?: string }>)
      .filter((e) => /\.(?:webp|png|jpe?g|avif)(?:$|\?)/u.test(e.name) && e.renderBlockingStatus === 'blocking')
      .map((e) => e.name),
  );

for (const fixture of Object.keys(FIXTURES))
  for (const level of ['balanced', 'full'] as const) {
    test(`${fixture} at ${level}: the home loads only its own pictures, within 200 KB (D-328)`, async ({ browser }) => {
      const { ctx, page, pictures } = await openHome(browser, { fixture, level });
      try {
        const theme = (await pictures()).flatMap((p) => (slotOfUrl(p.url) ? [{ slot: slotOfUrl(p.url)!, bytes: p.bytes }] : []));
        // Exactly these: no scene.back, no celebration pose or sprite, no classroom-only slot.
        expect(theme.map((p) => p.slot).sort()).toEqual(level === 'full' ? ['mascot.idle', 'pattern', 'scene.strip'] : ['pattern', 'scene.strip']);
        const total = theme.reduce((n, p) => n + p.bytes, 0);
        expect(total).toBeGreaterThan(0);
        expect(total, `${Math.round(total / 1024)} KB of theme pictures`).toBeLessThanOrEqual(PICTURE_BUDGETS.studentHome);
        expect(await blocking(page)).toEqual([]);
      } finally {
        await ctx.close();
      }
    });
  }

for (const def of Object.values(THEMES).filter((d) => d.pictures && isSelectableTheme(d.key))) {
  test(`${def.key} (finished picture theme): its home pictures stay within 200 KB (D-328)`, async ({ browser }) => {
    const admin = await (await browser.newContext()).newPage();
    await login(admin, 'admin');
    const before = ((await api(admin, 'GET', '/api/admin/classes')).body.classes as Array<{ id: string; theme: string }>).find((c) => c.id === c3A.classId)!.theme;
    expect((await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme: def.key })).status).toBe(200);
    try {
      const { ctx, page, pictures } = await openHome(browser);
      try {
        await expect(page.locator('html')).toHaveAttribute('data-theme', def.key);
        await expect(page.getByTestId('student-strip').locator('img').first()).toBeVisible();
        // Built files are named `<slot>-<hash>.webp`.
        const theme = (await pictures()).filter((p) => /\/(?:scene|mascot|pattern|texture|topBand|counter|frame|ambient|celebration|illustration)\b[^/]*\.webp$/u.test(p.url));
        expect(theme.length).toBeGreaterThan(0);
        expect(theme.filter((p) => /scene\.back|celebrat|counter|texture|topBand|frame\./u.test(p.url))).toEqual([]);
        expect(theme.reduce((n, p) => n + p.bytes, 0)).toBeLessThanOrEqual(PICTURE_BUDGETS.studentHome);
        expect(await blocking(page)).toEqual([]);
      } finally {
        await ctx.close();
      }
    } finally {
      await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme: before });
      await admin.context().close();
    }
  });
}

/** Text and controls that share a pixel with the strip's box. */
const onStrip = (page: Page) =>
  page.evaluate(() => {
    const s = document.querySelector('.cc-student-strip')!.getBoundingClientRect();
    const out: string[] = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.textContent!.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width > 1 && r.height > 1 && r.left < s.right && r.right > s.left && r.top < s.bottom - 0.5 && r.bottom > s.top + 0.5) out.push(n.textContent!.trim().slice(0, 40));
    }
    return out;
  });

test('the strip and the mascot stay clear of the text, also with 200 % text in English and Turkish; axe clean (D-328)', async ({ browser }) => {
  const setLanguage = async (mainLanguage: 'en' | 'tr') => expect((await api(teacher, 'PUT', `/api/teacher/classes/${c3A.classId}/language`, { mainLanguage, secondLanguageEnabled: false })).status).toBe(200);
  try {
    for (const lang of ['en', 'tr'] as const) {
      await setLanguage(lang);
      const { ctx, page } = await openHome(browser, { fixture: 'deepsea', level: 'full' });
      try {
        await expect(page.locator('html')).toHaveAttribute('lang', lang);
        for (const scale of [1, 2]) {
          await setTextScale(page, scale);
          const where = `${lang}, ${scale * 100} % text`;
          expect(await onStrip(page), `text on the strip (${where})`).toEqual([]);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `side scroll (${where})`).toBeLessThanOrEqual(0);
          const strip = (await page.getByTestId('student-strip').boundingBox())!;
          const scene = (await page.locator('.cc-student-strip__scene').boundingBox())!;
          const mascot = (await page.locator('.cc-student-strip__mascot img').boundingBox())!;
          expect(strip.height).toBe(100);
          expect(scene.x + scene.width, `the mascot has its own place (${where})`).toBeLessThanOrEqual(mascot.x);
          expect(mascot.x + mascot.width).toBeLessThanOrEqual(strip.x + strip.width + 0.5);
          const axe = await new AxeBuilder({ page }).analyze();
          expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`), where).toEqual([]);
        }
        await page.emulateMedia({ media: 'print' });
        await expect(page.getByTestId('student-strip')).toBeHidden();
        await expect(page.getByTestId('theme-pattern')).toBeHidden();
        await page.emulateMedia({ media: 'screen', forcedColors: 'active' });
        await expect(page.getByTestId('student-strip')).toBeHidden();
      } finally {
        await ctx.close();
      }
    }
  } finally {
    await setLanguage('en');
  }
});
