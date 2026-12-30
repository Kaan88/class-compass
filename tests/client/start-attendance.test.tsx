// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { localDate } from '../../src/domain/dates.ts';
import { emptyStartDraft, StartLessonFlow } from '../../src/client/modules/lessons/StartLesson.tsx';
import { topicsKey } from '../../src/client/modules/lessons/TopicsClassroom.tsx';
import { lessonPrefsKey } from '../../src/client/modules/lessons/fullscreen.tsx';
import { rosterKey, type RosterData } from '../../src/client/modules/lessons/lessonClient.ts';

const { clock, send } = vi.hoisted(() => ({
  clock: vi.fn<() => number>(),
  send: vi.fn(async () => 'op-start'),
}));
vi.mock('../../src/client/modules/lessons/lessonClient.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/modules/lessons/lessonClient.ts')>()),
  serverNow: clock,
  sendLessonCommand: send,
  awaitOrQueued: async () => ({ queued: true }),
}));

const id = 'test-context';
const previous = '2026-11-09';
const next = '2026-11-10';
const midnight = Date.parse('2026-11-09T21:00:00Z'); // midnight in Istanbul
const roster = (date: string): RosterData => ({
  localDate: date,
  attendanceEnabled: true,
  students: [
    { id: 'ada', fullName: 'Ada Example', initials: 'AE', avatarHue: 10, daily: 'late', exception: null, effective: 'late' },
    { id: 'can', fullName: 'Can Example', initials: 'CE', avatarHue: 20, daily: 'excused', exception: null, effective: 'excused' },
    { id: 'nil', fullName: 'Nil Example', initials: 'NE', avatarHue: 30, daily: 'present', exception: null, effective: 'present' },
    { id: 'efe', fullName: 'Efe Example', initials: 'EE', avatarHue: 40, daily: 'absent', exception: null, effective: 'absent' },
  ],
});

function openStart(rosterDate: string, timezone = 'Europe/Istanbul') {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  qc.setQueryData(rosterKey(id, null), roster(rosterDate));
  qc.setQueryData(topicsKey(id), { topics: [], plannedToday: [] });
  qc.setQueryData(lessonPrefsKey, { fullscreen: false });
  const context = { id, classId: 'class', className: '3-A', subjectName: { en: 'English' }, timezone, modules: { attendance: true } };
  function Harness() {
    // Like the classroom page: the draft outlives the start screen while another class is shown (LES-4).
    const [draft, setDraft] = useState(() => emptyStartDraft(timezone));
    const [shown, setShown] = useState(true);
    return (
      <>
        <button type="button" onClick={() => setShown((s) => !s)}>Switch class</button>
        {shown ? <StartLessonFlow context={context} draft={draft} onDraft={setDraft} onCancel={() => undefined} onStarted={() => undefined} onQueued={() => undefined} /> : null}
      </>
    );
  }
  render(<QueryClientProvider client={qc}><Harness /></QueryClientProvider>);
  return qc;
}

const student = (name: string, status: string) => screen.getByRole('button', { name: `${name} Example: ${status}. Tap to change.` });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const begin = () => act(async () => { press('Begin lesson'); });

afterEach(() => {
  cleanup();
  send.mockClear();
  vi.useRealTimers();
});

it("shows Present for yesterday's marks and sends only edits with a null expectation (LES-1, ACC-8)", async () => {
  clock.mockReturnValue(midnight);
  openStart(previous);
  for (const name of ['Ada', 'Can', 'Nil', 'Efe']) expect(student(name, 'Present')).toBeTruthy();
  fireEvent.click(student('Ada', 'Present'));
  expect(student('Ada', 'Absent')).toBeTruthy();
  press('Next');
  await begin();
  expect(send).toHaveBeenCalledExactlyOnceWith('lesson.start', {
    contextId: id, localDate: next, othersPresent: true,
    attendance: [{ studentId: 'ada', status: 'absent', expected: null }],
  });
});

