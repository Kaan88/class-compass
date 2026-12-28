// @vitest-environment jsdom
/**
 * Built-in themes remade and sound styles (S17b, D-168; THM-2, THM-3, THM-5, UX-6):
 * - Animals and Classroom carry the brief's scene, frame, ambient, sets and sound style; Explorer, a picture
 *   theme since S57a (D-331), keeps its sets and sounds and has no v1 scene, frame or ambient;
 * - their scenes are tokens only and within the package scene limits (same sanitiser);
 * - sound styles: app-defined partials whose gains add up to 1, every built-in and every style passes
 *   the existing sound limits, the SoundManager plays a styled note as sines that end with the note
 *   and, rendered from what it schedules, really peak at the note's gain (so the tap of every built-in
 *   and of Snow Day is within −12..−6 dBFS at volume 80), the schema accepts the five styles only;
 * - frame shapes are drawn in CSS pixels: more motifs on a wider box, never wider ones (no stretching).
 * Fictional data only.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cleanup, render } from '@testing-library/react';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../src/client/themes/index.tsx';
import { definitionFromPackage, registerThemePackage } from '../../src/client/themes/custom.tsx';
import { removeCustomTheme, THEMES } from '../../src/client/themes/registry.ts';
import { SoundManager, type AudioContextLike } from '../../src/client/themes/soundManager.ts';
import { driftPath, FrameOverlay, scallopPath, tornPaths } from '../../src/client/ui/Frame.tsx';
import { outputPeakDb, SOUND_LIMITS } from '../../src/shared/themePackage/limits.ts';
import { ThemePackage } from '../../src/shared/themePackage/schema.ts';
import { makeSoundPack, notePartials, partialsPeak, soundPackProblems, SOUND_VOICES } from '../../src/shared/themePackage/sound.ts';
import { COLOR_TOKENS, SOUND_EVENTS, SOUND_STYLES, type ToneNote } from '../../src/shared/themePackage/tokens.ts';
import { drawnKey, isSkeletonTheme, SKELETON_KEYS } from '../../src/shared/themes.ts';
import { parseSceneSvg, validateThemePackage } from '../../src/shared/themePackage/validate.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const example = (key: string) => JSON.parse(readFileSync(join(ROOT, 'docs', 'examples', `${key}.theme.json`), 'utf8')) as Record<string, any>;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('built-in themes remade with the engine (S17b, D-168)', () => {
  it('each v1 built-in theme has the scene, frame, ambient, sets and sound style the brief chose', () => {
    const want = {
      animals: { edge: 'none', trim: 'garland', corners: 'leaf', ambient: 'leaves', frame: 'classic', first: ['animals', 'sea'], style: 'musicBox' },
      classroom: { edge: 'scallop', trim: 'pencil', corners: 'star', ambient: undefined, frame: 'star', first: ['robots', 'space'], style: 'chimes' },
    } as const;
    for (const [key, w] of Object.entries(want)) {
      const def = THEMES[key as keyof typeof THEMES];
      expect(def.scene?.layers.length, key).toBeGreaterThanOrEqual(2);
      expect(def.scene?.smallScreens, key).toBe('bottomStrip');
      expect(def.frame, key).toMatchObject({ edge: w.edge, trim: w.trim, corners: w.corners, trimOn: ['routine', 'core.timer'] });
      expect(def.ambient?.preset, key).toBe(w.ambient);
      expect(def.sets, key).toMatchObject({ achievementFrame: w.frame, avatarFamiliesFirst: w.first });
      expect(def.soundParams?.style, key).toBe(w.style);
      for (const e of SOUND_EVENTS) for (const n of def.sounds![e]) expect(n.voice, `${key} ${e}`).toBe(n.type === 'noise' ? undefined : w.style);
    }
    expect(THEMES.animals.ambient).toMatchObject({ speed: 'slow' });
  });

  it('Explorer is a picture theme now: its sets and marimba stay, nothing of the v1 engine is left (S57a, D-331)', () => {
    const def = THEMES.explorer;
    expect([def.scene, def.frame, def.ambient]).toEqual([undefined, undefined, undefined]);
    expect(def.pictures?.['scene.back']).toBeTruthy();
    expect(def.outline).toMatchObject({ edge: 'deckled', trim: { preset: 'stitched' }, cornerAccent: { boxes: ['routine'], side: 'left' } });
    expect(def.sets).toMatchObject({ achievementFrame: 'shield', avatarFamiliesFirst: ['space', 'animals'] });
    expect(def.soundParams?.style).toBe('marimba');
    for (const e of SOUND_EVENTS) for (const n of def.sounds![e]) expect(n.voice, e).toBe(n.type === 'noise' ? undefined : 'marimba');
  });

  it('a v1 package based on Explorer (it has an ambient layer, so it is no recolour) still gets a mascot, pictures and a pattern from it (until the v1 art path goes)', () => {
    const def = definitionFromPackage({ ...example('ocean'), base: 'explorer', art: undefined, ambient: example('peppermint-snow-day').ambient }, 'enabled')!;
    expect(def.ambient).toBeDefined();
    expect(def.pictures).toBeUndefined();
    expect(def.mascotPictures).toBe(THEMES.explorer.mascotPictures);
    const drawn = (C: ComponentType) => renderToStaticMarkup(createElement('svg', null, createElement(C)));
    for (const C of [def.Decoration, ...Object.values(def.illustrations)]) expect(drawn(C)).toContain('<image');
    // The pattern is lines in the package's own colour, never Explorer's opaque paper tile over the package's page.
    const pattern = drawn(def.Pattern);
    expect(pattern).toContain('var(--cc-pattern)');
    expect(pattern).not.toMatch(/<image|<rect|#[0-9a-f]{3,8}\b/iu);
    expect(def.patternSize).toBe(80);
    const own = example('ocean').colors.pattern as string;
    expect(own).not.toBe(THEMES.explorer.colors.pattern);
    expect(def.colors.pattern).toBe(own);
  });

  it('built-in scenes use colour tokens only and stay within the package scene limits', () => {
    for (const def of Object.values(THEMES)) {
      // The two v1 themes have a scene (checked above); picture themes and skeletons have none (S56g).
      for (const [i, layer] of (def.scene?.layers ?? []).entries()) {
        const markup = renderToStaticMarkup(createElement(layer.Art));
        expect(markup, `${def.key} layer ${i}`).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsl/iu);
        for (const m of markup.matchAll(/var\(--cc-([a-z0-9-]+)\)/gu)) expect(COLOR_TOKENS, `${def.key}: ${m[1]}`).toContain(m[1]);
        // The same sanitiser and limits as a package's scene (60 KB, 1,500 elements per layer).
        const parsed = parseSceneSvg(markup);
        expect(parsed.ok, `${def.key} layer ${i}: ${JSON.stringify(parsed)}`).toBe(true);
        expect(layer.viewBox).toBe('0 0 1920 1080');
      }
    }
  });

  it('the generated example packages carry the frame, ambient, sets and sound style (and stay valid)', () => {
    for (const [key, def] of Object.entries(THEMES)) {
      const pkg = example(key);
      // A theme without a v1 frame (a skeleton, a picture theme) exports none (S56g).
      expect(pkg.frame !== undefined, key).toBe(def.frame !== undefined);
      expect(pkg.sets, key).toBeDefined();
      expect(pkg.scene, key).toBeUndefined(); // a built-in scene is code; export leaves it out
      expect(validateThemePackage(pkg).report.errors, key).toEqual([]);
    }
    expect(example('animals').ambient).toMatchObject({ preset: 'leaves', speed: 'slow' });
    const snow = example('peppermint-snow-day');
    expect(snow.sounds.style).toBe('bells');
    expect(validateThemePackage(snow).report.errors).toEqual([]);
  });
});

describe('sound styles (S17b, D-168)', () => {
  it('every style is app-defined: partial gains add up to 1, decays inside the note, the fundamental first', () => {
    expect(SOUND_STYLES).toEqual(['tones', 'bells', 'marimba', 'chimes', 'musicBox']);
    for (const [style, v] of Object.entries(SOUND_VOICES)) {
      expect(v.partials.reduce((s, p) => s + p.gain, 0), style).toBeCloseTo(1, 9);
      expect(v.partials[0]!.ratio, style).toBe(1);
      for (const p of v.partials) {
        expect(p.decay, style).toBeGreaterThan(0);
        expect(p.decay, style).toBeLessThanOrEqual(1);
        expect(p.ratio, style).toBeGreaterThanOrEqual(1);
      }
      expect(v.attackMs, style).toBeLessThanOrEqual(10);
    }
  });

  it('a style voices every tone note (overrides too) and leaves noise alone; every limit still holds', () => {
    const opts = { root: 523, wave: 'triangle' as const, gain: 0.11 };
    const override = { timeUp: [{ freq: 660, at: 0, dur: 900, type: 'sine' as const, gain: 0.15 }] };
    expect(makeSoundPack(opts).tap[0]!.voice).toBeUndefined();
    for (const style of SOUND_STYLES) {
      const pack = makeSoundPack({ ...opts, style }, override);
      expect(soundPackProblems(pack), style).toEqual([]);
      expect(pack.timeUp[0]!.voice, style).toBe(style === 'tones' ? undefined : style);
      expect(pack.clapping.every((n) => n.voice === undefined), style).toBe(true);
      // The same timing and gains as plain tones: only the voice differs.
      const plain = makeSoundPack(opts, override);
      const unvoiced = (n: ToneNote) => Object.fromEntries(Object.entries(n).filter(([k]) => k !== 'voice'));
      for (const e of SOUND_EVENTS) expect(pack[e].map(unvoiced), `${style} ${e}`).toEqual(plain[e]);
    }
  });

  it('partials keep their shares, peak together at the note gain and leave out overtones above the partial limit', () => {
    const low: ToneNote = { freq: 300, at: 0, dur: 400, type: 'sine', gain: 0.2, voice: 'marimba' };
    const parts = notePartials(low);
    expect(parts.map((p) => p.freq)).toEqual([300, 1200, 3000]);
    // The shares stay in proportion; one scale makes up for partials that never line up (S17b review).
    const sum = parts.reduce((s, p) => s + p.gain, 0);
    expect(sum).toBeGreaterThanOrEqual(0.2);
    for (const [i, p] of parts.entries()) expect(p.gain / sum).toBeCloseTo(SOUND_VOICES.marimba.partials[i]!.gain, 9);
    expect(partialsPeak(parts, low.dur)).toBeCloseTo(0.2, 3);
    const high = notePartials({ ...low, freq: 2000 });
    expect(high.every((p) => p.freq <= SOUND_LIMITS.partialMaxHz)).toBe(true);
    expect(partialsPeak(high, low.dur)).toBeCloseTo(0.2, 3);
    expect(notePartials({ ...low, voice: undefined })).toHaveLength(1);
    expect(notePartials({ freq: 2000, at: 0, dur: 50, type: 'noise', gain: 0.1, voice: 'bells' })).toHaveLength(1);
    // A glide moves every partial.
    expect(notePartials({ ...low, to: 400, voice: 'bells' })[1]).toMatchObject({ freq: 600, to: 800 });
  });

  it('the package schema accepts the five styles (optional) and refuses any other', () => {
    const base = example('ocean');
    expect(ThemePackage.safeParse(base).success).toBe(true);
    for (const style of SOUND_STYLES) expect(ThemePackage.safeParse({ ...base, sounds: { ...base.sounds, style } }).success, style).toBe(true);
    for (const style of ['kazoo', 'Bells', '', 3]) expect(ThemePackage.safeParse({ ...base, sounds: { ...base.sounds, style } }).success, String(style)).toBe(false);
    // A style inside a hand-made note is not package data.
    const note = { freq: 660, at: 0, dur: 300, type: 'sine', gain: 0.1, voice: 'bells' };
    expect(ThemePackage.safeParse({ ...base, sounds: { ...base.sounds, overrides: { timeUp: [note] } } }).success).toBe(false);
  });

  /*
   * A fake AudioContext that records what the real SoundManager schedules (gain envelopes, oscillator
   * frequencies, connections, start and stop), and an independent renderer of that schedule with the
   * Web Audio rules (exponential ramps between events, sines from phase 0) at 48 kHz: the tests hear
   * what the browser plays before the master chain, not what the loudness model assumes (S17b review).
   */
  type Ev = { kind: 'set' | 'exp'; v: number; t: number };
  type Param = { value: number; events: Ev[] };
  type Osc = { type: string; frequency: Param; target: unknown; start: number; stop: number };
  function recordingContext() {
    const gains: Array<{ gain: Param }> = [];
    const oscs: Osc[] = [];
    const param = (value: number) => {
      const events: Ev[] = [];
      return {
        value,
        events,
        setValueAtTime: (v: number, t: number) => void events.push({ kind: 'set', v, t }),
        exponentialRampToValueAtTime: (v: number, t: number) => void events.push({ kind: 'exp', v, t }),
        setTargetAtTime: () => undefined,
        cancelScheduledValues: () => undefined,
      };
    };
    const node = () => ({ connect: (n: unknown) => n, disconnect: () => undefined });
    const ctx = {
      currentTime: 0,
      sampleRate: 48000,
      state: 'running',
      destination: {},
      resume: () => Promise.resolve(),
      createGain: () => {
        const g = { ...node(), gain: param(1) };
        gains.push(g);
        return g;
      },
      createOscillator: () => {
        const rec: Osc = { type: 'sine', frequency: param(440), target: null, start: 0, stop: 0 };
        oscs.push(rec);
        return {
          ...node(),
          get type() {
            return rec.type;
          },
          set type(v: string) {
            rec.type = v;
          },
          frequency: rec.frequency,
          connect: (n: unknown) => ((rec.target = n), n),
          start: (t: number) => void (rec.start = t),
          stop: (t: number) => void (rec.stop = t),
        };
      },
      createBiquadFilter: () => ({ ...node(), frequency: param(1), Q: param(1) }),
      createDynamicsCompressor: () => ({ ...node(), threshold: param(0), knee: param(0), ratio: param(1), attack: param(0), release: param(0) }),
      createBuffer: (_c: number, len: number) => ({ duration: len / 48000, getChannelData: () => new Float32Array(len) }),
      createBufferSource: () => ({ ...node(), buffer: null, start: () => undefined, stop: () => undefined }),
      decodeAudioData: () => Promise.resolve({ duration: 1 }),
    } as unknown as AudioContextLike;
    return { ctx, gains, oscs };
  }
  /** A Web Audio parameter's value at time t from its recorded events. */
  function valueAt(p: Param, t: number): number {
    let v = p.value;
    let t0 = 0;
    for (const e of p.events) {
      if (e.t <= t) {
        v = e.v;
        t0 = e.t;
        continue;
      }
      if (e.kind === 'exp') return v * (e.v / v) ** ((t - t0) / (e.t - t0));
      break;
    }
    return v;
  }
  /** The peak of the sum of every recorded sine through its own gain (before the master chain). */
  function renderPeak(rec: ReturnType<typeof recordingContext>): number {
    const voices = rec.oscs.map((o) => ({ o, g: (o.target as { gain: Param }).gain }));
    const from = Math.min(...rec.oscs.map((o) => o.start));
    const to = Math.max(...rec.oscs.map((o) => o.stop));
    const phase = voices.map(() => 0);
    let peak = 0;
    for (let i = 0; from + i / 48000 <= to; i++) {
      const t = from + i / 48000;
      let sum = 0;
      voices.forEach(({ o, g }, k) => {
        if (t < o.start || t > o.stop) return;
        sum += valueAt(g, t) * Math.sin(phase[k]!);
        phase[k] = phase[k]! + (2 * Math.PI * valueAt(o.frequency, t)) / 48000;
      });
      peak = Math.max(peak, Math.abs(sum));
    }
    return peak;
  }
  function playAndRender(spec: readonly ToneNote[]) {
    const rec = recordingContext();
    vi.useFakeTimers();
    try {
      const m = new SoundManager(() => rec.ctx, () => 5_000_000);
      expect(m.play([...spec], 2)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    return rec;
  }
  const dB = (x: number) => 20 * Math.log10(x);

  it('the SoundManager plays a styled note as sines that end with the note and really peak at its gain', () => {
    const note: ToneNote = { freq: 523, at: 0, dur: 500, type: 'triangle', gain: 0.12, voice: 'bells' };
    const rec = playAndRender([note]);
    const voice = SOUND_VOICES.bells;
    expect(rec.oscs).toHaveLength(voice.partials.length);
    expect(rec.oscs.every((o) => o.type === 'sine')).toBe(true);
    expect(rec.oscs.map((o) => Math.round(o.frequency.events[0]!.v))).toEqual(voice.partials.map((p) => Math.round(523 * p.ratio)));
    const start = Math.min(...rec.oscs.map((o) => o.start));
    for (const o of rec.oscs) expect(o.stop).toBeLessThanOrEqual(start + 0.5 + 0.02 + 1e-9);
    expect(Math.abs(dB(renderPeak(rec) / 0.12))).toBeLessThan(0.2);
  });

  it('every style peaks at the note gain, as the loudness model assumes (S17b review: 1 to 3 dB under before)', () => {
    const notes: Array<[number, number, number | undefined]> = [
      [523, 70, undefined],
      [784, 140, undefined],
      [659, 160, 523],
      [392, 600, undefined],
    ];
    for (const style of SOUND_STYLES) {
      for (const [freq, dur, to] of notes) {
        const note: ToneNote = { freq, at: 0, dur, type: 'sine', gain: 0.1, voice: style, ...(to === undefined ? {} : { to }) };
        const off = dB(renderPeak(playAndRender([note])) / 0.1);
        // Plain tones keep their 30 ms attack (unchanged since S13b), which shaves very short notes a little.
        expect(off, `${style} ${freq} Hz ${dur} ms`).toBeGreaterThan(style === 'tones' ? -0.6 : -0.2);
        expect(off, `${style} ${freq} Hz ${dur} ms`).toBeLessThan(0.2);
      }
    }
  });

  it('the tap of every built-in theme and of Snow Day, as played, peaks between −12 and −6 dBFS at volume 80', () => {
    const snow = example('peppermint-snow-day');
    const { overrides, ...params } = snow.sounds;
    const taps: Array<[string, readonly ToneNote[]]> = [...Object.values(THEMES).map((d) => [d.key, d.sounds!.tap] as [string, readonly ToneNote[]]), ['peppermint-snow-day', makeSoundPack(params, overrides ?? {}).tap]];
    const [lo, hi] = SOUND_LIMITS.tapPeakDbAt80;
    for (const [key, tap] of taps) {
      const out = outputPeakDb(renderPeak(playAndRender(tap)), 80);
      expect(out, key).toBeGreaterThanOrEqual(lo);
      expect(out, key).toBeLessThanOrEqual(hi);
    }
  });
});

