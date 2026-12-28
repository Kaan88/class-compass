// @vitest-environment jsdom
/**
 * S22c (D-177), S27c (D-195): the classroom student cards. The fit's choice of size (CRD-3: grows
 * into free height, DSH-1 the board), the card marks (this lesson's achievements and the group number:
 * an icon and a number with a spoken name, never colour only, UX-6/UX-7), and the add-ons that give
 * them: nothing while a module is off or has nothing to show. Fictional data only.
 */
import 'fake-indexeddb/auto';
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { achievementsCardAddon, achievementsKey } from '../../src/client/modules/achievements/AchievementsPanel.tsx';
import { groupsCardAddon } from '../../src/client/modules/grouping/GroupsPanel.tsx';
import { cardShapeOf, useCardsBelow } from '../../src/client/modules/lessons/board/Box.tsx';
import { FIT_START, FIT_STEPS, chooseFitStep, type FitMeasure } from '../../src/client/modules/lessons/board/cardFit.ts';
import { lessonKey } from '../../src/client/modules/lessons/lessonClient.ts';
import type { ClassroomContext } from '../../src/client/modules/types.ts';
import { LINE_LEAVE_MS, StudentCard, StudentGrid, cornerDigits, fitJustGotWords, placeJustGot, type StudentCardLine } from '../../src/client/ui/Students.tsx';
import { act } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { IconTrophy } from '../../src/client/ui/icons.tsx';

afterEach(cleanup);

describe('chooseFitStep (CRD-3, DSH-1)', () => {
  const N = FIT_STEPS.length;
  /** Every step up to `fits` shows every card; above it `fullAt(step)` whole cards. */
  const ladder = (fits: number, fullAt: (step: number) => number = () => 10) => {
    const asked: number[] = [];
    const measure = (step: number): FitMeasure => {
      asked.push(step);
      return step <= fits ? { all: true, full: 40 } : { all: false, full: fullAt(step) };
    };
    return { measure, asked };
  };

  // S27c (D-195): one automatic size; the fit always starts at the middle step and ends at the largest
  // step where every card fits.
  const base = FIT_START;

  it('grows from the start while every card fits, up to the largest step', () => {
    expect(chooseFitStep(base, N, ladder(base + 3).measure)).toBe(base + 3);
    expect(chooseFitStep(base, N, ladder(N - 1).measure)).toBe(N - 1);
  });

  it('stays at the start when the next step does not fit', () => {
    expect(chooseFitStep(base, N, ladder(base).measure)).toBe(base);
  });

  it('shrinks to the largest step where every card fits', () => {
    const { measure, asked } = ladder(3);
    expect(chooseFitStep(base, N, measure)).toBe(3);
    // Measured once per step, from the start down.
    expect(new Set(asked).size).toBe(asked.length);
    expect(asked[0]).toBe(base);
  });

  it('ends at the largest step where every card fits, wherever that is on the ladder', () => {
    for (let fits = 0; fits < N; fits += 1) expect(chooseFitStep(base, N, ladder(fits).measure), `fits up to ${fits}`).toBe(fits);
  });

  it('when no step fits every card, takes the one with the most whole cards, a tie going to the larger', () => {
    expect(chooseFitStep(base, N, ladder(-1, (s) => (s === 0 ? 16 : 8)).measure)).toBe(0);
    expect(chooseFitStep(base, N, ladder(-1, () => 8).measure)).toBe(base);
    // A step that breaks a name inside a word (full -1) is never chosen over one that does not.
    expect(chooseFitStep(base, N, ladder(-1, (s) => (s === base ? -1 : 6)).measure)).toBe(base - 1);
  });

  it('starts at the middle step (the old Normal size), with the readable minimum and the lowest card at the bottom', () => {
    expect(FIT_STEPS[FIT_START]!.key).toBe('s2');
    expect(FIT_STEPS.at(-1)!.key).toBe('s3');
    expect(FIT_STEPS[0]).toMatchObject({ key: 'tight', tight: true });
    expect(FIT_STEPS[1]).toMatchObject({ key: 'snug', tight: false });
  });

  it('never makes the + button smaller than a touch target, and the sizes grow along the ladder', () => {
    const rem = (v: string | undefined) => parseFloat(v ?? 'NaN');
    for (const step of FIT_STEPS) expect(step.vars['--cc-card-add']).toMatch(/^calc\(var\(--cc-touch\) \+ [\d.]+rem\)$/u);
    // From `snug` up (`tight` is a layout of its own: the name across the whole card).
    const beside = FIT_STEPS.filter((s) => !s.tight);
    for (const name of ['--cc-card-min', '--cc-card-h', '--cc-card-avatar', '--cc-card-name', '--cc-card-pad-y', '--cc-card-gap']) {
      const values = beside.map((s) => rem(s.vars[name]));
      expect(values, name).toEqual([...values].sort((a, b) => a - b));
    }
  });

  it('S27c review (D-195): the lowest card has no vertical padding and the narrowest gaps, the + a touch target', () => {
    const snug = FIT_STEPS.find((s) => s.key === 'snug')!;
    expect(snug.vars['--cc-card-pad-y']).toBe('0rem');
    expect(snug.vars['--cc-card-row-gap']).toBe('0rem');
    expect(parseFloat(snug.vars['--cc-card-gap']!)).toBeLessThan(parseFloat(FIT_STEPS.find((s) => s.key === 's0')!.vars['--cc-card-gap']!));
    expect(snug.vars['--cc-card-add']).toBe('calc(var(--cc-touch) + 0rem)');
  });
});

