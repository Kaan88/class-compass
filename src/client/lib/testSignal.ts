/**
 * The review hooks for the pages without an account (S56d, D-328): the student page, the hall board and the
 * scorer pass their first response here. Only a server under NODE_ENV=test marks it (`testHooks: true`), so
 * a real page never loads the hooks, which stay a chunk of their own (student page budget, D-151).
 */
export function readTestSignal(response: { testHooks?: true } | null | undefined): void {
  if (response?.testHooks !== true) return;
  void import('./testHooks.ts').then((m) => m.acceptTestHooks(response)).catch(() => undefined);
}
