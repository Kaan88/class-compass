/**
 * Class Points end to end (S38a, D-219, D-220, D-226; CPT-1 … CPT-10). Fictional demo data only; every
 * setting this file changes (the module, the layout) is put back.
 * - One dock button "Points and achievements" opens ONE give screen (tabs Points | Achievements); with
 *   only Class Points on the button is "Give points" and there are no tabs.
 * - Choose a child, tap a plus rule and a minus rule: result line, "Given this lesson" (minus with the
 *   name), Undo; the card's points mark and its 30-second change line (icon, sign and words).
 * - "Everyone here" gives a group; the Achievements tab still gives a badge.
 * - S45 (D-234, D-235): the Class Points box is separate from the give button (a layout stored before S45 keeps
 *   its box and gets the button), fits one row of the board without a scroll bar at the classroom sizes, and the
 *   give screen shows each child's total and changes a child's character.
 * - Teacher area: the rules editor and the class overview (reset, take back).
 * - A phone gives a point too (@mobile).
 */
import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import JSZip from 'jszip';
import sharp from 'sharp';
import { api, ensurePin, login } from './helpers.ts';

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };
const context3A = async (page: Page) =>
  ((await api(page, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;

async function endActiveLessons(page: Page) {
  const active = await api(page, 'GET', '/api/classroom/lessons/active');
  for (const l of (active.body?.lessons ?? []) as Array<{ contextId: string; lessonId: string }>) {
    await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.end', contextId: l.contextId, lessonId: l.lessonId, payload: { contextId: l.contextId, lessonId: l.lessonId, steps: {} } }] });
  }
}

type ModuleSetting = { module: string; enabled: boolean; config: Record<string, unknown> | null };
const modulesOf = async (page: Page, contextId: string) => (await api(page, 'GET', `/api/teacher/contexts/${contextId}/modules`)).body.modules as ModuleSetting[];
async function setModule(page: Page, contextId: string, module: string, enabled: boolean) {
  const cur = (await modulesOf(page, contextId)).find((m) => m.module === module);
  expect((await api(page, 'PUT', `/api/teacher/contexts/${contextId}/modules/${module}`, { enabled, config: cur?.config ?? null })).status).toBe(200);
}

async function startLesson(page: Page, contextId: string, late: readonly string[] = []) {
  const attendance = late.map((studentId) => ({ studentId, status: 'late' as const }));
  const r = await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.start', contextId, payload: { contextId, othersPresent: true, attendance } }] });
  expect(r.body.results[0].ok).toBe(true);
}

/**
 * Lesson-start attendance is the day's attendance (ACC-8): Late children stay Late in every later lesson of the class
 * today, also in later specs that share the server. Put them back (no daily mark) while the lesson still runs.
 */
async function clearDaily(page: Page, contextId: string, studentIds: readonly string[]) {
  const active = (await api(page, 'GET', '/api/classroom/lessons/active')).body.lessons as Array<{ contextId: string; lessonId: string }>;
  const lessonId = active.find((l) => l.contextId === contextId)?.lessonId;
  if (!lessonId) return;
  const commands = studentIds.map((studentId) => ({ opId: randomUUID(), type: 'attendance.setDaily', contextId, lessonId, payload: { contextId, lessonId, studentId, status: null } }));
  const r = await api(page, 'POST', '/api/commands', { commands });
  expect(r.body.results.every((x: { ok: boolean }) => x.ok), JSON.stringify(r.body.results)).toBe(true);
}

/** The board's own dock button, also on a phone where the dock folds behind "More". */
async function openGiveScreen(page: Page, testId = 'dock-classPoints') {
  const button = page.getByTestId(testId);
  if (!(await button.isVisible())) await page.getByTestId('dock-more').click();
  await button.click();
  const view = page.getByTestId('dock-view-classPoints');
  await expect(view).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  return view;
}

const cardOf = (page: Page, name: string) => page.locator('.cc-student-card', { has: page.getByRole('button', { name }) });

/**
 * Every card's and every + button's box on the board, relative to the student grid (S46, D-242, CPT-10: the corner tag
 * and the "just got" line are drawn over the card, so nothing moves while they come and go).
 */
const boardBoxes = (p: Page) =>
  p.evaluate(() => {
    const g = document.querySelector('.cc-student-grid')!.getBoundingClientRect();
    return [...document.querySelectorAll('.cc-student-card, .cc-student-card__add')].map((e) => {
      const r = e.getBoundingClientRect();
      return [r.left - g.left, r.top - g.top, r.width, r.height];
    });
  });
function expectSameBoxes(a: number[][], b: number[][], what: string) {
  expect(b.length, what).toBe(a.length);
  const moved = a.flatMap((box, i) => (box.some((v, j) => Math.abs(v - b[i]![j]!) > 0.5) ? [`${i}: ${box.map(Math.round).join(',')} -> ${b[i]!.map(Math.round).join(',')}`] : []));
  expect(moved, what).toEqual([]);
}

async function enterBoard(page: Page) {
  await page.goto('/classroom');
  await page.getByRole('button', { name: /3-A · English/ }).first().click();
  await expect(page.getByTestId('lesson-dashboard')).toBeVisible();
}

/** The classroom display runs in its own browser context, so the teacher session that changes settings through the API never enters classroom mode (no PIN lock on its later calls). */
async function displayPage(browser: Browser) {
  const context = await browser.newContext({ viewport: test.info().project.name === 'mobile' ? { width: 412, height: 915 } : { width: 1920, height: 1080 }, hasTouch: true, isMobile: test.info().project.name === 'mobile' });
  const p = await context.newPage();
  await login(p, 'english');
  return { context, p };
}

test('one Points and achievements button: give plus and minus points, Undo, Everyone here; the card shows the total and the 30-second line; the Achievements tab still gives a badge @mobile', async ({ page, browser }) => {
  test.setTimeout(180_000);
  await login(page, 'english');
  await ensurePin(page);
  await endActiveLessons(page);
  const ctx = await context3A(page);
  const original = await modulesOf(page, ctx.id);
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${ctx.id}/roster`)).body.students as Array<{ id: string; fullName: string }>;
  const mobile = test.info().project.name === 'mobile';
  const [first, second] = [roster[mobile ? 12 : 3]!, roster[mobile ? 13 : 4]!];
  await setModule(page, ctx.id, 'achievements', true);
  await setModule(page, ctx.id, 'classPoints', true);
  // The server is shared with the other specs: count from the child's total at the start.
  const base = ((await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/class-points`)).body.students as Array<{ id: string; total: number }>).find((x) => x.id === first.id)!.total;
  const words = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;
  await startLesson(page, ctx.id);
  const { context: displayCtx, p: d } = await displayPage(browser);
  try {
    await enterBoard(d);
    // S46 (D-242): the corner is kept while Class Points is on, whatever the totals; the boxes before anything is given.
    await expect(d.locator('.cc-student-grid')).toHaveAttribute('data-corner', '');
    await d.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    const before = await boardBoxes(d);
    // CPT-9 (D-226): one button, named after both; the Achievements button is gone while Class Points is on.
    await expect(d.getByTestId('dock-classPoints')).toContainText(/Points and achievements/);
    await expect(d.getByTestId('dock-achievements')).toHaveCount(0);

    const view = await openGiveScreen(d);
    await expect(view.getByRole('tab', { name: 'Points' })).toHaveAttribute('aria-selected', 'true');
    await expect(view.getByRole('tab', { name: 'Achievements' })).toBeVisible();
    const screen = view.getByTestId('points-screen');
    // Two framed groups, plus first; nothing is given until a child is chosen.
    const plusRule = screen.getByTestId('points-plus').getByTestId('points-rule').filter({ hasText: 'Raised hand' });
    const minusRule = screen.getByTestId('points-minus').getByTestId('points-rule').filter({ hasText: 'Did not listen' });
    await expect(plusRule).toBeDisabled();
    await expect(minusRule).toContainText('−1');

    // A plus point, a minus point: the result line, the list of this lesson (the minus with the name), the total.
    await screen.locator('label', { hasText: first.fullName }).getByTestId('points-student').check();
    await plusRule.click();
    await expect(screen.getByTestId('points-result')).toContainText(`${first.fullName}: +1 Raised hand`);
    await screen.locator('label', { hasText: first.fullName }).getByTestId('points-student').check();
    await minusRule.click();
    // The receipt of a minus is neutral (no name, no rule); the named line is in the list below (rule 7 exception, D-220).
    await expect(screen.getByTestId('points-result')).toContainText('Saved.');
    await expect(screen.getByTestId('points-result')).not.toContainText(first.fullName);
    const lines = screen.getByTestId('points-given-line');
    await expect(lines).toHaveCount(2);
    await expect(lines.first()).toContainText(`${first.fullName}: −1 Did not listen`);
    await expect(lines.first()).toHaveAttribute('data-sign', 'minus');

    // Undo of a give: the point and its line go.
    await screen.locator('label', { hasText: second.fullName }).getByTestId('points-student').check();
    await plusRule.click();
    await expect(lines).toHaveCount(3);
    await screen.getByTestId('points-undo-last').click();
    await expect(lines).toHaveCount(2);
    await expect(screen.getByTestId('points-result')).toContainText('Points taken back');

    // "Everyone here" with the +2 rule.
    await screen.getByTestId('points-everyone').check();
    await expect(screen.getByTestId('points-picked')).toContainText(/\d+ chosen/);
    await screen.getByTestId('points-plus').getByTestId('points-rule').filter({ hasText: 'Great idea' }).click();
    await expect(lines).toHaveCount(3);
    await expect(lines.first()).toContainText('Great idea');

    // The give screen itself (children ticked, plus and minus groups, the list of this lesson): axe, and each
    // rule button has an accessible name that holds the rule and its value in words (no label on a <strong>).
    await expect(view.getByTestId('points-given-line').first()).toBeVisible();
    await expect(screen.getByRole('button', { name: /^Great idea,? plus 2 points$/ })).toBeVisible();
    await expect(screen.getByRole('button', { name: /^Did not listen,? minus 1 point$/ })).toBeVisible();
    const giveAxe = await new AxeBuilder({ page: d }).include('[data-testid="points-screen"]').analyze();
    expect(giveAxe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

    // The Achievements tab keeps its own behaviour (the panel of the old Achievements button).
    await view.getByRole('tab', { name: 'Achievements' }).click();
    await expect(view.getByTestId('achievements-panel')).toBeVisible();
    await expect(view.getByTestId('achievements-give')).toBeEnabled();
    // The combined tab really gives a badge: choose a child and a badge, confirm, the celebration names the child, the note names the badge.
    await view.getByTestId('achievements-give').click();
    const award = d.getByTestId('achievements-dialog');
    await award.locator('label', { hasText: second.fullName }).getByTestId('achievements-student').check();
    // The server is shared with the other specs: pick a badge this child does not hold yet (a held one gives no moment).
    const held = new Set(((await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/students/${second.id}/achievements`)).body.awards as Array<{ name: { en?: string }; revokedAt: number | null }>).filter((x) => !x.revokedAt).map((x) => x.name.en));
    const badgeNames = (await award.getByTestId('achievements-badge').locator('strong').allInnerTexts()).map((x) => x.trim());
    const freeAt = badgeNames.findIndex((n) => !held.has(n));
    expect(freeAt, 'a badge the child does not hold').toBeGreaterThanOrEqual(0);
    const badge = award.getByTestId('achievements-badge').nth(freeAt);
    const badgeName = badgeNames[freeAt]!;
    await badge.click();
    await award.getByTestId('achievements-confirm').click();
    const moment = d.getByTestId('achievements-moment');
    await expect(moment.getByTestId('achievements-moment-names')).toContainText(second.fullName);
    await moment.getByTestId('achievements-moment-close').click();
    await expect(view.getByTestId('achievements-note')).toContainText(badgeName);
    await view.getByTestId('achievements-undo').first().click();
    const mix = await new AxeBuilder({ page: d }).include('[data-testid="dock-view-classPoints"]').analyze();
    expect(mix.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
    await view.getByTestId('dialog-close').click();
    await expect(view).toHaveCount(0);

    // The card (S46, D-242, CPT-10): the total is a star tag in the corner (first was +1 −1 +2 = 2), the last change a band
    // over the counter row for 30 seconds. A whole-class give and a minus moved nothing on the board.
    const card = cardOf(d, first.fullName);
    const tag = card.locator('.cc-student-card__tag');
    await expect(tag).toHaveAttribute('aria-label', `Class points: ${base + 2}`);
    await expect(tag).toHaveText(String(base + 2));
    // The last give was the +2 for everyone; the minus line (30 seconds) was before it and is replaced, the plus line is not a minus.
    const band = card.locator('.cc-student-card__just-got');
    await expect(band).toHaveAttribute('aria-label', '+2 Great idea');
    await expect(band).toHaveAttribute('data-sign', 'plus');
    expect(await band.evaluate((e) => getComputedStyle(e).pointerEvents)).toBe('none');
    if (test.info().project.name !== 'mobile') {
      // At 1920 × 1080 the band has room for the rule's words: shown whole inside it, on lines of whole words (review, CPT-10).
      const bandWords = band.locator('.cc-student-card__just-got-words');
      await expect(bandWords).toBeVisible();
      await expect(bandWords).toHaveText('Great idea');
      // Inside the band's padding box, where its `overflow: hidden` clips, not its border box: words reaching into the strong
      // border are cut there (seventh review). The border widths come from the computed style, so a fractional band is exact.
      const pb = await band.evaluate((e) => {
        const r = e.getBoundingClientRect();
        const cs = getComputedStyle(e);
        const [t, rt, b, l] = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].map(parseFloat) as [number, number, number, number];
        return { left: r.left + l, top: r.top + t, right: r.right - rt, bottom: r.bottom - b };
      });
      const wb = (await bandWords.boundingBox())!;
      expect(
        wb.x >= pb.left - 0.5 && wb.y >= pb.top - 0.5 && wb.x + wb.width <= pb.right + 0.5 && wb.y + wb.height <= pb.bottom + 0.5,
        `the words inside the band's padding box (${JSON.stringify({ wb, pb })})`,
      ).toBe(true);
      // The total in the corner is near the name's size (the mockup's 16 px beside a 19 px name), not a footnote (review).
      const px = (l: typeof tag) => l.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      expect(await px(tag)).toBeGreaterThanOrEqual(0.8 * (await px(card.getByTestId('student-card-name'))));
    }
    await d.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    expectSameBoxes(before, await boardBoxes(d), 'cards and + buttons while the lines show');
    // The band never covers the + button, and a tap on the + while the band shows records a reminder.
    const add = card.locator('.cc-student-card__add');
    if (await add.count()) {
      const [b, a] = [await band.boundingBox(), await add.boundingBox()];
      expect(b!.x + b!.width <= a!.x + 0.5 || b!.y + b!.height <= a!.y + 0.5 || a!.y + a!.height <= b!.y + 0.5, 'the band is beside the + button').toBe(true);
      const count = card.getByTestId('student-count');
      const was = Number(await count.textContent());
      // A double tap: the first is recorded, the second refused, and its notice ("Already counted – tap again…") is seen,
      // never under the band, which covers the count and the meter only (third review, D-242).
      await add.dblclick();
      await expect(count).toHaveText(String(was + 1));
      const notice = card.locator('.cc-student-card__notice');
      await expect(notice).toBeVisible();
      await expect
        .poll(async () => {
          const [n, b2] = [await notice.boundingBox(), await band.boundingBox()];
          return Boolean(n && b2 && Math.min(n.x + n.width, b2.x + b2.width) - Math.max(n.x, b2.x) > 0.5 && Math.min(n.y + n.height, b2.y + b2.height) - Math.max(n.y, b2.y) > 0.5);
        }, { timeout: 2_000 })
        .toBe(false);
    }
    // Nothing on the board shows a child's earlier minus points (rule 7, D-220): after 30 seconds no change line remains.
    await expect(d.locator('.cc-student-card__just-got')).toHaveCount(0, { timeout: 45_000 });
    await expect(d.locator('.cc-lesson-board, [data-testid="lesson-dashboard"]').first()).not.toContainText('Did not listen');
    // The + tap's double-tap notice is a passing line under the count (deliberately outside the shape): measured after it went.
    await expect(d.locator('.cc-student-card__notice')).toHaveCount(0, { timeout: 15_000 });
    expectSameBoxes(before, await boardBoxes(d), 'cards and + buttons after the lines went');

    // The tapped student card: the total only, never a minus.
    await card.getByTestId('student-card-name').click();
    const dialog = d.getByRole('dialog');
    await expect(dialog.getByTestId('class-card-points')).toHaveText(words(base + 2));
    await expect(dialog).not.toContainText('Did not listen');
    await expect(dialog).not.toContainText('−1');
  } finally {
    await displayCtx.close();
    await endActiveLessons(page);
    for (const m of original.filter((x) => x.module === 'classPoints' || x.module === 'achievements')) await api(page, 'PUT', `/api/teacher/contexts/${ctx.id}/modules/${m.module}`, { enabled: m.enabled, config: m.config });
  }
});

test('CPT-12: a character step opens its picture from the giving display; taking the reward away restores the avatar', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, 'english');
  await ensurePin(page);
  await endActiveLessons(page);
  const ctx = await context3A(page);
  const original = (await modulesOf(page, ctx.id)).find((m) => m.module === 'classPoints')!;
  const base = `/api/teacher/contexts/${ctx.id}/class-points`;
  const lib = '/api/teacher/class-points/characters';
  const teacher = await teacherPage(browser);
  const display = await displayPage(browser);
  const mirror = await displayPage(browser);
  let stepId: string | undefined;
  let restorePicture: { path: string; picture: Record<string, unknown> } | undefined;
  let batch: { contextId: string; lessonId: string; batchId: string } | undefined;
  const axe = async (p: Page, testId: string) => {
    const result = await new AxeBuilder({ page: p }).include(`[data-testid="${testId}"]`).analyze();
    expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  };
  try {
    await setModule(page, ctx.id, 'classPoints', true);
    await startLesson(page, ctx.id);
    const lessonId = ((await api(page, 'GET', '/api/classroom/lessons/active')).body.lessons as Array<{ lessonId: string }>)[0]!.lessonId;
    const steps = (await api(page, 'GET', `${base}/steps`)).body.steps as Array<{ id: string; threshold: number; archived: boolean; pictureIds: string[] }>;
    const totals = (await api(page, 'GET', base)).body.students as Array<{ id: string; fullName: string; total: number }>;
    const highest = Math.max(...totals.map((s) => s.total)); // The test step must not quietly grant rewards to other children.
    expect(steps.some((s) => !s.archived && s.threshold === highest + 1)).toBe(false);
    const choices = (id: string) => `/api/classroom/contexts/${ctx.id}/class-points/characters/students/${id}?lessonId=${lessonId}`;
    let child: (typeof totals)[number] | undefined;
    for (const student of totals.filter((s) => s.total === highest)) {
      if ((await api(page, 'GET', choices(student.id))).body.current === null) {
        child = student;
        break;
      }
    }
    if (!child) {
      // An earlier spec may have given the top children a character already: bring a child without one up to the highest total with plain gives, so this test needs nothing from other specs.
      const rules = (await api(page, "GET", `/api/teacher/contexts/${ctx.id}/class-points/rules`)).body.rules as Array<{ id: string; value: number; label: { en?: string } }>;
      const raisedHand = rules.find((r) => r.label.en === "Raised hand")!;
      for (const student of [...totals].sort((a, b) => b.total - a.total)) {
        if ((await api(page, "GET", choices(student.id))).body.current !== null) continue;
        for (let t = student.total; t < highest; t++) {
          await api(page, "POST", "/api/commands", { commands: [{ opId: randomUUID(), type: "classPoints.give", contextId: ctx.id, lessonId, payload: { contextId: ctx.id, lessonId, ruleId: raisedHand.id, ruleValue: raisedHand.value, studentIds: [student.id] } }] });
        }
        child = { ...student, total: highest };
        break;
      }
    }
    expect(child).toBeDefined();
    const { id: studentId, fullName, total } = child!;
    const picture = ((await api(page, 'GET', lib)).body.pictures as Array<{ id: string; name: { en: string }; starting: boolean; archived: boolean }>)
      .find((p) => p.starting && !p.archived && !steps.some((s) => s.pictureIds.includes(p.id)))!;
    const picturePath = `${lib}/pictures/${picture.id}`;
    restorePicture = { path: picturePath, picture };
    expect((await api(page, 'PATCH', picturePath, { ...picture, starting: false })).status).toBe(200);
    expect((await api(page, 'GET', choices(studentId))).body.options).not.toContainEqual({ id: picture.id, name: picture.name });

    await teacher.p.setViewportSize({ width: 375, height: 812 });
    await teacher.p.goto(`/teacher/class-points-steps?contextId=${ctx.id}`);
    await teacher.p.getByTestId('points-step-add').click();
    const editor = teacher.p.getByTestId('points-step-dialog');
    await editor.getByLabel('Points', { exact: true }).fill(String(total + 1));
    await editor.getByRole('combobox').selectOption('character');
    await expect(editor.getByTestId('points-step-save')).toBeDisabled();
    await editor.getByRole('checkbox', { name: picture.name.en }).check();
    expect(await editor.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await axe(teacher.p, 'points-step-dialog');
    const [saved] = await Promise.all([
      teacher.p.waitForResponse((r) => r.url().endsWith(`${base}/steps`) && r.request().method() === 'POST' && r.ok()),
      editor.getByTestId('points-step-save').click(),
    ]);
    const { step, quietly } = await saved.json();
    stepId = step.id as string;
    expect(quietly).toBe(0);
    expect(step.pictureIds).toEqual([picture.id]);

    await Promise.all([enterBoard(display.p), enterBoard(mirror.p)]);
    const view = await openGiveScreen(display.p);
    const give = view.getByTestId('points-screen');
    await give.locator('label', { hasText: fullName }).getByTestId('points-student').check();
    const [gave] = await Promise.all([
      display.p.waitForResponse((r) => r.url().endsWith('/api/commands') && r.request().postDataJSON()?.commands?.some((c: { type: string }) => c.type === 'classPoints.give')),
      give.getByTestId('points-plus').getByTestId('points-rule').filter({ hasText: 'Raised hand' }).click(),
    ]);
    const { results } = await gave.json();
    expect(results[0].ok).toBe(true);
    batch = { contextId: ctx.id, lessonId, batchId: results[0].result.batchId as string };
    const local = display.p.getByTestId('step-celebration');
    const remote = mirror.p.getByTestId('step-celebration');
    const character = '[data-testid="step-celebration-step"][data-kind="character"]';
    await expect(local.locator(character)).toContainText(fullName);
    await expect(local.getByRole('button', { name: 'Later' })).toBeVisible();
    await expect(remote.locator(character)).toBeVisible({ timeout: 20_000 });
    // The celebrating board offers the choice too (the child may walk up to it); untouched, its card still closes by itself (D-223 second review).
    await expect(remote.getByRole('button', { name: 'Choose now', exact: true })).toBeVisible();
    await expect(remote.getByRole('button', { name: 'Later', exact: true })).toBeVisible();
    await display.p.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    await axe(display.p, 'step-celebration');
    await local.getByRole('button', { name: 'Choose now', exact: true }).click();
    await expect(local.getByRole('heading', { name: 'Choose a character', exact: true })).toBeFocused();
    const option = local.getByRole('button', { name: picture.name.en, exact: true });
    await expect.poll(() => option.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512);
    await axe(display.p, 'step-celebration');
    await option.click();
    await local.getByRole('button', { name: 'This one!' }).click();
    await expect(local).toHaveCount(0);
    await expect(remote).toHaveCount(0, { timeout: 15_000 });
    if (await view.isVisible()) await view.getByTestId('dialog-close').click();
    const replacement = cardOf(display.p, fullName).locator('[data-avatar="replacement"] img');
    await expect(replacement).toHaveAttribute('src', new RegExp(picture.id, 'u'));

    await teacher.p.goto(`/teacher/class-points?contextId=${ctx.id}`);
    const reward = teacher.p.getByTestId('points-student-row').filter({ hasText: fullName })
      .getByTestId('points-reward').filter({ hasText: `${total + 1} ${total === 0 ? 'point' : 'points'}: New characters` });
    await expect(reward).toContainText(picture.name.en);
    await reward.getByTestId('points-reward-take').click();
    await teacher.p.getByTestId('points-take-reason').getByRole('textbox').fill('Fictional agreement');
    await teacher.p.getByTestId('points-take-confirm').click();
    await expect(reward.getByTestId('points-reward-taken')).toBeVisible();
    await expect(replacement).toHaveCount(0, { timeout: 15_000 });
  } finally {
    if (batch) await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'classPoints.undo', contextId: batch.contextId, lessonId: batch.lessonId, payload: batch }] });
    await endActiveLessons(page);
    if (stepId) await api(page, 'POST', `/api/teacher/class-points/steps/${stepId}/archive`, { archived: true });
    if (restorePicture) await api(page, 'PATCH', restorePicture.path, restorePicture.picture);
    await api(page, 'PUT', `/api/teacher/contexts/${ctx.id}/modules/classPoints`, { enabled: original.enabled, config: original.config });
    await Promise.all([teacher.context.close(), display.context.close(), mirror.context.close()]);
  }
});

