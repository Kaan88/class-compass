import type { AttendanceStatus } from '../../../domain/attendance.ts';
import type { RosterData } from '../lessons/lessonClient.ts';
import type { StartLessonContribution } from '../types.ts';

/** Only the students the teacher tapped (or set with "All present"). */
export type StartChoices = Record<string, AttendanceStatus>;

/** An older cached roster can supply names offline, but not today's marks. */
export function startDailyMark(rosterDate: string | undefined, startDate: string, daily: AttendanceStatus | null) {
  return rosterDate === startDate ? daily : null;
}

/** Send edits and observations, so a same-day mark cleared elsewhere is not filled back in. */
export function startAttendanceInput(roster: RosterData | undefined, choices: StartChoices, startDate: string): StartLessonContribution {
  const attendance = (roster?.students ?? []).flatMap((s) => {
    const expected = startDailyMark(roster?.localDate, startDate, s.daily);
    const status = choices[s.id] ?? expected;
    return status === null ? [] : [{ studentId: s.id, status, expected }];
  });
  return { ...(attendance.length ? { attendance } : {}), othersPresent: true };
}
