/** D-375 (LES-3, SEC-3, SEC-5, PIN-1): End Lesson on one page at display and phone sizes,
 * including fit, keyboard, axe, 200% text, double taps and legacy fill-in. CC_SHOTS saves demo screenshots.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { translate, type Locale, type MessageKey } from '../src/shared/i18n/index.ts';
// Every dictionary registered, staff strings included (D-182).
import '../tests/messages.ts';
import { api, readyEndSave, ensurePin, login, PIN, setTextScale, wordBreaks } from './helpers.ts';

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };
const SIZES = [
  { width: 1536, height: 703, shot: 'display' },
  { width: 1536, height: 864 },
  { width: 1440, height: 787 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 375, height: 812, shot: 'phone' },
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
  await expect(page.getByTestId('end-lesson')).toBeVisible();
  return lessonId;
}

/**
 * Everything on the page, also hidden and in accessible names, except the Quote of the day: its words are not ours, and
 * "Good manners …" or "İyi bir soru …" holds the word for a rating. Only that one element is left out.
 */
const pageHtml = (page: Page) =>
  page.evaluate(() => {
    const copy = document.body.cloneNode(true) as HTMLElement;
    for (const q of copy.querySelectorAll('[data-testid="quote-of-the-day"]')) q.remove();
    return copy.innerHTML;
  });

/**
 * After a new window or text size: the page has laid itself out, and no button has moved for six frames. Two frames are
 * not enough: the spacing of a card can follow the new width a moment later. A page that never comes to rest fails here.
 */
const laidOut = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done, fail) => {
        const places = () => [...document.querySelectorAll('button')].map((b) => b.getBoundingClientRect()).map((r) => [r.x, r.y, r.width, r.height].join()).join(' ');
        const from = performance.now();
        let last = places();
        let still = 0;
        const look = () => {
          const now = places();
          still = now === last ? still + 1 : 0;
          last = now;
          if (still >= 6) done();
          else if (performance.now() - from > 5000) fail(new Error('the buttons of the page never came to rest'));
          else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }),
  );

/** Tab through the whole page: the focused control is never under the pinned buttons. */
async function tabNeverHidden(page: Page, where: string) {
  await laidOut(page);
  await page.getByTestId('end-lesson').getByRole('heading', { level: 2 }).focus();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const flow = document.querySelector('[data-testid="end-lesson"]')!;
      if (!flow.contains(el)) return null;
      const bar = flow.querySelector('.cc-end-actions')!;
      // Where only the main button is pinned, the other buttons of the row are controls like any other.
      const pinned = getComputedStyle(bar).display === 'contents' ? bar.querySelector('.cc-push-right')! : bar;
      if (pinned.contains(el)) return { name: el.textContent, hidden: false };
      // A switch keeps its real input out of sight: its label is what is seen.
      const box = (el.closest('label') ?? el).getBoundingClientRect();
      const top = pinned.getBoundingClientRect().top;
      return { name: `${el.getAttribute('aria-label') || el.textContent || el.tagName} (${Math.round(box.top)} to ${Math.round(box.bottom)}, pinned from ${Math.round(top)}, margin ${getComputedStyle(el).scrollMarginBottom})`, hidden: box.bottom > top + 1 };
    });
    if (!at) return;
    expect(at.hidden, `${where}: focus on "${at.name}" is under the pinned buttons`).toBe(false);
  }
}

/** The same on tablets, small laptops and phones with text up to 130 %, where the buttons no longer fit in one row; what is pinned stays small. */
async function tabNeverHiddenSmall(page: Page, where: string) {
  for (const [width, height] of [[1024, 768], [820, 1180], [768, 1024], [390, 844], [360, 640]] as const) {
    await page.setViewportSize({ width, height });
    for (const scale of [1, 1.15, 1.3]) {
      await setTextScale(page, scale);
      const at = `${where} at ${width}x${height}, text ${Math.round(scale * 100)} %`;
      await tabNeverHidden(page, at);
      const pinned = await page.evaluate(() => {
        const bar = document.querySelector('[data-testid="end-lesson"] .cc-end-actions')!;
        return (getComputedStyle(bar).display === 'contents' ? bar.querySelector('.cc-push-right')! : bar).getBoundingClientRect().height;
      });
      expect(pinned / height, `${at}: the share of the pinned buttons`).toBeLessThan(0.2);
    }
  }
  await setTextScale(page, 1);
  await page.setViewportSize({ width: 1536, height: 703 });
}

