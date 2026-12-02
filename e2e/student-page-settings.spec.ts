/**
 * The teacher's Student page panel (S47, D-260 to D-262; STU-5 off means off, UX-6) on a phone at 375×812. Fictional demo data only.
 * 3-A English's settings and its Class Points switch are put back in `finally`, so later specs see a Full
 * page with every tile, as before.
 * - the panel opens from Class setup, has no serious axe finding and no sideways scroll;
 * - Simple: the count of tiles, and a seventh tile is refused with words instead of being saved;
 * - the order buttons work from the keyboard;
 * - a tile switched off in Full disappears from a child's home, and its screen cannot be opened.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { api, ensurePin, login, studentLinkUrl } from './helpers.ts';
import { en } from '../tests/messages.ts';

const CHOOSE = en['teacher.chooseClass'];

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };
type ModuleSetting = { module: string; enabled: boolean; config: Record<string, unknown> | null };
const context3A = async (page: Page) =>
  ((await api(page, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
const serious = async (page: Page) => {
  const r = await new AxeBuilder({ page }).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
};

test('the Student page panel: layout, the six-tile limit in words, order from the keyboard, and a tile off is gone from the child\'s page @mobile', async ({ page, browser }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'english');
  await ensurePin(page);
  const ctx = await context3A(page);
  const panelPath = `/api/teacher/contexts/${ctx.id}/student-page`;
  const original = (await api(page, 'GET', panelPath)).body.settings;
  const points = ((await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/modules`)).body.modules as ModuleSetting[]).find((m) => m.module === 'classPoints');
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${ctx.id}/roster`)).body.students as Array<{ id: string }>;
  const url = await studentLinkUrl(page, ctx.classId, roster[9]!.id);
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, locale: 'en-GB' });
  try {
    expect((await api(page, 'PUT', `/api/teacher/contexts/${ctx.id}/modules/classPoints`, { enabled: true, config: points?.config ?? null })).status).toBe(200);
    // Simple with five tiles after My goals and My points off.
    const simple = structuredClone(original);
    simple.layout = 'simple';
    simple.simple.on = { newGoal: true, howIsItGoing: true, showMyWork: true, points: false, achievements: true, homework: true, avatar: true };
    // Show my work counts only with a way to show work on and allowed: "Write it" needs no school switch.
    simple.ways = { ...simple.ways, text: true };
    expect((await api(page, 'PUT', panelPath, { settings: simple })).status).toBe(200);

    await page.goto('/teacher/setup');
    await page.getByRole('link', { name: 'Student page' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Student page' })).toBeVisible();
    await page.getByLabel(CHOOSE, { exact: true }).selectOption({ label: '3-A · English' });
    const panel = page.getByTestId('student-page-panel');
    await expect(panel).toHaveAttribute('data-layout', 'simple');
    await expect(panel.getByTestId('sp-tile-count')).toHaveText('6 of 6 tiles');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await serious(page)).toEqual([]);

    // A seventh tile: refused in words, nothing saved.
    await panel.getByRole('switch', { name: 'My points' }).click({ force: true });
    await expect(panel.getByTestId('sp-limit')).toHaveText('Simple shows six tiles at most. Switch one off first.');
    expect((await api(page, 'GET', panelPath)).body.settings.simple.on.points).toBe(false);

    // Order from the keyboard: "Move Show my work up" swaps it with How is it going?.
    await panel.getByRole('button', { name: 'Move Show my work up' }).focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await api(page, 'GET', panelPath)).body.settings.simple.order.slice(0, 2)).toEqual(['showMyWork', 'howIsItGoing']);

    // Full: switch My homework off; the child's home loses it and its screen cannot be opened.
    await panel.getByTestId('sp-layout-full').click();
    await expect(panel).toHaveAttribute('data-layout', 'full');
    await expect(panel.getByText('Full always has five faces', { exact: false })).toBeVisible();
    await panel.getByRole('switch', { name: 'My homework' }).click({ force: true });
    await expect.poll(async () => (await api(page, 'GET', panelPath)).body.settings.full.on.homework).toBe(false);
    const p = await phone.newPage();
    await p.goto(url);
    await expect(p.getByRole('heading', { level: 1 })).toContainText('Hello');
    const tiles = p.getByRole('navigation', { name: 'What do you want to do?' });
    await expect(tiles.getByRole('link', { name: 'New goal' })).toBeVisible();
    await expect(tiles.getByRole('link', { name: 'My homework' })).toHaveCount(0);
    await p.goto(`${new URL(url).origin}/s?screen=homework`);
    await expect(p.getByTestId('student-page')).toHaveAttribute('data-screen', 'home');
  } finally {
    await api(page, 'PUT', panelPath, { settings: original });
    await api(page, 'PUT', `/api/teacher/contexts/${ctx.id}/modules/classPoints`, { enabled: points?.enabled ?? false, config: points?.config ?? null });
    await phone.close();
  }
});
