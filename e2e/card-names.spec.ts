/**
 * The names on the lowest student cards (S57b, D-332; CRD-1, CPT-10): in every theme a class can choose, no letter
 * of a name, its dots and tails (Ö, İ, Ş, ç, ğ) included, meets the star tag of the Class Points total or the
 * avatar with its ring, and every card of the class stays in view. At the displays where the board uses the
 * lowest cards, under reduced motion (its tiny transitions once made the fit read an old width, and a name ran
 * under the tag), after the first fit and after the window changed size. Fictional names; the class theme,
 * the module and the lesson are put back.
 */
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { SELECTABLE_THEME_KEYS } from '../src/shared/themes.ts';
import { api, ensurePin, login } from './helpers.ts';

const SIZES = [
  { width: 1440, height: 787, scale: 2 },
  { width: 1456, height: 787, scale: 2 },
  { width: 1536, height: 703, scale: 1.25 },
] as const;
/** One line and two, short and long, with every mark a Turkish letter has above and below the line. */
const NAMES = ['Asya Şimşek', 'Sarp Ünal', 'Ece Işık', 'Fatma Gül Öztürk', 'Çağrı Ağ', 'Nilüfer Ağaoğlu', 'Gökçe Nur Çağ', 'İlkay Örs', 'Ağca Şahinbaş', 'Can Ün', 'Şule Çağ', 'Yiğit Karataş', 'Öykü Şengül'];

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };

const send = async (page: Page, command: Record<string, unknown>) => {
  const r = await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), ...command }] });
  expect(r.body.results[0].ok, JSON.stringify(r.body.results[0])).toBe(true);
  return r.body.results[0].result;
};
async function endLessons(page: Page, contextId: string) {
  const lessons = ((await api(page, 'GET', '/api/classroom/lessons/active')).body?.lessons ?? []) as Array<{ contextId: string; lessonId: string }>;
  for (const l of lessons) if (l.contextId === contextId) await send(page, { type: 'lesson.end', contextId, lessonId: l.lessonId, payload: { contextId, lessonId: l.lessonId, steps: {} } });
}

/** Every card whose name meets its tag or its avatar, by the ink of the letters, and how many cards are in view. */
function nameProblems(page: Page) {
  return page.evaluate(() => {
    const box = document.querySelector('[data-box="core.students"] > .cc-lesson-box__body')!.getBoundingClientRect();
    const pen = document.createElement('canvas').getContext('2d')!;
    const problems: string[] = [];
    let inView = 0;
    let tags = 0;
    const cards = [...document.querySelectorAll('.cc-student-card')];
    for (const card of cards) {
      if (card.getBoundingClientRect().bottom <= box.bottom + 0.5) inView += 1;
      const el = card.querySelector('.cc-student-card__name-text')!;
      const node = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE)!;
      const text = node.textContent!;
      const cs = getComputedStyle(el);
      pen.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      // The lines as they are drawn.
      const lines: Array<{ text: string; left: number; right: number; top: number; bottom: number }> = [];
      const range = document.createRange();
      for (let i = 0; i < text.length; i += 1) {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const r = range.getClientRects()[0];
        if (!r || r.width === 0) continue;
        const line = lines.find((l) => Math.abs(l.top - r.top) < 2);
        if (!line) lines.push({ text: text[i]!, left: r.left, right: r.right, top: r.top, bottom: r.bottom });
        else {
          line.text += text[i];
          if (text[i] !== ' ') line.right = Math.max(line.right, r.right);
        }
      }
      const tag = card.querySelector('.cc-student-card__tag')?.getBoundingClientRect();
      if (tag) tags += 1;
      const avatar = card.querySelector('.cc-avatar')!;
      const a = avatar.getBoundingClientRect();
      // The ring is a shadow outside the avatar's box.
      const ring = Math.max(0, ...[...getComputedStyle(avatar).boxShadow.matchAll(/0px 0px 0px (\d+(?:\.\d+)?)px/gu)].map((m) => Number(m[1])));
      const round = new DOMRect(a.left - ring, a.top - ring, a.width + 2 * ring, a.height + 2 * ring);
      for (const l of lines) {
        const m = pen.measureText(l.text.trimEnd());
        const base = l.top + ((l.bottom - l.top) * m.fontBoundingBoxAscent) / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent);
        const ink = { left: l.left, right: l.right, top: base - m.actualBoundingBoxAscent, bottom: base + m.actualBoundingBoxDescent };
        for (const [what, r] of [['the star tag', tag], ['the avatar', round]] as const)
          if (r && ink.right > r.left && ink.left < r.right && ink.bottom > r.top && ink.top < r.bottom) problems.push(`${text}: "${l.text.trim()}" meets ${what} by ${Math.min(ink.bottom - r.top, r.bottom - ink.top).toFixed(1)} px`);
      }
    }
    return { problems, hidden: cards.length - inView, tags: tags === cards.length };
  });
}

