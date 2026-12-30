/** Pages of tied names on the hall board (SSP-2, D-365): nobody is left out and no page holds one lonely name. */
import { describe, expect, it } from 'vitest';
import { boardShape, classPages, namesPerPage, pageAt, spreadPages } from '../../src/domain/boardPages.ts';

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

describe('the shape of the screen', () => {
  it('wide, upright or a phone held upright', () => {
    expect([[1920, 1080], [1280, 720], [844, 390], [1080, 1920], [768, 1024], [390, 844]].map(([w, h]) => boardShape(w!, h!))).toEqual(['wide', 'wide', 'wide', 'portrait', 'portrait', 'phone']);
  });
  it('a shared first place shows the most names at a time', () => {
    for (const shape of ['wide', 'portrait', 'phone'] as const) expect(namesPerPage(shape, true)).toBeGreaterThan(namesPerPage(shape, false));
  });
});

describe('classPages (SSP-3)', () => {
  const classes = (n: number, name = (i: number) => `${(i % 4) + 1}-${String.fromCharCode(65 + Math.floor(i / 4))}`) => Array.from({ length: n }, (_, i) => ({ name: name(i), points: n - i }));

  it('shows every class once, in order, at most two rows (three on an upright screen)', () => {
    for (const shape of ['wide', 'portrait', 'phone'] as const)
      for (const n of [0, 1, 6, 8, 9, 16, 17, 50]) {
        const list = classes(n);
        const { pages, columns, rows } = classPages(list, shape);
        expect(pages.flat()).toEqual(list);
        expect(rows).toBeLessThanOrEqual(shape === 'portrait' ? 3 : 2);
        for (const page of pages) expect(page.length).toBeLessThanOrEqual(columns * rows);
      }
  });

  it('one row up to eight classes, one page up to sixteen, four pages for fifty', () => {
    expect(classPages(classes(6), 'wide')).toMatchObject({ columns: 6, rows: 1 });
    expect(classPages(classes(8), 'wide')).toMatchObject({ columns: 8, rows: 1 });
    expect(classPages(classes(16), 'wide')).toMatchObject({ columns: 8, rows: 2 });
    expect(classPages(classes(16), 'wide').pages).toHaveLength(1);
    expect(classPages(classes(50), 'wide').pages.map((p) => p.length)).toEqual([13, 13, 12, 12]);
  });

  it('long class names get wider tiles', () => {
    expect(classPages(classes(8, (i) => `Papatyalar ${i}`), 'wide')).toMatchObject({ columns: 4, rows: 2, long: true });
  });
});
