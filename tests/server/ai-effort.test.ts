/**
 * How hard a model thinks (D-358; ROADMAP "AI connections", part 1): the exact request body per provider and level
 * (and nothing at all without one), what "Test connection" finds out and at what cost, who may choose a
 * level, stored rows from before, and a real chat: refusal and one open retry, never a loop, thinking
 * blocks with tool calls, the token budget and the logs. Local fake provider and fictional data only (AI-1, PRIV-1).
 */
import type http from 'node:http';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AiEffort } from '../../src/shared/aiConnections.ts';
import { aiConnections, aiConnectionUsage, assistantChats, assistantMessages, auditEvents } from '../../src/server/db/schema.ts';
import { anthropicAdapter } from '../../src/server/modules/aiConnections/adapters/anthropic.ts';
import { geminiAdapter } from '../../src/server/modules/aiConnections/adapters/gemini.ts';
import { openAiAdapter } from '../../src/server/modules/aiConnections/adapters/openai.ts';
import { effortRefusalOf } from '../../src/server/modules/aiConnections/adapters/repair.ts';
import type { Adapter, ChatEvent, ChatMessage, EffortRequest, ProviderTarget, ToolDefinition } from '../../src/server/modules/aiConnections/adapters/types.ts';
import { targetOf } from '../../src/server/modules/aiConnections/provider.ts';
import { recordEfforts, recordTest } from '../../src/server/modules/aiConnections/service.ts';
import { ASSISTANT_TUNING } from '../../src/server/modules/assistantChat/agent.ts';
import { settleRuns } from '../../src/server/modules/assistantChat/routes.ts';
import { FAKE_KEYS, FakeProvider, type Recorded } from '../ai-fake.ts';
import { script } from '../assistant-fake.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { setAi } from '../mcp-helpers.ts';
import { buildSchool, ok, type School } from '../school-fixture.ts';

const API = '/api/teacher/assistant-chat';
const ADMIN = '/api/admin/ai-connections';
const OWN = '/api/teacher/ai-connections';
let env: TestEnv;
let s: School;
let fake: FakeProvider;
let base: string;
const logs: string[] = [];

beforeAll(async () => {
  fake = new FakeProvider();
  base = await fake.start();
  env = await makeEnv(
    {},
    {
      logStream: { write: (l) => logs.push(l) },
      aiProviderUrls: { anthropic: base, openai: `${base}/v1`, gemini: base, openrouter: `${base}/api/v1`, chatgpt: `${base}/chatgpt`, chatgptToken: `${base}/chatgpt/token` },
    },
  );
  s = await buildSchool(env);
});
afterAll(async () => {
  await settleRuns(env.app);
  await fake.close();
  await env.app.close();
});
afterEach(async () => {
  await settleRuns(env.app);
  fake.override = null;
  fake.effortRules = {};
  // A school may have 20 connections: each test removes its own.
  for (const c of (await ok(s.admin.get(ADMIN))).connections) await ok(s.admin.del(`${ADMIN}/${c.id}`));
});

const KEY = { anthropic: FAKE_KEYS.anthropic, openai: FAKE_KEYS.openai, gemini: FAKE_KEYS.gemini, openrouter: FAKE_KEYS.openrouter, openaiCompatible: FAKE_KEYS.compatible };
type Type = keyof typeof KEY;
let made = 0;
const connect = async (type: Type, model: string): Promise<string> =>
  (
    await ok(
      s.admin.post(ADMIN, { type, name: `Fake ${type} ${(made += 1)}`, models: [model], apiKey: KEY[type], kvkkConfirmed: true, ...(type === 'openaiCompatible' ? { baseUrl: `${base}/v1`, localNetwork: true } : {}) }),
    )
  ).id;
const rowOf = (id: string) => env.db.select().from(aiConnections).where(eq(aiConnections.id, id)).get()!;
const viewOf = async (id: string) => (await ok(s.admin.get(ADMIN))).connections.find((c: any) => c.id === id).models[0];
const test = (id: string, model: string) => ok(s.admin.post(`${ADMIN}/${id}/test`, { model }));
const choose = (id: string, model: string, level: AiEffort | null) => s.admin.patch(`${ADMIN}/${id}`, { effort: { model, level } });
const reason = (r: { body: any }) => r.body?.error?.details?.reason;
const byState = (m: any) => Object.fromEntries(['accepted', 'refused', 'untried'].map((k) => [k, m.efforts.filter((e: any) => e.state === k).map((e: any) => e.level)]));
/** The provider requests made while `fn` runs. */
async function during(fn: () => Promise<unknown>): Promise<Recorded[]> {
  const before = fake.requests.length;
  await fn();
  return fake.requests.slice(before);
}

