/**
 * The Simple layout of the student page (S47c, D-271 to D-273; STU-1, STU-2, GOL-2, GOL-4, UX-2, UX-3,
 * UX-6) on a phone at 375×812, on the demo's
 * class 2-D, which starts Simple as a new grade-2 class does (D-261). Fictional demo data only. 2-D's
 * English settings and its class language are put back in `finally`.
 * - home: big tiles in the teacher's order, no New goal tile, one calm next step without a goal;
 * - New goal in two steps ("Tap a goal first.", "This is my goal"), then the well-done card and OK;
 * - How is it going?: three faces, "Tap a face first.", Write why, no Say why while the school has
 *   voice off, then the card and the goal with the face's word;
 * - Show my work: no tile while no way to show work is on and allowed (the school has photos and voice
 *   off), until the teacher offers Write it; then the way, the box, what is missing, Save my work, the
 *   card and home;
 * - three faces in one row on the phone, five faces with each word inside its button, also in one row
 *   with the top bar in one row on a 320 px phone, in English and Turkish (S47 review);
 * - My achievements and My avatar (no "Make my own", Surprise me; the save ends on the well-done card);
 * - Turkish: "Bütün hedeflerim", "Hedefim bu", "Harikasın";
 * - axe and the h1 focus on every screen, no sideways scroll, also at 200 % text; nothing a child reads
 *   under 14 px and no main action under 56 px (D-268, S47 review).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { api, ensurePin, login, splitWords, studentLinkUrl, studentSizeProblems, withVoices } from './helpers.ts';

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };

async function seriousViolations(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const r = await new AxeBuilder({ page }).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
}
const title = (p: Page) => p.locator('#student-screen-title');
/** No sideways scroll, at 100 % and at 200 % text. */
async function fits(p: Page, what: string) {
  for (const scale of [1, 2]) {
    await p.evaluate((s) => document.documentElement.style.setProperty('--cc-text-scale', String(s)), scale);
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    // What sticks out, named in the failure (a text node too wide for its box counts: its box scrolls).
    const wide = await p.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('body *')]
        .filter((el) => getComputedStyle(el).position !== 'fixed' && (el.getBoundingClientRect().right > 376 || el.scrollWidth > el.clientWidth + 1))
        .slice(0, 10)
        .map((el) => `${el.tagName}.${el.getAttribute('class') ?? ''}`),
    );
    expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${what} at ${scale * 100} % text: ${wide.join(', ')}`).toBeLessThanOrEqual(0);
  }
  await p.evaluate(() => document.documentElement.style.setProperty('--cc-text-scale', '1'));
}
/** The faces' words that stick out of their buttons' padding box (onto or past the border, S47 fifth review). */
const spilled = (faces: Locator) =>
  faces.evaluateAll((els) =>
    els.flatMap((b) => {
      const range = document.createRange();
      range.selectNodeContents(b.querySelector('.cc-student-choice__label')!);
      const [w, box] = [range.getBoundingClientRect(), b.getBoundingClientRect()];
      const left = box.left + b.clientLeft;
      const right = left + b.clientWidth;
      return w.left < left - 0.5 || w.right > right + 0.5 ? [b.textContent] : [];
    }),
  );
/** How many rows these elements take. */
const rows = (l: Locator) => l.evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size);
/** Every button of the top bar starts above the bottom of the first one: one row. */
const barRows = (p: Page) =>
  p.evaluate(() => {
    const buttons = [...document.querySelectorAll('.cc-student__bar .cc-student__pill, .cc-student__bar .cc-student-lang')].map((b) => b.getBoundingClientRect());
    return buttons.some((b) => b.top >= buttons[0]!.bottom) ? 2 : 1;
  });
/** A new screen: its h1 has the focus, nothing serious for axe, no sideways scroll, no text under 14 px and no main action under 56 px (D-268). */
async function screenOk(p: Page, heading: string | RegExp, what: string) {
  await expect(title(p)).toHaveText(heading);
  await expect(title(p)).toBeFocused();
  expect(await seriousViolations(p), what).toEqual([]);
  await fits(p, what);
  expect(await studentSizeProblems(p), what).toEqual([]);
}

test('Simple: big tiles, two-step New goal, three faces, the teacher’s ways and the well-done card, in English and Turkish @mobile', async ({ page, browser }) => {
  test.setTimeout(240_000);
  await login(page, 'english');
  await ensurePin(page);
  const ctx = ((await api(page, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '2-D' && c.subjectName.en === 'English')!;
  const panelPath = `/api/teacher/contexts/${ctx.id}/student-page`;
  const original = (await api(page, 'GET', panelPath)).body.settings;
  expect(original.layout).toBe('simple');
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${ctx.id}/roster`)).body.students as Array<{ id: string; fullName: string }>;
  // One student per project: both projects run against the same demo database.
  const student = roster[test.info().project.name === 'mobile' ? 1 : 0]!;
  const url = await studentLinkUrl(page, ctx.classId, student.id);
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, locale: 'en-GB' });
  // A device voice, so Listen is in the top bar as on a real phone (the 320 px bar check counts it).
  await withVoices(phone);
  const p = await phone.newPage();
  try {
    await p.goto(url);
    const main = p.getByTestId('student-page');
    await expect(main).toHaveAttribute('data-layout', 'simple');
    await expect(p.getByRole('heading', { level: 1, name: `Hello, ${student.fullName}!` })).toBeVisible();
    const tiles = p.getByRole('navigation', { name: 'What do you want to do?' });
    // Show my work is not a tile while no way to show work is on and allowed (the school has photos and voice off).
    await expect(tiles.getByRole('link')).toHaveText(['How is it going?', /My achievements/u, 'My avatar']);
    await expect(tiles.getByRole('link', { name: 'New goal' })).toHaveCount(0);
    expect(await seriousViolations(p)).toEqual([]);
    // A 320 px phone: "My achievements" keeps its long word whole, not "achieve- / ments" (S47 fifth review).
    await p.setViewportSize({ width: 320, height: 812 });
    expect(await splitWords(p, '.cc-student-tile__label')).toEqual([]);
    await p.setViewportSize({ width: 375, height: 812 });
    await fits(p, 'home');

    // ---- New goal: two steps, the button says what is missing, the well-done card.
    await p.getByTestId('student-no-goals').getByRole('button', { name: 'Choose my first goal' }).click();
    await screenOk(p, 'New goal', 'new goal');
    await expect(p.getByText('Step 1 of 2')).toBeVisible();
    await p.getByRole('button', { name: 'Reading' }).click();
    await expect(p.getByText('Step 2 of 2')).toBeVisible();
    await p.getByRole('button', { name: 'This is my goal' }).click();
    await expect(p.getByText('Tap a goal first.')).toBeVisible();
    await p.getByRole('button', { name: 'I will read a short book every week.' }).click();
    expect(await seriousViolations(p)).toEqual([]);
    await p.getByRole('button', { name: 'This is my goal' }).click();
    await expect(main).toHaveAttribute('data-screen', 'done');
    await screenOk(p, `Great job, ${student.fullName}!`, 'well-done card');
    await expect(p.getByTestId('student-done')).toContainText('Goal added!');
    await p.getByTestId('student-done-ok').click();
    await expect(title(p)).toHaveText('My goals');
    await expect(p.getByTestId('student-goal-card')).toHaveCount(1);
    await p.getByTestId('student-back').click();
    await expect(p.getByTestId('student-home-goal')).toContainText('I will read a short book every week.');

    // ---- How is it going?: three faces; Done needs a face; a few words; no Say why while voice is off.
    await tiles.getByRole('link', { name: 'How is it going?' }).click();
    await screenOk(p, 'How is it going?', 'how is it going');
    const faces = p.getByRole('group', { name: 'How is it going?' }).getByRole('button');
    await expect(faces).toHaveText(['Not yet', 'OK', 'Great!']);
    // One row on the phone: no face alone on a second row.
    expect(new Set(await faces.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))).size).toBe(1);
    await p.getByTestId('simple-how-done').click();
    await expect(p.getByText('Tap a face first.')).toBeVisible();
    await p.getByTestId('how-face-5').click();
    await expect(p.getByTestId('how-face-5')).toHaveAttribute('aria-pressed', 'true');
    await expect(p.getByRole('button', { name: 'Say why' })).toHaveCount(0);
    await p.getByRole('button', { name: 'Write why' }).click();
    await expect(p.getByLabel('My words')).toBeFocused();
    await p.getByLabel('My words').fill('I read with my sister every night.');
    expect(await seriousViolations(p)).toEqual([]);
    await fits(p, 'how is it going, words');
    await p.getByTestId('simple-how-done').click();
    await screenOk(p, `Great job, ${student.fullName}!`, 'well-done card after a face');
    await p.getByTestId('student-done-ok').click();
    await expect(title(p)).toHaveText('My goal');
    const written = p.getByTestId('student-goal').locator('li.cc-entry');
    await expect(written.first()).toContainText('Great!');
    await expect(written.first()).toContainText('I read with my sister every night.');
    expect(await seriousViolations(p)).toEqual([]);

    // ---- Five faces: each word stays inside its button.
    expect((await api(page, 'PUT', panelPath, { settings: { ...original, faces: 5 } })).status).toBe(200);
    await p.goto(`${new URL(url).origin}/s`);
    await tiles.getByRole('link', { name: 'How is it going?' }).click();
    const five = p.getByRole('group', { name: 'How is it going?' }).getByRole('button');
    await expect(five).toHaveText(['Not yet', 'A little', 'OK', 'Good', 'Great!']);
    expect(await spilled(five)).toEqual([]);
    await fits(p, 'five faces');
    // A 320 px phone (S47 review): the five faces still in one row, left to right, each word inside its
    // button; Back, Help and EN | TR (and Listen where the device has a voice) in one row.
    await p.setViewportSize({ width: 320, height: 812 });
    expect(await rows(five)).toBe(1);
    expect(await spilled(five)).toEqual([]);
    expect(await barRows(p)).toBe(1);
    await expect(p.getByTestId('student-back')).toHaveAccessibleName('Back');
    await fits(p, 'five faces at 320 px');
    await p.setViewportSize({ width: 375, height: 812 });

    // ---- Show my work once the teacher offers "Write it": the box, what is missing, the card, home.
    const withText = structuredClone(original);
    withText.ways.text = true;
    expect((await api(page, 'PUT', panelPath, { settings: withText })).status).toBe(200);
    await p.goto(`${new URL(url).origin}/s`);
    await tiles.getByRole('link', { name: 'Show my work' }).click();
    await screenOk(p, 'Show my work', 'show my work, ways');
    const form = p.getByTestId('evidence-form');
    await expect(form.getByRole('button')).toHaveText(['Write it']);
    await form.getByRole('button', { name: 'Write it' }).click();
    // One goal: the work is for it, no goal step.
    await expect(form.getByTestId('evidence-for-goal')).toContainText('I will read a short book every week.');
    await expect(form.getByLabel('A few words (you can skip this)')).toHaveCount(0);
    await form.getByRole('button', { name: 'Save my work' }).click();
    await expect(form.getByText('Write a few words first.')).toBeVisible();
    await form.getByLabel('Write about your work').fill('I read three pages to my class.');
    await fits(p, 'show my work, the box');
    await form.getByRole('button', { name: 'Save my work' }).click();
    await screenOk(p, `Great job, ${student.fullName}!`, 'well-done card after work');
    await expect(p.getByTestId('student-done')).toContainText('Your work is saved with this goal.');
    await p.getByTestId('student-done-ok').click();
    await expect(main).toHaveAttribute('data-screen', 'home');

    // ---- My achievements and My avatar.
    await tiles.getByRole('link', { name: /My achievements/u }).click();
    await screenOk(p, 'My achievements', 'achievements');
    // Badge names break between words only, also on a 320 px phone (S47 fifth review).
    await p.setViewportSize({ width: 320, height: 812 });
    expect(await splitWords(p, '.cc-simple-badge strong')).toEqual([]);
    await p.setViewportSize({ width: 375, height: 812 });
    await expect(p.getByTestId('student-achievements')).toHaveAttribute('data-layout', 'simple');
    await expect(p.getByTestId('student-badge-locked')).toHaveCount(2);
    await p.getByTestId('student-back').click();
    await tiles.getByRole('link', { name: 'My avatar' }).click();
    await screenOk(p, 'My avatar', 'avatar');
    await p.getByTestId('avatar-change').click();
    await expect(p.getByTestId('avatar-tab-make')).toHaveCount(0);
    await p.getByTestId('avatar-surprise').click();
    expect(await seriousViolations(p)).toEqual([]);
    await fits(p, 'avatar');
    // The save ends on the well-done card, never a toast (S47 review); OK shows My avatar again.
    await p.getByTestId('avatar-save').click();
    await screenOk(p, `Great job, ${student.fullName}!`, 'well-done card after the avatar');
    await expect(p.getByTestId('student-done')).toContainText('Your avatar is saved.');
    await p.getByTestId('student-done-ok').click();
    await expect(title(p)).toHaveText('My avatar');

    // ---- Turkish: New goal from My goals, "Hedefim bu" and "Harikasın".
    expect((await api(page, 'PUT', `/api/teacher/classes/${ctx.classId}/language`, { mainLanguage: 'tr', secondLanguageEnabled: false })).status).toBe(200);
    await p.goto(`${new URL(url).origin}/s`);
    await expect(p.getByRole('heading', { level: 1, name: `Merhaba, ${student.fullName}!` })).toBeVisible();
    await p.getByRole('link', { name: 'Bütün hedeflerim (1)' }).click();
    await screenOk(p, 'Hedeflerim', 'my goals tr');
    await p.getByRole('button', { name: 'Yeni hedef' }).click();
    await screenOk(p, 'Yeni hedef', 'new goal tr');
    await p.getByRole('button', { name: 'Okuma' }).click();
    await expect(p.getByText('Adım 2 / 2')).toBeVisible();
    await p.locator('.cc-student-choices--list .cc-student-choice').first().click();
    await p.getByRole('button', { name: 'Hedefim bu' }).click();
    await screenOk(p, `Harikasın, ${student.fullName}!`, 'well-done card tr');
    await expect(p.getByTestId('student-done')).toContainText('Hedef eklendi!');
    await p.getByRole('button', { name: 'Tamam' }).click();
    await expect(title(p)).toHaveText('Hedeflerim');
    await expect(p.getByTestId('student-goal-card')).toHaveCount(2);

    // ---- Turkish five faces on a 320 px phone (S47 review): one row, "Harika!" inside its button.
    expect((await api(page, 'PUT', panelPath, { settings: { ...withText, faces: 5 } })).status).toBe(200);
    await p.setViewportSize({ width: 320, height: 812 });
    await p.goto(`${new URL(url).origin}/s`);
    await p.getByRole('navigation', { name: 'Ne yapmak istiyorsun?' }).getByRole('link', { name: 'Nasıl gidiyor?' }).click();
    await p.locator('.cc-student-choices--list .cc-student-choice').first().click();
    const fiveTr = p.getByRole('group', { name: 'Nasıl gidiyor?' }).getByRole('button');
    await expect(fiveTr).toHaveText(['Henüz değil', 'Biraz', 'Fena değil', 'İyi', 'Harika!']);
    expect(await rows(fiveTr)).toBe(1);
    expect(await spilled(fiveTr)).toEqual([]);
    expect(await barRows(p)).toBe(1);
    await fits(p, 'five faces tr at 320 px');
  } finally {
    await api(page, 'PUT', panelPath, { settings: original });
    await api(page, 'PUT', `/api/teacher/classes/${ctx.classId}/language`, { mainLanguage: 'en', secondLanguageEnabled: false });
    await phone.close();
  }
});