describe('student card marks (UX-6)', () => {
  it('shows each mark as an icon and a number with a spoken name, after the count', () => {
    render(
      <I18nProvider locale="en">
        <StudentCard student={{ id: 's1', fullName: 'Ada Example', avatar: null } as never} weeklyCount={2} marks={[{ key: 'achievements', Icon: IconTrophy, value: '3', label: '3 achievements this lesson' }]} />
      </I18nProvider>,
    );
    const mark = screen.getByRole('img', { name: '3 achievements this lesson' });
    expect(mark).toHaveProperty('textContent', '3');
    expect(mark.querySelector('svg')).not.toBeNull();
    expect(mark.dataset.mark).toBe('achievements');
  });
});

describe('S46 (D-242, CPT-10): the corner tag and the "just got" line are drawn over the card and move nothing', () => {
  const ada = { id: 's1', fullName: 'Ada Example' } as never;
  const line = (over: Partial<StudentCardLine> = {}): StudentCardLine => ({ key: 'batch-1', sign: 'plus', value: '+2', words: 'Great idea', label: '+2 Great idea', endsAt: Date.now() + 30_000, fade: true, ...over });
  afterEach(() => vi.useRealTimers());

  it('the tag and the line are direct children of the card (never inside the counter row), read by their names', () => {
    const { container } = render(
      <I18nProvider locale="en">
        <StudentCard student={ada} weeklyCount={2} level={1} onAdd={() => undefined} cornerTag={{ value: 12, label: 'Class points: 12' }} justGot={line()} />
      </I18nProvider>,
    );
    const card = container.querySelector('article.cc-student-card')!;
    const tag = card.querySelector(':scope > .cc-student-card__tag')!;
    expect(tag.getAttribute('role')).toBe('img');
    expect(tag.getAttribute('aria-label')).toBe('Class points: 12');
    expect(tag.textContent).toBe('12');
    const band = card.querySelector(':scope > .cc-student-card__just-got')!;
    expect(band.getAttribute('role')).toBe('img');
    expect(band.getAttribute('aria-label')).toBe('+2 Great idea');
    expect(band.getAttribute('role')).not.toBe('status');
    expect(card.querySelector('.cc-student-card__meta .cc-student-card__just-got, .cc-student-card__meta .cc-student-card__tag')).toBeNull();
    // Nothing at 0: the add-on gives null and the card draws nothing.
    const { container: zero } = render(<StudentCard student={ada} weeklyCount={2} cornerTag={null} justGot={null} />);
    expect(zero.querySelector('.cc-student-card__tag, .cc-student-card__just-got')).toBeNull();
  });

  it("neither is part of the card's shape: the fit does not measure again when a line comes or the total goes from 0 to 1", () => {
    const base = { weeklyCount: 2, onAdd: () => undefined };
    expect(cardShapeOf({ ...base, cornerTag: { value: 1, label: '' }, justGot: line() })).toBe(cardShapeOf(base));
    expect(cardShapeOf({ ...base, cornerTag: null, justGot: null })).toBe(cardShapeOf(base));
  });

  it('the grid keeps the corner while asked (a class-level attribute)', () => {
    const { container } = render(<StudentGrid count={3} label="Students" corner>{null}</StudentGrid>);
    expect(container.querySelector('.cc-student-grid')!.hasAttribute('data-corner')).toBe(true);
    const { container: off } = render(<StudentGrid count={3} label="Students">{null}</StudentGrid>);
    expect(off.querySelector('.cc-student-grid')!.hasAttribute('data-corner')).toBe(false);
  });

  it('a plus fades: in at once, leaving under 450 ms before its end; a new give restarts it; a minus and a reduced-motion plus never animate', () => {
    vi.useFakeTimers();
    const now = Date.now();
    const draw = (l: StudentCardLine) => <StudentCard student={ada} weeklyCount={1} justGot={l} />;
    const { container, rerender } = render(draw(line({ endsAt: now + 30_000 })));
    const band = () => container.querySelector<HTMLElement>('.cc-student-card__just-got')!;
    expect(band().dataset.sign).toBe('plus');
    expect(band().hasAttribute('data-fade')).toBe(true);
    expect(band().hasAttribute('data-leaving')).toBe(false);
    act(() => vi.advanceTimersByTime(30_000 - LINE_LEAVE_MS - 10));
    expect(band().hasAttribute('data-leaving')).toBe(false);
    act(() => vi.advanceTimersByTime(20));
    expect(band().hasAttribute('data-leaving')).toBe(true);
    // A new give replaces the line: a new key, a new fade.
    rerender(draw(line({ key: 'batch-2', endsAt: Date.now() + 30_000 })));
    expect(band().hasAttribute('data-leaving')).toBe(false);
    rerender(draw(line({ key: 'batch-3', sign: 'minus', value: '−1', fade: false, endsAt: Date.now() + 30_000 })));
    expect(band().dataset.sign).toBe('minus');
    act(() => vi.advanceTimersByTime(30_000));
    expect(band().hasAttribute('data-fade')).toBe(false);
    expect(band().hasAttribute('data-leaving')).toBe(false);
    // A plus where motion is not allowed (reduced motion, the class's animations off): no fade at all.
    rerender(draw(line({ key: 'batch-4', fade: false, endsAt: Date.now() + 30_000 })));
    act(() => vi.advanceTimersByTime(30_000));
    expect(band().hasAttribute('data-fade')).toBe(false);
    expect(band().hasAttribute('data-leaving')).toBe(false);
  });

  it("the rule's words show only when they fit whole in the band, on the lines its height holds; else the icon and value only (review, CPT-10)", () => {
    const band = document.createElement('span');
    const words = document.createElement('span');
    words.className = 'cc-student-card__just-got-words';
    band.append(words);
    const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    const size = (el: HTMLElement, scroll: number, client: number) => {
      Object.defineProperty(el, 'scrollWidth', { configurable: true, value: scroll });
      Object.defineProperty(el, 'clientWidth', { configurable: true, value: client });
    };
    /** The band's border box and, inside its border, its padding box (where `overflow: hidden` clips). */
    const bandAt = (left: number, top: number, width: number, height: number, border = 0) => {
      band.getBoundingClientRect = () => rect(left, top, width, height);
      for (const [k, v] of [['clientTop', border], ['clientLeft', border], ['clientWidth', width - 2 * border], ['clientHeight', height - 2 * border]] as const)
        Object.defineProperty(band, k, { configurable: true, value: v });
    };
    bandAt(0, 0, 160, 66);
    // Two lines of "Great idea" in a 160 × 66 band (the 1920 × 1080 board): shown.
    words.getBoundingClientRect = () => rect(50, 15, 100, 36);
    size(words, 100, 100);
    fitJustGotWords(band);
    expect(band.hasAttribute('data-words')).toBe(true);
    // Taller than the band (a snug card's 23 px band): hidden, never cut.
    bandAt(0, 0, 74, 23);
    words.getBoundingClientRect = () => rect(45, -10, 28, 43);
    fitJustGotWords(band);
    expect(band.hasAttribute('data-words')).toBe(false);
    // A word wider than its column (it would need a break inside the word): hidden.
    bandAt(0, 0, 160, 66);
    words.getBoundingClientRect = () => rect(50, 25, 100, 16);
    size(words, 130, 100);
    fitJustGotWords(band);
    expect(band.hasAttribute('data-words')).toBe(false);
    // Sixth review: words inside the border box but reaching into the 3 px border (centred, 1 px past the padding box at the top
    // and the bottom) are clipped there by `overflow: hidden`: hidden. With 1 px to spare they show.
    size(words, 100, 100);
    bandAt(0, 0, 160, 40, 3);
    words.getBoundingClientRect = () => rect(50, 2, 100, 36);
    fitJustGotWords(band);
    expect(band.hasAttribute('data-words')).toBe(false);
    words.getBoundingClientRect = () => rect(50, 4, 100, 32);
    fitJustGotWords(band);
    expect(band.hasAttribute('data-words')).toBe(true);
    const css = readFileSync('src/client/styles/app.css', 'utf8');
    expect(css).toContain(".cc-student-card__just-got[data-words] .cc-student-card__just-got-words {");
    expect(css).not.toMatch(/\.cc-student-card__just-got-words[^{]*\{[^}]*overflow-wrap: anywhere/u);
  });

  it('third and fourth review (D-242): the band covers the count, its period and the meter only; the Late chip, marks and the double-tap notice stay visible', () => {
    const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    const el = (cls: string, r: DOMRect | null) => {
      const e = document.createElement('span');
      e.className = cls;
      e.getBoundingClientRect = () => r ?? rect(0, 0, 0, 0);
      return e;
    };
    /** A card whose counter row (its `meta` grid area 200 × 60) holds `items`; the band needs `need` px for its icon, sign and value, `small` px compact. */
    const cardWith = (items: HTMLElement[], need = 40, small = 25) => {
      const card = document.createElement('article');
      const meta = document.createElement('div');
      meta.className = 'cc-student-card__meta';
      meta.append(...items);
      const band = el('cc-student-card__just-got', rect(0, 0, 200, 60));
      const px = (v: string) => Number.parseFloat(v || '0');
      Object.defineProperty(band, 'clientWidth', { configurable: true, get: () => 200 - px(band.style.left) - px(band.style.right) });
      Object.defineProperty(band, 'scrollWidth', { configurable: true, get: () => Math.max(band.hasAttribute('data-compact') ? small : need, 200 - px(band.style.left) - px(band.style.right)) });
      card.append(meta, band);
      return band;
    };
    const offsets = (b: HTMLElement) => [b.style.top, b.style.right, b.style.bottom, b.style.left];
    // Late, the count, the meter and a mark on one line, the notice on its own line under them.
    const band = cardWith([
      el('cc-att-chip', rect(0, 10, 40, 20)),
      el('cc-student-card__count', rect(45, 5, 20, 30)),
      el('cc-muted cc-student-card__week', null),
      el('cc-level-meter', rect(70, 12, 30, 16)),
      el('cc-student-card__mark', rect(105, 12, 25, 16)),
      el('cc-student-card__notice', rect(0, 40, 150, 15)),
    ]);
    placeJustGot(band);
    expect(offsets(band)).toEqual(['0px', '95px', '20px', '40px']);
    // Only the count and the meter: the whole area, as before.
    const plain = cardWith([el('cc-student-card__count', rect(0, 5, 20, 30)), el('cc-level-meter', rect(25, 12, 30, 16))]);
    placeJustGot(plain);
    expect(offsets(plain)).toEqual(['0px', '0px', '0px', '0px']);
    // A tight card: its marks right after the count leave too little room for "+10", even compact, so the band covers them too.
    const tight = cardWith([el('cc-student-card__count', rect(0, 5, 20, 30)), el('cc-student-card__mark', rect(24, 12, 25, 16)), el('cc-level-meter', rect(0, 38, 30, 16))], 40, 30);
    placeJustGot(tight);
    expect(offsets(tight)).toEqual(['0px', '0px', '0px', '0px']);
    expect(tight.hasAttribute('data-compact')).toBe(false);
    // Fourth review: a Late card. The chip follows the count, the meter and the marks (a notice on its own line under them).
    const late = (chipLeft: number, mark = false, small = 25) =>
      cardWith(
        [
          el('cc-student-card__count', rect(0, 5, 20, 30)),
          el('cc-level-meter', rect(0, 38, 30, 16)),
          ...(mark ? [el('cc-student-card__mark', rect(24, 12, 25, 16))] : []),
          el('cc-att-chip', rect(chipLeft, 10, 60, 20)),
          el('cc-student-card__notice', rect(0, 56, 150, 4)),
        ],
        40,
        small,
      );
    // Room for the icon and "+1" before the chip.
    const roomy = late(60);
    placeJustGot(roomy);
    expect(offsets(roomy)).toEqual(['0px', '140px', '4px', '0px']);
    expect(roomy.hasAttribute('data-compact')).toBe(false);
    // Room for the signed value only (the 1920 × 1080 board's 45 px beside Late): compact, the chip still visible.
    const narrow = late(32);
    placeJustGot(narrow);
    expect(offsets(narrow)).toEqual(['0px', '168px', '4px', '0px']);
    expect(narrow.hasAttribute('data-compact')).toBe(true);
    // A mark right after the count and the chip after it (a snug card), too little room even compact: the band covers the mark, never the chip.
    const marked = late(52, true, 30);
    placeJustGot(marked);
    expect(offsets(marked)).toEqual(['0px', '148px', '4px', '0px']);
    expect(marked.hasAttribute('data-compact')).toBe(false);
    // The chip right after the count with no room at all (21 px, 25 needed): the whole width as the last resort, compact; the chip is
    // drawn over it. Sixth review: never over the notice's line (the notice is not drawn over a band).
    const full = late(21);
    placeJustGot(full);
    expect(offsets(full)).toEqual(['0px', '0px', '4px', '0px']);
    expect(full.hasAttribute('data-compact')).toBe(true);
    const sheet = readFileSync('src/client/styles/app.css', 'utf8');
    expect(sheet).toMatch(/\.cc-student-card:has\(> \.cc-student-card__just-got\) > \.cc-student-card__meta > \.cc-att-chip \{\s*position: relative;\s*z-index: 3;/u);
    expect(sheet).toMatch(/\.cc-student-card__just-got\[data-compact\] > svg,\s*\.cc-student-card__just-got\[data-compact\] \.cc-student-card__just-got-words \{\s*display: none;/u);
    // No count (counters off): the style sheet's place (the corner twin), no offsets.
    const none = cardWith([]);
    placeJustGot(none);
    expect(offsets(none)).toEqual(['', '', '', '']);
    // Fifth review: no count but a Late chip or a mark in the row (counters off): the corner twin too, never a band over the whole
    // row under the chip. The style sheet keys the twin on the count, not on an empty row.
    for (const items of [[el('cc-att-chip', rect(0, 10, 40, 20))], [el('cc-student-card__mark', rect(0, 12, 25, 16))]]) {
      const b = cardWith(items);
      placeJustGot(b);
      expect(offsets(b)).toEqual(['', '', '', '']);
      expect(b.hasAttribute('data-compact')).toBe(false);
    }
    const twin = '.cc-student-card:not(:has(> .cc-student-card__meta > .cc-student-card__count)) > .cc-student-card__just-got';
    expect(sheet).toContain(`${twin} {\n  grid-area: auto;\n  inset: auto;`);
    expect(sheet).toContain(`${twin} :is(svg, .cc-student-card__just-got-words) {\n  display: none;`);
    expect(sheet).not.toMatch(/__meta:empty\), :not\(:has\(> \.cc-student-card__meta\)\)\) > \.cc-student-card__just-got/u);
  });

  it('the style sheet: taps pass through the line, it covers the counter row only (left of the + button), and only a plus animates', () => {
    const css = readFileSync('src/client/styles/app.css', 'utf8');
    const rule = (sel: string) => css.slice(css.indexOf(`${sel} {`), css.indexOf('}', css.indexOf(`${sel} {`)));
    const band = rule('.cc-student-card__just-got');
    expect(band).toContain('pointer-events: none');
    expect(band).toContain('grid-area: meta');
    expect(band).toContain('position: absolute');
    expect(band).not.toContain('animation');
    expect(rule('.cc-student-card__tag')).toContain('position: absolute');
    // Animations only on a plus; never an ellipsis on the card.
    for (const m of css.matchAll(/([^{}]*\.cc-student-card__just-got[^{}]*)\{([^}]*)\}/gu)) if (/animation/u.test(m[2]!)) expect(m[1]).toContain("[data-sign='plus']");
    expect(css).not.toMatch(/\.cc-student-card[^{]*\{[^}]*text-overflow: ellipsis/u);
  });
});

describe('S49 (D-296, CPT-10): the corner is as wide as the class’s longest total; the number keeps its size', () => {
  it('counts the digits of the longest total, at least two', () => {
    expect(cornerDigits([])).toBe(2);
    expect(cornerDigits([0, 3, 7])).toBe(2);
    expect(cornerDigits([5, 120, 99])).toBe(3);
    expect(cornerDigits([12345, 4])).toBe(5);
  });

  it('the grid carries the digits; the style sheet sizes the corner by them and never shrinks the number', () => {
    render(
      <I18nProvider locale="en">
        <StudentGrid count={1} label="Cards" corner digits={5}>
          <span />
        </StudentGrid>
      </I18nProvider>,
    );
    const grid = screen.getByRole('region', { name: 'Cards' });
    expect(grid.style.getPropertyValue('--cc-corner-digits')).toBe('5');
    const css = readFileSync('src/client/styles/app.css', 'utf8');
    expect(css).toContain('var(--cc-corner-digits, 2)');
    expect(css).not.toContain("cc-student-card__tag[data-digits");
  });
});

describe('card add-ons: achievements and groups', () => {
  const context: ClassroomContext = { id: 'ctx-1', classId: 'c-1', className: '3-A', subjectName: { en: 'English' }, timezone: 'Europe/Istanbul', modules: {} };
  const lesson = { id: 'lesson-1' } as never;
  let client: QueryClient;
  beforeEach(() => {
    vi.stubGlobal('fetch', () => new Promise(() => undefined));
    client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false, refetchInterval: false } } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    client.clear();
  });
  const wrapper = (locale: 'en' | 'tr') =>
    function Wrapper({ children }: { children: ReactNode }) {
      return (
        <QueryClientProvider client={client}>
          <I18nProvider locale={locale}>{children}</I18nProvider>
        </QueryClientProvider>
      );
    };

  it('counts this lesson’s achievements per student, in English and Turkish, and nothing for a student without one', () => {
    client.setQueryData(achievementsKey(context.id, 'lesson-1'), { enabled: true, badges: [], lessonAwards: [{ studentId: 'a' }, { studentId: 'a' }, { studentId: 'b' }] });
    const en = renderHook(() => achievementsCardAddon.useAddon(context, lesson, true), { wrapper: wrapper('en') }).result.current!;
    expect(en.cardProps('a', 'A').marks).toMatchObject([{ key: 'achievements', value: '2', label: '2 achievements this lesson' }]);
    expect(en.cardProps('b', 'B').marks).toMatchObject([{ value: '1', label: '1 achievement this lesson' }]);
    expect(en.cardProps('c', 'C').marks).toBeUndefined();
    const tr = renderHook(() => achievementsCardAddon.useAddon(context, lesson, true), { wrapper: wrapper('tr') }).result.current!;
    expect(tr.cardProps('a', 'A').marks).toMatchObject([{ label: 'Bu derste 2 başarı' }]);
  });

  it('gives nothing while the achievements module is off, switched off for the school, or nothing was given', () => {
    client.setQueryData(achievementsKey(context.id, 'lesson-1'), { enabled: true, badges: [], lessonAwards: [{ studentId: 'a' }] });
    expect(renderHook(() => achievementsCardAddon.useAddon(context, lesson, false), { wrapper: wrapper('en') }).result.current).toBeNull();
    client.setQueryData(achievementsKey(context.id, 'lesson-1'), { enabled: false, badges: [], lessonAwards: [{ studentId: 'a' }] });
    expect(renderHook(() => achievementsCardAddon.useAddon(context, lesson, true), { wrapper: wrapper('en') }).result.current).toBeNull();
    client.setQueryData(achievementsKey(context.id, 'lesson-1'), { enabled: true, badges: [], lessonAwards: [] });
    expect(renderHook(() => achievementsCardAddon.useAddon(context, lesson, true), { wrapper: wrapper('en') }).result.current).toBeNull();
  });

  const lessonWithGroups = (applied: boolean) => ({
    etag: null,
    data: {
      grouping: {
        applied,
        groups: [
          { icon: 'g5', members: [{ id: 'a' }, { id: 'b' }] },
          { icon: 'star', members: [{ id: 'c' }] },
        ],
      },
    },
  });

  it('shows the group number while groups are shown: the "Group N" icon’s number, else the group’s place', () => {
    client.setQueryData(lessonKey(context.id), lessonWithGroups(true));
    const en = renderHook(() => groupsCardAddon.useAddon(context, lesson, true), { wrapper: wrapper('en') }).result.current!;
    expect(en.cardProps('a', 'A').marks).toMatchObject([{ key: 'group', value: '5', label: 'In group 5' }]);
    expect(en.cardProps('c', 'C').marks).toMatchObject([{ value: '2', label: 'In group 2' }]);
    expect(en.cardProps('z', 'Z').marks).toBeUndefined();
    const tr = renderHook(() => groupsCardAddon.useAddon(context, lesson, true), { wrapper: wrapper('tr') }).result.current!;
    expect(tr.cardProps('a', 'A').marks).toMatchObject([{ label: '5. grupta' }]);
  });

  it('gives nothing while the grouping module is off or no groups are shown', () => {
    client.setQueryData(lessonKey(context.id), lessonWithGroups(true));
    expect(renderHook(() => groupsCardAddon.useAddon(context, lesson, false), { wrapper: wrapper('en') }).result.current).toBeNull();
    client.setQueryData(lessonKey(context.id), lessonWithGroups(false));
    expect(renderHook(() => groupsCardAddon.useAddon(context, lesson, true), { wrapper: wrapper('en') }).result.current).toBeNull();
  });
});

