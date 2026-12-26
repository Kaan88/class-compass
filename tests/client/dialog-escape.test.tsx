// @vitest-environment jsdom
/** Escape while nothing has the focus goes to the topmost dialog (S57): between two dialogs the focus is on the page for a frame. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { Modal } from '../../src/client/ui/Dialog.tsx';
import '../messages.ts';

afterEach(cleanup);

function show(upper: boolean, o: { upperDismissable?: boolean } = {}) {
  const lowerClose = vi.fn();
  const upperClose = vi.fn();
  const ui = (open: boolean) => (
    <I18nProvider locale="en">
      <Modal isOpen onOpenChange={lowerClose} title="Lower">
        <button type="button">Give</button>
      </Modal>
      <Modal isOpen={open} onOpenChange={upperClose} title="Upper" dismissable={o.upperDismissable ?? true}>
        <button type="button">Save</button>
      </Modal>
    </I18nProvider>
  );
  const view = render(ui(upper));
  return { lowerClose, upperClose, closeUpper: () => view.rerender(ui(false)) };
}
/** As the browser does when the focused element is gone: the key goes to the page. */
const escapeOnPage = (init: object = {}) => {
  (document.activeElement as HTMLElement | null)?.blur();
  fireEvent.keyDown(document.body, { key: 'Escape', ...init });
};

describe('Escape without focus', () => {
  it('closes the topmost dialog only', () => {
    const { lowerClose, upperClose } = show(true);
    escapeOnPage();
    expect(upperClose).toHaveBeenCalledExactlyOnceWith(false);
    expect(lowerClose).not.toHaveBeenCalled();
  });
  it('closes the lower one once the upper one is gone, before the focus is back', () => {
    const { lowerClose, closeUpper } = show(true);
    closeUpper();
    escapeOnPage();
    expect(lowerClose).toHaveBeenCalledExactlyOnceWith(false);
  });
  it('closes nothing under a dialog that Escape may not close, and nothing for a key that is held down', () => {
    const { lowerClose, upperClose, closeUpper } = show(true, { upperDismissable: false });
    escapeOnPage();
    expect(upperClose).not.toHaveBeenCalled();
    expect(lowerClose).not.toHaveBeenCalled();
    closeUpper();
    escapeOnPage({ repeat: true });
    expect(lowerClose).not.toHaveBeenCalled();
  });
  it('an Escape from inside a dialog closes it once', () => {
    const { lowerClose } = show(false);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Give' }), { key: 'Escape' });
    expect(lowerClose).toHaveBeenCalledTimes(1);
  });
});
