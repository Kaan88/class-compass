/**
 * The guided tour (D-359; UX-3, UX-4) for a new teacher, a new administrator and a child on the first visit,
 * in English and Turkish, at 1366×768 and on a phone, also at 200 % text. Every stop: its control is on the
 * screen, marked by the ring and not under the note; the note is inside the screen and has the focus; axe
 * finds nothing serious. On short screens (200 % text on a small phone, a phone turned round) three lines of the
 * note can be read and the control's top part shows. The people and the classes are made here (fictional) and are switched off, erased
 * and archived in `finally`; the demo accounts are never asked. TOUR_SHOTS=<folder> also saves a picture of
 * every stop.
 */
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { api, login, PASSWORD, PIN, setTextScale, withVoices } from './helpers.ts';

type Lang = 'en' | 'tr';
const WORDS = {
  en: { show: 'Show me', later: 'Not now', next: 'Next', done: 'Done', skip: 'Skip the tour', help: 'Help', again: 'Show the tour', childAgain: 'Show me around my page' },
  tr: { show: 'Göster', later: 'Şimdi değil', next: 'İleri', done: 'Tamam', skip: 'Turu geç', help: 'Yardım', again: 'Turu göster', childAgain: 'Sayfamı bana gezdir' },
} as const;
const TEACHER_STOPS = ['profile', 'setup', 'classroom', 'page-reports', 'help'];
const ADMIN_STOPS = ['years', 'add-class', 'add-account', 'assignments', 'import', 'help'];

const isPhone = () => test.info().project.name === 'mobile';
const device = () => (isPhone() ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1366, height: 768 } });

async function seriousViolations(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const r = await new AxeBuilder({ page }).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
}

async function shot(page: Page, name: string) {
  const dir = process.env.TOUR_SHOTS;
  if (!dir) return;
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  await page.screenshot({ path: path.join(dir, `${name}-${isPhone() ? 'phone' : 'desktop'}.png`), scale: 'css' });
}

/** What is wrong with the place of this stop's note, ring and control (empty: nothing). */
const placeProblems = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const note = document.querySelector<HTMLElement>('[data-testid="tour"]')!;
    const target = [...document.querySelectorAll(`[data-tour="${note.dataset.stop}"]`)].find((e) => e.getBoundingClientRect().width > 0);
    const ring = document.querySelector('[data-testid="tour-ring"]');
    if (!target || !ring) return ['no control or no ring'];
    const [n, t, r] = [note, target, ring].map((e) => e.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect];
    const [w, h] = [window.innerWidth, window.innerHeight];
    if (n.left < 0 || n.top < 0 || n.right > w + 0.5 || n.bottom > h + 0.5) out.push(`note off the screen: ${JSON.stringify(n)}`);
    if (t.top < 0 || t.left < 0 || t.right > w + 0.5 || t.bottom > h + 0.5) out.push(`control off the screen: ${JSON.stringify(t)}`);
    if (n.left < t.right && t.left < n.right && n.top < t.bottom && t.top < n.bottom) out.push('note over its control');
    if (r.left > t.left || r.top > t.top || r.right < t.right || r.bottom < t.bottom) out.push('ring not round the control');
    const title = note.querySelector('h2')!.getBoundingClientRect();
    if (title.top < n.top || title.bottom > note.querySelector('.cc-tour__actions')!.getBoundingClientRect().top) out.push('title not readable');
    const hit = document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2);
    if (!hit || !target.contains(hit)) out.push(`control covered by ${hit?.className}`);
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push('sideways scroll');
    return out;
  });

/** Short screens: what the reviews of D-359 found covered or unreadable. */
const SHORT = [
  { width: 390, height: 664, scale: 2 },
  { width: 360, height: 740, scale: 2 },
  { width: 360, height: 640, scale: 2 },
  { width: 844, height: 390, scale: 1 },
  { width: 667, height: 375, scale: 1 },
];

