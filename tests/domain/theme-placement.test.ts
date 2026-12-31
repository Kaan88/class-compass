/**
 * The placement engine's geometry (S56c, D-326, D-327; THM-8): the band's gap in the top bar, the free
 * place of a celebration (always the largest rectangle, never a nearer smaller one), its words (always whole),
 * sprite spots and the free space of the ambient layer. Boxes are made up; the real screens are in `e2e/theme-placement.spec.ts`.
 */
import { describe, expect, it } from 'vitest';
import { BEAT_ROOMS, MASCOT_ROOM, pickBeatPlace, BAND_CLEAR, BAND_FADE, BAND_MIN_GAP, bandGap, burstSpots, findFreeSpot, fitMoment, fitPlace, fontSteps, freeRects, freeSpots, GROUP_GAP, intersects, MASCOT_MAX, MASCOT_MIN, MOMENT_EDGE, MOMENT_MASCOT_MIN, SOLID_CLEAR, WORDS_MIN_FONT, type MascotRoom, type MeasureWords, type Rect, type Size, SPRITE_CLEAR, spriteIsClear } from '../../src/domain/themePlacement.ts';

const BOARD: Size = { w: 1536, h: 703 };
const PHONE: Size = { w: 390, h: 844 };
const BANNER: Size = { w: 230, h: 72 };
const inside = (a: Rect, b: Rect) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
const spot = (region: Size, solids: Rect[], mascot = true, banner = BANNER) => findFreeSpot({ region, solids, banner, mascot });
const clear = (r: Rect, solids: readonly Rect[]) => solids.every((s) => !intersects(r, s));

describe('S61 room for a celebration beat (THM-8)', () => {
  const region = { w: 1920, h: 1080 };
  const banner = { w: 151, h: 42 };
  const opening = (left: number) => [{ x: 0, y: 0, w: region.w, h: 842 }, { x: 0, y: 0, w: left - 6, h: region.h }];

  it('keeps a paired dance in the same 160px corner that fit the old hop', () => {
    const solids = opening(1752);
    const fit = (mascotRoom: MascotRoom) =>
      findFreeSpot({ region, solids, banner, mascot: true, mascotRoom });
    expect(fit(MASCOT_ROOM)?.area.w).toBe(160);
    expect(pickBeatPlace(fit, BEAT_ROOMS.dance)).toMatchObject({ amplitude: 0.35, placed: { mascot: 140 } });
  });

  it('uses the old hop in the narrowest place, and does only two searches when even the hop cannot fit', () => {
    const fit = (mascotRoom: MascotRoom) =>
      findFreeSpot({ region, solids: opening(1759), banner, mascot: true, mascotRoom });
    // A 156px opening is possible off-grid with another layout; isolate the fallback decision as well.
    expect(pickBeatPlace((room) => room.side <= 0.05 ? 'placed' : null, BEAT_ROOMS.dance)).toEqual({ placed: 'placed', amplitude: 1, hop: true });
    const calls: number[] = [];
    expect(pickBeatPlace((room) => { calls.push(room.side); return fit(room); }, BEAT_ROOMS.dance)).toBeNull();
    expect(calls).toEqual([0.19 * 0.35, 0.05]);
  });
});