test('S45 items 1-4: Class Points alone: the "Give points" button and the box are two things (a layout stored before S45 migrates); the box fits its row; the give screen shows totals and changes a character', async ({ page, browser }) => {
  test.skip(test.info().project.name === 'mobile', 'checked once, on the display project');
  test.setTimeout(240_000);
  await login(page, 'english');
  await ensurePin(page);
  await endActiveLessons(page);
  const ctx = await context3A(page);
  const original = await modulesOf(page, ctx.id);
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${ctx.id}/roster`)).body.students as Array<{ id: string; fullName: string }>;
  const child = roster[5]!;
  await setModule(page, ctx.id, 'achievements', false);
  await setModule(page, ctx.id, 'classPoints', true);
  // What a teacher stored BEFORE S45: the strip as a box next to the counters under the key `classPoints`
  // (row 2: focus 4, counters 4, the strip 4) and no give button of its own in the dock.
  const boxed = {
    version: 1,
    rows: [
      { h: 3, boxes: [{ key: 'routine', w: 8 }, { key: 'core.timer', w: 4 }] },
      { h: 1, boxes: [{ key: 'focus', w: 4 }, { key: 'counters', w: 4 }, { key: 'classPoints', w: 4 }] },
      { h: 7, boxes: [{ key: 'core.students', w: 12 }] },
      { h: 1, boxes: [{ key: 'core.dock', w: 12 }] },
    ],
    dock: ['attendance', 'assistant', 'secret', 'groups', 'homework', 'achievements'],
  };
  const saved = await api(page, 'PUT', '/api/teacher/classroom-layout', { contextId: ctx.id, applyTo: 'class', layout: boxed });
  expect(saved.status).toBe(200);
  // Served as today's: the box she placed is the Class Points box, the give button is in the dock.
  expect(saved.body.layout.rows[1].boxes.map((b: { key: string }) => b.key)).toEqual(['focus', 'counters', 'classPointsBoard']);
  expect(saved.body.layout.dock).toContain('classPoints');
  await startLesson(page, ctx.id);
  const { context: displayCtx, p: d } = await displayPage(browser);
  try {
    await enterBoard(d);
    const strip = d.getByTestId('points-strip');
    await expect(strip).toBeVisible();
    await expect(strip.getByTestId('points-strip-last')).toContainText('No points given in this lesson yet');
    // Two things: the box has no button; the dock has the give button under its own name.
    await expect(strip.getByRole('button')).toHaveCount(0);
    await expect(d.locator('.cc-lesson-box[data-box="classPointsBoard"]')).toBeVisible();
    await expect(d.getByTestId('dock-classPoints')).toContainText('Give points');
    const stripAxe = await new AxeBuilder({ page: d }).include('[data-testid="points-strip"]').analyze();
    expect(stripAxe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
    const view = await openGiveScreen(d);
    await expect(view.getByRole('tab')).toHaveCount(0);
    const boxAxe = await new AxeBuilder({ page: d }).include('[data-testid="dock-view-classPoints"]').analyze();
    expect(boxAxe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

    // Item 3: every child has a total, from 0 up. Item 1: every child has a button that changes the character.
    const row = view.getByTestId('points-child').filter({ hasText: child.fullName });
    await expect(view.getByTestId('points-child-total')).toHaveCount(roster.length);
    // The server is shared with the other specs: the number is the child's total there now.
    const totals = (await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/class-points`)).body.students as Array<{ id: string; total: number }>;
    const totalOf = (id: string) => totals.find((x) => x.id === id)!.total;
    await expect(row.getByTestId('points-child-total')).toContainText(`Class points: ${totalOf(child.id)}`);
    // The name is never broken letter by letter: its line is at least as wide as its longest word needs.
    const nameFits = await view.evaluate((el) => [...el.querySelectorAll<HTMLElement>('.cc-points__child-name')].every((n) => n.scrollWidth <= n.clientWidth + 1 && n.getBoundingClientRect().height < 80));
    expect(nameFits).toBe(true);
    const change = row.getByRole('button', { name: `Change character: ${child.fullName}` });
    const size = await change.boundingBox();
    expect(Math.min(size!.width, size!.height)).toBeGreaterThanOrEqual(44); // a touch target
    await change.click();
    await expect(view.getByTestId('points-choosing-name')).toHaveText(child.fullName);
    const options = view.locator('.cc-character-choices button');
    await expect(options.first()).toBeVisible();
    const picked = (await options.first().innerText()).trim();
    await options.first().click();
    await view.getByRole('button', { name: 'This one!' }).click();
    // Back on the list, with the chosen character as the child's picture there and on the board card.
    await expect(row.locator('img')).toBeVisible();
    expect(picked.length).toBeGreaterThan(0);

    // A plus to three children with a long rule name, then the box: the line fits its one row, no scroll bar, no cut word.
    for (const s3 of roster.slice(0, 3)) await view.getByTestId('points-child').filter({ hasText: s3.fullName }).getByTestId('points-student').check();
    await view.getByTestId('points-plus').getByTestId('points-rule').first().click();
    await expect(view.getByTestId('points-child').filter({ hasText: roster[0]!.fullName }).getByTestId('points-child-total')).not.toContainText(`Class points: ${totalOf(roster[0]!.id)}`);
    await view.locator('label', { hasText: child.fullName }).getByTestId('points-student').check();
    await view.getByTestId('points-minus').getByTestId('points-rule').filter({ hasText: 'Did not listen' }).click();
    await view.getByTestId('dialog-close').click();
    // The box keeps the last change for 30 seconds (a minus), with the name and the words.
    await expect(strip.getByTestId('points-strip-last')).toContainText(`${child.fullName}: −1 Did not listen`);
    await expect(strip.getByTestId('points-board-line')).toHaveAttribute('data-sign', 'minus');
    const fits = () =>
      d.evaluate(() => {
        const box = document.querySelector<HTMLElement>('[data-testid="points-strip"]')!;
        const body = box.parentElement!;
        const line = box.querySelector<HTMLElement>('[data-testid="points-board-line"], .cc-points-board__none')!;
        const inside = (el: Element) => {
          const a = el.getBoundingClientRect();
          const b = box.getBoundingClientRect();
          return a.width === 0 || (a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5 && a.left >= b.left - 0.5 && a.right <= b.right + 0.5);
        };
        return {
          form: box.dataset.form,
          boxScrolls: box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1,
          bodyScrolls: body.scrollHeight > body.clientHeight + 1,
          lineInside: inside(line) && Array.from(line.children).every((el) => inside(el)),
          fontPx: parseFloat(getComputedStyle(line).fontSize),
        };
      });
    // The classroom sizes of the board fit spec (D-177), and every built-in theme at the smallest of them.
    for (const viewport of [{ width: 1920, height: 1080 }, { width: 1536, height: 864 }, { width: 1536, height: 703 }, { width: 1440, height: 787 }, { width: 1280, height: 720 }]) {
      await d.setViewportSize(viewport);
      await expect.poll(async () => (await fits()).boxScrolls, { message: `${viewport.width}x${viewport.height}` }).toBe(false);
      const f = await fits();
      expect(f, `${viewport.width}x${viewport.height}`).toMatchObject({ boxScrolls: false, bodyScrolls: false, lineInside: true });
      expect(f.fontPx, `${viewport.width}x${viewport.height}`).toBeGreaterThanOrEqual(16);
    }
    const themes = await d.evaluate(() => {
      const found = new Set<string>();
      for (const sheet of Array.from(document.styleSheets)) {
        let rules: CSSRule[] = [];
        try {
          rules = Array.from(sheet.cssRules);
        } catch {
          rules = [];
        }
        for (const r of rules) for (const m of r.cssText.matchAll(/\[data-theme="([a-z0-9-]+)"\]/gu)) found.add(m[1]!);
      }
      return [...found];
    });
    expect(themes.length).toBeGreaterThan(1);
    const before = await d.evaluate(() => document.documentElement.dataset.theme ?? '');
    for (const theme of themes) {
      await d.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await expect.poll(async () => (await fits()).boxScrolls, { message: theme }).toBe(false);
      expect(await fits(), theme).toMatchObject({ boxScrolls: false, bodyScrolls: false, lineInside: true });
    }
    await d.evaluate((t) => { document.documentElement.dataset.theme = t; }, before);
    await d.setViewportSize({ width: 1920, height: 1080 });
    // After its 30 seconds the minus is gone and the box shows the lesson's last plus again (D-220).
    await expect(strip.getByTestId('points-strip-last')).toContainText('+', { timeout: 45_000 });
    await expect(strip.getByTestId('points-strip-last')).not.toContainText('Did not listen');
    await expect(strip.getByTestId('points-board-line')).toHaveAttribute('data-sign', 'plus');
  } finally {
    await displayCtx.close();
    await endActiveLessons(page);
    await api(page, 'DELETE', '/api/teacher/classroom-layout', { contextId: ctx.id, applyTo: 'class' });
    for (const m of original.filter((x) => x.module === 'classPoints' || x.module === 'achievements')) await api(page, 'PUT', `/api/teacher/contexts/${ctx.id}/modules/${m.module}`, { enabled: m.enabled, config: m.config });
  }
});

