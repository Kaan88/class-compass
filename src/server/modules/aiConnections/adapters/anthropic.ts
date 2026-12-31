/**
 * Anthropic Messages API adapter (S19a, D-179): `POST {base}/v1/messages` with `stream: true`,
 * `x-api-key` and `anthropic-version`. Tools become Anthropic tools (`name`, `description`,
 * `input_schema`); tool results go back as `tool_result` blocks in a user turn (consecutive turns of
 * the same role are merged, as the API requires alternating roles).
 *
 * Thinking (D-358): a chosen level goes as `output_config: {effort}`, with `thinking: {type: 'adaptive'}` for a
 * model whose capabilities list it (some models think only when it is there). The reply's thinking blocks
 * then go back unchanged with its tool results (`thinkingTurn`), as Anthropic asks: all of them or none.
 * Without a level nothing is added and no thinking is sent back.
 */
import { AiCallError, aiRequest, assertKept, countBytes, finishWord, newStreamStats, sseEvents, withStats, type AiHttpResponse } from '../http.ts';
import { refusalHint, refusedRequest, repairedCallId, repairedToolName, wellFormed, wellFormedDeep } from './repair.ts';
import { toolCall, type Adapter, type ChatMessage, type StopReason, type ThinkingTurn, type ToolDefinition } from './types.ts';

export const ANTHROPIC_VERSION = '2023-06-01';

type Block = Record<string, unknown>;
interface Turn {
  role: 'user' | 'assistant';
  content: Block[];
}

/** Anthropic names the field a refusal is about at the start of its sentence (`messages.3.content.0.text: ...`). */
const LEADING_PATH = /^(?:messages|tools|system|model|max_tokens|tool_choice|output_config|thinking)(?:\.[a-z_0-9]{1,40}){0,8}/u;

/**
 * The error of a refused request. A 400, 413 or 422 body (small, capped) is read for the server log
 * only, and only as codes: the error type, a kind from the fixed list and the field path the message
 * starts with (`messages.3.content.0.text`, allow-listed field names only). The provider's sentence is never
 * passed on to the person and never logged (`refusalHint`, shared with the other adapters).
 */
export const anthropicFailure = (res: AiHttpResponse): Promise<AiCallError> => refusedRequest(res, (d) => ({ type: d?.error?.type, message: d?.error?.message, leadingPath: LEADING_PATH }));

/** Anthropic's own format for a tool call id. */
export const anthropicCallId = (id: string) => repairedCallId(id, (s) => /^[A-Za-z0-9_-]{1,64}$/u.test(s));

/**
 * A reply with thinking as it goes back: the blocks as they came, without a text of white space only (refused
 * with HTTP 400). Null when a call's id or name would have to be repaired: the reply is then rebuilt
 * without its thinking, which Anthropic allows (all of it or none).
 */
function turnBack(blocks: ThinkingTurn): Block[] | null {
  if (blocks.some((b) => b.type === 'tool_use' && (anthropicCallId(String(b.id)) !== b.id || repairedToolName(String(b.name)) !== b.name))) return null;
  return blocks
    .filter((b) => b.type !== 'text' || String(b.text).trim())
    .map((b) => (b.type === 'text' ? { ...b, text: wellFormed(String(b.text)) } : b.type === 'tool_use' ? { ...b, input: wellFormedDeep(b.input) } : b));
}

export function anthropicMessages(messages: ChatMessage[]): Turn[] {
  const out: Turn[] = [];
  const push = (role: Turn['role'], blocks: Block[]) => {
    if (!blocks.length) return;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push(...blocks);
    else out.push({ role, content: blocks });
  };
  for (const m of messages) {
    // A text block of white space only is refused with HTTP 400, for a user's text as for an assistant's.
    // Pictures go before their text, as Anthropic recommends, but after any preceding tool results.
    if (m.role === 'user')
      push('user', [
        ...(m.images ?? []).map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mimeType, data: i.bytes.toString('base64') } })),
        ...(m.content.trim() ? [{ type: 'text', text: wellFormed(m.content) }] : []),
      ]);
    else if (m.role === 'assistant')
      push('assistant', (m.thinkingTurn && turnBack(m.thinkingTurn)) || [
        // A text block of white space only (a line break written before a tool call) is refused with HTTP 400.
        ...(m.content.trim() ? [{ type: 'text', text: wellFormed(m.content) }] : []),
        ...(m.toolCalls ?? []).map((c) => ({ type: 'tool_use', id: anthropicCallId(c.id), name: repairedToolName(c.name), input: wellFormedDeep(c.arguments) })),
      ]);
    else push('user', [{ type: 'tool_result', tool_use_id: anthropicCallId(m.toolCallId), content: wellFormed(m.content), ...(m.isError ? { is_error: true } : {}) }]);
  }
  return out;
}

