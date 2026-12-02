/**
 * A goal's "by when" day (S48, D-284, D-285): the day a goal should be reached by, stored as the goal's
 * `reviewOn` (`YYYY-MM-DD`, a calendar day without a time). Plain functions shared by the server (the
 * child's checks, the teacher reminder) and the client (the child's "Soon" mark, the quick choices).
 * Safe for the student bundle: no teacher code, no server code.
 */

/**
 * How many days before its day a goal counts as "soon": the child's goal shows "Soon" from then until
 * the day itself, and the teacher's reminder (`goalDueSoon`) comes once from then on (D-285).
 */
export const BY_WHEN_SOON_DAYS = 3;
/** The furthest a child may set the day: a year from today. */
export const BY_WHEN_MAX_DAYS = 366;

const DAY_MS = 86_400_000;
const toUtc = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** `iso` plus `days` calendar days. */
export const addDaysIso = (iso: string, days: number): string => fromUtc(toUtc(iso) + days * DAY_MS);

/** Whole days from `today` to `day` (negative when the day is past). */
export const daysUntil = (today: string, day: string): number => Math.round((toUtc(day) - toUtc(today)) / DAY_MS);

/** The same day next month (the last day of next month when it has fewer days). */
export function addMonthIso(iso: string): string {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7)); // 1-12
  const d = Number(iso.slice(8, 10));
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return fromUtc(Date.UTC(ny, nm - 1, Math.min(d, last)));
}

/** What the child's goal says about its day: `today` on the day, `soon` within `BY_WHEN_SOON_DAYS` before it, otherwise null. */
export function byWhenMark(day: string | null, today: string): 'today' | 'soon' | null {
  if (!day) return null;
  const n = daysUntil(today, day);
  if (n === 0) return 'today';
  return n > 0 && n <= BY_WHEN_SOON_DAYS ? 'soon' : null;
}

/** Today on this device as `YYYY-MM-DD` (the student page: the child's own calendar day). */
export function localToday(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}
