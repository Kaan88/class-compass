import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('THM-10: the rollback runbook warns against acting on sent-back themes in older code', () => {
  const operations = readFileSync(new URL('../../docs/OPERATIONS.md', import.meta.url), 'utf8');
  const rollback = operations.split('5. **Rollback:**')[1]?.split(/^## /mu)[0];
  expect(rollback).toMatch(/Rolling back before migration 0061 without restoring the database/u);
  expect(rollback).toContain('Earlier S61 builds treat teachers’ builds as the administrators’ own.');
  expect(rollback).toMatch(/show sent-back themes as waiting again/u);
  expect(rollback).toMatch(/no My themes page/u);
  expect(rollback).toMatch(/do not act on theme proposals there/u);
});
