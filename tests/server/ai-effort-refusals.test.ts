/**
 * How hard a model thinks (D-358), second part: refusals in words of their own, a test that learns only half or
 * nothing, a chat that says once that the level was not used (also after Stop), a refusal in a later round, and
 * errors that have nothing to do with the level. Local fake provider and fictional data only (AI-1, PRIV-1).
 */
import type http from 'node:http';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AiEffort } from '../../src/shared/aiConnections.ts';
import { aiConnections, assistantChats } from '../../src/server/db/schema.ts';
import { effortRefusalOf, refusalHint } from '../../src/server/modules/aiConnections/adapters/repair.ts';
import { recordEfforts, recordTest } from '../../src/server/modules/aiConnections/service.ts';
import { settleRuns } from '../../src/server/modules/assistantChat/routes.ts';
import { FAKE_KEYS, FakeProvider, type Recorded } from '../ai-fake.ts';
import { script, type Turn } from '../assistant-fake.ts';
import { makeEnv, type TestEnv } from '../helpers.ts';
import { setAi } from '../mcp-helpers.ts';
import { buildSchool, ok, type School } from '../school-fixture.ts';

const API = '/api/teacher/assistant-chat';
const ADMIN = '/api/admin/ai-connections';
let env: TestEnv;
let s: School;
let fake: FakeProvider;
let base: string;

beforeAll(async () => {
  fake = new FakeProvider();
  base = await fake.start();
  env = await makeEnv({}, { aiProviderUrls: { anthropic: base, openai: `${base}/v1`, gemini: base, openrouter: `${base}/api/v1`, chatgpt: `${base}/chatgpt`, chatgptToken: `${base}/chatgpt/token` } });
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
  for (const c of (await ok(s.admin.get(ADMIN))).connections) await ok(s.admin.del(`${ADMIN}/${c.id}`));
});

type Type = 'openai' | 'openaiCompatible' | 'anthropic';
let made = 0;
async function connect(type: Type, model = 'm'): Promise<string> {
  const apiKey = { openai: FAKE_KEYS.openai, openaiCompatible: FAKE_KEYS.compatible, anthropic: FAKE_KEYS.anthropic }[type];
  const local = type === 'openaiCompatible' ? { baseUrl: `${base}/v1`, localNetwork: true } : {};
  return (await ok(s.admin.post(ADMIN, { type, name: `Fake ${(made += 1)}`, models: [model], apiKey, kvkkConfirmed: true, ...local }))).id;
}
const rowOf = (id: string) => env.db.select().from(aiConnections).where(eq(aiConnections.id, id)).get()!;
const viewOf = async (id: string) => (await ok(s.admin.get(ADMIN))).connections.find((c: any) => c.id === id).models[0];
const test = (id: string) => ok(s.admin.post(`${ADMIN}/${id}/test`, { model: 'm' }));
const choose = (id: string, level: AiEffort | null) => ok(s.admin.patch(`${ADMIN}/${id}`, { effort: { model: 'm', level } }));
const stateOf = async (id: string, level: AiEffort) => (await viewOf(id)).efforts?.find((e: any) => e.level === level)?.state;
const fail = (res: http.ServerResponse, status: number, error: unknown = {}) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ error }));
  return true;
};

describe('D-358: refusals in other words', () => {
  it('Ollama’s two sentences are about the level; its list is read; errors about other things are not', () => {
    const of = (message: string, field: string | null = null) => effortRefusalOf({ field, message });
    expect(of('"small-model:latest" does not support thinking')).toEqual({ accepted: null });
    expect(of('invalid think value: "xhigh" (must be "high", "medium", "low", "max", true, or false)')).toEqual({ accepted: ['low', 'medium', 'high', 'max'] });
    expect(of('invalid reasoning value: "extreme" (must be "low", "medium", "high", or "none")')).toEqual({ accepted: ['low', 'medium', 'high'] });
    expect(refusalHint({ type: 'invalid_request_error', message: '"small-model" does not support thinking' })).toBe('invalid_request_error REASONING');
    for (const message of [
      '"small-model:latest" does not support tools',
      'top_logprobs must be between 0 and 20',
      'max_tokens must be less than 4096',
      'invalid value: must be "low" or "high"',
      'This model does not support thinking blocks in earlier messages',
      'messages.2.content: "The class does not support thinking aloud" is invalid',
      'Invalid content: “He wrote: invalid think value on the board”',
    ])
      expect(of(message), message).toBeNull();
    // A field's name is never read as a level.
    expect(of('thinking level must be lower than max_tokens')).toEqual({ accepted: null });
  });

  it('a model that does not think: the test finds that no level is accepted, in two questions', async () => {
    const asked: string[] = [];
    fake.override = (r, res) => {
      if (!r.body?.reasoning_effort) return false;
      asked.push(r.body.reasoning_effort);
      return fail(res, 400, { type: 'api_error', message: '"m" does not support thinking' });
    };
    const id = await connect('openaiCompatible');
    expect(await test(id)).toMatchObject({ ok: true });
    expect(asked).toEqual(['max', 'high']);
    expect((await viewOf(id)).efforts.every((e: any) => e.state === 'refused')).toBe(true);
  });

  it('a refusal nobody can read leaves the model tested and its levels unknown', async () => {
    fake.override = (r, res) => (r.body?.reasoning_effort ? fail(res, 400, { message: 'E_1234' }) : false);
    const id = await connect('openaiCompatible');
    expect(await test(id)).toMatchObject({ ok: true });
    const m = await viewOf(id);
    expect(m.testedAt).not.toBeNull();
    expect(m.efforts).toBeNull();
  });
});