/** Every size: the buttons of this page whole on screen, nothing sideways, no word broken. */
async function checkPart(page: Page, name: string, buttons: string[]) {
  const flow = page.getByTestId('end-lesson');
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    const where = `${name} at ${size.width}x${size.height}`;
    await laidOut(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    // Where the buttons do not fit in one row (a phone), the main one (the last) is pinned and in view at once; the ways back follow the steps.
    const mainOnly = (await flow.getAttribute('data-pinned')) === 'main';
    if (size.width >= 1024) expect(mainOnly, `${where}: every button is pinned`).toBe(false);
    if (mainOnly) await expect(flow.getByRole('button', { name: buttons.at(-1)!, exact: true }), `${where}: the main button without a scroll`).toBeInViewport({ ratio: 1 });
    for (const [i, b] of buttons.entries()) {
      const button = flow.getByRole('button', { name: b, exact: true });
      if (mainOnly && i < buttons.length - 1) await button.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await expect(button, `${where}: ${b}`).toBeInViewport({ ratio: 1 });
      expect((await button.boundingBox())!.height, `${where}: ${b}`).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where).toBeLessThanOrEqual(0);
    expect(await wordBreaks(page, '[data-testid="end-lesson"]'), where).toEqual([]);
    if (mainOnly) await page.evaluate(() => window.scrollTo(0, 0));
    if (size.shot && process.env.CC_SHOTS) {
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
      await page.screenshot({ path: path.join(process.env.CC_SHOTS, `${name}-${size.shot}.png`) });
      await page.screenshot({ path: path.join(process.env.CC_SHOTS, `${name}-${size.shot}-full.png`), fullPage: true });
    }
  }
  await page.setViewportSize({ width: 1536, height: 703 });
  expect((await new AxeBuilder({ page }).include('[data-testid="end-lesson"]').analyze()).violations.map((v) => `${name}: ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

for (const lang of ['en', 'tr'] as Locale[]) {
  test(`@mobile one End Lesson page fits before and after the reveal (${lang})`, async ({ browser }) => {
    test.setTimeout(420_000);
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
      // Older open or offline pages can still submit null. Seed three old rows, plus one with a saved result.
      for (let i = 0; i < 3; i++) {
        const { lessonId } = (await command(page, 'lesson.start', ctx.id, { othersPresent: true })) as { lessonId: string };
        await command(page, 'lesson.end', ctx.id, { lessonId, steps: { reflection: null } });
      }
      const { lessonId: legacy } = (await command(page, 'lesson.start', ctx.id, { othersPresent: true })) as { lessonId: string };
      await command(page, 'secret.draw', ctx.id, { lessonId: legacy });
      const round = (await command(page, 'secret.reveal', ctx.id, { lessonId: legacy })) as { selections: Array<{ selectionId: string; answerRevision: string | null }> };
      const first = round.selections[0]!;
      await command(page, 'lesson.end', ctx.id, { lessonId: legacy, steps: {
        reflection: null, secretStudents: { outcomes: [{ selectionId: first.selectionId, expectedRevision: first.answerRevision, outcome: 'goal_met' }] },
      } });
      const lessonId = await openEnd(page, ctx, T);
      const flow = page.getByTestId('end-lesson');
      const main = T('lesson.saveAndEnd');
      const buttons = [T('lesson.backToLesson'), main];
      const order = () => flow.locator('[data-step]').evaluateAll((els) => els.map((el) => el.getAttribute('data-step')));
      const classSteps = ['secretStudents', 'assistantThanks', 'achievementsWellDone', 'lessonGoal'];
      const records = flow.getByTestId('secret-records');
      const note = 'Start with the weather song';
      const largeText = async (name: string) => {
        await setTextScale(page, 2);
        for (const size of SIZES) {
          const where = `${name} at 200 % and ${size.width}x${size.height}`;
          await page.setViewportSize({ width: size.width, height: size.height });
          await laidOut(page);
          await page.evaluate(() => window.scrollTo(0, 0));
          const button = flow.getByRole('button', { name: main, exact: true });
          await flow.getByRole('heading', { level: 2 }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
          await expect(button, where).toBeInViewport({ ratio: 1 });
          expect((await button.boundingBox())!.height / size.height, where).toBeLessThan(0.3);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where).toBeLessThanOrEqual(0);
          if (size.shot && process.env.CC_SHOTS) await page.screenshot({ path: path.join(process.env.CC_SHOTS, `${name}-200-${size.shot}.png`) });
        }
        await page.setViewportSize({ width: 1536, height: 703 });
        await tabNeverHidden(page, `${name} at 200 %`);
        await setTextScale(page, 1);
      };

      await expect.poll(order).toEqual([...classSteps, 'reflection']);
      await expect(records).toHaveCount(0);
      await expect(flow).not.toContainText(T('secret.yourRecord'));
      await expect(flow.getByTestId('secret-reveal-card')).toHaveCount(0);
      await checkPart(page, `${lang}-before-reveal`, buttons);
      await tabNeverHidden(page, `${lang} before reveal`);
      await tabNeverHiddenSmall(page, `${lang} before reveal`);
      await largeText(`${lang}-before-reveal`);

      await flow.getByRole('button', { name: T('secret.reveal') }).click();
      await expect(flow.getByTestId('secret-reveal').getByTestId('secret-reveal-card')).toHaveCount(2, { timeout: 20_000 });
      await expect.poll(order).toEqual([...classSteps, 'secret-records', 'reflection']);
      await expect(flow.getByTestId('end-lesson-actions').getByRole('button')).toHaveCount(2);
      await records.getByRole('radio', { name: T('secret.outcome.goal_met') }).first().click();
      await expect(records.getByRole('radio', { name: T('secret.outcome.goal_met') }).first()).toHaveAttribute('aria-checked', 'true');
      await flow.getByRole('radio', { name: T('lessonGoals.outcome.reached') }).click();
      await flow.getByRole('radio', { name: T('reflection.rating.3') }).click();
      await flow.locator('[data-step="reflection"]').getByLabel(T('reflection.note')).fill(note);
      await checkPart(page, `${lang}-after-reveal`, buttons);
      await tabNeverHidden(page, `${lang} after reveal`);
      await tabNeverHiddenSmall(page, `${lang} after reveal`);
      await largeText(`${lang}-after-reveal`);

      await (await readyEndSave(flow.getByRole('button', { name: main, exact: true }))).press('Enter');
      await expect(page.getByTestId('lesson-summary')).toBeVisible();
      await expect(page.getByTestId('summary-reflection')).toHaveText(T('save.saved'));
      await expect(page.getByTestId('summary-goal')).toContainText(T('lessonGoals.outcome.reached'));
      for (const word of [T('secret.outcome.goal_met'), T('reflection.rating.3'), note]) expect(await pageHtml(page)).not.toContain(word);
      const board = (await api(page, 'GET', `/api/classroom/lessons/${lessonId}/summary`)).body;
      expect(board).not.toHaveProperty('reflection');

      // Only the old rows are waiting; their saved results and fill-in still work.
      const o = await office.newPage();
      await o.setViewportSize({ width: 1366, height: 768 });
      await login(o, 'english');
      expect((await api(o, 'PATCH', '/api/auth/preferences', { locale: lang })).status).toBe(200);
      await api(o, 'POST', '/api/auth/pin/unlock', { pin: PIN });
      await o.goto('/teacher');
      const waiting = o.getByTestId('lesson-notice-to-finish');
      await expect(waiting).toHaveCount(4);
      await expect(o.getByTestId('teacher-menu').getByRole('link').first()).toBeInViewport({ ratio: 1 });
      const notice = waiting.filter({ has: o.locator(`a[href*="${legacy}"]`) });
      await expect(notice).toContainText('3-A');
      if (process.env.CC_SHOTS) await o.screenshot({ path: path.join(process.env.CC_SHOTS, `${lang}-4-notice.png`) });
      await notice.getByRole('link', { name: T('lessonNotice.finish') }).click();
      const late = o.getByTestId('end-lesson');
      await expect(late.getByRole('heading', { level: 2 })).toBeFocused();
      await expect(late.locator('[data-step]')).toHaveCount(2);
      const lateCards = late.getByTestId('secret-reveal-card');
      await expect(lateCards.first().getByRole('radio', { name: T('secret.outcome.goal_met') })).toHaveAttribute('aria-checked', 'true');
      await lateCards.nth(1).getByRole('radio', { name: T('secret.outcome.still_practising') }).click();
      await late.getByRole('radio', { name: T('reflection.rating.3') }).click();
      await late.locator('[data-step="reflection"]').getByLabel(T('reflection.note')).fill('Start with the weather song');
      if (process.env.CC_SHOTS) await o.screenshot({ path: path.join(process.env.CC_SHOTS, `${lang}-5-fill-in.png`), fullPage: true });
      expect((await new AxeBuilder({ page: o }).include('[data-testid="end-lesson"]').analyze()).violations.map((v) => v.id)).toEqual([]);
      await (await readyEndSave(late.getByRole('button', { name: T('common.save'), exact: true }))).click();
      await expect(o.getByTestId('lesson-summary')).toContainText('Start with the weather song');
      const rounds = (await api(o, 'GET', `${settings}/secret/history`)).body.rounds as Array<{ lessonId: string; selections: Array<{ outcome: string | null }> }>;
      expect(rounds.find((r) => r.lessonId === legacy)!.selections.map((x) => x.outcome).sort()).toEqual(['goal_met', 'still_practising']);
      expect(rounds.find((r) => r.lessonId === lessonId)!.selections.map((x) => x.outcome)).toContain('goal_met');
      expect((await api(o, 'GET', `/api/teacher/lessons/${lessonId}/summary`)).body.reflection).toEqual({ rating: 3, note });
      await o.goto('/teacher');
      await expect(o.getByTestId('teacher-menu')).toBeVisible();
      await expect(waiting).toHaveCount(3);
      // Leave it empty asks first.
      for (let left = 3; left > 0; left--) {
        await waiting.first().getByRole('button', { name: T('lessonNotice.leaveEmpty') }).click();
        await expect(waiting.first().getByTestId('inline-confirm')).toContainText(T('lessonNotice.leaveEmptyConfirm'));
        await expect(waiting).toHaveCount(left);
        if (left === 3 && process.env.CC_SHOTS) await o.screenshot({ path: path.join(process.env.CC_SHOTS, `${lang}-6-leave-empty.png`) });
        await waiting.first().getByRole('button', { name: T('lessonNotice.leaveEmpty') }).click();
        await expect(waiting).toHaveCount(left - 1);
      }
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

for (const lang of ['en', 'tr'] as Locale[]) {
  test(`lesson records saved on a locked screen are never lost: the PIN right there, or Try again in the teacher area (${lang})`, async ({ browser }) => {
    test.setTimeout(120_000);
    const T = (k: MessageKey) => translate(lang, k);
    const device = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    const page = await device.newPage();
    const NOTE = 'Weather song again tomorrow';
    try {
      await login(page, 'english');
      await ensurePin(page);
      await endActiveLessons(page);
      const ctx = await context3A(page);
      await api(page, 'PATCH', '/api/auth/preferences', { locale: lang });
      // The classroom screen speaks the language of the class.
      expect((await api(page, 'PUT', `/api/teacher/classes/${ctx.classId}/language`, { mainLanguage: lang, secondLanguageEnabled: false })).status).toBe(200);
      const waitingLesson = async () => {
        const { lessonId } = (await command(page, 'lesson.start', ctx.id, { othersPresent: true })) as { lessonId: string };
        await command(page, 'secret.draw', ctx.id, { lessonId });
        await command(page, 'lesson.end', ctx.id, { lessonId, steps: { secretStudents: {}, reflection: null } });
        return lessonId;
      };
      const unlock = async () => {
        await page.getByLabel(T('pin.enter')).fill(PIN);
        await page.getByRole('button', { name: T('pin.unlock'), exact: true }).click();
      };
      /** The fill-in page in classroom mode, answered, and Save after the screen was locked elsewhere. */
      const saveLocked = async (lessonId: string, note = NOTE) => {
        await page.goto('/classroom');
        await expect(page.getByTestId('classroom-shell')).toBeVisible();
        await page.goto('/teacher');
        await unlock();
        await page.getByTestId('teacher-menu').locator(`a[href*="${lessonId}"]`).click();
        const flow = page.getByTestId('end-lesson');
        await flow.getByTestId('secret-reveal-card').first().getByRole('radio', { name: T('secret.outcome.goal_met') }).click();
        await flow.getByRole('radio', { name: T('reflection.rating.3') }).click();
        await flow.locator('[data-step="reflection"]').getByLabel(T('reflection.note')).fill(note);
        expect((await api(page, 'POST', '/api/auth/lock', {})).status).toBe(200);
        await (await readyEndSave(flow.getByRole('button', { name: T('common.save'), exact: true }))).click();
        await expect(flow.getByRole('alert')).toContainText(T('error.LESSON_FILL_IN_LOCKED'));
        return flow;
      };
      const saved = async (lessonId: string) => {
        const r = (await api(page, 'GET', `/api/teacher/lessons/${lessonId}/summary`)).body;
        expect(r).toMatchObject({ teacherPart: 'saved', reflection: { rating: 3, note: NOTE } });
        const rounds = (await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/secret/history`)).body.rounds as Array<{ lessonId: string; selections: Array<{ outcome: string | null }> }>;
        expect(rounds.find((x) => x.lessonId === lessonId)!.selections.map((x) => x.outcome)).toContain('goal_met');
      };
      const tray = page.getByRole('region', { name: T('attention.title').replace(/\s*\(.*$/u, '') });

      // 1. Unlock right there: the answers stay on the page and are saved.
      const first = await waitingLesson();
      const flow = await saveLocked(first);
      const unlockSave = flow.getByRole('button', { name: T('lessonFillIn.unlockSave') });
      await expect(unlockSave).toBeInViewport({ ratio: 1 });
      const [button, bar] = [(await unlockSave.boundingBox())!, (await flow.getByTestId('end-lesson-actions').boundingBox())!];
      expect(button.y + button.height, 'Unlock and save is not under the pinned buttons').toBeLessThanOrEqual(bar.y);
      if (process.env.CC_SHOTS) await page.screenshot({ path: path.join(process.env.CC_SHOTS, `${lang}-7-locked-save.png`) });
      await flow.getByRole('button', { name: T('lessonFillIn.unlockSave') }).click();
      await expect(page.getByTestId('pin-dialog')).toBeVisible();
      await unlock();
      await expect(page.getByTestId('lesson-summary')).toContainText(NOTE);
      await saved(first);
      // The refused entry is gone with it, on the classroom screen too.
      await page.goto('/classroom');
      await expect(page.getByTestId('classroom-shell')).toBeVisible();
      await page.getByRole('button', { name: /^3-A · (English|İngilizce)/u }).first().click();
      await expect(page.getByTestId('no-lesson')).toBeVisible();
      await expect(page.getByTestId('no-lesson')).toContainText('3-A');
      await expect(tray).toHaveCount(0);

      // Where the controls of the classroom screen stand without an entry, at the display's and a phone's size.
      const sizes = [{ width: 1536, height: 703 }, { width: 390, height: 844 }];
      const places = async (name: string) => {
        const out = [];
        for (const size of sizes) {
          await page.setViewportSize(size);
          await laidOut(page);
          out.push(await page.getByRole('button', { name, exact: true }).boundingBox());
        }
        return out;
      };
      const openClass = async () => {
        await page.goto('/classroom');
        // (The screen speaks the language of the class that is open.)
        await page.getByRole('button', { name: /^3-A · (English|İngilizce)/u }).first().click();
      };
      const note = page.getByTestId('outbox-locked-note');

      // 2. She corrects the note, saves again (still locked) and leaves the page: one line on the classroom screen,
      // nothing to press on it, no answer, and the buttons do not move.
      const second = await waitingLesson();
      await openClass();
      await expect(page.getByTestId('no-lesson')).toBeVisible();
      const x = (b: Array<{ x: number; width: number; height: number } | null>) => b.map((p) => p && [p.x, p.width, p.height]);
      const quiet = await places(T('lesson.start'));
      await page.setViewportSize({ width: 1280, height: 800 });
      const again = await saveLocked(second, 'A first try');
      await again.locator('[data-step="reflection"]').getByLabel(T('reflection.note')).fill(NOTE);
      await (await readyEndSave(again.getByRole('button', { name: T('common.save'), exact: true }))).click();
      await expect(again.getByRole('alert')).toContainText(T('error.LESSON_FILL_IN_LOCKED'));
      await openClass();
      await expect(note).toHaveText(T('lessonFillIn.lockedBoard'));
      await expect(note.getByRole('button')).toHaveCount(0);
      await expect(tray).toHaveCount(0);
      // The quote of any day may hold one of these words: today's always does, and only the quote may.
      const quote = page.getByTestId('quote-of-the-day').locator('blockquote');
      await quote.evaluate((el, word) => (el.firstChild!.nodeValue = `${word}: ${el.textContent}`), T('reflection.rating.3'));
      await expect(quote).toContainText(T('reflection.rating.3'));
      const html = await pageHtml(page);
      for (const word of [NOTE, 'A first try', T('secret.outcome.goal_met'), T('reflection.rating.3')]) expect(html).not.toContain(word);
      const withNote = await places(T('lesson.start'));
      expect(x(withNote)).toEqual(x(quiet));
      expect(withNote[0]!.y, 'the note moves nothing on the display').toBe(quiet[0]!.y);
      for (const size of sizes) {
        await page.setViewportSize(size);
        await laidOut(page);
        const [n, b] = [(await note.boundingBox())!, (await page.getByTestId('no-lesson').boundingBox())!];
        expect(n.y, 'the note stands below the start card').toBeGreaterThanOrEqual(b.y + b.height);
        if (process.env.CC_SHOTS) await page.screenshot({ path: path.join(process.env.CC_SHOTS, `${lang}-8-board-note-${size.width}.png`) });
      }
      // On the board of a running lesson there is no box at all.
      const { lessonId: running } = (await command(page, 'lesson.start', ctx.id, { othersPresent: true })) as { lessonId: string };
      await openClass();
      await expect(page.getByTestId('lesson-dashboard')).toBeVisible();
      for (const size of sizes) {
        await page.setViewportSize(size);
        await expect(note).toHaveCount(0);
        await expect(tray).toHaveCount(0);
        if (process.env.CC_SHOTS) await page.screenshot({ path: path.join(process.env.CC_SHOTS, `${lang}-8-lesson-${size.width}.png`) });
      }
      await command(page, 'lesson.end', ctx.id, { lessonId: running, steps: {} });
      await page.setViewportSize({ width: 1280, height: 800 });

      // After the PIN the teacher menu has one entry, the corrected one. Deleting it asks first.
      await page.goto('/teacher');
      await unlock();
      await expect(tray.getByRole('listitem')).toHaveCount(1);
      await expect(tray).toContainText(T('lessonFillIn.lockedRetry'));
      await tray.getByRole('button', { name: T('lessonFillIn.deleteKept') }).click();
      await expect(tray.getByTestId('inline-confirm')).toContainText(T('lessonFillIn.deleteKeptConfirm'));
      await expect(tray.getByRole('button', { name: T('attention.retry') })).toHaveCount(0);
      if (process.env.CC_SHOTS) await page.screenshot({ path: path.join(process.env.CC_SHOTS, `${lang}-9-menu-delete.png`) });
      await page.waitForTimeout(800);
      await tray.getByRole('button', { name: T('common.cancel') }).click();
      if (process.env.CC_SHOTS) await page.screenshot({ path: path.join(process.env.CC_SHOTS, `${lang}-9-menu-tray.png`) });
      // A double press (250 ms) on Delete answers, then on Cancel, neither sends nor deletes: the entry stays as it is.
      const doublePress = async (name: string) => {
        const b = (await tray.getByRole('button', { name }).boundingBox())!;
        const at = [b.x + b.width / 2, b.y + b.height / 2] as const;
        await page.mouse.click(...at);
        await page.waitForTimeout(250);
        await page.mouse.click(...at);
        await page.waitForTimeout(800);
        await expect(tray.getByRole('listitem')).toHaveCount(1);
        await expect(tray).toContainText(T('lessonFillIn.lockedRetry'));
      };
      for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(size);
        await laidOut(page);
        await tray.scrollIntoViewIfNeeded();
        await doublePress(T('lessonFillIn.deleteKept'));
        await expect(tray.getByTestId('inline-confirm')).toBeVisible();
        await doublePress(T('common.cancel'));
        if (await tray.getByTestId('inline-confirm').isVisible()) await tray.getByRole('button', { name: T('common.cancel') }).click();
      }
      await page.setViewportSize({ width: 1280, height: 800 });
      // Locked again meanwhile: Try again asks for the PIN right there, then the corrected text is saved.
      expect((await api(page, 'POST', '/api/auth/lock', {})).status).toBe(200);
      await tray.getByRole('button', { name: T('attention.retry') }).click();
      await expect(page.getByTestId('pin-dialog')).toBeVisible();
      await unlock();
      await expect(tray).toHaveCount(0);
      await expect(page.locator(`a[href*="${second}"]`)).toHaveCount(0);
      await saved(second);
    } finally {
      await endActiveLessons(page);
      const reset = await browser.newContext();
      const r = await reset.newPage();
      await login(r, 'english');
      await api(r, 'PATCH', '/api/auth/preferences', { locale: 'en' });
      const ctx = await context3A(r);
      await api(r, 'PUT', `/api/teacher/classes/${ctx.classId}/language`, { mainLanguage: 'en', secondLanguageEnabled: false });
      await reset.close();
      await device.close();
    }
  });
}

