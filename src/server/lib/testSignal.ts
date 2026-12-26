/**
 * The test-only signal of the theme review tool (S56a, D-323; S56d, D-328): `testHooks: true` on the first
 * response of the staff app, the student page, the hall board and the scorer, and only under NODE_ENV=test.
 * A client honours a review object only next to it (`client/lib/testHooks.ts`).
 */
import type { Config } from '../config.ts';

export const testSignal = (config: Pick<Config, 'NODE_ENV'>): { testHooks?: true } => (config.NODE_ENV === 'test' ? { testHooks: true } : {});