describe('frame shapes in CSS pixels (S17b engine polish)', () => {
  const bumps = (d: string) => (d.match(/ C/gu) ?? []).length - 2;
  it('a wider drift gets more bumps of about the same width, not wider ones', () => {
    for (const w of [160, 400, 900, 1536, 1800]) {
      const n = bumps(driftPath(w, 30, 46));
      const end = Math.min(30 * 0.55, w / 5);
      const width = (w - 2 * end) / n;
      expect(width, `${w}`).toBeGreaterThan(30);
      expect(width, `${w}`).toBeLessThan(70);
    }
    expect(bumps(driftPath(1800, 30, 46))).toBeGreaterThan(30);
    // Everything stays inside the box.
    for (const m of driftPath(1234, 30, 46).matchAll(/(-?[\d.]+) (-?[\d.]+)/gu)) {
      expect(Number(m[1])).toBeGreaterThanOrEqual(0);
      expect(Number(m[1])).toBeLessThanOrEqual(1234);
      expect(Number(m[2])).toBeGreaterThanOrEqual(-12);
      expect(Number(m[2])).toBeLessThanOrEqual(30);
    }
  });

  it('scallops and torn teeth keep their size on any width', () => {
    for (const w of [120, 700, 1800]) {
      const arcs = (scallopPath(w, 12).match(/ a/gu) ?? []).length;
      expect(w / arcs).toBeGreaterThan(13);
      expect(w / arcs).toBeLessThan(27);
      const teeth = (tornPaths(w, 12).line.match(/ L/gu) ?? []).length;
      expect(w / teeth).toBeGreaterThan(9);
      expect(w / teeth).toBeLessThan(19);
    }
  });

  it('an edge measures its box: its viewBox is its size in CSS pixels', () => {
    // No built-in has the torn edge since S57a; packages still may (until S58a).
    registerThemePackage({ ...example('ocean'), key: 'torn-paper', frame: { edge: 'torn', trim: 'stitched', corners: 'compass' } }, 'enabled');
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 1234, height: 30, top: 0, left: 0, right: 1234, bottom: 30, x: 0, y: 0, toJSON: () => ({}) } as DOMRect);
    for (const [theme, cls] of [
      ['classroom', '.cc-frame__edge--scallop'],
      ['torn-paper', '.cc-frame__edge--torn'],
      ['animals', '.cc-frame__swag'],
      ['classroom', '.cc-frame__pencil'],
    ] as const) {
      const { container, unmount } = render(createElement(ThemeProvider, { theme, children: createElement('div', { className: 'cc-lesson-box' }, createElement(FrameOverlay, { surface: 'boardBoxes', boxKey: 'routine' })) }));
      const svg = container.querySelector<SVGSVGElement>(`svg${cls}`)!;
      expect(svg, `${theme} ${cls}`).not.toBeNull();
      expect(svg.getAttribute('viewBox'), `${theme} ${cls}`).toBe('0 0 1234 30');
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(container.innerHTML).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/iu);
      unmount();
    }
    removeCustomTheme('torn-paper');
  });
});