// ---------------------------------------------------------------- the adapters
const TOOL: ToolDefinition = { name: 'connection_check', description: 'Test tool', inputSchema: { type: 'object', properties: { word: { type: 'string' } }, required: ['word'] } };
async function send(adapter: Adapter, target: ProviderTarget, effort: EffortRequest | undefined, opts: { maxTokens?: number; messages?: ChatMessage[] } = {}) {
  const events: ChatEvent[] = [];
  const req = { target, model: 'fake-model', system: 'Be brief.', messages: opts.messages ?? [{ role: 'user' as const, content: 'Hello' }], tools: [TOOL], maxTokens: opts.maxTokens ?? 1000 };
  for await (const e of adapter({ ...req, ...(effort ? { effort } : {}) })) events.push(e);
  return { events, sent: fake.requests[fake.requests.length - 1]! };
}
const targetFor = async (type: Type) => targetOf(env.deps, rowOf(await connect(type, 'fake-model')));

describe('D-358: the request per provider and level', () => {
  const wire: Array<[Type, Adapter, EffortRequest['form'], (level: AiEffort, body: any) => any]> = [
    ['openai', openAiAdapter, null, (level, body) => ({ ...body, reasoning_effort: level })],
    ['openaiCompatible', openAiAdapter, null, (level, body) => ({ ...body, reasoning_effort: level })],
    ['openrouter', openAiAdapter, null, (level, body) => ({ ...body, reasoning: { effort: level } })],
    ['anthropic', anthropicAdapter, null, (level, body) => ({ ...body, output_config: { effort: level } })],
    ['anthropic', anthropicAdapter, 'adaptive', (level, body) => ({ ...body, thinking: { type: 'adaptive' }, output_config: { effort: level } })],
    ['gemini', geminiAdapter, null, (level, body) => ({ ...body, generationConfig: { maxOutputTokens: 1000, thinkingConfig: { thinkingLevel: level } } })],
  ];
  for (const [type, adapter, form, expected] of wire)
    it(`${type}${form ? ` (${form})` : ''}: every level in the provider's own field, nothing else changed`, async () => {
      const target = await targetFor(type);
      const plain = (await send(adapter, target, undefined)).sent;
      for (const level of ['low', 'medium', 'high', 'xhigh'] as const) expect((await send(adapter, target, { level, form })).sent.body).toEqual(expected(level, plain.body));
      // No sampling parameter is ever sent (some providers refuse them with thinking).
      expect(JSON.stringify(plain.body)).not.toMatch(/temperature|top_p|top_k/u);
    });

  it('without a level the bytes are exactly what they were before', async () => {
    const tools = [{ type: 'function', function: { name: TOOL.name, description: TOOL.description, parameters: TOOL.inputSchema } }];
    const chat = [
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: 'Hello' },
    ];
    const raw = async (type: Type, adapter: Adapter) => (await send(adapter, await targetFor(type), undefined)).sent.raw.toString('utf8');
    expect(await raw('openai', openAiAdapter)).toBe(JSON.stringify({ model: 'fake-model', messages: chat, tools, max_completion_tokens: 1000, stream: true, stream_options: { include_usage: true } }));
    for (const type of ['openrouter', 'openaiCompatible'] as const)
      expect(await raw(type, openAiAdapter)).toBe(JSON.stringify({ model: 'fake-model', messages: chat, tools, max_tokens: 1000, stream: true, stream_options: { include_usage: true } }));
    expect(await raw('anthropic', anthropicAdapter)).toBe(
      JSON.stringify({
        model: 'fake-model',
        max_tokens: 1000,
        system: 'Be brief.',
        messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
        tools: [{ name: TOOL.name, description: TOOL.description, input_schema: TOOL.inputSchema }],
        stream: true,
      }),
    );
    expect(await raw('gemini', geminiAdapter)).toBe(
      JSON.stringify({
        systemInstruction: { parts: [{ text: 'Be brief.' }] },
        contents: [{ role: 'user', parts: [{ text: 'Hello' }] }],
        tools: [{ functionDeclarations: [{ name: TOOL.name, description: TOOL.description, parameters: TOOL.inputSchema }] }],
        generationConfig: { maxOutputTokens: 1000 },
      }),
    );
  });

  it('Gemini 2.5 gets a budget, never more than half the output limit, so the answer keeps room', async () => {
    const target = await targetFor('gemini');
    const budget = async (level: AiEffort, maxTokens: number) => (await send(geminiAdapter, target, { level, form: 'budget' }, { maxTokens })).sent.body.generationConfig;
    expect(await budget('low', 65_536)).toEqual({ maxOutputTokens: 65_536, thinkingConfig: { thinkingBudget: 1024 } });
    expect(await budget('medium', 65_536)).toEqual({ maxOutputTokens: 65_536, thinkingConfig: { thinkingBudget: 8192 } });
    expect(await budget('high', 65_536)).toEqual({ maxOutputTokens: 65_536, thinkingConfig: { thinkingBudget: 24_576 } });
    expect(await budget('high', 8192)).toEqual({ maxOutputTokens: 8192, thinkingConfig: { thinkingBudget: 4096 } });
  });

  it('a refusal is recognised by the field or the sentence; only our own words are read out of it', () => {
    const unsupported = "Unsupported value: 'reasoning_effort' does not support 'max' with this model.";
    expect(effortRefusalOf({ field: 'reasoning_effort', message: `${unsupported} Supported values are: 'none', 'low', 'medium', 'high', and 'xhigh'.` })).toEqual({ accepted: ['low', 'medium', 'high', 'xhigh'] });
    expect(effortRefusalOf({ field: 'reasoning_effort', message: unsupported })).toEqual({ accepted: null });
    expect(effortRefusalOf({ field: null, message: 'Function tools with reasoning_effort are not supported in /v1/chat/completions.' })).toEqual({ accepted: null });
    expect(effortRefusalOf({ field: null, message: 'This model does not support the effort parameter.' })).toEqual({ accepted: null });
    expect(effortRefusalOf({ field: undefined, message: 'Thinking level is not supported for this model.' })).toEqual({ accepted: null });
    expect(effortRefusalOf({ field: null, message: "reasoning_effort: Input should be 'low', 'medium' or 'high', got 'max'" })).toEqual({ accepted: ['low', 'medium', 'high'] });
    // Anything else is not about the level, also when a quoted text has the word in it.
    for (const message of ['max_tokens is too large', 'tools are not supported by this model', 'messages[3].content: "She made a great effort in class" is invalid', 'messages.1.content.0: `thinking` blocks cannot be modified'])
      for (const field of ['messages', null]) expect(effortRefusalOf({ field, message }), message).toBeNull();
    // A quoted text without a path, and a field that is not the level's.
    expect(effortRefusalOf({ field: null, message: 'Invalid value: "She made a great effort in class".' })).toBeNull();
    expect(effortRefusalOf({ field: 'tools', message: 'Invalid schema: no effort is supported.' })).toBeNull();
  });
});

