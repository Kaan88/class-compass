/** SPIKE round 2: decoration levels and frame options. Run: npx playwright test -c playwright.spike.config.ts spike-shots2 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, ensurePin, login, studentLinkUrl } from './helpers.ts';

const OUT = 'C:/Users/kaank/AppData/Local/Temp/claude/278afe826572befd/6eff9ff6-9f12-47e6-a28a-4599a792ef18/scratchpad/theme-spike/shots2';
fs.mkdirSync(OUT, { recursive: true });
const index: Array<{ file: string; caption: string }> = [];
const contrast: Array<Record<string, unknown>> = [];
type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };

async function endActiveLessons(page: Page) {
  const active = await api(page, 'GET', '/api/classroom/lessons/active');
  for (const l of (active.body?.lessons ?? []) as Array<{ contextId: string; lessonId: string }>) {
    await api(page, 'POST', '/api/commands', {
      commands: [{ opId: randomUUID(), type: 'lesson.end', contextId: l.contextId, lessonId: l.lessonId, payload: { contextId: l.contextId, lessonId: l.lessonId, steps: {} } }],
    });
  }
}
const lum = (r: number, g: number, b: number) => {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const cr = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

async function display(browser: Browser, opts: { level: string; frame: string; glass: boolean; w: number; h: number; scale: number; mobile?: boolean }) {
  const ctx = await browser.newContext({ viewport: { width: opts.w, height: opts.h }, deviceScaleFactor: opts.scale, hasTouch: true, isMobile: opts.mobile });
  await ctx.addInitScript((o) => {
    localStorage.setItem('cc.spike.level', o.level);
    if (o.frame === 'default') localStorage.removeItem('cc.spike.edge');
    else localStorage.setItem('cc.spike.edge', o.frame);
    localStorage.setItem('cc.spike.glass', o.glass ? '1' : '0');
  }, opts);
  return ctx;
}

test('round 2 screenshots', async ({ browser }) => {
  test.setTimeout(1_200_000);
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
  const sid = students.find((s) => s.link?.url)!.id;
  const url = await studentLinkUrl(teacher, c3A.classId, sid);

  const classroom = async (key: string, name: string, level: string, frame: string, caption: string, glass = false, w = 1536, h = 703, scale = 1.25) => {
    const ctx = await display(browser, { level, frame, glass, w, h, scale });
    const d = await ctx.newPage();
    await login(d, 'english');
    await d.goto('/classroom');
    await d.getByRole('button', { name: /3-A · (English|İngilizce)/u }).first().click();
    await expect(d.getByTestId('lesson-dashboard')).toBeVisible();
    await expect(d.locator('html')).toHaveAttribute('data-pic-deco', level);
    await d.waitForTimeout(2500);
    await d.addStyleTag({ content: '.cc-toast { visibility: hidden !important; }' });
    const buf = await d.screenshot();
    fs.writeFileSync(`${OUT}/${name}.png`, buf);
    index.push({ file: `${name}.png`, caption });
    if (level === 'full' && (glass || frame === 'default')) {
      // Contrast of the theme's dark ink on empty card pixels (where no child is on top).
      const pts = await d.evaluate(() => {
        const out: Array<[number, number]> = [];
        for (const el of document.querySelectorAll<HTMLElement>('.cc-lesson-box__body > .cc-card, .cc-lesson-box__body > .cc-counter-panel > .cc-card, .cc-student-card')) {
          const r = el.getBoundingClientRect();
          for (let i = 1; i < 8; i++) for (let j = 1; j < 5; j++) {
            const x = r.left + (r.width * i) / 8;
            const y = r.top + (r.height * j) / 5;
            if (document.elementFromPoint(x, y) === el) out.push([x, y]);
          }
        }
        return out;
      });
      const cs = await d.evaluate(() => ({ ink: getComputedStyle(document.documentElement).getPropertyValue('--cc-text').trim(), muted: getComputedStyle(document.documentElement).getPropertyValue('--cc-text-muted').trim() }));
      const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
      const ink = lum(...hex(cs.ink));
      const muted = lum(...hex(cs.muted));
      const ratios: number[] = [];
      const ratiosM: number[] = [];
      for (const [x, y] of pts) {
        const o = (Math.round(y * scale) * info.width + Math.round(x * scale)) * info.channels;
        const L = lum(data[o]!, data[o + 1]!, data[o + 2]!);
        ratios.push(cr(L, ink));
        ratiosM.push(cr(L, muted));
      }
      ratios.sort((a, b) => a - b);
      ratiosM.sort((a, b) => a - b);
      contrast.push({ name, key, glass, samples: pts.length, inkMin: +ratios[0]!.toFixed(2), inkP5: +ratios[Math.floor(ratios.length * 0.05)]!.toFixed(2), mutedMin: +ratiosM[0]!.toFixed(2), mutedP5: +ratiosM[Math.floor(ratiosM.length * 0.05)]!.toFixed(2) });
    }
    return { ctx, d };
  };

  try {
    for (const t of [
      { key: 'deepsea', n: 'deepsea' },
      { key: 'explorerpics', n: 'explorer-pictures' },
    ]) {
      expect((await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme: t.key })).status).toBe(200);
      await endActiveLessons(teacher);
      await api(teacher, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.start', contextId: c3A.id, payload: { contextId: c3A.id, othersPresent: true, attendance: [] } }] });
      {
        const { ctx } = await classroom(t.key, `${t.n}-full`, 'full', 'default', `${t.n}: Full, frame engine with the theme's own declaration, classroom 3-A 1536x703@1.25`);
        await ctx.close();
      }
      for (const f of ['straight', 'softWave', 'deckled']) {
        const ctx = await display(browser, { level: 'full', frame: f, glass: false, w: 1536, h: 703, scale: 2 });
        const d = await ctx.newPage();
        await login(d, 'english');
        await d.goto('/classroom');
        await d.getByRole('button', { name: /3-A · (English|İngilizce)/u }).first().click();
        await expect(d.getByTestId('lesson-dashboard')).toBeVisible();
        await d.waitForTimeout(1800);
        await d.addStyleTag({ content: '.cc-toast { visibility: hidden !important; }' });
        const clipOf = async (sel: string, pad: number) => {
          const b = (await d.locator(sel).first().boundingBox())!;
          return { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: b.width + pad * 2, height: b.height + pad * 2 };
        };
        for (const [bk, nm] of [['core.timer', 'timer'], ['routine', 'stage']] as const) {
          fs.writeFileSync(`${OUT}/${t.n}-closeup-${nm}-${f}.png`, await d.screenshot({ clip: await clipOf(`[data-box="${bk}"]`, 16) }));
          index.push({ file: `${t.n}-closeup-${nm}-${f}.png`, caption: `${t.n}: close-up of the ${nm} box at 2x, edge preset ${f}` });
        }
        await d.getByRole('button', { name: 'Points and achievements' }).click();
        await d.waitForTimeout(800);
        const modal = d.locator('.cc-modal').first();
        if (await modal.count()) {
          fs.writeFileSync(`${OUT}/${t.n}-closeup-dialog-${f}.png`, await d.screenshot({ clip: await clipOf('.cc-modal', 24) }));
          index.push({ file: `${t.n}-closeup-dialog-${f}.png`, caption: `${t.n}: close-up of the Points and achievements dialog (top part) at 2x, edge preset ${f}` });
        }
        await ctx.close();
      }
      if (t.key === 'deepsea') {
        for (const lv of ['calm', 'balanced']) {
          const { ctx } = await classroom(t.key, `deepsea-${lv}`, lv, 'default', `Deep Sea: ${lv}, classroom 3-A`);
          await ctx.close();
        }
        const g = await classroom(t.key, 'deepsea-full-glass', 'full', 'default', 'Deep Sea: Full with frosted-glass card fills (78% surface + blur 10px)', true);
        // Celebration with Deep Sea at Full.
        await g.ctx.close();
      } else {
        for (const lv of ['calm', 'balanced']) {
          const { ctx } = await classroom(t.key, `explorer-pictures-${lv}`, lv, 'default', `Explorer (pictures): ${lv}, classroom 3-A`);
          await ctx.close();
        }
      }
      // Celebration at Full, frame B.
      {
        const { ctx, d } = await classroom(t.key, `${t.n}-celebration-tmp`, 'full', 'default', 'tmp');
        index.pop();
        fs.rmSync(`${OUT}/${t.n}-celebration-tmp.png`);
        await d.evaluate(() => (window as unknown as { __ccCelebrate: (m: string) => void }).__ccCelebrate('Well done!'));
        await d.waitForTimeout(1200);
        fs.writeFileSync(`${OUT}/${t.n}-celebration.png`, await d.screenshot());
        index.push({ file: `${t.n}-celebration.png`, caption: `${t.n}: celebration at Full (burst kept in the side bands, mascot bottom-left)` });
        await ctx.close();
      }
      // Student phone at Full.
      {
        const ctx = await display(browser, { level: 'full', frame: 'default', glass: false, w: 390, h: 844, scale: 2, mobile: true });
        const sp = await ctx.newPage();
        await sp.goto(url);
        await expect(sp.getByTestId('student-page')).toBeVisible();
        await sp.waitForTimeout(1500);
        fs.writeFileSync(`${OUT}/${t.n}-student-phone-full.png`, await sp.screenshot());
        index.push({ file: `${t.n}-student-phone-full.png`, caption: `${t.n}: student home page on a phone at Full (390x844@2x)` });
        await ctx.close();
      }
      await endActiveLessons(teacher);
    }
  } finally {
    await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme: original });
    await endActiveLessons(teacher);
    fs.writeFileSync(`${OUT}/index.json`, JSON.stringify(index, null, 2));
    fs.writeFileSync(`${OUT}/contrast.json`, JSON.stringify(contrast, null, 2));
  }
});
