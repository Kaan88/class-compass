/**
 * The theme review tool's screen list (S56a, D-323; THM-7) covers the Theming 2 brief's
 * screen-to-reference table (section 4.3.1): every theme has the board at the three levels, the
 * celebration, the stage close-up, the student phone at Balanced and Full, End lesson, the picker, the
 * empty state, the free rectangle and the hall board. Where a theme has no mockup of its own, the Deep Sea
 * substitute is compared on layout only; a theme's own reference is compared at the level it shows
 * (Arena's celebration shows Balanced). Pure data: no server, no browser. Fictional demo material only.
 */
import { describe, expect, it } from 'vitest';
import { SCREENS, THEMES, type ReviewKind, type ReviewLevel } from '../../e2e/review/screens.ts';

const has = (theme: string, kind: ReviewKind, level: ReviewLevel) => SCREENS.find((s) => s.theme === theme && s.kind === kind && s.level === level);

describe('the review screen list covers brief 4.3.1 (S56a review)', () => {
  it('every theme has every screen of the table', () => {
    const missing: string[] = [];
    for (const t of THEMES) {
      const want: Array<[ReviewKind, ReviewLevel]> = [
        ['board', 'calm'],
        ['board', 'balanced'],
        ['board', 'full'],
        ['celebration', t === 'arena' ? 'balanced' : 'full'],
        ['closeup', 'full'],
        ['phone', 'balanced'],
        ['phone', 'full'],
        ['endLesson', 'full'],
        ['picker', 'full'],
        ['emptyState', 'full'],
        ['freeRect', 'full'],
        ['hallBoard', 'full'],
      ];
      for (const [kind, level] of want) if (!has(t, kind, level)) missing.push(`${t} ${kind} ${level}`);
    }
    expect(missing).toEqual([]);
  });

  it('ids are unique and every row but the hall board names a mockup', () => {
    expect(new Set(SCREENS.map((s) => s.id)).size).toBe(SCREENS.length);
    for (const s of SCREENS) {
      if (s.kind === 'hallBoard') expect(s.compare, s.id).toBe('owner');
      else expect(s.refs.length, s.id).toBeGreaterThan(0);
    }
  });

  it('End lesson, the picker and the empty state use the Deep Sea substitute (layout only) for the round-3 themes', () => {
    for (const t of ['football', 'arena', 'popstage', 'strawberry-milk']) {
      for (const [kind, ref] of [
        ['endLesson', 'shots/deepsea-5-end-lesson.png'],
        ['picker', 'shots/deepsea-6-theme-picker.png'],
        ['emptyState', 'shots/deepsea-7-empty-state.png'],
      ] as const) {
        const s = has(t, kind, 'full')!;
        expect(s.refs, s.id).toEqual([ref]);
        expect(s.compare, s.id).toBe('layout');
      }
    }
  });

  it('a reference of a theme’s own is compared at the level it shows (Arena’s celebration is Balanced)', () => {
    const arena = has('arena', 'celebration', 'balanced')!;
    expect(arena.refs[0]).toBe('shots4/arena-celebration.png');
    expect(arena.compare).toBe('match');
    expect(has('arena', 'celebration', 'full')).toBeUndefined();
  });
});
