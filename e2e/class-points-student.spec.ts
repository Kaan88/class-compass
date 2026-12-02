/**
 * Class Points on the student page (S38d, CPT-13, D-220, D-221, D-223). Fictional demo data only. The module, the
 * class language and a step it added are put back; the child's character choice, the one point it gives and the
 * reward that point reaches stay (the e2e database is thrown away). On a phone at 375×812:
 * - the home screen has a "My points" tile; its screen shows the child's own total (the same number the
 *   teacher's overview shows), what is next, the ladder in words, the privileges, no minus anywhere;
 * - the child chooses a character at home: it is saved at once, kept after a reload, and shows on the board's
 *   classroom card;
 * - a reward reached since the last visit is celebrated once (and only once: not after a reload);
 * - axe on the screen, in English and in Turkish.
 */
import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { api, ensurePin, login, studentLinkUrl } from './helpers.ts';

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
const serious = async (page: Page) => {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const r = await new AxeBuilder({ page }).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
};

test('a child sees their own points, chooses a character at home and is celebrated once for a new reward, in English and Turkish @mobile', async ({ page, browser }) => {
  test.setTimeout(240_000);
  await login(page, 'english');
  await ensurePin(page);
  await endActiveLessons(page);
  const ctx = await context3A(page);
  const original = ((await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/modules`)).body.modules as ModuleSetting[]).find((m) => m.module === 'classPoints');
  expect((await api(page, 'PUT', `/api/teacher/contexts/${ctx.id}/modules/classPoints`, { enabled: true, config: original?.config ?? null })).status).toBe(200);
  await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/class-points/rules`); // the teacher's side seeds the starting pictures
  // One child per project: both projects run against the same demo database.
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${ctx.id}/roster`)).body.students as Array<{ id: string; fullName: string }>;
  const child = roster[test.info().project.name === 'mobile' ? 7 : 6]!;
  const overviewOf = async () => ((await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/class-points`)).body.students as Array<{ id: string; total: number }>).find((x) => x.id === child.id)!;
  const stepsPath = `/api/teacher/contexts/${ctx.id}/class-points/steps`;
  const liveSteps = async () => ((await api(page, 'GET', stepsPath)).body.steps as Array<{ id: string; threshold: number; archived: boolean }>).filter((s) => !s.archived);
  const url = await studentLinkUrl(page, ctx.classId, child.id);
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, locale: 'en-GB' });
  const p = await phone.newPage();
  let createdStep: string | null = null;
  try {
    // A step one above the child's total, so the next point reaches something (the seed may already hold one there).
    const before = await overviewOf();
    const target = before.total + 1;
    if (!(await liveSteps()).some((s) => s.threshold === target)) {
      const made = await api(page, 'POST', stepsPath, { threshold: target, kind: 'privilege', label: { en: 'Sit next to a friend', tr: 'Arkadaşının yanına otur' } });
      expect(made.status).toBe(200);
      createdStep = made.body.step.id as string;
    }

    // The home tile and the screen: the child's own total, the same one the teacher sees.
    await p.goto(url);
    await expect(p.getByTestId('student-page')).toBeVisible();
    const tile = p.getByTestId('student-tile-points');
    await expect(tile).toBeVisible();
    await tile.click();
    await expect(p.getByTestId('student-points')).toBeVisible();
    await expect(p.locator('#student-screen-title')).toHaveText('My points');
    await expect(p.getByTestId('student-points-total')).toHaveText(`${before.total} ${before.total === 1 ? 'point' : 'points'}`);
    await expect(p.getByTestId('student-points-next')).toContainText('more');
    const text = (await p.getByTestId('student-points').innerText()).toLowerCase();
    // Positive things only: no minus, no rank, no other child.
    expect(text).not.toMatch(/minus|did not listen|rank/u);
    for (const other of roster.filter((x) => x.id !== child.id).slice(0, 6)) expect(text).not.toContain(other.fullName.toLowerCase());
    expect(await serious(p)).toEqual([]);
    expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

    // Choosing a character at home: saved at once, kept after a reload.
    const options = p.getByTestId('student-points-option');
    await expect(options.first()).toBeVisible();
    expect(await options.count()).toBeGreaterThanOrEqual(2);
    const last = options.nth((await options.count()) - 1);
    const name = (await last.locator('.cc-points__choice-name').innerText()).trim();
    await last.click();
    await expect(p.getByTestId('student-points-status')).toContainText(`${name} is now your character.`);
    await expect(last).toHaveAttribute('aria-pressed', 'true');
    await p.reload();
    await expect(p.getByTestId('student-points-options').getByRole('button', { pressed: true })).toContainText(name);
    // The chosen tile's accent ring keeps room around the circle and "Chosen" (S47 fifth review).
    const room = await p.getByTestId('student-points-options').getByRole('button', { pressed: true }).evaluate((b) => {
      const box = b.getBoundingClientRect();
      const kids = [...b.children].map((k) => k.getBoundingClientRect());
      return Math.min(Math.min(...kids.map((k) => k.top)) - box.top - b.clientTop, box.bottom - b.clientTop - Math.max(...kids.map((k) => k.bottom)));
    });
    expect(room).toBeGreaterThanOrEqual(6);
    // 200 % text on a 375 and a 320 px phone: no sideways scroll, and a reward's name keeps whole words, never a letter a line (S47 fifth review).
    await p.evaluate(() => document.documentElement.style.setProperty('--cc-text-scale', '2'));
    for (const width of [375, 320]) {
      await p.setViewportSize({ width, height: 812 });
      expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width} px at 200 % text`).toBeLessThanOrEqual(0);
      const narrowest = await p.locator('.cc-points__what > span').evaluateAll((els) => Math.min(...els.map((e) => e.getBoundingClientRect().width)));
      expect(narrowest, `${width} px at 200 % text`).toBeGreaterThan(100);
    }
    await p.evaluate(() => document.documentElement.style.setProperty('--cc-text-scale', '1'));
    await p.setViewportSize({ width: 375, height: 812 });

    // The classroom card (teacher side) shows the same character.
    const card = (await api(page, 'GET', `/api/classroom/contexts/${ctx.id}/students/${child.id}/card`)).body.items.find((i: { key: string }) => i.key === 'classPoints');
    expect(card.data.character.name.en).toBe(name);

    // A point is given in class: the next visit celebrates the reward once, and not again after a reload.
    expect((await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.start', contextId: ctx.id, payload: { contextId: ctx.id, othersPresent: true, attendance: [] } }] })).status).toBe(200);
    const lessonId = ((await api(page, 'GET', '/api/classroom/lessons/active')).body.lessons as Array<{ lessonId: string }>)[0]!.lessonId;
    const rules = (await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/class-points/rules`)).body.rules as Array<{ id: string; label: { en: string } }>;
    const raised = rules.find((r) => r.label.en === 'Raised hand')!;
    const given = await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'classPoints.give', contextId: ctx.id, lessonId, payload: { contextId: ctx.id, lessonId, ruleId: raised.id, ruleValue: 1, studentIds: [child.id] } }] });
    expect(given.body.results[0].ok).toBe(true);
    await endActiveLessons(page);
    await p.goto(url);
    await expect(p.getByTestId('celebration')).toBeVisible();
    await expect(p.getByTestId('celebration')).toContainText(/You reached \d+ points?|new rewards?/u);
    await expect(p.getByTestId('student-points-total')).toHaveCount(0); // still on the home screen
    await p.getByTestId('student-tile-points').click();
    await expect(p.getByTestId('student-points-total')).toHaveText(`${target} ${target === 1 ? 'point' : 'points'}`);
    await expect(p.getByTestId('student-points-ladder').locator('[data-state="reached"]').filter({ hasText: `At ${target} point` })).toHaveCount(1);
    await p.waitForTimeout(3_000);
    await p.reload();
    await expect(p.getByTestId('student-points')).toBeVisible();
    await p.waitForTimeout(1_500);
    await expect(p.getByTestId('celebration')).toHaveCount(0);

    // Turkish: the second language on, the switch, the same screen in Turkish, axe again.
    expect((await api(page, 'PUT', `/api/teacher/classes/${ctx.classId}/language`, { mainLanguage: 'en', secondLanguageEnabled: true })).status).toBe(200);
    await p.reload();
    await p.getByRole('button', { name: 'Türkçe' }).click();
    await expect(p.locator('#student-screen-title')).toHaveText('Puanlarım');
    await expect(p.getByTestId('student-points-total')).toContainText('puan');
    expect(await serious(p)).toEqual([]);
  } finally {
    await phone.close();
    await api(page, 'PUT', `/api/teacher/classes/${ctx.classId}/language`, { mainLanguage: 'en', secondLanguageEnabled: false });
    await endActiveLessons(page);
    if (createdStep) await api(page, 'POST', `/api/teacher/class-points/steps/${createdStep}/archive`, { archived: true });
    await api(page, 'PUT', `/api/teacher/contexts/${ctx.id}/modules/classPoints`, { enabled: original?.enabled ?? false, config: original?.config ?? null });
  }
});
