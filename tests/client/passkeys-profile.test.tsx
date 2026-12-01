// @vitest-environment jsdom
/**
 * FR2 (S33/S44 client review, ACC-2): Profile → Passkeys tells the truth when its list cannot be loaded
 * (never "You have no passkeys yet"), and "Remove" sends one request however often it is pressed.
 * Fictional data only.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../../src/client/lib/session.ts';
import { en } from '../messages.ts';

const calls: string[] = [];
let hold: Promise<void> | null = null;
let listFails = false;
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/api.ts')>()),
  call: vi.fn(async (ep: { method: string; path: string }) => {
    calls.push(`${ep.method} ${ep.path}`);
    if (ep.path === '/api/auth/passkeys' && ep.method === 'GET') {
      if (listFails) throw new TypeError('Failed to fetch');
      return { passkeys: [{ id: 'p1', name: 'My phone', createdAt: 1_800_000_000_000, lastUsedAt: null, backedUp: false }] };
    }
    if (hold) await hold;
    return { ok: true };
  }),
}));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => () => Promise.resolve(),
  Link: ({ children }: { children: ReactNode }) => children,
}));

const { PasskeysSection } = await import('../../src/client/routes/Passkeys.tsx');
const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');

const teacher = { id: 'u-t', displayName: 'Ayşe Öğretmen', role: 'teacher', locale: 'en', signInMethod: 'password', hasEmail: true, reauthFresh: false } as unknown as Me;
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <I18nProvider locale="en">
        <PasskeysSection me={teacher} />
      </I18nProvider>
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  calls.length = 0;
  hold = null;
  listFails = false;
});

describe('Profile → Passkeys (FR2)', () => {
  it('says the list could not be loaded, and does not claim there are no passkeys', async () => {
    listFails = true;
    show();
    expect((await screen.findByRole('alert')).textContent).toContain(en['error.NETWORK']);
    expect(screen.queryByText(en['passkey.none'])).toBeNull();
  });

  it('"Remove" pressed twice sends one request', async () => {
    let open!: () => void;
    hold = new Promise<void>((r) => (open = r));
    show();
    fireEvent.click(await screen.findByRole('button', { name: en['passkey.remove'] }));
    const confirm = () => screen.getAllByRole('button', { name: en['passkey.remove'] }).at(-1)! as HTMLButtonElement;
    await screen.findByRole('dialog');
    fireEvent.click(confirm());
    await waitFor(() => expect(confirm().disabled).toBe(true));
    fireEvent.click(confirm());
    open();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.filter((c) => c.startsWith('DELETE'))).toHaveLength(1);
  });
});