/** On a short screen: the title and three lines of the words can be read, and the control (or its top part) is free. */
const shortProblems = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const note = document.querySelector<HTMLElement>('[data-testid="tour"]')!;
    const target = [...document.querySelectorAll(`[data-tour="${note.dataset.stop}"]`)].find((e) => e.getBoundingClientRect().width > 0);
    if (!target) return ['no control'];
    const [w, h] = [window.innerWidth, window.innerHeight];
    const n = note.getBoundingClientRect();
    const t = target.getBoundingClientRect();
    if (n.left < 0 || n.top < 0 || n.right > w + 0.5 || n.bottom > h + 0.5) out.push(`note off the screen: ${JSON.stringify(n)}`);
    const text = note.querySelector('.cc-tour__text')!;
    const range = document.createRange();
    range.selectNodeContents(text);
    // Lines that lie inside the note and are what a finger would hit there (not under the buttons).
    const lines = [...range.getClientRects()];
    const seen = lines.filter((l) => l.top >= n.top && l.bottom <= n.bottom && text.contains(document.elementFromPoint(l.left + Math.min(20, l.width / 2), l.top + l.height / 2)));
    if (seen.length < Math.min(3, lines.length)) out.push(`${seen.length} of ${lines.length} lines to read`);
    const beside = n.left >= t.right || t.left >= n.right;
    const top = beside || n.top > t.top ? Math.max(0, t.top) : Math.max(0, t.top, n.bottom);
    const bottom = beside || n.top <= t.top ? Math.min(h, t.bottom) : Math.min(h, t.bottom, n.top);
    const free = Math.round(bottom - top);
    // All of it, or, where it is taller than the room above three lines of large words, a good part from its top.
    const need = Math.min(t.height, h * 0.28);
    if (!beside && n.top <= t.top + 1 && n.bottom > t.top + 1) out.push('the top of the control is covered');
    if (free < need - 1 || t.top < -1) out.push(`${free} of ${Math.round(t.height)} px of the control to see (top ${Math.round(t.top)})`);
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push('sideways scroll');
    return out;
  });

/** Every stop on every short screen; the tour is running at its first stop and is skipped at the end. */
async function shortScreens(page: Page, lang: Lang, name: string) {
  const usual = page.viewportSize()!;
  const problems: string[] = [];
  for (let i = 0; i < 8; i++) {
    const note = page.getByTestId('tour');
    const stop = (await note.getAttribute('data-stop'))!;
    for (const s of SHORT) {
      await page.setViewportSize({ width: s.width, height: s.height });
      await setTextScale(page, s.scale);
      await page.evaluate(() => window.dispatchEvent(new Event('resize')));
      await page.waitForTimeout(150);
      for (const p of await shortProblems(page)) problems.push(`${name} ${stop} ${s.width}x${s.height}@${s.scale}: ${p}`);
      const dir = process.env.TOUR_SHOTS;
      if (dir) await page.screenshot({ path: path.join(dir, `short-${name}-${i + 1}-${stop}-${s.width}x${s.height}.png`), scale: 'css' });
    }
    await page.setViewportSize(usual);
    await setTextScale(page, 1);
    const next = note.getByRole('button', { name: WORDS[lang].next, exact: true });
    if (!(await next.count())) break;
    await next.click();
    await expect(note).not.toHaveAttribute('data-stop', stop);
  }
  expect(problems).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tour')).toHaveCount(0);
}

