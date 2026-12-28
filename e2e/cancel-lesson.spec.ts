/**
 * "Cancel this lesson" (D-360; LES-1, LES-3, LES-4, ATT-2, RPT-5, D-190, A11Y): a lesson started by mistake on the
 * classroom display is cancelled from End lesson, by keyboard and in English and Turkish; the day's attendance is what it
 * was before and the report does not count the lesson; the class can be started again at once. After a point it is refused
 * and the screen says why; offline it waits. The question fits the classroom displays and a phone. Fictional demo data only.
 * With CC_SHOTS=<folder> it also saves pictures of the button, the question and the reason.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { translate, type Locale, type MessageKey } from '../src/shared/i18n/index.ts';
// Every dictionary registered, staff strings included (D-182).
import '../tests/messages.ts';
import { api, ensurePin, login, openTeacherPart, PIN, wordBreaks } from './helpers.ts';

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };
const SIZES = [
  { width: 1536, height: 864 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
];

async function command(page: Page, type: string, contextId: string, payload: Record<string, unknown> = {}) {
  const lessonId = payload.lessonId as string | undefined;
  const r = await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type, contextId, ...(lessonId ? { lessonId } : {}), payload: { contextId, ...payload } }] });
  expect(r.body.results[0], type).toMatchObject({ ok: true });
  return r.body.results[0].result;
}
const activeLessons = async (page: Page) => ((await api(page, 'GET', '/api/classroom/lessons/active')).body?.lessons ?? []) as Array<{ contextId: string; lessonId: string }>;
async function endActiveLessons(page: Page) {
  for (const l of await activeLessons(page)) await command(page, 'lesson.end', l.contextId, { lessonId: l.lessonId, steps: {} });
}

/** The classroom display, and the same teacher's own computer (unlocked) for what only the teacher area shows. */
async function devices(browser: Browser) {
  const board = await browser.newContext({ viewport: { width: 1536, height: 864 }, reducedMotion: 'reduce' });
  const office = await browser.newContext();
  const page = await board.newPage();
  const desk = await office.newPage();
  await login(page, 'english');
  await ensurePin(page);
  await login(desk, 'english');
  await api(desk, 'POST', '/api/auth/pin/unlock', { pin: PIN });
  await endActiveLessons(page);
  const ctx = ((await api(desk, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
  return { page, desk, ctx, close: () => Promise.all([board.close(), office.close()]) };
}

const setLanguage = async (desk: Page, ctx: Ctx, mainLanguage: Locale) => expect((await api(desk, 'PUT', `/api/teacher/classes/${ctx.classId}/language`, { mainLanguage, secondLanguageEnabled: false })).status).toBe(200);
type Mark = { studentId: string; status: string | null; note: string | null; recordedByName: string | null };
async function attendance(desk: Page, ctx: Ctx) {
  const r = await api(desk, 'GET', `/api/teacher/classes/${ctx.classId}/attendance`);
  expect(r.status).toBe(200);
  return { date: r.body.date as string, lessons: (r.body.lessons as unknown[]).length, marks: (r.body.students as Mark[]).map((s) => ({ studentId: s.studentId, status: s.status, note: s.note, by: s.recordedByName })) };
}
const setMark = async (desk: Page, ctx: Ctx, date: string, studentId: string, status: string | null, note: string | null = null) =>
  expect((await api(desk, 'PUT', `/api/teacher/classes/${ctx.classId}/attendance`, { date, studentId, status, note })).status).toBe(200);
/** The report's overview: every number of it (lessons held, days, abandoned, ended by itself). */
async function overview(desk: Page, ctx: Ctx, date: string) {
  const r = await api(desk, 'GET', `/api/teacher/contexts/${ctx.id}/report?from=${date}&to=${date}`);
  expect(r.status).toBe(200);
  return (r.body.sections as Array<{ key: string; metrics: unknown }>).find((s) => s.key === 'overview')!.metrics;
}

async function openEnd(page: Page, T: (k: MessageKey) => string) {
  await page.goto('/classroom');
  await page.getByRole('button', { name: /^3-A · (English|İngilizce)/u }).first().click();
  await page.getByRole('button', { name: T('lesson.end'), exact: true }).click();
  await expect(page.getByTestId('end-lesson')).toBeVisible();
}

/** Nothing sideways, no broken word, no axe finding, touch targets; a picture of each size. */
async function looksRight(page: Page, name: string, buttons: string[]) {
  const box = page.getByTestId('cancel-lesson');
  for (const size of SIZES) {
    await page.setViewportSize(size);
    const where = `${name} at ${size.width}x${size.height}`;
    await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expect(box, where).toBeInViewport({ ratio: 1 });
    for (const b of buttons) expect((await box.getByRole('button', { name: b, exact: true }).boundingBox())!.height, `${where}: ${b}`).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where).toBeLessThanOrEqual(0);
    expect(await wordBreaks(page, '[data-testid="cancel-lesson"]'), where).toEqual([]);
    if (process.env.CC_SHOTS) await page.screenshot({ path: path.join(process.env.CC_SHOTS, `${name}-${size.width}x${size.height}.png`) });
  }
  await page.setViewportSize(SIZES[0]!);
  expect((await new AxeBuilder({ page }).include('[data-testid="end-lesson"]').analyze()).violations.map((v) => v.id), name).toEqual([]);
}

for (const lang of ['en', 'tr'] as Locale[]) {
  test(`a lesson started by mistake is cancelled: attendance is back, the report does not count it (${lang})`, async ({ browser }) => {
    test.setTimeout(180_000);
    const T = (k: MessageKey) => translate(lang, k);
    const { page, desk, ctx, close } = await devices(browser);
    const original = await attendance(desk, ctx);
    try {
      await setLanguage(desk, ctx, lang);
      // Before the lesson: one child recorded as absent, one not recorded at all.
      const [first, second] = [original.marks[0]!, original.marks[1]!];
      await setMark(desk, ctx, original.date, first.studentId, 'absent', 'Doctor');
      await setMark(desk, ctx, original.date, second.studentId, null);
      const before = await attendance(desk, ctx);
      const counted = await overview(desk, ctx, original.date);

      // Started on the display: the absent child is marked present and everyone else is confirmed.
      await command(page, 'lesson.start', ctx.id, { attendance: [{ studentId: first.studentId, status: 'present' }], othersPresent: true });
      const during = await attendance(desk, ctx);
      expect(during.marks.slice(0, 2).map((m) => m.status)).toEqual(['present', 'present']);
      expect(during.lessons).toBe(before.lessons + 1);
      await openEnd(page, T);
      const box = page.getByTestId('cancel-lesson');
      await looksRight(page, `${lang}-1-offered`, [T('lesson.cancel.button')]);

      // By keyboard: the question opens on its safe answer, and No goes back to the button.
      await box.getByRole('button', { name: T('lesson.cancel.button') }).press('Enter');
      await expect(box.getByRole('group', { name: T('lesson.cancel.question') })).toBeVisible();
      await expect(box.getByRole('button', { name: T('lesson.cancel.no') })).toBeFocused();
      await looksRight(page, `${lang}-2-question`, [T('lesson.cancel.yes'), T('lesson.cancel.no')]);
      await page.waitForTimeout(800); // a question that just appeared ignores presses (D-356)
      await box.getByRole('button', { name: T('lesson.cancel.no') }).press('Enter');
      await expect(box.getByRole('button', { name: T('lesson.cancel.button') })).toBeFocused();
      expect(await activeLessons(page)).toHaveLength(1);

      await box.getByRole('button', { name: T('lesson.cancel.button') }).click();
      await page.waitForTimeout(800);
      await box.getByRole('button', { name: T('lesson.cancel.yes') }).press('Enter');
      // The start screen of the class, without a summary; everything is as it was.
      await expect(page.getByTestId('no-lesson')).toBeVisible();
      await expect(page.getByTestId('no-lesson').getByRole('heading')).toBeFocused();
      await expect(page.getByText(T('lesson.toast.cancelled').replace('{cls}', lang === 'en' ? '3-A · English' : '3-A · İngilizce'))).toBeVisible();
      if (process.env.CC_SHOTS) await page.screenshot({ path: path.join(process.env.CC_SHOTS, `${lang}-3-cancelled.png`) });
      expect(await activeLessons(page)).toEqual([]);
      expect(await attendance(desk, ctx)).toEqual(before);
      expect(await overview(desk, ctx, original.date)).toEqual(counted);

      // The same class starts again right away, and that lesson runs.
      await page.getByRole('button', { name: T('lesson.start'), exact: true }).click();
      await expect(page.getByTestId('start-lesson')).toBeVisible();
      await command(page, 'lesson.start', ctx.id);
      await page.reload();
      await expect(page.getByTestId('lesson-dashboard')).toBeVisible();
    } finally {
      await endActiveLessons(page);
      for (const m of original.marks.slice(0, 2)) await setMark(desk, ctx, original.date, m.studentId, m.status, m.note);
      const now = await attendance(desk, ctx);
      for (const m of original.marks) if (now.marks.find((x) => x.studentId === m.studentId)?.status !== m.status) await setMark(desk, ctx, original.date, m.studentId, m.status, m.note);
      await setLanguage(desk, ctx, 'en');
      await close();
    }
  });

  test(`after a point it is refused: the screen says why, and an old question is refused by the server (${lang})`, async ({ browser }) => {
    test.setTimeout(120_000);
    const T = (k: MessageKey) => translate(lang, k);
    const { page, desk, ctx, close } = await devices(browser);
    const modules = `/api/teacher/contexts/${ctx.id}/modules/classPoints`;
    const wasOn = ((await api(desk, 'GET', `/api/teacher/contexts/${ctx.id}/modules`)).body.modules as Array<{ key: string; enabled: boolean }>).find((m) => m.key === 'classPoints')?.enabled ?? false;
    try {
      await setLanguage(desk, ctx, lang);
      expect((await api(desk, 'PUT', modules, { enabled: true })).status).toBe(200);
      const rule = ((await api(desk, 'GET', `/api/teacher/contexts/${ctx.id}/class-points/rules`)).body.rules as Array<{ id: string; value: number }>).find((r) => r.value > 0)!;
      const child = (await attendance(desk, ctx)).marks[0]!.studentId;
      const { lessonId } = (await command(page, 'lesson.start', ctx.id)) as { lessonId: string };
      await openEnd(page, T);
      const box = page.getByTestId('cancel-lesson');
      await box.getByRole('button', { name: T('lesson.cancel.button') }).click();
      await expect(box.getByRole('group')).toBeVisible();
      // A point given on another device while the question is open.
      const batchId = randomUUID();
      const given = await api(desk, 'POST', '/api/commands', { commands: [{ opId: batchId, type: 'classPoints.give', contextId: ctx.id, lessonId, payload: { contextId: ctx.id, lessonId, ruleId: rule.id, ruleValue: rule.value, studentIds: [child] } }] });
      expect(given.body.results[0]).toMatchObject({ ok: true });
      await page.waitForTimeout(800);
      await box.getByRole('button', { name: T('lesson.cancel.yes') }).click();
      await expect(box.getByRole('alert')).toContainText(T('error.LESSON_CANCEL_BLOCKED'));
      await expect(page.getByRole('region', { name: T('attention.title').split(' (')[0] })).toHaveCount(0);
      expect((await activeLessons(page)).map((l) => l.lessonId)).toEqual([lessonId]);
      // Opened again: no button, but the reason.
      await openEnd(page, T);
      await expect(page.getByTestId('cancel-lesson-blocked')).toHaveText(T('lesson.cancel.blocked').replace('{what}', T('lesson.cancel.block.classPoints')));
      await expect(box.getByRole('button')).toHaveCount(0);
      await looksRight(page, `${lang}-4-refused`, []);
      // Taken back, the lesson can be cancelled again.
      expect((await api(desk, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'classPoints.undo', contextId: ctx.id, lessonId, payload: { contextId: ctx.id, lessonId, batchId } }] })).body.results[0]).toMatchObject({ ok: true });
      await expect(box.getByRole('button', { name: T('lesson.cancel.button') })).toBeVisible({ timeout: 15_000 });
    } finally {
      await endActiveLessons(page);
      await api(desk, 'PUT', modules, { enabled: wasOn });
      await setLanguage(desk, ctx, 'en');
      await close();
    }
  });
}

