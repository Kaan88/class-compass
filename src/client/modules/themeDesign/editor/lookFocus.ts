/** Return keyboard focus after an inline action removes its button. */
export function focusLookField(scope: Element | null | undefined, fallback?: Element | null) {
  requestAnimationFrame(() => {
    const field = scope?.isConnected ? scope.querySelector<HTMLElement>('input:not(:disabled), textarea:not(:disabled), select:not(:disabled), summary, button:not(:disabled)') : null;
    (field ?? (fallback?.isConnected ? fallback as HTMLElement : null))?.focus();
  });
}
