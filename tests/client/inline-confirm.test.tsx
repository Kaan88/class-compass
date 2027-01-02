// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InlineConfirm } from '../../src/client/ui/InlineConfirm.tsx';
import { guardTestClock } from './guardTestClock.ts';

describe('guarded confirmations (D-356)', () => {
  let pressClock: ReturnType<typeof guardTestClock>;
  beforeEach(() => { pressClock = guardTestClock(); });
  afterEach(() => {
    cleanup();
    pressClock.restore();
  });

  function question() {
    const confirm = vi.fn();
    const cancel = vi.fn();
    render(<InlineConfirm guarded message="Delete this?" confirmLabel="Delete" cancelLabel="Keep it" onConfirm={confirm} onCancel={cancel} />);
    return { confirm, cancel, yes: screen.getByRole('button', { name: 'Delete' }), no: screen.getByRole('button', { name: 'Keep it' }) };
  }
  const pointer = (node: HTMLElement, type: string, button = 0) =>
    fireEvent(node, new MouseEvent(type, { bubbles: true, cancelable: true, button }));

  it.each(['right click', 'dragged off', 'cancelled'] as const)('an early press abandoned by %s does not swallow the next click', (how) => {
    const { confirm, yes } = question();
    expect((yes as HTMLButtonElement).disabled).toBe(false);
    pointer(yes, 'pointerdown', how === 'right click' ? 2 : 0);
    if (how === 'right click') pointer(yes, 'pointerup', 2);
    if (how === 'dragged off') pointer(document.body, 'pointerup');
    if (how === 'cancelled') pointer(yes, 'pointercancel');
    pressClock.ready();
    // A click with no new pointerdown must not inherit the abandoned press.
    fireEvent.click(yes);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('ignores a press that began too early even when released after the guard', () => {
    const { confirm, cancel, yes, no } = question();
    expect(document.activeElement).toBe(no);
    fireEvent.click(no);
    expect(cancel).not.toHaveBeenCalled();
    pointer(yes, 'pointerdown');
    pressClock.ready();
    pointer(yes, 'pointerup');
    fireEvent.click(yes, { detail: 1 });
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.click(yes);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('blocks Enter while new, and a held Enter even after the guard', () => {
    const { confirm, yes } = question();
    expect(fireEvent.keyDown(yes, { key: 'Enter' })).toBe(false);
    fireEvent.keyUp(yes, { key: 'Enter' });
    pressClock.ready();
    expect(fireEvent.keyDown(yes, { key: 'Enter', repeat: true })).toBe(false);
    fireEvent.keyUp(yes, { key: 'Enter' });
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.click(yes);
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});
