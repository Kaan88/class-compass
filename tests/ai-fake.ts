/**
 * A local fake model provider for the AI connection tests (S19a, D-179): one HTTP server on
 * 127.0.0.1 that speaks the Anthropic Messages, OpenAI Chat Completions and Gemini streaming formats
 * and OpenRouter's key exchange, records every request, and never reaches a real provider. Keys are
 * fake (`FAKE_KEYS`). With tools in the request it calls the first tool; without, it answers text.
 *
 * S60 (D-344): a chat request that carries a picture is answered with the colour of that picture
 * ("Blue."; the vision probe's square has a random colour), unless its model is in `noVisionModels`
 * (refused) or `guessingModels` (answers "Red." without looking, like a server that drops pictures); the picture endpoints (OpenAI's Images API
 * `images/generations` and multipart `images/edits`, OpenRouter's chat completions with `modalities`,
 * Gemini's `generateContent` and Imagen's `predict`) answer one inline PNG. A prompt with `BLOCK-ME`
 * is refused like a safety filter would, with a fictional name in the provider's sentence that must
 * never reach a log or a response.
 *
 * D-358: `effortRules` says which thinking levels a model accepts (a model without a rule takes every one):
 * Anthropic's and OpenRouter's model pages list them; the others refuse a level with HTTP 400, naming the
 * accepted ones only with `list`.
 */
import crypto from 'node:crypto';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import sharp from 'sharp';

export const FAKE_KEYS = {
  anthropic: 'sk-ant-fake-0123456789-S19A',
  openai: 'sk-fake-openai-0123456789-S19A',
  gemini: 'AIza-fake-gemini-0123456789-S19A',
  openrouter: 'sk-or-fake-0123456789-S19A',
  compatible: 'fake-local-key-0123456789-S19A',
  oauthIssued: 'sk-or-v1-fake-issued-by-oauth-S19A',
} as const;

export interface Recorded {
  method: string;
  path: string;
  headers: http.IncomingHttpHeaders;
  body: any;
  /** The bytes as sent (a multipart picture request is not text). */
  raw: Buffer;
  /** The colour of the picture a chat request carried (S60), as the fake names it ("Blue"). */
  seen?: string;
}

/** The colours the fake can name, nearest first (S60's vision probe). */
const NAMED_COLOURS: Array<[string, [number, number, number]]> = [
  ['Red', [220, 20, 20]],
  ['Green', [20, 160, 40]],
  ['Blue', [20, 40, 220]],
  ['Yellow', [245, 215, 20]],
  ['Purple', [130, 30, 170]],
];

/** The colour of the first picture in a chat request (OpenAI data URL, Anthropic base64 source, Gemini inline data). */
async function pictureColour(body: any): Promise<string> {
  const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
  const parts = [...list(body?.messages).flatMap((m: any) => list(m?.content)), ...list(body?.contents).flatMap((c: any) => list(c?.parts))];
  const b64 = parts
    .map((p: any) => (p?.type === 'image_url' ? String(p.image_url?.url ?? '').replace(/^data:[^,]*,/u, '') : p?.type === 'image' ? p.source?.data : p?.inlineData?.data))
    .find((x: unknown) => typeof x === 'string' && x.length > 0);
  if (!b64) return 'Nothing';
  const px = await sharp(Buffer.from(b64, 'base64')).removeAlpha().raw().toBuffer();
  const dist = (c: [number, number, number]) => (c[0] - px[0]!) ** 2 + (c[1] - px[1]!) ** 2 + (c[2] - px[2]!) ** 2;
  return NAMED_COLOURS.reduce((a, b) => (dist(b[1]) < dist(a[1]) ? b : a))[0];
}

/** How one fake model takes thinking levels (D-358). */
export interface EffortRule {
  levels: string[];
  /** The refusal's sentence names the accepted levels (as OpenAI's does). */
  list?: boolean;
  /** Gemini 2.5: no levels at all, only `thinkingBudget`. */
  budget?: boolean;
  /** Anthropic: whether the model lists adaptive thinking (default true). */
  adaptive?: boolean;
}

/** The word in a picture prompt that makes the fake refuse it like a safety filter. */
export const FAKE_BLOCK_WORD = 'BLOCK-ME';
/** The word in a picture prompt that OpenRouter's moderation flags: 403 with the reasons and the flagged prompt in `error.metadata`. */
export const FAKE_MODERATE_WORD = 'MODERATE-ME';
/** A fictional name the fake puts in its refusal sentences: it must never reach a log, a response or a stored row. */
export const FAKE_REFUSAL_NAME = 'Elif Kayaoğlu';

