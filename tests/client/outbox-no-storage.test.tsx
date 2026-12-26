// @vitest-environment jsdom
/**
 * A browser without IndexedDB (a private window, a blocking setting; jsdom has none either): the pages that read the
 * outbox, the teacher menu among them (D-356), still work, nothing is rejected unseen, and queueing a command says that
 * it failed instead of pretending it was kept (UX-11). Fictional data only.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { inBackground } from '../../src/client/lib/outbox.ts';
import { getOutbox } from '../../src/client/lib/outbox-client.ts';
import { queryClient } from '../../src/client/lib/queryClient.ts';
import { ME_KEY, type Me } from '../../src/client/lib/session.ts';
import { OutboxAttentionTray } from '../../src/client/ui/Feedback.tsx';

const unseen: unknown[] = [];
const note = (err: unknown) => void unseen.push(err);
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 50)));
afterEach(() => {
  cleanup();
  process.off('unhandledRejection', note);
  unseen.length = 0;
});

it('the attention tray, sign-in and coming back online cope without IndexedDB; a command that cannot be kept is refused aloud', async () => {
  expect(typeof indexedDB).toBe('undefined');
  process.on('unhandledRejection', note);
  render(
    <I18nProvider locale="en">
      <p>The page</p>
      <OutboxAttentionTray />
    </I18nProvider>,
  );
  act(() => void queryClient.setQueryData(ME_KEY, { id: 'fictional-teacher' } as Me));
  await settle();
  act(() => void window.dispatchEvent(new Event('online')));
  await settle();
  expect(screen.getByText('The page')).toBeTruthy();
  expect(screen.queryByRole('region')).toBeNull();
  expect(unseen).toEqual([]);
  await expect(getOutbox().enqueue('lesson.end', {}, { lessonId: 'L1' })).rejects.toThrow();
  await settle();
  expect(unseen).toEqual([]);
});

it('any other failure in the background still surfaces', async () => {
  const caught: unknown[] = [];
  const work = { catch: (fn: (e: unknown) => void) => { try { fn(new Error('a real fault')); } catch (e) { caught.push(e); } } } as unknown as Promise<unknown>;
  inBackground(work);
  expect(caught).toEqual([new Error('a real fault')]);
});