describe('D-358: a test that learns only a part, or runs while the connection changes', () => {
  it('the second question fails (busy): the highest level is marked, everything known before stays', async () => {
    fake.effortRules = { m: { levels: ['minimal', 'low', 'high'] } };
    const id = await connect('openai');
    recordEfforts(env.db, rowOf(id), 'm', { accepted: ['low', 'max'], refused: ['medium'], form: null });
    fake.override = (r, res) => (r.body?.reasoning_effort === 'high' ? fail(res, 429) : false);
    await test(id);
    const m = await viewOf(id);
    expect(Object.fromEntries(m.efforts.map((e: any) => [e.level, e.state]))).toEqual({ minimal: 'untried', low: 'accepted', medium: 'refused', high: 'untried', xhigh: 'untried', max: 'refused' });
    // How the model takes a level is not forgotten either.
    recordEfforts(env.db, rowOf(id), 'm', { accepted: ['low'], refused: [], form: 'budget' });
    recordEfforts(env.db, rowOf(id), 'm', { accepted: [], refused: ['max'], form: null, partial: true });
    expect(rowOf(id).modelsJson[0]).toMatchObject({ effortForm: 'budget', efforts: { accepted: ['low'], refused: ['max'] } });
  });

  it('the address changed while the test ran: what the old server accepted is not stored for the new one', async () => {
    const id = await connect('openaiCompatible');
    let changed = false;
    fake.override = (r, res) => {
      if (!r.body?.reasoning_effort) return false;
      void ok(s.admin.patch(`${ADMIN}/${id}`, { baseUrl: `${base}/other/v1`, apiKey: FAKE_KEYS.compatible })).then(() => {
        changed = true;
        fake.answer(r, res);
      });
      return true;
    };
    await test(id);
    expect(changed).toBe(true);
    expect((await viewOf(id)).efforts).toBeNull();
  });
});

