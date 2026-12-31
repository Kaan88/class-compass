// @vitest-environment jsdom
/**
 * End Lesson in two parts (D-356; LES-3, LES-4, SEC-3, SEC-5, A11Y): the class part shows only what
 * children may see, a neutral cover follows, then the teacher part. Nothing private is in the DOM or in an
 * accessible name before the teacher part is opened; focus goes to the heading of the new part; drafts
 * survive every move, and a teacher part that was left reopens at the cover; the cover stands before every
 * teacher part; a second tap or a held key never presses a button of a part that just appeared; Finish later
 * sends the one 'lesson.end' command with the teacher's steps left (null); the teacher area then offers the
 * teacher part only. English and Turkish. Fictional data only.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import 'fake-indexeddb/auto';
import { v7 } from 'uuid';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOutbox, type Outbox, type OutboxOp } from '../../src/client/lib/outbox.ts';
import type { LessonState, LessonSummary, TeacherLessonSummary } from '../../src/shared/contracts/lessons.ts';
import { en, tr } from '../messages.ts';

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ children, to, search }: { children: ReactNode; to: string; search?: unknown }) => (
    <a href={to} data-search={JSON.stringify(search ?? {})}>
      {children}
    </a>
  ),
}));
const queued: Array<{ type: string; payload: any }> = [];
const calls: string[] = [];
const replies = new Map<string, unknown>();
const retried: string[] = [];
const dismissed: string[] = [];
const status = { pending: 0, sending: false, online: false, authPaused: false, rejected: [] as Array<{ opId: string; type?: string; lessonId?: string; contextId?: string; payload?: unknown; error: { code: string; reason: string; step?: string } }>, otherAccounts: 0, lastSavedAt: null, retryAt: null, failures: 0 };
const listeners = new Set<() => void>();
let realBox: Outbox | undefined;
const successListeners = new Set<(op: OutboxOp, receipt: import('../../src/shared/contracts/commands.ts').CommandResult) => void>();
vi.mock('../../src/client/lib/outbox-client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/outbox-client.ts')>()),
  getOutbox: () => realBox ?? ({
    enqueue: (type: string, payload: unknown) => {
      queued.push({ type, payload });
      return Promise.resolve(`op-${queued.length}`);
    },
    getStatus: () => status,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    onSuccess: (fn: typeof successListeners extends Set<infer F> ? F : never) => {
      successListeners.add(fn);
      return () => successListeners.delete(fn);
    },
    retry: (opId: string) => {
      retried.push(opId);
      return Promise.resolve(`${opId}-again`);
    },
    dismiss: (opId: string) => {
      dismissed.push(opId);
      return Promise.resolve();
    },
  }),
  useOutboxStatus: () => useSyncExternalStore(
    (fn) => realBox ? realBox.subscribe(fn) : () => {},
    () => realBox?.getStatus() ?? status,
  ),
}));
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/api.ts')>()),
  call: (ep: { path: string }) => {
    calls.push(ep.path);
    const reply = replies.get(ep.path);
    return Promise.resolve(typeof reply === 'function' ? reply() : reply ?? { ok: true });
  },
}));

const { queryClient } = await import('../../src/client/lib/queryClient.ts');
const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');
const { purgeSensitive } = await import('../../src/client/lib/queryClient.ts');
const { EndLessonFlow, hasEarlierRefusedEnd, LessonSummaryView, teacherSummaryKey, endsOfThisVisit, refusedEndsOnDisplay } = await import('../../src/client/modules/lessons/EndLesson.tsx');
const { PRESS_GUARD_MS } = await import('../../src/client/ui/usePressGuard.ts');
type Draft = import('../../src/client/modules/lessons/EndLesson.tsx').EndDraft;
type Part = import('../../src/client/modules/lessons/EndLesson.tsx').EndPart;
const { LateEndLesson, lessonFillInKey } = await import('../../src/client/modules/lessons/LateEndLesson.tsx');
const { LessonNotices, LESSON_NOTICES_KEY } = await import('../../src/client/modules/lessons/LessonNotices.tsx');
const { lessonKey, lessonInvalidation } = await import('../../src/client/modules/lessons/lessonClient.ts');
const { useToasts, clearSensitiveToasts } = await import('../../src/client/lib/toast.ts');
const { OutboxAttentionTray, OutboxLockedNote } = await import('../../src/client/ui/Feedback.tsx');
const { secretFillInKey, secretKey } = await import('../../src/client/modules/secret/SecretPanel.tsx');

const tz = 'Europe/Istanbul';
const NOTE = 'Spoke very quietly today';
const context = { id: 'ctx-3a', className: '3-A', subjectName: { en: 'English', tr: 'İngilizce' } };
const endedAt = Date.UTC(2026, 10, 6, 11, 0); // Friday 14:00 in Istanbul
const lessonWith = (endSteps: string[], over: Partial<LessonState> = {}) =>
  ({ id: 'lesson-1', contextId: 'ctx-3a', status: 'active', startedAt: endedAt - 3600_000, endedAt: null, localDate: '2026-11-06', version: 1, className: '3-A', subjectName: context.subjectName, routine: { templateId: null, name: {}, stages: [] }, stageIndex: 0, timer: { running: false, startedAt: null, remainingMs: 0, durationMs: 0 }, topics: [], display: { assistantVisible: null }, endSteps, overdue: false, autoEndAt: endedAt, ...over }) as unknown as LessonState;
const secret = { roundExists: true, requestedCount: 1, selectedCount: 1, shortfall: null, revealed: true, configuredCount: 1 };
const reveal = {
  roundId: 'r1', requestedCount: 1, selectedCount: 1, shortfall: null, revealedAt: 1, absent: [],
  selections: [{ selectionId: 'sel-1', student: { id: 'st-1', fullName: 'Ece Deniz Kaya', initials: 'EK', avatarHue: 120 }, outcome: 'still_practising', note: NOTE, celebration: false, replacedSelectionId: null }],
};
const state = (lesson: LessonState, over: Record<string, unknown> = {}) => ({ lesson, today: { localDate: '2026-11-06', weekday: 5, timezone: tz, closure: null }, serverNow: endedAt, attendanceStamp: 'off', counters: null, secret, assistant: null, grouping: null, lessonGoal: { text: 'We can name five animals.', outcome: null }, classPoints: null, ...over });
const ALL = ['secretStudents', 'lessonGoal', 'reflection'];
const moves: Part[] = [];

/** The classroom page's part: the draft and the part live above the flow (LES-4). */
function Host({ lesson, live = true, onCancel = () => {}, onQueued = () => {}, initialDraft = null, keptInTeacherMenu = false }: { lesson: LessonState; live?: boolean; onCancel?: () => void; onQueued?: () => void; initialDraft?: Draft | null; keptInTeacherMenu?: boolean }) {
  const [draft, setDraft] = useState<Draft | null>(initialDraft);
  const [part, setPart] = useState<Part | undefined>();
  const [shown, setShown] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setShown((v) => !v)}>
        switch class
      </button>
      {shown ? (
        <EndLessonFlow context={context as never} lesson={lesson} live={live} draft={draft} keptInTeacherMenu={keptInTeacherMenu} onDraft={(fn) => setDraft((d) => fn(d))} part={part} onPart={(p) => { moves.push(p); setPart(p); }} onCancel={onCancel} onEnded={() => {}} onQueued={onQueued} />
      ) : null}
    </>
  );
}
const wrap = (locale: 'en' | 'tr', node: ReactNode) =>
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider locale={locale}>{node}</I18nProvider>
    </QueryClientProvider>,
  );
const seed = (lesson: LessonState, over: Record<string, unknown> = {}) => {
  queryClient.setQueryData(lessonKey('ctx-3a'), { etag: null, data: state(lesson, over) });
  queryClient.setQueryData(secretKey('lesson-1'), { state: secret, reveal });
};
const flow = () => screen.getByTestId('end-lesson');
/** The clock of the press guard: a normal press comes well after the part appeared, `pressAtOnce` right after it. */
let skew = 0;
const pressAtOnce = (name: string) => fireEvent.click(within(flow()).getByRole('button', { name }));
const press = (name: string) => {
  skew += PRESS_GUARD_MS;
  pressAtOnce(name);
};

beforeEach(() => {
  const now = performance.now.bind(performance);
  vi.spyOn(performance, 'now').mockImplementation(() => now() + skew);
  status.rejected = [];
  endsOfThisVisit.clear();
  queued.length = 0;
  retried.length = 0;
  dismissed.length = 0;
  calls.length = 0;
  replies.clear();
  moves.length = 0;
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity, refetchInterval: false, refetchOnMount: false } });
});
afterEach(() => {
  cleanup();
  successListeners.clear();
  clearSensitiveToasts();
  queryClient.clear();
  vi.restoreAllMocks();
});