test('a lesson ended on another device keeps the local reflection draft (LES-3, D-360)', async ({ browser }) => {
  const T = (k: MessageKey) => translate('en', k);
  const { page, desk, ctx, close } = await devices(browser);
  try {
    const lessonId = (await command(page, 'lesson.start', ctx.id)).lessonId as string;
    await openEnd(page, T);
    await openTeacherPart(page);
    const note = page.getByRole('textbox', { name: T('reflection.note') });
    const draft = 'Try the animal cards again.';
    await note.fill(draft);

    await command(desk, 'lesson.end', ctx.id, { lessonId, steps: {} });
    const status = page.getByTestId('end-lesson-ended-underneath');
    await expect(status).toHaveText(T('lesson.endedUnderneath'), { timeout: 20_000 });
    await expect(status).toHaveRole('status');
    await expect(note).toHaveValue(draft);
    await expect(page.getByRole('heading', { name: T('lesson.cancelledElsewhere.title') })).toHaveCount(0);
    await expect(page.getByRole('button', { name: T('lesson.saveAndEnd') })).toBeEnabled();
  } finally {
    await endActiveLessons(page);
    await close();
  }
});

test('a refusal after switching class is kept in Needs attention (D-360)', async ({ browser }) => {
  const T = (k: MessageKey) => translate('en', k);
  const { page, desk, ctx, close } = await devices(browser);
  let release: (() => void) | undefined;
  const sending = new Promise<void>((resolve) => { release = resolve; });
  try {
    const lessonId = (await command(page, 'lesson.start', ctx.id)).lessonId as string;
    await openEnd(page, T);
    const switched = new Promise<void>((resolve) => {
      void page.route('**/api/commands', async (route) => {
        const commands = route.request().postDataJSON()?.commands as Array<{ type: string; opId: string }> | undefined;
        const cancel = commands?.find((c) => c.type === 'lesson.cancel');
        if (!cancel) return route.continue();
        resolve();
        await sending;
        await route.fulfill({ json: { results: [{ opId: cancel.opId, ok: false, replayed: false, error: { code: 'CONFLICT', reason: 'LESSON_CANCEL_TOO_LATE', message: 'Refused' } }] } });
      });
    });
    const box = page.getByTestId('cancel-lesson');
    await box.getByRole('button', { name: T('lesson.cancel.button') }).click();
    await expect(box.getByRole('group')).not.toHaveAttribute('data-settling');
    await box.getByRole('button', { name: T('lesson.cancel.yes') }).press('Enter');
    await switched;
    await page.getByRole('button', { name: /^3-B · English/u }).first().click();
    await expect(box).toHaveCount(0);
    release?.();
    const tray = page.getByRole('region', { name: T('attention.title').replace('{count}', '1') });
    await expect(tray).toContainText(T('error.LESSON_CANCEL_TOO_LATE'));
    await expect(tray).toContainText('3-A');
    await expect(tray.getByRole('button', { name: T('attention.retry') })).toHaveCount(0);
    expect((await activeLessons(desk)).map((l) => l.lessonId)).toEqual([lessonId]);
  } finally {
    release?.();
    await endActiveLessons(page);
    await close();
  }
});

