/** S61 proof artifacts: real built-in layouts, demo data only, no provider calls. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { BEAT_ROOMS, findFreeSpot, fitMoment, fitPlace, scaleMascotRoom, SPRITE_CLEAR, type Rect, type WordsStyle } from '../../src/domain/themePlacement.ts';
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

/** Sample loaded art on the real board, not the planned rectangles. Check the visible clip as well as opacity.
 * The art-box samples approximate coverage (transparent pixels are not counted separately).
 */
async function liveVisibility(page: Page, windowMs = 120_000) {
  return page.evaluate(async (windowMs) => {
    const start = performance.now(), intervalMs = 100;
    const counts = [0, 0, 0, 0, 0];
    const sizes: Record<number, number> = {}, moves: Record<string, number> = {};
    const points = [0.25, 0.5, 0.75];
    const canvas = document.createElement('canvas').getContext('2d')!;
    let path = '', clip: Path2D | null = null;
    let samples = 0;
    do {
      const layer = document.querySelector('.cc-ambient--pictures');
      let drawn = 0;
      if (layer) {
        const layerStyle = getComputedStyle(layer);
        const layerBox = layer.getBoundingClientRect();
        if (layerStyle.clipPath !== path) {
          path = layerStyle.clipPath;
          const data = /^path\("(.*)"\)$/u.exec(path)?.[1];
          clip = data ? new Path2D(data) : null;
        }
        for (const sprite of layer.querySelectorAll<HTMLElement>('.cc-ambient__sprite')) {
          const visible = [...sprite.querySelectorAll<HTMLImageElement>('.cc-ambient__art')].some((img) => {
            if (!img.complete || !img.naturalWidth) return false;
            let opacity = Number(layerStyle.opacity);
            for (let el: HTMLElement | null = img; el && el !== layer; el = el.parentElement) {
              const s = getComputedStyle(el);
              if (s.display === 'none' || s.visibility !== 'visible') return false;
              opacity *= Number(s.opacity);
            }
            if (opacity < 0.6) return false;
            const r = img.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && points.some((u) => points.some((v) => {
              const x = r.left + u * r.width, y = r.top + v * r.height;
              return x >= 0 && y >= 0 && x < innerWidth && y < innerHeight &&
                (clip ? canvas.isPointInPath(clip, x - layerBox.left, y - layerBox.top) : path === 'none');
            }));
          });
          if (!visible) continue;
          drawn++;
          const size = sprite.offsetWidth, move = sprite.dataset.move ?? 'unknown';
          sizes[size] = (sizes[size] ?? 0) + 1;
          moves[move] = (moves[move] ?? 0) + 1;
        }
      }
      const i = Math.min(4, drawn);
      counts[i] = counts[i]! + 1;
      samples++;
      await new Promise((done) => setTimeout(done, intervalMs));
    } while (performance.now() - start < windowMs);
    return { samples, elapsedMs: performance.now() - start, intervalMs, counts, sizes, moves,
      percentages: counts.map((n) => 100 * n / samples) };
  }, windowMs);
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

/** Matched-pixel comparison of one clearly present cutout with its own scene. A visual aid, not a text WCAG test. */
async function sceneContrast(page: Page, path: string) {
  const layer = page.getByTestId('theme-ambient');
  if (!await layer.count()) return null;
  const box = await layer.evaluate((root) => {
    const sprites = [...root.querySelectorAll<HTMLElement>('.cc-ambient__sprite')];
    const sprite = sprites.find((s) => Number(getComputedStyle(s).opacity) >= 0.75 &&
      s.querySelector('img')?.naturalWidth && !s.hasAttribute('data-unsafe'));
    if (!sprite) return null;
    for (const a of root.getAnimations({ subtree: true })) a.pause();
    const r = sprite.getBoundingClientRect();
    const x = Math.max(0, Math.floor(r.left - 10)), y = Math.max(0, Math.floor(r.top - 10));
    return { x, y, width: Math.min(innerWidth, Math.ceil(r.right + 10)) - x,
      height: Math.min(innerHeight, Math.ceil(r.bottom + 10)) - y };
  });
  if (!box || box.width <= 0 || box.height <= 0) return null;
  const on = await page.screenshot({ clip: box });
  await layer.evaluate((el) => el.style.setProperty('visibility', 'hidden', 'important'));
  const ground = await page.screenshot({ clip: box });
  const frames = [on, ground];
  const data = await Promise.all(frames.map((frame) => sharp(frame).removeAlpha().raw().toBuffer()));
  const [shown, bare] = data as [Buffer, Buffer];
  let changed = 0, strong = 0;
  for (let i = 0; i < shown.length; i += 3) {
    const d = Math.max(...[0, 1, 2].map((j) => Math.abs(shown[i + j]! - bare[i + j]!)));
    if (d >= 8) changed++;
    if (d >= 32) strong++;
  }
  await sharp({ create: { width: 2 * box.width, height: box.height, channels: 3, background: '#ffffff' } })
    .composite([{ input: on, left: 0, top: 0 }, { input: ground, left: box.width, top: 0 }]).png().toFile(path);
  return { changed, strong, pixels: box.width * box.height };
}

/** Display several real frames at native CSS-pixel size, without enlarging the 96 px source art. */
async function floatCrops(page: Page, path: string) {
  const layer = page.getByTestId('theme-ambient');
  const tiles: Buffer[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < 8; i++) {
    const boxes = await layer.evaluate((root) => {
      const sprites = [...root.querySelectorAll<HTMLElement>('.cc-ambient__sprite')].filter((s) =>
        s.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
        Number(getComputedStyle(s).opacity) >= 0.75 && Boolean(s.querySelector('img')?.naturalWidth));
      if (!sprites.length) return [];
      for (const a of root.getAnimations({ subtree: true })) a.pause();
      return sprites.map((s) => {
        const r = s.getBoundingClientRect();
        const x = Math.max(0, Math.round(r.left + r.width / 2) - 64);
        const y = Math.max(0, Math.round(r.top + r.height / 2) - 64);
        return { id: `${s.dataset.flight}:${s.querySelector('img')?.src}`, move: s.dataset.move, size: s.offsetWidth,
          clip: { x, y, width: Math.min(128, innerWidth - x), height: Math.min(128, innerHeight - y) } };
      });
    });
    try {
      for (const box of boxes) {
        if (seen.has(box.id) || box.clip.width <= 0 || box.clip.height <= 0) continue;
        seen.add(box.id);
        const input = await page.screenshot({ clip: box.clip, scale: 'css' });
        const label = Buffer.from(`<svg width="144" height="24"><text x="8" y="17" font-family="sans-serif" font-size="14">${box.move} · ${box.size} px</text></svg>`);
        tiles.push(await sharp({ create: { width: 144, height: 152, channels: 3, background: '#e6e9ec' } })
          .composite([{ input, top: 0, left: 8 }, { input: label, top: 128, left: 0 }]).png().toBuffer());
      }
    } finally {
      if (boxes.length) await layer.evaluate((root) => {
        for (const a of root.getAnimations({ subtree: true })) a.play();
      });
    }
    if (tiles.length >= 8) break;
    await page.waitForTimeout(1100);
  }
  expect(tiles.length, 'at least one native-size float crop').toBeGreaterThan(0);
  await sharp({ create: { width: 576, height: Math.ceil(tiles.length / 4) * 152, channels: 3, background: '#e6e9ec' } })
    .composite(tiles.map((input, i) => ({ input, top: Math.floor(i / 4) * 152, left: i % 4 * 144 }))).png().toFile(path);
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
  const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
  const region = await layer.evaluate((root) => ({ w: root.clientWidth, h: root.clientHeight }));
  const placeInput = { region, solids, mascot: true, font: 1.5 * rem, minFont: 1.2 * rem, lineWidths: [22 * rem, 40 * rem] };
  const styles: WordsStyle[] = [];
  // Collect the exact candidates, including fitPlace's width clamp on a phone.
  fitPlace({ ...placeInput, measure: (style) => { styles.push(style); return { w: 0, h: 0, broken: true }; } });
  return layer.evaluate((root, styles) => {
    const banner = root.querySelector<HTMLElement>('.cc-celebration__message')!;
    const mascot = root.querySelector<HTMLElement>('.cc-celebration__group > .cc-mascot');
    const group = banner.parentElement as HTMLElement;
    const rect = (el: HTMLElement) => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
    const font = parseFloat(getComputedStyle(banner).fontSize);
    const maxWidth = parseFloat(getComputedStyle(banner).maxWidth);
    // The old app measured a placed banner first, even if today's layout is a moment.
    const measured = banner.cloneNode(true) as HTMLElement;
    measured.style.cssText = 'position:absolute;visibility:hidden;overflow-wrap:normal';
    group.append(measured);
    const words = [];
    for (const { font, maxWidth } of styles) {
      measured.style.fontSize = `${font}px`;
      measured.style.maxWidth = `${maxWidth}px`;
      measured.style.width = '';
      const w = Math.min(measured.offsetWidth + 1, maxWidth), h = measured.offsetHeight + 1;
      measured.style.width = 'min-content';
      measured.style.maxWidth = 'none';
      words.push({ font, maxWidth, w, h, broken: measured.offsetWidth > maxWidth });
    }
    measured.remove();
    return { mode: root.getAttribute('data-layout'), size: mascot?.offsetWidth ?? 0,
      beat: mascot?.classList.contains('cc-mascot--beat') ?? false,
      amplitude: Number(mascot?.style.getPropertyValue('--cc-beat-amplitude') || 1),
      pair: mascot?.hasAttribute('data-beat-pair') ?? false,
      group: rect(group), banner: { w: Math.min(banner.offsetWidth + 1, maxWidth), h: banner.offsetHeight + 1 }, font, maxWidth, words,
      region: { w: root.clientWidth, h: root.clientHeight } };
  }, styles).then((modern) => {
    const legacy = fitPlace({
      ...placeInput,
      measure: ({ font, maxWidth }) => {
        const words = modern.words.find((w) => w.font === font && w.maxWidth === maxWidth);
        if (!words) throw new Error(`Missing placed banner sample for ${font}px / ${maxWidth}px`);
        return words;
      },
    })?.place;
    if (legacy) expect(modern.mode, 'the old hop fits, so do not darken the board').toBe('placed');
    const oldMoment = fitMoment({ region: modern.region, font: modern.font, lineWidth: modern.maxWidth,
      measure: () => ({ ...modern.banner, broken: false }), mascot: true });
    const area = findFreeSpot({ region: modern.region, solids, banner: modern.banner, mascot: true,
      mascotRoom: modern.beat ? scaleMascotRoom(BEAT_ROOMS[beat], modern.amplitude) : undefined })?.area;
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
      .replace(/^const BOUNDED_ATTRIBUTES = .*;\r?\n/mu, '')
      .replace("    else if (relevant.some((m) => m.type === 'attributes' && !BOUNDED_ATTRIBUTES.has(m.attributeName ?? ''))) refresh();",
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
  const round3 = process.env.CC_FLOATS_ROUND3 === '1';
  const selection = round3 ? undefined : process.env.CC_FLOATS_THEMES?.split(',');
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
  const lessonId: string = begun.body.results[0].result.lessonId;
  const timerCommand = async (type: string, payload: Record<string, unknown> = {}) => {
    const response = await api(teacher, 'POST', '/api/commands', { commands: [{
      opId: randomUUID(), type, lessonId, contextId, payload: { contextId, lessonId, ...payload },
    }] });
    expect(response.body.results[0].ok).toBe(true);
  };
  const numbers = [];
  const fits = [], finished = [];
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
        if (round3 && size.width >= 1536) {
          const h = await board(browser, size);
          try {
            await h.getByRole('button', { name: 'Hide students', exact: true }).click();
            await expect(h.locator('.cc-student-card')).toHaveCount(0);
            fits.push({ key, size, students: 'hidden', ...await mascotNumbers(h, await sampleGeometry(h), beat) });
            fits.push({ key, size, students: 'shown', ...numbers.at(-1)!.mascot });
          } finally { await h.context().close(); }
        }
      }
    }
    if (round3) writeFileSync(join(output, 'mascot-fits.json'), JSON.stringify(fits, null, 2) + '\n');
    if (!selection) writeFileSync(join(output, 'visibility.json'), JSON.stringify(numbers, null, 2) + '\n');
    const live = [];
    for (const key of recordingKeys) {
      await putClassTheme(admin, cls.id, key);
      if (!selection) {
        for (const viewport of SIZES.slice(0, round3 ? 1 : 2)) {
          for (const students of (round3 ? ['shown'] as const : ['shown', 'hidden'] as const)) {
            const page = await board(browser, viewport);
            try {
              if (students === 'hidden') {
                await page.getByRole('button', { name: 'Hide students', exact: true }).click();
                await expect(page.locator('.cc-student-card')).toHaveCount(0);
              }
              await expect(page.locator('.cc-timer[data-finished]')).toHaveCount(0);
              const overflow = await page.locator('[data-box="core.students"] .cc-lesson-box__body').evaluate((el) => el.scrollHeight - el.clientHeight);
              live.push({ key, viewport, students, overflow, ...await liveVisibility(page) });
              writeFileSync(join(output, 'live-visibility.json'), JSON.stringify(live, null, 2) + '\n');
              if (round3) {
                const roster = page.locator('[data-box="core.students"] .cc-lesson-box__body');
                const rects = () => roster.evaluate((el) => ({
                  port: el.clientHeight, content: el.scrollHeight, y: el.getBoundingClientRect().y,
                  timer: document.querySelector('[data-box="core.timer"]')?.getBoundingClientRect().height,
                }));
                const before = await rects();
                const state = await api(teacher, 'GET', `/api/classroom/contexts/${contextId}/lesson`);
                try {
                  await timerCommand('lesson.timer.set', { durationMs: 1000 });
                  await timerCommand('lesson.timer.start');
                  await expect(page.locator('.cc-timer[data-finished]')).toBeVisible({ timeout: 20_000 });
                  const sample = await liveVisibility(page, 4000);
                  finished.push({ key, before, after: await rects(), sample });
                  writeFileSync(join(output, 'finished-timer.json'), JSON.stringify(finished, null, 2) + '\n');
                } finally {
                  await timerCommand('lesson.timer.set', { durationMs: state.body.lesson.timer.durationMs });
                }
              }
            } finally {
              await page.context().close();
            }
          }
        }
      }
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
        const reset = float.waitForResponse((r) => r.url().endsWith('/api/commands') && r.ok() &&
          (r.request().postData() ?? '').includes('lesson.timer.reset'));
        await timer.getByRole('button', { name: 'Reset', exact: true }).click();
        const response = await reset;
        const opId = response.request().postDataJSON().commands.find((op: { type: string }) => op.type === 'lesson.timer.reset').opId;
        expect((await response.json()).results).toEqual(expect.arrayContaining([expect.objectContaining({ opId, ok: true })]));
        const state = await api(teacher, 'GET', `/api/classroom/contexts/${contextId}/lesson`);
        expect(state.body.lesson.timer).toEqual({ durationMs: 600_000, remainingMs: 600_000, running: false, startedAt: null });
        writeFileSync(join(output, 'cost.json'), JSON.stringify({
          windowMs: COST_WINDOW_MS, oldScheduledRects: 1200, liveReads, tab: delta, unthrottled, throttled,
        }, null, 2) + '\n');
        await float.context().close();
      }
      if (round3 && !['popstage', 'strawberry-milk'].includes(key)) continue;
      const float = await board(browser, SIZES[1], output);
      const video = float.video()!;
      await float.getByRole('button', { name: 'Hide students', exact: true }).click();
      await expect(float.locator('.cc-student-card')).toHaveCount(0);
      await expect(float.getByTestId('celebration')).toHaveCount(0);
      await float.waitForTimeout(20_000);
      await float.context().close();
      await video.saveAs(join(output, `floats-${key}.webm`));
      await video.delete();

      const crops = await board(browser, SIZES[1]);
      try {
        await crops.getByRole('button', { name: 'Hide students', exact: true }).click();
        await expect(crops.locator('.cc-student-card')).toHaveCount(0);
        await floatCrops(crops, join(output, `float-crops-${key}.png`));
      } finally {
        await crops.context().close();
      }

      if (round3) {
        if ((await acceptance(key)).ambientArt?.some((art) => art?.priority)) {
          const contrast = await board(browser, SIZES[1]);
          try {
            await contrast.getByRole('button', { name: 'Hide students', exact: true }).click();
            await expect.poll(() => contrast.locator('.cc-ambient__sprite').evaluateAll((sprites) => sprites.some((s) =>
              Number(getComputedStyle(s).opacity) >= 0.75 && Boolean(s.querySelector('img')?.naturalWidth)))).toBe(true);
            const result = await sceneContrast(contrast, join(output, `float-scene-${key}.png`));
            expect(result?.changed).toBeGreaterThan(0);
            writeFileSync(join(output, `float-scene-${key}.json`), JSON.stringify(result, null, 2) + '\n');
          } finally { await contrast.context().close(); }
        }
        continue;
      }
      const zoom = await board(browser, SIZES[1], output);
      const celebrationVideo = zoom.video()!;
      await expect(zoom.locator('.cc-student-card').first()).toBeVisible();
      for (let turn = 0; turn < 5; turn++) {
        await celebrateOn(zoom);
        await expect(zoom.locator('.cc-mascot[data-beat-pair]')).toBeAttached();
        await zoom.waitForTimeout(3_500);
      }
      await zoom.context().close();
      await celebrationVideo.saveAs(join(output, `celebration-${key}.webm`));
      await celebrationVideo.delete();
      const phasePage = await board(browser, SIZES[1]);
      const rules = await acceptance(key);
      if (rules.ambientArt?.some((art) => art?.priority)) {
        const contrast = await board(browser, SIZES[1]);
        try {
          await contrast.getByRole('button', { name: 'Hide students', exact: true }).click();
          await expect.poll(() => contrast.locator('.cc-ambient__sprite').evaluateAll((sprites) => sprites.some((s) =>
            Number(getComputedStyle(s).opacity) >= 0.75 && Boolean(s.querySelector('img')?.naturalWidth)))).toBe(true);
          const result = await sceneContrast(contrast, join(output, `float-scene-${key}.png`));
          expect(result?.changed).toBeGreaterThan(0);
          writeFileSync(join(output, `float-scene-${key}.json`), JSON.stringify(result, null, 2) + '\n');
        } finally {
          await contrast.context().close();
        }
      }
      if (key === 'explorer' || key === 'football') {
        const wingPage = await board(browser, SIZES[1]);
        try {
          await wingPage.getByRole('button', { name: 'Hide students', exact: true }).click();
          const frames: Buffer[] = [];
          await sampleFrames(wingPage, '.cc-ambient__sprite[data-move="flap"]', [0, 375, 750, 1125], frames, key);
          await sheet(frames, join(output, `wing-phases-${key}.png`));
        } finally {
          await wingPage.context().close();
        }
      }
      await expect(phasePage.locator('.cc-student-card').first()).toBeVisible();
      await celebrateOn(phasePage);
      const poses: Buffer[] = [];
      await sampleFrames(phasePage, '.cc-celebration[data-layout]:not([data-layout="measuring"]) .cc-celebration__group', [140, 480, 810, 1050], poses, key);
      await sheet(poses, join(output, `celebration-phases-${key}.png`));
      await phasePage.context().close();
    }
  } finally {
    await putClassTheme(admin, cls.id, cls.theme);
    await admin.context().close();
    await teacher.context().close();
  }
});