test('S46 fourth review (D-242): on the card of a Late child the "just got" band and the Late chip are both seen, apart, at 1920×1080 and 1280×720 (3-A)', async ({ page, browser }) => {
  test.skip(test.info().project.name === 'mobile', 'checked once, on the display project');
  test.setTimeout(120_000);
  await login(page, 'english');
  await ensurePin(page);
  await endActiveLessons(page);
  const ctx = await context3A(page);
  const original = await modulesOf(page, ctx.id);
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${ctx.id}/roster`)).body.students as Array<{ id: string; fullName: string }>;
  const late = [roster[1]!, roster[5]!];
  await setModule(page, ctx.id, 'counters', true);
  await setModule(page, ctx.id, 'classPoints', true);
  await startLesson(page, ctx.id, late.map((s) => s.id));
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, hasTouch: true });
  const d = await context.newPage();
  try {
    await login(d, 'english');
    await enterBoard(d);
    await expect(d.locator('.cc-att-chip[data-status="late"]')).toHaveCount(late.length);
    await d.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    const before = await boardBoxes(d);
    const active = (await api(page, 'GET', '/api/classroom/lessons/active')).body.lessons as Array<{ contextId: string; lessonId: string }>;
    const lessonId = active.find((l) => l.contextId === ctx.id)!.lessonId;
    const rules = (await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/class-points/rules`)).body.rules as Array<{ id: string; value: number }>;
    const plus = rules.find((r) => r.value > 0)!;
    const given = await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'classPoints.give', contextId: ctx.id, lessonId, payload: { contextId: ctx.id, lessonId, ruleId: plus.id, ruleValue: plus.value, studentIds: roster.map((s) => s.id) } }] });
    expect(given.body.results[0].ok, JSON.stringify(given.body.results[0])).toBe(true);
    await expect(d.locator('.cc-student-card > .cc-student-card__just-got')).toHaveCount(roster.length);
    await d.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    /** On every Late card: the band and the chip apart, the signed value seen whole in the band, the band beside the + button. */
    const lateCards = () =>
      d.locator('.cc-student-card').evaluateAll((cards) =>
        cards.flatMap((card) => {
          const chipEl = card.querySelector('.cc-att-chip[data-status="late"]');
          if (!chipEl) return [];
          const who = card.getAttribute('aria-label');
          const bandEl = card.querySelector<HTMLElement>(':scope > .cc-student-card__just-got');
          if (!bandEl) return [`${who}: no band`];
          const [band, chip] = [bandEl.getBoundingClientRect(), chipEl.getBoundingClientRect()];
          const hits = (r: DOMRect) => Math.min(r.right, band.right) - Math.max(r.left, band.left) > 0.5 && Math.min(r.bottom, band.bottom) - Math.max(r.top, band.top) > 0.5;
          const out: string[] = [];
          if (!band.width || !chip.width) out.push(`${who}: the band or the chip is not drawn`);
          if (hits(chip)) out.push(`${who}: the band ${Math.round(band.left)}-${Math.round(band.right)} covers the chip ${Math.round(chip.left)}-${Math.round(chip.right)}`);
          const add = card.querySelector('.cc-student-card__add');
          if (add && hits(add.getBoundingClientRect())) out.push(`${who}: the band covers the + button`);
          if (bandEl.scrollWidth > bandEl.clientWidth + 1) out.push(`${who}: the value does not fit the band`);
          const value = bandEl.querySelector('.cc-student-card__just-got-value')!.getBoundingClientRect();
          if (value.left < band.left - 0.5 || value.right > band.right + 0.5) out.push(`${who}: the value is outside the band`);
          return out;
        }),
      );
    await expect.poll(lateCards, { timeout: 3_000 }).toEqual([]);
    expectSameBoxes(before, await boardBoxes(d), 'cards and + buttons while the bands show');
    await d.setViewportSize({ width: 1280, height: 720 });
    await d.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    await expect.poll(lateCards, { timeout: 3_000 }).toEqual([]);
  } finally {
    await context.close();
    await clearDaily(page, ctx.id, late.map((s) => s.id));
    await endActiveLessons(page);
    for (const m of original.filter((x) => x.module === 'classPoints' || x.module === 'counters')) await api(page, 'PUT', `/api/teacher/contexts/${ctx.id}/modules/${m.module}`, { enabled: m.enabled, config: m.config });
  }
});