/** Whether a chat request carries a picture (Anthropic image block, OpenAI image_url part, Gemini inline data). */
export function hasPicture(body: any): boolean {
  const blocks = (list: unknown) => (Array.isArray(list) ? list : []);
  return (
    blocks(body?.messages).some((m: any) => blocks(m?.content).some((b: any) => b?.type === 'image' || b?.type === 'image_url')) ||
    blocks(body?.contents).some((c: any) => blocks(c?.parts).some((p: any) => p?.inlineData))
  );
}

const sse = (res: http.ServerResponse, events: Array<{ event?: string; data: unknown }>, crlf = false) => {
  const nl = crlf ? '\r\n' : '\n';
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const e of events) res.write(`${e.event ? `event: ${e.event}${nl}` : ''}data: ${typeof e.data === 'string' ? e.data : JSON.stringify(e.data)}${nl}${nl}`);
  res.end();
};

export function anthropicStream(res: http.ServerResponse, body: any, reply: [string, string] = ['rea', 'dy']) {
  const tool = body.tools?.[0];
  const events: Array<{ event?: string; data: unknown }> = [{ event: 'message_start', data: { type: 'message_start', message: { usage: { input_tokens: 21, output_tokens: 1 } } } }];
  if (tool) {
    events.push(
      { event: 'content_block_start', data: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } },
      { event: 'content_block_delta', data: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Calling.' } } },
      { event: 'content_block_stop', data: { type: 'content_block_stop', index: 0 } },
      { event: 'content_block_start', data: { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_fake1', name: tool.name, input: {} } } },
      { event: 'content_block_delta', data: { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"wo' } } },
      { event: 'content_block_delta', data: { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: 'rd": "ready"}' } } },
      { event: 'content_block_stop', data: { type: 'content_block_stop', index: 1 } },
      { event: 'message_delta', data: { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 12 } } },
    );
  } else {
    events.push(
      { event: 'content_block_start', data: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } },
      { event: 'ping', data: { type: 'ping' } },
      { event: 'content_block_delta', data: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: reply[0] } } },
      { event: 'content_block_delta', data: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: reply[1] } } },
      { event: 'content_block_stop', data: { type: 'content_block_stop', index: 0 } },
      { event: 'message_delta', data: { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } } },
    );
  }
  events.push({ event: 'message_stop', data: { type: 'message_stop' } });
  sse(res, events);
}

export function openAiStream(res: http.ServerResponse, body: any, opts: { crlf?: boolean; reply?: [string, string] } = {}) {
  const reply = opts.reply ?? ['rea', 'dy'];
  const tool = body.tools?.[0]?.function;
  const chunk = (delta: unknown, finish: string | null = null) => ({ data: { choices: [{ index: 0, delta, finish_reason: finish }] } });
  const events = tool
    ? [
        chunk({ role: 'assistant', content: null, tool_calls: [{ index: 0, id: 'call_fake1', type: 'function', function: { name: tool.name, arguments: '' } }] }),
        chunk({ tool_calls: [{ index: 0, function: { arguments: '{"word":' } }] }),
        chunk({ tool_calls: [{ index: 0, function: { arguments: '"ready"}' } }] }),
        chunk({}, 'tool_calls'),
      ]
    : [chunk({ role: 'assistant', content: reply[0] }), chunk({ content: reply[1] }), chunk({}, 'stop')];
  sse(res, [...events, { data: { choices: [], usage: { prompt_tokens: 17, completion_tokens: 5 } } }, { data: '[DONE]' }], opts.crlf);
}