export const anthropicTools = (tools: ToolDefinition[]) => tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema }));

const STOP: Record<string, StopReason> = { end_turn: 'end', stop_sequence: 'end', tool_use: 'toolUse', max_tokens: 'length' };
/** Stop reasons that mean the provider refused to answer. */
const BLOCKED = new Set(['refusal']);

export const anthropicAdapter: Adapter = async function* (req) {
  const body = {
    model: req.model,
    max_tokens: req.maxTokens,
    ...(req.system ? { system: wellFormed(req.system) } : {}),
    messages: anthropicMessages(req.messages),
    ...(req.tools.length ? { tools: anthropicTools(req.tools) } : {}),
    ...(req.effort ? { ...(req.effort.form === 'adaptive' ? { thinking: { type: 'adaptive' } } : {}), output_config: { effort: req.effort.level } } : {}),
    stream: true,
  };
  const res = await aiRequest({
    url: `${req.target.baseUrl}/v1/messages`,
    headers: { 'content-type': 'application/json', accept: 'text/event-stream', 'anthropic-version': ANTHROPIC_VERSION, ...(req.target.secret ? { 'x-api-key': req.target.secret } : {}) },
    body: JSON.stringify(body),
    policy: req.target.policy,
    signal: req.signal,
    chat: true,
    totalTimeoutMs: req.timeoutMs,
  });
  if (res.status < 200 || res.status >= 300) throw await anthropicFailure(res);
  const stats = newStreamStats();
  let argChars = 0;
  const blocks = new Map<number, { id: string; name: string; json: string }>();
  let input = 0;
  let output = 0;
  let stop: StopReason = 'other';
  let blocked = false;
  let finished = false;
  // The stop reason as sent, and whether anything was written (an abnormal empty end is a failure).
  let reason: string | null = null;
  let wrote = false;
  let called = false;
  // The reply's blocks by index, kept to go back with the tool results (only when a level was asked for).
  const turn = req.effort ? new Map<number, Block>() : null;
  try {
    for await (const ev of sseEvents(countBytes(res.body, stats))) {
      stats.events += 1;
      let d: any;
      try {
        d = JSON.parse(ev.data);
      } catch {
        throw new AiCallError('BAD_RESPONSE', null, true, 'BAD_SSE_JSON');
      }
      const type = d?.type ?? ev.event;
      if (type === 'message_start') {
        const u = d.message?.usage ?? {};
        input += (Number(u.input_tokens) || 0) + (Number(u.cache_creation_input_tokens) || 0) + (Number(u.cache_read_input_tokens) || 0);
        output += Number(u.output_tokens) || 0;
        stats.sawUsage = true;
        yield { type: 'usage', inputTokens: input, outputTokens: output };
      } else if (type === 'content_block_start') {
        const b = d.content_block ?? {};
        if (turn && typeof b.type === 'string') turn.set(Number(d.index), { ...b });
        if (b.type === 'tool_use') {
          blocks.set(Number(d.index), { id: String(b.id ?? `call_${d.index}`), name: String(b.name ?? ''), json: '' });
          stats.toolCalls += 1;
        } else if (b.type === 'text' && typeof b.text === 'string' && b.text) {
          wrote = true;
          stats.contentChars += b.text.length;
          assertKept(stats, argChars);
          yield { type: 'text', text: b.text };
        }
      } else if (type === 'content_block_delta') {
        const delta = d.delta ?? {};
        const kept = turn?.get(Number(d.index));
        if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string' && delta.thinking) {
          // Hidden reasoning (a summary at most): never shown, counted for the token estimate (D-203).
          stats.reasoningChars += delta.thinking.length;
          assertKept(stats, argChars);
          if (kept) kept.thinking = `${String(kept.thinking ?? '')}${delta.thinking}`;
          yield { type: 'reasoning', text: delta.thinking };
        } else if (delta.type === 'signature_delta' && typeof delta.signature === 'string' && kept) {
          argChars += delta.signature.length;
          assertKept(stats, argChars);
          kept.signature = `${String(kept.signature ?? '')}${delta.signature}`;
        }
        if (delta.type === 'text_delta' && typeof delta.text === 'string') {
          if (delta.text) wrote = true;
          if (kept) kept.text = `${String(kept.text ?? '')}${delta.text}`;
          stats.contentChars += delta.text.length;
          assertKept(stats, argChars);
          yield { type: 'text', text: delta.text };
        }
        else if (delta.type === 'input_json_delta') {
          const b = blocks.get(Number(d.index));
          if (b) {
            const piece = String(delta.partial_json ?? '');
            b.json += piece;
            argChars += piece.length;
            assertKept(stats, argChars);
          }
        }
      } else if (type === 'content_block_stop') {
        const b = blocks.get(Number(d.index));
        if (b) {
          blocks.delete(Number(d.index));
          called = true;
          const call = toolCall(b.id, b.name, b.json);
          turn?.set(Number(d.index), { type: 'tool_use', id: b.id, name: b.name, input: call.arguments });
          yield { type: 'toolCall', call };
        }
      } else if (type === 'message_delta') {
        if (d.usage?.output_tokens !== undefined) {
          output = Number(d.usage.output_tokens) || output;
          stats.sawUsage = true;
          yield { type: 'usage', inputTokens: input, outputTokens: output };
        }
        if (d.delta?.stop_reason) {
          reason = String(d.delta.stop_reason);
          stats.lastFinishReason = finishWord(reason);
          stop = STOP[reason] ?? 'other';
          blocked = BLOCKED.has(String(d.delta.stop_reason));
        }
      } else if (type === 'message_stop') {
        finished = true;
        stats.sawDone = true;
      } else if (type === 'error') {
        res.cancel();
        const err = new AiCallError(d.error?.type === 'overloaded_error' || d.error?.type === 'rate_limit_error' ? 'RATE_LIMITED' : 'PROVIDER_ERROR', null, true, 'STREAM_ERROR_EVENT');
        err.providerHint = refusalHint({ type: d.error?.type, message: d.error?.message, leadingPath: LEADING_PATH });
        throw err;
      }
    }
    // Ended without `message_stop`: the provider stopped before the answer was finished (D-203), unless it never sent an event stream.
    if (!finished) {
      if (stats.events === 0 && !/^text\/event-stream/iu.test(res.contentType)) throw new AiCallError('BAD_RESPONSE', null, true, 'NOT_AN_EVENT_STREAM');
      throw new AiCallError('STREAM_ENDED', null, true, 'STREAM_ENDED_EARLY');
    }
    if (blocked) throw new AiCallError('BLOCKED');
    // Another stop reason (pause_turn, model_context_window_exceeded, an unknown one, none) with neither
    // text nor tool calls is a failure, not an empty finished answer (as in the OpenAI and Gemini adapters).
    if (!wrote && !called && (reason === null || STOP[reason] === undefined)) throw new AiCallError('PROVIDER_ERROR');
    // Only a whole turn goes back: every thinking block has its signature, and there are tool calls to answer.
    const whole = turn && called ? [...turn.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => b) : [];
    const thought = whole.filter((b) => b.type === 'thinking' || b.type === 'redacted_thinking');
    if (thought.length && thought.every((b) => b.type === 'redacted_thinking' || b.signature)) yield { type: 'thinkingTurn', blocks: whole };
    yield { type: 'done', stop };
  } catch (e) {
    res.cancel();
    throw withStats(e, stats);
  }
};
