// @vitest-environment jsdom
/**
 * Class Points feedback round 1 (S45, D-234, D-235) on the classroom device. Fictional data only.
 * - item 1: a child's character can be changed from the give screen's "Choose children" list;
 * - item 3: the list shows each child's total (from 0 up, never a minus count: D-220);
 * - item 2 and 4: the box the class reads has no Give button, shows the last change in words for a screen
 *   reader whatever form is drawn, marks a minus with an icon and a dashed pill, and picks the fullest form
 *   that fits.
 */
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClassPointsLessonState, PointChange, PointRule } from '../../src/shared/contracts/classPoints.ts';
import { en, tr } from '../messages.ts';
import type { ClassroomContext } from '../../src/client/modules/types.ts';

const enqueue = vi.fn<(type: string, payload: unknown, meta: unknown) => string>(() => 'op-fictional-1');
vi.mock('../../src/client/lib/outbox-client.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/client/lib/outbox-client.ts')>();
  return { ...actual, getOutbox: () => ({ enqueue, getStatus: () => ({ pending: 0, rejected: [], online: true, retryAt: null }), subscribe: () => () => {}, onSuccess: () => () => {}, onResult: () => () => {} }) };
});
vi.mock('../../src/client/themes/index.tsx', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../src/client/themes/index.tsx')>()), playEvent: vi.fn() }));
const characterOptions = vi.fn<(input: unknown) => Promise<unknown>>();
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/client/lib/api.ts')>();
  const call = (ep: { path: string }, input: unknown) => (ep.path.includes('/class-points/characters/students/') ? characterOptions(input) : (actual.call as (e: unknown, i: unknown) => unknown)(ep, input));
  return { ...actual, call };
});

const { queryClient } = await import('../../src/client/lib/queryClient.ts');
const { lessonKey, rosterKey } = await import('../../src/client/modules/lessons/lessonClient.ts');
const { classPointsCardAddon } = await import('../../src/client/modules/classPoints/cardAddon.tsx');
const { classPointsKey, forgetChanges, namesOrCount, visibleChanges } = await import('../../src/client/modules/classPoints/classPointsClient.ts');
const { ClassPointsSlot } = await import('../../src/client/modules/classPoints/GiveScreen.tsx');
const { BOARD_FORMS, firstFitting, PointsBoard } = await import('../../src/client/modules/classPoints/PointsBoard.tsx');
const { classPointsBoardSlot, classPointsDashboardSlot } = await import('../../src/client/modules/classPoints/manifest.tsx');

const CTX = 'context-fictional-1';
const LESSON = 'lesson-fictional-1';
const context = { id: CTX, modules: { classPoints: true } } as unknown as ClassroomContext;
const lesson = { id: LESSON, contextId: CTX } as never;
const plus: PointRule = { id: 'rule-plus', label: { en: 'Speak English' }, icon: 'star', value: 10, archived: false };
const student = (id: string, fullName: string) => ({ id, fullName, initials: fullName.slice(0, 2), avatarHue: 10, daily: null, exception: null, effective: 'present' as const });
const STUDENTS = [student('s1', 'Ada Example'), student('s2', 'Ben Example'), student('s3', 'Cem Example')];
const stateOf = (over: Partial<ClassPointsLessonState> = {}): ClassPointsLessonState => ({ totals: {}, recent: [], lastPlus: null, steps: [], reachedIds: {}, reached: [], ...over });

function seed(state: ClassPointsLessonState | null) {
  queryClient.setQueryData(classPointsKey(CTX, LESSON), { enabled: true, pointRules: [plus], gives: [] });
  queryClient.setQueryData(rosterKey(CTX, LESSON), { localDate: '2026-12-01', attendanceEnabled: false, students: STUDENTS });
  queryClient.setQueryData(lessonKey(CTX), { etag: null, data: { grouping: null, classPoints: state } });
}
const wrap = (node: React.ReactNode) => render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>);

beforeEach(() => {
  enqueue.mockClear();
  characterOptions.mockReset();
  forgetChanges();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity, refetchInterval: false, refetchOnMount: false } });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
});

