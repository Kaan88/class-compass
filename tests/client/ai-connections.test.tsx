// @vitest-environment jsdom
/**
 * Assistant connections on screen (S19a, D-179): the admin list never shows a key; adding needs the
 * KVKK tick and sends the address rules' fields; Test shows what works in words (status region); the
 * Profile section follows the administrator's switch and offers no address-based type to teachers; the
 * return page posts state and code only after the button press and clears the address bar; the area
 * dictionary gives the Turkish text. S60 (D-344, THM-9): Test picture generation on a school connection that
 * makes pictures, the Theme pictures part (picture connection, teacher switch, budgets) and its note
 * while pictures cannot be made. D-357: on a screen that a phone signed in, a teacher's own connections ask
 * for the PIN or password first. Fictional data only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Locale } from '../../src/shared/i18n/index.ts';

const calls: Array<{ path: string; method: string; input: any }> = [];
let answers: Record<string, unknown> = {};
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/api.ts')>()),
  call: (ep: { path: string; method: string }, input: unknown) => {
    calls.push({ path: ep.path, method: ep.method, input });
    const a = answers[`${ep.method} ${ep.path}`];
    if (typeof a === 'function') return a(input) as Promise<unknown>;
    return a instanceof Error ? Promise.reject(a) : Promise.resolve(a ?? { ok: true });
  },
}));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({ invalidate: () => Promise.resolve() }),
  Link: ({ children }: { children: ReactNode }) => <a href="#x">{children}</a>,
}));

const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');
const { ME_KEY } = await import('../../src/client/lib/session.ts');
const { AiConnectionsAdminSection, OwnAiConnectionsSection, AiConnectionReturnPage, testResultText, pictureTestText, modelMark } = await import('../../src/client/routes/AiConnections.tsx');
const { translate } = await import('../../src/shared/i18n/index.ts');
const { clearAllToasts, currentToasts } = await import('../../src/client/lib/toast.ts');
const { ApiError } = await import('../../src/client/lib/api.ts');

const FAKE_KEY = 'sk-fake-client-test-S19A';
const conn = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  type: 'openaiCompatible',
  name: 'School server',
  scope: 'school',
  baseUrl: 'http://127.0.0.1:11434/v1',
  localNetwork: true,
  models: [
    { name: 'local-small', testedAt: 1, text: true, tools: true, vision: true, imageTestedAt: 1, image: true, imageReference: false, effort: null, efforts: null },
    { name: 'local-large', testedAt: null, text: null, tools: null, vision: null, imageTestedAt: null, image: null, imageReference: null, effort: null, efforts: null },
  ],
  hasSecret: true,
  secretSetAt: 1,
  secretSource: 'pasted',
  monthlyTokenBudget: 200000,
  dailyMessageLimit: 40,
  enabled: true,
  status: 'ready',
  usage: { monthMessages: 12, monthInputTokens: 1000, monthOutputTokens: 500, todayMessages: 2, monthImages: 3, todayImages: 1 },
  kvkkConfirmedAt: 1,
  createdAt: 1,
  updatedAt: 1,
  ...over,
});
const settings = (over: Record<string, unknown> = {}) => ({
  defaultConnectionId: 'c1',
  defaultModel: 'local-small',
  teacherConnectionsAllowed: false,
  pictureConnectionId: null,
  pictureModel: null,
  teacherPicturesAllowed: false,
  pictureMonthlyLimit: 150,
  pictureDailyLimit: 20,
  pictureBuildLimit: 60,
  ...over,
});
const adminData = (over: Record<string, unknown> = {}) => ({ connections: [conn()], settings: settings(), chatgptAvailable: false, personalConnections: 0, pictures: { ready: false, reason: 'noConnection', monthImages: 0 }, ...over });
const me = { id: 'u1', role: 'admin', classroomMode: false, pinUnlocked: true, locale: 'en' };

function wrap(node: ReactNode, locale: Locale = 'en') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ME_KEY, me);
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider locale={locale}>{node}</I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  calls.length = 0;
  answers = { 'GET /api/admin/ai-connections': adminData() };
});
afterEach(cleanup);

describe('Admin → AI tools → Assistant connections', () => {
  it('lists connections with kind, models and their test marks, limits and usage, never a key', async () => {
    wrap(<AiConnectionsAdminSection />);
    expect(await screen.findByText('School server')).toBeTruthy();
    const section = screen.getByTestId('ai-connections');
    expect(within(section).getAllByText(/tested with tools/u).length).toBeGreaterThan(0);
    expect(within(section).getAllByText(/not tested/u).length).toBeGreaterThan(0);
    expect(within(section).getAllByText(/40 messages a day per teacher/u).length).toBeGreaterThan(0);
    expect(within(section).getAllByText('Saved').length).toBeGreaterThan(0);
    expect(section.textContent).not.toContain(FAKE_KEY);
    // ChatGPT: plainly not available, with how to apply.
    expect(within(section).getByText(/OpenAI must first approve Class Compass/u)).toBeTruthy();
    expect(within(section).getByText('How the school can apply (guide)')).toBeTruthy();
  });

  it('adding needs the KVKK tick and sends the address, the local-network tick and the key once', async () => {
    answers['POST /api/admin/ai-connections'] = conn({ id: 'c2' });
    wrap(<AiConnectionsAdminSection />);
    fireEvent.click(await screen.findByTestId('ai-conn-add'));
    const dialog = await screen.findByTestId('ai-conn-dialog');
    fireEvent.change(within(dialog).getByLabelText('Kind of connection'), { target: { value: 'openaiCompatible' } });
    fireEvent.change(within(dialog).getByLabelText(/^Name/u), { target: { value: 'Ollama on the school server' } });
    fireEvent.change(within(dialog).getByLabelText(/^Address/u), { target: { value: 'http://127.0.0.1:11434/v1' } });
    fireEvent.click(within(dialog).getByLabelText(/on this server or the school’s network/u));
    fireEvent.change(within(dialog).getByLabelText(/API key/u), { target: { value: FAKE_KEY } });
    fireEvent.change(within(dialog).getByLabelText(/Models, one per line/u), { target: { value: 'llama-small\n\nqwen-tools\n' } });
    fireEvent.change(within(dialog).getByLabelText(/Monthly budget/u), { target: { value: '100 000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Tick the data processor confirmation.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.click(within(dialog).getByTestId('ai-conn-kvkk'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')!.input).toEqual({
      type: 'openaiCompatible',
      name: 'Ollama on the school server',
      models: ['llama-small', 'qwen-tools'],
      monthlyTokenBudget: 100000,
      dailyMessageLimit: null,
      apiKey: FAKE_KEY,
      baseUrl: 'http://127.0.0.1:11434/v1',
      localNetwork: true,
      kvkkConfirmed: true,
    });
  });

  it('audit finding 1: editing the address of a connection with a key says the key must be pasted again', async () => {
    wrap(<AiConnectionsAdminSection />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Edit' }))[0]!);
    const dialog = await screen.findByTestId('ai-conn-dialog');
    expect(within(dialog).queryByTestId('ai-conn-address-drops-key')).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/^Address/u), { target: { value: 'http://127.0.0.1:8080/v1' } });
    const note = within(dialog).getByTestId('ai-conn-address-drops-key');
    expect(note.textContent).toContain('removes the saved key');
    expect(note.getAttribute('role')).toBe('status');
    // A new key typed in the same edit is kept: no warning then.
    fireEvent.change(within(dialog).getByLabelText(/New key/u), { target: { value: FAKE_KEY } });
    expect(within(dialog).queryByTestId('ai-conn-address-drops-key')).toBeNull();
  });

  it('Test reports in words what works (a status region, not colour)', async () => {
    answers['POST /api/admin/ai-connections/:connectionId/test'] = { ok: false, text: true, tools: false, failure: null, httpStatus: null, ms: 40 };
    wrap(<AiConnectionsAdminSection />);
    fireEvent.click(await screen.findByRole('button', { name: 'Test model: local-large' }));
    const status = screen.getByTestId('ai-conn-test-result');
    await waitFor(() => expect(status.textContent).toContain('did not call the test tool'));
    expect(status.getAttribute('role')).toBe('status');
    expect(calls.find((c) => c.path.endsWith('/test'))!.input).toEqual({ connectionId: 'c1', model: 'local-large' });
  });

  it('the default lists every connection’s models; the own-connections switch is off by default', async () => {
    wrap(<AiConnectionsAdminSection />);
    const select = (await screen.findByLabelText('Connection and model the assistant uses')) as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['None chosen', 'School server: local-small', 'School server: local-large']);
    expect(screen.getByText('Teachers may add their own connection')).toBeTruthy();
  });
});

describe('Profile → My assistant connections', () => {
  it('while not allowed: the school default and the reason, no Add', async () => {
    answers['GET /api/teacher/ai-connections'] = { allowed: false, connections: [], schoolDefault: { name: 'School server', type: 'openaiCompatible', model: 'local-small' }, chatgptAvailable: false, proof: 'none' };
    wrap(<OwnAiConnectionsSection />);
    expect(await screen.findByText('Chosen by your school for the assistant: School server (local-small).')).toBeTruthy();
    // The chat is not built yet: the card says so instead of implying an assistant is in use.
    expect(screen.getByTestId('ai-conn-not-yet').textContent).toContain('on their Assistant page');
    // S45 item 7 (D-233): the reason is a calm note that also says who can allow it.
    const off = screen.getByTestId('ai-own-off-hint');
    expect(off.textContent).toContain('Your school has not allowed teachers’ own connections.');
    expect(off.textContent).toContain('An administrator can turn it on under AI tools.');
    expect(screen.queryByTestId('ai-conn-add')).toBeNull();
  });

  it('when allowed: Add offers no address-based or unavailable kinds', async () => {
    answers['GET /api/teacher/ai-connections'] = { allowed: true, connections: [], schoolDefault: null, chatgptAvailable: false, proof: 'none' };
    wrap(<OwnAiConnectionsSection />);
    fireEvent.click(await screen.findByTestId('ai-conn-add'));
    const select = (await screen.findByLabelText('Kind of connection')) as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['anthropic', 'openai', 'gemini', 'openrouter']);
    expect(screen.queryByLabelText(/Monthly budget/u)).toBeNull();
  });
});

describe('My assistant connections on a screen that a yes on a phone signed in (D-357)', () => {
  const wrongPin = () => new ApiError(401, 'UNAUTHENTICATED', 'x', { reason: 'WRONG_PIN', triesBeforePause: 3 });
  const own = (proof: string) => ({
    allowed: true,
    connections: [
      conn({
        type: 'openrouter',
        baseUrl: null,
        localNetwork: false,
        scope: 'personal',
        models: [{ ...conn().models[0], efforts: [{ level: 'low', state: 'accepted' }, { level: 'high', state: 'accepted' }] }],
      }),
    ],
    schoolDefault: null,
    chatgptAvailable: false,
    proof,
  });
  /** The calls that change or use a connection. */
  const sent = () => calls.filter((c) => c.method !== 'GET').map((c) => [`${c.method} ${c.path.replace('/api/teacher/ai-connections', '')}`, c.input]);
  const pinIn = (box: HTMLElement) => within(box).getByLabelText(/^Your PIN/u) as HTMLInputElement;

  it('a test, a thinking level and the sign-in with the provider wait for the PIN; a wrong one is said and asked again', async () => {
    answers['GET /api/teacher/ai-connections'] = own('pin');
    const replies: Array<() => Promise<unknown>> = [() => Promise.reject(wrongPin()), () => Promise.resolve({ ok: true, text: true, tools: true, vision: true, failure: null, httpStatus: null, ms: 40 })];
    answers['POST /api/teacher/ai-connections/:connectionId/test'] = () => replies.shift()!();
    wrap(<OwnAiConnectionsSection />);

    fireEvent.click(await screen.findByRole('button', { name: 'Test model: local-small' }));
    let dialog = await screen.findByRole('dialog', { name: 'Test model: local-small' });
    expect(dialog.textContent).toContain('This device was signed in with a yes on a phone');
    const go = within(dialog).getByRole('button', { name: 'Test model: local-small' });
    fireEvent.click(go);
    expect(within(dialog).getByRole('alert').textContent).toBe('Enter your PIN');
    expect(sent()).toEqual([]);
    fireEvent.change(pinIn(dialog), { target: { value: '0000' } });
    fireEvent.click(go);
    await waitFor(() => expect(within(dialog).getByRole('alert').textContent).toMatch(/^Wrong PIN/u));
    expect(pinIn(dialog).value).toBe('');
    expect(document.activeElement).toBe(pinIn(dialog));
    fireEvent.change(pinIn(dialog), { target: { value: '4829' } });
    fireEvent.click(go);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByTestId('ai-conn-test-result').textContent).toBe('local-small: text works and tools work.');
    expect(sent()).toEqual([
      ['POST /:connectionId/test', { connectionId: 'c1', model: 'local-small', pin: '0000' }],
      ['POST /:connectionId/test', { connectionId: 'c1', model: 'local-small', pin: '4829' }],
    ]);

    // The level: the dialog names the choice; Cancel sends nothing and the list still shows the stored one.
    calls.length = 0;
    const select = screen.getByLabelText('Thinking level of local-small') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'high' } });
    dialog = await screen.findByRole('dialog', { name: 'Thinking level of local-small' });
    expect(within(dialog).getByText('High')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect([select.value, sent()]).toEqual(['', []]);
    fireEvent.change(select, { target: { value: 'high' } });
    dialog = await screen.findByRole('dialog');
    fireEvent.change(pinIn(dialog), { target: { value: '4829' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent()).toEqual([['PATCH /:connectionId', { connectionId: 'c1', effort: { model: 'local-small', level: 'high' }, pin: '4829' }]]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    calls.length = 0;
    // The page leaves for the provider only after the server's answer; here it refuses, so nothing leaves.
    answers['POST /api/teacher/ai-connections/:connectionId/oauth'] = new ApiError(429, 'PIN_LOCKED_OUT', 'x', { retryAfterMs: 299_400, attemptsBeforeSignOut: 4 });
    fireEvent.click(screen.getByRole('button', { name: 'Connect OpenRouter' }));
    dialog = await screen.findByRole('dialog', { name: 'Connect OpenRouter' });
    expect(sent()).toEqual([]);
    fireEvent.change(pinIn(dialog), { target: { value: '4829' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect OpenRouter' }));
    await waitFor(() => expect(dialog.textContent).toContain('5:00'));
    expect(sent()).toEqual([['POST /:connectionId/oauth', { connectionId: 'c1', pin: '4829' }]]);
  });

  it('adding and editing ask in the form itself; a wrong PIN keeps what was typed', async () => {
    answers['GET /api/teacher/ai-connections'] = own('pin');
    const replies: Array<() => Promise<unknown>> = [() => Promise.reject(wrongPin()), () => Promise.resolve(conn())];
    answers['POST /api/teacher/ai-connections'] = () => replies.shift()!();
    wrap(<OwnAiConnectionsSection />);
    fireEvent.click(await screen.findByTestId('ai-conn-add'));
    const dialog = await screen.findByTestId('ai-conn-dialog');
    expect(document.activeElement).not.toBe(pinIn(dialog));
    fireEvent.change(within(dialog).getByLabelText(/^Name/u), { target: { value: 'My Claude' } });
    fireEvent.change(within(dialog).getByLabelText(/API key/u), { target: { value: FAKE_KEY } });
    fireEvent.change(within(dialog).getByLabelText(/Models, one per line/u), { target: { value: 'fake-model' } });
    fireEvent.click(within(dialog).getByTestId('ai-conn-kvkk'));
    fireEvent.change(pinIn(dialog), { target: { value: '0000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(dialog).getByRole('alert').textContent).toMatch(/^Wrong PIN/u));
    expect(document.activeElement).toBe(pinIn(dialog));
    expect((within(dialog).getByLabelText(/API key/u) as HTMLInputElement).value).toBe(FAKE_KEY);
    fireEvent.change(pinIn(dialog), { target: { value: '4829' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByTestId('ai-conn-dialog')).toBeNull());
    expect(sent().map(([, input]) => (input as { pin: string }).pin)).toEqual(['0000', '4829']);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(pinIn(await screen.findByTestId('ai-conn-dialog'))).toBeTruthy();
  });

  it('with neither PIN nor password the dialogs only offer a new sign-in, in Turkish too; deleting asks for nothing', async () => {
    answers['GET /api/teacher/ai-connections'] = own('signin');
    wrap(<OwnAiConnectionsSection />, 'tr');
    fireEvent.click(await screen.findByTestId('ai-conn-add'));
    const dialog = await screen.findByTestId('ai-conn-dialog');
    expect(within(dialog).getByRole('button', { name: 'Bu cihazda yeniden giriş yap' })).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Kaydet' })).toBeNull();
    fireEvent.click(within(dialog).getByTestId('dialog-close'));
    await waitFor(() => expect(screen.queryByTestId('ai-conn-dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Sil' }));
    fireEvent.click(within(await screen.findByRole('group')).getByRole('button', { name: 'Sil' }));
    await waitFor(() => expect(sent()).toEqual([['DELETE /:connectionId', { connectionId: 'c1' }]]));
  });
});

describe('the sign-in return page', () => {
  it('without state and code it says so', () => {
    wrap(<AiConnectionReturnPage />);
    expect(screen.getByText(/opened without a sign-in to finish/u)).toBeTruthy();
  });

  it('clears the address bar and posts state and code only after the button press', async () => {
    window.history.replaceState(null, '', '/ai-connections/return?state=s&code=c');
    answers['POST /api/account/ai-connections/oauth/finish'] = { connectionId: 'c1', scope: 'school', name: 'OpenRouter account' };
    wrap(<AiConnectionReturnPage state={'s'.repeat(43)} code="fake-code" />);
    expect(window.location.search).toBe('');
    expect(calls).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Finish connecting' }));
    expect(await screen.findByText('OpenRouter account is connected.')).toBeTruthy();
    expect(calls[0]!.input).toEqual({ state: 's'.repeat(43), code: 'fake-code' });
  });
});

describe('words', () => {
  it('Turkish comes from the area dictionary', async () => {
    wrap(<AiConnectionsAdminSection />, 'tr');
    expect(await screen.findByText('Asistan bağlantıları')).toBeTruthy();
    expect(translate('tr', 'error.AI_URL_METADATA')).toContain('meta veri');
  });

  it('test results in words for every outcome', () => {
    const t = (k: string, v?: Record<string, string | number>) => translate('en', k, v);
    expect(testResultText(t as never, 'm', { ok: true, text: true, tools: true, vision: true, failure: null, httpStatus: null, ms: 1 })).toBe('m: text works and tools work.');
    expect(testResultText(t as never, 'm', { ok: false, text: false, tools: false, vision: false, failure: 'KEY_REJECTED', httpStatus: 401, ms: 1 })).toBe('m: the test failed. The provider refused the key.');
    // Text worked and the request with tools failed (a server without tool support answers 400).
    expect(testResultText(t as never, 'm', { ok: false, text: true, tools: false, vision: false, failure: 'PROVIDER_ERROR', httpStatus: 400, ms: 1 })).toBe(
      'm: text works, but the request with tools failed. The provider answered with an error. The assistant always sends its tools, so it cannot use this model.',
    );
    expect(testResultText(t as never, 'm', { ok: false, text: false, tools: false, vision: false, failure: 'OUT_OF_TOKENS', httpStatus: null, ms: 1 })).toContain('used up its answer limit');
  });

  it('the result’s status region is never display: none while empty (it must stay in the accessibility tree)', async () => {
    const css = fs.readFileSync(path.resolve('src/client/styles/app.css'), 'utf8');
    expect(css).not.toMatch(/\.cc-ai-test:empty\s*\{[^}]*display:\s*none/u);
    wrap(<AiConnectionsAdminSection />);
    const status = await screen.findByTestId('ai-conn-test-result');
    expect(status.getAttribute('role')).toBe('status');
    expect(screen.getByTestId('ai-conn-not-yet')).toBeTruthy();
  });
});

describe('S60 (THM-9): theme pictures on Admin → AI tools', () => {
  it.each([
    ['en', 'Test model: local-small', 'Test picture generation: local-small'],
    ['tr', 'Modeli dene: local-small', 'Resim üretimini dene: local-small'],
  ] as const)('gives both actions distinct accessible names in %s', async (locale, model, pictures) => {
    wrap(<AiConnectionsAdminSection />, locale);
    const section = within(await screen.findByTestId('ai-connections'));
    expect(await section.findByRole('button', { name: model })).not.toBe(
      section.getByRole('button', { name: pictures }),
    );
  });

  it('a school connection that makes pictures has Test picture generation and its picture mark; usage counts pictures', async () => {
    answers['POST /api/admin/ai-connections/:connectionId/test-pictures'] = { ok: true, image: true, imageReference: true, failure: null, httpStatus: null, pictureLimit: null, connectionChanged: false, ms: 5 };
    wrap(<AiConnectionsAdminSection />);
    const section = await screen.findByTestId('ai-connections');
    expect((await within(section).findAllByText('(makes pictures)')).length).toBe(1);
    expect(within(section).getAllByText('(pictures not tested)').length).toBe(1);
    expect(within(section).getAllByText('(tested with tools; reads pictures)').length).toBe(1);
    expect(within(section).getByText('12 messages, 1,500 tokens, 3 pictures')).toBeTruthy();
    fireEvent.click(within(section).getByRole('button', { name: 'Test picture generation: local-small' }));
    expect(await within(section).findByText('local-small: makes pictures, also from a reference picture.')).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/test-pictures'))!.input).toEqual({ connectionId: 'c1', model: 'local-small' });
  });

  it('a connection that makes no pictures (Anthropic) has no Test picture generation', async () => {
    answers['GET /api/admin/ai-connections'] = adminData({ connections: [conn({ type: 'anthropic', baseUrl: null, localNetwork: false })] });
    wrap(<AiConnectionsAdminSection />);
    const section = await screen.findByTestId('ai-connections');
    await within(section).findByText('School server');
    expect(within(section).queryByRole('button', { name: /^Test picture generation/u })).toBeNull();
    expect(within(section).getByText(/None of the school’s connections can make pictures/u)).toBeTruthy();
  });

  it('while pictures cannot be made a calm note says why (no alert); ready: the connection by name, no note', async () => {
    wrap(<AiConnectionsAdminSection />);
    const hint = await screen.findByTestId('ai-pictures-off-hint');
    expect(hint.getAttribute('role')).toBe('note');
    expect(hint.textContent).toContain('choose a picture connection and model below');
    // The reader is the administrator: no "an administrator can turn it on".
    expect(hint.textContent).not.toContain('An administrator');
    expect(hint.querySelector('svg')).not.toBeNull();
    cleanup();
    answers['GET /api/admin/ai-connections'] = adminData({ settings: settings({ pictureConnectionId: 'c1', pictureModel: 'local-small' }), pictures: { ready: true, reason: null, monthImages: 3 } });
    wrap(<AiConnectionsAdminSection />);
    expect((await screen.findByTestId('ai-pictures-ready')).textContent).toBe('Ready: administrators can make theme pictures with School server (local-small).');
    expect(screen.queryByTestId('ai-pictures-off-hint')).toBeNull();
    expect(screen.getByTestId('ai-pictures-usage').textContent).toBe('Pictures this month on the picture connection: 3 of 150.');
  });

  it('choosing the picture connection, the teacher switch and the limits save through the settings', async () => {
    answers['PUT /api/admin/ai-connection-settings'] = settings();
    wrap(<AiConnectionsAdminSection />);
    const part = await screen.findByTestId('ai-pictures');
    fireEvent.change(within(part).getByLabelText('Picture connection and model'), { target: { value: JSON.stringify(['c1', 'local-small']) } });
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.filter((c) => c.method === 'PUT').pop()!.input).toEqual({ pictureConnectionId: 'c1', pictureModel: 'local-small' });
    fireEvent.click(within(part).getByRole('switch', { name: /Teachers may make theme pictures/u }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT').pop()!.input).toEqual({ teacherPicturesAllowed: true }));
    const puts = () => calls.filter((c) => c.method === 'PUT').length;
    const before = puts();
    const invalid = 'Pictures a month is a whole number from 1 to 10,000; pictures a day and per theme from 1 to 1,000.';
    fireEvent.change(within(part).getByLabelText('Pictures per theme'), { target: { value: '0' } });
    fireEvent.click(within(part).getByRole('button', { name: 'Save picture limits' }));
    expect(await within(part).findByText(invalid)).toBeTruthy();
    // Over the contract's cap: named on the page, never sent (the server would only refuse it).
    fireEvent.change(within(part).getByLabelText('Pictures per theme'), { target: { value: '40' } });
    fireEvent.change(within(part).getByLabelText('Pictures a day per person'), { target: { value: '2000' } });
    fireEvent.click(within(part).getByRole('button', { name: 'Save picture limits' }));
    expect(await within(part).findByText(invalid)).toBeTruthy();
    expect(puts()).toBe(before);
    expect(within(part).getByText('From 1 to 1,000.')).toBeTruthy();
    fireEvent.change(within(part).getByLabelText('Pictures a day per person'), { target: { value: '20' } });
    fireEvent.change(within(part).getByLabelText('Pictures per theme'), { target: { value: '40' } });
    fireEvent.click(within(part).getByRole('button', { name: 'Save picture limits' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT').pop()!.input).toEqual({ pictureMonthlyLimit: 150, pictureDailyLimit: 20, pictureBuildLimit: 40 }));
  });

  it('picture test results in words, in English and Turkish', () => {
    const en = (k: string, v?: Record<string, string | number>) => translate('en', k, v);
    const tr = (k: string, v?: Record<string, string | number>) => translate('tr', k, v);
    const r = { ok: true, image: true, imageReference: false, failure: null, httpStatus: null, pictureLimit: null, connectionChanged: false, ms: 1 } as const;
    expect(pictureTestText(en as never, 'm', { ...r, failure: 'PROVIDER_ERROR', httpStatus: 400 })).toBe('m: makes pictures, but not from a reference picture. The provider answered with an error.');
    expect(pictureTestText(en as never, 'm', { ...r, ok: false, image: false, failure: 'BLOCKED', httpStatus: 400 })).toContain('m: the picture test failed. The provider blocked');
    expect(pictureTestText(tr as never, 'm', { ...r, imageReference: true })).toBe('m: resim yapabiliyor, örnek bir resimden de.');
    expect(pictureTestText(en as never, 'm', { ...r, failure: 'OVER_BUDGET' })).toContain('a picture from a reference was not tried');
    // A picture budget stopped the test: which limit, never the token budget's words.
    const month = pictureTestText(en as never, 'm', { ...r, ok: false, image: false, pictureLimit: 'month' });
    expect(month).toBe('m: “Test picture generation” sent no requests. This month’s pictures on this connection are used up. Raise “Pictures a month” under Theme pictures to test again.');
    const day = pictureTestText(en as never, 'm', { ...r, pictureLimit: 'day' });
    expect(day).toBe('m: makes pictures; a picture from a reference was not tried. You have made today’s pictures. Raise “Pictures a day per person” under Theme pictures, or test again tomorrow.');
    for (const text of [month, day]) expect(text).not.toContain(translate('en', 'aiConn.failure.OVER_BUDGET'));
    // A changed connection (D-344): never "works", whatever the previous configuration could do.
    const stopped = { ...r, ok: false, imageReference: true, failure: 'NOT_AVAILABLE', connectionChanged: true } as const;
    expect(pictureTestText(en as never, 'm', stopped)).toBe('The connection changed during the test, so the result for m was not saved.');
    expect(pictureTestText(tr as never, 'm', stopped)).toBe('Bağlantı deneme sırasında değiştiği için m modelinin sonucu kaydedilmedi.');
    expect(pictureTestText(tr as never, 'm', { ...r, pictureLimit: 'day' })).toContain('Bugünkü resim hakkınızı kullandınız.');
  });

  it('a model mark is one sentence per language (S60: whole keys, natural Turkish)', () => {
    const tr = (k: string, v?: Record<string, string | number>) => translate('tr', k, v);
    const m = { name: 'm', testedAt: 1, text: true, tools: true, vision: true, imageTestedAt: null, image: null, imageReference: null, effort: null, efforts: null };
    expect(modelMark(tr as never, m)).toBe('araçlarla denendi, resimleri anlayabiliyor');
    expect(modelMark(tr as never, { ...m, tools: false })).toBe('yalnızca metin, araçlar çalışmadı; resimleri anlayabiliyor');
    expect(modelMark(tr as never, { ...m, vision: false })).toBe('araçlarla denendi');
  });
});

describe('D-358: how hard a model thinks', () => {
  const state = (over: Record<string, string>) => ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map((level) => ({ level, state: over[level] ?? 'accepted' }));
  const withModel = (m: Record<string, unknown>) => adminData({ connections: [conn({ models: [{ ...conn().models[0], ...m }] })] });

  it('an untested model says to test first; a tested one whose levels stayed unknown says that; neither offers a level', async () => {
    wrap(<AiConnectionsAdminSection />);
    // local-large was never tested, local-small was.
    const first = await screen.findByText('Thinking level: provider’s default. Test the model to see which levels it accepts.');
    expect(first.closest('li')!.textContent).toContain('local-large');
    const unknown = screen.getByText('Thinking level: provider’s default. It is not known which levels this model accepts. Test it again; if this line stays, no level can be chosen.');
    expect(unknown.closest('li')!.textContent).toContain('local-small');
    expect(screen.queryByLabelText(/^Thinking level of/u)).toBeNull();
  });

  it('“(not tried)” is explained, only while such a level is offered', async () => {
    const help = 'Not tried: the test asks about only a few levels. Choose one and test again to check it.';
    answers['GET /api/admin/ai-connections'] = withModel({ efforts: state({ max: 'refused', low: 'untried' }) });
    wrap(<AiConnectionsAdminSection />);
    expect(await screen.findByText(help)).toBeTruthy();
    cleanup();
    answers['GET /api/admin/ai-connections'] = withModel({ efforts: state({ max: 'refused' }) });
    wrap(<AiConnectionsAdminSection />);
    await screen.findByLabelText('Thinking level of local-small');
    expect(screen.queryByText(help)).toBeNull();
  });

  /** PATCH requests that wait until the test lets them go. */
  function slowSaves() {
    const waiting: Array<{ level: unknown; done: () => void; fail: () => void }> = [];
    answers['PATCH /api/admin/ai-connections/:connectionId'] = (input: any) =>
      new Promise((resolve, reject) => waiting.push({ level: input.effort.level, done: () => resolve({ ok: true }), fail: () => reject(new Error('refused')) }));
    return waiting;
  }
  const picker = async () => (await screen.findByLabelText('Thinking level of local-small')) as HTMLSelectElement;

  it('a choice shows at once and keeps the focus while it is saved; of quick changes the last one wins', async () => {
    answers['GET /api/admin/ai-connections'] = withModel({ efforts: state({}) });
    const saves = slowSaves();
    wrap(<AiConnectionsAdminSection />);
    const select = await picker();
    select.focus();
    fireEvent.change(select, { target: { value: 'low' } });
    await waitFor(() => expect(saves).toHaveLength(1));
    // Not saved yet, the list still holds the old value: the choice is there, usable and focused.
    expect(select.value).toBe('low');
    expect(select.disabled).toBe(false);
    expect(document.activeElement).toBe(select);
    fireEvent.change(select, { target: { value: 'medium' } });
    fireEvent.change(select, { target: { value: 'high' } });
    expect(select.value).toBe('high');
    // One save at a time: the one in between is never sent, and the first one's end changes nothing on screen.
    expect(saves).toHaveLength(1);
    saves[0]!.done();
    await waitFor(() => expect(saves).toHaveLength(2));
    expect(select.value).toBe('high');
    let reload!: (v: unknown) => void;
    answers['GET /api/admin/ai-connections'] = () => new Promise((r) => (reload = r));
    saves[1]!.done();
    await waitFor(() => expect(reload).toBeTruthy());
    // No flash of the old value until the reload is there.
    expect(select.value).toBe('high');
    reload(withModel({ effort: 'high', efforts: state({}) }));
    await waitFor(() => expect(select.value).toBe('high'));
    expect(saves.map((x) => x.level)).toEqual(['low', 'high']);
    expect(await picker()).toBe(select);
    expect(document.activeElement).toBe(select);
  });

  it('a failed save shows the stored value again with the error, and the list as it is now (another tab’s test)', async () => {
    clearAllToasts();
    answers['GET /api/admin/ai-connections'] = withModel({ effort: 'low', efforts: state({}) });
    const saves = slowSaves();
    wrap(<AiConnectionsAdminSection />);
    const select = await picker();
    select.focus();
    fireEvent.change(select, { target: { value: 'max' } });
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(select.value).toBe('max');
    // Meanwhile another tab's test saw "max" refused.
    answers['GET /api/admin/ai-connections'] = withModel({ effort: 'low', efforts: state({ max: 'refused' }) });
    saves[0]!.fail();
    await waitFor(() => expect(select.value).toBe('low'));
    expect(currentToasts().map((x) => x.kind)).toEqual(['error']);
    expect(await screen.findByText('Refused by this model: Highest.')).toBeTruthy();
    expect([...select.options].map((o) => o.value)).not.toContain('max');
    expect(document.activeElement).toBe(select);
    clearAllToasts();
  });

  it('changing the address in the edit form says that the levels go back to the default', async () => {
    wrap(<AiConnectionsAdminSection />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByTestId('ai-conn-dialog');
    expect(within(dialog).queryByTestId('ai-conn-address-drops-levels')).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/^Address/u), { target: { value: 'http://127.0.0.1:9999/v1' } });
    expect(within(dialog).getByTestId('ai-conn-address-drops-levels').textContent).toBe('Every model’s thinking level also goes back to the provider’s default.');
  });

  it('offers the default first, then only levels that were not refused; refused ones are named; a choice is saved', async () => {
    answers['GET /api/admin/ai-connections'] = withModel({ efforts: state({ minimal: 'refused', max: 'refused', medium: 'untried' }) });
    wrap(<AiConnectionsAdminSection />);
    const select = (await screen.findByLabelText('Thinking level of local-small')) as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['Provider’s default', 'Low', 'Medium (not tried)', 'High', 'Very high']);
    expect(select.value).toBe('');
    // The shared help is read with the select.
    expect(document.getElementById(select.getAttribute('aria-describedby')!)!.textContent).toContain('slower and costs more');
    expect(screen.getByText('Refused by this model: Minimal and Highest.')).toBeTruthy();
    fireEvent.change(select, { target: { value: 'high' } });
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')!.input).toEqual({ connectionId: 'c1', effort: { model: 'local-small', level: 'high' } });
  });

  it('back to the provider’s default sends null; a chosen level that was refused later stays visible as refused', async () => {
    answers['GET /api/admin/ai-connections'] = withModel({ effort: 'max', efforts: state({ max: 'refused' }) });
    wrap(<AiConnectionsAdminSection />);
    const select = (await screen.findByLabelText('Thinking level of local-small')) as HTMLSelectElement;
    expect(select.selectedOptions[0]!.textContent).toBe('Highest (refused)');
    expect(screen.getByText(/The model refused the chosen level/u)).toBeTruthy();
    fireEvent.change(select, { target: { value: '' } });
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.input).toEqual({ connectionId: 'c1', effort: { model: 'local-small', level: null } }));
  });

  it('a model that takes no level says so; Turkish has its own words; a teacher’s own connection has the same choice', async () => {
    answers['GET /api/admin/ai-connections'] = withModel({ efforts: state({ minimal: 'refused', low: 'refused', medium: 'refused', high: 'refused', xhigh: 'refused', max: 'refused' }) });
    wrap(<AiConnectionsAdminSection />);
    expect(await screen.findByText(/this model does not accept one here/u)).toBeTruthy();
    cleanup();
    answers['GET /api/teacher/ai-connections'] = {
      allowed: true,
      connections: [conn({ type: 'openai', baseUrl: null, localNetwork: false, scope: 'personal', models: [{ ...conn().models[0], efforts: state({ max: 'refused' }) }] })],
      schoolDefault: null,
      chatgptAvailable: false,
      proof: 'none',
    };
    wrap(<OwnAiConnectionsSection />, 'tr');
    const select = (await screen.findByLabelText('local-small için düşünme düzeyi')) as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['Sağlayıcının varsayılanı', 'En düşük', 'Düşük', 'Orta', 'Yüksek', 'Çok yüksek']);
    fireEvent.change(select, { target: { value: 'low' } });
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.path).toBe('/api/teacher/ai-connections/:connectionId'));
  });
});
