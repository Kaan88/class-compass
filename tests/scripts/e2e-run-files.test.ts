import { beforeEach, expect, it, vi } from 'vitest';
import { renameSync, rmSync, writeFileSync } from 'node:fs';
import { setServerClockOffset } from '../../e2e/run-files.ts';

vi.mock('node:fs', () => ({ mkdirSync: vi.fn(), mkdtempSync: vi.fn(), renameSync: vi.fn(), rmSync: vi.fn(), writeFileSync: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('E2E_RUN_DIR', 'example-run');
  return () => vi.unstubAllEnvs();
});

const failure = (code: string) => Object.assign(new Error(code), { code });

it('retries transient rename failures before publishing the same clock file (D-363)', () => {
  for (const code of ['EPERM', 'EACCES', 'EBUSY']) {
    vi.mocked(renameSync).mockImplementationOnce(() => { throw failure(code); });
  }
  setServerClockOffset(500);
  expect(writeFileSync).toHaveBeenCalledTimes(1);
  const [next, clock] = vi.mocked(renameSync).mock.calls[0]!;
  expect(writeFileSync).toHaveBeenCalledWith(next, '500', { flag: 'wx', mode: 0o600 });
  expect(renameSync).toHaveBeenCalledTimes(4);
  for (const call of vi.mocked(renameSync).mock.calls) expect(call).toEqual([next, clock]);
  expect(rmSync).toHaveBeenCalledWith(next, { force: true });
});

it.each([['EACCES', 5], ['ENOENT', 1]] as const)('surfaces %s after %s attempts and cleans up', (code, attempts) => {
  const error = failure(code);
  vi.mocked(renameSync).mockImplementation(() => { throw error; });
  expect(() => setServerClockOffset(500)).toThrow(error);
  expect(renameSync).toHaveBeenCalledTimes(attempts);
  expect(rmSync).toHaveBeenCalledWith(vi.mocked(renameSync).mock.calls[0]![0], { force: true });
});
