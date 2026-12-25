/**
 * Solid markers (S56a review, D-320; THM-7, THM-8 with S56c): on every classroom, student-page and
 * hall-board screen, each visible element that shows text or is a control sits inside an element
 * marked `data-cc-solid` (`SOLID_SELECTOR`), because the placement engine (S56c) puts decoration only
 * outside marked boxes and the composite check compares the pixels inside them. An unmarked card is free
 * space to the engine: a sprite or the mascot could land on it (the brief's negative references).
 *
 * Screens: the classroom of 3-A before a lesson, every step of Start lesson (opened on the screen), the
 * board during the lesson, the classroom student card, the timer keypad, the Display popover, the PIN
 * dialog and the board's layout editor (toolbar, frame bars, dock list), two dock panels, End lesson and the lesson summary, the classroom without classes, the lock screen; the student page in the Full layout (home, my goals, one goal, new
 * goal, how is it going, show my work, class points, achievements, homework, avatar, avatar picture,
 * help) and in the Simple layout (class 2-D); the hall board. Fictional demo data only; Super Speakers'
 * switch is put back and the board link revoked in `finally`.
 */
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { SOLID_SELECTOR } from '../src/client/themes/solid.ts';
import { api, closeDock, ensurePin, login, openDock, PIN, studentLinkUrl } from './helpers.ts';

/** The dock panels the classroom test opens (their modules are switched on for it). */
const DOCK_PANELS = ['classPoints', 'secret'] as const;

type Ctx = { id: string; classId: string; className: string; subjectId: string; subjectName: { en: string } };

/** Visible text and controls outside every solid box, named for the failure message. */
function unmarked(page: Page): Promise<string[]> {
  return page.evaluate((solid) => {
    const CONTROL = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="slider"], [role="menuitem"], [role="option"]';
    const out: string[] = [];
    for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
      if (el.closest('svg, [hidden]')) continue;
      const ownText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '');
      if (!ownText && !el.matches(CONTROL)) continue;
      const r = el.getBoundingClientRect();
      // Screen-reader-only text (1 px) and things off screen or not rendered are not drawn over.
      if (r.width < 2 || r.height < 2 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      if (el.closest(solid)) continue;
      const id = el.getAttribute('data-testid');
      out.push(`${el.tagName.toLowerCase()}${id ? `[data-testid=${id}]` : ''}.${(el.getAttribute('class') ?? '').trim().replace(/\s+/gu, '.')} "${(el.textContent ?? '').trim().slice(0, 40)}"`);
    }
    return out;
  }, SOLID_SELECTOR);
}

async function expectAllSolid(page: Page, screen: string) {
  await page.evaluate(() => document.fonts.ready);
  expect.soft(await unmarked(page), `${screen}: text or controls outside a [data-cc-solid] box`).toEqual([]);
}

async function endActiveLessons(page: Page) {
  const active = await api(page, 'GET', '/api/classroom/lessons/active');
  for (const l of (active.body?.lessons ?? []) as Array<{ contextId: string; lessonId: string }>) {
    await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.end', contextId: l.contextId, lessonId: l.lessonId, payload: { contextId: l.contextId, lessonId: l.lessonId, steps: {} } }] });
  }
}