export function geminiStream(res: http.ServerResponse, body: any, reply: [string, string] = ['rea', 'dy']) {
  const decl = body.tools?.[0]?.functionDeclarations?.[0];
  const events = decl
    ? [{ data: { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: decl.name, args: { word: 'ready' } }, thoughtSignature: 'sig-fake-1' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 6 } } }]
    : [
        { data: { candidates: [{ content: { role: 'model', parts: [{ text: 'thinking', thought: true }, { text: reply[0] }] } }] } },
        { data: { candidates: [{ content: { role: 'model', parts: [{ text: reply[1] }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 2 } } },
      ];
  sse(res, events);
}

export class FakeProvider {
  server: http.Server;
  requests: Recorded[] = [];
  /** OpenRouter's key exchange: the challenge the test expects and the code it accepts. */
  expectChallenge: string | null = null;
  acceptCode = 'fake-openrouter-code';
  /** Models that answer 400 to a request with tools (like a local model without tool support). */
  noToolsModels: string[] = ['local-no-tools'];
  /** Overrides the next answers (status codes, malformed bodies…). */
  override: ((r: Recorded, res: http.ServerResponse) => boolean) | null = null;
  /** Models that refuse a chat request with a picture (a model without picture input). */
  noVisionModels: string[] = ['text-only-model'];
  /** Models that take a picture but answer "Red." without looking (a server that drops picture parts). */
  guessingModels: string[] = ['guessing-model'];
  /** Picture models that answer a URL instead of the picture (it must never be fetched). */
  urlOnlyModels: string[] = ['url-only-model'];
  /** Picture models that answer text only (no picture). */
  textOnlyPictureModels: string[] = ['words-only-model'];
  /** Picture models that refuse reference pictures. */
  noReferenceModels: string[] = ['no-reference-model'];
  /** Picture models whose answer is larger than the 16 MB cap. */
  hugeModels: string[] = ['huge-picture-model'];
  /** Which thinking levels a model accepts, by model name (D-358). */
  effortRules: Record<string, EffortRule> = {};
  /** The picture every picture endpoint answers (a 64 × 64 PNG, made in `start`). */
  picture: Buffer = Buffer.alloc(0);
  constructor() {
    this.server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const bytes = Buffer.concat(chunks);
        const raw = bytes.toString('utf8');
        let body: any = raw;
        try {
          body = raw ? JSON.parse(raw) : null;
        } catch {
          /* form or text */
        }
        const r: Recorded = { method: req.method ?? '', path: req.url ?? '', headers: req.headers, body, raw: bytes };
        this.requests.push(r);
        const go = () => {
          if (this.override?.(r, res)) return;
          this.answer(r, res);
        };
        // A chat request with a picture (S60's vision probe): look at the picture first.
        if (hasPicture(body) && !body?.tools) void pictureColour(body).then((c) => ((r.seen = c), go()), () => go());
        else go();
      });
    });
  }

  /** The normal answer (an `override` may call it later, e.g. after changing the app meanwhile). */
  answer(r: Recorded, res: http.ServerResponse) {
    const deny = () => {
      res.writeHead(401, { 'content-type': 'application/json' });
      // A real provider may echo part of the key; the app must never pass this on.
      res.end(JSON.stringify({ error: { message: `Incorrect API key provided: ${String(r.headers.authorization ?? r.headers['x-api-key'] ?? '')}` } }));
    };
    // Gemini answers a wrong key with 400 and the reason API_KEY_INVALID (and echoes nothing useful).
    const geminiDeny = () => {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify([
          {
            error: {
              code: 400,
              message: `API key not valid. Please pass a valid API key. (${String(r.headers['x-goog-api-key'] ?? '')})`,
              status: 'INVALID_ARGUMENT',
              details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID', domain: 'googleapis.com' }],
            },
          },
        ]),
      );
    };
    const bearer = String(r.headers.authorization ?? '').replace(/^Bearer /u, '');
    // A chat request with a picture (the vision probe, S60): its colour, unless the model takes no pictures.
    const sees = hasPicture(r.body) && !r.body?.tools;
    const refuseVision = () => {
      res.writeHead(400, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: { message: 'image input is not supported by this model', type: 'invalid_request_error' } }));
    };
    const visionModel = String(r.body?.model ?? /models\/([^/:]+):/u.exec(r.path)?.[1] ?? '');
    const visionReply = (): [string, string] => {
      const word = this.guessingModels.includes(visionModel) ? 'Red' : (r.seen ?? 'Nothing');
      return [word.slice(0, 2), `${word.slice(2)}.`];
    };
    if (sees && this.noVisionModels.includes(visionModel)) return refuseVision();
    if (r.method === 'GET') return this.modelPage(r, res);
    if (this.refusesEffort(visionModel, r, res)) return;
    if (r.path === '/v1/messages') return r.headers['x-api-key'] === FAKE_KEYS.anthropic ? anthropicStream(res, r.body, sees ? visionReply() : undefined) : deny();
    if (r.path.endsWith('/images/generations') || r.path.endsWith('/images/edits')) {
      if (!(Object.values(FAKE_KEYS) as string[]).includes(bearer)) return deny();
      return this.openAiImages(r, res);
    }
    if (r.path.endsWith('/chat/completions')) {
      if (!(Object.values(FAKE_KEYS) as string[]).includes(bearer)) return deny();
      if (Array.isArray(r.body?.modalities) && r.body.modalities.includes('image')) return this.openRouterImages(r, res);
      // A small local server without tool support refuses any request that has `tools`.
      if (this.noToolsModels.includes(String(r.body?.model)) && r.body?.tools) {
        res.writeHead(400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'tools are not supported by this model', type: 'invalid_request_error' } }));
      }
      return openAiStream(res, r.body, sees ? { reply: visionReply() } : {});
    }
    if (/^\/v1beta\/models\/[^/:]+:streamGenerateContent\?alt=sse$/u.test(r.path)) return r.headers['x-goog-api-key'] === FAKE_KEYS.gemini ? geminiStream(res, r.body, sees ? visionReply() : undefined) : geminiDeny();
    if (/^\/v1beta\/models\/[^/:]+:(generateContent|predict)$/u.test(r.path)) return r.headers['x-goog-api-key'] === FAKE_KEYS.gemini ? this.geminiImages(r, res) : geminiDeny();
    if (r.path.endsWith('/auth/keys')) {
      const ok = r.body?.code === this.acceptCode && r.body?.code_challenge_method === 'S256' && this.expectChallenge === crypto.createHash('sha256').update(String(r.body?.code_verifier ?? '')).digest('base64url');
      res.writeHead(ok ? 200 : 403, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(ok ? { key: FAKE_KEYS.oauthIssued, user_id: 'fake-user' } : { error: 'invalid code' }));
    }
    res.writeHead(404);
    res.end();
  }

  /** A model's own page (D-358): Anthropic's capabilities, OpenRouter's reasoning options; 404 for anything else. */
  modelPage(r: Recorded, res: http.ServerResponse) {
    const json = (status: number, v: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(v));
    };
    const a = /^\/v1\/models\/([^/]+)$/u.exec(r.path)?.[1];
    if (a) {
      if (r.headers['x-api-key'] !== FAKE_KEYS.anthropic) return json(401, { error: { message: 'no' } });
      const rule = this.effortRules[decodeURIComponent(a)] ?? { levels: ['low', 'medium', 'high', 'xhigh', 'max'] };
      const has = (x: string) => ({ supported: rule.levels.includes(x) });
      const effort = { supported: rule.levels.length > 0, low: has('low'), medium: has('medium'), high: has('high'), xhigh: has('xhigh'), max: has('max') };
      return json(200, { id: a, type: 'model', capabilities: { effort, thinking: { supported: true, types: { adaptive: { supported: rule.adaptive ?? true } } } } });
    }
    const o = /\/api\/v1\/model\/([^/]+\/[^/]+)$/u.exec(r.path)?.[1];
    if (o) {
      const rule = this.effortRules[decodeURIComponent(o)];
      const reasoning = !rule ? { supported_efforts: null, mandatory: false } : rule.levels.length ? { supported_efforts: rule.levels, mandatory: false } : null;
      return json(200, { data: { id: o, ...(reasoning ? { reasoning } : {}) } });
    }
    return json(404, { error: { message: 'not found' } });
  }

  /** Refuses a chat request whose thinking level the model does not take (OpenAI-style and Gemini; D-358). */
  refusesEffort(model: string, r: Recorded, res: http.ServerResponse): boolean {
    const rule = this.effortRules[model];
    const config = r.body?.generationConfig?.thinkingConfig;
    const level: string | undefined = r.body?.reasoning_effort ?? config?.thinkingLevel;
    if (!rule || level === undefined || (!rule.budget && rule.levels.includes(level))) return false;
    const named = rule.list ? ` Supported values are: ${rule.levels.map((x) => `'${x}'`).join(', ')}.` : '';
    const error = config
      ? { code: 400, status: 'INVALID_ARGUMENT', message: rule.budget ? 'Thinking level is not supported for this model.' : `Thinking level ${level.toUpperCase()} is not supported for this model.` }
      : { type: 'invalid_request_error', code: 'unsupported_value', param: 'reasoning_effort', message: `Unsupported value: 'reasoning_effort' does not support '${level}' with this model.${named}` };
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error }));
    return true;
  }

  /** OpenAI's Images API (S60): JSON for generations, multipart for edits (reference pictures). */
  openAiImages(r: Recorded, res: http.ServerResponse) {
    const edits = r.path.endsWith('/images/edits');
    const field = (name: string) => (edits ? new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`, 'u').exec(r.raw.toString('latin1'))?.[1] : r.body?.[name]);
    const model = String(field('model') ?? '');
    const prompt = edits ? Buffer.from(String(field('prompt') ?? ''), 'latin1').toString('utf8') : String(r.body?.prompt ?? '');
    const json = (status: number, v: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(v));
    };
    if (prompt.includes(FAKE_BLOCK_WORD)) return json(400, { error: { code: 'moderation_blocked', type: 'image_generation_user_error', message: `Your request was rejected by the safety system. It mentioned '${FAKE_REFUSAL_NAME}'.`, param: null } });
    if (edits && this.noReferenceModels.includes(model)) return json(400, { error: { code: 'invalid_value', type: 'invalid_request_error', message: `Reference images are not supported for ${FAKE_REFUSAL_NAME}`, param: 'image' } });
    if (this.urlOnlyModels.includes(model)) return json(200, { created: 1, data: [{ url: `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/fake-picture.png` }] });
    if (this.hugeModels.includes(model)) return json(200, { data: [{ b64_json: 'A'.repeat(17 * 1024 * 1024) }] });
    return json(200, { created: 1, data: [{ b64_json: this.picture.toString('base64') }], usage: { input_tokens: 11, output_tokens: 22 } });
  }

  /** OpenRouter's image models (S60): chat completions with `modalities`, the picture as a data URL. */
  openRouterImages(r: Recorded, res: http.ServerResponse) {
    const prompt = String(r.body?.messages?.[0]?.content?.find?.((p: any) => p?.type === 'text')?.text ?? '');
    if (prompt.includes(FAKE_MODERATE_WORD)) {
      res.writeHead(403, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: { code: 403, message: `${String(r.body?.model)} requires moderation on OpenRouter. Your input was flagged for "violence".`, metadata: { reasons: ['violence'], flagged_input: `${prompt} with ${FAKE_REFUSAL_NAME}`, provider_name: 'Fake', model_slug: String(r.body?.model) } } }));
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    if (prompt.includes(FAKE_BLOCK_WORD)) return res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '' }, finish_reason: 'content_filter' }] }));
    if (this.textOnlyPictureModels.includes(String(r.body?.model))) return res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'I cannot draw.' }, finish_reason: 'stop' }] }));
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '', images: [{ type: 'image_url', image_url: { url: `data:image/png;base64,${this.picture.toString('base64')}` } }] }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 7 } }));
  }

  /** Gemini (S60): `generateContent` with an inline picture part, or Imagen's `predict`. */
  geminiImages(r: Recorded, res: http.ServerResponse) {
    const model = /models\/([^/:]+):/u.exec(r.path)?.[1] ?? '';
    const prompt = String(r.body?.contents?.[0]?.parts?.[0]?.text ?? r.body?.instances?.[0]?.prompt ?? '');
    res.writeHead(200, { 'content-type': 'application/json' });
    const data = this.picture.toString('base64');
    if (r.path.endsWith(':predict')) return res.end(JSON.stringify(prompt.includes(FAKE_BLOCK_WORD) ? { predictions: [] } : { predictions: [{ bytesBase64Encoded: data, mimeType: 'image/png' }] }));
    if (prompt.includes(FAKE_BLOCK_WORD)) return res.end(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [] }, finishReason: 'IMAGE_SAFETY' }] }));
    if (this.textOnlyPictureModels.includes(model)) return res.end(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'Here is a description instead.' }] }, finishReason: 'STOP' }] }));
    res.end(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'Here it is.' }, { inlineData: { mimeType: 'image/png', data } }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 9 } }));
  }

  async start(): Promise<string> {
    this.picture = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 30, g: 90, b: 200 } } }).png().toBuffer();
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', () => resolve()));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  close() {
    return new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}

/**
 * A broken or hostile endpoint that never finishes its response headers: it sends
 * `HTTP/1.1 100 Continue` every `everyMs`, so the socket is never quiet (security review of D-179).
 * `open()` is the number of connections still open.
 */
export async function startStallingServer(everyMs = 50): Promise<{ base: string; open: () => number; close: () => Promise<void> }> {
  const sockets = new Set<net.Socket>();
  const server = net.createServer((sock) => {
    sockets.add(sock);
    const t = setInterval(() => sock.write('HTTP/1.1 100 Continue\r\n\r\n'), everyMs);
    sock.on('error', () => {});
    sock.on('close', () => {
      clearInterval(t);
      sockets.delete(sock);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    open: () => sockets.size,
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}
