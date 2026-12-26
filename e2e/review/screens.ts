/**
 * The theme review tool's screen list (S56a, D-323): the Theming 2 brief's screen-to-reference table
 * (section 4.3.1), one row per theme and screen, each with the mockup (relative to `CC_MOCKUP_DIR`), the
 * level the board is shown at, the counter value of that mockup and the viewport. `e2e/review/review.spec.ts`
 * shoots each row and writes a "mockup | actual" sheet. Rows whose screen kind is not built yet name the
 * stage that brings it (`needs`), and are listed but not shot.
 *
 * Mockup paths, the theme keys and the fixtures are fictional demo material only (class 3-A of the demo
 * seed, 19 fictional students).
 */
export type ReviewLevel = 'calm' | 'balanced' | 'full';
export type ReviewKind = 'board' | 'closeup' | 'celebration' | 'freeRect' | 'phone' | 'endLesson' | 'emptyState' | 'picker' | 'hallBoard';

export interface ReviewScreen {
  /** Unique id: the sheet's file name and the test title. */
  id: string;
  /** The theme key the screen shows (a built-in key, hidden skeletons included, S56g). */
  theme: string;
  kind: ReviewKind;
  level: ReviewLevel;
  /** Mockups relative to the mockup root (the first one is the sheet's left side), or [] (no mockup). */
  refs: readonly string[];
  /** "match" (same level) or "layout" (the Deep Sea substitute: layout and level behaviour only). */
  compare: 'match' | 'layout' | 'owner';
  /** The class counter's value in the mockup (out of 10). */
  counter: number;
  viewport: { width: number; height: number; scale: number };
  /** The stage whose engine draws this screen kind, while it is not built yet. */
  needs?: string;
}

export const BOARD = { width: 1536, height: 703, scale: 1.25 } as const;
export const CLOSEUP = { width: 1536, height: 703, scale: 2 } as const;
export const PHONE = { width: 390, height: 844, scale: 2 } as const;

export const THEMES = ['explorer', 'deepsea', 'football', 'arena', 'popstage', 'strawberry-milk'] as const;
/**
 * Screen kinds the tool cannot shoot yet, with the stage that brings them: the hall board has no mockup (each
 * theme's first render is the owner's, S57).
 */
const NEEDS: Partial<Record<ReviewKind, string>> = { hallBoard: 'S57 (owner sign-off)' };
/** Kinds the spec shoots today. */
export const SHOT_KINDS: ReadonlySet<ReviewKind> = new Set(['board', 'closeup', 'phone', 'celebration', 'freeRect', 'endLesson', 'emptyState', 'picker']);

const row = (theme: string, kind: ReviewKind, level: ReviewLevel, refs: readonly string[], compare: ReviewScreen['compare'], counter: number, suffix = ''): ReviewScreen => ({
  id: `${theme}-${kind}-${level}${suffix}`,
  theme,
  kind,
  level,
  refs,
  compare,
  counter,
  viewport: kind === 'phone' ? PHONE : kind === 'closeup' ? CLOSEUP : BOARD,
  ...(NEEDS[kind] ? { needs: NEEDS[kind] } : {}),
});

const DS = (screen: string) => `shots4/deepsea-${screen}.png`;
/** The older Deep Sea screens (layout only): the substitute for End lesson, the picker and the empty state. */
const DS_OLD = { endLesson: 'shots/deepsea-5-end-lesson.png', picker: 'shots/deepsea-6-theme-picker.png', emptyState: 'shots/deepsea-7-empty-state.png' } as const;
/** End lesson, the picker and the empty state on the Deep Sea substitute (brief 4.3.1, "DS"). */
const dsScreens = (theme: string) => (['endLesson', 'picker', 'emptyState'] as const).map((k) => row(theme, k, 'full', [DS_OLD[k]], 'layout', 4));

