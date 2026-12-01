/**
 * The picture budget of the character uploads (S45, D-236 review): every picture that is re-encoded, whether it came by the single
 * upload or in a batch or a .zip, costs one from the same per-account budget, so many small requests and a few big ones are
 * limited alike (a batch of 50 is never five times a single upload's work). In memory and per process, like the HTTP rate limiter.
 */
import { CHARACTER_PICTURES_PER_MINUTE } from '../../../shared/contracts/classPointCharacters.ts';
import { AppError } from '../../lib/errors.ts';

export const PICTURES_PER_MINUTE = CHARACTER_PICTURES_PER_MINUTE;
const WINDOW_MS = 60_000;
const spent = new Map<string, number[]>();

/** Take one picture from the account's budget; false when the last minute already holds `PICTURES_PER_MINUTE`. */
export function spendPicture(userId: string, now: number): boolean {
  const recent = (spent.get(userId) ?? []).filter((at) => at > now - WINDOW_MS);
  if (recent.length >= PICTURES_PER_MINUTE) {
    spent.set(userId, recent);
    return false;
  }
  recent.push(now);
  spent.set(userId, recent);
  return true;
}

/** The single upload: refused with RATE_LIMITED when the budget is used up. */
export function assertPictureBudget(userId: string, now: number): void {
  if (!spendPicture(userId, now)) throw new AppError('RATE_LIMITED', 'Too many pictures in the last minute, try again shortly', { reason: 'PICTURE_BUDGET' });
}

/** For tests: forget every account's spending. */
export function resetPictureBudget(): void {
  spent.clear();
}
