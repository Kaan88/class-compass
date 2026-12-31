/** S61 proof artifacts: real built-in layouts, demo data only, no provider calls. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { BEAT_ROOMS, findFreeSpot, fitMoment, SPRITE_CLEAR, type Rect } from '../../src/domain/themePlacement.ts';
import { THEME_KEYS, type BuiltinThemeKey } from '../../src/shared/themes.ts';
import type { ThemeAcceptance } from '../../src/client/themes/acceptance.ts';
import { SOLID_SELECTOR } from '../../src/client/themes/solid.ts';
import { AMBIENT_SOLIDS, MEASURE_THROTTLE_MS } from '../../src/client/themes/placement.ts';
import { api, celebrateOn, ensurePin, login, putClassTheme } from '../helpers.ts';
import { visibilityNumbers } from './float-numbers.ts';

const SIZES = [{ width: 1536, height: 703 }, { width: 1920, height: 1080 }, { width: 390, height: 844 }];

async function board(browser: Browser, viewport = SIZES[0]!, video?: string) {
  const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: viewport.width < 640,
    serviceWorkers: 'block', recordVideo: video ? { dir: video, size: viewport } : undefined });
  const page = await ctx.newPage();
  await login(page, 'english');
  await page.goto('/classroom');
  await page.getByRole('button', { name: /^3-A · English/u }).first().click();
  await expect(page.getByTestId('lesson-dashboard')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1100);
  return page;
}

async function sampleGeometry(page: Page) {
  return page.evaluate((solid) => [...document.querySelectorAll(solid)].filter((el) => el.checkVisibility({ visibilityProperty: true }))
    .map((el) => el.getBoundingClientRect()).filter((r) => r.width > 1 && r.height > 1)
    .map(({ left, top, width, height }) => ({ x: left, y: top, w: width, h: height })), SOLID_SELECTOR);
}

async function sampleFrames(page: Page, selector: string, at: readonly number[], target: Buffer[], label: string) {
  const el = page.locator(selector).first();
  await expect(el).toBeAttached();
  for (const t of at) {
    await el.evaluate((elem, time) => {
      for (const a of elem.getAnimations({ subtree: true })) {
        if (!(a instanceof CSSAnimation)) continue;
        a.pause();
        const timing = a.effect!.getTiming();
        a.currentTime = Number(timing.delay) + (a.animationName === 'cc-ambient-flight' ? Number(timing.duration) / 2 : time);
      }
    }, t);
    const frame = await el.screenshot({ timeout: 2500 });
    const caption = Buffer.from(`<svg width="200" height="22"><text x="5" y="16" font-family="sans-serif" font-size="14">${label} • ${t} ms</text></svg>`);
    const art = await sharp(frame).resize(200, 148, { fit: 'contain', background: '#e6e9ec' }).png().toBuffer();
    target.push(await sharp({ create: { width: 200, height: 170, channels: 3, background: '#e6e9ec' } })
      .composite([{ input: art, top: 0, left: 0 }, { input: caption, top: 148, left: 0 }]).png().toBuffer());
  }
}

async function sheet(data: Buffer[], path: string) {
  if (!data.length) return;
  await sharp({ create: { width: 800, height: Math.ceil(data.length / 4) * 170, channels: 3, background: '#e6e9ec' } })
    .composite(data.map((input, i) => ({ input, top: Math.floor(i / 4) * 170, left: i % 4 * 200 }))).png().toFile(path);
}

async function mascotNumbers(page: Page, solids: Rect[], beat: keyof typeof BEAT_ROOMS) {
  await celebrateOn(page);
  const layer = page.getByTestId('celebration');
  await expect(layer).toHaveAttribute('data-layout', /placed|moment/u);
  return layer.evaluate((root) => {
    const banner = root.querySelector<HTMLElement>('.cc-celebration__message')!;
    const mascot = root.querySelector<HTMLElement>('.cc-celebration__group > .cc-mascot');
    const group = banner.parentElement as HTMLElement;
    const rect = (el: HTMLElement) => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
    const font = parseFloat(getComputedStyle(banner).fontSize);
    const maxWidth = parseFloat(getComputedStyle(banner).maxWidth);
    return { mode: root.getAttribute('data-layout'), size: mascot?.offsetWidth ?? 0,
      beat: mascot?.classList.contains('cc-mascot--beat') ?? false,
      group: rect(group), banner: { w: Math.min(banner.offsetWidth + 1, maxWidth), h: banner.offsetHeight + 1 }, font, maxWidth,
      region: { w: root.clientWidth, h: root.clientHeight } };
  }).then((modern) => {
    // Compare the same measured banner, on the same board, with the old motion room.
    const legacy = findFreeSpot({ region: modern.region, solids, banner: modern.banner, mascot: true });
    const oldMoment = fitMoment({ region: modern.region, font: modern.font, lineWidth: modern.maxWidth,
      measure: () => ({ ...modern.banner, broken: false }), mascot: true });
    const area = findFreeSpot({ region: modern.region, solids, banner: modern.banner, mascot: true,
      mascotRoom: modern.beat ? BEAT_ROOMS[beat] : undefined })?.area;
    return { modern: { ...modern, area: modern.mode === 'placed' ? area : null }, old: legacy ? { size: legacy.mascot, area: legacy.area, group: legacy.group } : { size: oldMoment.mascot, area: null } };
  });
}

const COST_WINDOW_MS = 60_000;

async function movePointer(page: Page, target: { x: number; y: number; width: number; height: number }) {
  const end = performance.now() + COST_WINDOW_MS;
  while (performance.now() < end) {
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2);
    await page.waitForTimeout(100);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(100);
  }
}

/** Compare geometry costs in isolation, on the same real board. Do not change the app's observer. */
async function watcherCost(page: Page, before: boolean) {
  const target = await page.getByTestId('timer').getByRole('button').first().boundingBox();
  if (!target) throw new Error('Missing timer control for the pointer workload');
  let source = readFileSync(new URL('../../src/client/themes/ambientLayout.ts', import.meta.url), 'utf8')
    .replace(/^import .*;\r?\n/gmu, '')
    .replace('export function watchAmbientLayout', 'function watchAmbientLayout');
  if (before) {
    // Restore the two event paths from the accepted, unthrottled handover; keep the same geometry math.
    const unthrottled = source
      .replace(/    else if \(relevant\.some\(\(m\) => m\.type === 'attributes'[^\r\n]+\r?\n    else if \(relevant\.some\(\(m\) => m\.type === 'attributes'\)\) schedule\(\);/u,
        "    else if (relevant.some((m) => m.type === 'attributes')) run();")
      .replace(/    if \(!\(target instanceof Element\)[\s\S]*?    else run\(\);/u,
        '    if (target instanceof Element && !target.closest(DECORATION) && elements.some((el) => target.contains(el))) run();');
    if (unthrottled === source || !unthrottled.includes("else if (relevant.some((m) => m.type === 'attributes')) run();") ||
      !unthrottled.includes('elements.some((el) => target.contains(el))) run();')) throw new Error('Unthrottled watcher fixture is out of date');
    source = unthrottled;
  }
  source = source.replace('last = performance.now();', 'last = performance.now(); probe.starts.push(last);')
    .replace('update({ solids, guards });', 'update({ solids, guards }); probe.costs.push(performance.now() - last);');
  const code = stripTypeScriptTypes(source);
  const measure = page.evaluate<{ runs: number; totalMs: number; maxMs: number; rectReads: number; styles: number }>(`(async () => {
    const AMBIENT_SOLIDS = ${JSON.stringify(AMBIENT_SOLIDS)};
    const MEASURE_THROTTLE_MS = ${MEASURE_THROTTLE_MS};
    const SPRITE_CLEAR = ${SPRITE_CLEAR};
    const probe = { starts: [], costs: [] };
    ${code}
    const layer = document.querySelector('.cc-ambient--pictures');
    if (!layer) throw new Error('Missing ambient origin for the watcher cost probe');
    let rectReads = 0, styles = 0;
    const rect = Element.prototype.getBoundingClientRect, style = window.getComputedStyle;
    Element.prototype.getBoundingClientRect = function () {
      if (probe.starts.length > probe.costs.length) rectReads++;
      return rect.call(this);
    };
    window.getComputedStyle = function (...args) {
      if (probe.starts.length > probe.costs.length) styles++;
      return style.apply(this, args);
    };
    let stop;
    try {
      stop = watchAmbientLayout(layer, () => {});
      probe.starts.length = probe.costs.length = rectReads = styles = 0;
      await new Promise(r => setTimeout(r, ${COST_WINDOW_MS}));
      return { runs: probe.costs.length, totalMs: probe.costs.reduce((a, b) => a + b, 0),
        maxMs: Math.max(0, ...probe.costs), rectReads, styles };
    } finally {
      stop?.();
      Element.prototype.getBoundingClientRect = rect;
      window.getComputedStyle = style;
    }
  })()`);
  const [result] = await Promise.all([measure, movePointer(page, target)]);
  return result;
}

async function acceptance(key: BuiltinThemeKey): Promise<ThemeAcceptance> {
  return (await import(`../../src/client/themes/${key}/acceptance.ts`)).acceptance as ThemeAcceptance;
}

test('S61 floating pictures and celebration recordings', async ({ browser }) => {
  const output = process.env.CC_FLOATS_DIR;
  const rel = output ? relative(resolve(import.meta.dirname, '../..'), output) : '';
  if (!output || !isAbsolute(output) || !(isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`))) {
    throw new Error('Set CC_FLOATS_DIR to an absolute directory outside the worktree.');
  }
  mkdirSync(output, { recursive: true });
  // A second look at a changed picture may re-record just those themes, leaving the full run's numbers intact.
  const selection = process.env.CC_FLOATS_THEMES?.split(',');
  const recordingKeys = THEME_KEYS.filter((key) => !selection || selection.includes(key));
  if (selection && recordingKeys.length !== selection.length) throw new Error('CC_FLOATS_THEMES must list distinct built-in keys');
  const admin = await browser.newPage();
  const teacher = await browser.newPage();
  await login(admin, 'admin');
  await login(teacher, 'english');
  await ensurePin(teacher);
  const { classId, id: contextId } = ((await api(teacher, 'GET', '/api/teacher/contexts')).body.contexts as
    { id: string; classId: string; className: string; subjectName: { en: string } }[])
    .find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
  const classes = (await api(admin, 'GET', '/api/admin/classes')).body.classes as { id: string; theme: string }[];
  const cls = classes.find((c) => c.id === classId)!;
  const active = await api(teacher, 'GET', '/api/classroom/lessons/active');
  for (const l of (active.body?.lessons ?? []) as { contextId: string; lessonId: string }[])
    await api(teacher, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.end', contextId: l.contextId, lessonId: l.lessonId, payload: { contextId: l.contextId, lessonId: l.lessonId, steps: {} } }] });
  const begun = await api(teacher, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.start', contextId, payload: { contextId, othersPresent: true } }] });
  expect(begun.body.results[0].ok).toBe(true);
  const numbers = [];
  try {
    // Collect all static geometry first. Stats are based on a five-minute virtual clock, sampled every 50 ms.
    for (const key of selection ? [] : THEME_KEYS) {
      await putClassTheme(admin, cls.id, key);
      const rules = await acceptance(key);
      for (const size of SIZES) {
        const p = await board(browser, size);
        const solids = await sampleGeometry(p);
        const beat = rules.motion.celebrate.preset;
        if (beat !== 'doubleJump' && beat !== 'dance' && beat !== 'wiggle') throw Error(`Missing celebration beat for ${key}`);
        numbers.push({ ...visibilityNumbers(key, rules, { w: size.width, h: size.height }, solids), mascot: await mascotNumbers(p, solids, beat) });
        await p.context().close();
      }
    }
    if (!selection) writeFileSync(join(output, 'visibility.json'), JSON.stringify(numbers, null, 2) + '\n');
    for (const key of recordingKeys) {
      await putClassTheme(admin, cls.id, key);
      if (!selection && key === 'explorer') {
        const float = await board(browser, SIZES[0]);
        // Baseline is the previous renderer's explicit 250 ms interval: five live rectangles per check.
        // Capture the real new renderer's geometry reads and the whole tab's main-thread cost in the same interval.
        const timer = float.getByTestId('timer');
        await timer.getByRole('button', { name: '10 min', exact: true }).click();
        await timer.getByRole('button', { name: 'Start', exact: true }).click();
        const digits = timer.getByTestId('timer-digits');
        const initialDigits = await digits.textContent();
        const session = await float.context().newCDPSession(float);
        await session.send('Performance.enable');
        const old = (await session.send('Performance.getMetrics')).metrics;
        const readWindow = float.evaluate((selector) => new Promise<{ layer: number; sprites: number; solids: number; cutsPerMinute: number }>((done) => {
          const counts = { layer: 0, sprites: 0, solids: 0 };
          const method = Element.prototype.getBoundingClientRect;
          Element.prototype.getBoundingClientRect = function () {
            if (this.matches('.cc-ambient--pictures')) counts.layer++;
            else if (this.matches('.cc-ambient__sprite, .cc-ambient__art')) counts.sprites++;
            else if (this.matches(selector)) counts.solids++;
            return method.call(this);
          };
          const cut = new Set<string>();
          const ambient = document.querySelector('.cc-ambient--pictures')!;
          const observer = new MutationObserver((changes) => {
            for (const { target } of changes) if (target instanceof HTMLElement && target.dataset.flight !== undefined) cut.add(target.dataset.flight);
          });
          observer.observe(ambient, { subtree: true, attributes: true, attributeFilter: ['data-unsafe', 'data-retiring'] });
          setTimeout(() => {
            observer.disconnect();
            Element.prototype.getBoundingClientRect = method;
            done({ ...counts, cutsPerMinute: cut.size });
          }, 60_000);
        }), SOLID_SELECTOR);
        const target = await float.getByTestId('timer').getByRole('button').first().boundingBox();
        if (!target) throw new Error('Missing timer control for the pointer workload');
        const [liveReads] = await Promise.all([readWindow, movePointer(float, target)]);
        const after = (await session.send('Performance.getMetrics')).metrics;
        const delta = Object.fromEntries(after.filter((m) => ['TaskDuration', 'ScriptDuration', 'LayoutCount', 'LayoutDuration'].includes(m.name))
          .map(({ name, value }) => [name, value - (old.find((m) => m.name === name)?.value ?? value)]));
        await session.detach();
        const unthrottled = await watcherCost(float, true);
        const throttled = await watcherCost(float, false);
        await expect(digits).not.toHaveText(initialDigits ?? '');
        await expect(timer.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
        await timer.getByRole('button', { name: 'Pause', exact: true }).click();
        writeFileSync(join(output, 'cost.json'), JSON.stringify({
          windowMs: COST_WINDOW_MS, oldScheduledRects: 1200, liveReads, tab: delta, unthrottled, throttled,
        }, null, 2) + '\n');
        await float.context().close();
      }
      const float = await board(browser, SIZES[0], output);
      const video = float.video()!;
      await float.waitForTimeout(20_000);
      await float.context().close();
      await video.saveAs(join(output, `floats-${key}.webm`));
      await video.delete();

      const zoom = await board(browser, SIZES[1], output);
      const celebrationVideo = zoom.video()!;
      await zoom.getByRole('button', { name: 'Hide students', exact: true }).click();
      await zoom.waitForTimeout(500);
      for (let turn = 0; turn < 5; turn++) {
        await celebrateOn(zoom);
        await zoom.waitForTimeout(3_500);
      }
      await zoom.context().close();
      await celebrationVideo.saveAs(join(output, `celebration-${key}.webm`));
      await celebrationVideo.delete();
      const phasePage = await board(browser, SIZES[1]);
      await phasePage.getByRole('button', { name: 'Hide students', exact: true }).click();
      await phasePage.waitForTimeout(500);
      if (key === 'explorer' || key === 'football') {
        const frames: Buffer[] = [];
        await sampleFrames(phasePage, '.cc-ambient__sprite[data-move="flap"]', [0, 375, 750, 1125], frames, key);
        await sheet(frames, join(output, `wing-phases-${key}.png`));
      }
      await celebrateOn(phasePage);
      const poses: Buffer[] = [];
      await sampleFrames(phasePage, '.cc-celebration[data-layout="placed"] .cc-celebration__group', [140, 480, 810, 1050], poses, key);
      await sheet(poses, join(output, `celebration-phases-${key}.png`));
      await phasePage.context().close();
    }
  } finally {
    await putClassTheme(admin, cls.id, cls.theme);
    await admin.context().close();
    await teacher.context().close();
  }
});