describe('bandGap (THM-8: the band only in a free zone of the top bar)', () => {
  it('takes the widest gap between the boxes, clear of both neighbours', () => {
    const gap = bandGap(1920, [
      { left: 16, right: 260 },
      { left: 700, right: 1000 },
      { left: 1700, right: 1904 },
    ]);
    expect(gap).toEqual({ left: 1000 + BAND_CLEAR, width: 700 - 2 * BAND_CLEAR });
  });

  it('merges overlapping and unordered boxes (also those of a second line)', () => {
    const gap = bandGap(1600, [
      { left: 900, right: 1590 },
      { left: 10, right: 200 },
      { left: 100, right: 480 },
      { left: 120, right: 180 },
    ]);
    expect(gap).toEqual({ left: 480 + BAND_CLEAR, width: 420 - 2 * BAND_CLEAR });
  });

  it('is plain below its least gap, which is wider than any gap on the 1536 px display (334 px, D-326)', () => {
    // Explorer's bar, whose borders are 1 px (the other themes' widest gap is 326 px).
    expect(BAND_MIN_GAP).toBeGreaterThan(334);
    expect(BAND_FADE).toBeGreaterThanOrEqual(48);
    const bar = (free: number) => bandGap(1536, [
      { left: 0, right: 600 },
      { left: 600 + free, right: 1536 },
    ]);
    expect(bar(BAND_MIN_GAP - 1)).toBeNull();
    expect(bar(BAND_MIN_GAP)).toEqual({ left: 600 + BAND_CLEAR, width: BAND_MIN_GAP - 2 * BAND_CLEAR });
  });
  it('a bar full of text has none; an empty one is all band', () => {
    expect(bandGap(1536, [{ left: 0, right: 1536 }])).toBeNull();
    expect(bandGap(1000, [])).toEqual({ left: 0, width: 1000 });
    // Not drawn (display: none measures as an empty box): not in the way.
    expect(bandGap(1000, [{ left: 0, right: 0 }])).toEqual({ left: 0, width: 1000 });
  });
});

/** The board of the mockups: top bar, a row of four boxes, the students box with its cards, the dock. */
const topBar: Rect = { x: 0, y: 0, w: 1536, h: 64 };
const dock: Rect = { x: 0, y: 636, w: 1536, h: 67 };
const boxes: Rect[] = [0, 1, 2, 3].map((i) => ({ x: 12 + i * 380, y: 76, w: 368, h: 200 }));
const cards: Rect[] = Array.from({ length: 20 }, (_, i) => ({ x: 12 + (i % 7) * 217, y: 330 + Math.floor(i / 7) * 100, w: 205, h: 90 }));
const studentsHead: Rect = { x: 12, y: 288, w: 1512, h: 36 };