describe('"N more students below" (D-148, D-174)', () => {
  /** A scrolling box of 303 px at y 397 with three cards, the last one cut by `cut` px. */
  function box(cut: number, scrollHeight: number) {
    const scroller = document.createElement('div');
    scroller.style.overflowY = 'auto';
    const section = document.createElement('section');
    scroller.append(section);
    document.body.append(scroller);
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    Object.defineProperty(scroller, 'clientHeight', { value: 303 });
    Object.defineProperty(scroller, 'scrollHeight', { value: scrollHeight });
    scroller.getBoundingClientRect = () => rect(397.03, 700.47);
    for (const bottom of [520, 640.7, 700.47 + cut]) {
      const card = document.createElement('div');
      card.className = 'cc-student-card';
      card.getBoundingClientRect = () => rect(bottom - 59, bottom);
      section.append(card);
    }
    return { current: section };
  }
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('S27c review: counts a last row cut by 0.6 px (1440×787), whose box scrolls by a single pixel', () => {
    const ref = box(0.63, 304);
    const { result } = renderHook(() => useCardsBelow(ref, []));
    expect(result.current).toBe(1);
  });

  it('S58a: at the end of the scroll a last row cut by a part of a pixel is not "below"; before the end it is (1536×864 at 1.25)', () => {
    const ref = box(0.8, 324);
    const scroller = ref.current.parentElement!;
    const { result } = renderHook(() => useCardsBelow(ref, []));
    expect(result.current).toBe(1);
    const scrollTo = (top: number) =>
      act(() => {
        scroller.scrollTop = top;
        scroller.dispatchEvent(new Event('scroll'));
      });
    scrollTo(12);
    expect(result.current).toBe(1);
    scrollTo(20);
    expect(result.current).toBe(0);
    scrollTo(0);
    expect(result.current).toBe(1);
  });

  it('counts nothing when every card is whole', () => {
    const ref = box(0, 303);
    const { result } = renderHook(() => useCardsBelow(ref, []));
    expect(result.current).toBe(0);
  });
});
