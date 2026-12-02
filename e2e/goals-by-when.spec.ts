/**
 * S48 (D-284, D-285; GOL-2, STU-2): a goal's "by when" day on the student page. On a phone (375 and
 * 320 px) a child opens their own goal, chooses "In a week" and sees the day under the goal with the
 * Saved line; a goal whose day is two days away shows "Soon" with its bell on its card. Axe, the size
 * floors (D-268) and whole words (D-286) on the picker. Fictional demo data only: the goals made here are
 * deleted afterwards.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { api, ensurePin, login, studentLinkUrl, studentSizeProblems, wordBreaks } from './helpers.ts';

type Ctx = { id: string; classId: string; className: string; subjectId: string; subjectName: { en: string } };
const READING = '00000000-0000-7000-8000-00000000c001';

async function seriousViolations(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const r = await new AxeBuilder({ page }).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
}
/** Today in Istanbul (the demo school's and the browser's time zone) plus `days`, as `YYYY-MM-DD`. */
const dayFromToday = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });

test('a child sets the by-when day of their own goal on a phone and sees Soon on a goal whose day is near @mobile', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const project = test.info().project.name;
  await login(page, 'english');
  await ensurePin(page);
  const ctx = ((await api(page, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${ctx.id}/roster`)).body.students as Array<{ id: string }>;
  const student = roster[project === 'mobile' ? 15 : 14]!;
  const url = await studentLinkUrl(page, ctx.classId, student.id);
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, locale: 'en-GB', timezoneId: 'Europe/Istanbul' });
  const p = await phone.newPage();
  const made: string[] = [];
  let teacherGoal: string | undefined;
  try {
    await p.goto(url);
    await expect(p.getByTestId('student-page')).toBeVisible();
    const own = await api(p, 'POST', '/api/student/goals', { subjectId: ctx.subjectId, categoryId: READING, text: `I will read a story to my family (${project}).` });
    expect(own.status).toBe(200);
    made.push(own.body.id);
    // The teacher's goal for this child, due in two days: "Soon" on its card.
    const t = await api(page, 'POST', `/api/teacher/contexts/${ctx.id}/students/${student.id}/goals`, { categoryId: READING, text: `Read aloud for five minutes (${project}).`, reviewOn: dayFromToday(2) });
    expect(t.status).toBe(200);
    teacherGoal = t.body.id;

    await p.goto(`${new URL(p.url()).origin}/s?screen=goals&subject=${ctx.subjectId}`);
    const soonCard = p.getByTestId('student-goal-card').filter({ hasText: 'Read aloud for five minutes' });
    await expect(soonCard.getByTestId('student-soon')).toHaveText('Soon');
    await expect(soonCard.getByTestId('student-bywhen')).toContainText('By when:');

    await p.getByTestId('student-goal-card').filter({ hasText: 'I will read a story to my family' }).click();
    await p.getByRole('button', { name: 'By when? Choose a day' }).click();
    const picker = p.getByTestId('student-bywhen-picker');
    await expect(picker.getByRole('button', { name: 'In a week' })).toBeVisible();
    expect(await seriousViolations(p)).toEqual([]);
    expect(await studentSizeProblems(p)).toEqual([]);
    for (const width of [375, 320]) {
      await p.setViewportSize({ width, height: 812 });
      expect(await wordBreaks(p, '[data-testid="student-bywhen-picker"]'), `whole words at ${width} px`).toEqual([]);
    }
    await picker.getByRole('button', { name: 'In a week' }).click();
    await expect(p.getByTestId('student-saved')).toContainText('Your day is saved.');
    await expect(p.getByTestId('student-goal').getByTestId('student-bywhen')).toContainText('By when:');
    await expect(p.getByTestId('student-goal').getByTestId('student-soon')).toHaveCount(0);
    const stored = (await api(page, 'GET', `/api/teacher/contexts/${ctx.id}/students/${student.id}/goals`)).body.goals as Array<{ id: string; reviewOn: string | null }>;
    expect(stored.find((g) => g.id === made[0])?.reviewOn).toBe(dayFromToday(7));
  } finally {
    for (const id of made) await api(p, 'DELETE', `/api/student/goals/${id}`);
    if (teacherGoal) await api(page, 'PATCH', `/api/teacher/goals/${teacherGoal}`, { status: 'archived' });
    await phone.close();
  }
});