it.each(['display', 'teacher menu', 'switch class before saving'] as const)('LES-3/4: Use the saved answer after the phone closed the lesson clears Needs attention (%s)', async (where) => {
  const { Client, makeEnv } = await import('../helpers.ts');
  const { addStudent, buildSchool, ok } = await import('../school-fixture.ts');
  const env = await makeEnv();
  try {
    const s = await buildSchool(env);
    await addStudent(s.teacherA, s.c3a.id, { fullName: 'Ece Deniz Kaya' });
    const contextId = s.ctxA.id as string;
    const phone = new Client(env);
    await phone.login('ayse.teacher');
    const command = async (client: InstanceType<typeof Client>, type: string, params: object) => {
      const body = await ok(client.post('/api/commands', { commands: [{ type, opId: v7(), payload: { contextId, ...params } }] }));
      expect(body.results[0]).toMatchObject({ ok: true });
      return body.results[0].result;
    };
    const { lessonId } = await command(s.teacherA, 'lesson.start', { othersPresent: true });
    await command(s.teacherA, 'secret.draw', { lessonId });
    const revealed = await command(s.teacherA, 'secret.reveal', { lessonId });
    const { selectionId } = revealed.selections[0];
    const boardPath = `/api/classroom/lessons/${lessonId}/secret`;
    const before = await ok(s.teacherA.get(boardPath));
    const note = 'Saved on phone';
    await command(phone, 'lesson.end', { lessonId, steps: { reflection: { rating: null }, secretStudents: {
      outcomes: [{ selectionId, expectedRevision: null, outcome: 'still_practising', note }],
    } } });
    const { ApiError } = await import('../../src/client/lib/api.ts');
    replies.set('/api/classroom/lessons/:lessonId/secret', async () => {
      const res = await s.teacherA.get(boardPath);
      if (res.status === 404) throw new ApiError(404, 'NOT_FOUND', '');
      return res.body;
    });
    const reviewPath = `/api/teacher/lessons/${lessonId}/fill-in/secret?reopen=true`;
    replies.set('/api/teacher/lessons/:lessonId/fill-in/secret', () => ok(s.teacherA.get(reviewPath)));
    realBox = createOutbox({
      dbName: `end-display-real-queue-${where}`, owner: s.ayse.id, events: null, isOnline: () => true, now: env.clock.now,
      settles: lessonInvalidation.settles!,
      send: async (commands, asUser) => (await ok(s.teacherA.post('/api/commands', { commands, asUser }))).results,
    });
    const accepted = vi.fn();
    realBox.onSuccess(accepted);
    await realBox.start();
    const lesson = lessonWith(['secretStudents', 'reflection'], { id: lessonId, contextId });
    queryClient.setQueryData(secretKey(lessonId), before);
    const onEnded = vi.fn();
    function Display() {
      const [draft, setDraft] = useState<Draft | null>({ secretStudents: {
        outcomes: [{ selectionId, expectedRevision: null, outcome: 'goal_met', note: 'Draft on display' }],
      } });
      const [shown, setShown] = useState(true);
      const [decisions] = useState<import('../../src/client/modules/lessons/EndLesson.tsx').EndDecisions>(() => new Map());
      return <>
        <button type="button" onClick={() => setShown((value) => !value)}>Switch class</button>
        {shown ? <EndLessonFlow context={{ ...context, id: contextId }} lesson={lesson} live={false} part="cover"
          draft={draft} reviewDecisions={decisions} restoredEnds={realBox?.getStatus().rejected.map((op) => op.opId) ?? []}
          onDraft={(fn) => setDraft((d) => fn(d))} onCancel={() => {}} onQueued={() => {}} onEnded={onEnded} /> : null}
      </>;
    }
    const display = wrap('en', <Display />);
    press(en['lesson.cover.continue']);
    press(en['lesson.saveAndEnd']);
    let card = await screen.findByTestId('secret-answer-review');
    const rejected = realBox.getStatus().rejected;
    expect(rejected).toHaveLength(1);
    if (where === 'teacher menu') {
      display.unmount();
      replies.set('/api/teacher/lessons/:lessonId/fill-in', () => ok(s.teacherA.get(`/api/teacher/lessons/${lessonId}/fill-in?reopen=true`)));
      wrap('en', <LateEndLesson lessonId={lessonId} reopenOpId={rejected[0]!.opId} onClose={() => {}} onSaved={onEnded} />);
      card = await screen.findByTestId('secret-answer-review');
    }
    expect(card.textContent).toContain(note);
    fireEvent.click(within(card).getByRole('button', { name: en['secret.review.useSavedFor'].replace('{name}', 'Ece Deniz Kaya') }));
    if (where === 'switch class before saving') {
      const switchClass = screen.getByRole('button', { name: 'Switch class' });
      fireEvent.click(switchClass);
      fireEvent.click(switchClass);
      press(en['lesson.cover.continue']);
    }
    press(where === 'teacher menu' ? en['common.save'] : en['lesson.saveAndEnd']);
    await waitFor(() => expect(onEnded).toHaveBeenCalled());
    expect(accepted).toHaveBeenCalledWith(expect.objectContaining({ type: 'lesson.end' }), expect.objectContaining({ result: expect.objectContaining({ notApplied: [] }) }));
    await waitFor(() => expect(realBox?.getStatus().rejected).toEqual([]));
    expect(await realBox.all()).toEqual([]);
    const saved = await ok(s.teacherA.get(reviewPath));
    expect(saved.reveal.selections[0]).toMatchObject({ note, outcome: 'still_practising' });
  } finally {
    cleanup();
    realBox?.close();
    realBox = undefined;
    await env.app.close();
  }
});

it.each(['clear note', 'untick goal', 'omit', 'vanished'] as const)('LES-4: the real queue settles only the answers reviewed in the form (%s)', async (choice) => {
  const meta = { contextId: context.id, lessonId: 'lesson-1' };
  const original = choice === 'clear note' ? { reflection: { rating: 4, note: 'Draft reflection' } }
    : choice === 'omit' ? { secretStudents: { outcomes: [{ selectionId: 'sel-1', expectedRevision: null, outcome: 'goal_met' }] } }
    : { lessonGoal: { outcome: 'reached' } };
  let accept = false;
  realBox = createOutbox({
    dbName: `end-form-decisions-${choice}`, owner: 'teacher', events: null, isOnline: () => true,
    settles: lessonInvalidation.settles!,
    send: async (commands) => commands.map(({ opId }) => accept ? { opId, ok: true, replayed: false, result: { notApplied: [] } }
      : { opId, ok: false, replayed: false, error: { code: 'CONFLICT', message: 'Refused', reason: 'END_STEP_DISABLED', step: 'secretStudents' } }),
  });
  try {
    await realBox.start();
    const unseen = await realBox.enqueue('lesson.end', { steps: { assistantThanks: { thanked: true } } }, meta);
    const shown = await realBox.enqueue('lesson.end', { steps: original }, meta);
    await realBox.flush();
    endsOfThisVisit.add(shown);
    const recovered = refusedEndsOnDisplay(realBox.getStatus().rejected, meta.contextId, meta.lessonId);
    const lesson = lessonWith(choice === 'untick goal' || choice === 'vanished' ? ['lessonGoal', 'reflection'] : ['reflection']);
    seed(lesson);
    const onEnded = vi.fn();
    function Display() {
      const [draft, setDraft] = useState(recovered.draft);
      const [hideGoal, setHideGoal] = useState(false);
      return <>
        <button type="button" onClick={() => setHideGoal(true)}>Switch off goal</button>
        <EndLessonFlow context={context} lesson={hideGoal ? { ...lesson, endSteps: ['reflection'] } : lesson} live={false}
          draft={draft} onDraft={(fn) => setDraft((d) => fn(d))} initialRefusal={choice === 'omit' ? recovered.refusal : null}
          restoredEnds={recovered.restored} onCancel={() => {}} onQueued={() => {}} onEnded={onEnded} />
      </>;
    }
    accept = true;
    wrap('en', <Display />);
    if (choice === 'untick goal' || choice === 'vanished') {
      fireEvent.click(screen.getByRole('radio', { name: en['lessonGoals.outcome.reached'] }));
      if (choice === 'vanished') fireEvent.click(screen.getByRole('button', { name: 'Switch off goal' }));
      else press(en['lesson.toCover']);
    }
    press(en['lesson.cover.continue']);
    if (choice === 'omit') {
      press(en['lesson.endOmit']);
      press(en['lesson.endOmit']);
    } else {
      if (choice === 'clear note') fireEvent.change(screen.getByDisplayValue('Draft reflection'), { target: { value: '' } });
      press(en['lesson.saveAndEnd']);
    }
    await waitFor(() => expect(onEnded).toHaveBeenCalled());
    expect((await realBox.all()).map((op) => op.opId)).toEqual(choice === 'vanished' ? [unseen, shown] : [unseen]);
  } finally {
    cleanup();
    realBox.close();
    realBox = undefined;
  }
});

