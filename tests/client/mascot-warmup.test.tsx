// @vitest-environment jsdom
/**
 * Warming the mascot pictures (S52, D-305): the layer every app root mounts (`CelebrationLayer`) fetches
 * them when idle: all five poses in the staff app; only a size-checked pair on the student
 * page and hall board (D-370).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CelebrationLayer } from '../../src/client/themes/Celebration.tsx';
import { ThemeScope } from '../../src/client/themes/index.tsx';
import { definitionFromPackage, packageFromDefinition } from '../../src/client/themes/custom.tsx';
import { removeCustomTheme, setCustomTheme, themeOf } from '../../src/client/themes/registry.ts';
import { MASCOT_POSES } from '../../src/client/themes/types.ts';
import { DEFAULT_THEME } from '../../src/shared/themes.ts';

const SRC = join(import.meta.dirname, '..', '..', 'src', 'client');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');

describe('mascot warm-up', () => {
  let loaded: string[];
  let idle: (() => void)[];
  beforeEach(() => {
    loaded = [];
    idle = [];
    vi.stubGlobal(
      'Image',
      class {
        set src(v: string) {
          loaded.push(v);
        }
      },
    );
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
      return idle.push(cb);
    });
    vi.stubGlobal('cancelIdleCallback', () => undefined);
  });
  afterEach(() => {
    cleanup();
    removeCustomTheme('idle-test-look');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('the staff app (warm="all") loads the five poses of the active theme', () => {
    render(<CelebrationLayer warm="all" />);
    expect(loaded).toEqual([]);
    idle.forEach((cb) => cb());
    const { pictures } = themeOf(DEFAULT_THEME);
    expect(new Set(loaded)).toEqual(new Set(MASCOT_POSES.map((p) => pictures[`mascot.${p}`])));
    expect(loaded).toHaveLength(MASCOT_POSES.length);
  });

  it('the default (student page, board) loads nothing before idle, then only the budgeted built-in pair', () => {
    render(<CelebrationLayer />);
    expect(loaded).toEqual([]);
    expect(idle).toHaveLength(1);
    idle.forEach((cb) => cb());
    const { pictures } = themeOf(DEFAULT_THEME);
    expect(loaded).toEqual([pictures['mascot.cheer'], pictures['mascot.celebrate']]);
  });

  it('asks for no pose of the default theme while the page does not know its own theme yet (D-328)', () => {
    const view = render(<CelebrationLayer themeKnown={false} />);
    idle.forEach((cb) => cb());
    expect(loaded).toEqual([]);
    view.rerender(<CelebrationLayer themeKnown />);
    idle.forEach((cb) => cb());
    expect(loaded).toHaveLength(2);
  });

  const imported = (eligible: boolean) => {
    const pkg = packageFromDefinition(themeOf(DEFAULT_THEME), { key: 'idle-test-look', copyOf: (_, label) => label });
    const slots = MASCOT_POSES.map((pose) => `mascot.${pose}`);
    const pictures = Object.fromEntries(slots.map((slot) => [slot, { file: `assets/${slot}.webp` }]));
    const assetHashes = Object.fromEntries(slots.map((slot, i) => [slot, (slot.endsWith('.cheer') ? 'a' : slot.endsWith('.celebrate') ? 'b' : String(i)).repeat(64)]));
    const def = definitionFromPackage({ ...pkg, pictures, assetHashes, idleCelebrationPair: true }, 'enabled')!;
    expect(def.idleCelebrationPair).toBeUndefined(); // A package file cannot grant this capability.
    setCustomTheme({ ...def, idleCelebrationPair: eligible });
    return render(<ThemeScope.Provider value={def.key}><CelebrationLayer /></ThemeScope.Provider>);
  };

  it.each([false, true])('an imported theme (server flag %s) never loads its pair before idle', (eligible) => {
    imported(eligible);
    expect(loaded).toEqual([]);
    expect(idle).toHaveLength(eligible ? 1 : 0);
    idle.forEach((cb) => cb());
    const pair = ['a', 'b'].map((digit) => `/theme-assets/idle-test-look/${digit.repeat(64)}.webp`);
    expect(loaded).toEqual(eligible ? pair : []);
  });

  it('retries a failed idle decode without keeping a failed entry for the life of the screen', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const decode = vi.fn().mockRejectedValue(new Error('fixture network interruption'));
    vi.stubGlobal('Image', class {
      set src(v: string) { loaded.push(v); }
      decode = decode;
    });
    const view = imported(true);
    await act(async () => { idle[0]!(); });
    expect(decode).toHaveBeenCalledTimes(2);
    act(() => void vi.advanceTimersByTime(15_000));
    expect(idle).toHaveLength(2);
    await act(async () => { idle[1]!(); });
    expect(decode).toHaveBeenCalledTimes(4);
    // No busy retry while offline even after a long outage; a reconnect schedules one idle decode.
    act(() => void vi.advanceTimersByTime(60_000));
    expect(idle).toHaveLength(2);
    act(() => void window.dispatchEvent(new Event('online')));
    expect(idle).toHaveLength(3);
    await act(async () => { idle[2]!(); });
    expect(decode).toHaveBeenCalledTimes(6);
    act(() => void window.dispatchEvent(new Event('online')));
    expect(idle).toHaveLength(3);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the real roots mount the layer: staff with all poses, student page and board with the default', () => {
    expect(read('routes/Root.tsx')).toContain('<CelebrationLayer warm="all" />');
    expect(read('student/StudentApp.tsx')).toContain('<CelebrationLayer themeKnown={themeKnown} />');
    expect(read('board/BoardApp.tsx')).toContain('<CelebrationLayer themeKnown={themeKnown} />');
  });
});