// ---------------------------------------------------------------- thinking blocks with tool calls (Anthropic)
/** An Anthropic reply that thinks, says a word and calls a tool. */
function thinkingReply(res: http.ServerResponse, tool: { name: string; input: unknown; id?: string }) {
  const start = (index: number, content_block: unknown) => ({ type: 'content_block_start', index, content_block });
  const delta = (index: number, d: unknown) => ({ type: 'content_block_delta', index, delta: d });
  const stop = (index: number) => ({ type: 'content_block_stop', index });
  const events = [
    { type: 'message_start', message: { usage: { input_tokens: 50, output_tokens: 1 } } },
    start(0, { type: 'thinking', thinking: '', signature: '' }),
    delta(0, { type: 'thinking_delta', thinking: 'Secret plan: ' }),
    delta(0, { type: 'thinking_delta', thinking: 'read the roster.' }),
    delta(0, { type: 'signature_delta', signature: 'sig-abc' }),
    stop(0),
    start(1, { type: 'redacted_thinking', data: 'opaque-data' }),
    stop(1),
    start(2, { type: 'text', text: '' }),
    delta(2, { type: 'text_delta', text: 'Let me look.' }),
    stop(2),
    start(3, { type: 'tool_use', id: tool.id ?? 'toolu_think1', name: tool.name, input: {} }),
    delta(3, { type: 'input_json_delta', partial_json: JSON.stringify(tool.input) }),
    stop(3),
    { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 90 } },
    { type: 'message_stop' },
  ];
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(events.map((d) => `event: ${d.type}\ndata: ${JSON.stringify(d)}\n\n`).join(''));
}
const BLOCKS = (name: string, input: unknown) => [
  { type: 'thinking', thinking: 'Secret plan: read the roster.', signature: 'sig-abc' },
  { type: 'redacted_thinking', data: 'opaque-data' },
  { type: 'text', text: 'Let me look.' },
  { type: 'tool_use', id: 'toolu_think1', name, input },
];