for (const className of ['3-B', '4-C'] as const) test(`S46 review (D-242): with the counters off the "just got" line is the tag's twin in the bottom corner, also on a Late child's card (fifth review): never over a name, the tag, the Late chip or outside the card, and "+10" fits (${className}, 1280×720)`, async ({ page, browser }) => {
  test.skip(test.info().project.name === 'mobile', 'checked once, on the display project');
  test.setTimeout(120_000);
  await login(page, 'english');
  await ensurePin(page);
  await endActiveLessons(page);
  const ctx = ((await api(page, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === className && c.subjectName.en === 'English')!;
  expect(ctx, `the English teacher teaches ${className}`).toBeTruthy();
  const original = await modulesOf(page, ctx.id);
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${ctx.id}/roster`)).body.students as Array<{ id: string; fullName: string }>;
  const switched = ['counters', 'achievements', 'grouping', 'classPoints'];
  for (const m of switched) await setModule(page, ctx.id, m, m === 'classPoints');
  // Two Late children: their counter row holds the chip and no count (fifth review: the band covered that whole row, the chip over its value).
  const late = [roster[1]!.id, roster[5]!.id];
  await startLesson(page, ctx.id, late);
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  const d = await context.newPage();
  try {
    await login(d, 'english');
    await d.goto('/classroom');
    await d.getByRole('button', { name: new RegExp(`${className} · English`, 'u') }).first().click();
    await expect(d.getByTestId('lesson-dashboard')).toBeVisible();
    await expect(d.locator('.cc-student-grid')).toHaveAttribute('data-corner', '');
    await expect(d.locator('.cc-student-card').first()).toBeVisible();
    await expect(d.locator('.cc-student-card__count')).toHaveCount(0);
    await expect(d.locator('.cc-att-chip[data-status="late"]')).toHaveCount(2);
    await d.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    const before = await boardBoxes(d);
    const active = (await api(page, 'GET', '/api/classroom/lessons/active')).body.lessons as Array<{ contextId: string; lessonId: string }>;
    const lessonId = active.find((l) => l.contextId === ctx.id)!.lessonId;
    const rules = (await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/class-points/rules`)).body.rules as Array<{ id: string; value: number }>;
    const plus = rules.find((r) => r.value > 0)!;
    const given = await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'classPoints.give', contextId: ctx.id, lessonId, payload: { contextId: ctx.id, lessonId, ruleId: plus.id, ruleValue: plus.value, studentIds: roster.map((s) => s.id) } }] });
    expect(given.body.results[0].ok, JSON.stringify(given.body.results[0])).toBe(true);
    await expect(d.locator('.cc-student-card > .cc-student-card__just-got')).toHaveCount(roster.length);
    await d.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    // The widest value a rule gives (RULE_VALUE_MAX 10) on every line; then every name line, the tag and the card against it.
    const problems = await d.locator('.cc-student-card').evaluateAll((cards) =>
      cards.flatMap((card) => {
        const who = card.getAttribute('aria-label');
        const band = card.querySelector<HTMLElement>(':scope > .cc-student-card__just-got');
        if (!band) return [`${who}: no line`];
        band.querySelector('.cc-student-card__just-got-value')!.textContent = '+10';
        const out: string[] = [];
        const chip = card.querySelector('.cc-att-chip');
        if (!chip && card.querySelector('.cc-student-card__meta')?.childElementCount) out.push(`${who}: the counter row is not empty`);
        if (band.scrollWidth > band.clientWidth + 1) out.push(`${who}: "+10" does not fit the line`);
        const b = band.getBoundingClientRect();
        const c = card.getBoundingClientRect();
        // The twin: in the card's bottom-right corner (inside its border), a small pill, on every card (with or without a chip).
        const edge = Number.parseFloat(getComputedStyle(card).borderRightWidth) + 1;
        if (c.right - b.right > edge || c.bottom - b.bottom > edge || b.width > c.width / 2) out.push(`${who}: the line is not the corner twin (${Math.round(c.right - b.right)}, ${Math.round(c.bottom - b.bottom)}, ${Math.round(b.width)} of ${Math.round(c.width)} px)`);
        if (b.left < c.left - 0.5 || b.right > c.right + 0.5 || b.top < c.top - 0.5 || b.bottom > c.bottom + 0.5) out.push(`${who}: the line is outside the card`);
        const hits = (r: DOMRect) => Math.min(r.right, b.right) - Math.max(r.left, b.left) > 0.5 && Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 0.5;
        const tag = card.querySelector(':scope > .cc-student-card__tag');
        if (tag && hits(tag.getBoundingClientRect())) out.push(`${who}: the line overlaps the tag`);
        if (chip && hits(chip.getBoundingClientRect())) out.push(`${who}: the line overlaps the Late chip`);
        for (const name of card.querySelectorAll('.cc-student-card__name-text')) {
          const range = document.createRange();
          range.selectNodeContents(name);
          for (const r of range.getClientRects()) if (r.width > 0 && hits(r)) out.push(`${who}: the line covers the name`);
        }
        return out;
      }),
    );
    expect(problems).toEqual([]);
    expectSameBoxes(before, await boardBoxes(d), 'cards while the lines show');
  } finally {
    await context.close();
    await clearDaily(page, ctx.id, late);
    await endActiveLessons(page);
    for (const m of original.filter((x) => switched.includes(x.module))) await api(page, 'PUT', `/api/teacher/contexts/${ctx.id}/modules/${m.module}`, { enabled: m.enabled, config: m.config });
  }
});