describe('S45 item 3: the give screen shows each child’s total', () => {
  it('a total from the lesson state beside every name, 0 for a child with none, and nothing negative', async () => {
    seed(stateOf({ totals: { s1: 48, s3: 7 } }));
    wrap(<ClassPointsSlot context={context} lesson={lesson} presentation="dock" />);
    const totals = await screen.findAllByTestId('points-child-total');
    expect(totals.map((el) => el.querySelector('span[aria-hidden="true"]')!.textContent)).toEqual(['48', '0', '7']);
    // In words for a screen reader, as on the board card.
    expect(totals[0]!.textContent).toContain(en['classPoints.cardTotalLabel'].replace('{count}', '48'));
    expect(screen.getByTestId('points-screen').textContent).not.toMatch(/[-−]\d/u);
  });

  it('without the lesson state (the module just switched on, no answer yet) the list still works, without totals', async () => {
    seed(null);
    wrap(<ClassPointsSlot context={context} lesson={lesson} presentation="dock" />);
    expect(await screen.findAllByTestId('points-student')).toHaveLength(3);
    expect(screen.queryAllByTestId('points-child-total')).toHaveLength(0);
    expect(screen.queryAllByTestId('points-child-character')).toHaveLength(0);
  });
});

describe('S45 item 1: change a child’s character from the give screen', () => {
  it('each child has a named button; it opens the chooser for that child in place, and choosing sends the board’s own command', async () => {
    seed(stateOf({ totals: { s1: 48 }, characterPictures: { s1: 'picture-old' } }));
    characterOptions.mockResolvedValue({ options: [{ id: 'picture-old', name: { en: 'Fox' } }, { id: 'picture-new', name: { en: 'Owl' } }], current: { id: 'picture-old', name: { en: 'Fox' } } });
    wrap(<ClassPointsSlot context={context} lesson={lesson} presentation="dock" />);
    const buttons = await screen.findAllByTestId('points-child-character');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(STUDENTS.map((s) => en['classPoints.character.changeFor'].replace('{name}', s.fullName)));
    // The child's chosen character is the picture beside the name (the avatar otherwise).
    const rows = screen.getAllByTestId('points-child');
    expect(rows[0]!.querySelector('img')?.getAttribute('src')).toContain('picture-old');
    expect(rows[1]!.querySelector('img')).toBeNull();
    // A tick made before opening the chooser is still there afterwards.
    fireEvent.click(screen.getAllByTestId('points-student')[1]!);
    fireEvent.click(buttons[0]!);
    expect((await screen.findByTestId('points-choosing-name')).textContent).toBe('Ada Example');
    expect(characterOptions).toHaveBeenCalledWith({ contextId: CTX, lessonId: LESSON, studentId: 's1' });
    expect(screen.queryByTestId('points-screen')).toBeNull(); // in place: no second dialog over the give screen
    fireEvent.click(await screen.findByRole('button', { name: /Owl/u }));
    fireEvent.click(screen.getByRole('button', { name: en['classPoints.character.keep'] }));
    await vi.waitFor(() => expect(enqueue).toHaveBeenCalled());
    expect(enqueue.mock.calls[0]![0]).toBe('classPoints.chooseCharacter');
    expect(enqueue.mock.calls[0]![1]).toEqual({ contextId: CTX, lessonId: LESSON, studentId: 's1', pictureId: 'picture-new' });
    expect(enqueue.mock.calls[0]![2]).toEqual({ contextId: CTX, lessonId: LESSON });
  });

  it('"Not now" goes back to the list with the ticks as they were', async () => {
    seed(stateOf());
    characterOptions.mockResolvedValue({ options: [], current: null });
    wrap(<ClassPointsSlot context={context} lesson={lesson} presentation="dock" />);
    fireEvent.click((await screen.findAllByTestId('points-student'))[2]!);
    fireEvent.click(screen.getAllByTestId('points-child-character')[1]!);
    expect((await screen.findByTestId('points-choosing-name')).textContent).toBe('Ben Example');
    expect(await screen.findByText(en['classPoints.character.emptyChoice'])).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: en['classPoints.character.later'] }));
    const boxes = (await screen.findAllByTestId('points-student')) as HTMLInputElement[];
    expect(boxes.map((b) => b.checked)).toEqual([false, false, true]);
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe('S45 items 2 and 4: the box the class reads', () => {
  const change = (over: Partial<PointChange>): PointChange => ({ batchId: 'batch-1', label: { en: 'Speak English' }, icon: 'star', value: 10, studentIds: ['s1', 's2'], ageMs: 0, ...over });

  it('two slots: the give button (a dock button) and the box (never a button, named for the layout editor)', () => {
    expect(classPointsDashboardSlot.key).toBe('classPoints');
    expect(classPointsDashboardSlot.dock?.label).toBe('classPoints.give');
    expect(classPointsBoardSlot.key).toBe('classPointsBoard');
    expect(classPointsBoardSlot.dock).toBeUndefined();
    expect(classPointsBoardSlot.boxLabel).toBe('classPoints.boxName');
  });

  it('no Give button in the box; the calm line while nothing was given; nothing drawn while parked in the dock', () => {
    seed(stateOf());
    const { container, unmount } = wrap(<PointsBoard context={context} lesson={lesson} presentation="box" />);
    const box = screen.getByTestId('points-strip');
    expect(box.querySelector('button')).toBeNull();
    expect(screen.getByTestId('points-strip-last').textContent).toBe(en['classPoints.stripNone']);
    expect(container.textContent).toContain(en['classPoints.name']);
    unmount();
    const parked = wrap(<PointsBoard context={context} lesson={lesson} presentation="dock" />);
    expect(parked.container.innerHTML).toBe('');
  });

  it('the last plus: the value, the rule and the names, and the whole line in words for a screen reader', () => {
    const last = change({});
    seed(stateOf({ lastPlus: last }));
    wrap(<PointsBoard context={context} lesson={lesson} presentation="box" />);
    expect(screen.getByTestId('points-strip-last').textContent).toBe('Ada Example, Ben Example: +10 Speak English');
    const line = screen.getByTestId('points-board-line');
    expect(line.getAttribute('data-sign')).toBe('plus');
    expect(line.getAttribute('aria-hidden')).toBe('true'); // said once, by the status line
    expect(line.textContent).toContain('10');
    expect(line.textContent).toContain('Speak English');
    expect(screen.getByTestId('points-board-who').textContent).toBe('Ada Example, Ben Example');
  });

  it('D-220 kept: a minus shows only while its 30 seconds run, marked by an icon and the sign in words, then the last plus (or nothing) is back', () => {
    const minus = change({ batchId: 'batch-minus', label: { en: 'Did not listen' }, icon: 'bell', value: -1, studentIds: ['s3'] });
    const state = stateOf({ recent: [minus], lastPlus: change({}) });
    seed(state);
    const now = Date.now();
    visibleChanges(state.recent, now, now); // the answer arrived just now
    const first = wrap(<PointsBoard context={context} lesson={lesson} presentation="box" />);
    expect(screen.getByTestId('points-strip-last').textContent).toBe('Cem Example: −1 Did not listen');
    const line = screen.getByTestId('points-board-line');
    expect(line.getAttribute('data-sign')).toBe('minus');
    expect(line.querySelector('.cc-points-board__value svg')).not.toBeNull(); // the sign is a shape, not a colour
    first.unmount();
    // The same state seen 31 seconds after its answer: the minus is gone, the plus is what the class reads.
    forgetChanges();
    visibleChanges(state.recent, now, now - 31_000);
    wrap(<PointsBoard context={context} lesson={lesson} presentation="box" />);
    expect(screen.getByTestId('points-strip-last').textContent).toBe('Ada Example, Ben Example: +10 Speak English');
    expect(screen.getByTestId('points-strip').textContent).not.toContain('Did not listen');
  });

  it('more than three children are counted, not named', () => {
    seed(stateOf({ lastPlus: change({ studentIds: ['s1', 's2', 's3', 's4'] }) }));
    wrap(<PointsBoard context={context} lesson={lesson} presentation="box" />);
    expect(screen.getByTestId('points-strip-last').textContent).toBe(`${en['classPoints.children_other'].replace('{count}', '4')}: +10 Speak English`);
  });

  it('the fit takes the fullest form that fits and ends at the value alone (never a cut word, never a scroll bar)', () => {
    expect(BOARD_FORMS).toEqual(['names', 'count', 'rule', 'value']);
    expect(firstFitting(BOARD_FORMS, () => true)).toBe('names');
    expect(firstFitting(BOARD_FORMS, (f) => f !== 'names')).toBe('count');
    expect(firstFitting(BOARD_FORMS, (f) => f === 'rule' || f === 'value')).toBe('rule');
    expect(firstFitting(BOARD_FORMS, () => false)).toBe('value');
  });
});

it.each([['en', en], ['tr', tr]] as const)('FR3: the "no rules yet" line sends the teacher to a Class setup tab that exists, by its own name (%s)', (_locale, messages) => {
  expect(messages['classPoints.noRules']).toContain(messages['teacher.setup']);
  expect(messages['classPoints.noRules']).toContain(messages['teacher.setupTab.progress']);
  expect(messages['classPoints.noRules']).toContain(messages['classPoints.rules.title']);
});

describe('review: the card mark is positive only, and the shared names line leaves out a child who left', () => {
  it('namesOrCount says up to three names without a stray comma for a child who left, else a count', () => {
    const names: Record<string, string> = { a: 'Ada Example', b: '', c: 'Cem Example', d: 'Dara Example' };
    const nameOf = (id: string) => names[id] ?? '';
    expect(namesOrCount(['a', 'b', 'c'], nameOf, (n) => `${n} children`)).toBe('Ada Example, Cem Example');
    expect(namesOrCount(['a', 'b', 'c', 'd'], nameOf, (n) => `${n} children`)).toBe('4 children');
  });

  it('CPT-10 (S46, D-242): the total is a corner tag (nothing at 0), the change a line over the counter row, neither a mark; the corner is kept while Class Points is on', () => {
    const propsFor = (state: ClassPointsLessonState, studentId: string) => {
      seed(state);
      visibleChanges(state.recent, Date.now(), Date.now());
      const { result, unmount } = renderHook(() => classPointsCardAddon.useAddon(context, lesson, true), { wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider> });
      const out = { reservesCorner: result.current!.reservesCorner, props: result.current!.cardProps(studentId, '') };
      unmount();
      return out;
    };
    const minus: PointChange = { batchId: 'batch-minus', label: { en: 'Did not listen' }, icon: 'bell', value: -1, studentIds: ['s1'], ageMs: 0 };
    const zero = propsFor(stateOf({ totals: { s2: 3 } }), 's1');
    expect(zero.reservesCorner).toBe(true);
    expect(zero.props.cornerTag).toBeNull();
    expect(zero.props.justGot).toBeNull();
    expect(zero.props.marks).toBeUndefined();
    const three = propsFor(stateOf({ totals: { s2: 3 } }), 's2');
    expect(three.props.cornerTag).toEqual({ value: 3, label: en['classPoints.cardTotalLabel'].replace('{count}', '3') });
    const line = propsFor(stateOf({ recent: [minus] }), 's1').props.justGot!;
    expect(line).toMatchObject({ key: 'batch-minus', sign: 'minus', value: '−1', words: 'Did not listen', label: '−1 Did not listen', fade: false });
    expect(line.endsAt).toBeGreaterThan(Date.now() + 29_000);
    // A newer give replaces the line (`recent` is newest first).
    const newer: PointChange = { batchId: 'batch-plus', label: { en: 'Speak English' }, icon: 'star', value: 2, studentIds: ['s1'], ageMs: 0 };
    expect(propsFor(stateOf({ recent: [newer, minus] }), 's1').props.justGot).toMatchObject({ key: 'batch-plus', sign: 'plus', value: '+2' });
  });
});