// ---------------------------------------------------------------- the chat
async function withAssistant(fn: () => Promise<void>) {
  marked(await connect('openai'), null);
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
/** What a test would have stored: the model works and takes the level. */
function marked(id: string, level: AiEffort | null) {
  recordTest(env.db, rowOf(id), 'm', { text: true, tools: true, vision: false }, env.clock.now());
  if (level) recordEfforts(env.db, rowOf(id), 'm', { accepted: ['low', level], refused: [], form: rowOf(id).type === 'anthropic' ? 'adaptive' : null });
}
const newChat = async (connectionId: string) => (await ok(s.teacherA.post(`${API}/chats`, { connectionId, model: 'm' }))).id as string;
async function chatOn(type: Type, level: AiEffort) {
  const id = await connect(type);
  marked(id, level);
  await choose(id, level);
  return { id, chatId: await newChat(id) };
}
const send = async (chatId: string, text: string) => (await ok(s.teacherA.post(`${API}/chats/${chatId}/messages`, { text }))).runId as string;
async function events(runId: string): Promise<any[]> {
  const r = await s.teacherA.get(`${API}/runs/${runId}/events?after=0`);
  return String(r.body)
    .split('\n\n')
    .map((b) => b.split('\n').find((l) => l.startsWith('data: ')))
    .filter((l): l is string => !!l)
    .map((l) => JSON.parse(l.slice(6)));
}
const ask = async (chatId: string, text: string) => events(await send(chatId, text));
const endOf = (evs: any[]) => evs.find((e) => e.type === 'end');
const answers = async (chatId: string) => (await ok(s.teacherA.get(`${API}/chats/${chatId}`))).messages.filter((m: any) => m.role === 'assistant') as any[];
const REFUSED = { status: 400, error: { type: 'invalid_request_error', code: 'unsupported_value', param: 'reasoning_effort', message: "Unsupported value: 'reasoning_effort' does not support 'max' with this model." } };
const OTHER = { status: 400, error: { type: 'invalid_request_error', message: 'Something in this request is wrong.' } };
const sentOf = (seen: Recorded[]) => seen.map((r) => [r.body.reasoning_effort ?? null, r.body.max_completion_tokens]);

describe('D-358: a chat says once that the level was not used', () => {
  it('on the first answer only, over several; again in another chat and for another refused level', async () => {
    await withAssistant(async () => {
      const { id, chatId } = await chatOn('openai', 'max');
      script(fake, [() => REFUSED, () => ({ text: 'One.' }), () => ({ text: 'Next.' })]);
      const live = [];
      for (const q of ['First?', 'Second?', 'Third?', 'Fourth?']) live.push((await ask(chatId, q)).filter((e) => e.type === 'note').length);
      expect(live).toEqual([1, 0, 0, 0]);
      expect((await answers(chatId)).map((m) => m.note ?? null)).toEqual(['EFFORT_REFUSED', null, null, null]);
      const other = await newChat(id);
      await ask(other, 'Hello?');
      expect((await answers(other)).map((m) => m.note ?? null)).toEqual(['EFFORT_REFUSED']);
      recordEfforts(env.db, rowOf(id), 'm', { accepted: ['high'], refused: ['max'], form: null });
      await choose(id, 'high');
      script(fake, [() => REFUSED, () => ({ text: 'Again.' })]);
      await ask(chatId, 'Fifth?');
      expect((await answers(chatId)).at(-1)).toMatchObject({ text: 'Again.', note: 'EFFORT_REFUSED' });
    });
  });

  it('Stop and the cut-off by the limit keep it on the stored answer, beside the reason; it is not said again', async () => {
    await withAssistant(async () => {
      const { id, chatId } = await chatOn('openai', 'max');
      script(fake, [() => REFUSED, () => ({ text: 'A long answer that keeps going. '.repeat(8), delayMs: 40 }), () => ({ text: 'Short.' })]);
      const runId = await send(chatId, 'Tell me a story');
      await new Promise((r) => setTimeout(r, 300));
      await ok(s.teacherA.post(`${API}/runs/${runId}/cancel`));
      expect(endOf(await events(runId))).toMatchObject({ end: 'cancelled' });
      expect((await answers(chatId))[0]).toMatchObject({ status: 'cancelled', errorCode: null, note: 'EFFORT_REFUSED' });
      // The level was refused, as the answer had begun without it.
      expect(await stateOf(id, 'max')).toBe('refused');
      await ask(chatId, 'And now?');
      expect((await answers(chatId))[1].note).toBeUndefined();
      const cut = await newChat(id);
      script(fake, [() => ({ text: 'Half an ans', finish: 'length' })]);
      expect(endOf(await ask(cut, 'Hello'))).toMatchObject({ end: 'error', reason: 'OUT_OF_TOKENS' });
      expect((await answers(cut))[0]).toMatchObject({ status: 'error', errorCode: 'OUT_OF_TOKENS', note: 'EFFORT_REFUSED' });
    });
  });

  it('a refusal in a later round, after a tool step: that round goes on without the level, the tool runs once', async () => {
    await withAssistant(async () => {
      const { id, chatId } = await chatOn('openai', 'max');
      const seen = script(fake, [() => ({ calls: [{ name: 'class_roster', args: { contextId: s.ctxA.id } }] }), () => REFUSED, () => ({ text: 'Three children.' })]);
      expect(endOf(await ask(chatId, 'Who is in 3-A?'))).toMatchObject({ end: 'complete' });
      expect(sentOf(seen)).toEqual([
        ['max', 65_536],
        ['max', 65_536],
        [null, 65_536],
      ]);
      expect(seen[2]!.body.messages).toEqual(seen[1]!.body.messages);
      expect(seen[2]!.body.messages.filter((m: any) => m.role === 'tool')).toHaveLength(1);
      expect((await answers(chatId)).map((m) => m.note ?? null)).toEqual([null, 'EFFORT_REFUSED']);
      expect(await stateOf(id, 'max')).toBe('refused');
    });
  });
});

describe('D-358: what was really refused', () => {
  const run = async (turns: Turn[]) => {
    const { id, chatId } = await chatOn('openai', 'max');
    const seen = script(fake, turns);
    const end = endOf(await ask(chatId, 'Hello'));
    return { id, seen, end, last: (await answers(chatId)).at(-1) };
  };

  it('a refusal in words we do not know: once without the level; it works, so the level is marked and it is said', async () => {
    await withAssistant(async () => {
      const r = await run([() => OTHER, () => ({ text: 'Hi.' })]);
      expect(r.end).toMatchObject({ end: 'complete' });
      expect(sentOf(r.seen)).toEqual([
        ['max', 65_536],
        [null, 65_536],
      ]);
      expect(r.last).toMatchObject({ text: 'Hi.', note: 'EFFORT_REFUSED' });
      expect(await stateOf(r.id, 'max')).toBe('refused');
    });
  });

  it('an error that has nothing to do with the level: the level goes back, nothing is blamed or said, one extra request', async () => {
    await withAssistant(async () => {
      const always = await run([() => OTHER]);
      expect(always.end).toMatchObject({ end: 'error', reason: 'PROVIDER_ERROR' });
      expect(sentOf(always.seen)).toEqual([
        ['max', 65_536],
        [null, 65_536],
        ['max', 32_768],
        ['max', 16_384],
        ['max', 8192],
        ['max', 4096],
      ]);
      expect(always.last).toMatchObject({ status: 'error', errorCode: 'PROVIDER_ERROR' });
      expect(always.last.note).toBeUndefined();
      expect(await stateOf(always.id, 'max')).toBe('accepted');
      // The limit was the reason: the smaller one works, with the level.
      const limit = await run([() => OTHER, () => OTHER, () => ({ text: 'Hi.' })]);
      expect(sentOf(limit.seen).at(-1)).toEqual(['max', 32_768]);
      expect(limit.last).toMatchObject({ text: 'Hi.', status: 'complete' });
      expect(limit.last.note).toBeUndefined();
      expect(await stateOf(limit.id, 'max')).toBe('accepted');
      // A rejected key is no reason to try again.
      const key = await run([() => ({ status: 401 })]);
      expect(key.seen).toHaveLength(1);
      expect(key.end).toMatchObject({ reason: 'KEY_REJECTED' });
    });
  });

  it('a named refusal, then the limit refused too: only the halving helped, so the level is not marked', async () => {
    await withAssistant(async () => {
      const r = await run([() => REFUSED, () => OTHER, () => ({ text: 'Hi.' })]);
      expect(r.end).toMatchObject({ end: 'complete' });
      expect(sentOf(r.seen)).toEqual([
        ['max', 65_536],
        [null, 65_536],
        [null, 32_768],
      ]);
      expect(await stateOf(r.id, 'max')).toBe('accepted');
    });
  });
});

describe('D-358: Anthropic thinking and the system prompt', () => {
  it('a system prompt that changes during the run: the thinking written under the old one stays out', async () => {
    await withAssistant(async () => {
      const { chatId } = await chatOn('anthropic', 'high');
      const seen: Recorded[] = [];
      let n = 0;
      const think = (res: http.ServerResponse) => {
        n += 1;
        const block = (index: number, content_block: unknown, ...deltas: unknown[]) => [{ type: 'content_block_start', index, content_block }, ...deltas.map((delta) => ({ type: 'content_block_delta', index, delta })), { type: 'content_block_stop', index }];
        const evs = [
          { type: 'message_start', message: { usage: { input_tokens: 5, output_tokens: 1 } } },
          ...block(0, { type: 'thinking', thinking: '', signature: '' }, { type: 'thinking_delta', thinking: 'Plan.' }, { type: 'signature_delta', signature: `sig-${n}` }),
          ...block(1, { type: 'tool_use', id: `toolu_${n}`, name: 'class_roster', input: {} }, { type: 'input_json_delta', partial_json: JSON.stringify({ contextId: s.ctxA.id }) }),
          { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 9 } },
          { type: 'message_stop' },
        ];
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(evs.map((d) => `event: ${d.type}\ndata: ${JSON.stringify(d)}\n\n`).join(''));
      };
      fake.override = (r, res) => {
        if (r.path !== '/v1/messages') return false;
        seen.push(r);
        // Before the second reply a summary is stored, as a long chat gets one: the next system prompt holds it.
        if (seen.length === 2) env.db.update(assistantChats).set({ summary: 'The teacher asked about 3-A.', summarySeq: 0 }).where(eq(assistantChats.id, chatId)).run();
        if (seen.length <= 2) think(res);
        else fake.answer({ ...r, body: { ...r.body, tools: undefined } }, res);
        return true;
      };
      expect(endOf(await ask(chatId, 'Who is in 3-A?'))).toMatchObject({ end: 'complete' });
      expect(seen).toHaveLength(3);
      expect(seen[1]!.body.system).toBe(seen[0]!.body.system);
      expect(seen[2]!.body.system).not.toBe(seen[1]!.body.system);
      expect(seen.map((r) => JSON.stringify(r.body).match(/sig-\d/gu) ?? [])).toEqual([[], ['sig-1'], []]);
    });
  });
});
