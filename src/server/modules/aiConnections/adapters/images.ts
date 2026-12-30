/**
 * Picture adapters (S60, D-344): `generateImage` beside `streamChat`, one adapter per way a provider
 * makes pictures. Every request goes through `aiRequest` with `image: true` (the 16 MB cap, waiting
 * like a chat request); the picture must come back **inline** (base64 in the JSON body), and a URL a
 * provider returns instead is never fetched (`NO_IMAGE`). A filter refusal is the existing `BLOCKED`.
 * A refused request is read for the server log as codes only (`refusalHint`, D-229); the prompt, the
 * pictures and the provider's sentence are never logged or passed on.
 *
 * - OpenAI Images API (`openai`, `openaiCompatible`): `POST {base}/images/generations` (JSON), or
 *   `POST {base}/images/edits` (multipart) with reference pictures. GPT image models answer `b64_json`
 *   by themselves and take `background` and `quality`; DALL·E and compatible servers are asked for
 *   `response_format: b64_json`.
 * - OpenRouter: `POST {base}/chat/completions` with `modalities: ['image', 'text']`, not streamed; the
 *   picture is a `data:` URL in `message.images`.
 * - Gemini: `:generateContent` with `responseModalities` (Gemini's image models, references as inline
 *   data), or `:predict` for Imagen models (no references).
 *
 * The input is a prompt and reference pictures only (`ImageRequest`): chat history, attachments and tool
 * results cannot reach a picture adapter. S61 writes the prompt.
 */
import crypto from 'node:crypto';
import { AiCallError, aiRequest, readText, statusError, type AiHttpResponse } from '../http.ts';
import { geminiFailure } from './gemini.ts';
import { refusalHint, wellFormed } from './repair.ts';
import { imageMimeOf, type GeneratedImage, type ImageAdapter, type ImageInput, type ImageRequest } from './types.ts';

/** Error codes OpenAI-style image APIs use for a safety refusal (a `BLOCKED`, not a provider error). */
const OPENAI_BLOCK_CODES = new Set(['moderation_blocked', 'content_policy_violation', 'content_filter']);
/** Gemini finish reasons and Imagen filter reasons that mean the picture was blocked. */
const GEMINI_BLOCKED = new Set(['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT', 'IMAGE_RECITATION', 'IMAGE_OTHER']);
/** The longest base64 text one picture may be (the response cap allows no more anyway). */
const MAX_BASE64_CHARS = 16 * 1024 * 1024;

const ABOUT_JSON = { 'content-type': 'application/json', accept: 'application/json' };

/** Whether a model name is one of OpenAI's GPT image models (`gpt-image-1`, `openai/gpt-image-1` on a compatible server). */
export const isGptImageModel = (model: string) => /(^|\/)gpt-image/iu.test(model);

/** The size an OpenAI-style Images API is asked for. */
export function openAiImageSize(model: string, shape: ImageRequest['shape']): string {
  if (/(^|\/)dall-e-2/iu.test(model)) return '1024x1024';
  if (/(^|\/)dall-e-3/iu.test(model)) return shape === 'landscape' ? '1792x1024' : shape === 'portrait' ? '1024x1792' : '1024x1024';
  return shape === 'landscape' ? '1536x1024' : shape === 'portrait' ? '1024x1536' : '1024x1024';
}

/** Reads a whole picture answer (2xx) as JSON. */
async function readImageJson(res: AiHttpResponse): Promise<any> {
  try {
    return JSON.parse(await readText(res, MAX_BASE64_CHARS + 1024 * 1024));
  } catch (e) {
    if (e instanceof AiCallError) throw e;
    throw new AiCallError('BAD_RESPONSE', null, true, 'BAD_JSON_BODY');
  }
}

