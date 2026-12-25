/**
 * The guided tour (D-359; UX-3, UX-4) for a new teacher, a new administrator and a child on the first visit,
 * in English and Turkish, at 1366×768 and on a phone, also at 200 % text. Every stop: its control is on the
 * screen, marked by the ring and not under the note; the note is inside the screen and has the focus; axe
 * finds nothing serious. The people and the classes are made here (fictional) and are switched off, erased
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
const TEACHER_STOPS = ['setup', 'profile', 'classroom', 'page-reports', 'help'];
const ADMIN_STOPS = ['add-class', 'add-account', 'assignments', 'import', 'help'];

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
        await page.goto(home);
        const offer = page.getByTestId('tour-offer');
        await expect(offer).toBeVisible();
        await expect(page.getByTestId('tour')).toHaveCount(0);
        expect(await seriousViolations(page), `${role}: offer`).toEqual([]);
        await shot(page, `${role}-${lang}-0-offer`);
        await offer.getByRole('button', { name: w.show }).click();
        expect(await walk(page, lang, `${role}-${lang}`)).toEqual(stops);
        await expect(page.locator('h1')).toBeFocused();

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
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('tour')).toHaveCount(0);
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
