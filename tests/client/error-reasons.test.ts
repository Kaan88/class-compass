// @vitest-environment jsdom
/**
 * Error reasons the UI explains (CONVENTIONS "Mutations from screens"): `errorText` and `commandErrorText` look up
 * `error.<details.reason>`, so a reason's text lives under that exact prefix in both languages. The three Class
 * Points character reasons were first written as `error.reason.<REASON>` and never found (third pass 2026-11-30);
 * the student page handles CHARACTER_NOT_AVAILABLE on its own (`student-points.test.tsx`). Fictional data only.
 */
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../src/client/lib/api.ts';
import { commandErrorText, errorText } from '../../src/client/lib/errors.ts';
import { en, tr } from '../messages.ts';

const textsOf = (dict: Record<string, string>) => (key: string) => dict[key] ?? `MISSING:${key}`;
const REASONS = ['CHARACTER_STAGE_REQUIRED', 'CHARACTER_STAGE_TAKEN', 'CHARACTER_NOT_AVAILABLE', 'CHARACTER_READ_ONLY', 'RULE_NOT_CONFIRMED', 'RULE_CHANGED', 'ACCOUNT_CHANGED'] as const;

describe('a business reason is shown in words in English and Turkish', () => {
  it.each(REASONS)('errorText resolves %s through the shared resolver', (reason) => {
    for (const dict of [en, tr]) {
      const t = textsOf(dict);
      const text = errorText(t, new ApiError(409, 'CONFLICT', 'x', { reason }));
      expect(text).toBe(dict[`error.${reason}`]);
      expect(text).not.toBe(dict['common.error']);
      expect(text).not.toContain('MISSING');
    }
    expect(en[`error.${reason}`]).not.toBe(tr[`error.${reason}`]);
  });

  it.each(REASONS)('commandErrorText (the Needs-attention tray) resolves %s too', (reason) => {
    for (const dict of [en, tr]) {
      const text = commandErrorText(textsOf(dict), { code: 'CONFLICT', reason });
      expect(text).toBe(dict[`error.${reason}`]);
    }
  });

  it('no key keeps the old `error.reason.` prefix, which nothing looks up', () => {
    const stray = (dict: Record<string, string>) => Object.keys(dict).filter((k) => k.startsWith('error.reason.'));
    expect(stray(en)).toEqual([]);
    expect(stray(tr)).toEqual([]);
  });

  it('an unknown reason falls back to the error code, then to the general message', () => {
    const t = textsOf(en);
    expect(errorText(t, new ApiError(409, 'CONFLICT', 'x', { reason: 'NOT_A_REASON' }))).toBe(en['error.CONFLICT']);
    expect(errorText(t, new ApiError(500, 'NOPE_CODE', 'x'))).toBe(en['common.error']);
  });
});