/** Decodes inline base64 picture bytes and checks they are a PNG, WebP or JPEG picture. */
export function decodeImage(b64: unknown, tokens: { input: unknown; output: unknown } = { input: null, output: null }): GeneratedImage {
  if (typeof b64 !== 'string' || !b64 || b64.length > MAX_BASE64_CHARS) throw new AiCallError('BAD_RESPONSE', null, true, 'NO_IMAGE');
  const bytes = Buffer.from(b64, 'base64');
  const mimeType = imageMimeOf(bytes);
  if (!mimeType) throw new AiCallError('BAD_RESPONSE', null, true, 'NOT_AN_IMAGE');
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
  return { bytes, mimeType, inputTokens: n(tokens.input), outputTokens: n(tokens.output) };
}

/** The base64 of a `data:image/…;base64,…` URL; null for anything else (an http URL is never fetched). */
export function dataUrlBase64(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const m = /^data:image\/(?:png|webp|jpeg);base64,/u.exec(url);
  return m ? url.slice(m[0].length) : null;
}

/**
 * The error of a refused OpenAI-style picture request: a safety code is `BLOCKED` (with the HTTP status,
 * so it is known that nothing was charged), anything else the status's failure. Selected 4xx bodies
 * (capped) are read for allow-listed diagnostics only (D-229).
 */
