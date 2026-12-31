// @vitest-environment jsdom
/**
 * Warming the mascot pictures (S52, D-305): the layer every app root mounts (`CelebrationLayer`) fetches
 * them when idle: all five poses in the staff app; only the size-checked built-in pair on the student
 * page and hall board (D-370).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CelebrationLayer } from '../../src/client/themes/Celebration.tsx';
import { themeOf } from '../../src/client/themes/registry.ts';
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

  it('the real roots mount the layer: staff with all poses, student page and board with the default', () => {
    expect(read('routes/Root.tsx')).toContain('<CelebrationLayer warm="all" />');
    expect(read('student/StudentApp.tsx')).toContain('<CelebrationLayer />');
    expect(read('board/BoardApp.tsx')).toContain('<CelebrationLayer />');
  });
});