for (const [locale, m] of [['en', en], ['tr', tr]] as const) {
  describe(`the two parts and the cover (${locale})`, () => {
    /** Everything the teacher part holds, in words, values and accessible names. */
    const PRIVATE = [NOTE, m['secret.yourRecord'], m['secret.outcome.goal_met'], m['secret.outcome.still_practising'], m['reflection.title'], m['reflection.question'], m['reflection.rating.1'], m['secret.note']];

    it('the class part and the cover hold nothing private, also not in the DOM; the teacher part holds it all', () => {
      const lesson = lessonWith(ALL);
      seed(lesson);
      wrap(locale, <Host lesson={lesson} />);
      expect(flow().getAttribute('data-part')).toBe('class');
      expect(flow().textContent).toContain('Ece Deniz Kaya');
      expect(within(flow()).getByRole('switch')).toBeTruthy(); // Celebrate belongs to the class
      expect([...flow().querySelectorAll('[data-step]')].map((x) => x.getAttribute('data-step'))).toEqual(['secretStudents', 'lessonGoal']);
      for (const p of PRIVATE) expect(document.body.innerHTML).not.toContain(p);
      expect(within(flow()).queryByRole('button', { name: m['lesson.saveAndEnd'] })).toBeNull();
      expect(within(flow()).getByRole('button', { name: m['lesson.backToLesson'] })).toBeTruthy();

      press(m['lesson.toCover']);
      expect(flow().getAttribute('data-part')).toBe('cover');
      for (const p of [...PRIVATE, 'Ece Deniz Kaya', '3-A', m['secret.endTitle']]) expect(document.body.innerHTML).not.toContain(p);
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: m['lesson.cover.title'] }));
      const later = within(flow()).getByRole('button', { name: m['lesson.cover.later'] });
      expect(document.getElementById(later.getAttribute('aria-describedby')!)!.textContent).toBe(`${m['lesson.cover.laterHint']} ${m['lesson.cover.laterHintClass']}`);
      expect(flow().textContent).toContain(m['lesson.cover.bodyLater']);
      expect(screen.queryByTestId('end-cover-open')).toBeNull();

      press(m['lesson.cover.continue']);
      expect(flow().getAttribute('data-part')).toBe('teacher');
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2 }));
      expect(document.activeElement!.textContent).toBe(m['lesson.teacherPart.title'].replace('{cls}', `3-A · ${context.subjectName[locale]}`));
      expect([...flow().querySelectorAll('[data-step]')].map((x) => x.getAttribute('data-step'))).toEqual(['secretStudents', 'reflection']);
      expect(within(flow()).getByRole('radio', { name: m['secret.outcome.still_practising'] }).getAttribute('aria-checked')).toBe('true');
      expect(within(flow()).queryByRole('switch')).toBeNull();
      expect(within(flow()).getByRole('button', { name: m['lesson.backToLesson'] })).toBeTruthy();
    });

    it('answers survive going back a part and switching class, and Save sends them in one command (LES-4)', async () => {
      const lesson = lessonWith(ALL);
      seed(lesson);
      wrap(locale, <Host lesson={lesson} />);
      fireEvent.click(screen.getByRole('radio', { name: m['lessonGoals.outcome.reached'] }));
      press(m['lesson.toCover']);
      press(m['lesson.cover.continue']);
      skew += PRESS_GUARD_MS;
      fireEvent.click(screen.getByRole('radio', { name: m['reflection.rating.4'] }));
      // Another class and back: the answers are kept, and nothing private is on the display until Continue.
      fireEvent.click(screen.getByRole('button', { name: 'switch class' }));
      expect(screen.queryByTestId('end-lesson')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'switch class' }));
      expect(flow().getAttribute('data-part')).toBe('cover');
      for (const p of [...PRIVATE, 'Ece Deniz Kaya']) expect(document.body.innerHTML).not.toContain(p);
      press(m['lesson.cover.continue']);
      expect(screen.getByRole('radio', { name: m['reflection.rating.4'] }).getAttribute('aria-checked')).toBe('true');
      press(m['lesson.toClassPart']);
      expect(screen.getByRole('radio', { name: m['lessonGoals.outcome.reached'] }).getAttribute('aria-checked')).toBe('true');
      press(m['lesson.toCover']);
      // What is already filled in cannot be left for later: the cover says so and only goes on.
      expect(within(flow()).queryByRole('button', { name: m['lesson.cover.later'] })).toBeNull();
      expect(flow().textContent).toContain(m['lesson.cover.started']);
      // Nor does the text above it offer what is not there.
      expect(flow().textContent).not.toContain(m['lesson.cover.later']);
      press(m['lesson.cover.continue']);
      expect(screen.getByRole('radio', { name: m['reflection.rating.4'] }).getAttribute('aria-checked')).toBe('true');
      press(m['lesson.saveAndEnd']);
      await waitFor(() => expect(queued.map((q) => q.type)).toEqual(['lesson.end']));
      expect(queued[0]!.payload).toEqual({ contextId: 'ctx-3a', lessonId: 'lesson-1', steps: { secretStudents: {}, lessonGoal: { outcome: 'reached' }, reflection: { rating: 4, note: null } } });
      expect(moves).toEqual(['cover', 'teacher', 'teacher', 'class', 'cover', 'teacher']);
    });

    it('a press just after a part appeared does nothing: a double tap never ends the lesson or opens the teacher part', async () => {
      const lesson = lessonWith(ALL);
      seed(lesson);
      wrap(locale, <Host lesson={lesson} />);
      press(m['lesson.toCover']);
      for (const name of [m['lesson.cover.later'], m['lesson.cover.continue'], m['lesson.backToLesson'], m['lesson.toClassPart']]) {
        pressAtOnce(name);
        // The keyboard too; the button itself stays enabled and in the tab order.
        const button = within(flow()).getByRole('button', { name });
        expect(button.hasAttribute('disabled')).toBe(false);
        expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(false);
        fireEvent.keyUp(button, { key: 'Enter' });
        expect(flow().getAttribute('data-part'), name).toBe('cover');
      }
      // A press that began too early counts as too early, however long it is held.
      const later = within(flow()).getByRole('button', { name: m['lesson.cover.later'] });
      fireEvent.pointerDown(later);
      skew += PRESS_GUARD_MS;
      fireEvent.click(later, { detail: 1 });
      // A held Enter is not a press, however late it arrives.
      expect(fireEvent.keyDown(later, { key: 'Enter', repeat: true })).toBe(false);
      fireEvent.keyUp(later, { key: 'Enter' });
      expect(flow().getAttribute('data-part')).toBe('cover');
      // The same for the teacher part: neither Save nor an answer under the finger.
      press(m['lesson.cover.continue']);
      pressAtOnce(m['lesson.saveAndEnd']);
      fireEvent.click(screen.getByRole('radio', { name: m['reflection.rating.1'] }));
      expect(screen.getByRole('radio', { name: m['reflection.rating.1'] }).getAttribute('aria-checked')).toBe('false');
      await act(async () => {
        await Promise.resolve();
      });
      expect(queued).toEqual([]);
      // Then everything works as usual.
      press(m['lesson.saveAndEnd']);
      await waitFor(() => expect(queued.map((q) => q.type)).toEqual(['lesson.end']));
    });

    it('a press that ends without a click (right click, dragged off, cancelled) in that time never swallows the next one', () => {
      const lesson = lessonWith(ALL);
      const abandoned: Array<(b: HTMLElement) => void> = [
        (b) => {
          fireEvent.pointerDown(b, { button: 2 });
          fireEvent.pointerUp(b, { button: 2 });
        },
        (b) => {
          fireEvent.pointerDown(b);
          fireEvent.pointerUp(document.body);
        },
        (b) => {
          fireEvent.pointerDown(b);
          fireEvent.pointerCancel(b);
        },
      ];
      for (const [i, abandon] of abandoned.entries()) {
        cleanup();
        seed(lesson);
        wrap(locale, <Host lesson={lesson} />);
        press(m['lesson.toCover']);
        abandon(within(flow()).getByRole('button', { name: m['lesson.cover.continue'] }));
        // The next press comes later, without a pointer (a screen reader, or Space).
        press(m['lesson.cover.continue']);
        expect(flow().getAttribute('data-part'), `abandoned press ${i}`).toBe('teacher');
      }
      // A key press after a pointer that never came up (its end was not reported) counts too.
      const good = screen.getByRole('radio', { name: m['reflection.rating.3'] });
      fireEvent.pointerDown(good);
      skew += PRESS_GUARD_MS;
      fireEvent.keyDown(good, { key: ' ' });
      fireEvent.click(good);
      expect(good.getAttribute('aria-checked')).toBe('true');
    });

    it('a new part shows that it is not ready yet, only for that moment, with its buttons enabled', async () => {
      const lesson = lessonWith(ALL);
      seed(lesson);
      wrap(locale, <Host lesson={lesson} />);
      expect(flow().hasAttribute('data-settling')).toBe(false);
      press(m['lesson.toCover']);
      expect(flow().hasAttribute('data-settling')).toBe(true);
      for (const b of within(flow()).getAllByRole('button')) expect(b.hasAttribute('disabled')).toBe(false);
      await waitFor(() => expect(flow().hasAttribute('data-settling')).toBe(false), { timeout: 3000 });
    });

    it('a class part with a step still open: the cover does not say done, says so without naming the step', () => {
      const lesson = lessonWith(ALL);
      seed(lesson, { secret: { ...secret, revealed: false } });
      queryClient.removeQueries({ queryKey: secretKey('lesson-1') });
      wrap(locale, <Host lesson={lesson} />);
      press(m['lesson.toCover']);
      expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(m['lesson.cover.almost']);
      expect(screen.getByTestId('end-cover-open').textContent).toBe(m['lesson.cover.openStep']);
      expect(flow().textContent).not.toContain(m['lesson.cover.title']);
      for (const p of [m['secret.endTitle'], m['secret.title']]) expect(flow().innerHTML).not.toContain(p);
    });

    it('a lesson that ended elsewhere under End Lesson: the note is true either way, and a refused save says why', async () => {
      const lesson = lessonWith(ALL);
      seed(lesson);
      status.online = true;
      try {
        wrap(locale, <Host lesson={lesson} live={false} />);
        press(m['lesson.toCover']);
        expect(screen.getByTestId('end-lesson-ended-underneath').textContent).toBe(m['lesson.endedUnderneath']);
        press(m['lesson.cover.later']);
        await waitFor(() => expect(queued).toHaveLength(1));
        // Made on the board without versioned answers: it has no fill-in marker (D-230).
        expect(queued[0]!.payload).not.toHaveProperty('fillIn');
        await act(async () => {
          await Promise.resolve();
          status.rejected = [{ opId: 'op-1', error: { code: 'CONFLICT', reason: 'LESSON_ENDED' } }];
          for (const fn of [...listeners]) fn();
        });
        await waitFor(() => expect(within(flow()).getByRole('alert').textContent).toContain(m['lesson.endReviewTeacherPart']));
        press(m['lesson.cover.continue']);
        expect(within(flow()).getByRole('alert').textContent).toContain(m['error.LESSON_ENDED']);
      } finally {
        status.online = false;
      }
    });

    const draftPick = { selectionId: 'sel-1', expectedRevision: 'old', outcome: 'goal_met', note: 'Draft note' };
    const draftSteps = { secretStudents: { outcomes: [draftPick] }, reflection: { rating: 4, note: 'Keep my reflection' } };
    const refuse = (reason: string, opId = 'op-1', step?: string) => act(async () => {
      status.rejected = [{ opId, type: 'lesson.end', lessonId: 'lesson-1', contextId: 'ctx-3a', payload: { steps: draftSteps }, error: { code: 'CONFLICT', reason, ...(step ? { step } : {}) } }];
      for (const fn of [...listeners]) fn();
    });
    const fillInData = (lesson: LessonState, over: Record<string, unknown> = {}) => ({
      state: state(lesson), contextId: 'ctx-3a', className: '3-A', subjectName: context.subjectName, timezone: tz,
      endedAt: lesson.endedAt, fillInUntil: Date.UTC(2026, 10, 9, 21, 0), notAvailable: [], teacherPartOnly: true, ...over,
    });
    const savedReveal = { ...reveal, selections: [{ ...reveal.selections[0]!, answerRevision: 'new', note: 'New saved note' }] };

    it.each(['display', 'ended display', 'fill-in'] as const)('offers both per-student conflict choices from a fresh read (L1, %s)', async (where) => {
      const lesson = lessonWith(ALL, where === 'fill-in' ? { status: 'ended', endedAt } : {});
      status.online = true;
      try {
        if (where === 'fill-in') {
          queryClient.setQueryData(lessonFillInKey('lesson-1'), fillInData(lesson));
          queryClient.setQueryData(secretFillInKey('lesson-1'), { state: secret, reveal });
          wrap(locale, <LateEndLesson lessonId="lesson-1" onClose={() => {}} onSaved={() => {}} />);
          // Reopened from this device's stored draft in a separate test below. Type here to exercise immediate refusal.
          fireEvent.click(screen.getByRole('radio', { name: m['secret.outcome.goal_met'] }));
        } else {
          seed(lesson);
          wrap(locale, <Host lesson={lesson} initialDraft={draftSteps} live={where === 'display'} />);
          press(m['lesson.toCover']);
          press(m['lesson.cover.continue']);
        }
        const path = where === 'display' ? '/api/classroom/lessons/:lessonId/secret' : '/api/teacher/lessons/:lessonId/fill-in/secret';
        if (where === 'ended display') replies.set('/api/classroom/lessons/:lessonId/secret', { state: secret, reveal });
        replies.set(path, { state: secret, reveal: savedReveal });
        const save = where === 'fill-in' ? m['common.save'] : m['lesson.saveAndEnd'];
        press(save);
        await waitFor(() => expect(queued).toHaveLength(1));
        await refuse('SECRET_ANSWER_CHANGED');
        let card = await screen.findByTestId('secret-answer-review');
        expect(card.textContent).toContain('New saved note');
        const name = reveal.selections[0]!.student.fullName;
        expect(within(card).getByRole('button', { name: m['secret.review.useSavedFor'].replace('{name}', name) })).toBeTruthy();
        const firstCard = card.closest('li');
        fireEvent.click(within(card).getByRole('button', { name: m['secret.review.keepMineFor'].replace('{name}', name) }));
        expect(document.activeElement).toBe(firstCard);
        expect(screen.queryByTestId('secret-answer-review')).toBeNull();
        press(save);
        await waitFor(() => expect(queued).toHaveLength(2));
        expect(queued[1]!.payload.steps.secretStudents.outcomes[0]).toMatchObject({ selectionId: 'sel-1', expectedRevision: 'new', outcome: 'goal_met' });

        // A third write after the explicit choice needs a fresh choice; none was granted for this revision.
        replies.set(path, { state: secret, reveal: { ...savedReveal, selections: [{ ...savedReveal.selections[0]!, answerRevision: 'newer', note: 'Third note' }] } });
        await refuse('SECRET_ANSWER_CHANGED', 'op-2');
        card = await screen.findByTestId('secret-answer-review');
        expect(card.textContent).toContain('Third note');
        const secondCard = card.closest('li');
        fireEvent.click(within(card).getByRole('button', { name: m['secret.review.useSavedFor'].replace('{name}', name) }));
        expect(document.activeElement).toBe(secondCard);
        expect(screen.getByDisplayValue('Third note')).toBeTruthy();
        press(save);
        await waitFor(() => expect(queued).toHaveLength(3));
        expect(queued[2]!.payload.steps.secretStudents.outcomes).toEqual([]);
        if (where !== 'fill-in') expect(queued[2]!.payload.steps.reflection).toEqual(draftSteps.reflection);
      } finally {
        status.online = false;
      }
    });

    it.each([false, true])('reopens a running lesson with a kept draft or a neutral teacher-menu note (R1; same visit: %s)', async (sameVisit) => {
      const lesson = lessonWith(ALL);
      const rejected: OutboxOp[] = [{ opId: 'keep', type: 'lesson.end', lessonId: lesson.id, contextId: context.id,
        ownerId: 'teacher', clientTime: endedAt, state: 'rejected', attempts: 1, createdAt: endedAt, payload: { steps: draftSteps },
        error: { code: 'CONFLICT', message: 'refused', reason: 'END_STEP_DISABLED', step: 'secretStudents' } }];
      if (sameVisit) endsOfThisVisit.add('keep');
      seed(lesson);
      const recovered = refusedEndsOnDisplay(rejected, context.id, lesson.id);
      wrap(locale, <Host lesson={lesson} initialDraft={recovered.draft} keptInTeacherMenu={!recovered.restored.includes('keep')} />);
      press(m['lesson.toCover']);
      expect(flow().innerHTML).not.toContain('Draft note');
      expect(screen.queryByTestId('end-kept-in-teacher-menu')?.textContent ?? null).toBe(sameVisit ? null : m['lessonFillIn.keptInTeacherMenu']);
      press(m['lesson.cover.continue']);
      expect(Boolean(screen.queryByDisplayValue('Draft note'))).toBe(sameVisit);
      expect(Boolean(screen.queryByDisplayValue('Keep my reflection'))).toBe(sameVisit);
    });

    it('LES-3: offers Finish later again on the cover after a refused Finish later', async () => {
      const lesson = lessonWith(ALL);
      seed(lesson);
      status.online = true;
      try {
        wrap(locale, <Host lesson={lesson} initialDraft={{ secretStudents: draftSteps.secretStudents }} />);
        press(m['lesson.toCover']);
        press(m['lesson.cover.later']);
        await waitFor(() => expect(queued).toHaveLength(1));
        await refuse('END_STEP_DISABLED', 'op-1', 'secretStudents');
        await screen.findByRole('alert');
        press(m['lesson.cover.later']);
        await waitFor(() => expect(queued).toHaveLength(2));
        expect(queued[1]!.payload.steps.reflection).toBeNull();
      } finally {
        status.online = false;
      }
    });

    it('LES-4: only older-visit ends cause the earlier save notice', () => {
      const op = { opId: 'here', contextId: context.id, lessonId: 'lesson-1', type: 'lesson.end' } as OutboxOp;
      endsOfThisVisit.add(op.opId);
      expect(hasEarlierRefusedEnd([op], context.id, 'lesson-1')).toBe(false);
      expect(hasEarlierRefusedEnd([op, { ...op, opId: 'older' }], context.id, 'lesson-1')).toBe(true);
    });

    it('LES-3: retry tells the teacher which steps were skipped, and clears the message on lock', async () => {
      function Toasts() {
        return useToasts().map((toast) => <p key={toast.id}>{toast.message}</p>);
      }
      queryClient.setQueryData(LESSON_NOTICES_KEY, { running: [], autoEnded: [], toFinish: [] });
      wrap(locale, <><LessonNotices /><Toasts /></>);
      await act(async () => {
        for (const fn of successListeners) fn({ type: 'lesson.end' } as OutboxOp, {
          opId: 'retried', ok: true, replayed: false, result: { notApplied: ['reflection'] },
        });
      });
      const notice = m['summary.notApplied'].replace('{steps}', m['reflection.title']);
      expect(screen.getByText(notice)).toBeTruthy();
      act(clearSensitiveToasts);
      expect(screen.queryByText(notice)).toBeNull();
    });

    it('Save without these answers repeats Finish later without closing the teacher part (R7)', async () => {
      const lesson = lessonWith(ALL);
      seed(lesson);
      status.online = true;
      try {
        wrap(locale, <Host lesson={lesson} initialDraft={{ secretStudents: draftSteps.secretStudents }} />);
        press(m['lesson.toCover']);
        press(m['lesson.cover.later']);
        await waitFor(() => expect(queued).toHaveLength(1));
        expect(queued[0]!.payload.steps.reflection).toBeNull();
        await refuse('END_STEP_DISABLED', 'op-1', 'secretStudents');
        await screen.findByRole('alert');
        press(m['lesson.cover.continue']);
        press(m['lesson.endOmit']);
        press(m['lesson.endOmit']);
        await waitFor(() => expect(queued).toHaveLength(2));
        expect(queued[1]!.payload.steps.reflection).toBeNull();
        expect(queued[1]!.payload.steps).not.toHaveProperty('secretStudents');
      } finally {
        status.online = false;
      }
    });

    it('only the teacher part says held results will go with Save when the running round disappears (R8)', () => {
      const lesson = lessonWith(ALL);
      seed(lesson, { secret: null });
      wrap(locale, <Host lesson={lesson} initialDraft={draftSteps} live={false} />);
      expect(flow().textContent).not.toContain(m['secret.keptForSave']);
      press(m['lesson.toCover']);
      expect(flow().textContent).not.toContain(m['secret.keptForSave']);
      press(m['lesson.cover.continue']);
      expect(screen.getByText(m['secret.keptForSave'])).toBeTruthy();
      expect(screen.queryByText(m['secret.noneThisLesson'])).toBeNull();
    });

    it('reopens a refused end from the teacher menu instead of blindly resending it (L1)', async () => {
      const lesson = lessonWith(ALL, { status: 'ended', endedAt });
      await refuse('SECRET_ANSWER_CHANGED');
      queryClient.setQueryData(LESSON_NOTICES_KEY, { running: [], autoEnded: [], toFinish: [] });
      replies.set('/api/teacher/lessons/:lessonId/fill-in', fillInData(lesson));
      replies.set('/api/teacher/lessons/:lessonId/fill-in/secret', { state: secret, reveal: savedReveal });
      wrap(locale, <LessonNotices />);
      expect(document.body.innerHTML).not.toContain(m['error.SECRET_ANSWER_CHANGED']);
      fireEvent.click(screen.getByRole('button', { name: m['lesson.endReview'] }));
      expect(await screen.findByTestId('secret-answer-review')).toBeTruthy();
      expect(screen.getByDisplayValue('Draft note')).toBeTruthy();
      expect(screen.getByDisplayValue('Keep my reflection')).toBeTruthy();
      expect(retried).toEqual([]);
      expect(queued).toEqual([]);
    });

    it.each([true, false])('LES-3 R9: closed review protects remaining results (can save: %s)', async (canSave) => {
      const lesson = lessonWith(ALL, { status: 'ended', endedAt });
      await refuse('SECRET_ANSWER_CHANGED');
      const source = status.rejected[0]!;
      queryClient.setQueryData(LESSON_NOTICES_KEY, { running: [], autoEnded: [], toFinish: [] });
      replies.set('/api/teacher/lessons/:lessonId/fill-in', fillInData(lesson, { teacherPartOnly: false, closedReview: true, notAvailable: canSave ? [] : ['secretStudents'] }));
      replies.set('/api/teacher/lessons/:lessonId/fill-in/secret', { state: secret, reveal: savedReveal });
      wrap(locale, <LessonNotices />);
      fireEvent.click(screen.getByRole('button', { name: m['lesson.endReview'] }));
      await screen.findByText(m['lessonFillIn.closedReviewUnsavable'].replace('{steps}', canSave ? m['reflection.title'] : `${m['secret.endTitle']}, ${m['reflection.title']}`));
      if (canSave) {
        expect(screen.getByText(m['lessonFillIn.saveResultsFirst'])).toBeTruthy();
        expect(screen.queryByRole('button', { name: m['lessonFillIn.deleteKept'] })).toBeNull();
        expect(dismissed).toEqual([]);
        return;
      }
      fireEvent.click(screen.getByRole('button', { name: m['lessonFillIn.deleteKept'] }));
      expect(dismissed).toEqual([]);
      expect(screen.getByText(m['lessonFillIn.deleteKeptConfirm'])).toBeTruthy();
      skew += PRESS_GUARD_MS;
      fireEvent.click(screen.getByRole('button', { name: m['lessonFillIn.deleteKept'] }));
      await waitFor(() => expect(dismissed).toEqual([source.opId]));
      expect(queued).toEqual([]);
    });

    it('a closed-lesson review shows only the results and can resolve a revision conflict (R4)', async () => {
      const lesson = lessonWith(ALL, { status: 'ended', endedAt });
      await refuse('SECRET_ANSWER_CHANGED');
      queryClient.setQueryData(LESSON_NOTICES_KEY, { running: [], autoEnded: [], toFinish: [] });
      replies.set('/api/teacher/lessons/:lessonId/fill-in', fillInData(lesson, { teacherPartOnly: false, closedReview: true }));
      replies.set('/api/teacher/lessons/:lessonId/fill-in/secret', { state: secret, reveal: savedReveal });
      wrap(locale, <LessonNotices />);
      fireEvent.click(screen.getByRole('button', { name: m['lesson.endReview'] }));
      const review = await screen.findByTestId('secret-answer-review');
      expect(screen.getByDisplayValue('Draft note')).toBeTruthy();
      expect(screen.queryByDisplayValue('Keep my reflection')).toBeNull();
      expect(flow().querySelector('[data-step="lessonGoal"]')).toBeNull();
      expect(flow().querySelector('[data-step="reflection"]')).toBeNull();
      const name = reveal.selections[0]!.student.fullName;
      fireEvent.click(within(review).getByRole('button', { name: m['secret.review.keepMineFor'].replace('{name}', name) }));
      press(m['common.save']);
      await waitFor(() => expect(queued).toHaveLength(1));
      expect(queued[0]!.payload.steps.secretStudents.outcomes[0]).toMatchObject({ selectionId: 'sel-1', expectedRevision: 'new' });
    });

    it.each(['running', 'waiting'] as const)('asks before saving without a hidden step (L2, %s)', async (where) => {
      const lesson = lessonWith(['reflection'], where === 'waiting' ? { status: 'ended', endedAt } : {});
      const reason = where === 'waiting' ? 'END_STEP_UNAVAILABLE' : 'END_STEP_DISABLED';
      status.online = true;
      try {
        if (where === 'waiting') {
          await refuse(reason, 'refused-earlier', 'secretStudents');
          queryClient.setQueryData(lessonFillInKey('lesson-1'), fillInData(lesson));
          wrap(locale, <LateEndLesson lessonId="lesson-1" onClose={() => {}} onSaved={() => {}} />);
        } else {
          seed(lesson);
          wrap(locale, <Host lesson={lesson} initialDraft={draftSteps} />);
          press(m['lesson.cover.continue']);
          press(m['lesson.saveAndEnd']);
          await waitFor(() => expect(queued).toHaveLength(1));
          expect(queued[0]!.payload.steps).toHaveProperty('secretStudents');
          await refuse(reason, 'op-1', 'secretStudents');
        }
        expect((await screen.findByRole('alert')).textContent).toContain(m[`error.${reason}`]);
        const sent = queued.length;
        press(m['lesson.endOmit']);
        expect(screen.getByTestId('inline-confirm').textContent).toContain(m['lesson.endOmitConfirm'].replace('{step}', m['secret.endTitle']));
        press(m['common.cancel']);
        expect(queued).toHaveLength(sent);
        press(m['lesson.endOmit']);
        press(m['lesson.endOmit']);
        await waitFor(() => expect(queued).toHaveLength(sent + 1));
        expect(queued.at(-1)!.payload.steps).toEqual({ reflection: draftSteps.reflection });
      } finally {
        status.online = false;
      }
    });

    it('keeps the reason and review controls out of the cover and class DOM (L4)', async () => {
      const lesson = lessonWith(ALL);
      seed(lesson);
      const secretOnly = { secretStudents: draftSteps.secretStudents };
      status.online = true;
      try {
        wrap(locale, <Host lesson={lesson} initialDraft={secretOnly} />);
        press(m['lesson.toCover']);
        press(m['lesson.cover.later']);
        await waitFor(() => expect(queued).toHaveLength(1));
        replies.set('/api/classroom/lessons/:lessonId/secret', { state: secret, reveal: savedReveal });
        await refuse('SECRET_ANSWER_CHANGED');
        const neutral = async () => {
          expect((await screen.findByRole('alert')).textContent).toBe(m['lesson.endReviewTeacherPart']);
          for (const value of [m['error.SECRET_ANSWER_CHANGED'], m['secret.review.keepMine'], m['secret.review.useSaved'], 'Draft note', 'New saved note']) {
            expect(flow().innerHTML).not.toContain(value);
            expect(within(flow()).queryByRole('button', { name: value })).toBeNull();
          }
          expect(calls).not.toContain('/api/classroom/lessons/:lessonId/secret');
        };
        await neutral();
        press(m['lesson.toClassPart']);
        await neutral();
        press(m['lesson.toCover']);
        press(m['lesson.cover.continue']);
        expect(await screen.findByTestId('secret-answer-review')).toBeTruthy();
      } finally {
        status.online = false;
      }
    });

    it('Celebrate sends only the celebration patch, even when the display has no result (B3)', async () => {
      const lesson = lessonWith(ALL);
      seed(lesson);
      queryClient.setQueryData(secretKey('lesson-1'), { state: secret, reveal: { ...reveal, selections: [{ ...reveal.selections[0]!, outcome: null, note: null }] } });
      wrap(locale, <Host lesson={lesson} />);
      fireEvent.click(within(flow()).getByRole('switch'));
      await waitFor(() => expect(queued).toEqual([{
        type: 'secret.recordOutcome', payload: { contextId: 'ctx-3a', lessonId: 'lesson-1', selectionId: 'sel-1', celebration: true },
      }]));
    });

    it('Finish later sends the class part with the teacher step left, also offline', async () => {
      const lesson = lessonWith(ALL);
      seed(lesson);
      const onQueued = vi.fn();
      wrap(locale, <Host lesson={lesson} onQueued={onQueued} />);
      fireEvent.click(screen.getByRole('radio', { name: m['lessonGoals.outcome.partly'] }));
      press(m['lesson.toCover']);
      press(m['lesson.cover.later']);
      await waitFor(() => expect(onQueued).toHaveBeenCalledTimes(1));
      expect(queued).toEqual([{ type: 'lesson.end', payload: { contextId: 'ctx-3a', lessonId: 'lesson-1', steps: { secretStudents: {}, lessonGoal: { outcome: 'partly' }, reflection: null } } }]);
    });

    it('keeps a result and unblurred note with Finish later, not separate commands (BC1)', async () => {
      const lesson = lessonWith(ALL);
      seed(lesson);
      const result = { ...reveal.selections[0]!, answerRevision: 'seen-at-first-edit' };
      queryClient.setQueryData(secretKey('lesson-1'), { state: secret, reveal: { ...reveal, selections: [result] } });
      wrap(locale, <Host lesson={lesson} />);
      press(m['lesson.toCover']);
      press(m['lesson.cover.continue']);
      skew += PRESS_GUARD_MS;
      const goalMet = screen.getByRole('radio', { name: m['secret.outcome.goal_met'] });
      fireEvent.click(goalMet);
      expect(goalMet.getAttribute('aria-checked')).toBe('true');
      await act(async () => queryClient.setQueryData(secretKey('lesson-1'), { state: secret, reveal: { ...reveal, selections: [{ ...result, answerRevision: 'changed-while-open' }] } }));
      fireEvent.change(within(flow().querySelector('[data-step="secretStudents"]')!).getByLabelText(m['secret.note']), { target: { value: 'Typed offline' } });
      expect(queued).toEqual([]);
      press(m['lesson.toClassPart']);
      press(m['lesson.toCover']);
      expect(flow().innerHTML).not.toContain('Typed offline');
      press(m['lesson.cover.later']);
      await waitFor(() => expect(queued.map((q) => q.type)).toEqual(['lesson.end']));
      expect(queued[0]!.payload.steps).toMatchObject({
        secretStudents: { outcomes: [{ selectionId: 'sel-1', expectedRevision: 'seen-at-first-edit', outcome: 'goal_met', note: 'Typed offline' }] },
        reflection: null,
      });
    });

    it('the teacher area offers the teacher part only, until when, and saves it with the same command', async () => {
      const lesson = lessonWith(ALL, { status: 'ended', endedAt });
      queryClient.setQueryData(lessonFillInKey('lesson-1'), { state: state(lesson), contextId: 'ctx-3a', className: '3-A', subjectName: context.subjectName, timezone: tz, endedAt, fillInUntil: Date.UTC(2026, 10, 9, 21, 0), notAvailable: [], teacherPartOnly: true });
      queryClient.setQueryData(secretFillInKey('lesson-1'), { state: secret, reveal: { ...reveal, selections: [{ ...reveal.selections[0]!, outcome: null, note: null }] } });
      wrap(locale, <LateEndLesson lessonId="lesson-1" onClose={() => {}} onSaved={() => {}} />);
      const until = locale === 'en' ? 'Monday 9 November' : '9 Kasım Pazartesi';
      expect(screen.getByTestId('end-lesson-fill-in').textContent).toBe(m['lessonFillIn.laterIntro'].replace('{time}', '14:00').replace('{until}', until));
      expect([...flow().querySelectorAll('[data-step]')].map((x) => x.getAttribute('data-step'))).toEqual(['secretStudents', 'reflection']);
      expect(within(flow()).queryByRole('button', { name: m['lesson.toClassPart'] })).toBeNull();
      fireEvent.click(screen.getByRole('radio', { name: m['secret.outcome.goal_met'] }));
      fireEvent.click(screen.getByRole('radio', { name: m['reflection.rating.3'] }));
      expect(queued).toEqual([]);
      press(m['common.save']);
      await waitFor(() => expect(queued.map((q) => q.type)).toEqual(['lesson.end']));
      const steps = queued[0]!.payload.steps;
      expect(steps.reflection).toEqual({ rating: 3, note: null });
      expect(steps.secretStudents).toEqual({ outcomes: [{ selectionId: 'sel-1', outcome: 'goal_met' }] });
      expect(queued[0]!.payload.fillIn).toBe(true);
      // Sent at last and refused, because the screen was locked by then: the reason and the answers, not "saved".
      expect(await screen.findByTestId('lesson-fill-in-queued')).toBeTruthy();
      await act(async () => {
        status.rejected = [{ opId: 'op-1', error: { code: 'CONFLICT', reason: 'LESSON_FILL_IN_LOCKED' } }];
        for (const fn of [...listeners]) fn();
      });
      expect((await screen.findByRole('alert')).textContent).toContain(m['error.LESSON_FILL_IN_LOCKED']);
      expect(screen.getByRole('radio', { name: m['reflection.rating.3'] }).getAttribute('aria-checked')).toBe('true');
      expect(document.activeElement).toBe(screen.getByTestId('end-lesson-refused'));
      // The PIN right there: the answers never leave the page, and the same save goes out again.
      fireEvent.click(screen.getByRole('button', { name: m['lessonFillIn.unlockSave'] }));
      const dialog = await screen.findByTestId('pin-dialog');
      fireEvent.change(within(dialog).getByLabelText(m['pin.enter']), { target: { value: '2468' } });
      fireEvent.click(within(dialog).getByRole('button', { name: m['pin.unlock'] }));
      await waitFor(() => expect(queued).toHaveLength(2));
      expect(calls).toContain('/api/auth/pin/unlock');
      expect(queued[1]).toEqual(queued[0]);
    });

    it('a lesson that ended by itself is filled in under the same rule: refused while locked, the answers stay, Unlock and save sends all of them again (D-230)', async () => {
      const lesson = lessonWith(ALL, { status: 'ended', endedAt });
      queryClient.setQueryData(lessonFillInKey('lesson-1'), { state: state(lesson), contextId: 'ctx-3a', className: '3-A', subjectName: context.subjectName, timezone: tz, endedAt, fillInUntil: Date.UTC(2026, 10, 9, 21, 0), notAvailable: [], teacherPartOnly: false });
      queryClient.setQueryData(secretFillInKey('lesson-1'), { state: secret, reveal: { ...reveal, selections: [{ ...reveal.selections[0]!, outcome: null, note: null }] } });
      status.online = true;
      try {
        wrap(locale, <LateEndLesson lessonId="lesson-1" onClose={() => {}} onSaved={() => {}} />);
        fireEvent.click(screen.getByRole('radio', { name: m['secret.outcome.goal_met'] }));
        fireEvent.click(screen.getByRole('radio', { name: m['lessonGoals.outcome.partly'] }));
        fireEvent.click(screen.getByRole('radio', { name: m['reflection.rating.3'] }));
        press(m['lesson.saveAndEnd']);
        await waitFor(() => expect(queued).toHaveLength(1));
        expect(queued[0]!.payload).toEqual({
          contextId: 'ctx-3a', lessonId: 'lesson-1', fillIn: true,
          steps: { secretStudents: { outcomes: [{ selectionId: 'sel-1', outcome: 'goal_met' }] }, lessonGoal: { outcome: 'partly' }, reflection: { rating: 3, note: null } },
        });
        await act(async () => {
          await Promise.resolve();
          status.rejected = [{ opId: 'op-1', error: { code: 'CONFLICT', reason: 'LESSON_FILL_IN_LOCKED' } }];
          for (const fn of [...listeners]) fn();
        });
        expect((await screen.findByRole('alert')).textContent).toContain(m['error.LESSON_FILL_IN_LOCKED']);
        for (const name of [m['secret.outcome.goal_met'], m['lessonGoals.outcome.partly'], m['reflection.rating.3']]) expect(screen.getByRole('radio', { name }).getAttribute('aria-checked'), name).toBe('true');
        fireEvent.click(screen.getByRole('button', { name: m['lessonFillIn.unlockSave'] }));
        const dialog = await screen.findByTestId('pin-dialog');
        fireEvent.change(within(dialog).getByLabelText(m['pin.enter']), { target: { value: '2468' } });
        fireEvent.click(within(dialog).getByRole('button', { name: m['pin.unlock'] }));
        await waitFor(() => expect(queued).toHaveLength(2));
        expect(queued[1]).toEqual(queued[0]);
      } finally {
        status.online = false;
      }
    });

    it('the fill-in page opens with the answers of a refused save that is still on this device, so Save never replaces them by an empty form', async () => {
      const lesson = lessonWith(ALL, { status: 'ended', endedAt });
      queryClient.setQueryData(lessonFillInKey('lesson-1'), { state: state(lesson), contextId: 'ctx-3a', className: '3-A', subjectName: context.subjectName, timezone: tz, endedAt, fillInUntil: Date.UTC(2026, 10, 9, 21, 0), notAvailable: [], teacherPartOnly: true });
      queryClient.setQueryData(secretFillInKey('lesson-1'), { state: secret, reveal: { ...reveal, selections: [{ ...reveal.selections[0]!, outcome: null, note: null }] } });
      const entry = (lessonId: string, rating: number) => ({
        opId: `op-${lessonId}`, type: 'lesson.end', lessonId, contextId: 'ctx-3a', error: { code: 'CONFLICT', reason: 'LESSON_FILL_IN_LOCKED' },
        payload: { steps: { secretStudents: { outcomes: [{ selectionId: 'sel-1', outcome: 'goal_met', note: 'Kept note' }] }, reflection: { rating, note: null } } },
      });
      status.rejected = [entry('lesson-1', 2), entry('lesson-2', 4)];
      wrap(locale, <LateEndLesson lessonId="lesson-1" onClose={() => {}} onSaved={() => {}} />);
      expect(screen.getByRole('radio', { name: m['secret.outcome.goal_met'] }).getAttribute('aria-checked')).toBe('true');
      expect(screen.getByRole('radio', { name: m['reflection.rating.2'] }).getAttribute('aria-checked')).toBe('true');
      expect(screen.getByDisplayValue('Kept note')).toBeTruthy();
      press(m['common.save']);
      await waitFor(() => expect(queued).toHaveLength(1));
      expect(queued[0]!.payload.steps).toMatchObject({ secretStudents: { outcomes: [{ selectionId: 'sel-1', outcome: 'goal_met', note: 'Kept note' }] }, reflection: { rating: 2, note: null } });
    });

    it('a Finish later refused after typed answers never hides them: the fill-in page takes each step from the newest save that answers it', async () => {
      const lesson = lessonWith(ALL, { status: 'ended', endedAt });
      queryClient.setQueryData(lessonFillInKey('lesson-1'), { state: state(lesson), contextId: 'ctx-3a', className: '3-A', subjectName: context.subjectName, timezone: tz, endedAt, fillInUntil: Date.UTC(2026, 10, 9, 21, 0), notAvailable: [], teacherPartOnly: true });
      queryClient.setQueryData(secretFillInKey('lesson-1'), { state: secret, reveal: { ...reveal, selections: [{ ...reveal.selections[0]!, outcome: null, note: null }] } });
      const entry = (opId: string, seq: number, madeSeq: number | undefined, steps: unknown) => ({ opId, seq, madeSeq, type: 'lesson.end', lessonId: 'lesson-1', contextId: 'ctx-3a', error: { code: 'CONFLICT', reason: 'LESSON_FILL_IN_LOCKED' }, payload: { steps } });
      const typed = { secretStudents: { outcomes: [{ selectionId: 'sel-1', outcome: 'goal_met', note: 'Kept note' }] }, reflection: { rating: 2, note: 'Old words' } };
      for (const rejected of [
        [entry('typed', 1, undefined, typed), entry('later', 2, undefined, { secretStudents: {}, lessonGoal: { outcome: 'partly' }, reflection: null })],
        // A retried save has the higher `seq`, but it was made first.
        [entry('later', 2, undefined, { secretStudents: {}, reflection: null }), entry('typed', 3, 1, typed)],
      ]) {
        queued.length = 0;
        status.rejected = rejected;
        wrap(locale, <LateEndLesson lessonId="lesson-1" onClose={() => {}} onSaved={() => {}} />);
        expect(screen.getByRole('radio', { name: m['reflection.rating.2'] }).getAttribute('aria-checked')).toBe('true');
        press(m['common.save']);
        await waitFor(() => expect(queued).toHaveLength(1));
        expect(queued[0]!.payload.steps).toMatchObject(typed);
        cleanup();
      }
    });

    it.each(['waiting', 'auto-ended'] as const)('Try again in the teacher menu asks for the PIN and resends the display draft (%s)', async (where) => {
      status.rejected = [{ opId: 'op-9', type: 'lesson.end', lessonId: 'lesson-1', contextId: 'ctx-3a', payload: { steps: draftSteps }, error: { code: 'CONFLICT', reason: 'LESSON_FILL_IN_LOCKED' } }];
      const notice = { lessonId: 'lesson-1', contextId: 'ctx-3a', className: '3-A', subjectName: context.subjectName, localDate: '2026-11-06', startedAt: endedAt - 3600_000, endedAt, fillInUntil: Date.UTC(2026, 10, 9, 21), timezone: tz };
      queryClient.setQueryData(LESSON_NOTICES_KEY, { running: [], autoEnded: where === 'auto-ended' ? [notice] : [], toFinish: where === 'waiting' ? [notice] : [] });
      wrap(locale, <LessonNotices />);
      fireEvent.click(screen.getByRole('button', { name: m['attention.retry'] }));
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        status.rejected = [{ ...status.rejected[0]!, opId: 'op-9-again' }];
        for (const fn of [...listeners]) fn();
      });
      const dialog = await screen.findByTestId('pin-dialog');
      fireEvent.change(within(dialog).getByLabelText(m['pin.enter']), { target: { value: '2468' } });
      fireEvent.click(within(dialog).getByRole('button', { name: m['pin.unlock'] }));
      await waitFor(() => expect(retried).toEqual(['op-9', 'op-9-again']));
    });

    it('a save refused on a locked screen: the class display has one calm line with nothing to press and nothing private; the teacher menu sends or deletes it', () => {
      status.rejected = [
        {
          opId: 'op-9', type: 'lesson.end', lessonId: 'lesson-1', contextId: 'ctx-3a', error: { code: 'CONFLICT', reason: 'LESSON_FILL_IN_LOCKED' },
          payload: { steps: { secretStudents: { outcomes: [{ selectionId: 'sel-1', outcome: 'goal_met', note: NOTE }] }, reflection: { rating: 1, note: 'A private remark' } } },
        },
        { opId: 'op-8', type: 'counter.add', lessonId: 'lesson-1', contextId: 'ctx-3a', error: { code: 'CONFLICT', reason: 'LESSON_ENDED' } },
      ];
      wrap(
        locale,
        <>
          <OutboxAttentionTray />
          <OutboxLockedNote text={m['lessonFillIn.lockedBoard']} />
        </>,
      );
      const line = screen.getByTestId('outbox-locked-note');
      expect(line.textContent).toBe(m['lessonFillIn.lockedBoard']);
      expect(line.querySelector('button, a')).toBeNull();
      // The other entry keeps its own two buttons; the locked one has none anywhere.
      expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([m['attention.retry'], m['attention.dismiss']]);
      for (const p of [...PRIVATE, 'A private remark', 'Ece Deniz Kaya', 'sel-1', 'goal_met']) expect(document.body.innerHTML).not.toContain(p);
      cleanup();

      const notice = { lessonId: 'lesson-1', contextId: 'ctx-3a', className: '3-A', subjectName: context.subjectName, localDate: '2026-11-06', startedAt: endedAt - 3600_000, endedAt, fillInUntil: Date.UTC(2026, 10, 9, 21, 0), timezone: tz };
      queryClient.setQueryData(LESSON_NOTICES_KEY, { running: [], autoEnded: [], toFinish: [notice] });
      wrap(locale, <LessonNotices />);
      const own = screen.getByText(m['lessonFillIn.lockedRetry']).closest('li')!;
      expect(own.textContent).toContain(`3-A · ${context.subjectName[locale]}`);
      expect(document.body.innerHTML).not.toContain('A private remark');
      // Only the lesson's own entry: the other one belongs to the classroom screen.
      expect(screen.getAllByRole('button', { name: m['attention.retry'] })).toHaveLength(1);
      fireEvent.click(within(own).getByRole('button', { name: m['attention.retry'] }));
      expect(retried).toEqual(['op-9']);
      // Deleting says so, asks first, and Cancel keeps it.
      expect(within(own).queryByRole('button', { name: m['attention.dismiss'] })).toBeNull();
      fireEvent.click(within(own).getByRole('button', { name: m['lessonFillIn.deleteKept'] }));
      expect(within(own).getByTestId('inline-confirm').textContent).toContain(m['lessonFillIn.deleteKeptConfirm']);
      // No Try again beside the question: it would slide under the second tap of a double tap and send instead.
      const retry = () => within(own).queryByRole('button', { name: m['attention.retry'] });
      expect(retry()).toBeNull();
      skew += PRESS_GUARD_MS;
      fireEvent.click(within(own).getByRole('button', { name: m['common.cancel'] }));
      expect(dismissed).toEqual([]);
      expect(retry()).toBeTruthy();
      // The second tap never answers the question by itself; a later press does, and Try again stays away.
      fireEvent.click(within(own).getByRole('button', { name: m['lessonFillIn.deleteKept'] }));
      fireEvent.click(within(own).getByRole('button', { name: m['lessonFillIn.deleteKept'] }));
      expect(dismissed).toEqual([]);
      expect(within(own).getByTestId('inline-confirm')).toBeTruthy();
      skew += PRESS_GUARD_MS;
      fireEvent.click(within(own).getByRole('button', { name: m['lessonFillIn.deleteKept'] }));
      expect(dismissed).toEqual(['op-9']);
      expect(retry()).toBeNull();
    });

    it('the teacher menu names a waiting teacher part, opens it, and Leave it empty asks first, then hides it', async () => {
      const notice = { lessonId: 'lesson-1', contextId: 'ctx-3a', className: '3-A', subjectName: context.subjectName, localDate: '2026-11-06', startedAt: endedAt - 3600_000, endedAt, fillInUntil: Date.UTC(2026, 10, 9, 21, 0), timezone: tz };
      queryClient.setQueryData(LESSON_NOTICES_KEY, { running: [], autoEnded: [], toFinish: [notice] });
      wrap(locale, <LessonNotices />);
      const box = screen.getByTestId('lesson-notice-to-finish');
      expect(screen.getByTestId('lesson-notices-to-finish').textContent).toContain(m['lessonNotice.toFinishTitle']);
      expect(box.textContent).toContain(locale === 'en' ? 'Monday 9 November' : '9 Kasım Pazartesi');
      expect(JSON.parse(within(box).getByRole('link', { name: m['lessonNotice.finish'] }).getAttribute('data-search')!)).toEqual({ fillIn: 'lesson-1' });
      fireEvent.click(within(box).getByRole('button', { name: m['lessonNotice.leaveEmpty'] }));
      expect(within(box).getByTestId('inline-confirm').textContent).toContain(m['lessonNotice.leaveEmptyConfirm']);
      expect(document.activeElement!.textContent).toBe(m['common.cancel']);
      fireEvent.click(within(box).getByRole('button', { name: m['common.cancel'] }));
      expect(within(box).queryByTestId('inline-confirm')).toBeNull();
      expect(calls).toEqual([]);
      fireEvent.click(within(box).getByRole('button', { name: m['lessonNotice.leaveEmpty'] }));
      fireEvent.click(within(box).getByRole('button', { name: m['lessonNotice.leaveEmpty'] }));
      await waitFor(() => expect(screen.queryByTestId('lesson-notice-to-finish')).toBeNull());
      expect(calls).toEqual(['/api/teacher/lesson-notices/:lessonId/seen']);
    });

    it('several waiting parts share one box; an older server without them does not break the page', () => {
      const notice = (n: number) => ({ lessonId: `lesson-${n}`, contextId: 'ctx-3a', className: `3-${n}`, subjectName: context.subjectName, localDate: '2026-11-06', startedAt: endedAt - 3600_000, endedAt, fillInUntil: Date.UTC(2026, 10, 9, 21, 0), timezone: tz });
      queryClient.setQueryData(LESSON_NOTICES_KEY, { running: [], autoEnded: [], toFinish: [1, 2, 3, 4].map(notice) });
      wrap(locale, <LessonNotices />);
      expect(screen.getAllByRole('status')).toHaveLength(1);
      expect(screen.getAllByTestId('lesson-notice-to-finish')).toHaveLength(4);
      cleanup();
      queryClient.setQueryData(LESSON_NOTICES_KEY, { running: [], autoEnded: [notice(5)] });
      wrap(locale, <LessonNotices />);
      expect(screen.getByTestId('lesson-notice-auto-ended')).toBeTruthy();
      expect(screen.queryByTestId('lesson-notices-to-finish')).toBeNull();
    });

    it('the summary on the class display names the teacher part, never its answers; the teacher area shows them', () => {
      const summary = (teacherPart: LessonSummary['teacherPart']): LessonSummary => ({ id: 'lesson-1', contextId: 'ctx-3a', status: 'ended', className: '3-A', subjectName: context.subjectName, localDate: '2026-11-06', startedAt: endedAt - 3600_000, endedAt, routineName: {}, stageCount: 0, stageReached: 0, attendance: null, teacherPart, lessonGoal: null, autoEnded: false });
      const own: TeacherLessonSummary = { ...summary('saved'), reflection: { rating: 1, note: 'A private remark' } };
      const view = (s: LessonSummary, audience?: 'teacher') => {
        cleanup();
        queryClient.clear();
        queryClient.setQueryData(teacherSummaryKey('lesson-1'), own);
        wrap(locale, <LessonSummaryView lessonId="lesson-1" timezone={tz} initial={s} onDone={() => {}} {...(audience ? { audience } : {})} />);
        return screen.getByTestId('lesson-summary').textContent!;
      };
      for (const state of ['saved', 'waiting', 'closed'] as const) {
        const text = view(summary(state));
        expect(text).toContain(m[`summary.teacherPart.${state}`]);
        expect(text).not.toContain('A private remark');
        expect(text).not.toContain(m['reflection.rating.1']);
      }
      const partial = { ...summary('saved'), notApplied: ['secretStudents'] };
      const classSummary = view(partial);
      expect(classSummary).toContain(m['summary.partiallySaved']);
      expect(classSummary).not.toContain(m['summary.secretNotSaved']);
      expect(view(partial, 'teacher')).toContain(m['summary.secretNotSaved']);
      expect(view(summary('saved'), 'teacher')).toContain('A private remark');
      expect(screen.getByTestId('lesson-summary').textContent).toContain(m['reflection.rating.1']);
      // A lock clears the teacher area's copy; nothing private is under a classroom key.
      purgeSensitive(queryClient);
      expect(queryClient.getQueryData(teacherSummaryKey('lesson-1'))).toBeUndefined();
      expect(JSON.stringify(queryClient.getQueryCache().getAll().map((q) => q.state.data ?? null))).not.toContain('A private remark');
    });
  });
}