/**
 * The acceptance model (S56a, D-320): each built-in picture theme's folder holds `acceptance.ts` with
 * what the Theming 2 brief fixed for it (level, edge, trim, corner boxes, counter pieces, expected slots
 * and the other definition fields of brief 4.1). This block reads every such file and checks the
 * registered definition against it; S56g adds the five skeleton folders (`skeleton: true`) and each S57
 * stage fills its theme's file. Until then the checker is tested on a fixture.
 */
describe('theme acceptance data (S56a, D-320)', () => {
  const THEMES_DIR = join(ROOT, 'src', 'client', 'themes');

  it('every acceptance.ts in a theme folder matches its registered definition', async () => {
    const { acceptanceProblems } = await import('../../src/client/themes/acceptance.ts');
    const { themeOf, THEME_LIST } = await import('../../src/client/themes/registry.ts');
    const { en, tr } = await import('../messages.ts');
    const ctx = { themes: THEME_LIST, messages: { en, tr } };
    const folders = readdirSync(THEMES_DIR, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(THEMES_DIR, d.name, 'acceptance.ts')));
    // Every hidden skeleton has its file, and the flag agrees with SKELETON_KEYS (S56g, D-321).
    for (const k of SKELETON_KEYS) expect(folders.map((d) => d.name)).toContain(k);
    for (const d of folders) {
      const { acceptance } = (await import(pathToFileURL(join(THEMES_DIR, d.name, 'acceptance.ts')).href)) as { acceptance: import('../../src/client/themes/acceptance.ts').ThemeAcceptance };
      expect(acceptance.key, d.name).toBe(d.name);
      expect(acceptance.skeleton, d.name).toBe(isSkeletonTheme(d.name));
      const def = themeOf(drawnKey(acceptance.key));
      expect(def.key, `${d.name} is registered`).toBe(drawnKey(acceptance.key));
      expect(acceptanceProblems({ ...def, key: acceptance.key as typeof def.key }, acceptance, ctx), d.name).toEqual([]);
    }
  });

  it('the checker names what differs (fixture: Explorer as a v1 skeleton and as a picture theme)', async () => {
    const { acceptanceProblems } = await import('../../src/client/themes/acceptance.ts');
    const skeleton = { key: 'explorer', skeleton: true, level: 'calm', accent: THEMES.explorer.colors.accent, slots: [], outline: null, counterPieces: false, shape: { radiusStudent: '', radiusButton: '' }, fonts: { body: 'friendly', display: 'friendly' }, typography: { weightBody: 0, weightStrong: 0, weightHeading: 0, weightDisplay: 0, trackingDisplay: '' }, avatar: { saturation: 0, lightness: 0, lightnessSmall: 0 }, icons: { strokeWidth: 0, linecap: 'round', linejoin: 'round' }, sets: { achievementFrame: 'shield', avatarFamiliesFirst: [] }, celebrationColors: [], motion: { celebrate: { durationMs: 0, easing: '' }, threshold: { durationMs: 0, easing: '' } }, patternOpacity: 0 } as const;
    // Explorer without what S57a gave it.
    const bare = { ...THEMES.explorer, pictures: undefined, level: undefined };
    expect(acceptanceProblems(bare, skeleton)).toEqual([]);
    expect(acceptanceProblems(bare, { ...skeleton, accent: '#000000' })).toEqual([`explorer: accent is "${THEMES.explorer.colors.accent}", expected "#000000"`]);
    const asPicture = { ...THEMES.explorer, level: 'full' as const, pictures: { pattern: '/assets/p.webp' } };
    expect(acceptanceProblems(asPicture, skeleton)).toEqual(['explorer: pictures of a skeleton is ["pattern"], expected []', 'explorer: level of a skeleton is "full", expected "calm"']);
    const full = { ...skeleton, skeleton: false, level: 'full' as const, slots: ['pattern'] as const };
    const problems = acceptanceProblems(asPicture, full);
    expect(problems.some((p) => p.includes('filled slots'))).toBe(false);
    // The other definition fields are compared too (here: no outline asked for, but weights and avatar tones differ).
    expect(problems.some((p) => p.startsWith('explorer: weightBody is'))).toBe(true);
    expect(problems.some((p) => p.startsWith('explorer: avatar saturation is'))).toBe(true);
    expect(acceptanceProblems({ ...asPicture, pictures: {} }, full)).toContain('explorer: filled slots is [], expected ["pattern"]');
  });

  it('the outline is compared in full: trim token, weight, opacity and offset, border, corner side and size (S56a review)', async () => {
    const { acceptanceProblems } = await import('../../src/client/themes/acceptance.ts');
    const outline = {
      radius: 19,
      edge: 'softWave',
      amp: 5,
      ampSmall: 2,
      border: { weight: 1, token: 'border' },
      shadow: 'soft',
      shadowDialog: 'floating',
      trim: { preset: 'solid', token: 'level-edge-0', weight: 1.5, opacity: 0.55, offset: 6 },
      trimOn: ['routine'],
      cornerAccent: { boxes: ['core.timer'], dialogs: [], side: 'right', size: 48, dx: 0, dy: 0 },
    } as const;
    const def = { ...THEMES.explorer, level: 'full' as const, outline, pictures: { 'frame.cornerAccent': '/assets/c.webp' } };
    const want = {
      edge: 'softWave',
      amp: 5,
      ampSmall: 2,
      radius: 19,
      trim: 'solid',
      trimStyle: { token: 'level-edge-0', weight: 1.5, opacity: 0.55, offset: 6 },
      trimOn: ['routine'],
      border: { weight: 1, token: 'border' },
      cornerBoxes: ['core.timer'],
      cornerDialogs: [],
      corner: { side: 'right', size: [44, 48] },
      shadow: 'soft',
      shadowDialog: 'floating',
    } as const;
    const acc = { key: 'explorer', skeleton: false, level: 'full', accent: THEMES.explorer.colors.accent, slots: ['frame.cornerAccent'], outline: want, counterPieces: false } as const;
    const outlineOnly = (p: string[]) => p.filter((x) => /^explorer: (?:outline|edge|amp|ampSmall|radius|trim|trimOn|trim style|border|corner|shadow|dialog shadow) /u.test(x));
    const rest = { shape: { radiusStudent: '', radiusButton: '' }, fonts: { body: 'friendly', display: 'friendly' }, typography: { weightBody: 0, weightStrong: 0, weightHeading: 0, weightDisplay: 0, trackingDisplay: '' }, avatar: { saturation: 0, lightness: 0, lightnessSmall: 0 }, icons: { strokeWidth: 0, linecap: 'round', linejoin: 'round' }, sets: { achievementFrame: 'shield', avatarFamiliesFirst: [] }, celebrationColors: [], motion: { celebrate: { durationMs: 0, easing: '' }, threshold: { durationMs: 0, easing: '' } }, patternOpacity: 0 } as const;
    expect(outlineOnly(acceptanceProblems(def, { ...acc, ...rest }))).toEqual([]);
    const off = (o: object) => outlineOnly(acceptanceProblems({ ...def, outline: { ...outline, ...o } }, { ...acc, ...rest }));
    expect(off({ trim: { ...outline.trim, opacity: 0.4 } })).toEqual([expect.stringContaining('explorer: trim style is')]);
    expect(off({ trim: { ...outline.trim, token: 'deco-1' } })).toEqual([expect.stringContaining('explorer: trim style is')]);
    expect(off({ border: { weight: 2, token: 'border' } })).toEqual(['explorer: border weight is 2, expected 1']);
    expect(off({ cornerAccent: { ...outline.cornerAccent, side: 'left' } })).toEqual(['explorer: corner side is "left", expected "right"']);
    expect(off({ cornerAccent: { ...outline.cornerAccent, size: 56 } })).toEqual(['explorer: corner size is 56, expected [44,48]']);
    expect(off({ cornerAccent: { ...outline.cornerAccent, dx: 6 } })).toEqual(['explorer: corner offset is [6,0], expected [0,0]']);
    expect(off({ cornerAccent: { ...outline.cornerAccent, dy: -6 } })).toEqual(['explorer: corner offset is [0,-6], expected [0,0]']);
    expect(off({ cornerAccent: null })).toEqual(expect.arrayContaining([expect.stringContaining('explorer: corner accent is null')]));
  });

  it('every finished picture theme is held to its ambient paths, student strip and corner offset (S57f review)', async () => {
    const { acceptanceProblems } = await import('../../src/client/themes/acceptance.ts');
    const finished = Object.values(THEMES).filter((d) => d.pictures && !isSkeletonTheme(d.key));
    expect(finished.length).toBeGreaterThanOrEqual(5);
    for (const def of finished) {
      const { acceptance } = (await import(pathToFileURL(join(THEMES_DIR, def.key, 'acceptance.ts')).href)) as { acceptance: import('../../src/client/themes/acceptance.ts').ThemeAcceptance };
      const broken = (o: Partial<typeof def>) => acceptanceProblems({ ...def, ...o }, acceptance).map((p) => p.replace(/ is .*$/su, ''));
      const { cornerAccent } = def.outline!;
      const paths = def.ambientPaths!;
      expect(paths.length, def.key).toBe(def.pictures!['ambient.sprites']!.length);
      expect(broken({}), def.key).toEqual([]);
      for (let i = 0; i < paths.length; i++) expect(broken({ ambientPaths: paths.map((p, j) => (j === i ? (p === 'rise' ? 'drift' : 'rise') : p)) }), `${def.key} path ${i}`).toEqual([`${def.key}: ambient paths`]);
      expect(broken({ ambientPaths: undefined }), def.key).toEqual([`${def.key}: ambient paths`]);
      expect(broken({ stripStrength: 0.5 }), def.key).toEqual([`${def.key}: strip strength`]);
      expect(broken({ stripPosition: 5 }), def.key).toEqual([`${def.key}: strip position`]);
      // One pixel towards the corner point, so the value stays inside OUTLINE_LIMITS.
      const nudged = (n: number) => (n > 0 ? n - 1 : n + 1);
      for (const move of [{ dx: nudged(cornerAccent!.dx) }, { dy: nudged(cornerAccent!.dy) }]) expect(broken({ outline: { ...def.outline!, cornerAccent: { ...cornerAccent!, ...move } } }), def.key).toEqual([`${def.key}: corner offset`]);
    }
  });

  it('description and sounds are the theme’s own, compared across the registered themes (brief 4.1, choice 12)', async () => {
    const { acceptanceProblems } = await import('../../src/client/themes/acceptance.ts');
    const { en, tr } = await import('../messages.ts');
    const acc = { key: 'explorer', skeleton: false, level: 'full', accent: THEMES.explorer.colors.accent, slots: [], outline: null, counterPieces: false, shape: { radiusStudent: '', radiusButton: '' }, fonts: { body: 'friendly', display: 'friendly' }, typography: { weightBody: 0, weightStrong: 0, weightHeading: 0, weightDisplay: 0, trackingDisplay: '' }, avatar: { saturation: 0, lightness: 0, lightnessSmall: 0 }, icons: { strokeWidth: 0, linecap: 'round', linejoin: 'round' }, sets: { achievementFrame: 'shield', avatarFamiliesFirst: [] }, celebrationColors: [], motion: { celebrate: { durationMs: 0, easing: '' }, threshold: { durationMs: 0, easing: '' } }, patternOpacity: 0 } as const;
    const own = (p: string[]) => p.filter((x) => x.includes('description') || x.includes('sound'));
    const themes = Object.values(THEMES);
    const def = { ...THEMES.explorer, level: 'full' as const, pictures: {} };
    expect(own(acceptanceProblems(def, acc, { themes, messages: { en, tr } }))).toEqual([]);
    // Without the context the cross-theme checks do not run (the e2e runner has no dictionaries).
    expect(own(acceptanceProblems({ ...def, sounds: null }, acc))).toEqual([]);
    expect(own(acceptanceProblems({ ...def, descriptionKey: THEMES.animals.descriptionKey }, acc, { themes, messages: { en, tr } }))).toEqual(["explorer: the en description is another theme's", "explorer: the tr description is another theme's"]);
    expect(own(acceptanceProblems({ ...def, sounds: null }, acc, { themes, messages: { en, tr } }))).toEqual(['explorer: no sound pack of its own']);
    expect(own(acceptanceProblems({ ...def, sounds: THEMES.animals.sounds }, acc, { themes, messages: { en, tr } }))).toEqual(["explorer: the sound pack is another theme's"]);
    expect(own(acceptanceProblems(def, acc, { themes, messages: { en: { ...en, [def.descriptionKey]: ' ' }, tr } }))).toEqual([`explorer: no en description (${def.descriptionKey})`]);
  });
});
