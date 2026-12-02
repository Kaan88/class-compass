/**
 * S48 (D-285): the teacher's reminder that a goal's "by when" day is near (`goalDueSoon`). The
 * notifications tick (every 5 minutes, `digest.ts`) looks for open goals (not deleted, not hidden) whose
 * day is today or at most `BY_WHEN_SOON_DAYS` days ahead in the school's calendar, and emits one notice per
 * goal and day through `notify()`: the sink decides who gets it (the student's current teachers of that
 * subject, Goals on, the category on), as for every goal notice. "Once" is read from the notices
 * themselves: a `goalDueSoon` row about the goal written or renewed (`updatedAt`, in the school's calendar)
 * since that day's window began means it was sent. A day moved later opens a new window and so a new
 * notice (the writer renews a row the teacher has not read yet, D-155); a goal set with a day already
 * inside the window gets its notice at the next tick. Nothing about the goal is stored for this.
 */
import { and, eq, gte, isNull, lte } from 'drizzle-orm';
import { localDate } from '../../../domain/dates.ts';
import { addDaysIso, BY_WHEN_SOON_DAYS } from '../../../shared/byWhen.ts';
import { tx } from '../../db/client.ts';
import { goals, notifications } from '../../db/schema.ts';
import type { AppDeps } from '../../lib/context.ts';
import { notify } from '../../lib/notify.ts';
import { getSchoolSettings } from '../school/policy.ts';

/** Emits the reminders that are due now; returns how many goals got one. */
export function notifyGoalsDueSoon(deps: Pick<AppDeps, 'db' | 'now'>): number {
  const tz = getSchoolSettings(deps.db).timezone;
  const today = localDate(deps.now(), tz);
  const due = deps.db
    .select({ id: goals.id, studentId: goals.studentId, subjectId: goals.subjectId, reviewOn: goals.reviewOn })
    .from(goals)
    .where(and(eq(goals.status, 'active'), isNull(goals.deletedAt), isNull(goals.hiddenAt), gte(goals.reviewOn, today), lte(goals.reviewOn, addDaysIso(today, BY_WHEN_SOON_DAYS))))
    .all();
  let sent = 0;
  for (const g of due) {
    const windowStart = addDaysIso(g.reviewOn!, -BY_WHEN_SOON_DAYS);
    tx(deps.db, () => {
      const done = deps.db
        .select({ updatedAt: notifications.updatedAt })
        .from(notifications)
        .where(and(eq(notifications.category, 'goalDueSoon'), eq(notifications.entityId, g.id)))
        .all()
        .some((n) => localDate(n.updatedAt, tz) >= windowStart);
      if (done) return;
      notify(deps, { category: 'goalDueSoon', studentId: g.studentId, subjectId: g.subjectId, entity: 'goal', entityId: g.id });
      sent += 1;
    });
  }
  return sent;
}
