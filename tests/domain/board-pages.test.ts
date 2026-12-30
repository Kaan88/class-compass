/** Pages of tied names on the hall board (SSP-2, D-365): nobody is left out and no page holds one lonely name. */
import { describe, expect, it } from 'vitest';
import { boardShape, classPages, namesPerPage, spreadPages, turnPages, type PageTurn } from '../../src/domain/boardPages.ts';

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

describe('turnPages', () => {
  const ids = (list: readonly number[], perPage = 4) => spreadPages(list.map(String), perPage);
  /** Page `page` of `list` on the board at turn `tick`. */
  const on = (list: readonly number[], page: number, tick: number, perPage = 4): PageTurn => {
    const pages = ids(list, perPage);
    return { index: page, ids: pages[page]!, next: [...pages.slice(page + 1), ...pages.slice(0, page)].flat(), tick };
  };
  /** What stands on the board turn by turn; `lists[tick]` is the list at that turn. */
  const run = (lists: ReadonlyArray<readonly number[]>, perPage = 4) => {
    let last: PageTurn | null = null;
    return lists.map((list, tick) => (last = turnPages(ids(list, perPage), last, tick)));
  };

  it('goes round, each place at its own number of pages, and asking again changes nothing', () => {
    expect(run(Array.from({ length: 5 }, () => names(12))).map((t) => t.index)).toEqual([0, 1, 2, 0, 1]);
    expect(run(Array.from({ length: 3 }, () => names(4))).map((t) => t.index)).toEqual([0, 0, 0]);
    expect(turnPages([], on(names(12), 2, 1), 2)).toEqual({ index: 0, ids: [], next: [], tick: 2 });
    const turn = turnPages(ids(names(12)), on(names(12), 0, 0), 1);
    expect(turn).toEqual(on(names(12), 1, 1));
    expect(turnPages(ids(names(12)), turn, 1)).toEqual(turn);
  });

  it('stays with the names it shows when one more or one less changes the number of pages', () => {
    for (const [before, after] of [[16, 17], [17, 16], [8, 9], [9, 8], [4, 5], [5, 4]] as const)
      for (let page = 0; page < ids(names(before)).length; page++) {
        const last = on(names(before), page, 10);
        const pages = ids(names(after));
        const now = turnPages(pages, last, 10);
        const overlap = (p: readonly string[]) => p.filter((id) => last.ids.includes(id)).length;
        expect(overlap(now.ids), `${before} to ${after} names, page ${page + 1}`).toBe(Math.max(...pages.map(overlap)));
        expect(overlap(now.ids)).toBeGreaterThan(0);
        // And it goes on from there: the next turn is the next page.
        expect(turnPages(pages, now, 11).index).toBe((now.index + 1) % pages.length);
      }
  });

  it('does not follow one class that jumps to the front of the list', () => {
    const now = turnPages(ids([12, ...names(16).filter((n) => n !== 12)]), on(names(16), 3, 7), 7);
    expect(now).toMatchObject({ index: 3, ids: ['11', '13', '14', '15'] });
  });

  it('goes on with whoever came next when everything it showed has gone', () => {
    // One name a page; '3' was on the board and is gone: '4' is next, also when '0' has gone or '9' came before it.
    const last = on(names(6), 3, 4, 1);
    for (const list of [[0, 1, 2, 4, 5], [1, 2, 4, 5], [9, 0, 1, 2, 4, 5]]) {
      expect(turnPages(ids(list, 1), last, 4).ids).toEqual(['4']);
      expect(turnPages(ids(list, 1), last, 5).ids).toEqual(['4']);
      expect(turnPages(ids(list, 1), last, 6).ids).toEqual(['5']);
    }
    // The last page has gone: the round starts again. Nobody is left: a new list starts at its first page.
    expect(turnPages(ids(names(5), 1), on(names(6), 5, 4, 1), 5).ids).toEqual(['0']);
    expect(turnPages(ids([20, 21, 22], 1), last, 5).ids).toEqual(['20']);
  });

  it('in a busy break everyone who stays gets a turn: names join and leave at every page change', () => {
    for (const perPage of [1, 2, 3, 4])
      for (const size of [5, 8, 13, 16, 25, 40]) {
        const stay = names(size).map((n) => n * 10 + 5);
        // Every turn up to two names stand somewhere else in the list, or are gone again.
        const lists = Array.from({ length: 200 }, (_, turn) => {
          const guests = Array.from({ length: (turn * 5) % 3 }, (_, g) => ((turn * 37 + g * 91) % (size * 10)) - (g ? 0 : 1)).filter((n) => n % 10 !== 5);
          return [...stay, ...guests].sort((a, b) => a - b);
        });
        const turns = run(lists, perPage);
        const round = Math.ceil((size + 2) / perPage);
        for (let from = 0; from + 2 * round < turns.length; from += round) {
          const seen = new Set(turns.slice(from, from + 2 * round).flatMap((t) => t.ids));
          expect(stay.filter((n) => !seen.has(String(n))), `${size} names, ${perPage} a page, from turn ${from}`).toEqual([]);
        }
      }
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

  it('long class names get wider tiles, very long ones two lines in fewer rows', () => {
    expect(classPages(classes(8, (i) => `Papatyalar ${i}`), 'wide')).toMatchObject({ columns: 4, rows: 2, long: true, wrap: false });
    const long = (i: number) => `Hazırlık Papatyalar ${i}`;
    expect(classPages(classes(8, long), 'wide')).toMatchObject({ columns: 4, rows: 1, wrap: true });
    expect(classPages(classes(8, long), 'wide').pages).toHaveLength(2);
    expect(classPages(classes(8, long), 'portrait')).toMatchObject({ columns: 2, rows: 2, wrap: true });
    expect(classPages(classes(8, long), 'phone')).toMatchObject({ columns: 1, rows: 2, wrap: true });
  });
});