describe('a part without a step is skipped (CFG-1)', () => {
  for (const [locale, m] of [['en', en], ['tr', tr]] as const) {
    it(`no class step: the cover first, without a way to a class part, with Finish later; a typed note is behind it again when reopened (${locale})`, async () => {
      const lesson = lessonWith(['reflection']);
      seed(lesson);
      wrap(locale, <Host lesson={lesson} />);
      expect(flow().getAttribute('data-part')).toBe('cover');
      expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(m['lesson.cover.almost']);
      expect(screen.queryByTestId('end-cover-open')).toBeNull();
      expect(within(flow()).queryByRole('button', { name: m['lesson.toClassPart'] })).toBeNull();
      expect(flow().textContent).not.toContain(m['lesson.cover.laterHintClass']);
      // The second tap of a double tap on End lesson does not end it.
      pressAtOnce(m['lesson.cover.later']);
      expect(queued).toEqual([]);
      press(m['lesson.cover.continue']);
      expect(flow().textContent).toContain(m['lesson.teacherPart.note']);
      expect(within(flow()).queryByRole('button', { name: m['lesson.toClassPart'] })).toBeNull();
      expect(within(flow()).getByRole('button', { name: m['lesson.saveAndEnd'] })).toBeTruthy();
      skew += PRESS_GUARD_MS;
      fireEvent.change(within(flow()).getByRole('textbox'), { target: { value: 'A private remark' } });
      fireEvent.click(screen.getByRole('button', { name: 'switch class' }));
      fireEvent.click(screen.getByRole('button', { name: 'switch class' }));
      expect(flow().getAttribute('data-part')).toBe('cover');
      expect(document.body.innerHTML).not.toContain('A private remark');
      press(m['lesson.cover.continue']);
      expect((within(flow()).getByRole('textbox') as HTMLInputElement).value).toBe('A private remark');
    });

    it(`no class step: Finish later ends the lesson with the teacher part left (${locale})`, async () => {
      const lesson = lessonWith(['reflection']);
      seed(lesson);
      wrap(locale, <Host lesson={lesson} />);
      press(m['lesson.cover.later']);
      await waitFor(() => expect(queued.map((q) => q.payload.steps)).toEqual([{ reflection: null }]));
    });
  }

  it('no teacher step: the lesson ends from the class part', async () => {
    const lesson = lessonWith(['lessonGoal']);
    seed(lesson);
    wrap('en', <Host lesson={lesson} />);
    expect(flow().getAttribute('data-part')).toBe('class');
    expect(within(flow()).queryByRole('button', { name: en['lesson.toCover'] })).toBeNull();
    press(en['lesson.saveAndEnd']);
    await waitFor(() => expect(queued.map((q) => q.payload.steps)).toEqual([{ lessonGoal: { outcome: null } }]));
  });

  it('names not shown to the class yet: the teacher part says so and does not name anyone', () => {
    const lesson = lessonWith(ALL);
    seed(lesson, { secret: { ...secret, revealed: false } });
    queryClient.removeQueries({ queryKey: secretKey('lesson-1') });
    wrap('en', <Host lesson={lesson} />);
    press(en['lesson.toCover']);
    press(en['lesson.cover.continue']);
    expect(flow().textContent).toContain(en['secret.notRevealedYet']);
    expect(flow().textContent).not.toContain('Ece Deniz Kaya');
  });
});
