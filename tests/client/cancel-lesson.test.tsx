// @vitest-environment jsdom
/**
 * "Cancel this lesson" in End Lesson (D-360; LES-2, LES-4, UX-10, UX-11, PIN-1, A11Y): offered on the part End Lesson
 * opens with and only in the first minutes, asks first (the safe answer has the focus, a double tap never answers it),
 * says by kind why it is not possible, sends one 'lesson.cancel' command, stays on the page with the reason when the
 * server refuses, waits as a card offline, and tells a device whose lesson was cancelled elsewhere. English and
 * Turkish. Fictional data only.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { useSyncExternalStore, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommandResult } from '../../src/shared/contracts/commands.ts';
import type { LessonState } from '../../src/shared/contracts/lessons.ts';
import type { OutboxOp, OutboxStatus } from '../../src/client/lib/outbox.ts';
import { LESSON_CANCEL_BLOCKS } from '../../src/shared/lessonCancel.ts';
import { en, tr } from '../messages.ts';

const listeners = new Set<() => void>();
const successListeners = new Set<(op: OutboxOp, r: CommandResult) => void>();
let status: OutboxStatus;
let ops: OutboxOp[] = [];
const queued: Array<{ type: string; payload: unknown; meta: unknown }> = [];
const dismissed: string[] = [];
const setStatus = (patch: Partial<OutboxStatus> = {}) => {
  status = { pending: 0, sending: false, online: true, authPaused: false, rejected: [], otherAccounts: 0, lastSavedAt: null, retryAt: null, failures: 0, ...patch };
  [...listeners].forEach((l) => l());
};
const box = {
  getStatus: () => status,
  subscribe: (fn: () => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  onSuccess: (fn: (op: OutboxOp, r: CommandResult) => void) => {
    successListeners.add(fn);
    return () => successListeners.delete(fn);
  },
  enqueue: async (type: string, payload: unknown, meta: unknown) => {
    queued.push({ type, payload, meta });
    return `op-${queued.length}`;
  },
  all: async () => ops,
  dismiss: async (opId: string) => {
    dismissed.push(opId);
  },
};
vi.mock('../../src/client/lib/outbox-client.ts', () => ({
  getOutbox: () => box,
  useOutboxStatus: () => useSyncExternalStore(box.subscribe, box.getStatus, box.getStatus),
  registerInvalidation: () => undefined,
}));
/** What the server says about the lesson that is gone. */
let gone: 'cancelled' | 'ended' = 'ended';
let resolveSummary: (() => void) | undefined;
let delaySummary = false;
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/api.ts')>()),
  call: (ep: { path: string }) => {
    if (ep.path.endsWith('/summary') && delaySummary) {
      return new Promise((resolve) => { resolveSummary = () => resolve({ id: 'lesson-1', status: gone }); });
    }
    return Promise.resolve(ep.path.endsWith('/summary') ? { id: 'lesson-1', status: gone } : { results: [] });
  },
}));

const { queryClient } = await import('../../src/client/lib/queryClient.ts');
const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');
const { EndLessonFlow } = await import('../../src/client/modules/lessons/EndLesson.tsx');
const { QueuedCancelCard } = await import('../../src/client/modules/lessons/CancelLesson.tsx');
const { lessonKey, useQueuedCancel, useQueuedEnd } = await import('../../src/client/modules/lessons/lessonClient.ts');
const { PRESS_GUARD_MS } = await import('../../src/client/ui/usePressGuard.ts');
const { OutboxAttentionTray } = await import('../../src/client/ui/Feedback.tsx');
const { isRetryable } = await import('../../src/client/lib/outbox.ts');
const { clearAllToasts, useToasts } = await import('../../src/client/lib/toast.ts');

const MIN = 60_000;
const context = { id: 'ctx-3a', classId: 'c1', className: '3-A', subjectName: { en: 'English', tr: 'İngilizce' }, timezone: 'Europe/Istanbul', modules: {} } as never;
type Cancel = LessonState['cancel'];
const lessonWith = (cancel: Cancel | undefined, endSteps = ['lessonGoal', 'reflection']) =>
  ({ id: 'lesson-1', contextId: 'ctx-3a', status: 'active', startedAt: Date.now() - MIN, endedAt: null, localDate: '2026-11-09', version: 1, className: '3-A', subjectName: { en: 'English', tr: 'İngilizce' }, routine: { templateId: null, name: {}, stages: [] }, stageIndex: 0, timer: { running: false, startedAt: null, remainingMs: 0, durationMs: 0 }, topics: [], display: { assistantVisible: null }, endSteps, overdue: false, autoEndAt: Date.now() + 100 * MIN, ...(cancel === undefined ? {} : { cancel }) }) as unknown as LessonState;
