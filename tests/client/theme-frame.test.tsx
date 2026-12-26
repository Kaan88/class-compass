// @vitest-environment jsdom
/**
 * Engine-drawn frames of the picture themes (S56b, D-324, D-325; THM-7):
 * - every edge and trim preset draws from one outline (a candy stripe runs straight along a shaped edge); nothing outside the vocabulary gets through;
 * - `candyStripe` has its own pattern id per frame;
 * - frames start at Balanced, on the board's module boxes and on normal and wide dialogs only; trim and
 *   corner accent only where the theme names the box or the dialog size;
 * - the box owns the surface: for every row box of `BOX_CATALOGUE` the rule of frame.css reaches the
 *   module's root card in a framed box and never without the attribute;
 * - a v1 theme and Calm get no layer, no attribute and no floating dock.
 * The picture theme is a test patch over a built-in key (fictional URLs); fictional data only.
 */
import { readFileSync } from 'node:fs';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setDisplay } from '../../src/client/lib/display.ts';
import { BoardRows } from '../../src/client/modules/lessons/board/Board.tsx';
import type { ClassroomContext } from '../../src/client/modules/types.ts';
import { setReviewState, type ReviewPatch } from '../../src/client/themes/reviewState.ts';
import { Modal } from '../../src/client/ui/Dialog.tsx';
import { FrameOverlay } from '../../src/client/ui/Frame.tsx';
import { isFramedBox, OutlineLayers, shadowFilter } from '../../src/client/ui/OutlineFrame.tsx';
import { outlinePath } from '../../src/domain/themeOutline.ts';
import { BOX_CATALOGUE, BOX_KEYS, type BoxKey, type ClassroomLayout } from '../../src/shared/classroomLayout.ts';
import type { LessonState } from '../../src/shared/contracts/lessons.ts';
import { OUTLINE_EDGES, OUTLINE_TRIMS, ThemeOutlineSchema, type ThemeOutline } from '../../src/shared/themePackage/frame.ts';
import type { DecoLevel } from '../../src/shared/themePackage/slots.ts';

const OUTLINE: ThemeOutline = {
  radius: 19,
  edge: 'softWave',
  amp: 5,
  ampSmall: 2,
  border: { weight: 1, token: 'border', strongWeight: 3, strongToken: 'border-strong' },
  shadow: 'paper',
  shadowDialog: 'floating',
  trim: { preset: 'solid', token: 'accent', token2: 'surface', weight: 1.5, opacity: 0.55, offset: 6 },
  trimOn: ['routine', 'core.timer'],
  cornerAccent: { boxes: ['core.timer'], dialogs: ['wide'], side: 'left', size: 44, dx: 0, dy: 0 },
};
const ACCENT = '/assets/corner-T3st.webp';
const picture = (level: DecoLevel, extra: Partial<ReviewPatch> = {}) =>
  setReviewState({ on: true, level: null, patches: new Map([['animals', { level, outline: OUTLINE, pictures: { 'frame.cornerAccent': ACCENT }, ...extra }]]) });

beforeEach(() => {
  setDisplay({ theme: 'animals', simpleLook: false });
  // jsdom has no layout: every element is a 600×140 box.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 140));
});
afterEach(() => {
  cleanup();
  setReviewState({ on: false, level: null, patches: new Map() });
  setDisplay({ simpleLook: false });
  vi.restoreAllMocks();
});

const box = (boxKey: BoxKey) => render(<FrameOverlay surface="boardBoxes" boxKey={boxKey} />).container;