test('@mobile the kept-reflection warning does not change when any face is chosen', async ({ page }) => {
  const T = (key: MessageKey) => translate('en', key);
  await login(page, 'english');
  await ensurePin(page);
  await endActiveLessons(page);
  const ctx = await context3A(page);
  const { lessonId } = (await command(page, 'lesson.start', ctx.id, { othersPresent: true })) as { lessonId: string };
  const open = async () => {
    await page.goto('/classroom');
    await page.getByRole('button', { name: /^3-A · English/u }).first().click();
    await page.getByRole('button', { name: T('lesson.end'), exact: true }).click();
    return page.getByTestId('end-lesson');
  };
  try {
    const flow = await open();
    await flow.getByRole('radio', { name: T('reflection.rating.3') }).click();
    await page.route('**/api/commands', async (route) => {
      const commands = route.request().postDataJSON().commands as Array<{ opId: string; type: string; lessonId: string }>;
      const end = commands.find((op) => op.type === 'lesson.end' && op.lessonId === lessonId);
      if (!end) return route.continue();
      expect(commands).toHaveLength(1);
      await route.fulfill({ json: { results: [{ opId: end.opId, ok: false, replayed: false,
        error: { code: 'CONFLICT', reason: 'END_STEP_DISABLED', step: 'secretStudents', message: 'Refused' } }] } });
    });
    await (await readyEndSave(flow.getByRole('button', { name: T('lesson.saveAndEnd') }))).click();
    await expect(flow.getByTestId('end-lesson-refused')).toBeVisible();

    await open(); // A fresh page must not restore the refused rating onto the display.
    const warning = flow.getByTestId('end-kept-in-teacher-menu');
    const faces = flow.getByRole('radiogroup', { name: T('reflection.question') }).getByRole('radio');
    await expect(faces).toHaveCount(4);
    await expect(flow.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(warning).toHaveText(T('lessonFillIn.keptReflectionInTeacherMenu'));
    for (const face of await faces.all()) {
      await face.click();
      await expect(face).toHaveAttribute('aria-checked', 'true');
      await expect(warning).toHaveText(T('lessonFillIn.keptReflectionInTeacherMenu'));
    }
  } finally {
    await page.unroute('**/api/commands');
    await endActiveLessons(page);
  }
});

for (const gap of [150, 300, 'delayed input'] as const) {
  test(`@mobile two presses on the board's End lesson do not save (${typeof gap === 'number' ? `${gap} ms apart` : gap})`, async ({ browser }, testInfo) => {
    const viewport = testInfo.project.name === 'mobile' ? { width: 390, height: 844 } : { width: 1536, height: 703 };
    const device = await browser.newContext({ viewport, hasTouch: true, reducedMotion: 'reduce' });
    const page = await device.newPage();
    try {
      await login(page, 'english');
      await ensurePin(page);
      await endActiveLessons(page);
      const ctx = await context3A(page);
      const { lessonId } = (await command(page, 'lesson.start', ctx.id, { othersPresent: true })) as { lessonId: string };
      await page.goto('/classroom');
      await page.getByRole('button', { name: /^3-A · English/u }).first().click();
      const end = page.getByRole('button', { name: translate('en', 'lesson.end'), exact: true });
      await expect(end).toBeInViewport({ ratio: 1 });
      const b = (await end.boundingBox())!;
      const x = b.x + b.width / 2;
      const y = b.y + b.height / 2;
      let sent = 0;
      await page.route('**/api/commands', async (route) => {
        const { commands } = route.request().postDataJSON() as { commands: Array<{ type: string }> };
        sent += commands.filter((cmd) => cmd.type === 'lesson.end').length;
        await route.continue();
      });
      const flow = page.getByTestId('end-lesson');
      const save = flow.getByRole('button', { name: translate('en', 'lesson.saveAndEnd'), exact: true });
      if (typeof gap === 'number') {
        await page.touchscreen.tap(x, y);
        await page.waitForTimeout(gap); // The interval between the two taps, not a wait for the UI.
        await page.touchscreen.tap(x, y);
      } else {
        // Do not rely on the machine being slow enough to miss the guard. Date the second press
        // before the page opens, then deliver it after the slowed renderer is ready.
        const cdp = await device.newCDPSession(page);
        try {
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
          const timestamp = await page.evaluate(() => (performance.timeOrigin + performance.now()) / 1000);
          await page.mouse.click(x, y);
          await readyEndSave(save);
          await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1, timestamp });
          await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1, timestamp });
        } finally {
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
        }
      }
      await expect(flow).toBeVisible();
      await expect(save).toBeEnabled();
      // Make sure the second tap really was over Save, and that it did not send an end.
      expect(await save.evaluate((button, point) => button.contains(document.elementFromPoint(point.x, point.y)), { x, y })).toBe(true);
      const active = await api(page, 'GET', '/api/classroom/lessons/active');
      expect(active.body.lessons).toEqual(expect.arrayContaining([expect.objectContaining({ lessonId })]));
      expect(sent).toBe(0);
      await (await readyEndSave(save)).click();
      await expect(page.getByTestId('lesson-summary')).toBeVisible();
      expect(sent).toBe(1);
    } finally {
      await endActiveLessons(page);
      await device.close();
    }
  });
}