it.each(['tap', 'all present'] as const)('uses the mark seen at the first edit after a same-day refresh (B1, %s)', async (editAgain) => {
  clock.mockReturnValue(midnight - 1);
  const qc = openStart(previous);
  fireEvent.click(student('Ada', 'Late'));
  const refreshed = roster(previous);
  refreshed.students[0] = { ...refreshed.students[0]!, daily: 'absent', effective: 'absent' };
  await act(async () => qc.setQueryData(rosterKey(id, null), refreshed));
  if (editAgain === 'tap') fireEvent.click(student('Ada', 'Excused'));
  else press('Everyone present');
  expect(student('Ada', 'Present')).toBeTruthy();
  press('Next');
  await begin();
  expect(send).toHaveBeenCalledExactlyOnceWith('lesson.start', expect.objectContaining({
    attendance: expect.arrayContaining([{ studentId: 'ada', status: 'present', expected: 'late' }]),
  }));
});

it('refreshes visible attendance at midnight offline without losing an explicit edit (LES-1, ACC-8)', () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  clock.mockReturnValue(midnight - 1);
  openStart(previous);
  fireEvent.click(student('Efe', 'Absent'));
  expect(student('Efe', 'Late')).toBeTruthy();
  clock.mockReturnValue(midnight);
  act(() => vi.advanceTimersByTime(1_000));
  expect(student('Ada', 'Present')).toBeTruthy();
  expect(student('Can', 'Present')).toBeTruthy();
  expect(student('Efe', 'Late')).toBeTruthy();
  expect(screen.getByText(/A new day has started/)).toBeTruthy();
});

it('says so when the day changed while another class was on screen, and keeps the edit (LES-1, LES-4, D-363)', () => {
  clock.mockReturnValue(midnight - 1);
  openStart(previous);
  fireEvent.click(student('Efe', 'Absent'));
  press('Switch class');
  press('Switch class');
  expect(student('Efe', 'Late')).toBeTruthy();
  expect(screen.queryByText(/A new day has started/)).toBeNull(); // the same day: nothing to review
  press('Switch class');
  clock.mockReturnValue(midnight);
  press('Switch class');
  expect(student('Efe', 'Late')).toBeTruthy();
  expect(student('Ada', 'Present')).toBeTruthy();
  expect(screen.getByText(/A new day has started/)).toBeTruthy();
});

it('checks the day at Begin even when the midnight refresh has not run (LES-1, ACC-8)', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  clock.mockReturnValue(midnight - 1);
  openStart(previous);
  fireEvent.click(student('Can', 'Excused'));
  press('Next');
  clock.mockReturnValue(midnight); // no timeouts, query updates or network responses
  await begin();
  expect(send).not.toHaveBeenCalled();
  expect(screen.getByText(/A new day has started/)).toBeTruthy();
  press('Back');
  expect(student('Can', 'Present')).toBeTruthy();
  press('Next');
  await begin();
  expect(send).toHaveBeenCalledExactlyOnceWith('lesson.start', {
    contextId: id, localDate: next, othersPresent: true,
    attendance: [{ studentId: 'can', status: 'present', expected: null }],
  });
});

it("uses the class's day, not the device's day, and still sends unchanged same-day marks (ACC-8, D-363)", async () => {
  clock.mockReturnValue(midnight);
  const deviceDay = localDate(midnight, Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [timezone, classDay] = deviceDay === next ? ['Pacific/Honolulu', previous] : ['Europe/Istanbul', next];
  expect(classDay).not.toBe(deviceDay);
  const qc = openStart(deviceDay, timezone);
  expect(student('Ada', 'Present')).toBeTruthy();
  qc.setQueryData(rosterKey(id, null), roster(classDay));
  await screen.findByRole('button', { name: 'Ada Example: Late. Tap to change.' });
  press('Next');
  await begin();
  expect(send).toHaveBeenCalledExactlyOnceWith('lesson.start', {
    contextId: id, localDate: classDay, othersPresent: true,
    attendance: [
      { studentId: 'ada', status: 'late', expected: 'late' },
      { studentId: 'can', status: 'excused', expected: 'excused' },
      { studentId: 'nil', status: 'present', expected: 'present' },
      { studentId: 'efe', status: 'absent', expected: 'absent' },
    ],
  });
});