test('in every theme no name meets the star tag or the avatar, and every card is in view', async ({ page, browser }) => {
  test.setTimeout(60_000 + SELECTABLE_THEME_KEYS.length * 90_000);
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await login(admin, 'admin');
  await login(page, 'english');
  await ensurePin(page);
  const c3a = ((await api(page, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
  const theme = ((await api(admin, 'GET', '/api/admin/classes')).body.classes as Array<{ id: string; theme: string }>).find((c) => c.id === c3a.classId)!.theme;
  const modules = `/api/teacher/contexts/${c3a.id}/modules`;
  const points = ((await api(page, 'GET', modules)).body.modules as Array<{ module: string; enabled: boolean; config: unknown }>).find((m) => m.module === 'classPoints')!;
  try {
    expect((await api(page, 'PUT', `${modules}/classPoints`, { enabled: true, config: points.config })).status).toBe(200);
    await endLessons(page, c3a.id);
    const { lessonId } = (await send(page, { type: 'lesson.start', contextId: c3a.id, payload: { contextId: c3a.id, othersPresent: true, attendance: [] } })) as { lessonId: string };
    const students = (await api(page, 'GET', `/api/classroom/contexts/${c3a.id}/roster`)).body.students as Array<{ id: string }>;
    const rule = ((await api(page, 'GET', `/api/teacher/contexts/${c3a.id}/class-points/rules`)).body.rules as Array<{ id: string; value: number }>).find((r) => r.value > 0)!;
    // A total on every card, so every card has its tag.
    await send(page, { type: 'classPoints.give', contextId: c3a.id, lessonId, payload: { contextId: c3a.id, lessonId, ruleId: rule.id, ruleValue: rule.value, studentIds: students.map((s) => s.id) } });
    for (const key of SELECTABLE_THEME_KEYS) {
      expect((await api(admin, 'PATCH', `/api/admin/classes/${c3a.classId}`, { theme: key })).status, key).toBe(200);
      for (const { width, height, scale } of SIZES) {
        const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
        try {
          await ctx.route(/\/api\/classroom\/contexts\/[^/]+\/roster(?:\?|$)/u, async (route) => {
            const res = await route.fetch();
            const body = (await res.json()) as { students: Array<{ fullName: string }> };
            body.students.forEach((s, i) => (s.fullName = NAMES[i % NAMES.length]!));
            await route.fulfill({ response: res, json: body });
          });
          const d = await ctx.newPage();
          await login(d, 'english');
          await d.goto('/classroom');
          await d.getByRole('button', { name: /^3-A · English/u }).first().click();
          await expect(d.locator('.cc-student-card')).toHaveCount(students.length);
          await expect(d.locator('.cc-student-card').first()).toContainText(NAMES[0]!);
          await expect(d.locator('html')).toHaveAttribute('data-theme', key);
          await d.evaluate(() => document.fonts.ready);
          const clean = { problems: [], hidden: 0, tags: true };
          await expect.poll(() => nameProblems(d), { message: `${key} at ${width}×${height}` }).toEqual(clean);
          // The first frames after a resize count too: the class sees them.
          await d.setViewportSize({ width: width - 60, height });
          await d.waitForTimeout(300);
          await d.setViewportSize({ width, height });
          for (let i = 0; i < 6; i += 1) {
            await d.waitForTimeout(60);
            expect((await nameProblems(d)).problems, `${key} at ${width}×${height}, just after a resize`).toEqual([]);
          }
          await expect.poll(() => nameProblems(d), { message: `${key} at ${width}×${height} after a resize` }).toEqual(clean);
        } finally {
          await ctx.close();
        }
      }
    }
  } finally {
    await endLessons(page, c3a.id);
    await api(page, 'PUT', `${modules}/classPoints`, { enabled: points.enabled, config: points.config });
    await api(admin, 'PATCH', `/api/admin/classes/${c3a.classId}`, { theme });
    await adminCtx.close();
  }
});