const open = (blockedBy: NonNullable<Cancel>['blockedBy'] = [], leftMs = 9 * MIN): Cancel => ({ until: Date.now() + leftMs, blockedBy });

const onCancelled = vi.fn();
const onCancelQueued = vi.fn();
function ToastProbe() {
  return <output data-testid="toasts">{useToasts().map((x) => x.message).join(' | ')}</output>;
}
const flowOf = (lesson: LessonState, over: { live?: boolean; attendanceOn?: boolean; note?: string } = {}) => (
  <EndLessonFlow context={context} lesson={lesson} live={over.live ?? true} attendanceOn={over.attendanceOn ?? false} draft={over.note === undefined ? null : { reflection: { rating: null, note: over.note } }} onDraft={() => {}} onCancel={() => {}} onEnded={() => {}} onQueued={() => {}} onLessonCancelled={onCancelled} onCancelQueued={onCancelQueued} />
);
const wrap = (locale: 'en' | 'tr', node: ReactNode) => {
  const tree = (n: ReactNode) => (
    <QueryClientProvider client={queryClient}>
      <I18nProvider locale={locale}>
        {n}
        <ToastProbe />
      </I18nProvider>
    </QueryClientProvider>
  );
  const r = render(tree(node));
  return { ...r, again: (n: ReactNode) => r.rerender(tree(n)) };
};
const seed = (lesson: LessonState) =>
  queryClient.setQueryData(lessonKey('ctx-3a'), { etag: 'x', data: { lesson, today: { localDate: '2026-11-09', weekday: 1, timezone: 'Europe/Istanbul', closure: null }, serverNow: Date.now(), attendanceStamp: 'off', counters: null, secret: null, assistant: null, grouping: null, lessonGoal: { text: 'We can name five animals.', outcome: null }, classPoints: null } });
const button = (name: string) => screen.getByRole('button', { name });
let skew = 0;
/** A press that comes well after the question appeared. */
const press = (name: string) => {
  skew += PRESS_GUARD_MS;
  fireEvent.click(button(name));
};
const accept = (opId: string, result: unknown) => act(async () => [...successListeners].forEach((l) => l({ opId } as OutboxOp, { opId, ok: true, result } as CommandResult)));
const refuse = (opId: string, reason: string) => act(async () => setStatus({ rejected: [{ opId, error: { code: 'CONFLICT', message: 'x', reason } } as OutboxOp] }));

