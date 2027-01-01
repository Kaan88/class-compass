/**
 * The student page of a picture theme on a phone (S56d, D-328; THM-7, UX-2, UX-6), at 390×844:
 * - the picture budget, measured from what the page asks for: at Balanced the strip and the pattern, at Full the
 *   idle mascot too, together at most 200 KB; then, while idle, a built-in theme's two celebration poses, once and
 *   never another theme's (D-370); nothing else, so never the classroom's scene (that none can hold back the first
 *   render is the build's check, `scripts/student-budget.ts`). The review fixtures are measured with every slot at its
 *   byte limit (`pictureFixture.ts`), every finished picture theme (from S57) with its own files, the two poses
 *   included, and an imported theme with its base's only, also when its package arrives late (S58a);
 * - the strip and the mascot stand in the flow above the greeting and under no text; axe clean; with 200 % text in
 *   English and Turkish nothing runs off the side; hidden in print and in forced colours.
 * Fictional demo data only; the class's language and theme are put back.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { PICTURE_BUDGETS, type PictureSlot } from '../src/shared/themePackage/slots.ts';
import { THEMES } from '../src/client/themes/registry.ts';
import { api, ensurePin, login, setTextScale, studentLinkUrl } from './helpers.ts';
import { drawPictureTheme, homeSlots, idlePair, slotOfBuiltFile, slotOfUrl } from './pictureFixture.ts';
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
  // News of an earlier test (an achievement) is celebrated on the first visit, with its own pictures: let it pass.
  const seen = await openHome(browser);
  await seen.ctx.close();
});
test.afterAll(async () => {
  await teacher.context().close();
});

/** Opens the student's home and returns it with the pictures it asked for: address and bytes. */
async function openHome(browser: Browser, draw?: { fixture: string; level: Level }, packageDelayMs = 0) {
  const ctx = await browser.newContext(PHONE);
  if (packageDelayMs)
    await ctx.route('**/api/themes/custom/**', async (route) => {
      await new Promise((r) => setTimeout(r, packageDelayMs));
      await route.continue();
    });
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


for (const fixture of Object.keys(FIXTURES))
  for (const level of ['balanced', 'full'] as const) {
    test(`${fixture} at ${level}: the home loads only its own pictures, within 200 KB (D-328)`, async ({ browser }) => {
      const { ctx, pictures } = await openHome(browser, { fixture, level });
      try {
        // Each address once: any Playwright route turns the browser's cache off, so a picture is asked for again whenever
        // its element is drawn anew (with the cache on, a finished theme's pictures are asked for once; a route that
        // matches nothing makes it two). The finished themes below have no route, and there every answer counts.
        const drawn = async () => {
          const answers = new Map<string, Set<number>>();
          for (const p of await pictures()) if (slotOfUrl(p.url)) answers.set(p.url, (answers.get(p.url) ?? new Set()).add(p.bytes));
          return [...answers].map(([address, sizes]) => ({ slot: slotOfUrl(address)!, bytes: Math.max(...sizes) }));
        };
        // Exactly these: no scene.back, no sprite, no classroom-only slot; the two poses come when the page is idle.
        await expect.poll(async () => (await drawn()).map((p) => p.slot).sort()).toEqual([...homeSlots(level), ...idlePair(level)].sort());
        // At their byte limits the two poses cannot fit as well: a built-in theme's own files are measured with them below,
        // and an imported theme gets them only when the server has found that all of them fit (`idleCelebrationPair`).
        const total = (await drawn()).filter((p) => homeSlots(level).includes(p.slot)).reduce((n, p) => n + p.bytes, 0);
        expect(total).toBeGreaterThan(0);
        expect(total, `${Math.round(total / 1024)} KB of theme pictures`).toBeLessThanOrEqual(PICTURE_BUDGETS.studentHome);
      } finally {
        await ctx.close();
      }
    });
  }

for (const def of Object.values(THEMES)) {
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
        const drawn = async () => (await pictures()).flatMap((p) => (slotOfBuiltFile(p.url) ? [{ slot: slotOfBuiltFile(p.url)!, bytes: p.bytes }] : []));
        const has = (slot: PictureSlot) => Boolean(def.pictures[slot]);
        // Each once: a second pose would be the default theme's, loaded before the page knew its own.
        await expect.poll(async () => (await drawn()).map((p) => p.slot).sort()).toEqual([...homeSlots(def.level, has), ...idlePair(def.level, has)].sort());
        expect((await drawn()).reduce((n, p) => n + p.bytes, 0)).toBeLessThanOrEqual(PICTURE_BUDGETS.studentHome);
      } finally {
        await ctx.close();
      }
    } finally {
      await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme: before });
      await admin.context().close();
    }
  });
}

test('an imported theme whose package comes late: only its base’s pictures are loaded, never the default theme’s (D-328, S58a)', async ({ browser }) => {
  const source = readFileSync(join(import.meta.dirname, '..', 'docs', 'examples', 'harbour.theme.json'), 'utf8');
  const { key, base } = JSON.parse(source) as { key: string; base: keyof typeof THEMES };
  const admin = await (await browser.newContext()).newPage();
  await login(admin, 'admin');
  const before = ((await api(admin, 'GET', '/api/admin/classes')).body.classes as Array<{ id: string; theme: string }>).find((c) => c.id === c3A.classId)!.theme;
  const remove = async () => {
    if ((await api(admin, 'GET', `/api/admin/themes/${key}`)).status === 200) await api(admin, 'DELETE', `/api/admin/themes/${key}`, { confirm: key });
  };
  try {
    await remove();
    expect((await api(admin, 'POST', '/api/admin/themes', { source })).status).toBe(200);
    expect((await api(admin, 'POST', `/api/admin/themes/${key}/enable`)).status).toBe(200);
    expect((await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme: key })).status).toBe(200);
    const { ctx, page, pictures } = await openHome(browser, undefined, 1500);
    try {
      await expect(page.locator('html')).toHaveAttribute('data-theme', key);
      await expect(page.getByTestId('student-strip').locator('img').first()).toBeVisible();
      await expect(page.getByTestId('theme-pattern')).toHaveCount(1);
      await page.waitForLoadState('networkidle');
      // One file for each slot: the default theme's would be a second one.
      const slots = (await pictures()).flatMap((p) => slotOfBuiltFile(p.url) ?? []);
      expect(slots.sort()).toEqual(homeSlots(THEMES[base].level, (slot) => Boolean(THEMES[base].pictures[slot])));
    } finally {
      await ctx.close();
    }
  } finally {
    await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme: before });
    await remove();
    await admin.context().close();
  }
});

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