describe('D-358: Anthropic thinking blocks with tool calls', () => {
  it('come out whole and go back unchanged, in order; without a level they are not kept', async () => {
    const target = await targetFor('anthropic');
    const level: EffortRequest = { level: 'high', form: 'adaptive' };
    fake.override = (_r, res) => {
      thinkingReply(res, { name: TOOL.name, input: { word: 'ready' } });
      return true;
    };
    const { events } = await send(anthropicAdapter, target, level);
    const turn = events.find((e) => e.type === 'thinkingTurn') as Extract<ChatEvent, { type: 'thinkingTurn' }>;
    expect(turn.blocks).toEqual(BLOCKS(TOOL.name, { word: 'ready' }));
    // Never as text.
    expect(events.flatMap((e) => (e.type === 'text' ? [e.text] : [])).join('')).toBe('Let me look.');
    expect((await send(anthropicAdapter, target, undefined)).events.some((e) => e.type === 'thinkingTurn')).toBe(false);
    fake.override = null;
    const call = { id: 'toolu_think1', name: TOOL.name, arguments: { word: 'ready' } };
    const history = (blocks: typeof turn.blocks): ChatMessage[] => [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Let me look.', toolCalls: [call], thinkingTurn: blocks },
      { role: 'tool', toolCallId: call.id, name: call.name, content: 'ok' },
    ];
    expect((await send(anthropicAdapter, target, level, { messages: history(turn.blocks) })).sent.body.messages[1]).toEqual({ role: 'assistant', content: BLOCKS(TOOL.name, { word: 'ready' }) });
    // A call that needs repair: all the thinking is left out, never a part of it.
    const odd = turn.blocks.map((b) => (b.type === 'tool_use' ? { ...b, name: 'a name' } : b));
    expect(JSON.stringify((await send(anthropicAdapter, target, level, { messages: history(odd) })).sent.body)).not.toMatch(/sig-abc|opaque-data/u);
  });
});