/** Brief 4.3.1, theme by theme. Every built-in is Full (choice 5); the other levels are the review override. */
export const SCREENS: readonly ReviewScreen[] = [
  // Explorer
  row('explorer', 'board', 'full', ['shots3/explorer-pictures-classroom-full.png'], 'match', 4),
  row('explorer', 'board', 'calm', ['shots2/explorer-pictures-calm.png'], 'match', 0),
  row('explorer', 'board', 'balanced', ['shots2/explorer-pictures-balanced.png'], 'match', 0),
  row('explorer', 'celebration', 'full', ['shots4/explorer-pictures-celebration.png'], 'match', 4),
  row('explorer', 'closeup', 'full', ['shots3/explorer-pictures-stage-closeup.png'], 'match', 4),
  row('explorer', 'phone', 'balanced', [DS('student-phone-balanced')], 'layout', 0),
  row('explorer', 'phone', 'full', [DS('student-phone-full')], 'layout', 0),
  row('explorer', 'endLesson', 'full', ['shots/explorer-pictures-5-end-lesson.png'], 'layout', 4),
  row('explorer', 'picker', 'full', ['shots/explorer-pictures-6-theme-picker.png'], 'layout', 4),
  row('explorer', 'emptyState', 'full', ['shots/explorer-pictures-7-empty-state.png'], 'layout', 4),
  // Deep Sea
  row('deepsea', 'board', 'full', ['shots4/deepsea-classroom-full.png'], 'match', 4),
  row('deepsea', 'board', 'calm', [DS('level-calm')], 'match', 4),
  row('deepsea', 'board', 'balanced', [DS('level-balanced')], 'match', 4),
  row('deepsea', 'celebration', 'full', [DS('celebration')], 'match', 4),
  row('deepsea', 'closeup', 'full', ['shots3/deepsea-stage-closeup.png'], 'match', 4),
  row('deepsea', 'phone', 'balanced', [DS('student-phone-balanced')], 'match', 0),
  row('deepsea', 'phone', 'full', [DS('student-phone-full')], 'match', 0),
  ...dsScreens('deepsea'),
  // Football (Full is its own level; Balanced the override)
  row('football', 'board', 'full', ['shots4/football-classroom-full.png', 'football2/_board-preview.png'], 'match', 4),
  row('football', 'board', 'balanced', ['shots3/football-classroom-balanced.png'], 'match', 4),
  row('football', 'board', 'calm', [DS('level-calm')], 'layout', 4),
  row('football', 'celebration', 'full', [DS('celebration')], 'layout', 4),
  row('football', 'closeup', 'full', ['shots3/football-stage-closeup.png'], 'layout', 4),
  row('football', 'phone', 'balanced', ['shots3/football-student-phone.png', DS('student-phone-balanced')], 'layout', 0),
  row('football', 'phone', 'full', ['shots3/football-student-phone.png', DS('student-phone-full')], 'layout', 0),
  ...dsScreens('football'),
  // Arena
  row('arena', 'board', 'full', ['shots4/arena-classroom-full.png', 'arena2/_board-preview.png'], 'match', 4),
  row('arena', 'board', 'balanced', ['shots3/arena-classroom-balanced.png'], 'match', 4),
  row('arena', 'board', 'calm', [DS('level-calm')], 'layout', 4),
  // Arena's own celebration reference shows Balanced (brief 4.3): compared at the same level.
  row('arena', 'celebration', 'balanced', ['shots4/arena-celebration.png'], 'match', 4),
  row('arena', 'closeup', 'full', ['shots3/arena-stage-closeup.png'], 'layout', 4),
  row('arena', 'phone', 'balanced', ['shots3/arena-student-phone.png', DS('student-phone-balanced')], 'layout', 0),
  row('arena', 'phone', 'full', ['shots3/arena-student-phone.png', DS('student-phone-full')], 'layout', 0),
  ...dsScreens('arena'),
  // Pop stage
  row('popstage', 'board', 'full', ['shots4/popstage-classroom-full.png', 'popstage2/_board-preview.png'], 'match', 4),
  row('popstage', 'board', 'balanced', ['shots3/popstage-classroom-balanced.png'], 'match', 4),
  row('popstage', 'board', 'calm', [DS('level-calm')], 'layout', 4),
  row('popstage', 'celebration', 'full', [DS('celebration')], 'layout', 4),
  row('popstage', 'closeup', 'full', ['shots3/popstage-stage-closeup.png'], 'layout', 4),
  row('popstage', 'phone', 'balanced', ['shots4/popstage-student-phone-balanced.png', 'popstage2/_student-strip.png'], 'match', 0),
  row('popstage', 'phone', 'full', ['shots4/popstage-student-phone-full.png', 'popstage2/_student-strip.png'], 'match', 0),
  ...dsScreens('popstage'),
  // Strawberry Milk
  row('strawberry-milk', 'board', 'full', ['strawberry/_board-preview.png', DS('classroom-full')], 'layout', 4),
  row('strawberry-milk', 'board', 'balanced', [DS('level-balanced'), 'strawberry/_board-preview.png'], 'layout', 4),
  row('strawberry-milk', 'board', 'calm', [DS('level-calm')], 'layout', 4),
  row('strawberry-milk', 'celebration', 'full', [DS('celebration')], 'layout', 4),
  row('strawberry-milk', 'closeup', 'full', ['strawberry/_card-options.png'], 'layout', 4),
  row('strawberry-milk', 'phone', 'balanced', [DS('student-phone-balanced')], 'layout', 0),
  row('strawberry-milk', 'phone', 'full', [DS('student-phone-full')], 'layout', 0),
  ...dsScreens('strawberry-milk'),
  // Every theme: the free-rectangle celebration and the hall board (no mockup: the owner signs it off).
  ...THEMES.map((t) => row(t, 'freeRect', 'full', ['shots4/arena-celebration-students-hidden.png'], 'layout', 4)),
  ...THEMES.map((t) => row(t, 'hallBoard', 'full', [], 'owner', 0)),
];

