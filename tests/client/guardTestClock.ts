import { vi } from 'vitest';
import { PRESS_GUARD_MS } from '../../src/client/ui/usePressGuard.ts';

/** Move the press clock past the guard without sleeping or advancing unrelated timers. */
export function guardTestClock() {
  let skew = 0;
  const now = performance.now.bind(performance);
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now() + skew);
  return {
    ready: () => { skew += PRESS_GUARD_MS; },
    restore: () => clock.mockRestore(),
  };
}