for (const c of [
  { width: 390, height: 844, scale: 1.25 },
  { width: 390, height: 844, scale: 2 },
  { width: 1024, height: 768, scale: 2 },
]) {
  test(`@mobile a double tap saves an empty reflection once (${c.width}x${c.height}, text ${c.scale * 100} %)`, async ({ browser }) => {
    test.setTimeout(120_000);
    const T = (k: MessageKey) => translate('en', k);
    const device = await browser.newContext({ viewport: { width: c.width, height: c.height }, hasTouch: true, reducedMotion: 'reduce' });
    const page = await device.newPage();
    try {
      await login(page, 'english');
      await ensurePin(page);
      await endActiveLessons(page);
      const ctx = await context3A(page);
      const { lessonId } = (await command(page, 'lesson.start', ctx.id, { othersPresent: true })) as { lessonId: string };
      await page.goto('/classroom');
      await page.getByRole('button', { name: /^3-A · English/u }).first().click();
      await page.getByRole('button', { name: T('lesson.end'), exact: true }).click();
      await setTextScale(page, c.scale);
      const flow = page.getByTestId('end-lesson');
      const save = flow.getByRole('button', { name: T('lesson.saveAndEnd'), exact: true });
      let sent = 0;
      await page.route('**/api/commands', async (route) => {
        const commands = route.request().postDataJSON() as { commands: Array<{ type: string; payload: unknown }> };
        for (const cmd of commands.commands) if (cmd.type === 'lesson.end') {
          sent++;
          expect(cmd.payload).toMatchObject({ steps: { reflection: { rating: null, note: null } } });
        }
        await route.continue();
      });
      await (await readyEndSave(save)).scrollIntoViewIfNeeded();
      const b = (await save.boundingBox())!;
      const tap = () => page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      await tap();
      await tap();
      await expect(page.getByTestId('summary-reflection')).toHaveText(T('save.saved'));
      expect(sent).toBe(1);
      const board = (await api(page, 'GET', `/api/classroom/lessons/${lessonId}/summary`)).body;
      expect(board).toMatchObject({ teacherPart: 'saved' });
      expect(board).not.toHaveProperty('reflection');
      await page.unroute('**/api/commands');
      await api(page, 'POST', '/api/auth/pin/unlock', { pin: PIN });
      const notices = (await api(page, 'GET', '/api/teacher/lesson-notices')).body;
      expect(notices.toFinish.map((lesson: { lessonId: string }) => lesson.lessonId)).not.toContain(lessonId);
    } finally {
      await endActiveLessons(page);
      await device.close();
    }
  });
}