async function teacherPage(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await context.newPage();
  await login(p, 'english');
  return { context, p };
}

test('teacher area: the rules editor (add, reorder, remove, use again) and the class overview (reset, take back)', async ({ page, browser }) => {
  test.skip(test.info().project.name === 'mobile', 'checked once, on the display project');
  test.setTimeout(180_000);
  await login(page, 'english');
  await ensurePin(page);
  await endActiveLessons(page);
  const ctx = await context3A(page);
  const original = await modulesOf(page, ctx.id);
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${ctx.id}/roster`)).body.students as Array<{ id: string; fullName: string }>;
  const child = roster[6]!;
  await setModule(page, ctx.id, 'classPoints', true);
  await startLesson(page, ctx.id);
  const rules = (await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/class-points/rules`)).body.rules as Array<{ id: string; label: { en: string }; value: number }>;
  const raised = rules.find((r) => r.label.en === 'Raised hand')!;
  const lessonId = ((await api(page, 'GET', '/api/classroom/lessons/active')).body.lessons as Array<{ lessonId: string }>)[0]!.lessonId;
  for (const value of [raised.id, raised.id]) {
    await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'classPoints.give', contextId: ctx.id, lessonId, payload: { contextId: ctx.id, lessonId, ruleId: value, ruleValue: raised.value, studentIds: [child.id] } }] });
  }
  await endActiveLessons(page);
  const overviewOf = async () => (await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/class-points`)).body.students as Array<{ id: string; total: number }>;
  const base = (await overviewOf()).find((x) => x.id === child.id)!.total;
  const words = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;
  const { context, p } = await teacherPage(browser);
  const created: string[] = [];
  try {
    // The rules editor.
    await p.goto(`/teacher/class-points-rules?contextId=${ctx.id}`);
    const page1 = p.getByTestId('points-rules-page');
    await expect(page1.getByTestId('points-rule-row').filter({ hasText: 'Raised hand' })).toBeVisible();
    await page1.getByTestId('points-rule-add').click();
    const dialog = p.getByTestId('points-rule-dialog');
    await dialog.getByLabel(/^Rule name \(English\)$/u).fill('Tidied the shelf');
    await dialog.getByLabel('Points').selectOption('2');
    await dialog.getByTestId('points-rule-save').click();
    const row = page1.getByTestId('points-rule-row').filter({ hasText: 'Tidied the shelf' });
    await expect(row).toBeVisible();
    await expect(row).toContainText('+2');
    await row.getByTestId('points-rule-up').click();
    await expect(page1.getByTestId('points-rule-row').filter({ hasText: 'Tidied the shelf' })).toBeVisible();
    await row.getByTestId('points-rule-archive').click();
    await page1.getByTestId('points-rules-removed').locator('summary').click();
    const removed = page1.getByTestId('points-rules-removed').getByTestId('points-rule-row').filter({ hasText: 'Tidied the shelf' });
    await expect(removed).toBeVisible();
    await removed.getByTestId('points-rule-archive').click();
    await expect(page1.getByTestId('points-rule-row').filter({ hasText: 'Tidied the shelf' })).toBeVisible();
    created.push('Tidied the shelf');
    const axe = await new AxeBuilder({ page: p }).include('[data-testid="points-rules-page"]').analyze();
    expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

    // The class overview: names in name order, the total in words, reset one child, take a point back.
    await p.goto(`/teacher/class-points?contextId=${ctx.id}`);
    const overview = p.getByTestId('points-page');
    const childRow = overview.getByTestId('points-student-row').filter({ hasText: child.fullName });
    await expect(childRow.getByTestId('points-total')).toHaveText(words(base));
    const names = await overview.getByTestId('points-student-row').locator('strong').allInnerTexts();
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'tr')));
    await childRow.getByTestId('points-student-history').click();
    const line = overview.getByTestId('points-history-line').filter({ hasText: child.fullName }).first();
    await expect(line).toContainText('+1 Raised hand');
    await line.getByTestId('points-void').click();
    await p.getByTestId('points-void-dialog').getByTestId('points-void-reason').getByRole('textbox').fill('Tapped by mistake');
    await p.getByTestId('points-void-confirm').click();
    await expect(childRow.getByTestId('points-total')).toHaveText(words(base - 1));
    await expect(overview.getByTestId('points-history-line').filter({ hasText: 'Tapped by mistake' })).toBeVisible();
    await childRow.getByTestId('points-reset-one').click();
    await p.getByTestId('points-reset-confirm').click();
    await expect(childRow.getByTestId('points-total')).toHaveText('0 points');
    await expect(overview.getByTestId('points-resets').getByTestId('points-reset-undo')).toBeVisible();
    await overview.getByTestId('points-resets').getByTestId('points-reset-undo').click();
    await expect(childRow.getByTestId('points-total')).toHaveText(words(base - 1));
  } finally {
    await context.close();
    await endActiveLessons(page);
    const list = (await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/class-points/rules`)).body.rules as Array<{ id: string; label: { en: string }; archived: boolean }>;
    for (const r of list.filter((x) => created.includes(x.label.en) && !x.archived)) await api(page, 'POST', `/api/teacher/class-points/rules/${r.id}/archive`, { archived: true });
    for (const m of original.filter((x) => x.module === 'classPoints')) await api(page, 'PUT', `/api/teacher/contexts/${ctx.id}/modules/${m.module}`, { enabled: m.enabled, config: m.config });
  }
});