describe('findFreeSpot (THM-8: a celebration covers no text and no control)', () => {
  it('a full board has no free place: the moment', () => {
    expect(spot(BOARD, [topBar, dock, ...boxes, studentsHead, ...cards])).toBeNull();
  });

  it('a collapsed students box leaves a wide, low place: mascot and banner side by side', () => {
    const tall = boxes.map((b) => ({ ...b, h: 310 }));
    const solids = [topBar, dock, ...tall, { ...studentsHead, y: 396 }];
    const p = spot(BOARD, solids)!;
    expect(p.side).toBe(true);
    expect(p.mascot).toBeGreaterThanOrEqual(MASCOT_MIN);
    expect(clear(p.group, solids)).toBe(true);
    expect(inside(p.group, p.area)).toBe(true);
    // The whole free strip between the head and the dock, on the 8 px grid.
    expect(p.area.w).toBeGreaterThanOrEqual(1500);
  });

  it.each([
    ['at the right, ending lower', { x: 608, y: 152, w: 320, h: 400 }, { x: 1040, y: 72, w: 480, h: 560 }],
    ['at the left, ending higher', { x: 608, y: 232, w: 320, h: 400 }, { x: 16, y: 16, w: 480, h: 560 }],
  ] satisfies Array<[string, Rect, Rect]>)('takes the largest free rectangle although a smaller one is in the middle (%s)', (_, small, large) => {
    // A wall with two holes, whatever the order they are found in.
    const solids = freeRects(BOARD, [small, large]);
    // Alone, the middle one would do ...
    expect(inside(spot(BOARD, [...solids, large])!.group, small)).toBe(true);
    // ... but the largest wins.
    const p = spot(BOARD, solids)!;
    expect(inside(p.group, large)).toBe(true);
    expect(p.mascot).toBe(MASCOT_MAX);
  });
  it('of two equally large rectangles the more central one wins', () => {
    const wall = (x: number, w: number): Rect => ({ x, y: 0, w, h: 704 });
    // Holes of 400 px at x = 40 and x = 600 in a 1536 px region.
    const p = spot({ w: 1536, h: 704 }, [wall(0, 40), wall(440, 160), wall(1000, 536)])!;
    expect(p.group.x).toBeGreaterThan(600);
  });

  it('a large rectangle of the wrong shape is passed over for a smaller one that fits', () => {
    // A 1520×100 strip (152 000 px²) is too low for any mascot; a 300×400 hole (120 000 px²) is not.
    const solids: Rect[] = [
      { x: 0, y: 104, w: 1536, h: 40 },
      { x: 304, y: 144, w: 1232, h: 559 },
      { x: 0, y: 552, w: 304, h: 151 },
    ];
    const p = spot(BOARD, solids)!;
    expect(p.area.y).toBeGreaterThanOrEqual(144);
    expect(p.side).toBe(false);
    expect(clear(p.group, solids)).toBe(true);
  });

  it('the mascot shrinks with the place, from 260 down to 140, and is never smaller', () => {
    const hole = (w: number, h: number) => spot({ w, h }, []);
    expect(hole(900, 700)!.mascot).toBe(260);
    const mid = hole(260, 300)!;
    expect(mid.mascot).toBeGreaterThanOrEqual(MASCOT_MIN);
    expect(mid.mascot).toBeLessThan(MASCOT_MAX);
    expect(hole(260, 200)).toBeNull();
    expect(hole(130, 700)).toBeNull();
  });

  it('a long banner counts: no room for it, no place', () => {
    expect(spot({ w: 320, h: 400 }, [])).not.toBeNull();
    expect(spot({ w: 320, h: 400 }, [], true, { w: 340, h: 72 })).toBeNull();
  });

  it('without a mascot (Calm) the banner alone needs a place', () => {
    const p = spot({ w: 260, h: 100 }, [], false)!;
    expect(p).toMatchObject({ mascot: 0, side: false, group: { w: BANNER.w, h: BANNER.h } });
    expect(spot({ w: 200, h: 100 }, [], false)).toBeNull();
  });

  it('a phone page of tiles has no place; its boxes below the screen do not count', () => {
    const tiles: Rect[] = Array.from({ length: 12 }, (_, i) => ({ x: 16, y: 90 + i * 100, w: 358, h: 84 }));
    expect(spot(PHONE, tiles)).toBeNull();
    const short = [...tiles.slice(0, 3), { x: 0, y: 2000, w: 390, h: 400 }];
    const p = spot(PHONE, short)!;
    expect(p.group.y).toBeGreaterThan(374);
    expect(p.group.y + p.group.h).toBeLessThanOrEqual(PHONE.h);
  });

  it('keeps its distance from every box, whatever the boxes (100 made-up screens)', () => {
    let placed = 0;
    for (let n = 0; n < 100; n++) {
      const solids: Rect[] = Array.from({ length: 3 + (n % 9) }, (_, i) => ({ x: (n * 137 + i * 311) % 1300, y: (n * 71 + i * 197) % 600, w: 60 + ((n * 13 + i * 53) % 300), h: 30 + ((n * 7 + i * 41) % 120) }));
      const p = spot(BOARD, solids);
      if (!p) continue;
      placed += 1;
      const g = { x: p.group.x - SOLID_CLEAR, y: p.group.y - SOLID_CLEAR, w: p.group.w + 2 * SOLID_CLEAR, h: p.group.h + 2 * SOLID_CLEAR };
      expect(clear(g, solids), `screen ${n}`).toBe(true);
      expect(inside(p.group, { x: 0, y: 0, ...BOARD }), `screen ${n}`).toBe(true);
    }
    expect(placed).toBeGreaterThan(50);
  });
});