/**
 * The mockups whose clock the review server runs at (playwright.review.config.ts: 03:49 in Istanbul on
 * 2026-12-03). Only the round 4 shots (`shots4/`) were taken at that moment; every other reference shows
 * another clock (`shots3/` 03:48, the Explorer `shots2/` boards 03:07, the older shots their own moments).
 */
export const CLOCK_REFS = 'shots4/';
/** Screen kinds that show the classroom top bar's clock and date. */
const CLOCK_KINDS: ReadonlySet<ReviewKind> = new Set(['board', 'closeup', 'celebration', 'freeRect', 'endLesson', 'emptyState']);
/** Content the spike's database held and its seed never recorded, per screen kind that shows it. */
const CONTENT_DIFFERENCES: Partial<Record<ReviewKind, string>> = {
  board: "star totals and counts on the cards, the quote of the day (the spike's database and seed were not kept)",
  closeup: "star totals and counts on the cards (the spike's database and seed were not kept)",
  celebration: "star totals and counts on the cards, the quote of the day (the spike's database and seed were not kept)",
  freeRect: 'the quote of the day',
};

/**
 * What a sheet's actual side cannot show the same as its mockup `ref` (the sheet's left side), written
 * into the sheet's second caption line so nobody reads it as a layout difference (S56a review, D-323).
 */
export function knownDifferences(s: ReviewScreen, ref: string | undefined): string[] {
  const out: string[] = [];
  const content = CONTENT_DIFFERENCES[s.kind];
  if (content) out.push(content);
  if (ref && CLOCK_KINDS.has(s.kind) && !ref.startsWith(CLOCK_REFS)) out.push("the clock and the date (this mockup was shot at another moment; the tool runs at the round 4 shots' 03:49)");
  return out;
}

/** The smoke test of the tool itself (S56a): a fixture Deep Sea board at Calm against its mockup. */
export const SMOKE = SCREENS.find((s) => s.id === 'deepsea-board-calm')!;