test('CPT-12: manage a private character, choose it on the board, and remove it as admin @mobile', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, 'english');
  await ensurePin(page);
  await endActiveLessons(page);
  const ctx = await context3A(page);
  const original = (await modulesOf(page, ctx.id)).find((p) => p.module === 'classPoints')!;
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await login(admin, 'admin');
  const mediaPath = '/api/admin/module-policies/media.characterPictures';
  const before = ((await api(admin, 'GET', '/api/admin/module-policies')).body.policies as Array<{ module: string; availability: string }>)
    .find((p) => p.module === 'media.characterPictures')!.availability;
  const teacher = await teacherPage(browser);
  const display = await displayPage(browser);
  const lib = '/api/teacher/class-points/characters';
  const adminLib = '/api/admin/class-points/characters';
  const name = `Sunny Kite ${test.info().project.name === 'mobile' ? 'Phone' : 'Board'}`;
  let pictureId: string | undefined;
  let groupId: string | undefined;
  const batchIds: string[] = [];
  const axe = async (p: Page, selector: string) => {
    const result = await new AxeBuilder({ page: p }).include(selector).analyze();
    expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  };
  try {
    await setModule(page, ctx.id, 'classPoints', true);
    await admin.goto('/admin/modules');
    await admin.getByRole('tab', { name: 'Photos and media' }).click();
    const uploads = admin.getByRole('switch', { name: 'Teacher character picture uploads' });
    if (!(await uploads.isChecked())) {
      await Promise.all([admin.waitForResponse((r) => r.url().endsWith(mediaPath) && r.ok()), uploads.press('Space')]);
    }
    await expect(uploads).toBeChecked();
    await teacher.p.goto('/teacher/class-points-characters');
    const library = teacher.p.getByTestId('character-library');
    await expect(library.getByRole('heading', { name: 'Pebble Bot' })).toBeVisible();
    // S46 (D-244, CPT-20): one flow for one picture, several and a .zip: round thumbnails at once, names from usable file
    // names, "Name needed" otherwise, the big tick, a button that says what it adds, "N pictures added" and "New".
    const proj = test.info().project.name === 'mobile' ? 'Phone' : 'Board';
    const png = await sharp({ create: { width: 300, height: 200, channels: 3, background: '#8ab6ba' } }).png().toBuffer();
    const files = library.getByTestId('character-files');
    const addAndWait = async (label: string) => {
      const [res] = await Promise.all([
        teacher.p.waitForResponse((r) => r.url().includes(`${lib}/picture-batches?`) && r.request().method() === 'POST' && r.ok()),
        library.getByRole('button', { name: label, exact: true }).click(),
      ]);
      return (await res.json()).results as Array<{ file: string; picture: { id: string } | null; reason: string | null }>;
    };
    await files.setInputFiles({ name: 'fictional-kite.png', mimeType: 'image/png', buffer: png });
    const one = library.getByLabel('Name: fictional-kite.png');
    await expect(one).toHaveValue('Fictional kite');
    await one.fill(name);
    const tick = library.getByRole('checkbox', { name: /This picture shows no real child or private person, and I may use it in my class/ });
    await tick.check();
    const first = await addAndWait('Add 1 picture');
    pictureId = first[0]!.picture!.id;
    await expect(library.getByTestId('character-added')).toHaveText('1 picture added to My characters.');
    await expect(library.getByTestId('character-added')).toBeFocused();
    const row = library.getByRole('listitem').filter({ has: teacher.p.getByRole('heading', { name, exact: true }) });
    await expect(row).toBeVisible();
    await expect(row.getByTestId('character-new')).toHaveText('New');
    // Several pictures: one without a usable name, one that is not a picture, one adjusted in the circle.
    await files.setInputFiles([
      { name: `${proj} Kite One.png`, mimeType: 'image/png', buffer: png },
      { name: `${proj}-Kite-Two.png`, mimeType: 'image/png', buffer: png },
      { name: 'IMG_2041.png', mimeType: 'image/png', buffer: png },
      { name: 'fictional notes.txt', mimeType: 'text/plain', buffer: Buffer.from('fictional notes') },
    ]);
    await expect(library.getByLabel(`Name: ${proj} Kite One.png`)).toHaveValue(`${proj} Kite One`);
    await expect(library.getByLabel(`Name: ${proj}-Kite-Two.png`)).toHaveValue(`${proj} Kite Two`);
    await expect(library.getByLabel('Name: IMG_2041.png')).toHaveValue('');
    await expect(library.getByTestId('character-name-needed')).toHaveText('Name needed');
    await expect(library.getByTestId('character-upload-reason')).toHaveText('Not a picture we can use. It will not be added.');
    const addThree = library.getByRole('button', { name: 'Add 3 pictures', exact: true });
    await expect(addThree).toHaveAttribute('aria-disabled', 'true');
    await expect(library.getByTestId('character-missing')).toHaveText('One picture needs a name. Then tick the box above.');
    // Not silently disabled: it can be reached and pressed (the keyboard here), and then the focus goes to what is missing.
    await addThree.press('Enter');
    await expect(library.getByLabel('Name: IMG_2041.png')).toBeFocused();
    await library.getByLabel('Name: IMG_2041.png').fill(`${proj} Kite Three`);
    const firstItem = library.getByTestId('character-upload-item').first();
    await firstItem.getByRole('button', { name: 'Adjust (optional)' }).click();
    const stage = firstItem.getByTestId('circle-adjust-stage');
    await expect(stage).toBeFocused();
    await stage.press('ArrowRight');
    await firstItem.getByTestId('circle-adjust-done').click();
    await expect(firstItem.getByTestId('circle-adjust')).toHaveCount(0);
    await library.getByRole('checkbox', { name: /These pictures show no real child/ }).check();
    for (const r of await addAndWait('Add 3 pictures')) if (r.picture) batchIds.push(r.picture.id);
    expect(batchIds).toHaveLength(3);
    await expect(library.getByTestId('character-added')).toHaveText('3 pictures added to My characters.');
    for (const n of ['One', 'Two', 'Three']) await expect(library.getByRole('heading', { name: `${proj} Kite ${n}`, exact: true })).toBeVisible();
    // A .zip opens into its pictures on the page.
    const zip = new JSZip();
    zip.file(`set/${proj} Kite Four.png`, png);
    zip.file(`__MACOSX/._${proj} Kite Four.png`, 'fork');
    zip.file(`${proj}_kite_five.png`, png);
    await files.setInputFiles({ name: 'fictional set.zip', mimeType: 'application/zip', buffer: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) });
    await expect(library.getByTestId('character-upload-item')).toHaveCount(2);
    await expect(library.getByLabel(`Name: ${proj}_kite_five.png`)).toHaveValue(`${proj} kite five`);
    await library.getByRole('checkbox', { name: /These pictures show no real child/ }).check();
    for (const r of await addAndWait('Add 2 pictures')) if (r.picture) batchIds.push(r.picture.id);
    expect(batchIds).toHaveLength(5);
    await expect(library.getByTestId('character-new')).toHaveCount(6);
    await axe(teacher.p, '[data-testid="character-library"]');
    const initialGroup = `Garden ${name}`;
    const renamedGroup = `Woodland ${name}`;
    await library.getByRole('button', { name: 'Make a character in stages' }).click();
    const makeGroup = teacher.p.getByRole('dialog', { name: 'Make a character in stages' });
    await makeGroup.getByLabel('Stage group (English)').fill(initialGroup);
    const [createdGroup] = await Promise.all([
      teacher.p.waitForResponse((r) => r.url().endsWith(`${lib}/groups`) && r.request().method() === 'POST' && r.ok()),
      makeGroup.getByRole('button', { name: 'Save', exact: true }).click(),
    ]);
    groupId = (await createdGroup.json()).id as string;
    const edit = row.getByRole('button', { name: 'Edit picture' });
    await expect(edit).toHaveAccessibleDescription(name);
    await expect(row.getByRole('button', { name: 'Archive picture' })).toHaveAccessibleDescription(name);
    await edit.click();
    const editor = teacher.p.getByTestId('character-edit');
    const starting = editor.getByRole('switch', { name: 'Starting set' });
    await starting.press('Space');
    await expect(starting).toBeChecked();
    await editor.getByLabel('Stage group', { exact: true }).selectOption({ label: initialGroup });
    await editor.getByLabel('Stage number (1–99)').fill('1');
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    const group = library.getByRole('region', { name: initialGroup, exact: true });
    await expect(group.getByRole('heading', { name, exact: true })).toBeVisible();
    await group.getByRole('button', { name: 'Rename group' }).click();
    const rename = teacher.p.getByRole('dialog', { name: 'Rename group' });
    await rename.getByLabel('Stage group (English)').fill(renamedGroup);
    await rename.getByRole('button', { name: 'Save', exact: true }).click();
    const newGroup = library.getByRole('region', { name: renamedGroup, exact: true });
    await expect(newGroup.getByText(`${renamedGroup} · Stage 1`, { exact: true })).toBeVisible();
    await axe(teacher.p, '[data-testid="character-library"]');

    await startLesson(page, ctx.id);
    await enterBoard(display.p);
    const roster = (await api(page, 'GET', `/api/classroom/contexts/${ctx.id}/roster`)).body.students as Array<{ id: string; fullName: string }>;
    const studentCard = cardOf(display.p, roster[1]!.fullName);
    const replacement = '[data-avatar="replacement"] img';
    await expect(studentCard.locator(replacement)).toHaveCount(0);
    await studentCard.getByTestId('student-card-name').click();
    const dialog = display.p.getByTestId('classroom-student-card');
    await dialog.getByRole('button', { name: 'Choose a character' }).click();
    await expect(dialog.getByRole('heading', { name: 'Choose a character' })).toBeFocused();
    const choice = dialog.getByRole('button', { name, exact: true });
    await choice.click();
    await expect(choice).toHaveAttribute('aria-pressed', 'true');
    await axe(display.p, '[data-testid="classroom-student-card"]');
    await dialog.getByRole('button', { name: 'This one!' }).click();
    await expect(dialog.getByText(`Character: ${name}`)).toBeVisible();
    await expect.poll(() => dialog.locator(replacement).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512);
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect.poll(() => studentCard.locator(replacement).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512);

    await newGroup.getByRole('button', { name: 'Delete group' }).click();
    const deleteGroup = teacher.p.getByRole('alertdialog');
    await deleteGroup.getByLabel(/To confirm, type/u).fill('REMOVE');
    await deleteGroup.getByRole('button', { name: 'Delete group' }).click();
    await expect(newGroup).toHaveCount(0);
    groupId = undefined;
    await expect(row.getByText('Starting set', { exact: true })).toBeVisible();
    await expect(studentCard.locator(replacement)).toBeVisible();
    await row.getByRole('button', { name: 'Archive picture' }).click();
    await expect(row.getByRole('button', { name: 'Bring back' })).toBeVisible();

    await admin.getByRole('button', { name: 'List character pictures' }).click();
    const adminSection = admin.locator('section[aria-labelledby="character-pictures-admin-title"]');
    const adminRow = adminSection.getByRole('listitem').filter({ has: admin.getByRole('heading', { name, exact: true }) });
    await expect(adminRow).toBeVisible();
    await expect(adminRow.locator('img')).toHaveCount(0);
    await expect(adminRow.getByText('Teacher upload · Archived')).toBeVisible();
    // S51 review: uploads only until the administrator asks for the built-in pictures every teacher has.
    const builtIns = adminSection.getByRole('switch', { name: 'Show built-in pictures' });
    await expect(builtIns).not.toBeChecked();
    await expect(adminSection.getByText(/built-in pictures? in (teachers' libraries|a teacher's library) (are|is) not listed/u)).toBeVisible();
    await expect(adminSection.getByText(/^Built-in picture/u)).toHaveCount(0);
    await builtIns.press('Space');
    await expect(adminSection.getByText(/^Built-in picture/u).first()).toBeVisible();
    await expect(adminRow).toBeVisible();
    await builtIns.press('Space');
    await expect(adminSection.getByText(/^Built-in picture/u)).toHaveCount(0);
    await axe(admin, 'section[aria-labelledby="character-pictures-admin-title"]');
    await adminRow.getByRole('button', { name: 'Delete picture' }).click();
    const confirmation = admin.getByRole('alertdialog');
    await confirmation.getByLabel(/To confirm, type/u).fill('REMOVE');
    await confirmation.getByRole('button', { name: 'Delete picture' }).click();
    await expect(adminRow).toHaveCount(0);
    await expect(studentCard.locator(replacement)).toHaveCount(0, { timeout: 15_000 });
    pictureId = undefined;
  } finally {
    if (groupId) await api(teacher.p, 'DELETE', `${lib}/groups/${groupId}`, { confirm: 'REMOVE' });
    if (pictureId) await api(admin, 'DELETE', `${adminLib}/pictures/${pictureId}`, { confirm: 'REMOVE' });
    for (const id of batchIds) await api(admin, 'DELETE', `${adminLib}/pictures/${id}`, { confirm: 'REMOVE' });
    await api(admin, 'PUT', mediaPath, { availability: before });
    await endActiveLessons(page);
    await api(page, 'PUT', `/api/teacher/contexts/${ctx.id}/modules/classPoints`, { enabled: original.enabled, config: original.config });
    await Promise.all([adminContext.close(), teacher.context.close(), display.context.close()]);
  }
});