describe('the words of a celebration (THM-8: always whole and on the screen)', () => {
  /** Words set like text: a letter is about half the font wide, a line 1.25 of it high, broken at spaces. */
  const setIn = (text: string): MeasureWords => ({ font, maxWidth }) => {
    const pad = 1.4 * font;
    const letter = 0.55 * font;
    let lines = 1;
    let at = 0;
    let widest = 0;
    for (const word of text.split(' ')) {
      const w = word.length * letter;
      if (at > 0 && at + letter + w > maxWidth - pad) {
        lines += 1;
        at = 0;
      }
      at += (at > 0 ? letter : 0) + w;
      widest = Math.max(widest, at);
    }
    return { w: Math.min(maxWidth, widest + pad), h: lines * 1.25 * font + 0.4 * font, broken: widest + pad > maxWidth };
  };
  const names = (n: number) => `${Array.from({ length: n }, (_, i) => `Abdurrahman Çağrı Büyükkaragözoğlu${i}`).join(', ')} reached 100 points!`;
  const moment = (region: Size, text: string, font: number, mascot = true) => {
    const measure = setIn(text);
    const fit = fitMoment({ region, font, lineWidth: 40 * 17, measure, mascot });
    return { ...fit, box: measure(fit) };
  };

  it('short words keep the large font and the large mascot', () => {
    expect(moment(BOARD, 'Well done!', 42)).toMatchObject({ font: 42, mascot: MASCOT_MAX });
  });

  it.each([
    ['19 long names on the board', BOARD, 19, 42],
    ['28 long names on the board', BOARD, 28, 42],
    ['28 long names on a small phone at 200 % text', { w: 320, h: 568 }, 28, 50],
  ] as const)('%s: whole, inside the screen, never below the least font', (_, region, n, font) => {
    const fit = moment(region, names(n), font);
    expect(fit.box.broken).toBe(false);
    expect(fit.font).toBeGreaterThanOrEqual(WORDS_MIN_FONT);
    expect(fit.box.w).toBeLessThanOrEqual(region.w - 2 * MOMENT_EDGE);
    const mascot = fit.mascot ? fit.mascot + GROUP_GAP : 0;
    expect(fit.box.h + mascot).toBeLessThanOrEqual(region.h - 2 * MOMENT_EDGE);
    expect(fit.mascot === 0 || fit.mascot >= MOMENT_MASCOT_MIN).toBe(true);
  });

  it('the mascot gives way before the letters get smaller, and longer lines come before both', () => {
    const measure: MeasureWords = ({ maxWidth }) => ({ w: maxWidth, h: maxWidth > 700 ? 380 : 650, broken: false });
    const fit = fitMoment({ region: BOARD, font: 42, lineWidth: 680, measure, mascot: true });
    expect(fit.font).toBe(42);
    expect(fit.maxWidth).toBe(BOARD.w - 2 * MOMENT_EDGE);
    expect(fit.mascot).toBeGreaterThanOrEqual(MOMENT_MASCOT_MIN);
    expect(fit.mascot).toBeLessThan(MASCOT_MAX);
    const full = fitMoment({ region: BOARD, font: 42, lineWidth: 680, measure: (s) => ({ ...measure(s), h: 660 }), mascot: true });
    expect(full).toMatchObject({ font: 42, mascot: 0 });
  });

  it('a word that is too long for a line gets smaller letters, and breaks only when nothing else helps', () => {
    const phone = { w: 320, h: 568 };
    const fit = moment(phone, '2 new achievements and 1 new reward!', 50);
    expect(fit.box.broken).toBe(false);
    expect(fit.font).toBeLessThan(50);
    expect(moment(phone, 'x'.repeat(200), 50)).toMatchObject({ font: WORDS_MIN_FONT, mascot: 0 });
  });

  it('font steps end exactly at the least size', () => {
    expect(fontSteps(20, 16)).toEqual([20, 18, 16.2, 16]);
    expect(fontSteps(14, 16)).toEqual([14]);
  });

  it('a free place takes longer words in longer lines, then a little smaller, else it is the moment', () => {
    // The strip under the closed students box: 1500 px wide, 200 px high.
    const strip: Rect[] = [{ x: 0, y: 0, w: 1536, h: 430 }, { x: 0, y: 636, w: 1536, h: 67 }];
    const place = (text: string) => fitPlace({ region: BOARD, solids: strip, font: 25, minFont: 20, lineWidths: [370, 680], measure: setIn(text), mascot: true });
    expect(place('Well done!')).toMatchObject({ font: 25, maxWidth: 370 });
    const longer = place(names(5))!;
    expect(longer.maxWidth).toBe(680);
    expect(clear(longer.place.group, strip)).toBe(true);
    expect(place(names(19))).toBeNull();
  });
});

