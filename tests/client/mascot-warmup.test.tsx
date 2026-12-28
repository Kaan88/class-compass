// @vitest-environment jsdom
/**
 * Warming the mascot pictures (S52, D-305): the layer every app root mounts (`CelebrationLayer`) fetches
 * them when idle: all five poses in the staff app; the student page and the board fetch the celebration pose only
 * when a celebration fires (S56a).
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
  beforeEach(() => {
    loaded = [];
    vi.stubGlobal(
      'Image',
      class {
        set src(v: string) {
          loaded.push(v);
        }
      },
    );
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
      cb();
      return 1;
    });
    vi.stubGlobal('cancelIdleCallback', () => undefined);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('the staff app (warm="all") loads the five poses of the active theme', () => {
    render(<CelebrationLayer warm="all" />);
    const { pictures } = themeOf(DEFAULT_THEME);
    expect(new Set(loaded)).toEqual(new Set(MASCOT_POSES.map((p) => pictures[`mascot.${p}`])));
    expect(loaded).toHaveLength(MASCOT_POSES.length);
  });

  it('the default (student page, board) loads no mascot picture ahead of a celebration', () => {
    render(<CelebrationLayer />);
    expect(loaded).toEqual([]);
  });

  it('the real roots mount the layer: staff with all poses, student page and board with the default', () => {
    expect(read('routes/Root.tsx')).toContain('<CelebrationLayer warm="all" />');
    expect(read('student/StudentApp.tsx')).toContain('<CelebrationLayer />');
    expect(read('board/BoardApp.tsx')).toContain('<CelebrationLayer />');
  });
});