test('classroom screens: every text and control is inside a solid box (S56a, D-320)', async ({ page, browser }) => {
  test.setTimeout(180_000);
  await login(page, 'english');
  await ensurePin(page);
  const c3A = ((await api(page, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
  await endActiveLessons(page);
  // The two dock panels below need their modules on for 3-A (Class Points is off in the demo seed);
  // a module switched on here is switched off again in `finally`.
  const modulesPath = (m: string) => `/api/teacher/contexts/${c3A.id}/modules/${m}`;
  const modules = (await api(page, 'GET', `/api/teacher/contexts/${c3A.id}/modules`)).body.modules as Array<{ module: string; enabled: boolean; config: unknown }>;
  const switchedOn = modules.filter((m) => DOCK_PANELS.includes(m.module as (typeof DOCK_PANELS)[number]) && !m.enabled);
  const display = await browser.newContext({ viewport: { width: 1536, height: 703 }, deviceScaleFactor: 1.25, hasTouch: true, reducedMotion: 'reduce' });
  try {
    for (const m of switchedOn) expect((await api(page, 'PUT', modulesPath(m.module), { enabled: true, config: m.config ?? null })).status, `${m.module} on for 3-A`).toBe(200);
    const d = await display.newPage();
    await login(d, 'english');
    // Before a lesson: the class list, then the class's own screen.
    await d.goto('/classroom');
    await expect(d.getByTestId('classroom-shell')).toBeVisible();
    await d.getByRole('button', { name: /^3-A · English/u }).first().click();
    await expect(d.getByTestId('no-lesson')).toBeVisible();
    await expectAllSolid(d, 'classroom before the lesson');
    // Start lesson through the screen: every step of the flow (attendance, assistant, topic, routine).
    await d.getByRole('button', { name: 'Start lesson', exact: true }).click();
    const start = d.getByTestId('start-lesson');
    await expect(start).toBeVisible();
    const next = start.getByRole('button', { name: 'Next', exact: true });
    for (let step = 1; await next.isVisible(); step++) {
      expect(step, 'Start lesson has at most 8 steps').toBeLessThanOrEqual(8);
      await expectAllSolid(d, `Start lesson, step ${step}`);
      await next.click();
    }
    await expectAllSolid(d, 'Start lesson, last step');
    await start.getByRole('button', { name: 'Begin lesson', exact: true }).click();
    // The board during the lesson.
    await expect(d.getByTestId('lesson-dashboard')).toBeVisible();
    await expect(d.locator('.cc-student-card').first()).toBeVisible();
    await expectAllSolid(d, 'classroom board');
    const settled = () => d.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    // The classroom student card (a dialog over the board: its items, not only its title).
    await d.locator('.cc-student-card').first().getByTestId('student-card-name').click();
    const card = d.getByTestId('classroom-student-card');
    await expect(card).toBeVisible();
    await settled();
    await expectAllSolid(d, 'classroom student card');
    await card.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(card).toHaveCount(0);
    // The timer keypad (a dialog).
    await d.getByTestId('timer').getByRole('button', { name: 'Set time' }).click();
    const keypad = d.getByTestId('timer-keypad');
    await expect(keypad).toBeVisible();
    await settled();
    await expectAllSolid(d, 'timer keypad');
    await d.keyboard.press('Escape');
    await expect(keypad).toHaveCount(0);
    // The Display popover of the top bar (rendered outside the bar).
    await d.getByTestId('classroom-settings').click();
    await expect(d.getByTestId('classroom-settings-popover')).toBeVisible();
    await settled();
    await expectAllSolid(d, 'Display popover');
    await d.keyboard.press('Escape');
    await expect(d.getByTestId('classroom-settings-popover')).toHaveCount(0);
    // The board's layout editor (Display popover → Customise layout, behind the PIN): its toolbar, the
    // frame bars and the dock list sit outside the box bodies.
    await d.getByTestId('classroom-settings').click();
    await d.getByTestId('customise-layout').click();
    const pinDialog = d.getByTestId('pin-dialog');
    await expect(pinDialog).toBeVisible();
    await settled();
    await expectAllSolid(d, 'PIN dialog');
    await pinDialog.getByLabel('Enter your PIN').fill(PIN);
    await pinDialog.getByLabel('Enter your PIN').press('Enter');
    const editor = d.getByTestId('layout-editor');
    await expect(editor).toBeVisible();
    await expect(d.getByTestId('layout-dock')).toBeVisible();
    await settled();
    await expectAllSolid(d, 'layout editor');
    await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(editor).toHaveCount(0);
    // Two dock panels full screen (a dialog over the board); a missing button fails here.
    for (const panel of DOCK_PANELS) {
      await expect(d.getByTestId(`dock-${panel}`), `the ${panel} dock button`).toBeVisible();
      await openDock(d, panel);
      await expectAllSolid(d, `dock panel ${panel}`);
      await closeDock(d, panel);
    }
    // End lesson, then the lesson summary.
    await d.getByRole('button', { name: 'End lesson', exact: true }).click();
    await expect(d.getByTestId('end-lesson')).toBeVisible();
    await expectAllSolid(d, 'End lesson, class part');
    await d.getByRole('button', { name: 'Finish the class part' }).click();
    await expect(d.getByTestId('end-lesson')).toHaveAttribute('data-part', 'cover');
    await expectAllSolid(d, 'End lesson, cover');
    await d.getByRole('button', { name: 'Continue to the teacher part' }).click();
    await expect(d.getByTestId('end-lesson')).toHaveAttribute('data-part', 'teacher');
    await expectAllSolid(d, 'End lesson, teacher part');
    await d.getByRole('button', { name: 'Save and end lesson' }).click();
    await expect(d.getByTestId('lesson-summary')).toBeVisible();
    await expectAllSolid(d, 'lesson summary');
    // No classes yet (the class list answered empty).
    await display.route('**/api/teacher/contexts', (route) => route.fulfill({ json: { contexts: [] } }));
    await d.goto('/classroom');
    await expect(d.locator('.cc-classroom__main > .cc-card').first()).toBeVisible();
    await expectAllSolid(d, 'classroom without classes');
    await display.unroute('**/api/teacher/contexts');
    // The lock screen (classroom mode is on: a teacher page asks for the PIN).
    await d.goto('/teacher/profile');
    await expect(d.getByTestId('lock-screen')).toBeVisible();
    await expectAllSolid(d, 'lock screen');
  } finally {
    await endActiveLessons(page);
    for (const m of switchedOn) await api(page, 'PUT', modulesPath(m.module), { enabled: false, config: m.config ?? null });
    await display.close();
  }
});

test('student page, Full and Simple: every text and control is inside a solid box (S56a, D-320)', async ({ page, browser }) => {
  test.setTimeout(240_000);
  await login(page, 'english');
  await ensurePin(page);
  const contexts = (await api(page, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[];
  const screens = ['home', 'goals', 'newGoal', 'howIsItGoing', 'showMyWork', 'points', 'achievements', 'homework', 'avatar', 'avatarPicture', 'help'] as const;
  for (const [className, layout, index] of [
    ['3-A', 'full', 6],
    ['2-D', 'simple', 2],
  ] as const) {
    const ctx = contexts.find((c) => c.className === className && c.subjectName.en === 'English')!;
    const roster = (await api(page, 'GET', `/api/classroom/contexts/${ctx.id}/roster`)).body.students as Array<{ id: string }>;
    const url = await studentLinkUrl(page, ctx.classId, roster[index]!.id);
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'en-GB', reducedMotion: 'reduce' });
    let goalId: string | null = null;
    const p = await phone.newPage();
    try {
      await p.goto(url);
      await expect(p.getByTestId('student-page')).toHaveAttribute('data-layout', layout);
      const open = async (screen: string, extra = '') => {
        await p.goto(`/s?screen=${screen}&subject=${ctx.subjectId}${extra}`);
        await expect(p.getByTestId('student-page')).toBeVisible();
        // The screen itself, not its "Loading…" frame (a lazy screen's chunk on first open).
        await expect(p.locator('p').filter({ hasText: /^Loading…$/u })).toHaveCount(0);
      };
      // Every screen without a goal, then with one (the goal cards, the one-goal screen, the check-in).
      for (const withGoal of [false, true]) {
        if (withGoal) {
          const goals = (await api(p, 'GET', '/api/student/page')).body.subjects.find((s: { subjectId: string }) => s.subjectId === ctx.subjectId)?.sections.find((x: { key: string }) => x.key === 'goals')?.data as { categories: Array<{ id: string }> };
          const made = await api(p, 'POST', '/api/student/goals', { subjectId: ctx.subjectId, categoryId: goals.categories[0]!.id, text: 'I will read a short book every week.' });
          expect(made.status).toBe(200);
          goalId = made.body.id;
        }
        const tag = `${className} ${withGoal ? 'with a goal' : 'no goal'} (${layout})`;
        await open('home');
        await expectAllSolid(p, `${tag}: home`);
        for (const screen of screens.slice(1)) {
          await open(screen);
          await expectAllSolid(p, `${tag}: ${screen}`);
        }
        if (goalId) {
          await open('goal', `&goal=${goalId}`);
          await expectAllSolid(p, `${tag}: goal`);
        }
      }
    } finally {
      // The child's own goal goes again, so later specs see the seeded page.
      if (goalId) expect((await api(p, 'DELETE', `/api/student/goals/${goalId}`)).status).toBe(200);
      await phone.close();
    }
  }
});

test('hall board: every text is inside a solid box (S56a, D-320)', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, 'admin');
  const before = (await api(page, 'GET', '/api/admin/speakers')).body as { enabled: boolean };
  let boardId: string | undefined;
  try {
    expect((await api(page, 'PUT', '/api/admin/module-policies/superSpeakers', { availability: 'enabled' })).status).toBe(200);
    const board = await api(page, 'POST', '/api/admin/speakers/displays', { label: `Solid hall ${Date.now().toString(36)}` });
    expect(board.status).toBe(200);
    boardId = board.body.id;
    const screen = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' });
    try {
      const hall = await screen.newPage();
      await hall.goto(board.body.url);
      await expect(hall.getByTestId('board')).toBeVisible();
      await expectAllSolid(hall, 'hall board');
    } finally {
      await screen.close();
    }
  } finally {
    if (boardId) await api(page, 'POST', `/api/admin/speakers/displays/${boardId}/revoke`);
    if (!before.enabled) await api(page, 'PUT', '/api/admin/module-policies/superSpeakers', { availability: 'disabled' });
  }
});