test('offline the cancel waits on the device, can be taken back, and is sent when the connection returns (D-190)', async ({ browser }) => {
  test.setTimeout(120_000);
  const T = (k: MessageKey) => translate('en', k);
  const { page, desk, ctx, close } = await devices(browser);
  try {
    await command(page, 'lesson.start', ctx.id);
    await openEnd(page, T);
    const ask = async () => {
      await page.getByTestId('cancel-lesson').getByRole('button', { name: T('lesson.cancel.button') }).click();
      await page.waitForTimeout(800);
      await page.getByTestId('cancel-lesson').getByRole('button', { name: T('lesson.cancel.yes') }).click();
    };
    await page.context().setOffline(true);
    await ask();
    const card = page.getByTestId('queued-cancel');
    await expect(card).toContainText(T('lesson.queuedCancel.offline'));
    if (process.env.CC_SHOTS) await page.screenshot({ path: path.join(process.env.CC_SHOTS, 'en-5-offline.png') });
    await card.getByRole('button', { name: T('lesson.queuedCancel.takeBack') }).press('Enter');
    await expect(page.getByTestId('lesson-dashboard')).toBeVisible();
    await expect(page.getByTestId('lesson-dashboard')).toBeFocused();
    await page.getByRole('button', { name: T('lesson.end'), exact: true }).click();
    await ask();
    await expect(card).toBeVisible();
    expect(await activeLessons(desk)).toHaveLength(1);
    await page.context().setOffline(false);
    await expect(page.getByTestId('no-lesson')).toBeVisible({ timeout: 20_000 });
    expect(await activeLessons(desk)).toEqual([]);
  } finally {
    await page.context().setOffline(false);
    await endActiveLessons(page);
    await close();
  }
});
