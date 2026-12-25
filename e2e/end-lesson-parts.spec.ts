/**
 * End lesson in two parts (D-356; LES-3, SEC-3, SEC-5, PIN-1): the class part, the neutral cover and the
 * teacher part fit the measured classroom displays and a phone in English and Turkish (the main buttons whole
 * on screen, nothing wider than the screen, no broken word, axe), nothing private is on the page before the
 * teacher part, and the whole flow works from the keyboard. Finish later ends the lesson; the teacher menu
 * then offers the teacher part, and what is filled in there is saved. Fictional demo data only.
 * With CC_SHOTS=<folder> it also saves a picture of each part at 1536x703 and on the phone.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { translate, type Locale, type MessageKey } from '../src/shared/i18n/index.ts';
// Every dictionary registered, staff strings included (D-182).
import '../tests/messages.ts';
import { api, bodyText, ensurePin, login, PIN, wordBreaks } from './helpers.ts';

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };
const SIZES = [
  { width: 1536, height: 703, shot: 'display' },
  { width: 1536, height: 864 },
  { width: 1440, height: 787 },
  { width: 1280, height: 720 },
  { width: 390, height: 844, shot: 'phone' },
  { width: 360, height: 640 },
];

async function command(page: Page, type: string, contextId: string, payload: Record<string, unknown> = {}) {
  const lessonId = payload.lessonId as string | undefined;
  const r = await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type, contextId, ...(lessonId ? { lessonId } : {}), payload: { contextId, ...payload } }] });
  expect(r.body.results[0], type).toMatchObject({ ok: true });
  return r.body.results[0].result;
}
async function endActiveLessons(page: Page) {
  for (const l of ((await api(page, 'GET', '/api/classroom/lessons/active')).body?.lessons ?? []) as Array<{ contextId: string; lessonId: string }>) await command(page, 'lesson.end', l.contextId, { lessonId: l.lessonId, steps: {} });
}
const context3A = async (page: Page) => ((await api(page, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;

/** A running lesson of 3-A with a goal and secret students, End lesson open. */
async function openEnd(page: Page, ctx: Ctx, T: (k: MessageKey) => string) {
  const { lessonId } = (await command(page, 'lesson.start', ctx.id, { othersPresent: true, steps: { lessonGoal: { text: 'We can ask and answer three questions about the weather.' } } })) as { lessonId: string };
  await command(page, 'secret.draw', ctx.id, { lessonId });
  await page.goto('/classroom');
  await page.getByRole('button', { name: /^3-A · (English|İngilizce)/u }).first().click();
  await page.getByRole('button', { name: T('lesson.end'), exact: true }).click();
  await expect(page.getByTestId('end-lesson')).toHaveAttribute('data-part', 'class');
  return lessonId;
}