test('reward steps (S38b, D-221, D-222, D-224): the editor, a step reached on another device is celebrated once, the privileges list, take away and give back', async ({ page, browser }) => {
  test.skip(test.info().project.name === 'mobile', 'checked once, on the display project');
  test.setTimeout(240_000);
  await login(page, 'english');
  await ensurePin(page);
  await endActiveLessons(page);
  const ctx = await context3A(page);
  const original = await modulesOf(page, ctx.id);
  await setModule(page, ctx.id, 'classPoints', true);
  const overviewOf = async () => (await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/class-points`)).body.students as Array<{ id: string; fullName: string; total: number }>;
  // The child with the most points: a step one above her total is reached by nobody quietly when it is added.
  const top = [...(await overviewOf())].sort((a, b) => b.total - a.total)[0]!;
  const target = top.total + 1;
  const stepsPath = `/api/teacher/contexts/${ctx.id}/class-points/steps`;
  const liveSteps = async () => ((await api(page, 'GET', stepsPath)).body.steps as Array<{ id: string; threshold: number; archived: boolean }>).filter((s) => !s.archived);
  const takenBySeed = (await liveSteps()).find((s) => s.threshold === target);
  const WORDS = 'Sit next to a friend';
  const { context, p } = await teacherPage(browser);
  const display = await displayPage(browser);
  let createdId: string | null = null;
  try {
    // The steps editor: add a privilege step above everyone's total (the dialog says nobody reaches it at once).
    await p.goto(`/teacher/class-points-steps?contextId=${ctx.id}`);
    const stepsPage = p.getByTestId('points-steps-page');
    await expect(stepsPage.getByTestId('points-steps-list').or(stepsPage.getByText('No steps yet.'))).toBeVisible();
    if (!takenBySeed) {
      await stepsPage.getByTestId('points-step-add').click();
      const dialog = p.getByTestId('points-step-dialog');
      await dialog.getByLabel('Points', { exact: true }).fill(String(target));
      await dialog.getByLabel(/^Privilege text \(English\)$/u).fill(WORDS);
      await expect(dialog.getByTestId('points-step-quiet')).toHaveCount(0);
      const axeDialog = await new AxeBuilder({ page: p }).include('[data-testid="points-step-dialog"]').analyze();
      expect(axeDialog.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
      await dialog.getByTestId('points-step-save').click();
      await expect(stepsPage.getByTestId('points-step-row').filter({ hasText: new RegExp(`^${target} ${target === 1 ? "point" : "points"}`, "u") })).toBeVisible();
      createdId = (await liveSteps()).find((s) => s.threshold === target)!.id;
    }
    const stepsAxe = await new AxeBuilder({ page: p }).include('[data-testid="points-steps-page"]').analyze();
    expect(stepsAxe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

    // The board on a display; the teacher gives from another device (the API session): the display celebrates the step once.
    await startLesson(page, ctx.id);
    await enterBoard(display.p);
    const lessonId = ((await api(page, 'GET', '/api/classroom/lessons/active')).body.lessons as Array<{ lessonId: string }>)[0]!.lessonId;
    const rules = (await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/class-points/rules`)).body.rules as Array<{ id: string; label: { en: string } }>;
    const raised = rules.find((r) => r.label.en === 'Raised hand')!;
    await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'classPoints.give', contextId: ctx.id, lessonId, payload: { contextId: ctx.id, lessonId, ruleId: raised.id, ruleValue: 1, studentIds: [top.id] } }] });
    const cele = display.p.getByTestId('step-celebration');
    await expect(cele).toBeVisible({ timeout: 30_000 });
    await expect(cele.getByTestId('step-celebration-text')).toContainText(`${top.fullName} reached ${target} ${target === 1 ? "point" : "points"}!`);
    await display.p.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    const celeAxe = await new AxeBuilder({ page: display.p }).include('[data-testid="step-celebration"]').analyze();
    expect(celeAxe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
    await cele.getByTestId('step-celebration-ok').click();
    await expect(cele).toHaveCount(0);
    // The same step is never played again on this browser: not by the next poll, not after a reload.
    await display.p.waitForTimeout(6_000);
    await expect(cele).toHaveCount(0);
    await display.p.reload();
    await expect(display.p.getByTestId('lesson-dashboard')).toBeVisible();
    await display.p.waitForTimeout(6_000);
    await expect(display.p.getByTestId('step-celebration')).toHaveCount(0);
    await endActiveLessons(page);

    // The privileges list: waiting, planned, done.
    await p.goto(`/teacher/class-points-privileges?contextId=${ctx.id}`);
    const priv = p.getByTestId('points-privileges-page');
    const row = priv.getByTestId('points-priv-row').filter({ hasText: top.fullName }).filter({ hasText: WORDS }).first();
    await expect(row).toBeVisible();
    await expect(priv.getByTestId('points-priv-owed')).toContainText(top.fullName);
    const privAxe = await new AxeBuilder({ page: p }).include('[data-testid="points-privileges-page"]').analyze();
    expect(privAxe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
    await row.getByTestId('points-priv-plan').click();
    await p.getByTestId('points-plan-save').click();
    const planned = priv.getByTestId('points-priv-planned').getByTestId('points-priv-row').filter({ hasText: top.fullName }).first();
    await expect(planned).toBeVisible();
    await planned.getByTestId('points-priv-done').click();
    await expect(priv.getByTestId('points-priv-done').getByTestId('points-priv-row').filter({ hasText: top.fullName }).first()).toBeVisible();

    // The class overview: take the reward away with a reason, then give it back.
    await p.goto(`/teacher/class-points?contextId=${ctx.id}`);
    const overview = p.getByTestId('points-page');
    const childRow = overview.getByTestId('points-student-row').filter({ hasText: top.fullName });
    const reward = childRow.getByTestId('points-reward').filter({ hasText: WORDS }).first();
    await expect(reward).toBeVisible();
    await reward.getByTestId('points-reward-take').click();
    await expect(p.getByTestId('points-take-confirm')).toBeDisabled();
    await p.getByTestId('points-take-reason').getByRole('textbox').fill('Talked through the story');
    const takeAxe = await new AxeBuilder({ page: p }).include('[data-testid="points-take-dialog"]').analyze();
    expect(takeAxe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
    await p.getByTestId('points-take-confirm').click();
    // The reason is behind "Taken away" (a tap opens it), not written in the row.
    await expect(childRow.getByTestId('points-reward-taken')).toContainText('Taken away');
    await expect(childRow.getByTestId('points-reward-reason')).toBeHidden();
    await childRow.getByTestId('points-reward-taken').locator('summary').click();
    await expect(childRow.getByTestId('points-reward-reason')).toContainText('Reason: Talked through the story');
    await childRow.getByTestId('points-reward-give-back').click();
    await expect(childRow.getByTestId('points-reward-taken')).toHaveCount(0);
    const overviewAxe = await new AxeBuilder({ page: p }).include('[data-testid="points-page"]').analyze();
    expect(overviewAxe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  } finally {
    await context.close();
    await display.context.close();
    await endActiveLessons(page);
    if (createdId) await api(page, 'POST', `/api/teacher/class-points/steps/${createdId}/archive`, { archived: true });
    for (const m of original.filter((x) => x.module === 'classPoints')) await api(page, 'PUT', `/api/teacher/contexts/${ctx.id}/modules/${m.module}`, { enabled: m.enabled, config: m.config });
  }
});