// ---------------------------------------------------------------- what the test finds out
describe('D-358: Test connection finds the levels', () => {
  it('Anthropic and OpenRouter: read from the model’s page, no extra question to the model', async () => {
    fake.effortRules = { 'claude-old': { levels: ['low', 'medium', 'high'], adaptive: false }, 'vendor/thinker': { levels: ['high', 'low'] }, 'vendor/plain': { levels: [] } };
    const a = await connect('anthropic', 'claude-old');
    const sent = await during(() => test(a, 'claude-old'));
    expect(sent.filter((r) => r.method === 'GET').map((r) => r.path)).toEqual(['/v1/models/claude-old']);
    expect(sent.filter((r) => r.method === 'POST')).toHaveLength(3);
    expect(byState(await viewOf(a))).toEqual({ accepted: ['low', 'medium', 'high'], refused: ['xhigh', 'max'], untried: [] });
    expect(rowOf(a).modelsJson[0]!.effortForm ?? null).toBeNull();
    const a2 = await connect('anthropic', 'claude-new');
    await test(a2, 'claude-new');
    expect(rowOf(a2).modelsJson[0]!.effortForm).toBe('adaptive');
    const o = await connect('openrouter', 'vendor/thinker');
    expect((await during(() => test(o, 'vendor/thinker'))).filter((r) => r.method === 'GET').map((r) => r.path)).toEqual(['/api/v1/model/vendor/thinker']);
    expect(byState(await viewOf(o))).toEqual({ accepted: ['low', 'high'], refused: ['minimal', 'medium', 'xhigh', 'max'], untried: [] });
    // No reasoning object: no choice; `null`: every level.
    const p = await connect('openrouter', 'vendor/plain');
    await test(p, 'vendor/plain');
    expect(byState(await viewOf(p)).accepted).toEqual([]);
    const all = await connect('openrouter', 'vendor/any');
    await test(all, 'vendor/any');
    expect(byState(await viewOf(all)).refused).toEqual([]);
  });

  it('OpenAI: one refused question that names the accepted levels is enough; without a list one more, never one per level', async () => {
    const levelsAsked = (sent: Recorded[]) => sent.map((r) => r.body?.reasoning_effort).filter(Boolean);
    fake.effortRules = { lists: { levels: ['low', 'medium', 'high', 'xhigh'], list: true }, silent: { levels: ['low', 'medium', 'high'] }, plain: { levels: [] } };
    const a = await connect('openai', 'lists');
    const sent = await during(() => test(a, 'lists'));
    expect(levelsAsked(sent)).toEqual(['max']);
    // The question carries a tool, as a chat does.
    expect(sent.find((r) => r.body?.reasoning_effort)!.body.tools).toHaveLength(1);
    expect(byState(await viewOf(a))).toEqual({ accepted: ['low', 'medium', 'high', 'xhigh'], refused: ['minimal', 'max'], untried: [] });
    const b = await connect('openai', 'silent');
    expect(levelsAsked(await during(() => test(b, 'silent')))).toEqual(['max', 'high']);
    expect(byState(await viewOf(b))).toEqual({ accepted: ['high'], refused: ['max'], untried: ['minimal', 'low', 'medium', 'xhigh'] });
    // With a chosen level, that one is asked.
    await ok(choose(b, 'silent', 'low'));
    expect(levelsAsked(await during(() => test(b, 'silent')))).toEqual(['max', 'low']);
    expect(byState(await viewOf(b)).accepted).toContain('low');
    // One chosen level refused does not mean that the model takes none.
    await ok(choose(b, 'silent', 'minimal'));
    expect(levelsAsked(await during(() => test(b, 'silent')))).toEqual(['max', 'minimal', 'high']);
    expect(byState(await viewOf(b))).toEqual({ accepted: ['high'], refused: ['minimal', 'max'], untried: ['low', 'medium', 'xhigh'] });
    expect((await viewOf(b)).effort).toBe('minimal');
    const c = await connect('openai', 'plain');
    // The model itself works: the test passes, only the levels are refused.
    expect(await test(c, 'plain')).toMatchObject({ ok: true, text: true, tools: true });
    expect(byState(await viewOf(c))).toMatchObject({ accepted: [], untried: [] });
  });

  it('Gemini: levels, or a token budget for a model that takes no level; a budget question that fails keeps the earlier marks', async () => {
    const asked = (sent: Recorded[]) => sent.map((r) => r.body?.generationConfig?.thinkingConfig).filter(Boolean);
    // `minimal` and `high` only: such models are on Google's list, so `low` is not the question to ask.
    fake.effortRules = { 'gemini-new': { levels: ['minimal', 'high'] }, 'gemini-old': { levels: [], budget: true } };
    const a = await connect('gemini', 'gemini-new');
    expect(asked(await during(() => test(a, 'gemini-new')))).toEqual([{ thinkingLevel: 'xhigh' }, { thinkingLevel: 'high' }]);
    expect(byState(await viewOf(a))).toEqual({ accepted: ['high'], refused: ['xhigh'], untried: ['minimal', 'low', 'medium'] });
    const b = await connect('gemini', 'gemini-old');
    expect(asked(await during(() => test(b, 'gemini-old')))).toEqual([{ thinkingLevel: 'xhigh' }, { thinkingLevel: 'high' }, { thinkingBudget: 1024 }]);
    expect(byState(await viewOf(b))).toEqual({ accepted: ['low', 'medium', 'high'], refused: ['minimal', 'xhigh'], untried: [] });
    expect(rowOf(b).modelsJson[0]!.effortForm).toBe('budget');
    fake.override = (r, res) => {
      if (!r.body?.generationConfig?.thinkingConfig?.thinkingBudget) return false;
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end('{}');
      return true;
    };
    await test(b, 'gemini-old');
    expect(byState(await viewOf(b)).accepted).toEqual(['low', 'medium', 'high']);
    expect(rowOf(b).modelsJson[0]!.effortForm).toBe('budget');
  });

  it('a question that fails for another reason teaches nothing: the earlier marks stay, the test still passes; its tokens are counted', async () => {
    fake.effortRules = { lists: { levels: ['low'], list: true } };
    const id = await connect('openai', 'lists');
    await test(id, 'lists');
    const before = await viewOf(id);
    fake.override = (r, res) => {
      if (!r.body?.reasoning_effort) return false;
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end('{}');
      return true;
    };
    expect(await test(id, 'lists')).toMatchObject({ ok: true });
    expect((await viewOf(id)).efforts).toEqual(before.efforts);
    fake.override = null;
    fake.effortRules = {};
    const other = await connect('openai', 'takes-all');
    await test(other, 'takes-all');
    // Four answers of 17 input tokens each: text, tools, picture and the level question.
    expect(env.db.select().from(aiConnectionUsage).where(eq(aiConnectionUsage.connectionId, other)).get()!.inputTokens).toBe(4 * 17);
  });
});