beforeEach(() => {
  const now = performance.now.bind(performance);
  vi.spyOn(performance, 'now').mockImplementation(() => now() + skew);
  setStatus();
  gone = 'ended';
  delaySummary = false;
  resolveSummary = undefined;
  ops = [];
  for (const list of [queued, dismissed]) list.length = 0;
  onCancelled.mockClear();
  onCancelQueued.mockClear();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity, refetchInterval: false, refetchOnMount: false } });
});
afterEach(() => {
  cleanup();
  clearAllToasts();
  queryClient.clear();
  listeners.clear();
  successListeners.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

for (const [locale, m] of [['en', en], ['tr', tr]] as const) {
  describe(`Cancel this lesson (${locale})`, () => {
    it('asks first with the safe answer focused; No goes back to the button and sends nothing', () => {
      const lesson = lessonWith(open());
      seed(lesson);
      wrap(locale, flowOf(lesson, { attendanceOn: true }));
      expect(screen.getByTestId('cancel-lesson').textContent).toBe(`${m['lesson.cancel.hint']}${m['lesson.cancel.button']}`);
      fireEvent.click(button(m['lesson.cancel.button']));
      const question = screen.getByRole('group', { name: m['lesson.cancel.question'], description: m['lesson.cancel.attendance'] });
      expect(within(question).getByText(m['lesson.cancel.attendance'])).toBeTruthy();
      expect(document.activeElement).toBe(within(question).getByRole('button', { name: m['lesson.cancel.no'] }));
      press(m['lesson.cancel.no']);
      expect(document.activeElement).toBe(button(m['lesson.cancel.button']));
      expect(queued).toEqual([]);
    });

    it('the second tap of a double tap never answers the question', () => {
      const lesson = lessonWith(open());
      seed(lesson);
      wrap(locale, flowOf(lesson));
      fireEvent.click(button(m['lesson.cancel.button']));
      const question = screen.getByRole('group', { name: m['lesson.cancel.question'] });
      expect(question.hasAttribute('data-settling')).toBe(true);
      expect(within(question).queryByText(m['lesson.cancel.attendance'])).toBeNull();
      fireEvent.click(button(m['lesson.cancel.yes']));
      expect(queued).toEqual([]);
      expect(screen.getByRole('group', { name: m['lesson.cancel.question'] })).toBeTruthy();
    });

    it('Yes sends one command; accepted, the board forgets the lesson and a calm note says so', async () => {
      const lesson = lessonWith(open());
      seed(lesson);
      wrap(locale, flowOf(lesson));
      fireEvent.click(button(m['lesson.cancel.button']));
      press(m['lesson.cancel.yes']);
      await waitFor(() => expect(queued.filter((x) => x.type === 'lesson.cancel')).toEqual([{ type: 'lesson.cancel', payload: { contextId: 'ctx-3a', lessonId: 'lesson-1' }, meta: { contextId: 'ctx-3a', lessonId: 'lesson-1' } }]));
      // On its way: said, and nothing else in End Lesson can be pressed.
      expect(screen.getByText(m['lesson.cancel.sending'])).toBeTruthy();
      for (const name of [m['lesson.cancel.button'], m['lesson.backToLesson'], m['lesson.toCover']]) expect((button(name) as HTMLButtonElement).disabled, name).toBe(true);
      await accept('op-1', { cancelled: true, lessonId: 'lesson-1', attendanceKept: 0 });
      await waitFor(() => expect(onCancelled).toHaveBeenCalledOnce());
      expect((queryClient.getQueryData(lessonKey('ctx-3a')) as { data: { lesson: unknown } }).data.lesson).toBeNull();
      const cls = locale === 'en' ? '3-A · English' : '3-A · İngilizce';
      expect(screen.getByTestId('toasts').textContent).toBe(m['lesson.toast.cancelled'].replace('{cls}', cls));
    });

    it('says when attendance of the start was kept', async () => {
      const lesson = lessonWith(open());
      seed(lesson);
      wrap(locale, flowOf(lesson));
      fireEvent.click(button(m['lesson.cancel.button']));
      press(m['lesson.cancel.yes']);
      await waitFor(() => expect(queued).toHaveLength(1));
      await accept('op-1', { cancelled: true, lessonId: 'lesson-1', attendanceKept: 2 });
      await waitFor(() => expect(screen.getByTestId('toasts').textContent).toContain(m['lesson.toast.cancelledKept'].split('. ').at(-1)));
    });

    it('refused: the reason stands right here, not in "Needs attention", and the lesson goes on', async () => {
      const lesson = lessonWith(open());
      for (const [i, reason] of (['LESSON_CANCEL_BLOCKED', 'LESSON_CANCEL_TOO_LATE'] as const).entries()) {
        seed(lesson);
        wrap(locale, flowOf(lesson));
        fireEvent.click(button(m['lesson.cancel.button']));
        press(m['lesson.cancel.yes']);
        await waitFor(() => expect(queued).toHaveLength(i + 1));
        await refuse(`op-${i + 1}`, reason);
        await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(m[`error.${reason}`]));
        expect(dismissed).toEqual(Array.from({ length: i + 1 }, (_, k) => `op-${k + 1}`));
        expect(screen.queryByRole('button', { name: m['lesson.cancel.button'] })).toBeNull();
        expect(document.activeElement).toBe(screen.getByRole('heading', { name: m['lesson.endTitle'].replace('{cls}', locale === 'en' ? '3-A · English' : '3-A · İngilizce') }));
        expect((button(m['lesson.toCover']) as HTMLButtonElement).disabled).toBe(false);
        expect(onCancelled).not.toHaveBeenCalled();
        cleanup();
        setStatus();
      }
    });

    it.each(['LESSON_CANCEL_BLOCKED', 'LESSON_CANCEL_TOO_LATE'] as const)('leaving before the refusal leaves %s in Needs attention', async (reason) => {
      const lesson = lessonWith(open());
      seed(lesson);
      const view = wrap(locale, flowOf(lesson));
      fireEvent.click(button(m['lesson.cancel.button']));
      press(m['lesson.cancel.yes']);
      await waitFor(() => expect(queued).toHaveLength(1));
      view.again(<OutboxAttentionTray />);
      await refuse('op-1', reason);
      const tray = await screen.findByRole('region', { name: m['attention.title'].replace('{count}', '1') });
      expect(tray.textContent).toContain(m[`error.${reason}`]);
      expect(dismissed).toEqual([]);
    });

    it('something was recorded: no button, but why, by kind', () => {
      const lesson = lessonWith(open(['classPoints', 'counters']));
      seed(lesson);
      wrap(locale, flowOf(lesson));
      expect(screen.queryByRole('button', { name: m['lesson.cancel.button'] })).toBeNull();
      expect(screen.getByTestId('cancel-lesson-blocked').getAttribute('role')).toBe('status');
      expect(screen.getByTestId('cancel-lesson-blocked').textContent).toBe(m['lesson.cancel.blocked'].replace('{what}', `${m['lesson.cancel.block.classPoints']}, ${m['lesson.cancel.block.counters']}`));
      for (const kind of LESSON_CANCEL_BLOCKS) expect(m[`lesson.cancel.block.${kind}`], kind).toBeTruthy();
      // The unnamed kind gives nothing away.
      expect(m['lesson.cancel.block.other']).not.toMatch(/achiev|başarı|assistant|yardımcı/iu);
    });

    it('is not there once the first minutes are over, nor from a server that does not know it', () => {
      vi.useFakeTimers();
      const lesson = lessonWith(open([], 5000));
      seed(lesson);
      const view = wrap(locale, flowOf(lesson));
      act(() => button(m['lesson.cancel.button']).focus());
      act(() => void vi.advanceTimersByTime(5100));
      expect(screen.queryByTestId('cancel-lesson')).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole('region', { name: m['lesson.endTitle'].replace('{cls}', locale === 'en' ? '3-A · English' : '3-A · İngilizce') }).querySelector('h2'));
      view.again(flowOf(lessonWith(null)));
      expect(screen.queryByTestId('cancel-lesson')).toBeNull();
      view.again(flowOf(lessonWith(undefined)));
      expect(screen.queryByTestId('cancel-lesson')).toBeNull();
    });

    it('No after expiry and a newly blocked button restore focus; a different focused control keeps it', () => {
      const lesson = lessonWith(open());
      seed(lesson);
      const view = wrap(locale, flowOf(lesson));
      const heading = screen.getByTestId('end-lesson').querySelector('h2');
      fireEvent.click(button(m['lesson.cancel.button']));
      view.again(flowOf(lessonWith(null)));
      press(m['lesson.cancel.no']);
      expect(document.activeElement).toBe(heading);
      view.again(flowOf(lesson));
      act(() => button(m['lesson.cancel.button']).focus());
      view.again(flowOf(lessonWith(open(['classPoints']))));
      expect(document.activeElement).toBe(heading);
      view.again(flowOf(lesson));
      act(() => button(m['lesson.cancel.button']).focus());
      act(() => button(m['lesson.backToLesson']).focus());
      view.again(flowOf(lessonWith(open(['classPoints']))));
      expect(document.activeElement).toBe(button(m['lesson.backToLesson']));
    });

    it('a question that is open when the time runs out can still be answered: the server decides', async () => {
      const lesson = lessonWith(open());
      seed(lesson);
      const view = wrap(locale, flowOf(lesson));
      fireEvent.click(button(m['lesson.cancel.button']));
      view.again(flowOf(lessonWith(null)));
      press(m['lesson.cancel.yes']);
      await waitFor(() => expect(queued.map((x) => x.type)).toEqual(['lesson.cancel']));
    });

    it('stands on the part End Lesson opens with only: the class part, or the cover without one', () => {
      const lesson = lessonWith(open());
      seed(lesson);
      wrap(locale, flowOf(lesson));
      const flow = () => screen.getByTestId('end-lesson').getAttribute('data-part');
      expect(flow()).toBe('class');
      press(m['lesson.toCover']);
      expect(flow()).toBe('cover');
      expect(screen.queryByTestId('cancel-lesson')).toBeNull();
      cleanup();
      wrap(locale, flowOf(lessonWith(open(), ['reflection'])));
      expect(flow()).toBe('cover');
      expect(button(m['lesson.cancel.button'])).toBeTruthy();
      press(m['lesson.cover.continue']);
      expect(flow()).toBe('teacher');
      expect(screen.queryByTestId('cancel-lesson')).toBeNull();
    });

    it('offline it waits as a card instead of the board, can be taken back, and is followed when it is sent', async () => {
      setStatus({ online: false });
      const lesson = lessonWith(open());
      seed(lesson);
      wrap(locale, flowOf(lesson));
      fireEvent.click(button(m['lesson.cancel.button']));
      press(m['lesson.cancel.yes']);
      await waitFor(() => expect(onCancelQueued).toHaveBeenCalledOnce());
      expect(dismissed).toEqual([]);
      expect(screen.getByTestId('toasts').textContent).toBe('');
      cleanup();

      wrap(locale, <QueuedCancelCard context={context} opId="op-1" lessonId="lesson-1" onCancelled={onCancelled} />);
      expect(screen.getByTestId('queued-cancel').textContent).toContain(m['lesson.queuedCancel.offline']);
      await act(async () => fireEvent.click(button(m['lesson.queuedCancel.takeBack'])));
      expect(dismissed).toEqual(['op-1']);
      act(() => setStatus({ online: true, sending: true, pending: 1 }));
      expect(screen.getByTestId('queued-cancel').textContent).toContain(m['lesson.queuedCancel.sending']);
      expect(screen.queryByRole('button', { name: m['lesson.queuedCancel.takeBack'] })).toBeNull();
      await accept('op-1', { cancelled: true, lessonId: 'lesson-1', attendanceKept: 0 });
      expect(onCancelled).toHaveBeenCalledOnce();
      expect(screen.getByTestId('toasts').textContent).toContain('3-A');
    });

    it('cancelled on another device while End Lesson is open here: says so, offers no save', async () => {
      gone = 'cancelled';
      delaySummary = true;
      const lesson = lessonWith(open());
      seed(lesson);
      wrap(locale, flowOf(lesson, { live: false }));
      await waitFor(() => expect(resolveSummary).toBeDefined());
      expect(screen.queryByTestId('end-lesson-ended-underneath')).toBeNull();
      await act(async () => resolveSummary?.());
      const title = await screen.findByRole('heading', { name: m['lesson.cancelledElsewhere.title'] });
      expect(document.activeElement).toBe(title);
      expect(screen.queryByTestId('end-lesson')).toBeNull();
      expect(document.body.textContent).not.toContain(m['lesson.endedUnderneath']);
      fireEvent.click(button(m['summary.backToClasses']));
      expect(onCancelled).toHaveBeenCalledOnce();
    });

    it('ended on another device (LES-3): waits for the summary and keeps the answers', async () => {
      delaySummary = true;
      const note = locale === 'en' ? 'Try the animal cards again.' : 'Hayvan kartlarını yeniden kullan.';
      const lesson = lessonWith(open());
      seed(lesson);
      const view = wrap(locale, flowOf(lesson, { note }));
      expect(screen.getByTestId('cancel-lesson')).toBeTruthy();

      view.again(flowOf(lesson, { live: false, note }));
      await waitFor(() => expect(resolveSummary).toBeDefined());
      expect(screen.queryByTestId('end-lesson-ended-underneath')).toBeNull();
      expect(screen.queryByTestId('cancel-lesson')).toBeNull();

      // The reply and React Query's notification are separate. Await the rendered status, not a tick.
      await act(async () => resolveSummary?.());
      const status = await screen.findByTestId('end-lesson-ended-underneath');
      expect(status.getAttribute('role')).toBe('status');
      expect(status.textContent).toBe(m['lesson.endedUnderneath']);
      expect(screen.queryByTestId('cancel-lesson')).toBeNull();
      expect(screen.queryByRole('heading', { name: m['lesson.cancelledElsewhere.title'] })).toBeNull();

      press(m['lesson.toCover']);
      expect(screen.queryByDisplayValue(note)).toBeNull();
      press(m['lesson.cover.continue']);
      expect(screen.getByRole<HTMLInputElement>('textbox', { name: m['reflection.note'] }).value).toBe(note);
    });
  });
}