describe('freeSpots (THM-8: sprites leave when a box comes)', () => {
  it('drops only the spots a box now touches, and gives back the same list when none does', () => {
    const spots = burstSpots({ region: BOARD, blocked: [], count: 8, seed: 5 });
    expect(freeSpots(spots, [])).toBe(spots);
    const s = spots[3]!;
    expect(freeSpots(spots, [{ x: s.x + 5, y: s.y + 5, w: 4, h: 4 }])).toEqual(spots.filter((x) => x !== s));
  });
});
describe('burstSpots (THM-8: sprites on free spots only)', () => {
  const solids = [topBar, dock, ...boxes];
  it('touches no box, no other sprite and not the edge', () => {
    const spots = burstSpots({ region: BOARD, blocked: solids, count: 12, seed: 7 }).map((s) => ({ x: s.x, y: s.y, w: s.size, h: s.size }));
    expect(spots).toHaveLength(12);
    spots.forEach((s, i) => {
      expect(clear(s, solids)).toBe(true);
      expect(clear(s, spots.filter((_, j) => j !== i))).toBe(true);
      expect(inside(s, { x: 0, y: 0, ...BOARD })).toBe(true);
    });
  });

  it('is the same for the same seed, and empty when nothing is free', () => {
    const at = (seed: number) => burstSpots({ region: BOARD, blocked: solids, count: 6, seed });
    expect(at(3)).toEqual(at(3));
    expect(at(3)).not.toEqual(at(4));
    expect(burstSpots({ region: BOARD, blocked: [{ x: 0, y: 0, ...BOARD }], count: 6, seed: 3 })).toEqual([]);
  });
});

describe('freeRects (THM-8: the ambient layer is clipped to the free space)', () => {
  const area = (r: Rect[]) => r.reduce((n, x) => n + x.w * x.h, 0);
  it('covers exactly the region without the boxes, in rectangles that do not overlap', () => {
    const solids: Rect[] = [
      { x: 10, y: 10, w: 30, h: 20 },
      { x: 25, y: 20, w: 40, h: 30 },
      { x: 90, y: -5, w: 40, h: 15 },
    ];
    const free = freeRects({ w: 100, h: 80 }, solids);
    free.forEach((r, i) => {
      expect(clear(r, solids)).toBe(true);
      expect(clear(r, free.slice(i + 1))).toBe(true);
    });
    // 8000 − (600 + 1200 − 15×10 overlap) − 10×10 at the corner.
    expect(area(free)).toBe(8000 - 1650 - 100);
  });

  it('rounds away from a box, never into it', () => {
    const free = freeRects({ w: 100, h: 100 }, [{ x: 20.4, y: 20.4, w: 39.2, h: 39.2 }]);
    expect(free.every((r) => clear(r, [{ x: 20, y: 20, w: 40, h: 40 }]))).toBe(true);
    expect(area(free)).toBe(10_000 - 1600);
  });

  it('no box: one rectangle; all box: none', () => {
    expect(freeRects({ w: 100, h: 80 }, [])).toEqual([{ x: 0, y: 0, w: 100, h: 80 }]);
    expect(freeRects({ w: 100, h: 80 }, [{ x: -1, y: -1, w: 200, h: 200 }])).toEqual([]);
  });
});

describe('a drifting sprite is whole or not there (D-327)', () => {
  const sprite = { x: 500, y: 300, w: 60, h: 60 };
  it('is clear only while every box is SPRITE_CLEAR away', () => {
    expect(spriteIsClear(sprite, [])).toBe(true);
    expect(spriteIsClear(sprite, [{ x: 560 + SPRITE_CLEAR, y: 0, w: 100, h: 700 }])).toBe(true);
    expect(spriteIsClear(sprite, [{ x: 559 + SPRITE_CLEAR, y: 0, w: 100, h: 700 }])).toBe(false);
  });
  it('is never shown in the gap between two boxes that it does not fit in (a slice of it was)', () => {
    const boxes = [{ x: 0, y: 200, w: 1536, h: 120 }, { x: 0, y: 330, w: 1536, h: 70 }];
    for (let y = 100; y < 500; y += 5) if (spriteIsClear({ ...sprite, y }, boxes)) expect(y + 60 <= 200 || y >= 400).toBe(true);
    expect(spriteIsClear({ ...sprite, y: 295 }, boxes)).toBe(false);
  });
});