describe('OutlineLayers (D-324)', () => {
  it('draws every edge and trim preset; clip, border and trim come from the one outline', () => {
    for (const edge of OUTLINE_EDGES)
      for (const preset of OUTLINE_TRIMS) {
        const { container, unmount } = render(<OutlineLayers outline={{ ...OUTLINE, edge, trim: { ...OUTLINE.trim!, preset } }} trim />);
        const root = container.querySelector<HTMLElement>('.cc-outline')!;
        const name = `${edge}/${preset}`;
        expect(root.getAttribute('aria-hidden'), name).toBe('true');
        expect(root.style.getPropertyValue('--cc-outline-clip'), name).toMatch(/^path\("M[^"]+Z"\)$/u);
        // The same commands (motifs) in the clip, the border and the trim: only the coordinates move. A candy stripe alone
        // runs straight along a shaped edge, so it has the straight outline's commands (S57f, D-336).
        const commands = (d: string) => d.replace(/[^MLAZ]/gu, '');
        const clip = commands(root.style.getPropertyValue('--cc-outline-clip').slice(6, -2));
        const trimLine = preset === 'candyStripe' ? commands(outlinePath({ w: 600, h: 140, radius: OUTLINE.radius, edge: 'straight', amp: 0 })) : clip;
        expect(commands(container.querySelector('.cc-outline__border')!.getAttribute('d')!), name).toBe(clip);
        const trim = container.querySelector('.cc-outline__trim');
        if (preset === 'none') expect(trim, name).toBeNull();
        else {
          expect(commands(trim!.getAttribute('d')!), name).toBe(trimLine);
          expect(trim!.getAttribute('data-trim')).toBe(preset);
        }
        // Colours only as tokens.
        expect(container.innerHTML).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/iu);
        unmount();
      }
  });

  it('a candy stripe runs straight, at its offset, along every edge; every other trim keeps following the edge (S57f, D-336)', () => {
    const shape = { w: 600, h: 140, radius: OUTLINE.radius, amp: OUTLINE.amp };
    for (const edge of OUTLINE_EDGES)
      for (const preset of OUTLINE_TRIMS.filter((p) => p !== 'none')) {
        const { container, unmount } = render(<OutlineLayers outline={{ ...OUTLINE, edge, trim: { ...OUTLINE.trim!, preset } }} trim />);
        const d = (sel: string) => container.querySelector(sel)!.getAttribute('d');
        expect(d('.cc-outline__trim'), `${edge}/${preset}`).toBe(outlinePath({ ...shape, edge: preset === 'candyStripe' ? 'straight' : edge }, OUTLINE.trim!.offset));
        // The border and the surface keep the edge under either.
        expect(d('.cc-outline__border'), `${edge}/${preset}`).toBe(outlinePath({ ...shape, edge }));
        unmount();
      }
  });

  it('knows no other preset: the schema refuses it before anything is drawn', () => {
    expect(ThemeOutlineSchema.safeParse(OUTLINE).success).toBe(true);
    expect(ThemeOutlineSchema.safeParse({ ...OUTLINE, edge: 'torn' }).success).toBe(false);
    expect(ThemeOutlineSchema.safeParse({ ...OUTLINE, trim: { ...OUTLINE.trim, preset: 'garland' } }).success).toBe(false);
    expect(ThemeOutlineSchema.safeParse({ ...OUTLINE, trim: { ...OUTLINE.trim, token: 'red' } }).success).toBe(false);
  });

  it('gives every candyStripe frame its own pattern', () => {
    const outline: ThemeOutline = { ...OUTLINE, trim: { ...OUTLINE.trim!, preset: 'candyStripe' } };
    const { container } = render(
      <>
        <OutlineLayers outline={outline} trim />
        <OutlineLayers outline={outline} trim />
      </>,
    );
    const ids = [...container.querySelectorAll('pattern')].map((p) => p.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(id).toMatch(/^cc-stripe-[A-Za-z0-9_-]+$/u);
    expect([...container.querySelectorAll('.cc-outline__trim')].map((p) => p.getAttribute('stroke'))).toEqual(ids.map((id) => `url(#${id})`));
    const stripe = container.querySelector('pattern')!;
    expect(stripe.getAttribute('patternUnits')).toBe('userSpaceOnUse');
    expect(stripe.getAttribute('patternTransform')).toBe('rotate(45)');
    expect([...stripe.querySelectorAll('rect')].map((r) => r.getAttribute('fill'))).toEqual(['var(--cc-surface)', 'var(--cc-accent)']);
  });

  it('turns every layer of a shadow preset into a filter that follows the outline', () => {
    expect(shadowFilter('none')).toBe('none');
    expect(shadowFilter('paper')).toBe('drop-shadow(0 2px 0 var(--cc-shadow-color)) drop-shadow(0 6px 14px var(--cc-shadow-color))');
  });
});

describe('where a frame is drawn (THM-7)', () => {
  it('on a module box from Balanced; never at Calm, under Simple look or for a v1 theme', () => {
    picture('balanced');
    expect(box('routine').querySelector('.cc-outline')).not.toBeNull();
    cleanup();
    picture('calm');
    expect(box('routine').innerHTML).toBe('');
    cleanup();
    picture('full');
    act(() => setDisplay({ simpleLook: true }));
    expect(box('routine').innerHTML).toBe('');
    cleanup();
    act(() => setDisplay({ simpleLook: false }));
    // An outline without pictures is still a v1 theme (the interim rule, D-320).
    setReviewState({ on: true, level: null, patches: new Map([['animals', { level: 'full', outline: OUTLINE }]]) });
    expect(box('routine').querySelector('.cc-outline')).toBeNull();
  });

  it('student cards, the top bar, the dock and the students box stay plain', () => {
    picture('full');
    for (const surface of ['studentCards', 'topBar', 'dock', 'cards'] as const) expect(render(<FrameOverlay surface={surface} />).container.innerHTML, surface).toBe('');
    expect(box('core.students').innerHTML).toBe('');
    expect(box('core.dock').innerHTML).toBe('');
  });

  it('trim and corner accent only on the boxes and dialog sizes the theme names; the accent is mirrored on the left', () => {
    picture('full');
    const has = (c: HTMLElement, sel: string) => c.querySelector(sel) !== null;
    const timer = box('core.timer');
    expect([has(timer, '.cc-outline__trim'), has(timer, '.cc-outline__accent')]).toEqual([true, true]);
    const img = timer.querySelector<HTMLImageElement>('.cc-outline__accent')!;
    expect(img.getAttribute('src')).toBe(ACCENT);
    expect(img.getAttribute('alt')).toBe('');
    expect(img.dataset.side).toBe('left');
    expect(img.width).toBe(44);
    const routine = box('routine');
    expect([has(routine, '.cc-outline__trim'), has(routine, '.cc-outline__accent')]).toEqual([true, false]);
    const counters = box('counters');
    expect([has(counters, '.cc-outline__trim'), has(counters, '.cc-outline__accent')]).toEqual([false, false]);
    const dialog = (dialogSize: 'normal' | 'wide') => render(<FrameOverlay surface="dialogs" dialogSize={dialogSize} />).container;
    expect(has(dialog('normal'), '.cc-outline__accent')).toBe(false);
    const wide = dialog('wide');
    expect([has(wide, '.cc-outline__trim'), has(wide, '.cc-outline__accent')]).toEqual([false, true]);
    // The stronger border and the dialog shadow.
    const root = wide.querySelector<HTMLElement>('.cc-outline')!;
    expect(root.style.getPropertyValue('--cc-outline-weight')).toBe('3px');
    expect(root.style.getPropertyValue('--cc-outline-line')).toBe('var(--cc-border-strong)');
    expect(root.style.getPropertyValue('--cc-outline-shadow')).toBe('drop-shadow(0 14px 36px var(--cc-shadow-color))');
  });
});

describe('dialogs (D-325)', () => {
  const open = (size: 'normal' | 'wide' | 'full' | 'drawer') =>
    render(
      <Modal isOpen onOpenChange={() => undefined} title="Fictional dialog" size={size} testId="dlg">
        <p>Fictional text</p>
      </Modal>,
    );

  it('normal and wide dialogs are framed and their scrolling part is clipped to the same outline', () => {
    picture('balanced');
    for (const size of ['normal', 'wide'] as const) {
      open(size);
      const dlg = screen.getByTestId('dlg');
      expect(dlg.hasAttribute('data-cc-framed')).toBe(true);
      const layers = dlg.querySelector<HTMLElement>(':scope > .cc-outline')!;
      const scroll = dlg.querySelector<HTMLElement>(':scope > .cc-modal__scroll')!;
      expect(scroll.style.getPropertyValue('--cc-outline-clip')).toBe(layers.style.getPropertyValue('--cc-outline-clip'));
      expect(scroll.querySelector('[role="dialog"]')?.textContent).toContain('Fictional text');
      cleanup();
    }
  });

  it('full-screen views and the drawer are not framed, nor is any dialog of a v1 theme', () => {
    picture('full');
    for (const size of ['full', 'drawer'] as const) {
      open(size);
      expect(screen.getByTestId('dlg').hasAttribute('data-cc-framed')).toBe(false);
      expect(screen.getByTestId('dlg').querySelector('.cc-outline, .cc-modal__scroll')).toBeNull();
      cleanup();
    }
    setReviewState({ on: false, level: null, patches: new Map() });
    open('normal');
    expect(screen.getByTestId('dlg').hasAttribute('data-cc-framed')).toBe(false);
    expect(screen.getByTestId('dlg').querySelector('.cc-outline')).toBeNull();
    expect(screen.getByTestId('dlg').querySelector<HTMLElement>('.cc-modal__scroll')!.getAttribute('style')).toBeNull();
  });

  it('a theme change keeps an open dialog and what was typed in it', () => {
    render(
      <Modal isOpen onOpenChange={() => undefined} title="Fictional dialog" testId="dlg">
        <input aria-label="Note" />
      </Modal>,
    );
    const input = screen.getByLabelText<HTMLInputElement>('Note');
    input.value = 'half a sentence';
    act(() => picture('full'));
    expect(screen.getByTestId('dlg').hasAttribute('data-cc-framed')).toBe(true);
    expect(screen.getByLabelText('Note')).toBe(input);
  });
});

/** The boxes that can stand in a row of the board, except the student grid (plain cards, no frame). */
type RowBox = Exclude<BoxKey, 'core.students' | 'core.dock' | 'attendance'>;
/** The root card of every row box: the module's file and the start of the element's class list. */
const ROOT_CARDS: Record<RowBox, { file: string; className: string; inPanel?: boolean }> = {
  'core.timer': { file: 'lessons/LessonTimer.tsx', className: 'cc-card cc-stack cc-timer' },
  routine: { file: 'routines/RoutineClassroom.tsx', className: 'cc-card cc-routine' },
  focus: { file: 'lessons/TopicsClassroom.tsx', className: 'cc-focus' },
  counters: { file: 'counters/CounterPanel.tsx', className: 'cc-card cc-counter', inPanel: true },
  assistant: { file: 'assistant/AssistantPanel.tsx', className: 'cc-card cc-stack cc-assistant' },
  secret: { file: 'secret/SecretPanel.tsx', className: 'cc-card cc-stack cc-secret' },
  groups: { file: 'grouping/GroupsPanel.tsx', className: 'cc-card cc-stack cc-groups-panel' },
  homework: { file: 'homework/HomeworkPanel.tsx', className: 'cc-card cc-stack' },
  achievements: { file: 'achievements/AchievementsPanel.tsx', className: 'cc-card cc-stack' },
  lessonGoal: { file: 'lessonGoals/LessonGoalsPanel.tsx', className: 'cc-lesson-goal' },
  classPoints: { file: 'classPoints/GiveScreen.tsx', className: 'cc-card cc-stack cc-points-panel' },
  classPointsBoard: { file: 'classPoints/PointsBoard.tsx', className: 'cc-card cc-points-board' },
};

describe('the box owns the surface (D-325)', () => {
  const css = readFileSync('src/client/styles/themes/frame.css', 'utf8').replace(/\/\*[\s\S]*?\*\//gu, '');
  /** The selector of the rule that makes the module's root card transparent. */
  const rule = /([^{}]+)\{\s*background: none;\s*border-color: transparent;\s*box-shadow: none;\s*\}/u.exec(css)?.[1]?.trim() ?? '';

  it('covers every box that can stand in a row', () => {
    expect(Object.keys(ROOT_CARDS).sort()).toEqual(BOX_KEYS.filter((k) => BOX_CATALOGUE[k].row && isFramedBox(k)).sort());
    // Attendance is a dock control only; if it ever becomes a row box it belongs in the table above.
    expect(BOX_CATALOGUE.attendance.row).toBe(false);
  });

  it.each(Object.entries(ROOT_CARDS))('%s: its root card is transparent in a framed box and unchanged without', (key, { file, className, inPanel }) => {
    expect(rule).not.toBe('');
    // The table is what the module really draws.
    expect(readFileSync(`src/client/modules/${file}`, 'utf8')).toContain(`className="${className}"`);
    if (inPanel) expect(readFileSync(`src/client/modules/${file}`, 'utf8')).toContain('<div className="cc-counter-panel">');
    const card = `<section class="${className}"><div class="cc-card">inner</div></section>`;
    const host = document.createElement('div');
    host.innerHTML = `<div class="cc-lesson-box" data-box="${key}"><div class="cc-lesson-box__body">${inPanel ? `<div class="cc-counter-panel">${card}</div>` : card}</div></div>`;
    const lessonBox = host.firstElementChild!;
    const root = host.querySelector('section')!;
    expect(root.matches(rule), 'without the attribute').toBe(false);
    lessonBox.setAttribute('data-cc-framed', '');
    expect(root.matches(rule), 'in a framed box').toBe(true);
    // Only the root: a card inside the module keeps its own surface.
    expect(root.querySelector('.cc-card')!.matches(rule)).toBe(false);
  });

  it('never clips, filters or transforms a box or its content', () => {
    const forbidden = /(?:^|[\s;])(?:(?:clip-path|filter|transform|perspective|will-change|contain|backdrop-filter)\s*:|overflow(?:-[xy]|-inline|-block)?\s*:[^;]*\b(?:hidden|clip)\b)/u;
    // Only the layers and the scrolling part of a dialog: the last element of the selector is one of them.
    const allowed = /(?:^|[\s>])(?:\.cc-outline(?:__[a-z-]+)?(?:\[[^\]]+\])*|\.cc-modal__scroll)$/u;
    /** Every selector of a list (commas inside `:is(…)` do not split). */
    const each = (list: string) => list.split(/,(?![^()]*\))/u).map((s) => s.trim());
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].filter(([, , body]) => forbidden.test(body!));
    expect(rules.length, 'the scan finds the rules of the layers').toBeGreaterThan(3);
    for (const [, list] of rules) for (const selector of each(list!)) expect(selector).toMatch(allowed);
    // The scan itself: later parts of a list and overflow count.
    expect(each('.cc-outline__surface, [data-cc-framed] > :is(.a, .b)')).toEqual(['.cc-outline__surface', '[data-cc-framed] > :is(.a, .b)']);
    for (const bad of ['overflow: hidden', 'overflow-x: clip', 'overflow: auto hidden', 'filter: none']) expect(forbidden.test(` ${bad};`), bad).toBe(true);
    for (const fine of ['overflow: visible', 'overflow: auto', 'container-type: normal']) expect(forbidden.test(` ${fine};`), fine).toBe(false);
    for (const box of ['[data-cc-framed]', '.cc-lesson-box[data-cc-framed] > .cc-lesson-box__body', '.cc-outline ~ .cc-card']) expect(box).not.toMatch(allowed);
  });
});