/** Walks the whole tour with the keyboard and returns the stops. */
async function walk(page: Page, lang: Lang, name: string, axe = true): Promise<string[]> {
  const w = WORDS[lang];
  const seen: string[] = [];
  for (let i = 0; i < 8; i++) {
    const note = page.getByTestId('tour');
    await expect(note).toBeFocused();
    const stop = (await note.getAttribute('data-stop'))!;
    seen.push(stop);
    await expect.poll(() => placeProblems(page), { message: `${name}: ${stop}` }).toEqual([]);
    if (axe) expect(await seriousViolations(page), `${name}: ${stop}`).toEqual([]);
    await shot(page, `${name}-${i + 1}-${stop}`);
    // Tab from the note goes to its first button.
    await page.keyboard.press('Tab');
    const last = await note.getByRole('button', { name: w.done, exact: true }).count();
    await expect(note.getByRole('button', { name: last ? w.done : w.next, exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    if (last) {
      await expect(note).toHaveCount(0);
      return seen;
    }
    await expect(note).not.toHaveAttribute('data-stop', stop);
  }
  throw new Error('the tour has no end');
}

/** Pages of this test's own people; closed at the end. */
async function signedIn(browser: Browser, contexts: BrowserContext[], user: string, password: string) {
  const ctx = await browser.newContext({ ...device(), locale: 'en-GB', timezoneId: 'Europe/Istanbul' });
  contexts.push(ctx);
  const page = await ctx.newPage();
  expect((await api(page, 'POST', '/api/auth/login', { login: user, password })).status).toBe(200);
  return page;
}

async function newAccount(admin: Page, browser: Browser, contexts: BrowserContext[], made: string[], role: 'teacher' | 'admin', lang: Lang) {
  const user = `tour.${role}.${lang}.${Date.now()}`;
  const r = await api(admin, 'POST', '/api/admin/users', { login: user, displayName: lang === 'tr' ? 'Deniz Örnek' : 'Robin Example', role, email: `${user}@demo.example`, locale: lang, setup: 'temporary_password' });
  expect(r.status).toBe(200);
  made.push(r.body.user.id);
  const page = await signedIn(browser, contexts, user, r.body.temporaryPassword);
  expect((await api(page, 'POST', '/api/auth/password', { currentPassword: r.body.temporaryPassword, newPassword: PASSWORD })).status).toBe(200);
  return { page, user, id: r.body.user.id as string };
}

for (const lang of ['en', 'tr'] as const) {
  const w = WORDS[lang];

  test(`a new teacher and a new administrator are asked once and shown round (${lang}) @mobile`, async ({ page: admin, browser }) => {
    test.setTimeout(240_000);
    await login(admin, 'admin');
    const contexts: BrowserContext[] = [];
    const made: string[] = [];
    try {
      for (const [role, home, stops] of [['teacher', '/teacher', TEACHER_STOPS], ['admin', '/admin', ADMIN_STOPS]] as const) {
        const { page, user } = await newAccount(admin, browser, contexts, made, role, lang);
        // The server's answer about a running lesson comes late: nothing moves when the offer appears.
        await page.route('**/api/classroom/lessons/active*', async (r) => {
          await new Promise((done) => setTimeout(done, 600));
          await r.continue();
        });
        await page.goto(home);
        const offer = page.getByTestId('tour-offer');
        const first = page.locator(`[data-tour="${role === 'teacher' ? 'classroom' : 'add-class'}"]`);
        await expect(first).toBeVisible();
        if (role === 'teacher') await expect(page.getByTestId('tour-offer-waiting')).toBeAttached();
        const before = (await first.boundingBox())!.y;
        await expect(offer).toBeVisible();
        expect((await first.boundingBox())!.y, 'the page jumped').toBeCloseTo(before, 0);
        await page.unroute('**/api/classroom/lessons/active*');
        await expect(page.getByTestId('tour')).toHaveCount(0);
        expect(await seriousViolations(page), `${role}: offer`).toEqual([]);
        await shot(page, `${role}-${lang}-0-offer`);
        await offer.getByRole('button', { name: w.show }).click();
        expect(await walk(page, lang, `${role}-${lang}`)).toEqual(stops);
        await expect(page.locator('h1')).toBeFocused();
        await expect(page.locator('h1')).toBeInViewport();

        // Asked once: neither here nor on another device.
        await page.reload();
        await expect(page.locator('h1')).toBeVisible();
        await expect(offer).toHaveCount(0);
        const other = await signedIn(browser, contexts, user, PASSWORD);
        await other.goto(home);
        await expect(other.locator('h1')).toBeVisible();
        await expect(other.getByTestId('tour-offer')).toHaveCount(0);

        // Again from Help, at 200 % text; Escape skips.
        await page.getByRole('link', { name: w.help, exact: true }).first().click();
        await expect(page.getByRole('button', { name: w.again })).toBeVisible();
        await shot(page, `${role}-${lang}-9-help`);
        await setTextScale(page, 2);
        await page.getByRole('button', { name: w.again }).click();
        expect(await walk(page, lang, `${role}-${lang}-large`, false)).toEqual(stops);
        await setTextScale(page, 1);
        await page.getByRole('link', { name: w.help, exact: true }).first().click();
        await page.getByRole('button', { name: w.again }).click();
        await expect(page.getByTestId('tour')).toBeFocused();

        // The control the note points at is used in mid-tour: back on the page, the tour goes on after it.
        await page.locator(`[data-tour="${stops[0]}"]`).click();
        await expect(page).not.toHaveURL(new RegExp(`${home}$`, 'u'));
        await expect(page.getByTestId('tour')).toHaveCount(0);
        await page.goBack();
        await expect(page.getByTestId('tour')).toHaveAttribute('data-stop', stops[1]!);
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('tour')).toHaveCount(0);

        if (isPhone()) {
          await page.getByRole('link', { name: w.help, exact: true }).first().click();
          await page.getByRole('button', { name: w.again }).click();
          await expect(page.getByTestId('tour')).toBeFocused();
          await shortScreens(page, lang, `${role}-${lang}`);
        }
      }
    } finally {
      for (const c of contexts) await c.close();
      for (const id of made) await api(admin, 'POST', `/api/admin/users/${id}/deactivate`);
    }
  });

  test(`a child is offered the tour on the first visit only, in both layouts (${lang}) @mobile`, async ({ page: admin, browser }) => {
    test.setTimeout(240_000);
    await login(admin, 'admin');
    const contexts: BrowserContext[] = [];
    const made: string[] = [];
    const classes: string[] = [];
    const children: Array<{ id: string; fullName: string }> = [];
    try {
      const years = (await api(admin, 'GET', '/api/admin/years')).body.years as Array<{ id: string; archived: boolean; startsOn: string }>;
      const year = years.filter((y) => !y.archived).sort((a, b) => b.startsOn.localeCompare(a.startsOn))[0]!;
      const english = ((await api(admin, 'GET', '/api/admin/subjects')).body.subjects as Array<{ id: string; name: { en: string }; archived: boolean }>).find((s) => s.name.en === 'English' && !s.archived)!;
      const { page: teacher, id: teacherId } = await newAccount(admin, browser, contexts, made, 'teacher', lang);
      // A new grade-2 class starts with the Simple page, a grade-3 class with the Full one (D-261).
      for (const [layout, grade] of [['simple', 2], ['full', 3]] as const) {
        const cls = await api(admin, 'POST', '/api/admin/classes', { schoolYearId: year.id, name: `${grade}-T${lang}${Date.now() % 10_000}`, grade });
        expect(cls.status).toBe(200);
        classes.push(cls.body.id);
        expect((await api(admin, 'POST', '/api/admin/teaching-contexts', { teacherId, classId: cls.body.id, subjectId: english.id })).status).toBe(200);
        expect((await api(teacher, 'PUT', `/api/teacher/classes/${cls.body.id}/language`, { mainLanguage: lang, secondLanguageEnabled: false })).status).toBe(200);
        const names = ['Ada Kurgu', 'Bora Kurgu'];
        for (const fullName of names) {
          const s = await api(admin, 'POST', '/api/admin/students', { classId: cls.body.id, fullName, allowDuplicateName: true });
          expect(s.status).toBe(200);
          children.push({ id: s.body.id, fullName });
        }
        const [ada, bora] = children.slice(-2) as [(typeof children)[number], (typeof children)[number]];
        const links = (await api(teacher, 'GET', `/api/teacher/classes/${cls.body.id}/student-links`)).body.students as Array<{ id: string; link: { url: string } }>;
        const urlOf = (id: string) => links.find((s) => s.id === id)!.link.url;

        const ctx = await browser.newContext({ ...device(), locale: 'en-GB' });
        contexts.push(ctx);
        await withVoices(ctx);
        const p = await ctx.newPage();
        await p.goto(urlOf(ada.id));
        const offer = p.getByTestId('tour-offer');
        await expect(offer).toBeVisible();
        expect(await seriousViolations(p), `${layout}: offer`).toEqual([]);
        await shot(p, `child-${layout}-${lang}-0-offer`);
        await offer.getByRole('button', { name: w.show }).click();
        const stops = await walk(p, lang, `child-${layout}-${lang}`);
        expect(stops).toEqual(['new-goal', 'tile', 'listen', 'help']);
        await expect(p.locator('#student-screen-title')).toBeFocused();
        await expect(p.locator('#student-screen-title')).toBeInViewport();

        await p.reload();
        await expect(p.locator('#student-screen-title')).toBeVisible();
        await expect(offer).toHaveCount(0);

        // Again from the page's Help, at 200 % text.
        await p.getByRole('button', { name: w.help, exact: true }).click();
        await expect(p.getByTestId('help-panel').getByRole('heading', { level: 1 })).toBeVisible();
        await shot(p, `child-${layout}-${lang}-9-help`);
        expect(await seriousViolations(p), `${layout}: help`).toEqual([]);
        await setTextScale(p, 2);
        await p.getByRole('button', { name: w.childAgain }).click();
        expect(await walk(p, lang, `child-${layout}-${lang}-large`, false)).toEqual(stops);

        await setTextScale(p, 1);

        // With a goal the first stop is the goal. A tile used in mid-tour, and the note is there again on home.
        const goals = (await api(p, 'GET', '/api/student/page')).body.subjects[0].sections.find((s: { key: string }) => s.key === 'goals').data;
        expect((await api(p, 'POST', '/api/student/goals', { subjectId: english.id, categoryId: goals.categories[0].id, text: lang === 'tr' ? 'Her hafta kısa bir kitap okuyacağım.' : 'I will read a short book every week.' })).status).toBe(200);
        await p.reload();
        const again = async () => {
          await p.getByRole('button', { name: w.help, exact: true }).click();
          await p.getByRole('button', { name: w.childAgain }).click();
          await expect(p.getByTestId('tour')).toBeFocused();
        };
        await again();
        const note = p.getByTestId('tour');
        await expect(note).toHaveAttribute('data-stop', 'goal');
        await expect.poll(() => placeProblems(p)).toEqual([]);
        await shot(p, `child-${layout}-${lang}-1-goal`);
        await note.getByRole('button', { name: w.next, exact: true }).click();
        await expect(note).toHaveAttribute('data-stop', 'tile');
        await p.locator('[data-tour="tile"]').click();
        await expect(p.getByTestId('student-back')).toBeVisible();
        await expect(note).toHaveCount(0);
        await p.getByTestId('student-back').click();
        await expect(note).toHaveAttribute('data-stop', 'listen');

        // Listen reads the note, not the page behind it.
        await p.evaluate(() => {
          const said: string[] = [];
          Object.assign(window, { said });
          window.SpeechSynthesisUtterance = class {
            constructor(text: string) {
              said.push(text);
            }
          } as unknown as typeof SpeechSynthesisUtterance;
        });
        const words = [await note.getByRole('heading').innerText(), await note.locator('.cc-tour__text').innerText()];
        await p.getByTestId('student-listen').click();
        await expect.poll(() => p.evaluate(() => (window as unknown as { said: string[] }).said)).toEqual(words);
        await expect(p.getByTestId('student-listen')).toHaveAttribute('aria-pressed', 'true');
        await note.getByRole('button', { name: w.next, exact: true }).click();
        await expect(p.getByTestId('student-listen')).toHaveAttribute('aria-pressed', 'false');
        await p.keyboard.press('Escape');

        if (isPhone()) {
          await again();
          await shortScreens(p, lang, `child-${layout}-${lang}`);
        }

        // The tour's files do not come: Help says so, and the next tap loads all of them, the style too.
        if (layout === 'simple') {
          let lost = true;
          await p.route(/\/assets\/(StudentTour|Tour)-/u, (r) => (lost ? r.abort() : r.continue()));
          await p.reload();
          await p.getByRole('button', { name: w.help, exact: true }).click();
          await p.getByRole('button', { name: w.childAgain }).click();
          await expect(p.getByTestId('help-panel').getByRole('alert')).toBeVisible();
          lost = false;
          await p.getByRole('button', { name: w.childAgain }).click();
          await expect(note).toHaveCSS('position', 'fixed');
          await p.keyboard.press('Escape');
        }

        // The teacher looks at another child's page in their own browser: not a child's first visit.
        const look = await teacher.context().newPage();
        await look.goto(urlOf(bora.id));
        await expect(look.locator('#student-screen-title')).toBeVisible();
        await expect(look.getByTestId('tour-offer')).toHaveCount(0);
        await look.close();
      }
    } finally {
      for (const c of contexts) await c.close();
      for (const s of children) {
        await api(admin, 'POST', `/api/admin/students/${s.id}/deactivate`, {});
        expect.soft((await api(admin, 'POST', `/api/admin/students/${s.id}/erase`, { confirm: s.fullName })).status).toBe(200);
      }
      for (const id of classes) expect.soft((await api(admin, 'POST', `/api/admin/classes/${id}/archive`, {})).status).toBe(200);
      for (const id of made) await api(admin, 'POST', `/api/admin/users/${id}/deactivate`);
    }
  });
}

test('the offer never shows on the classroom board, the lock screen or in classroom mode, nor to a demo account', async ({ page: admin, browser }) => {
  test.setTimeout(120_000);
  await login(admin, 'admin');
  await admin.goto('/admin');
  await expect(admin.getByTestId('admin-home')).toBeVisible();
  await expect(admin.getByTestId('tour-offer')).toHaveCount(0);
  const contexts: BrowserContext[] = [];
  const made: string[] = [];
  try {
    const { page } = await newAccount(admin, browser, contexts, made, 'teacher', 'en');
    expect((await api(page, 'POST', '/api/auth/pin', { currentPassword: PASSWORD, pin: PIN })).status).toBe(200);
    await page.goto('/classroom');
    await expect.poll(async () => (await api(page, 'GET', '/api/auth/me')).body.classroomMode).toBe(true);
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);
    await page.goto('/teacher');
    await expect(page.getByTestId('lock-screen')).toBeVisible();
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);
    expect((await api(page, 'POST', '/api/auth/pin/unlock', { pin: PIN })).status).toBe(200);
    await page.reload();
    await expect(page.getByTestId('teacher-menu')).toBeVisible();
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);
    await page.goto('/help');
    await expect(page.getByTestId('help-tour-off')).toBeVisible();
  } finally {
    for (const c of contexts) await c.close();
    for (const id of made) await api(admin, 'POST', `/api/admin/users/${id}/deactivate`);
  }
});