/** Every size: the buttons of this part whole on screen, nothing sideways, no word broken. */
async function checkPart(page: Page, name: string, buttons: string[], arrive?: () => Promise<void>) {
  const flow = page.getByTestId('end-lesson');
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    const where = `${name} at ${size.width}x${size.height}`;
    await page.evaluate(() => window.scrollTo(0, 0));
    await arrive?.();
    for (const [i, b] of buttons.entries()) {
      const button = flow.getByRole('button', { name: b, exact: true });
      // The cover on a phone: its two choices (first) are in view on arrival; the ways back may need a scroll.
      if (arrive && size.width < 600 && i > 1) await button.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await expect(button, `${where}: ${b}`).toBeInViewport({ ratio: 1 });
      expect((await button.boundingBox())!.height, `${where}: ${b}`).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where).toBeLessThanOrEqual(0);
    expect(await wordBreaks(page, '[data-testid="end-lesson"]'), where).toEqual([]);
    if (size.shot && process.env.CC_SHOTS) {
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
      await page.screenshot({ path: path.join(process.env.CC_SHOTS, `${name}-${size.shot}.png`) });
      if (size.shot === 'phone') await page.screenshot({ path: path.join(process.env.CC_SHOTS, `${name}-${size.shot}-full.png`), fullPage: true });
    }
  }
  await page.setViewportSize({ width: 1536, height: 703 });
  expect((await new AxeBuilder({ page }).include('[data-testid="end-lesson"]').analyze()).violations.map((v) => `${name}: ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

for (const lang of ['en', 'tr'] as Locale[]) {
  test(`the class part, the cover and the teacher part fit and keep what is private apart (${lang})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const T = (k: MessageKey) => translate(lang, k);
    const device = await browser.newContext({ viewport: { width: 1536, height: 703 }, hasTouch: true, reducedMotion: 'reduce' });
    const page = await device.newPage();
    await login(page, 'english');
    await ensurePin(page);
    await endActiveLessons(page);
    const ctx = await context3A(page);
    const settings = `/api/teacher/contexts/${ctx.id}`;
    const announce = (await api(page, 'GET', `${settings}/achievements`)).body.settings.announce as string;
    const setLanguage = async (mainLanguage: Locale) => expect((await api(page, 'PUT', `/api/teacher/classes/${ctx.classId}/language`, { mainLanguage, secondLanguageEnabled: false })).status).toBe(200);
    const office = await browser.newContext();
    try {
      await setLanguage(lang);
      expect((await api(page, 'PUT', `${settings}/modules/lessonGoals`, { enabled: true })).status).toBe(200);
      expect((await api(page, 'PUT', `${settings}/achievements/settings`, { contextId: ctx.id, announce: 'endOfLesson' })).status).toBe(200);
      const lessonId = await openEnd(page, ctx, T);
      const flow = page.getByTestId('end-lesson');
      const privateWords = [T('secret.yourRecord'), T('secret.outcome.goal_met'), T('secret.outcome.still_practising'), T('reflection.question'), T('reflection.title'), T('secret.note')];
      const nothingPrivate = async () => {
        const html = await flow.innerHTML();
        for (const w of privateWords) expect(html).not.toContain(w);
      };

      await flow.getByRole('button', { name: T('secret.reveal') }).click();
      await expect(flow.getByTestId('secret-reveal-card')).toHaveCount(2, { timeout: 20_000 });
      await flow.getByRole('radio', { name: T('lessonGoals.outcome.reached') }).click();
      await nothingPrivate();
      await checkPart(page, `${lang}-1-class`, [T('lesson.backToLesson'), T('lesson.toCover')]);

      // From here with the keyboard: the focus starts at the new part's heading each time.
      await flow.getByRole('button', { name: T('lesson.toCover') }).press('Enter');
      await expect(flow).toHaveAttribute('data-part', 'cover');
      await expect(page.getByRole('heading', { name: T('lesson.cover.title') })).toBeFocused();
      await nothingPrivate();
      await expect(flow).not.toContainText('3-A');
      // At every size the cover is reached as a teacher reaches it: from the class part.
      await checkPart(page, `${lang}-2-cover`, [T('lesson.cover.continue'), T('lesson.cover.later'), T('lesson.backToLesson'), T('lesson.toClassPart')], async () => {
        await flow.getByRole('button', { name: T('lesson.toClassPart') }).click();
        await flow.getByRole('button', { name: T('lesson.toCover') }).click();
        await expect(flow).toHaveAttribute('data-part', 'cover');
      });

      await page.getByRole('heading', { name: T('lesson.cover.title') }).focus();
      await page.keyboard.press('Tab');
      await expect(flow.getByRole('button', { name: T('lesson.cover.continue') })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(flow).toHaveAttribute('data-part', 'teacher');
      await expect(flow.getByRole('heading', { level: 2 })).toBeFocused();
      await expect(flow.getByRole('heading', { level: 2 })).toBeInViewport({ ratio: 1 });
      const records = flow.getByTestId('secret-records').getByTestId('secret-reveal-card');
      await records.first().getByRole('radio', { name: T('secret.outcome.goal_met') }).click();
      await expect(records.first().getByRole('radio', { name: T('secret.outcome.goal_met') })).toHaveAttribute('aria-checked', 'true');
      await checkPart(page, `${lang}-3-teacher`, [T('lesson.backToLesson'), T('lesson.toClassPart'), T('lesson.saveAndEnd')]);

      // Back to the class part and the cover: Finish later. The lesson ends; the display names no answer.
      await flow.getByRole('button', { name: T('lesson.toClassPart') }).click();
      await expect(flow.getByRole('radio', { name: T('lessonGoals.outcome.reached') })).toHaveAttribute('aria-checked', 'true');
      await flow.getByRole('button', { name: T('lesson.toCover') }).click();
      await flow.getByRole('button', { name: T('lesson.cover.later') }).click();
      await expect(page.getByTestId('lesson-summary')).toBeVisible();
      await expect(page.getByTestId('summary-teacher-part')).toHaveText(T('summary.teacherPart.later'));
      await expect(page.getByTestId('summary-goal')).toContainText(T('lessonGoals.outcome.reached'));
      expect(await bodyText(page)).not.toContain(T('secret.outcome.goal_met'));

      // Later, in the teacher area: the waiting part, with the result recorded in class, and Save.
      const o = await office.newPage();
      await login(o, 'english');
      expect((await api(o, 'PATCH', '/api/auth/preferences', { locale: lang })).status).toBe(200);
      await api(o, 'POST', '/api/auth/pin/unlock', { pin: PIN });
      await o.goto('/teacher');
      const notice = o.getByTestId('lesson-notice-to-finish').filter({ hasText: '3-A' }).first();
      await expect(notice).toBeVisible();
      if (process.env.CC_SHOTS) await o.screenshot({ path: path.join(process.env.CC_SHOTS, `${lang}-4-notice.png`) });
      await notice.getByRole('link', { name: T('lessonNotice.finish') }).click();
      const late = o.getByTestId('end-lesson');
      await expect(late.getByRole('heading', { level: 2 })).toBeFocused();
      await expect(late.locator('[data-step]')).toHaveCount(2);
      const lateCards = late.getByTestId('secret-reveal-card');
      await expect(lateCards.first().getByRole('radio', { name: T('secret.outcome.goal_met') })).toHaveAttribute('aria-checked', 'true');
      await lateCards.nth(1).getByRole('radio', { name: T('secret.outcome.still_practising') }).click();
      await late.getByRole('radio', { name: T('reflection.rating.3') }).click();
      await late.getByLabel(T('reflection.note')).last().fill('Start with the weather song');
      if (process.env.CC_SHOTS) await o.screenshot({ path: path.join(process.env.CC_SHOTS, `${lang}-5-fill-in.png`), fullPage: true });
      expect((await new AxeBuilder({ page: o }).include('[data-testid="end-lesson"]').analyze()).violations.map((v) => v.id)).toEqual([]);
      await late.getByRole('button', { name: T('common.save'), exact: true }).click();
      await expect(o.getByTestId('lesson-summary')).toContainText('Start with the weather song');
      const rounds = (await api(o, 'GET', `${settings}/secret/history`)).body.rounds as Array<{ lessonId: string; selections: Array<{ outcome: string | null }> }>;
      expect(rounds.find((r) => r.lessonId === lessonId)!.selections.map((x) => x.outcome).sort()).toEqual(['goal_met', 'still_practising']);
      await o.goto('/teacher');
      await expect(o.getByTestId('teacher-menu')).toBeVisible();
      await expect(o.getByTestId('lesson-notice-to-finish')).toHaveCount(0);
    } finally {
      await endActiveLessons(page);
      const reset = await browser.newContext();
      const r = await reset.newPage();
      await login(r, 'english');
      await api(r, 'PATCH', '/api/auth/preferences', { locale: 'en' });
      await api(r, 'PUT', `${settings}/achievements/settings`, { contextId: ctx.id, announce });
      await api(r, 'PUT', `${settings}/modules/lessonGoals`, { enabled: false });
      await api(r, 'PUT', `/api/teacher/classes/${ctx.classId}/language`, { mainLanguage: 'en', secondLanguageEnabled: false });
      await reset.close();
      await office.close();
      await device.close();
    }
  });
}
