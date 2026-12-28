import path from 'node:path';
import { ESLint } from 'eslint';
import { expect, it } from 'vitest';

it('requires stable React hook order in client components and hooks (D-363)', async () => {
  const cwd = path.resolve(import.meta.dirname, '..', '..');
  const lint = new ESLint({ cwd });
  const guard = 'if (!ready) return null;';
  for (const [filePath, name] of [
    ['src/client/RuleFixture.tsx', 'Example'],
    ['src/client/ruleFixture.ts', 'useExample'],
  ] as const) {
    const source = (before: string, after: string) => `
      import { useState } from 'react';
      export function ${name}(ready: boolean) {
        ${before}
        useState(0);
        ${after}
        return null;
      }
    `;
    const [invalid] = await lint.lintText(source(guard, ''), { filePath });
    expect(invalid?.messages.map(({ ruleId, severity }) => ({ ruleId, severity }))).toEqual([{ ruleId: 'react-hooks/rules-of-hooks', severity: 2 }]);
    const [valid] = await lint.lintText(source('', guard), { filePath });
    expect(valid?.messages).toEqual([]);
  }
});