// ---------------------------------------------------------------- choosing
describe('D-358: who chooses a level, and which', () => {
  it('only after a test, only a level that was not refused; audited; the default is null', async () => {
    fake.effortRules = { m: { levels: ['low', 'high'], list: true } };
    const id = await connect('openai', 'm');
    expect(reason(await choose(id, 'm', 'low'))).toBe('AI_EFFORT_NOT_TESTED');
    await ok(choose(id, 'm', null));
    await test(id, 'm');
    expect(reason(await choose(id, 'm', 'max'))).toBe('AI_EFFORT_REFUSED');
    expect(reason(await choose(id, 'other', 'low'))).toBe('AI_MODEL_NOT_ALLOWED');
    expect((await choose(id, 'm', 'ultra' as AiEffort)).status).toBe(400);
    expect((await ok(choose(id, 'm', 'high'))).models[0].effort).toBe('high');
    const rows = env.db.select().from(auditEvents).where(eq(auditEvents.entityId, id)).all();
    expect(JSON.stringify(rows).replaceAll('\\', '')).toContain('"effort":{"model":"m","level":"high"}');
    // Editing the model list keeps the choice.
    expect((await ok(s.admin.patch(`${ADMIN}/${id}`, { models: ['m', 'n'] }))).models.map((x: any) => x.effort)).toEqual(['high', null]);
    expect((await ok(choose(id, 'm', null))).models[0].effort).toBeNull();
  });

  it('a teacher changes only their own connection; an administrator never a teacher’s (ACC-1)', async () => {
    const school = await connect('openai', 'm');
    await test(school, 'm');
    const effort = { model: 'm', level: 'max' };
    expect((await s.teacherA.patch(`${ADMIN}/${school}`, { effort })).status).toBe(403);
    await ok(s.admin.put('/api/admin/ai-connection-settings', { teacherConnectionsAllowed: true }));
    try {
      expect((await s.teacherA.patch(`${OWN}/${school}`, { effort })).status).toBe(404);
      const own = (await ok(s.teacherA.post(OWN, { type: 'openai', name: 'Mine', models: ['m'], apiKey: FAKE_KEYS.openai, kvkkConfirmed: true }))).id;
      await ok(s.teacherA.post(`${OWN}/${own}/test`, { model: 'm' }));
      expect((await ok(s.teacherA.patch(`${OWN}/${own}`, { effort }))).models[0].effort).toBe('max');
      expect((await s.teacherB.patch(`${OWN}/${own}`, { effort })).status).toBe(404);
      expect((await s.admin.patch(`${ADMIN}/${own}`, { effort })).status).toBe(404);
      await ok(s.teacherA.del(`${OWN}/${own}`));
    } finally {
      await ok(s.admin.put('/api/admin/ai-connection-settings', { teacherConnectionsAllowed: false }));
    }
  });

  it('a new address forgets levels and choice (another server); a new key keeps them', async () => {
    const id = await connect('openaiCompatible', 'm');
    await test(id, 'm');
    await ok(choose(id, 'm', 'max'));
    expect((await ok(s.admin.patch(`${ADMIN}/${id}`, { apiKey: FAKE_KEYS.compatible }))).models[0].effort).toBe('max');
    expect((await ok(s.admin.patch(`${ADMIN}/${id}`, { baseUrl: `${base}/other/v1` }))).models[0]).toMatchObject({ effort: null, efforts: null });
  });
});

// ---------------------------------------------------------------- a real chat
/** What a test would have stored, without the Test button (it has a limit of 20 in 15 minutes). */
function marked(id: string, model: string, level: AiEffort | null) {
  recordTest(env.db, rowOf(id), model, { text: true, tools: true, vision: false }, env.clock.now());
  if (level) recordEfforts(env.db, rowOf(id), model, { accepted: [level], refused: [], form: rowOf(id).type === 'anthropic' ? 'adaptive' : null });
}
async function withAssistant(fn: () => Promise<void>) {
  // The assistant can be switched on only with a tested connection.
  marked(await connect('openai', 'first'), 'first', null);
  await setAi(s.admin, { mcpEnabled: true });
  await ok(s.admin.put('/api/admin/assistant-chat', { enabled: true }));
  try {
    await fn();
  } finally {
    await settleRuns(env.app);
    await ok(s.admin.put('/api/admin/assistant-chat', { enabled: false }));
    await setAi(s.admin, { mcpEnabled: false, aiStudentDataAllowed: false });
  }
}
async function ask(chatId: string, text: string): Promise<any[]> {
  const { runId } = await ok(s.teacherA.post(`${API}/chats/${chatId}/messages`, { text }));
  const r = await s.teacherA.get(`${API}/runs/${runId}/events?after=0`);
  return String(r.body)
    .split('\n\n')
    .map((b) => b.split('\n').find((l) => l.startsWith('data: ')))
    .filter((l): l is string => !!l)
    .map((l) => JSON.parse(l.slice(6)));
}
const endOf = (evs: any[]) => evs.find((e) => e.type === 'end');
const messagesOf = async (chatId: string) => (await ok(s.teacherA.get(`${API}/chats/${chatId}`))).messages as any[];
const REFUSED = { type: 'invalid_request_error', code: 'unsupported_value', param: 'reasoning_effort', message: "Unsupported value: 'reasoning_effort' does not support 'max' for Elif Kayaoğlu." };

async function chatOn(type: Type, model: string, level: AiEffort | null) {
  const id = await connect(type, model);
  marked(id, model, level);
  if (level) await ok(choose(id, model, level));
  const chat = await ok(s.teacherA.post(`${API}/chats`, { connectionId: id, model }));
  return { id, chatId: chat.id as string };
}

