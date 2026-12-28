/**
 * S48 (D-286): whole words on the key screens. A normal word is never broken in the middle (with or
 * without a hyphen, a letter alone on a line) where it has room: `wordBreaks` (`e2e/helpers.ts`) reads
 * what each screen draws and lists every word broken between two letters. Checked in English and
 * Turkish (Turkish words are long) at 320 and 375 px (phones), 768 px (a tablet) and the classroom
 * display sizes, on the sign-in page, the teacher and administrator pages the fit audit found breaks on,
 * the classroom board, the student page (Full and Simple; it and the board in every theme a class can choose) and the Super Speakers
 * scorer and hall board. The full audit of every screen is the usability crawl (`npm run usability:screens`
 * writes `_breaks.jsonl` beside its pictures). Fictional demo data only; what this spec changes (languages,
 * themes, module switches, links) is put back in `finally`.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { DEFAULT_THEME, THEME_KEYS } from '../src/shared/themes.ts';
import { api, ensurePin, login, setTextScale, splitWords, studentLinkUrl, wordBreaks, withVoices, type WordBreak } from './helpers.ts';

type Lang = 'en' | 'tr';
type Ctx = { id: string; classId: string; className: string; subjectId: string; subjectName: { en: string } };
const LANGS: Lang[] = ['en', 'tr'];
const PHONES = [320, 375] as const;

const show = (b: WordBreak[]) => b.map((x) => `"${x.word}" as ${x.parts.join(' / ')} in ${x.where}`);

async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(300);
}

/** Every width of the list: no word of the page broken in the middle. */
async function wholeWords(page: Page, label: string, widths: readonly number[], height = 812) {
  for (const width of widths) {
    await page.setViewportSize({ width, height });
    await settle(page);
    expect(show(await wordBreaks(page)), `${label} at ${width} px`).toEqual([]);
  }
}

async function contextOf(page: Page, className: string): Promise<Ctx> {
  return ((await api(page, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === className && c.subjectName.en === 'English')!;
}

async function newPhone(browser: Browser, lang: Lang) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, locale: lang === 'tr' ? 'tr-TR' : 'en-GB', timezoneId: 'Europe/Istanbul' });
  await withVoices(ctx);
  return { ctx, page: await ctx.newPage() };
}

test('the sign-in page keeps whole words in English and Turkish', async ({ browser }) => {
  for (const lang of LANGS) {
    const { ctx, page } = await newPhone(browser, lang);
    try {
      await page.goto('/login');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await wholeWords(page, `sign-in ${lang}`, [...PHONES, 768]);
    } finally {
      await ctx.close();
    }
  }
});

test('teacher and administrator pages keep whole words on phones and tablets', async ({ browser }) => {
  test.setTimeout(240_000);
  const { ctx, page } = await newPhone(browser, 'en');
  const adminSide = await newPhone(browser, 'en');
  try {
    await login(page, 'english');
    await ensurePin(page);
    await login(adminSide.page, 'admin');
    const c3a = await contextOf(page, '3-A');
    for (const lang of LANGS) {
      expect((await api(page, 'PATCH', '/api/auth/preferences', { locale: lang })).status).toBe(200);
      expect((await api(adminSide.page, 'PATCH', '/api/auth/preferences', { locale: lang })).status).toBe(200);
      for (const path of ['/teacher', '/teacher/topics', `/teacher/reports?contextId=${c3a.id}`, `/teacher/goals?contextId=${c3a.id}`, '/teacher/notifications']) {
        await page.goto(path);
        await expect(page.locator('main')).toBeVisible();
        await wholeWords(page, `${path} ${lang}`, [...PHONES, 768]);
      }
      for (const path of ['/admin', '/admin/users', '/admin/themes', '/admin/super-speakers']) {
        await adminSide.page.goto(path);
        await expect(adminSide.page.locator('main')).toBeVisible();
        await wholeWords(adminSide.page, `${path} ${lang}`, [...PHONES, 768]);
      }
    }
  } finally {
    await api(page, 'PATCH', '/api/auth/preferences', { locale: 'en' });
    await api(adminSide.page, 'PATCH', '/api/auth/preferences', { locale: 'en' });
    await ctx.close();
    await adminSide.ctx.close();
  }
});