export async function openAiImageFailure(res: AiHttpResponse): Promise<AiCallError> {
  if (![400, 402, 413, 422, 429].includes(res.status)) {
    res.cancel();
    return statusError(res.status);
  }
  let e: any = null;
  try {
    const d = JSON.parse(await readText(res, 64 * 1024));
    e = d?.error && typeof d.error === 'object' ? d.error : null;
  } catch {
    /* an unreadable body: the status alone */
  }
  const blocked = e && (OPENAI_BLOCK_CODES.has(String(e.code)) || OPENAI_BLOCK_CODES.has(String(e.type)));
  const err = blocked ? new AiCallError('BLOCKED', res.status) : statusError(res.status);
  if (e) {
    // Some compatible providers name the unsupported option in the sentence instead of in `param`.
    const backgroundField = typeof e.message === 'string' &&
      /^(?:background\s*:|(?:unknown|unsupported|unrecognized) (?:parameter|field):\s*['"`]background['"`])/iu.test(e.message.trimStart());
    err.providerHint = refusalHint({ type: e.type, code: e.code, field: e.param ?? (backgroundField ? 'background' : undefined), message: e.message });
  }
  return err;
}

/**
 * The error of a refused OpenRouter picture request. OpenRouter refuses a prompt its moderation flagged
 * with 403 and the reasons in `error.metadata` (`reasons`, `flagged_input`): that is `BLOCKED` with the
 * status (so the reservation is given back), not a refused key. Only the presence of that metadata is
 * read; `flagged_input` holds the prompt text and its reasons are free text, so neither is kept (D-229).
 * Every other answer is read like an OpenAI one (`openAiImageFailure`).
 */
export async function openRouterImageFailure(res: AiHttpResponse): Promise<AiCallError> {
  if (res.status !== 403) return openAiImageFailure(res);
  let e: any = null;
  try {
    const d = JSON.parse(await readText(res, 64 * 1024));
    e = d?.error && typeof d.error === 'object' ? d.error : null;
  } catch {
    /* an unreadable body: the status alone */
  }
  const meta = e?.metadata && typeof e.metadata === 'object' ? e.metadata : null;
  if (!meta || !(Array.isArray(meta.reasons) || 'flagged_input' in meta)) return statusError(res.status);
  const err = new AiCallError('BLOCKED', res.status);
  err.providerHint = refusalHint({ type: 'error', code: 'moderation_flagged', message: '' });
  return err;
}

const extOf = (i: ImageInput) => (i.mimeType === 'image/png' ? 'png' : i.mimeType === 'image/webp' ? 'webp' : 'jpg');

/** A multipart/form-data body: text fields, then the files. */
export function multipartBody(fields: Record<string, string>, files: Array<{ field: string; name: string; image: ImageInput }>): { body: Buffer; contentType: string } {
  const boundary = `cc-${crypto.randomUUID()}`;
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`, 'utf8'));
  for (const f of files) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${f.field}"; filename="${f.name}"\r\nContent-Type: ${f.image.mimeType}\r\n\r\n`, 'utf8'), f.image.bytes, Buffer.from('\r\n', 'utf8'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

/** OpenAI's Images API and servers that copy it (`openai`, `openaiCompatible`). */
export const openAiImageAdapter: ImageAdapter = async (req) => {
  const gpt = isGptImageModel(req.model);
  const fields: Record<string, string> = {
    model: req.model,
    prompt: wellFormed(req.prompt),
    n: '1',
    size: openAiImageSize(req.model, req.shape),
    ...(gpt ? { ...(req.background === 'transparent' ? { background: 'transparent' } : {}), ...(req.quality ? { quality: req.quality } : {}) } : { response_format: 'b64_json' }),
  };
  const auth: Record<string, string> = req.target.secret ? { authorization: `Bearer ${req.target.secret}` } : {};
  let res: AiHttpResponse;
  if (req.references.length) {
    // GPT image models take several pictures as `image[]`; DALL·E 2 one as `image`.
    const files = (gpt ? req.references : req.references.slice(0, 1)).map((image, i) => ({ field: gpt ? 'image[]' : 'image', name: `reference-${i + 1}.${extOf(image)}`, image }));
    const mp = multipartBody(fields, files);
    res = await aiRequest({ url: `${req.target.baseUrl}/images/edits`, headers: { 'content-type': mp.contentType, accept: 'application/json', ...auth }, body: mp.body, policy: req.target.policy, signal: req.signal, image: true, totalTimeoutMs: req.timeoutMs });
  } else {
    const body = { ...fields, n: 1 };
    res = await aiRequest({ url: `${req.target.baseUrl}/images/generations`, headers: { ...ABOUT_JSON, ...auth }, body: JSON.stringify(body), policy: req.target.policy, signal: req.signal, image: true, totalTimeoutMs: req.timeoutMs });
  }
  if (res.status < 200 || res.status >= 300) throw await openAiImageFailure(res);
  const d = await readImageJson(res);
  if (d?.error) {
    const err = new AiCallError(OPENAI_BLOCK_CODES.has(String(d.error.code)) ? 'BLOCKED' : 'PROVIDER_ERROR');
    err.providerHint = refusalHint({ type: d.error.type, code: d.error.code, field: d.error.param, message: d.error.message });
    throw err;
  }
  // `url` without `b64_json` is never fetched: the provider must send the picture itself.
  return decodeImage(d?.data?.[0]?.b64_json, { input: d?.usage?.input_tokens, output: d?.usage?.output_tokens });
};

/** OpenRouter: an image model through chat completions with `modalities`, not streamed. */
export const openRouterImageAdapter: ImageAdapter = async (req) => {
  const aspect = req.shape === 'landscape' ? '3:2' : req.shape === 'portrait' ? '2:3' : '1:1';
  const body = {
    model: req.model,
    messages: [{ role: 'user', content: [{ type: 'text', text: wellFormed(req.prompt) }, ...req.references.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mimeType};base64,${i.bytes.toString('base64')}` } }))] }],
    modalities: ['image', 'text'],
    ...(req.shape === 'square' ? {} : { image_config: { aspect_ratio: aspect } }),
    stream: false,
  };
  const res = await aiRequest({
    url: `${req.target.baseUrl}/chat/completions`,
    headers: { ...ABOUT_JSON, ...(req.target.secret ? { authorization: `Bearer ${req.target.secret}` } : {}) },
    body: JSON.stringify(body),
    policy: req.target.policy,
    signal: req.signal,
    image: true,
    totalTimeoutMs: req.timeoutMs,
  });
  if (res.status < 200 || res.status >= 300) throw await openRouterImageFailure(res);
  const d = await readImageJson(res);
  if (d?.error) {
    const err = new AiCallError(Number(d.error.code) === 429 ? 'RATE_LIMITED' : 'PROVIDER_ERROR');
    err.providerHint = refusalHint({ type: d.error.type, code: d.error.code, message: d.error.message });
    throw err;
  }
  const choice = d?.choices?.[0];
  if (choice?.finish_reason === 'content_filter') throw new AiCallError('BLOCKED');
  const images: any[] = Array.isArray(choice?.message?.images) ? choice.message.images : [];
  const b64 = images.map((i) => dataUrlBase64(i?.image_url?.url)).find((x) => x !== null) ?? null;
  return decodeImage(b64, { input: d?.usage?.prompt_tokens, output: d?.usage?.completion_tokens });
};

/** Whether a Gemini model name is an Imagen model (`:predict`, no references). */
export const isImagenModel = (model: string) => /^(models\/)?imagen-/iu.test(model);

/** Gemini: its image models through `generateContent`, or Imagen through `predict`. */
export const geminiImageAdapter: ImageAdapter = async (req) => {
  const model = req.model.replace(/^models\//u, '');
  const headers = { ...ABOUT_JSON, ...(req.target.secret ? { 'x-goog-api-key': req.target.secret } : {}) };
  if (isImagenModel(model)) {
    // Imagen through the Gemini API takes no reference pictures: nothing is sent.
    if (req.references.length) throw new AiCallError('NOT_AVAILABLE', null, false);
    const aspectRatio = req.shape === 'landscape' ? '4:3' : req.shape === 'portrait' ? '3:4' : '1:1';
    const res = await aiRequest({
      url: `${req.target.baseUrl}/v1beta/models/${encodeURIComponent(model)}:predict`,
      headers,
      body: JSON.stringify({ instances: [{ prompt: wellFormed(req.prompt) }], parameters: { sampleCount: 1, aspectRatio } }),
      policy: req.target.policy,
      signal: req.signal,
      image: true,
      totalTimeoutMs: req.timeoutMs,
    });
    if (res.status < 200 || res.status >= 300) throw await geminiFailure(res);
    const d = await readImageJson(res);
    const p = Array.isArray(d?.predictions) ? d.predictions.find((x: any) => typeof x?.bytesBase64Encoded === 'string') : undefined;
    // Imagen leaves a filtered picture out (and may name the reason): a refusal.
    if (!p) {
      if (!Array.isArray(d?.predictions) || d.predictions.length === 0 || d.predictions.some((x: any) => x?.raiFilteredReason)) throw new AiCallError('BLOCKED');
      throw new AiCallError('BAD_RESPONSE', null, true, 'NO_IMAGE');
    }
    return decodeImage(p.bytesBase64Encoded);
  }
  const aspectRatio = req.shape === 'landscape' ? '3:2' : req.shape === 'portrait' ? '2:3' : null;
  const body = {
    contents: [{ role: 'user', parts: [{ text: wellFormed(req.prompt) }, ...req.references.map((i) => ({ inlineData: { mimeType: i.mimeType, data: i.bytes.toString('base64') } }))] }],
    generationConfig: { responseModalities: ['TEXT', 'IMAGE'], ...(aspectRatio ? { imageConfig: { aspectRatio } } : {}) },
  };
  const res = await aiRequest({
    url: `${req.target.baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    headers,
    body: JSON.stringify(body),
    policy: req.target.policy,
    signal: req.signal,
    image: true,
    totalTimeoutMs: req.timeoutMs,
  });
  if (res.status < 200 || res.status >= 300) throw await geminiFailure(res);
  const d = await readImageJson(res);
  if (d?.promptFeedback?.blockReason) throw new AiCallError('BLOCKED');
  const cand = d?.candidates?.[0];
  const parts: any[] = Array.isArray(cand?.content?.parts) ? cand.content.parts : [];
  const inline = parts.map((p) => p?.inlineData ?? p?.inline_data).find((x) => x && /^image\//u.test(String(x.mimeType ?? x.mime_type ?? '')));
  if (!inline) {
    if (GEMINI_BLOCKED.has(String(cand?.finishReason))) throw new AiCallError('BLOCKED');
    throw new AiCallError('BAD_RESPONSE', null, true, 'NO_IMAGE');
  }
  const u = d?.usageMetadata;
  return decodeImage(inline.data, { input: u?.promptTokenCount, output: (Number(u?.candidatesTokenCount) || 0) + (Number(u?.thoughtsTokenCount) || 0) || null });
};