describe('D-358: the assistant chat', () => {
  it('sends the chosen level with every round and the full output limit; the default sends none, also for a row stored before', async () => {
    await withAssistant(async () => {
      const { chatId } = await chatOn('openai', 'm', 'max');
      const seen = script(fake, [() => ({ calls: [{ name: 'class_roster', args: { contextId: s.ctxA.id } }] }), () => ({ text: 'Done.' })]);
      const evs = await ask(chatId, 'Who is in 3-A?');
      expect(endOf(evs)).toMatchObject({ end: 'complete' });
      const full = ['max', ASSISTANT_TUNING.maxOutputTokens];
      expect(seen.map((r) => [r.body.reasoning_effort, r.body.max_completion_tokens])).toEqual([full, full]);
      expect(evs.some((e) => e.type === 'note')).toBe(false);
      fake.override = null;
      const old = await chatOn('openai', 'm', null);
      // As a row stored before D-358 (and before S60).
      env.db.update(aiConnections).set({ modelsJson: [{ name: 'm', testedAt: 1, text: true, tools: true }] }).where(eq(aiConnections.id, old.id)).run();
      const plain = script(fake, [() => ({ text: 'Hi.' })]);
      expect(endOf(await ask(old.chatId, 'Hello'))).toMatchObject({ end: 'complete' });
      expect(Object.keys(plain[0]!.body)).toEqual(['model', 'messages', 'tools', 'max_completion_tokens', 'stream', 'stream_options']);
      expect(await viewOf(old.id)).toMatchObject({ effort: null, efforts: null });
    });
  });

  it('a refused level: one retry without it, said on the answer; the next answer leaves it out without saying it again', async () => {
    await withAssistant(async () => {
      const { id, chatId } = await chatOn('openai', 'm', 'max');
      const from = logs.length;
      const seen = script(fake, [
        () => ({ status: 400, error: REFUSED }),
        () => ({ calls: [{ name: 'class_roster', args: { contextId: s.ctxA.id } }] }),
        () => ({ text: 'Three children.' }),
        () => ({ text: 'Again.' }),
      ]);
      const evs = await ask(chatId, 'Who is in 3-A?');
      expect(endOf(evs)).toMatchObject({ end: 'complete' });
      // The output limit was not touched: the refusal was about the level.
      expect(seen.map((r) => [r.body.reasoning_effort, r.body.max_completion_tokens])).toEqual([
        ['max', 65_536],
        [undefined, 65_536],
        [undefined, 65_536],
      ]);
      expect(evs.filter((e) => e.type === 'note')).toEqual([expect.objectContaining({ note: 'EFFORT_REFUSED' })]);
      const first = await messagesOf(chatId);
      expect(first.map((m) => [m.role, m.status, m.errorCode, m.note])).toEqual([
        ['user', 'complete', null, undefined],
        ['assistant', 'complete', null, 'EFFORT_REFUSED'],
        ['assistant', 'complete', null, undefined],
      ]);
      expect(await viewOf(id)).toMatchObject({ effort: 'max', efforts: expect.arrayContaining([{ level: 'max', state: 'refused' }]) });
      await ask(chatId, 'And now?');
      expect(seen).toHaveLength(4);
      expect(seen[3]!.body.reasoning_effort).toBeUndefined();
      expect((await messagesOf(chatId)).at(-1)).toMatchObject({ text: 'Again.' });
      expect((await messagesOf(chatId)).at(-1)!.note).toBeUndefined();
      // The log holds codes only, never the provider's sentence.
      const lines = logs.slice(from).filter((l) => l.includes('assistant provider call failed'));
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0]!).assistantProviderFailure).toMatchObject({ retry: 'noEffort', httpStatus: 400, providerHint: 'invalid_request_error unsupported_value REASONING reasoning_effort' });
      expect(logs.slice(from).join('')).not.toMatch(/Kayaoğlu|S19A/u);
      // A test that sees it accepted clears the mark.
      fake.override = null;
      await test(id, 'm');
      expect((await viewOf(id)).efforts).toContainEqual({ level: 'max', state: 'accepted' });
    });
  });

  it('never a loop: when the request without the level is refused too, the answer fails after the usual steps and the level is not blamed', async () => {
    await withAssistant(async () => {
      const { id, chatId } = await chatOn('openai', 'm', 'max');
      const seen = script(fake, [() => ({ status: 400, error: REFUSED })]);
      expect(endOf(await ask(chatId, 'Hello'))).toMatchObject({ end: 'error', reason: 'PROVIDER_ERROR' });
      // Once with the level, then the output limit halved from 65,536 to 4096, as before D-358.
      expect(seen.map((r) => r.body.reasoning_effort)).toEqual(['max', ...Array(5).fill(undefined)]);
      expect(seen.map((r) => r.body.max_completion_tokens)).toEqual([65_536, 65_536, 32_768, 16_384, 8192, 4096]);
      expect((await viewOf(id)).efforts).toContainEqual({ level: 'max', state: 'accepted' });
    });
  });

  it('thinking that uses up the limit is OUT_OF_TOKENS as before, and counted', async () => {
    await withAssistant(async () => {
      const { id, chatId } = await chatOn('openaiCompatible', 'm', 'max');
      const used = () => env.db.select().from(aiConnectionUsage).where(eq(aiConnectionUsage.connectionId, id)).all().reduce((n, r) => n + r.outputTokens, 0);
      const before = used();
      script(fake, [() => ({ reasoning: 'hidden thoughts '.repeat(20), finish: 'length' })]);
      const evs = await ask(chatId, 'Hello');
      expect(endOf(evs)).toMatchObject({ end: 'error', reason: 'OUT_OF_TOKENS' });
      expect(used() - before).toBe(20);
      expect(JSON.stringify(evs) + JSON.stringify(await messagesOf(chatId))).not.toContain('hidden thoughts');
    });
  });

  it('Anthropic: the thinking goes back with the tool result in the same run only, never stored, shown or logged; refused, it is left out once', async () => {
    await withAssistant(async () => {
      const { chatId } = await chatOn('anthropic', 'claude', 'high');
      const from = logs.length;
      const input = { contextId: s.ctxA.id };
      const seen: Recorded[] = [];
      let refuse = false;
      let id = 'toolu_think1';
      fake.override = (r, res) => {
        if (r.path !== '/v1/messages') return false;
        seen.push(r);
        if (!JSON.stringify(r.body.messages.at(-1)).includes('tool_result')) thinkingReply(res, { name: 'class_roster', input, id });
        else if (refuse && JSON.stringify(r.body).includes('sig-abc')) {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'messages.1.content.0: `thinking` blocks cannot be modified.' } }));
        } else fake.answer({ ...r, body: { ...r.body, tools: undefined } }, res);
        return true;
      };
      const evs = await ask(chatId, 'Who is in 3-A?');
      expect(endOf(evs)).toMatchObject({ end: 'complete' });
      expect(seen).toHaveLength(2);
      for (const r of seen) expect(r.body).toMatchObject({ thinking: { type: 'adaptive' }, output_config: { effort: 'high' }, max_tokens: 65_536 });
      expect(seen[1]!.body.messages[1]).toEqual({ role: 'assistant', content: BLOCKS('class_roster', input) });
      const everywhere = () => JSON.stringify([evs, env.db.select().from(assistantMessages).all(), env.db.select().from(assistantChats).all()]) + logs.slice(from).join('');
      expect(everywhere()).not.toMatch(/Secret plan|sig-abc|opaque-data/u);
      // A call id the chat already has gets a new one, so that reply no longer is what came: its thinking stays out.
      seen.length = 0;
      expect(endOf(await ask(chatId, 'Once more?'))).toMatchObject({ end: 'complete' });
      expect(seen.map((r) => JSON.stringify(r.body).includes('sig-abc'))).toEqual([false, false]);
      // A new run starts without it; a provider that refuses the blocks is asked once more without them, with the level kept.
      refuse = true;
      id = 'toolu_think2';
      seen.length = 0;
      const again = await ask(chatId, 'And again?');
      expect(endOf(again)).toMatchObject({ end: 'complete' });
      expect(seen.map((r) => JSON.stringify(r.body).includes('sig-abc'))).toEqual([false, true, false]);
      expect(seen[2]!.body).toMatchObject({ output_config: { effort: 'high' }, max_tokens: 65_536 });
      expect(again.some((e) => e.type === 'note')).toBe(false);
      expect(JSON.stringify(again) + everywhere()).not.toMatch(/Secret plan|sig-abc|opaque-data/u);
    });
  });

  it('the summary of a long chat never carries the level (its limit is small)', async () => {
    const old = { ...ASSISTANT_TUNING };
    await withAssistant(async () => {
      const { chatId } = await chatOn('openai', 'm', 'max');
      const seen = script(fake, [() => ({ text: 'A long answer about reading. '.repeat(40) })]);
      await ask(chatId, 'Tell me about reading. '.repeat(20));
      await ask(chatId, 'More. '.repeat(60));
      Object.assign(ASSISTANT_TUNING, { compactAtTokens: 300, keepRecentTokens: 120 });
      try {
        await ask(chatId, 'And more.');
      } finally {
        Object.assign(ASSISTANT_TUNING, old);
      }
      const summary = seen.filter((r) => r.body.max_completion_tokens === 1500);
      expect(summary).toHaveLength(1);
      expect(summary[0]!.body.reasoning_effort).toBeUndefined();
      expect(seen.filter((r) => r.body.max_completion_tokens !== 1500).every((r) => r.body.reasoning_effort === 'max')).toBe(true);
    });
  });
});
