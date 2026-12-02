/**
 * The student page's special states and Listen (S47d, D-274, D-275; UX-2, UX-6, UX-10, UX-11) on a phone at 375×812, on 3-A
 * English. Fictional demo data only; the goal made here is deleted before the child leaves.
 * - Listen with a stand-in device voice (headless Chromium has none): the first part (the h1) is
 *   outlined while it is read, a second tap stops and clears the outline; axe while reading;
 * - no connection (`context.setOffline`): the line on top; a Save keeps the words and offers Try again
 *   in place; back online, Try again saves and lands on the goal with its Saved line;
 * - Leave asks first; No stays; Yes shows "You left your page" with the focus on its title, and a reload
 *   finds the session gone ("This link no longer works").
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { api, ensurePin, login, studentLinkUrl } from './helpers.ts';

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };
const READING = '00000000-0000-7000-8000-00000000c001';

async function seriousViolations(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const r = await new AxeBuilder({ page }).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
}

test('Listen, no connection, a save kept with Try again, and Leave asks first @mobile', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const project = test.info().project.name;
  await login(page, 'english');
  await ensurePin(page);
  const ctx = ((await api(page, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${ctx.id}/roster`)).body.students as Array<{ id: string; fullName: string }>;
  // One student per project: both projects run against the same demo database.
  const student = roster[project === 'mobile' ? 17 : 16]!;
  const url = await studentLinkUrl(page, ctx.classId, student.id);
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, locale: 'en-GB' });
  // A stand-in device voice: what is said is kept on the page; the first utterance starts at once, none ends by itself.
  await phone.addInitScript(() => {
    const w = window as unknown as { __said: string[]; __cancelled: number };
    w.__said = [];
    w.__cancelled = 0;
    const synth = {
      getVoices: () => [{ lang: 'en-GB', name: 'Fictional voice', localService: true, default: true, voiceURI: 'fictional' }],
      speak: (u: { text: string; onstart?: (() => void) | null }) => {
        w.__said.push(u.text);
        if (w.__said.length === 1) setTimeout(() => u.onstart?.(), 0);
      },
      cancel: () => {
        w.__cancelled += 1;
      },
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class {
        text: string;
        voice: unknown = null;
        lang = '';
        rate = 1;
        onstart: (() => void) | null = null;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      },
      configurable: true,
    });
  });
  const p = await phone.newPage();
  let goalId: string | undefined;
  const words = `It is going well because I read every night (${project}).`;
  try {
    await p.goto(url);
    await expect(p.getByTestId('student-page')).toBeVisible();
    const subjectId = ((await api(p, 'GET', '/api/student/page')).body.subjects as Array<{ subjectId: string; name: { en: string } }>).find((x) => x.name.en === 'English')!.subjectId;
    const created = await api(p, 'POST', '/api/student/goals', { subjectId, categoryId: READING, text: `I will read a short book every week (${project}).` });
    expect(created.status).toBe(200);
    goalId = created.body.id as string;
    await p.goto(`${new URL(p.url()).pathname}?subject=${subjectId}`);
    const hello = p.getByRole('heading', { level: 1, name: `Hello, ${student.fullName}!` });
    await expect(hello).toBeVisible();

    // ---- Listen: the h1 is read first, with the outline; a second tap stops.
    const listen = p.getByRole('button', { name: 'Listen', exact: true });
    await expect(listen).toHaveAttribute('aria-pressed', 'false');
    expect((await listen.boundingBox())!.height).toBeGreaterThanOrEqual(45);
    await listen.click();
    await expect(listen).toHaveAttribute('aria-pressed', 'true');
    await expect(hello).toHaveClass(/cc-say/u);
    expect((await p.evaluate(() => (window as unknown as { __said: string[] }).__said))[0]).toBe(`Hello, ${student.fullName}!`);
    expect(await seriousViolations(p)).toEqual([]);
    await listen.click();
    await expect(listen).toHaveAttribute('aria-pressed', 'false');
    await expect(p.locator('.cc-say')).toHaveCount(0);

    // ---- No connection: the line on top; the words stay and Try again saves them later.
    await p.getByTestId('student-tile-howIsItGoing').click();
    await p.getByTestId('how-face-4').click();
    const box = p.getByLabel('My words', { exact: true });
    await box.fill(words);
    await phone.setOffline(true);
    await expect(p.getByTestId('student-offline')).toHaveText('No connection. You can still look at your page. Saving works again when you are online.');
    await p.getByRole('button', { name: 'Save', exact: true }).click();
    const failed = p.getByTestId('student-save-failed');
    await expect(failed).toBeVisible();
    await expect(failed).toContainText('This could not be saved now. Nothing is lost. Try again.');
    await expect(box).toHaveValue(words);
    expect(await seriousViolations(p)).toEqual([]);
    await phone.setOffline(false);
    await expect(p.getByTestId('student-offline')).toHaveCount(0);
    await failed.getByRole('button', { name: 'Try again' }).click();
    await expect(p.getByTestId('student-page')).toHaveAttribute('data-screen', 'goal');
    await expect(p.getByTestId('student-saved')).toBeVisible();
    await expect(p.getByTestId('student-goal')).toContainText(words);
    await expect(failed).toHaveCount(0);

    // ---- Leave asks first.
    expect((await api(p, 'DELETE', `/api/student/goals/${goalId}`)).status).toBe(200);
    goalId = undefined;
    await p.goto(new URL(p.url()).pathname);
    await p.getByTestId('student-leave').click();
    const ask = p.getByTestId('inline-confirm');
    await expect(ask).toContainText('Leave this page? You need your card to open it again.');
    await ask.getByRole('button', { name: 'No, stay' }).click();
    await expect(p.getByTestId('student-page')).toBeVisible();
    await p.getByTestId('student-leave').click();
    await p.getByTestId('inline-confirm').getByRole('button', { name: 'Yes, leave' }).click();
    const left = p.getByTestId('student-left');
    await expect(left.getByRole('heading', { level: 1 })).toHaveText('You left your page');
    await expect(left.getByRole('heading', { level: 1 })).toBeFocused();
    await expect(left).toContainText('Scan your card to open it again.');
    await expect(p.getByTestId('student-listen')).toHaveCount(0);
    expect(await seriousViolations(p)).toEqual([]);
    await p.reload();
    await expect(p.getByTestId('student-link-gone')).toBeVisible();
  } finally {
    if (goalId) await api(p, 'DELETE', `/api/student/goals/${goalId}`).catch(() => undefined);
    await phone.close();
  }
});
