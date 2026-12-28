/** Pages of tied names on the hall board (SSP-2, D-362): nobody is left out and no page holds one lonely name. */
import { describe, expect, it } from 'vitest';
import { pageAt, spreadPages } from '../../src/domain/boardPages.ts';

const names = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('spreadPages', () => {
  it('shows every name once, in order, on as few pages as possible', () => {
    for (const perPage of [1, 2, 3, 4])
      for (let n = 0; n <= 60; n++) {
        const pages = spreadPages(names(n), perPage);
        expect(pages.flat()).toEqual(names(n));
        expect(pages).toHaveLength(Math.ceil(n / perPage));
      }
  });

  it('spreads them evenly: never over the limit, sizes one apart at most', () => {
    for (const perPage of [2, 3, 4])
      for (let n = 1; n <= 60; n++) {
        const sizes = spreadPages(names(n), perPage).map((p) => p.length);
        expect(Math.max(...sizes)).toBeLessThanOrEqual(perPage);
        expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      }
    expect(spreadPages(names(25), 4).map((p) => p.length)).toEqual([4, 4, 4, 4, 3, 3, 3]);
    expect(spreadPages(names(5), 4).map((p) => p.length)).toEqual([3, 2]);
  });
});

describe('pageAt', () => {
  it('goes round, each place at its own number of pages', () => {
    expect([0, 1, 2, 3, 4].map((tick) => pageAt(tick, 3))).toEqual([0, 1, 2, 0, 1]);
    expect([0, 1, 2].map((tick) => pageAt(tick, 1))).toEqual([0, 0, 0]);
    expect(pageAt(5, 0)).toBe(0);
  });
});
