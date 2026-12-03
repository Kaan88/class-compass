/** SPIKE round 3: five picture themes. Run: npx playwright test -c playwright.spike.config.ts spike-shots3 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, ensurePin, login, studentLinkUrl } from './helpers.ts';

const OUT = 'C:/Users/kaank/AppData/Local/Temp/claude/278afe826572befd/6eff9ff6-9f12-47e6-a28a-4599a792ef18/scratchpad/theme-spike/shots3';
fs.mkdirSync(OUT, { recursive: true });
const index: Array<{ file: string; caption: string }> = [];
type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };

const THEMES = [
  { key: 'explorerpics', n: 'explorer-pictures', level: 'full' },
  { key: 'deepsea', n: 'deepsea', level: 'full' },
  { key: 'football', n: 'football', level: 'balanced' },
  { key: 'arena', n: 'arena', level: 'balanced' },
  { key: 'popstage', n: 'popstage', level: 'balanced' },
] as const;

async function endActiveLessons(page: Page) {
  const active = await api(page, 'GET', '/api/classroom/lessons/active');
  for (const l of (active.body?.lessons ?? []) as Array<{ contextId: string; lessonId: string }>) {
    await api(page, 'POST', '/api/commands', {
      commands: [{ opId: randomUUID(), type: 'lesson.end', contextId: l.contextId, lessonId: l.lessonId, payload: { contextId: l.contextId, lessonId: l.lessonId, steps: {} } }],
    });
  }
}

async function newCtx(browser: Browser, level: string, w: number, h: number, scale: number, mobile = false) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale, hasTouch: true, isMobile: mobile });
  await ctx.addInitScript((lv) => {
    localStorage.setItem('cc.spike.level', lv);
    localStorage.removeItem('cc.spike.edge');
    localStorage.setItem('cc.spike.glass', '0');
  }, level);
  return ctx;
}

test('round 3 screenshots', async ({ browser }) => {
  test.setTimeout(1_500_000);
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await login(admin, 'admin');
  const tctx = await browser.newContext();
  const teacher = await tctx.newPage();
  await login(teacher, 'english');
  await ensurePin(teacher);
  await endActiveLessons(teacher);
  const c3A = ((await api(teacher, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
  const classes = (await api(admin, 'GET', '/api/admin/classes')).body.classes as Array<{ id: string; theme: string }>;
  const original = classes.find((c) => c.id === c3A.classId)!.theme;
  const students = (await api(teacher, 'GET', `/api/teacher/classes/${c3A.classId}/student-links`)).body.students as Array<{ id: string; link: { url: string | null } | null }>;
  const url = await studentLinkUrl(teacher, c3A.classId, students.find((s) => s.link?.url)!.id);

  const board = async (name: string, level: string, caption: string, opts: { stage?: boolean; celebrate?: boolean } = {}) => {
    await endActiveLessons(teacher);
    await api(teacher, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.start', contextId: c3A.id, payload: { contextId: c3A.id, othersPresent: true, attendance: [] } }] });
    const ctx = await newCtx(browser, level, 1536, 703, opts.stage ? 2 : 1.25);
    const d = await ctx.newPage();
    await login(d, 'english');
    await d.goto('/classroom');
    await d.getByRole('button', { name: /3-A · (English|İngilizce)/u }).first().click();
    await expect(d.getByTestId('lesson-dashboard')).toBeVisible();
    await expect(d.locator('html')).toHaveAttribute('data-pic-deco', level);
    // The class counter at 4 of 10, so empty and filled pieces can be compared.
    await d.waitForTimeout(2500);
    const add = d.locator('.cc-lesson-box__body:not([inert]) [data-testid="counter-bar"] button[aria-label]:visible').first();
    for (let i = 0; i < 4 && (await add.count()); i++) {
      await add.click({ timeout: 4000 }).catch(() => console.log('NOCLICK', name));
      await d.waitForTimeout(800);
    }
    await d.waitForTimeout(2200);
    await d.addStyleTag({ content: '.cc-toast { visibility: hidden !important; }' });
    if (opts.stage) {
      const b = (await d.locator('[data-box="routine"]').first().boundingBox())!;
      fs.writeFileSync(`${OUT}/${name}.png`, await d.screenshot({ clip: { x: Math.max(0, b.x - 18), y: Math.max(0, b.y - 18), width: b.width + 36, height: b.height + 36 } }));
    } else {
      if (opts.celebrate) {
        await d.evaluate(() => (window as unknown as { __ccCelebrate: (m: string) => void }).__ccCelebrate('Well done!'));
        await d.waitForTimeout(1000);
      }
      fs.writeFileSync(`${OUT}/${name}.png`, await d.screenshot());
    }
    index.push({ file: `${name}.png`, caption });
    await ctx.close();
  };

  try {
    for (const t of THEMES) {
      expect((await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme: t.key })).status).toBe(200);
      await endActiveLessons(teacher);
      await api(teacher, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.start', contextId: c3A.id, payload: { contextId: c3A.id, othersPresent: true, attendance: [] } }] });
      await board(`${t.n}-classroom-${t.level}`, t.level, `${t.n}: classroom 3-A at ${t.level} (the theme's recommended level), counter at 4 of 10, 1536x703@1.25`);
      await board(`${t.n}-celebration`, t.level, `${t.n}: celebration about 1 s in (sprites only on free spots)`, { celebrate: true });
      await board(`${t.n}-stage-closeup`, t.level, `${t.n}: stage box close-up at 2x`, { stage: true });
      const ctx = await newCtx(browser, t.level, 390, 844, 2, true);
      const sp = await ctx.newPage();
      await sp.goto(url);
      await expect(sp.getByTestId('student-page')).toBeVisible();
      await sp.waitForTimeout(1500);
      fs.writeFileSync(`${OUT}/${t.n}-student-phone.png`, await sp.screenshot());
      index.push({ file: `${t.n}-student-phone.png`, caption: `${t.n}: student home page on a phone (390x844@2x)` });
      await ctx.close();
      if (t.key === 'deepsea') {
        for (const lv of ['calm', 'balanced', 'full']) await board(`deepsea-level-${lv}`, lv, `Deep Sea at ${lv}, after tuning`);
      }
    }
  } finally {
    await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme: original });
    await endActiveLessons(teacher);
    fs.writeFileSync(`${OUT}/index.json`, JSON.stringify(index, null, 2));
  }
});
