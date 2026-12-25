// @vitest-environment jsdom
/**
 * End Lesson in two parts (D-356; LES-3, LES-4, SEC-3, SEC-5, A11Y): the class part shows only what
 * children may see, a neutral cover follows, then the teacher part. Nothing private is in the DOM or in an
 * accessible name before the teacher part is opened; focus goes to the heading of the new part; drafts
 * survive every move; a part without a step is skipped; Finish later sends the one 'lesson.end' command
 * with the teacher's steps left (null); the teacher area then offers the teacher part only. English and
 * Turkish. Fictional data only.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LessonState, LessonSummary } from '../../src/shared/contracts/lessons.ts';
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
const status = { pending: 0, sending: false, online: false, authPaused: false, rejected: [], otherAccounts: 0, lastSavedAt: null, retryAt: null, failures: 0 };
vi.mock('../../src/client/lib/outbox-client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/outbox-client.ts')>()),
  getOutbox: () => ({
    enqueue: (type: string, payload: unknown) => {
      queued.push({ type, payload });
      return Promise.resolve(`op-${queued.length}`);
    },
    getStatus: () => status,
    subscribe: () => () => {},
    onSuccess: () => () => {},
  }),
  useOutboxStatus: () => status,
}));
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/api.ts')>()),
  call: (ep: { path: string }) => {
    calls.push(ep.path);
    return Promise.resolve({ ok: true });
  },
}));

const { queryClient } = await import('../../src/client/lib/queryClient.ts');
const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');
const { EndLessonFlow, LessonSummaryView } = await import('../../src/client/modules/lessons/EndLesson.tsx');
type Draft = import('../../src/client/modules/lessons/EndLesson.tsx').EndDraft;
type Part = import('../../src/client/modules/lessons/EndLesson.tsx').EndPart;
const { LateEndLesson, lessonFillInKey } = await import('../../src/client/modules/lessons/LateEndLesson.tsx');
const { LessonNotices, LESSON_NOTICES_KEY } = await import('../../src/client/modules/lessons/LessonNotices.tsx');
const { lessonKey } = await import('../../src/client/modules/lessons/lessonClient.ts');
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
function Host({ lesson, live = true, onCancel = () => {}, onQueued = () => {} }: { lesson: LessonState; live?: boolean; onCancel?: () => void; onQueued?: () => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [part, setPart] = useState<Part | undefined>();
  const [shown, setShown] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setShown((v) => !v)}>
        switch class
      </button>
      {shown ? (
        <EndLessonFlow context={context as never} lesson={lesson} live={live} draft={draft} onDraft={(fn) => setDraft((d) => fn(d))} part={part} onPart={(p) => { moves.push(p); setPart(p); }} onCancel={onCancel} onEnded={() => {}} onQueued={onQueued} />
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
const press = (name: string) => fireEvent.click(within(flow()).getByRole('button', { name }));

beforeEach(() => {
  queued.length = 0;
  calls.length = 0;
  moves.length = 0;
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity, refetchInterval: false, refetchOnMount: false } });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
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
      expect(document.getElementById(later.getAttribute('aria-describedby')!)!.textContent).toBe(m['lesson.cover.laterHint']);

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
      fireEvent.click(screen.getByRole('radio', { name: m['reflection.rating.4'] }));
      // Another class and back: this class is where it was.
      fireEvent.click(screen.getByRole('button', { name: 'switch class' }));
      expect(screen.queryByTestId('end-lesson')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'switch class' }));
      expect(flow().getAttribute('data-part')).toBe('teacher');
      press(m['lesson.toClassPart']);
      expect(screen.getByRole('radio', { name: m['lessonGoals.outcome.reached'] }).getAttribute('aria-checked')).toBe('true');
      press(m['lesson.toCover']);
      // What is already filled in cannot be left for later: the cover says so and only goes on.
      expect(within(flow()).queryByRole('button', { name: m['lesson.cover.later'] })).toBeNull();
      expect(flow().textContent).toContain(m['lesson.cover.started']);
      press(m['lesson.cover.continue']);
      expect(screen.getByRole('radio', { name: m['reflection.rating.4'] }).getAttribute('aria-checked')).toBe('true');
      press(m['lesson.saveAndEnd']);
      await waitFor(() => expect(queued.map((q) => q.type)).toEqual(['lesson.end']));
      expect(queued[0]!.payload).toEqual({ contextId: 'ctx-3a', lessonId: 'lesson-1', steps: { secretStudents: {}, lessonGoal: { outcome: 'reached' }, reflection: { rating: 4, note: null } } });
      expect(moves).toEqual(['cover', 'teacher', 'class', 'cover', 'teacher']);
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
      expect(steps.secretStudents).toEqual({ outcomes: [{ selectionId: 'sel-1', outcome: 'goal_met', note: null }] });
    });

    it('the teacher menu names a waiting teacher part, opens it, and Leave it empty hides it', async () => {
      const notice = { lessonId: 'lesson-1', contextId: 'ctx-3a', className: '3-A', subjectName: context.subjectName, localDate: '2026-11-06', startedAt: endedAt - 3600_000, endedAt, fillInUntil: Date.UTC(2026, 10, 9, 21, 0), timezone: tz };
      queryClient.setQueryData(LESSON_NOTICES_KEY, { running: [], autoEnded: [], toFinish: [notice] });
      wrap(locale, <LessonNotices />);
      const box = screen.getByTestId('lesson-notice-to-finish');
      expect(box.textContent).toContain(locale === 'en' ? 'Monday 9 November' : '9 Kasım Pazartesi');
      expect(JSON.parse(within(box).getByRole('link', { name: m['lessonNotice.finish'] }).getAttribute('data-search')!)).toEqual({ fillIn: 'lesson-1' });
      fireEvent.click(within(box).getByRole('button', { name: m['lessonNotice.leaveEmpty'] }));
      await waitFor(() => expect(screen.queryByTestId('lesson-notice-to-finish')).toBeNull());
      expect(calls).toEqual(['/api/teacher/lesson-notices/:lessonId/seen']);
    });

    it('the summary on the class display names the teacher part, never its answers; the teacher area shows them', () => {
      const summary = (reflection: LessonSummary['reflection']): LessonSummary => ({ id: 'lesson-1', contextId: 'ctx-3a', status: 'ended', className: '3-A', subjectName: context.subjectName, localDate: '2026-11-06', startedAt: endedAt - 3600_000, endedAt, routineName: {}, stageCount: 0, stageReached: 0, attendance: null, reflection, lessonGoal: null, autoEnded: false });
      const view = (s: LessonSummary, audience?: 'teacher') => {
        cleanup();
        queryClient.clear();
        wrap(locale, <LessonSummaryView lessonId="lesson-1" timezone={tz} initial={s} onDone={() => {}} {...(audience ? { audience } : {})} />);
        return screen.getByTestId('lesson-summary').textContent!;
      };
      const saved = summary({ rating: 1, note: 'A private remark' });
      expect(view(saved)).toContain(m['summary.teacherPart.saved']);
      expect(view(saved)).not.toContain('A private remark');
      expect(view(saved)).not.toContain(m['reflection.rating.1']);
      expect(view(summary(null))).toContain(m['summary.teacherPart.later']);
      expect(view(saved, 'teacher')).toContain('A private remark');
    });
  });
}

describe('a part without a step is skipped (CFG-1)', () => {
  it('no class step: the teacher part at once, without a cover, under the usual title', () => {
    const lesson = lessonWith(['reflection']);
    seed(lesson);
    wrap('en', <Host lesson={lesson} />);
    expect(flow().getAttribute('data-part')).toBe('teacher');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('End lesson: 3-A · English');
    expect(within(flow()).queryByRole('button', { name: en['lesson.toClassPart'] })).toBeNull();
    expect(within(flow()).getByRole('button', { name: en['lesson.saveAndEnd'] })).toBeTruthy();
  });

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
