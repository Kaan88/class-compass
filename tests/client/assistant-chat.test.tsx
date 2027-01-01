// @vitest-environment jsdom
/**
 * The Assistant page on screen (S19b, D-180): the reason it cannot be used, the privacy line, a streamed
 * answer read from Server-Sent Events (events outside the contract's allow-list are dropped), "looked at"
 * lines, the change card whose Yes sends only Yes (never a tool or arguments), Copy on answers with the
 * note that nothing is ever sent from the app, a failed answer shown as words without provider text,
 * the administrator's section, and the Turkish strings. Fictional data only.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/shared/i18n/areas/staff.ts';
import type { Locale } from '../../src/shared/i18n/index.ts';

const calls: Array<{ path: string; method: string; input: any }> = [];
let answers: Record<string, unknown> = {};
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/api.ts')>()),
  call: (ep: { path: string; method: string }, input: unknown) => {
    calls.push({ path: ep.path, method: ep.method, input });
    const a = answers[`${ep.method} ${ep.path}`];
    return a instanceof Error ? Promise.reject(a) : Promise.resolve(typeof a === 'function' ? a(input) : (a ?? { ok: true }));
  },
}));
const navigations: unknown[] = [];
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => (to: unknown) => {
    navigations.push(to);
    return Promise.resolve();
  },
  Link: ({ children }: { children: ReactNode }) => <a href="#x">{children}</a>,
}));

const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');
const { ME_KEY } = await import('../../src/client/lib/session.ts');
const { default: AssistantChatPage, readRun, failureText } = await import('../../src/client/modules/assistantChat/AssistantChatPage.tsx');
const { AssistantChatAdminSection } = await import('../../src/client/routes/admin/AssistantChatAdmin.tsx');
const { assistantChatClientManifest } = await import('../../src/client/modules/assistantChat/manifest.tsx');
const { en, tr } = await import('../../src/shared/i18n/areas/assistantChat.ts');
const { translate } = await import('../../src/shared/i18n/index.ts');

const CHAT = '00000000-0000-7000-8000-0000000000a1';
const USER_MSG = '00000000-0000-7000-8000-0000000000b1';
const BOT_MSG = '00000000-0000-7000-8000-0000000000b2';
const RUN = '00000000-0000-7000-8000-0000000000c1';
const status = (over: Record<string, unknown> = {}) => ({
  available: true,
  unavailable: null,
  studentNames: false,
  connections: [{ id: 'conn-1', name: 'School model', type: 'openai', scope: 'school', models: [{ name: 'fake-chat', tools: true }] }],
  defaultConnectionId: 'conn-1',
  defaultModel: 'fake-chat',
  retentionDays: 365,
  ...over,
});
const summary = { id: CHAT, title: 'Homework for 3-A', createdAt: 1, lastMessageAt: 1_700_000_000_000, archived: false, connectionId: 'conn-1', model: 'fake-chat' };
const pendingCall = { id: 'call_hw', tool: 'create_homework', readOnly: false, state: 'pending', target: '3-A English', changes: [
    { key: 'title', kind: 'text', value: 'Read chapter 3', optionKey: null, items: [] },
    { key: 'dueOn', kind: 'text', value: '2026-11-13', optionKey: null, items: [] },
  ],
  failed: null,
};
const detail = (over: Record<string, unknown> = {}) => ({
  chat: summary,
  messages: [
    { id: USER_MSG, role: 'user', text: 'Set reading homework for Defne Yıldız’s class', createdAt: 1, status: 'complete', errorCode: null, calls: [] },
    {
      id: BOT_MSG,
      role: 'assistant',
      text: 'I will set it.',
      createdAt: 2,
      status: 'complete',
      errorCode: null,
      calls: [{ id: 'call_r', tool: 'class_roster', readOnly: true, state: 'auto', target: '3-A English', changes: [], failed: false }, pendingCall],
    },
  ],
  runId: null,
  compacted: false,
  ...over,
});
const me = { id: 'u1', role: 'teacher', classroomMode: false, pinUnlocked: true, locale: 'en' };

function wrap(node: ReactNode, locale: Locale = 'en', qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  qc.setQueryData(ME_KEY, me);
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider locale={locale}>{node}</I18nProvider>
    </QueryClientProvider>,
  );
}

/** A fetch that answers the run's event stream with these SSE blocks. */
function sse(blocks: unknown[]) {
  const body = blocks.map((b) => (typeof b === 'string' ? b : `data: ${JSON.stringify(b)}\n\n`)).join('');
  return vi.fn(async () => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }));
}

