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

  it.each(['right click', 'dragged off', 'cancelled', 'ended without a click'] as const)('an early press abandoned by %s does not swallow the next click', (how) => {
    const { confirm, yes } = question();
    expect((yes as HTMLButtonElement).disabled).toBe(false);
    pointer(yes, 'pointerdown', how === 'right click' ? 2 : 0);
    if (how === 'right click') pointer(yes, 'pointerup', 2);
    if (how === 'dragged off') pointer(document.body, 'pointerup');
    if (how === 'cancelled') pointer(yes, 'pointercancel');
    if (how === 'ended without a click') pointer(yes, 'pointerup');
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

  function at<E extends Event>(event: E, timeStamp: number): E {
    return Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  }

  it.each(['pointer', 'click', 'key'] as const)('ignores a %s event made before the question opened but delivered after the guard', (kind) => {
    const madeAt = performance.now();
    const { confirm, yes } = question();
    pressClock.ready();
    if (kind === 'pointer') {
      fireEvent(yes, at(new MouseEvent('pointerdown', { bubbles: true, button: 0 }), madeAt));
      pointer(yes, 'pointerup');
      expect(fireEvent.click(yes, { detail: 1 })).toBe(false);
    } else if (kind === 'key') {
      expect(fireEvent(yes, at(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }), madeAt))).toBe(false);
    } else {
      expect(fireEvent(yes, at(new MouseEvent('click', { bubbles: true, cancelable: true }), madeAt))).toBe(false);
    }
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.click(yes);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it.each([0, Date.now()])('checks a click with unusable timestamp %s against the current clock', (timeStamp) => {
    const { confirm, yes } = question();
    const click = () => fireEvent(yes, at(new MouseEvent('click', { bubbles: true, cancelable: true }), timeStamp));
    expect(click()).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    pressClock.ready();
    expect(click()).toBe(true);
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
