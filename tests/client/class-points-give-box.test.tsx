// @vitest-environment jsdom
/**
 * Fable review 2026-12-01 (D-239, rule 7 and D-220): the give screen placed as a BOX of the classroom board
 * (S45, D-234) stays on the classroom display for the whole lesson, so its "Given this lesson" list must
 * not become a standing history of minus points: a minus is named there only while its 30 seconds run;
 * after that the line says only that something was saved (Undo stays) and goes when Undo is over. Behind
 * the dock button (the screen the teacher opens to give) the list is as before. Fictional data only.
 */
import 'fake-indexeddb/auto';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClassPointsLessonState, PointChange, PointGive, PointRule } from '../../src/shared/contracts/classPoints.ts';
import { en } from '../messages.ts';
import type { ClassroomContext } from '../../src/client/modules/types.ts';

vi.mock('../../src/client/lib/outbox-client.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/client/lib/outbox-client.ts')>();
  return { ...actual, getOutbox: () => ({ enqueue: () => 'op-fictional-1', getStatus: () => ({ pending: 0, rejected: [], online: true, retryAt: null }), subscribe: () => () => {}, onSuccess: () => () => {}, onResult: () => () => {} }) };
});

const { queryClient } = await import('../../src/client/lib/queryClient.ts');
const { lessonKey, rosterKey } = await import('../../src/client/modules/lessons/lessonClient.ts');
const { classPointsKey, forgetChanges, visibleChanges } = await import('../../src/client/modules/classPoints/classPointsClient.ts');
const { ClassPointsSlot } = await import('../../src/client/modules/classPoints/GiveScreen.tsx');

const CTX = 'context-fictional-1';
const LESSON = 'lesson-fictional-1';
const context = { id: CTX, modules: { classPoints: true } } as unknown as ClassroomContext;
const lesson = { id: LESSON, contextId: CTX } as never;
const plusRule: PointRule = { id: 'rule-plus', label: { en: 'Speak English' }, icon: 'star', value: 2, archived: false };
const minusRule: PointRule = { id: 'rule-minus', label: { en: 'Did not listen' }, icon: 'bell', value: -1, archived: false };
const student = (id: string, fullName: string) => ({ id, fullName, initials: fullName.slice(0, 2), avatarHue: 10, daily: null, exception: null, effective: 'present' as const });
const STUDENTS = [student('s1', 'Ada Example'), student('s2', 'Ben Example'), student('s3', 'Cem Example')];
const give = (over: Partial<PointGive>): PointGive => ({ batchId: 'batch-plus', ruleId: plusRule.id, label: plusRule.label, icon: 'star', value: 2, studentIds: ['s1'], undoable: true, ...over });
const MINUS = give({ batchId: 'batch-minus', ruleId: minusRule.id, label: minusRule.label, icon: 'bell', value: -1, studentIds: ['s3'] });
const minusChange: PointChange = { batchId: 'batch-minus', label: minusRule.label, icon: 'bell', value: -1, studentIds: ['s3'], ageMs: 0 };
const stateOf = (over: Partial<ClassPointsLessonState> = {}): ClassPointsLessonState => ({ totals: {}, recent: [], lastPlus: null, steps: [], reachedIds: {}, reached: [], ...over });

function seed(gives: PointGive[], state: ClassPointsLessonState) {
  queryClient.setQueryData(classPointsKey(CTX, LESSON), { enabled: true, pointRules: [plusRule, minusRule], gives });
  queryClient.setQueryData(rosterKey(CTX, LESSON), { localDate: '2026-12-01', attendanceEnabled: false, students: STUDENTS });
  queryClient.setQueryData(lessonKey(CTX), { etag: null, data: { grouping: null, classPoints: state } });
}
const wrap = (node: React.ReactNode) => render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>);
const given = async () => (await screen.findByTestId('points-given')).textContent ?? '';

beforeEach(() => {
  forgetChanges();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity, refetchInterval: false, refetchOnMount: false } });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
});

describe('the give screen as a box of the board keeps no standing list of minus points (rule 7, D-220, D-239)', () => {
  it('a minus older than its 30 seconds: no name, no rule and no value in the box; Undo stays; a plus is listed as before', async () => {
    const state = stateOf({ recent: [minusChange] });
    seed([MINUS, give({})], state);
    const now = Date.now();
    visibleChanges(state.recent, now, now - 31_000); // its 30 seconds are over
    wrap(<ClassPointsSlot context={context} lesson={lesson} presentation="box" />);
    const text = await given();
    expect(text).toContain('Ada Example: +2 Speak English');
    expect(text).not.toContain('Cem Example');
    expect(text).not.toContain('Did not listen');
    expect(text).not.toMatch(/[-−]\d/u);
    const quiet = screen.getByTestId('points-given-quiet');
    expect(quiet.textContent).toContain(en['classPoints.savedNeutral']);
    expect(quiet.getAttribute('data-sign')).toBeNull(); // nothing on the line says which kind it was
    expect(quiet.querySelector('[data-testid="points-undo"]')).not.toBeNull();
  });

  it('while its 30 seconds run the minus is listed in full (the same moment the card and the box show it)', async () => {
    const state = stateOf({ recent: [minusChange] });
    seed([MINUS], state);
    const now = Date.now();
    visibleChanges(state.recent, now, now);
    wrap(<ClassPointsSlot context={context} lesson={lesson} presentation="box" />);
    expect(await given()).toContain('Cem Example: −1 Did not listen');
    expect(screen.queryByTestId('points-given-quiet')).toBeNull();
  });

  it('once Undo is over the quiet line goes too: nothing is left to count', async () => {
    seed([{ ...MINUS, undoable: false }], stateOf());
    wrap(<ClassPointsSlot context={context} lesson={lesson} presentation="box" />);
    expect(await given()).toContain(en['classPoints.thisLessonNone']);
    expect(screen.queryByTestId('points-given-quiet')).toBeNull();
    expect(screen.queryAllByTestId('points-given-line')).toHaveLength(0);
  });

  it('behind the dock button (the screen the teacher opens to give) the list of this lesson is unchanged', async () => {
    seed([{ ...MINUS, undoable: false }], stateOf());
    wrap(<ClassPointsSlot context={context} lesson={lesson} presentation="dock" />);
    expect(await given()).toContain('Cem Example: −1 Did not listen');
  });
});