beforeEach(() => {
  calls.length = 0;
  navigations.length = 0;
  answers = {
    'GET /api/teacher/assistant-chat': status(),
    'GET /api/teacher/assistant-chat/chats': { chats: [summary] },
    'GET /api/teacher/assistant-chat/chats/:chatId': detail(),
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([
  ['en', 'Look at theme pictures', 'The connection or its ability to read pictures changed during this answer. Send your message again.'],
  ['tr', 'Tema resimlerine bak', 'Yanıt hazırlanırken bağlantı ya da modelin resimleri inceleme özelliği değişti. Mesajınızı yeniden gönderin.'],
] as const)('THM-11 F2/F8: labels picture activity and explains a lost vision mark in %s', async (locale, label, stopped) => {
  const msg = detail().messages[1]!;
  answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({ messages: [{
    ...msg, calls: [{ ...pendingCall, tool: 'look_at_theme_pictures', readOnly: true, state: 'auto', changes: [], failed: false, target: null }],
  }] });
  wrap(<AssistantChatPage search={{ chat: CHAT }} />, locale);
  expect((await screen.findByTestId('assistant-activity')).textContent).toContain(label);
  expect(failureText((key) => translate(locale, key), 'ASSISTANT_VISION_CHANGED')).toBe(stopped);
});

describe('S62 theme-build cards (THM-10)', () => {
  it.each([1, 2])('THM-10: the built-in mascot leads to the other pictures (allowance: %s)', async (today) => {
    const msg = detail().messages[1]!;
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({ messages: [{
      ...msg, calls: [{ ...pendingCall, id: 'start-owl', tool: 'theme_build_start', state: 'approved',
        failed: false, themeFlow: true, themeBuildPath: '/admin/themes?build=owl', pictureCount: 1, changes: [] }],
    }] });
    answers['GET /api/admin/assistant-chat/chats/:chatId/messages/:messageId/calls/:callId/build'] = {
      version: 9, maker: 'maker', left: { today, month: 30, build: 4 }, mascot: 'base', image: null,
      ready: 0, total: 2, working: 0, otherNeeded: 2, missing: [], uncertain: [], failures: [],
      actions: today >= 2 ? [{ kind: 'other', pictures: ['scene.back', 'pattern'], names: ['Board scene', 'Background pattern'], prompts: [] }] : [],
      save: 'waiting', saveWithFallback: null, saveWarnings: [],
    };
    wrap(<AssistantChatPage area="admin" search={{ chat: CHAT }} />);
    expect(await screen.findByRole('heading', { name: 'Step 3 of 4: Other pictures' })).toBeTruthy();
    expect(screen.getByText(/^This theme uses the built-in mascot\./u)).toBeTruthy();
    expect(screen.queryByText(/no mascot was queued/iu)).toBeNull();
    if (today === 1) {
      expect(screen.getByText('There aren’t enough pictures left today. Try tomorrow.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Make the other/u })).toBeNull();
    } else expect(screen.getByRole('button', { name: 'Make the other 2 pictures (paid)' })).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  it.each([
    ['en', 1, 'Step 3 of 4: Other pictures', 'You chose No picture for the resting mascot.'],
    ['en', 2, 'Step 3 of 4: Other pictures', 'You chose No picture for the resting mascot.'],
    ['tr', 2, '3. adım (4 adımdan): Diğer resimler', 'Dinlenen maskot için “Resim yok” seçtiniz.'],
  ] as const)('THM-10: No picture advances to other pictures (%s, allowance: %i)', async (locale, today, heading, note) => {
    const msg = detail().messages[1]!;
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({ messages: [{
      ...msg, calls: [{ ...pendingCall, id: 'start-owl', tool: 'theme_build_start', state: 'approved',
        failed: false, themeFlow: true, themeBuildPath: '/admin/themes?build=owl', pictureCount: 1, changes: [] }],
    }] });
    answers['GET /api/admin/assistant-chat/chats/:chatId/messages/:messageId/calls/:callId/build'] = {
      version: 9, maker: 'maker', left: { today, month: 30, build: 4 }, mascot: 'none', image: null,
      ready: 0, total: 2, working: 0, otherNeeded: 2, missing: [], uncertain: [], failures: [],
      actions: today >= 2 ? [{ kind: 'other', pictures: ['scene.back', 'pattern'], names: ['Board scene', 'Background pattern'], prompts: [] }] : [],
      save: 'waiting', saveWithFallback: null, saveWarnings: [],
    };
    wrap(<AssistantChatPage area="admin" search={{ chat: CHAT }} />, locale);
    expect(await screen.findByRole('heading', { name: heading })).toBeTruthy();
    expect(screen.getByText((value) => value.startsWith(note))).toBeTruthy();
    expect(screen.queryByText((value) => value.startsWith(translate(locale, 'themeDesign.usingBaseMascot')))).toBeNull();
    const make = translate(locale, 'assistantChat.flow.other', { count: 2 });
    if (today === 1) {
      expect(screen.getByText('There aren’t enough pictures left today. Try tomorrow.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: make })).toBeNull();
    } else expect(screen.getByRole('button', { name: make })).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  it('F5: waits for a press on the free save when the resting mascot was left out', async () => {
    const endpoint = '/api/admin/assistant-chat/chats/:chatId/messages/:messageId/calls/:callId/build';
    const msg = detail().messages[1]!;
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({ messages: [{
      ...msg, calls: [{ ...pendingCall, id: 'start-owl', tool: 'theme_build_start', state: 'approved',
        failed: false, themeFlow: true, themeBuildPath: '/admin/themes?build=owl', pictureCount: 1, changes: [] }],
    }] });
    let saved = false;
    answers[`GET ${endpoint}`] = () => ({
      version: 9, maker: null, left: { today: 10, month: 30, build: 4 }, mascot: 'none', image: null,
      ready: 19, total: 19, working: 0, otherNeeded: 0, missing: [], uncertain: [], failures: [],
      actions: [], save: saved ? 'saved' : 'manual', saveWithFallback: null, saveWarnings: [],
    });
    answers[`POST ${endpoint}/save`] = () => { saved = true; return { saved: true }; };
    wrap(<AssistantChatPage area="admin" search={{ chat: CHAT }} />);
    const save = await screen.findByRole('button', { name: 'Save private draft now (free)' });
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
    fireEvent.click(save);
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toEqual([{
      path: endpoint + '/save', method: 'POST', input: { chatId: CHAT, messageId: BOT_MSG, callId: 'start-owl', version: 9, acceptFallback: false },
    }]));
  });
  it.each([
    ['en', /already in use/u, /without school, class or personal names/u],
    ['tr', /zaten kullanımda/u, /okul, sınıf veya kişi adı kullanmayın/u],
  ] as const)('explains a failed approved start on the card in %s', async (locale, keyTaken, nameInPrompt) => {
    const current = detail();
    const msg = current.messages[1]!;
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({ messages: [{
      ...msg, calls: ['THEME_KEY_TAKEN', 'NAME_IN_PROMPT'].map((failure) => ({
        ...pendingCall, id: failure, tool: 'theme_build_start', state: 'approved', failed: true,
        themeStartFailure: failure, pictureCount: 1, target: 'Owl Tower', changes: [],
      })),
    }] });
    wrap(<AssistantChatPage area="admin" search={{ chat: CHAT }} />, locale);
    const cards = await screen.findAllByTestId('assistant-card-decided');
    expect(cards.map((c) => c.textContent)).toEqual([expect.stringMatching(keyTaken), expect.stringMatching(nameInPrompt)]);
  });

  it('THM-10: failed pictures show the paid result, repeat advice and an explicitly free draft save', async () => {
    const current = detail();
    const endpoint = '/api/admin/assistant-chat/chats/:chatId/messages/:messageId/calls/:callId/build';
    const buildPath = '/admin/themes?build=owl';
    const msg = current.messages[1]!;
    let saved = false;
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({ messages: [{
      ...msg, calls: [{ ...pendingCall, id: 'start-owl', tool: 'theme_build_start', state: 'approved',
        failed: false, themeFlow: true, themeBuildPath: buildPath, pictureCount: 1, changes: [] }],
    }] });
    answers[`GET ${endpoint}`] = () => ({
      version: 9, maker: 'maker', left: { today: 10, month: 30, build: 4 }, mascot: 'ready', image: null,
      ready: 23, total: 25, working: 0, otherNeeded: 2, missing: ['Celebration picture 2', 'Sleepy mascot'],
      uncertain: ['Sleepy mascot'],
      failures: [
        { name: 'Celebration picture 2', reason: 'Cut off', charged: true, repeated: true },
        { name: 'Sleepy mascot', reason: 'Not made', charged: false, repeated: false },
      ],
      actions: saved ? [] : [{ kind: 'other', pictures: ['celebration.sprites.1', 'mascot.sleepy'], names: ['Celebration picture 2', 'Sleepy mascot'], prompts: ['A curled ribbon', 'Draw a drowsy owl'] }],
      save: saved ? 'saved' : 'waiting',
      saveWithFallback: saved ? null : { basePictures: ['Celebration picture 2'], restingPictures: ['Sleepy mascot'] },
      saveWarnings: saved ? ['Example ground-picture warning'] : [],
    });
    answers[`POST ${endpoint}/save`] = () => { saved = true; return { saved: true }; };
    wrap(<AssistantChatPage area="admin" search={{ chat: CHAT }} />);
    const save = await screen.findByRole('button', { name: 'Save private draft now (free)' });
    expect(screen.getByRole('button', { name: 'Make the other 2 pictures (paid)' })).toBeTruthy();
    expect(screen.getByText(/2 pictures couldn’t be made or used.*1 of these attempts counted as a paid try.*won’t retry/u)).toBeTruthy();
    expect(screen.getByText(/may already have been charged: Sleepy mascot/u)).toBeTruthy();
    expect(screen.getByRole('link', { name: /check on the build page/iu }).getAttribute('href')).toBe(buildPath);
    expect(screen.getByText(/A curled ribbon/u).closest('details')?.open).toBe(false);
    const advice = screen.getByText(/refused more than once: Celebration picture 2/u);
    expect(advice.textContent).toMatch(/Each try counts.*Built-in theme’s picture.*No picture.*Upload picture.*extra words/u);
    expect(screen.queryByText(/same reason/u)).toBeNull();
    expect(screen.getByRole('link', { name: 'Open picture choices' }).getAttribute('href')).toBe(buildPath);
    expect(screen.getByText(/1 place will use the built-in theme’s picture: Celebration picture 2/u)).toBeTruthy();
    expect(screen.getByText(/These poses will use your resting mascot: Sleepy mascot/u)).toBeTruthy();
    expect(screen.getByText(/Keep this chat open, or open it again/u)).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.click(save);
    expect(await screen.findByText('Example ground-picture warning')).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST')).toEqual([{
      path: endpoint + '/save', method: 'POST', input: { chatId: CHAT, messageId: BOT_MSG, callId: 'start-owl', version: 9, acceptFallback: true },
    }]);
  });

  it('THM-10: only the newest expired build shows the missing-item notice', async () => {
    const msg = detail().messages[1]!;
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({ messages: [{
      ...msg, calls: ['old', 'new'].map((id) => ({
        ...pendingCall, id, tool: 'theme_build_start', state: 'approved', themeFlow: true, failed: false, changes: [],
      })),
    }] });
    const { ApiError } = await import('../../src/client/lib/api.ts');
    answers['GET /api/admin/assistant-chat/chats/:chatId/messages/:messageId/calls/:callId/build'] =
      new ApiError(404, 'NOT_FOUND', 'Build gone');
    wrap(<AssistantChatPage area="admin" search={{ chat: CHAT }} />);
    expect(await screen.findByText('This item no longer exists.')).toBeTruthy();
    expect(screen.getAllByTestId('assistant-theme-flow')).toHaveLength(1);
  });

  it('THM-10: watches both guided builds, including a collapsed older build until its first save', async () => {
    const endpoint = '/api/admin/assistant-chat/chats/:chatId/messages/:messageId/calls/:callId/build';
    const msg = detail().messages[1]!;
    const buildCall = (id: string, target: string) => ({
      ...pendingCall, id, target, tool: 'theme_build_start', state: 'approved', failed: false,
      themeFlow: true, themeBuildPath: '/admin/themes?build=' + id, pictureCount: 1, changes: [],
    });
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({ messages: [{
      ...msg, calls: [buildCall('owl', 'Owl Tower'), buildCall('fox', 'Fox Garden')],
    }] });
    let save = 'waiting';
    let working = 1;
    answers[`GET ${endpoint}`] = ({ callId }: { callId: string }) => ({
      version: 9, maker: 'maker', left: { today: 10, month: 30, build: 4 }, mascot: 'ready', image: null,
      ready: 24, total: 25, working: callId === 'owl' ? working : 0, otherNeeded: 0, missing: [], failures: [],
      uncertain: [], actions: callId === 'fox' ? [{
        kind: 'other', pictures: ['pattern'], names: ['Page pattern'], prompts: ['Small leaves'],
      }] : [], save: callId === 'owl' ? save : 'waiting', saveWithFallback: null, saveWarnings: [],
    });
    answers[`POST ${endpoint}/save`] = () => { save = 'saved'; return { saved: true }; };
    const qc = new QueryClient();
    wrap(<AssistantChatPage area="admin" search={{ chat: CHAT }} />, 'en', qc);
    const [owl, fox] = await screen.findAllByTestId('assistant-theme-flow') as HTMLDetailsElement[];
    expect(owl?.querySelector('summary')?.textContent).toBe('Owl Tower');
    expect(owl?.open).toBe(false);
    expect(fox?.open).toBe(true);
    expect(screen.getAllByTestId('assistant-theme-build-link').map((link) => link.getAttribute('href'))).toContain('/admin/themes?build=owl');
    await waitFor(() => expect(calls.filter((c) => c.path === endpoint).map((c) => c.input.callId)).toEqual(['owl', 'fox']));
    working = 0;
    save = 'ready';
    await qc.refetchQueries({ queryKey: ['sensitive', 'assistant-theme-flow', CHAT, BOT_MSG, 'owl'] });
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST').map((c) => c.input.callId)).toEqual(['owl']));
    expect(fox?.open).toBe(true);
    await waitFor(() => expect(screen.getAllByTestId('assistant-theme-flow')).toHaveLength(1));
    const paid = await within(fox!).findByRole('button', { name: /Make the other picture/u });
    paid.focus();
    fireEvent.click(paid);
    expect(document.activeElement).toBe(within(fox!).getByRole('heading'));
    expect(calls.find((c) => c.method === 'POST' && c.path.endsWith('/make'))?.input).toMatchObject({ callId: 'fox', pictures: ['pattern'] });
  });

  it.each([
    ['en', '3 pictures will be made. The school pays for each picture.', 'Look at the pictures', '1 item', 'Show what is sent', /the built-in theme’s picture stays/u],
    ['tr', '3 resim oluşturulacak. Okul her resim için ücret öder.', 'Resimlere bak', '1 öğe', 'Gönderilecek talimatları göster', /hazır temanın resmi kalır/u],
  ] as const)('labels the cost, omitted pictures and folded instructions in %s without polling an old start card', async (locale, cost, link, singular, instructions, fallback) => {
    const path = '/admin/themes?build=test-fox';
    const current = detail();
    const msg = current.messages[1]!;
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({ messages: [{
      ...msg, calls: [
        { ...pendingCall, id: 'build-start', tool: 'theme_build_start', state: 'approved', failed: false, themeBuildPath: path },
        { ...pendingCall, id: 'build-make', tool: 'theme_build_make', pictureCount: 3, changes: [
          { key: 'pictures', kind: 'list', value: '', optionKey: null, items: ['Resting mascot'] },
          { key: 'picturePrompts', kind: 'list', value: '', optionKey: null, items: ['The owl has a scarf.'] },
          { key: 'pictureOmitted', kind: 'list', value: '', optionKey: null, items: ['Top bar'] },
        ] },
      ],
    }] });
    wrap(<AssistantChatPage area="admin" search={{ chat: CHAT }} />, locale);
    expect((await screen.findByTestId('assistant-picture-cost')).textContent).toBe(cost);
    expect(screen.getByRole('link', { name: link }).getAttribute('href')).toBe(path);
    expect(screen.queryByTestId('assistant-theme-flow')).toBeNull();
    expect(screen.getByText(fallback).textContent).toContain('Top bar');
    expect(screen.getByText(singular)).toBeTruthy();
    expect(screen.getByText(instructions).closest('details')?.open).toBe(false);
  });
});

describe('assistant page (S19b, D-180)', () => {
  it('is a lazy "Today" page of the teacher menu with its own label in both languages', () => {
    const page = assistantChatClientManifest.teacherPages![0]!;
    expect(page).toMatchObject({ key: 'assistantChat', path: 'ai-assistant', group: 'today', labelKey: 'assistantChat.title' });
    expect(translate('en', 'assistantChat.title')).toBe('Assistant');
    expect(translate('tr', 'assistantChat.title')).toBe('Asistan');
  });

  it('explains why it cannot be used (off, AI tools off, no connection)', async () => {
    for (const [reason, text] of [
      ['OFF', 'The assistant is not switched on'],
      ['AI_TOOLS_OFF', 'AI tools are switched off at this school'],
      ['NO_CONNECTION', 'No connection to an AI provider can be used now'],
    ] as const) {
      answers['GET /api/teacher/assistant-chat'] = status({ available: false, unavailable: reason, connections: [] });
      wrap(<AssistantChatPage search={{}} />);
      expect(await screen.findByText(text)).toBeTruthy();
      expect(screen.queryByTestId('assistant-chat-list')).toBeNull();
      cleanup();
    }
  });

  it('lists chats, says what the provider sees, and opens a chat', async () => {
    wrap(<AssistantChatPage search={{}} />);
    expect((await screen.findByTestId('assistant-privacy')).textContent).toContain('the AI provider sees “Student 1”');
    fireEvent.click(await screen.findByText('Homework for 3-A'));
    expect(navigations.at(-1)).toMatchObject({ params: { page: 'ai-assistant' }, search: { chat: CHAT } });
    cleanup();
    answers['GET /api/teacher/assistant-chat'] = status({ studentNames: true });
    wrap(<AssistantChatPage search={{}} />);
    expect((await screen.findByTestId('assistant-privacy')).textContent).toContain('sees names');
  });

  it('shows "looked at" lines and a change card; Yes sends only Yes and follows the new answer', async () => {
    const fetch = sse([
      { type: 'tool', seq: 1, messageId: BOT_MSG, call: { ...pendingCall, state: 'approved', failed: false } },
      { type: 'text', seq: 2, messageId: '00000000-0000-7000-8000-0000000000b3', text: 'Done: the ' },
      // Not in the allow-list: dropped.
      { type: 'script', seq: 3, html: '<img src=x onerror=alert(1)>' },
      { type: 'text', seq: 4, messageId: '00000000-0000-7000-8000-0000000000b3', text: 'homework is set.' },
      { type: 'end', seq: 5, end: 'complete', reason: null },
    ]);
    vi.stubGlobal('fetch', fetch);
    answers['POST /api/teacher/assistant-chat/chats/:chatId/messages/:messageId/calls/:callId'] = { runId: RUN };
    wrap(<AssistantChatPage search={{ chat: CHAT }} />);
    expect((await screen.findByTestId('assistant-activity')).textContent).toBe('Looked at: Class list (3-A English)');
    const card = await screen.findByTestId('assistant-change-card');
    // Words, never the tool's or the argument's identifier.
    expect(card.textContent).toContain('Change: New homework');
    expect(card.textContent).not.toContain('create_homework');
    expect(within(card).getByText('Title')).toBeTruthy();
    expect(within(card).getByText('Due on')).toBeTruthy();
    expect(card.textContent).toContain('Read chapter 3');
    const waiting = screen.getByTestId('assistant-waiting');
    expect(within(waiting).getByRole('status').textContent).toBe('Waiting for your Yes');
    expect(within(waiting).getByText('No picture charge.')).toBeTruthy();
    expect(screen.getByText('Sending a message cancels the cards still waiting for your answer.')).toBeTruthy();
    expect(within(card).queryByTestId('assistant-card-yes')).toBeNull();
    expect(screen.getByTestId('assistant-activity').closest('details')?.open).toBe(false);
    // Delivery to parents is never from the app.
    expect(screen.getByTestId('assistant-parents-note').textContent).toContain('never sends anything to parents');
    // What the stored chat holds once the new answer is done (the page reloads it at the end of the run).
    const done = detail() as any;
    done.messages[1].calls[1] = { ...pendingCall, state: 'approved', failed: false };
    done.messages.push({ id: '00000000-0000-7000-8000-0000000000b3', role: 'assistant', text: 'Done: the homework is set.', createdAt: 3, status: 'complete', errorCode: null, calls: [] });
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = done;
    fireEvent.click(within(waiting).getByTestId('assistant-card-yes'));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    const answer = calls.find((c) => c.path.endsWith('/calls/:callId'))!;
    expect(answer.input).toEqual({ chatId: CHAT, messageId: BOT_MSG, callId: 'call_hw', approve: true });
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe(`/api/teacher/assistant-chat/runs/${RUN}/events?after=0`);
    expect(await screen.findByText('Done: the homework is set.')).toBeTruthy();
    expect((await screen.findByTestId('assistant-card-decided')).textContent).toBe('You said Yes. The change is made.');
    expect(document.body.innerHTML).not.toContain('onerror');
  });

  it('No sends approve: false', async () => {
    answers['POST /api/teacher/assistant-chat/chats/:chatId/messages/:messageId/calls/:callId'] = { runId: null };
    wrap(<AssistantChatPage search={{ chat: CHAT }} />);
    fireEvent.click(await screen.findByTestId('assistant-card-no'));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/calls/:callId'))).toBe(true));
    expect(calls.find((c) => c.path.endsWith('/calls/:callId'))!.input).toEqual({ chatId: CHAT, messageId: BOT_MSG, callId: 'call_hw', approve: false });
  });

  it('audit finding 5: the model picker shows the default for a chat that follows it, and when the chat’s own choice can no longer be used', async () => {
    const two = status({
      connections: [
        { id: 'conn-1', name: 'School model', type: 'openai', scope: 'school', models: [{ name: 'fake-chat', tools: true }] },
        { id: 'conn-2', name: 'Second model', type: 'openai', scope: 'school', models: [{ name: 'fake-other', tools: true }] },
      ],
      defaultConnectionId: 'conn-2',
      defaultModel: 'fake-other',
    });
    answers['GET /api/teacher/assistant-chat'] = two;
    for (const chat of [
      { ...summary, connectionId: null, model: null },
      { ...summary, connectionId: 'conn-gone', model: 'gone-model' },
    ]) {
      answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({ chat });
      wrap(<AssistantChatPage search={{ chat: CHAT }} />);
      await waitFor(() => expect((screen.getByLabelText('Model') as HTMLSelectElement).value).toBe('conn-2|fake-other'));
      cleanup();
    }
    // A chat's own usable choice is shown as it is.
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({ chat: { ...summary, connectionId: 'conn-1', model: 'fake-chat' } });
    wrap(<AssistantChatPage search={{ chat: CHAT }} />);
    await waitFor(() => expect((screen.getByLabelText('Model') as HTMLSelectElement).value).toBe('conn-1|fake-chat'));
  });

  it('decided cards say what happened in words', async () => {
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({
      messages: [
        {
          id: BOT_MSG,
          role: 'assistant',
          text: '',
          createdAt: 2,
          status: 'complete',
          errorCode: null,
          calls: [
            { ...pendingCall, id: 'a', state: 'declined' },
            { ...pendingCall, id: 'b', state: 'expired' },
            { ...pendingCall, id: 'c', state: 'approved', failed: true },
            { id: 'd', tool: 'unknown', readOnly: false, state: 'refused', target: null, changes: [], failed: true },
          ],
        },
      ],
    });
    wrap(<AssistantChatPage search={{ chat: CHAT }} />);
    const decided = (await screen.findAllByTestId('assistant-card-decided')).map((e) => e.textContent);
    expect(decided).toEqual(['You said No. Nothing was changed.', 'Not answered before the next message. Nothing was changed.', 'You said Yes, but the change could not be made.']);
    expect(screen.getByTestId('assistant-activity').textContent).toBe('The assistant cannot do this. Nothing was changed.');
    expect(screen.queryByTestId('assistant-card-yes')).toBeNull();
  });

  it('sends a message, streams the answer, then Copy copies it', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({ messages: [] });
    answers['POST /api/teacher/assistant-chat/chats/:chatId/messages'] = { runId: RUN, messageId: USER_MSG };
    vi.stubGlobal('fetch', sse([{ type: 'text', seq: 1, messageId: BOT_MSG, text: 'Dear parents, ' }, { type: 'text', seq: 2, messageId: BOT_MSG, text: 'next week…' }, { type: 'end', seq: 3, end: 'complete', reason: null }]));
    wrap(<AssistantChatPage search={{ chat: CHAT }} />);
    expect(await screen.findByTestId('assistant-suggestions')).toBeTruthy();
    fireEvent.click(screen.getByText('Draft a short, friendly note to parents about next week’s school trip.'));
    const box = screen.getByLabelText('Your message') as HTMLTextAreaElement;
    expect(box.value).toContain('note to parents');
    // After the answer the stored chat holds it (the page reloads it at the end of the run).
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({
      messages: [
        { id: USER_MSG, role: 'user', text: box.value, createdAt: 1, status: 'complete', errorCode: null, calls: [] },
        { id: BOT_MSG, role: 'assistant', text: 'Dear parents, next week…', createdAt: 2, status: 'complete', errorCode: null, calls: [] },
      ],
    });
    fireEvent.click(screen.getByTestId('assistant-send'));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.path.endsWith('/messages'))?.input).toMatchObject({ chatId: CHAT, text: expect.stringContaining('note to parents') }));
    expect(await screen.findByText('Dear parents, next week…')).toBeTruthy();
    fireEvent.click(await screen.findByTestId('assistant-copy'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Dear parents, next week…'));
  });

  it('D-358: an answer written without the chosen thinking level says so, live and when the chat is opened again; Turkish too', async () => {
    const said = 'The chosen thinking level was not accepted, so the provider’s default was used. Whoever manages this connection can choose another level.';
    const noted = detail({ messages: [{ id: BOT_MSG, role: 'assistant', text: 'Three children.', createdAt: 2, status: 'complete', errorCode: null, note: 'EFFORT_REFUSED', calls: [] }] });
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = noted;
    wrap(<AssistantChatPage search={{ chat: CHAT }} />);
    expect((await screen.findByTestId('assistant-effort-note')).textContent).toBe(said);
    cleanup();
    wrap(<AssistantChatPage search={{ chat: CHAT }} />, 'tr');
    expect((await screen.findByTestId('assistant-effort-note')).textContent).toBe('Seçilen düşünme düzeyi kabul edilmedi, sağlayıcının varsayılanı kullanıldı. Bağlantıyı yöneten kişi başka bir düzey seçebilir.');
    cleanup();
    // Left out without proof that it was the level: said in other words.
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = { ...noted, messages: [{ ...noted.messages[0]!, note: 'EFFORT_LEFT_OUT' as const }] };
    for (const [lang, words] of [
      ['en', 'The request with the chosen thinking level did not go through, so the provider’s default was used. The assistant does the same if it happens again in this chat.'],
      ['tr', 'Seçilen düşünme düzeyiyle gönderilen istek kabul edilmedi, sağlayıcının varsayılanı kullanıldı. Bu sohbette yine olursa asistan aynısını yapar.'],
    ] as const) {
      wrap(<AssistantChatPage search={{ chat: CHAT }} />, lang);
      expect((await screen.findByTestId('assistant-effort-note')).textContent).toBe(words);
      cleanup();
    }
    // While it is written: the note comes with the stream, before the chat is read again (the stream never ends here).
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        const blocks = [
          { type: 'note', seq: 1, messageId: BOT_MSG, note: 'EFFORT_REFUSED' },
          { type: 'text', seq: 2, messageId: BOT_MSG, text: 'Three' },
        ];
        for (const b of blocks) c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(b)}\n\n`));
      },
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })));
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({ messages: [{ id: USER_MSG, role: 'user', text: 'Who?', createdAt: 1, status: 'complete', errorCode: null, calls: [] }], runId: RUN });
    wrap(<AssistantChatPage search={{ chat: CHAT }} />);
    expect((await screen.findByTestId('assistant-effort-note')).textContent).toBe(said);
    expect(screen.getByText('Three')).toBeTruthy();
  });

  it('a failed answer shows the failure in words, never the provider’s text', async () => {
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({
      messages: [{ id: BOT_MSG, role: 'assistant', text: 'Partly', createdAt: 2, status: 'error', errorCode: 'KEY_REJECTED', calls: [] }],
    });
    wrap(<AssistantChatPage search={{ chat: CHAT }} />);
    expect((await screen.findByRole('alert')).textContent).toBe('This answer failed: The provider refused the key.');
    expect(failureText((k) => translate('en', k), 'AI_DAILY_LIMIT')).toBe('You have reached today’s message limit for this connection.');
    expect(failureText((k) => translate('en', k), 'something the provider said')).toBe(translate('en', 'common.error'));
  });

  it('D-204: a stream broken by the PIN lock is read on from where it broke once the chat shows again, so an end that is only an event gets its note', async () => {
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({ messages: [], runId: RUN });
    const urls: string[] = [];
    const fetch = vi.fn(async (url: string) => {
      urls.push(url);
      if (urls.length === 1) {
        // The lock closes the stream after one piece; behind it the run ends with only an end event.
        answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({ messages: [], runId: null });
        return new Response(`data: ${JSON.stringify({ type: 'text', seq: 1, messageId: BOT_MSG, text: 'Let me' })}

`, { status: 200 });
      }
      return new Response(`data: ${JSON.stringify({ type: 'end', seq: 2, end: 'error', reason: 'AI_DAILY_LIMIT' })}

`, { status: 200 });
    });
    vi.stubGlobal('fetch', fetch);
    wrap(<AssistantChatPage search={{ chat: CHAT }} />);
    expect(await screen.findByText(/You have reached today’s message limit for this connection/)).toBeTruthy();
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain(`/runs/${RUN}/events`);
    expect(urls[1]).toContain('after=1');
  });

  it('readRun stops at the end event and skips blocks that are not data', async () => {
    vi.stubGlobal('fetch', sse([': heartbeat\n\n', { type: 'text', seq: 1, messageId: BOT_MSG, text: 'a' }, { type: 'end', seq: 2, end: 'awaiting', reason: null }, { type: 'text', seq: 3, messageId: BOT_MSG, text: 'late' }]));
    const seen: unknown[] = [];
    await readRun(RUN, 0, (e) => seen.push(e), new AbortController().signal);
    expect(seen).toEqual([
      { type: 'text', seq: 1, messageId: BOT_MSG, text: 'a' },
      { type: 'end', seq: 2, end: 'awaiting', reason: null },
    ]);
  });

  it('a card in Turkish: tool, arguments, choices and lists in words, every item shown; the messages list has its own name', async () => {
    const marks = Array.from({ length: 15 }, (_, i) => `Öğrenci ${i + 1}: Yapıldı`);
    const card = {
      id: 'call_m',
      tool: 'set_homework_marks',
      readOnly: false,
      state: 'pending',
      target: '3-A İngilizce · “Okuma günlüğü”',
      changes: [
        { key: 'changes', kind: 'list', value: '', optionKey: null, items: marks },
        { key: 'module', kind: 'option', value: 'homework', optionKey: 'module.homework', items: [] },
        { key: 'enabled', kind: 'flag', value: 'false', optionKey: null, items: [] },
        { key: 'goalId', kind: 'missing', value: '', optionKey: null, items: [] },
      ],
      failed: null,
    };
    answers['GET /api/teacher/assistant-chat/chats/:chatId'] = detail({
      messages: [
        { id: BOT_MSG, role: 'assistant', text: '', createdAt: 2, status: 'complete', errorCode: null, calls: [{ id: 'r', tool: 'homework_check', readOnly: true, state: 'auto', target: '3-A İngilizce', changes: [], failed: false }, card] },
      ],
    });
    wrap(<AssistantChatPage search={{ chat: CHAT }} />, 'tr');
    const c = await screen.findByTestId('assistant-change-card');
    expect(c.textContent).toContain('Değişiklik: Ödev işaretleri');
    expect(c.textContent).toContain('İlgili: 3-A İngilizce · “Okuma günlüğü”');
    expect(c.textContent).not.toMatch(/set_homework_marks|assignmentId|changes|goalId/u);
    expect(within(c).getByText('İşaretler')).toBeTruthy();
    expect(within(c).getByText('15 öğe')).toBeTruthy();
    // Every item, the last one too (nothing is cut).
    expect(within(c).getAllByRole('listitem')).toHaveLength(15);
    expect(within(c).getByText('Öğrenci 15: Yapıldı')).toBeTruthy();
    expect(within(c).getByText('Ödevler')).toBeTruthy();
    expect(c.querySelector('[data-key="enabled"] dd')?.textContent).toBe('Hayır');
    expect(c.textContent).toContain('değişiklik reddedilir');
    expect(screen.getByTestId('assistant-activity').textContent).toBe('Bakıldı: Ödev kontrolü (3-A İngilizce)');
    expect(screen.getByTestId('assistant-messages').getAttribute('aria-label')).toBe('Mesajlar');
  });

  it('Turkish', async () => {
    wrap(<AssistantChatPage search={{ chat: CHAT }} />, 'tr');
    expect(await screen.findByText('Onayınız bekleniyor')).toBeTruthy();
    expect(screen.getByTestId('assistant-parents-note').textContent).toContain('velilere');
    expect(Object.keys(tr).sort()).toEqual(Object.keys(en).sort());
  });
});

describe('administrator section (S19b, D-180)', () => {
  it('cannot switch on without a ready connection; shows numbers only', async () => {
    answers['GET /api/admin/assistant-chat'] = { enabled: false, retentionDays: 365, aiToolsEnabled: false, readyConnections: 0, chats: 3, teachers: 2 };
    wrap(<AssistantChatAdminSection />);
    expect(await screen.findByText('Add a school connection above and test it first.')).toBeTruthy();
    expect((screen.getByRole('switch') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByTestId('assistant-admin-counts').textContent).toContain('Chats now: 3, by 2 accounts');
  });

  it('switches on and changes the retention', async () => {
    answers['GET /api/admin/assistant-chat'] = { enabled: true, retentionDays: 365, aiToolsEnabled: false, readyConnections: 1, chats: 0, teachers: 0 };
    answers['PUT /api/admin/assistant-chat'] = { enabled: true, retentionDays: 180, aiToolsEnabled: false, readyConnections: 1, chats: 0, teachers: 0 };
    wrap(<AssistantChatAdminSection />);
    expect(await screen.findByText('The AI tools switch below is off, so teachers cannot use the chat yet.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Delete a chat after its last message'), { target: { value: '180' } });
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.input).toEqual({ retentionDays: 180 }));
    expect(screen.getByRole('option', { name: '365 days (one school year)' })).toBeTruthy();
  });
});