describe('the board (D-325)', () => {
  const context: ClassroomContext = { id: 'ctx-frame-1', classId: 'cls-1', className: '3-A', subjectName: { en: 'English' }, timezone: 'Europe/Istanbul', modules: {} };
  const lesson = {
    id: 'lesson-frame-1',
    contextId: context.id,
    status: 'active',
    routine: { templateId: null, name: { en: 'Default routine' }, stages: [] },
    stageIndex: 0,
    timer: { durationMs: 300_000, startedAt: null, remainingMs: 300_000, running: false },
    topics: [],
    display: { assistantVisible: null },
    endSteps: [],
  } as unknown as LessonState;
  const layout: ClassroomLayout = {
    version: 1,
    rows: [
      { h: 3, boxes: [{ key: 'core.timer', w: 6 }, { key: 'focus', w: 6 }] },
      { h: 1, boxes: [{ key: 'core.dock', w: 12 }] },
    ],
    dock: [],
  };
  const editing = { frame: () => null, rowSplitter: () => null, dock: null, guide: null, toolbar: null };
  const board = (edit = false) => {
    const qc = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <BoardRows layout={layout} context={context} lesson={lesson} onEnd={() => undefined} editing={edit ? editing : undefined} />
      </QueryClientProvider>,
    );
    return {
      framed: [...document.querySelectorAll<HTMLElement>('.cc-lesson-box[data-cc-framed]')].map((b) => b.dataset.box),
      layers: document.querySelectorAll('.cc-outline').length,
      float: document.querySelector('[data-dock-row]')!.hasAttribute('data-dock-float'),
    };
  };

  it('marks the module boxes and floats the dock from Balanced; Calm, a v1 theme and the layout editor stay as they are', () => {
    picture('balanced');
    expect(board()).toEqual({ framed: ['core.timer', 'focus'], layers: 2, float: true });
    cleanup();
    expect(board(true)).toEqual({ framed: [], layers: 0, float: false });
    cleanup();
    picture('calm');
    expect(board()).toEqual({ framed: [], layers: 0, float: false });
    cleanup();
    setReviewState({ on: false, level: null, patches: new Map() });
    expect(board()).toEqual({ framed: [], layers: 0, float: false });
  });

  it('puts the layers beside the content, never around it', () => {
    picture('full');
    board();
    for (const b of document.querySelectorAll<HTMLElement>('.cc-lesson-box[data-cc-framed]')) {
      expect([...b.children].map((c) => c.classList[0])).toEqual(['cc-lesson-box__body', 'cc-outline']);
      // The box itself carries only its width.
      expect(b.getAttribute('style')).toMatch(/^--cc-box-w: \d+;$/u);
      expect(b.firstElementChild!.getAttribute('style')).toBeNull();
    }
  });
});