test('Administration theme previews keep whole words at 320 px (THM-3, D-363)', async ({ browser }) => {
  const { ctx, page } = await newPhone(browser, 'en');
  await page.setViewportSize({ width: 320, height: 640 });
  try {
    await login(page, 'admin');
    for (const lang of LANGS) {
      const en = lang === 'en';
      expect((await api(page, 'PATCH', '/api/auth/preferences', { locale: lang })).status).toBe(200);
      await page.goto('/admin/themes');
      const preview = page.getByTestId(`theme-preview-${DEFAULT_THEME}`);
      await preview.locator('..').getByRole('button', { name: en ? 'Preview' : 'Önizle', exact: true }).click();
      const board = page.getByTestId('theme-sample-board');
      await expect(board).toBeVisible();
      const results = '.cc-theme-contrast__ok, .cc-theme-contrast__fail';
      await expect(page.locator(results).first()).toBeVisible();
      await settle(page);
      expect(await splitWords(page, `[data-testid="theme-sample-board"], ${results}`), `Themes preview (${lang})`).toEqual([]);
      expect(await board.locator('[data-place]').count()).toBe(3);
      expect(await board.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual((await board.boundingBox())!.width);

      await page.goto('/admin/classes');
      await page.getByRole('button', { name: en ? 'New class' : 'Yeni sınıf', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByText(en ? 'Show a larger preview of the theme' : 'Temanın büyük önizlemesini göster', { exact: true }).click();
      const card = dialog.locator('.cc-theme-details .cc-student-card');
      await expect(card).toBeVisible();
      await settle(page);
      expect(show(await wordBreaks(page, '.cc-theme-details .cc-student-card')), `New-class preview (${lang})`).toEqual([]);
      expect(await card.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual((await card.boundingBox())!.width);
    }
  } finally {
    await api(page, 'PATCH', '/api/auth/preferences', { locale: 'en' });
    await ctx.close();
  }
});

test('the student page keeps whole words: Full and Simple, every theme, both languages, 320 and 375 px', async ({ browser }) => {
  test.setTimeout(THEME_KEYS.length * 100_000);
  const teacher = await browser.newContext();
  const tp = await teacher.newPage();
  const admin = await browser.newContext();
  const ap = await admin.newPage();
  await login(tp, 'english');
  await ensurePin(tp);
  await login(ap, 'admin');
  const c3a = await contextOf(tp, '3-A');
  const c2d = await contextOf(tp, '2-D');
  const classes = (await api(ap, 'GET', '/api/admin/classes')).body.classes as Array<{ id: string; theme: string }>;
  const themeBefore = classes.find((c) => c.id === c3a.classId)!.theme;
  const roster = (await api(tp, 'GET', `/api/classroom/contexts/${c3a.id}/roster`)).body.students as Array<{ id: string }>;
  const full = await studentLinkUrl(tp, c3a.classId, roster[2]!.id);
  const roster2 = (await api(tp, 'GET', `/api/classroom/contexts/${c2d.id}/roster`)).body.students as Array<{ id: string }>;
  const simple = await studentLinkUrl(tp, c2d.classId, roster2[1]!.id);
  const language = (classId: string, lang: Lang) => api(tp, 'PUT', `/api/teacher/classes/${classId}/language`, lang === 'tr' ? { mainLanguage: 'tr', secondLanguageEnabled: true } : { mainLanguage: 'en', secondLanguageEnabled: false });
  try {
    for (const theme of THEME_KEYS) {
      expect((await api(ap, 'PATCH', `/api/admin/classes/${c3a.classId}`, { theme })).status).toBe(200);
      for (const lang of LANGS) {
        // The default theme in both languages; the others in English (their layout differs, not their words).
        if (lang === 'tr' && theme !== DEFAULT_THEME) continue;
        expect((await language(c3a.classId, lang)).status).toBe(200);
        const { ctx, page } = await newPhone(browser, lang);
        try {
          await page.addInitScript((l) => localStorage.setItem('cc.studentLocale', l), lang);
          await page.goto(full);
          await expect(page.getByTestId('student-page')).toBeVisible();
          const home = new URL(page.url()).pathname;
          await wholeWords(page, `student Full home ${theme} ${lang}`, PHONES);
          for (const screen of ['goals', 'achievements', 'points', 'homework', 'avatar']) {
            // Only the screens this class offers (a tile on home; My goals always).
            await page.goto(home);
            await expect(page.getByTestId('student-page')).toHaveAttribute('data-screen', 'home');
            if (screen !== 'goals' && !(await page.getByTestId(`student-tile-${screen}`).count())) continue;
            await page.goto(`${home}?screen=${screen}&subject=${c3a.subjectId}`);
            await expect(page.getByTestId('student-page')).toHaveAttribute('data-screen', screen);
            await wholeWords(page, `student Full ${screen} ${theme} ${lang}`, PHONES);
          }
        } finally {
          await ctx.close();
        }
      }
    }
    for (const lang of LANGS) {
      expect((await language(c2d.classId, lang)).status).toBe(200);
      const { ctx, page } = await newPhone(browser, lang);
      try {
        await page.addInitScript((l) => localStorage.setItem('cc.studentLocale', l), lang);
        await page.goto(simple);
        await expect(page.getByTestId('student-page')).toHaveAttribute('data-layout', 'simple');
        const home = new URL(page.url()).pathname;
        await wholeWords(page, `student Simple home ${lang}`, PHONES);
        for (const screen of ['achievements', 'points', 'avatar']) {
          await page.goto(home);
          await expect(page.getByTestId('student-page')).toHaveAttribute('data-screen', 'home');
          if (!(await page.getByTestId(`student-tile-${screen}`).count())) continue;
          await page.goto(`${home}?screen=${screen}&subject=${c2d.subjectId}`);
          await expect(page.getByTestId('student-page')).toHaveAttribute('data-screen', screen);
          await wholeWords(page, `student Simple ${screen} ${lang}`, PHONES);
        }
      } finally {
        await ctx.close();
      }
    }
  } finally {
    await api(ap, 'PATCH', `/api/admin/classes/${c3a.classId}`, { theme: themeBefore });
    await language(c3a.classId, 'en');
    await language(c2d.classId, 'en');
    await teacher.close();
    await admin.close();
  }
});

/** What spills out of its box sideways on the page (the page itself, and the given elements). */
async function sideways(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const out: string[] = [];
    const root = document.scrollingElement!;
    if (root.scrollWidth > root.clientWidth + 1) {
      // Name the deepest elements that reach past the right edge, so a failure says what spills.
      const past = [...document.querySelectorAll<HTMLElement>('body *')].filter((el) => el.getBoundingClientRect().right > root.clientWidth + 1 && ![...el.children].some((c) => c.getBoundingClientRect().right > root.clientWidth + 1));
      out.push(`the page scrolls sideways (${root.scrollWidth} > ${root.clientWidth}): ${past.slice(0, 4).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} "${(el.textContent ?? '').trim().slice(0, 30)}"`).join('; ')}`);
    }
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const box = el.getBoundingClientRect();
      if (el.scrollWidth > el.clientWidth + 1 || box.right > window.innerWidth + 0.5) out.push(`${el.className}: "${(el.textContent ?? '').trim().slice(0, 40)}"`);
    }
    return out;
  }, selector);
}

// S49 (Fable review of S48): the notifications tile's label and the student page's titles at 200 % text on a 320 px phone,
// in Turkish (the longest words), stay inside their boxes and nothing scrolls sideways (it found "İlk hedefimi seç" running past
// the screen on a child's home without a goal).
test('at 200 % text on a 320 px phone in Turkish nothing scrolls sideways: the bell tile, the student page titles and big buttons', async ({ browser }) => {
  test.setTimeout(180_000);
  const { ctx, page } = await newPhone(browser, 'tr');
  const teacher = await browser.newContext();
  const tp = await teacher.newPage();
  await login(tp, 'english');
  await ensurePin(tp);
  const c3a = await contextOf(tp, '3-A');
  const language = (lang: Lang) => api(tp, 'PUT', `/api/teacher/classes/${c3a.classId}/language`, lang === 'tr' ? { mainLanguage: 'tr', secondLanguageEnabled: true } : { mainLanguage: 'en', secondLanguageEnabled: false });
  try {
    await page.setViewportSize({ width: 320, height: 640 });
    await login(page, 'english');
    await ensurePin(page);
    expect((await api(page, 'PATCH', '/api/auth/preferences', { locale: 'tr' })).status).toBe(200);
    await page.goto('/teacher');
    await expect(page.getByTestId('bell-tile')).toBeVisible();
    await setTextScale(page, 2);
    await settle(page);
    expect(await sideways(page, '[data-testid="bell-tile"], .cc-bell-tile__label'), 'teacher menu tr 200 %').toEqual([]);
    expect((await language('tr')).status).toBe(200);
    const roster = (await api(tp, 'GET', `/api/classroom/contexts/${c3a.id}/roster`)).body.students as Array<{ id: string }>;
    const link = await studentLinkUrl(tp, c3a.classId, roster[2]!.id);
    await page.addInitScript(() => localStorage.setItem('cc.studentLocale', 'tr'));
    await page.goto(link);
    await expect(page.getByTestId('student-page')).toBeVisible();
    const home = new URL(page.url()).pathname;
    for (const screen of ['home', 'goals', 'achievements', 'avatar']) {
      if (screen !== 'home') await page.goto(`${home}?screen=${screen}&subject=${c3a.subjectId}`);
      await expect(page.getByTestId('student-page')).toHaveAttribute('data-screen', screen);
      await setTextScale(page, 2);
      await settle(page);
      expect(await sideways(page, '.cc-student__title, .cc-student .cc-h1, .cc-student .cc-h2'), `student ${screen} tr 200 %`).toEqual([]);
    }
  } finally {
    await api(page, 'PATCH', '/api/auth/preferences', { locale: 'en' }).catch(() => undefined);
    await language('en');
    await ctx.close();
    await teacher.close();
  }
});

test('at 200 % text on a phone the greeting keeps whole words: a word breaks only where a whole line is too short for it', async ({ browser }) => {
  test.setTimeout(120_000);
  const teacher = await browser.newContext();
  const tp = await teacher.newPage();
  try {
    await login(tp, 'english');
    await ensurePin(tp);
    for (const className of ['3-A', '2-D']) {
      const c = await contextOf(tp, className);
      const roster = (await api(tp, 'GET', `/api/classroom/contexts/${c.id}/roster`)).body.students as Array<{ id: string }>;
      const link = await studentLinkUrl(tp, c.classId, roster[0]!.id);
      // The last name is one word no phone line holds at this size: it must break, and stay on the screen.
      for (const [fullName, tooLong] of [['Ayşe Öztürk', []], ['Barış Can Yıldız', []], ['Abdurrahmangazioğullarından', ['Abdurrahmangazioğullarından!']]] as const) {
        const { ctx, page } = await newPhone(browser, 'en');
        try {
          await page.route('**/api/student/page', async (route) => {
            const res = await route.fetch();
            const body = (await res.json()) as { student: { fullName: string } };
            body.student.fullName = fullName;
            await route.fulfill({ response: res, json: body });
          });
          await page.goto(link);
          await expect(page.getByRole('heading', { level: 1 })).toContainText(fullName);
          for (const width of [390, 360]) {
            await page.setViewportSize({ width, height: 844 });
            await setTextScale(page, 2);
            await settle(page);
            const where = `${className}, ${fullName}, ${width} px`;
            // `wordBreaks` leaves out words of more than 24 letters, `splitWords` does not.
            expect(await splitWords(page, '.cc-student__who .cc-h1'), where).toEqual(tooLong);
            expect(await sideways(page, '.cc-student__head, .cc-student__who, .cc-student__who .cc-h1'), where).toEqual([]);
          }
        } finally {
          await ctx.close();
        }
      }
    }
  } finally {
    await teacher.close();
  }
});
test('the classroom board and the teacher menu on the classroom display keep whole words in every theme', async ({ browser }) => {
  test.setTimeout(THEME_KEYS.length * 90_000);
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, hasTouch: true, timezoneId: 'Europe/Istanbul' });
  const page = await ctx.newPage();
  const admin = await browser.newContext();
  const ap = await admin.newPage();
  let classId = '';
  let themeBefore = '';
  try {
    await login(page, 'english');
    await ensurePin(page);
    ({ classId } = await contextOf(page, '3-A'));
    await login(ap, 'admin');
    themeBefore = ((await api(ap, 'GET', '/api/admin/classes')).body.classes as Array<{ id: string; theme: string }>).find((c) => c.id === classId)!.theme;
    for (const theme of THEME_KEYS) {
      expect((await api(ap, 'PATCH', `/api/admin/classes/${classId}`, { theme })).status, theme).toBe(200);
      for (const lang of LANGS) {
        expect((await api(page, 'PATCH', '/api/auth/preferences', { locale: lang })).status).toBe(200);
        await page.goto('/classroom');
        await page.getByRole('button', { name: /3-A · (English|İngilizce)/u }).click();
        await expect(page.getByTestId('class-banner-class')).toHaveText('3-A');
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await wholeWords(page, `classroom board ${theme} ${lang}`, [1920, 1280, 1536], 720);
      }
    }
  } finally {
    await api(page, 'PATCH', '/api/auth/preferences', { locale: 'en' });
    if (themeBefore) await api(ap, 'PATCH', `/api/admin/classes/${classId}`, { theme: themeBefore });
    await admin.close();
    await ctx.close();
  }
});

test('the Super Speakers scorer and hall board keep whole words', async ({ browser }) => {
  test.setTimeout(180_000);
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const stamp = Date.now().toString(36);
  const scorers: string[] = [];
  let boardId: string | undefined;
  await login(page, 'admin');
  const before = (await api(page, 'GET', '/api/admin/speakers')).body as { enabled: boolean; settings: { boardLanguage: Lang } };
  try {
    expect((await api(page, 'PUT', '/api/admin/module-policies/superSpeakers', { availability: 'enabled' })).status).toBe(200);
    const board = await api(page, 'POST', '/api/admin/speakers/displays', { label: `Fit hall ${stamp}` });
    expect(board.status).toBe(200);
    boardId = board.body.id;
    for (const lang of LANGS) {
      const scorer = await api(page, 'POST', '/api/admin/speakers/scorers', { label: `Fit check ${lang} ${stamp}`, locale: lang });
      expect(scorer.status).toBe(200);
      scorers.push(scorer.body.id);
      const phone = await newPhone(browser, lang);
      try {
        await phone.page.goto(scorer.body.url);
        await expect(phone.page.locator('main')).toBeVisible();
        await wholeWords(phone.page, `scorer ${lang}`, PHONES);
      } finally {
        await phone.ctx.close();
      }
      expect((await api(page, 'PUT', '/api/admin/speakers/settings', { boardLanguage: lang })).status).toBe(200);
      const screen = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
      try {
        const hall = await screen.newPage();
        await hall.goto(board.body.url);
        await expect(hall).toHaveURL(/\/board$/u);
        await wholeWords(hall, `hall board ${lang}`, [1920, 1280], 720);
      } finally {
        await screen.close();
      }
    }
  } finally {
    for (const id of scorers) await api(page, 'POST', `/api/admin/speakers/scorers/${id}/revoke`);
    if (boardId) await api(page, 'POST', `/api/admin/speakers/displays/${boardId}/revoke`);
    await api(page, 'PUT', '/api/admin/speakers/settings', { boardLanguage: before.settings.boardLanguage });
    if (!before.enabled) await api(page, 'PUT', '/api/admin/module-policies/superSpeakers', { availability: 'disabled' });
    await ctx.close();
  }
});