it('a waiting cancel is found for its class and lesson, apart from a waiting end (D-190)', async () => {
  const op = (type: string, opId: string, contextId: string): OutboxOp => ({ opId, ownerId: 'u1', type, payload: {}, contextId, lessonId: 'lesson-1', clientTime: 1, state: 'pending', attempts: 0, createdAt: 1 });
  ops = [op('lesson.cancel', 'op-other', 'ctx-other'), op('lesson.cancel', 'op-c', 'ctx-3a')];
  setStatus({ online: false, pending: 2 });
  function Probe() {
    const c = useQueuedCancel('ctx-3a', 'u1');
    const e = useQueuedEnd('ctx-3a', 'u1');
    return <output data-testid="probe">{`${c?.opId ?? '-'}:${c?.lessonId ?? '-'}|${e?.opId ?? '-'}`}</output>;
  }
  wrap('en', <Probe />);
  await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('op-c:lesson-1|-'));
});

it('what a cancelled lesson refused, and a refused cancel, can only be dismissed', () => {
  const op = (reason: string) => ({ opId: 'x', type: 'counter.tap', payload: {}, state: 'rejected', error: { code: 'CONFLICT', message: 'x', reason } }) as unknown as OutboxOp;
  for (const reason of ['LESSON_CANCELLED', 'LESSON_CANCEL_TOO_LATE', 'LESSON_CANCEL_BLOCKED']) expect(isRetryable(op(reason)), reason).toBe(false);
});
