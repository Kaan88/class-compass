/**
 * "Test connection" (S19a, D-179): two tiny requests to one model, with no school data in them. The
 * first asks for one word (does text come back?), the second offers one tool and asks the model to
 * call it (will the assistant's tools work?). The answer is a yes/no per part and, on failure, the
 * failure code and HTTP status only: never the provider's message, which can echo part of a key.
 *
 * The output cap is generous (`TEST_MAX_TOKENS`): reasoning models (OpenAI's o-series and gpt-5,
 * Gemini 2.5 and later) spend hidden thinking tokens from the same cap before they write anything, and
 * a small cap made a working model look broken. The prompts keep the visible answer to a word, so the
 * cap costs nothing unless the model thinks. A reply cut off by the cap before anything visible came is
 * reported as `OUT_OF_TOKENS`, not as "text / tools do not work".
 *
 * Each test request has a short total limit (`TEST_TIMEOUT_MS`), not the chat's ten minutes: a server
 * that accepts the connection but never answers ends the test with `TIMEOUT` instead of keeping the
 * page waiting (review of the 2026-11-12 audit fixes).
 *
 * S60 (D-344): once text works, a third tiny request (in parallel with the tool request, so the test
 * stays under a proxy's 100 s) shows the model a generated red square and asks for its colour: the
 * `vision` mark. "Test pictures" (`testPictures`, school connections that make pictures only) asks for
 * a plain red circle on white, then for the same circle in blue from that picture as a reference: the
 * `image` and `imageReference` marks. Both pictures count against the picture budgets; neither holds
 * school data.
 */
import sharp from 'sharp';
import type { z } from 'zod';
import { AI_TEST_TOOL, AI_TEST_WORD, type AiFailure } from '../../../shared/aiConnections.ts';
import type { AiPictureTestResult, AiTestResult } from '../../../shared/contracts/aiConnections.ts';
import { tx } from '../../db/client.ts';
import { requireUser, type RequestContext } from '../../lib/context.ts';
import { AppError, invalid } from '../../lib/errors.ts';
import type { ChatEvent, GeneratedImage, ImageInput, StopReason, ToolDefinition } from './adapters/types.ts';
import { AiCallError, type AiErrorDetail } from './http.ts';
import { generateImage, makesPictures, streamChat, type ConnectionRow } from './provider.ts';
import { assertTeachersAllowed, connectionSettings, mayHaveCharged, recordImageTest, recordTest, recordTokens, refundPictures, reservePicturesOn, statusOf } from './service.ts';

/** The output cap of each test request: room for a reasoning model's hidden thinking (see above). */
export const TEST_MAX_TOKENS = 4096;
/** The total limit of each of the two test requests (both together stay under a proxy's 100 s). */
export const TEST_TIMEOUT_MS = 45_000;

export const TEST_TOOL: ToolDefinition = {
  name: AI_TEST_TOOL,
  description: `Confirms that tool calls work. Call it once with the word "${AI_TEST_WORD}".`,
  inputSchema: { type: 'object', properties: { word: { type: 'string', description: 'The word to send back.' } }, required: ['word'] },
};
const SYSTEM = 'This is an automatic connection test from a school app. Follow the instruction exactly and keep the answer very short.';

/**
 * Reads one test reply. The provider's latest usage is recorded on every path, also when the reply
 * fails after it arrived (a failed request still counts what the provider reported).
 */
async function collect(gen: AsyncGenerator<ChatEvent>, record: (usage: { inputTokens: number; outputTokens: number }) => void) {
  let text = '';
  const calls: Array<{ name: string; arguments: Record<string, unknown> }> = [];
  let usage: { inputTokens: number; outputTokens: number } | null = null;
  let stop: StopReason = 'other';
  try {
    for await (const ev of gen) {
      if (ev.type === 'text') text += ev.text;
      else if (ev.type === 'toolCall') calls.push(ev.call);
      else if (ev.type === 'usage') usage = { inputTokens: ev.inputTokens, outputTokens: ev.outputTokens };
      else if (ev.type === 'done') stop = ev.stop;
    }
  } finally {
    if (usage) record(usage);
  }
  return { text, calls, stop };
}

/** The vision probe's question and the words that count as the right answer (the square is red). */
const VISION_QUESTION = 'What colour is the square in this picture? Answer with one word.';
const VISION_ANSWER = /\b(red|crimson|scarlet)\b|kırmızı/iu;

let testSquare: Promise<ImageInput> | null = null;
/** A 64 × 64 red square, made once (a picture with no school data in it). */
export const redSquare = (): Promise<ImageInput> =>
  (testSquare ??= sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 214, g: 24, b: 24 } } })
    .png()
    .toBuffer()
    .then((bytes) => ({ mimeType: 'image/png' as const, bytes })));

/** Asks the model the colour of the red square; true when it says red. Any failure is false (a model without picture input refuses the request). */
async function probeVision(ctx: RequestContext, row: ConnectionRow, model: string, timeoutMs: number, record: (usage: { inputTokens: number; outputTokens: number }) => void): Promise<boolean> {
  try {
    const r = await collect(streamChat(ctx, { connection: row, model, system: SYSTEM, messages: [{ role: 'user', content: VISION_QUESTION, images: [await redSquare()] }], tools: [], maxTokens: TEST_MAX_TOKENS, timeoutMs }), record);
    return VISION_ANSWER.test(r.text);
  } catch {
    return false;
  }
}

export async function testConnection(ctx: RequestContext, row: ConnectionRow, model: string): Promise<z.infer<typeof AiTestResult>> {
  const user = requireUser(ctx);
  // A teacher's own connection is tested only while the administrator allows own connections.
  if (row.ownerUserId !== null) assertTeachersAllowed(ctx.db);
  if (!row.modelsJson.some((m) => m.name === model)) throw invalid('Not one of the connection’s models', { reason: 'AI_MODEL_NOT_ALLOWED' });
  const started = performance.now();
  const status = statusOf(ctx, row);
  const done = (r: Omit<z.infer<typeof AiTestResult>, 'ms' | 'vision'> & { vision?: boolean }) => ({ ...r, vision: r.vision ?? false, ms: Math.round(performance.now() - started) });
  if (status === 'notAvailable') return done({ ok: false, text: false, tools: false, failure: 'NOT_AVAILABLE', httpStatus: null });
  if (status === 'needsKey') return done({ ok: false, text: false, tools: false, failure: 'NEEDS_KEY', httpStatus: null });
  // A paused connection (perhaps a key suspected to have leaked) and a used-up budget send nothing,
  // like a chat message (`connectionForUse`); security review of D-179.
  if (status === 'paused') return done({ ok: false, text: false, tools: false, failure: 'PAUSED', httpStatus: null });
  if (status === 'overBudget') return done({ ok: false, text: false, tools: false, failure: 'OVER_BUDGET', httpStatus: null });
  let text = false;
  let tools = false;
  let failure: AiFailure | null = null;
  const timeoutMs = ctx.aiTestTimeoutMs ?? TEST_TIMEOUT_MS;
  const record = (usage: { inputTokens: number; outputTokens: number }) => recordTokens(ctx, row.id, user.id, usage);
  // The picture question runs beside the tool request, once text works (S60); it never fails the test.
  let vision: Promise<boolean> = Promise.resolve(false);
  try {
    const a = await collect(streamChat(ctx, { connection: row, model, system: SYSTEM, messages: [{ role: 'user', content: `Reply with the single word: ${AI_TEST_WORD}` }], tools: [], maxTokens: TEST_MAX_TOKENS, timeoutMs }), record);
    text = a.text.trim().length > 0;
    if (!text && a.stop === 'length') failure = 'OUT_OF_TOKENS';
    if (text) vision = probeVision(ctx, row, model, timeoutMs, record);
    const b = await collect(
      streamChat(ctx, { connection: row, model, system: SYSTEM, messages: [{ role: 'user', content: `Call the ${AI_TEST_TOOL} tool with the word "${AI_TEST_WORD}". Do not write anything else.` }], tools: [TEST_TOOL], maxTokens: TEST_MAX_TOKENS, timeoutMs }),
      record,
    );
    tools = b.calls.some((c) => c.name === AI_TEST_TOOL && typeof c.arguments.word === 'string');
    if (!tools && !b.calls.length && b.stop === 'length') failure ??= 'OUT_OF_TOKENS';
    const sees = await vision;
    recordTest(ctx.db, row, model, { text, tools, vision: sees }, ctx.now());
    return done({ ok: text && tools, text, tools, vision: sees, failure, httpStatus: null });
  } catch (e) {
    if (!(e instanceof AiCallError)) throw e;
    // When the text request worked, the failure is the tool request's (a server without tool support
    // often answers 400 to a request with `tools`): `text` stays true so the page can say so.
    const sees = await vision;
    recordTest(ctx.db, row, model, { text, tools: false, vision: sees }, ctx.now());
    return done({ ok: false, text, tools: false, vision: sees, failure: e.failure, httpStatus: e.httpStatus });
  }
}

// ---------------------------------------------------------------- "Test pictures" (S60, D-344)
/** The total limit of each of the two picture requests (both together stay under a proxy's 100 s). */
export const TEST_IMAGE_TIMEOUT_MS = 45_000;
/** The two prompts: shapes and colours only, nothing about the school. */
export const TEST_IMAGE_PROMPT = 'A single plain red circle in the centre of a plain white background. Flat colour, no shading, no text, nothing else.';
export const TEST_REFERENCE_PROMPT = 'Draw the same picture as the reference, but make the circle blue. Plain white background, flat colour, no text, nothing else.';

/** Non-personal facts of a failed picture test request, for the server log (D-229: codes only, never the prompt or the provider's text). */
export interface PictureTestFailure {
  step: 'image' | 'reference';
  failure: AiFailure;
  detail: AiErrorDetail | null;
  providerHint: string | null;
  httpStatus: number | null;
  connectionType: string;
  model: string;
  elapsedMs: number;
}

/** Checks that the bytes decode as a picture of a sensible size (a provider could send a broken file). */
async function decodes(img: GeneratedImage): Promise<boolean> {
  try {
    const m = await sharp(img.bytes).metadata();
    return (m.width ?? 0) >= 16 && (m.height ?? 0) >= 16;
  } catch {
    return false;
  }
}

/**
 * "Test pictures" for one model of a school connection that makes pictures (administrators only; a
 * teacher's own connection is never used for pictures, so it has no picture test). Each request is
 * counted against the picture budgets first (the month on this connection, the administrator's day);
 * a request that reached the provider stays counted unless the provider refused it with an HTTP status.
 */
export async function testPictures(ctx: RequestContext, row: ConnectionRow, model: string, log?: (f: PictureTestFailure) => void): Promise<z.infer<typeof AiPictureTestResult>> {
  const user = requireUser(ctx);
  if (row.ownerUserId !== null || !makesPictures(row.type)) throw invalid('This kind of connection makes no pictures', { reason: 'AI_PICTURES_NOT_FOR_TYPE' });
  if (!row.modelsJson.some((m) => m.name === model)) throw invalid('Not one of the connection’s models', { reason: 'AI_MODEL_NOT_ALLOWED' });
  const started = performance.now();
  const done = (r: Omit<z.infer<typeof AiPictureTestResult>, 'ms' | 'ok'>) => ({ ...r, ok: r.image, ms: Math.round(performance.now() - started) });
  const status = statusOf(ctx, row);
  if (status === 'notAvailable') return done({ image: false, imageReference: false, failure: 'NOT_AVAILABLE', httpStatus: null });
  if (status === 'needsKey') return done({ image: false, imageReference: false, failure: 'NEEDS_KEY', httpStatus: null });
  if (status === 'paused') return done({ image: false, imageReference: false, failure: 'PAUSED', httpStatus: null });
  if (status === 'overBudget') return done({ image: false, imageReference: false, failure: 'OVER_BUDGET', httpStatus: null });
  const timeoutMs = ctx.aiTestTimeoutMs ?? TEST_IMAGE_TIMEOUT_MS;
  /** Counts one picture, or says the picture budget is used up (nothing is sent then). */
  const reserve = (): boolean => {
    try {
      tx(ctx.db, () => reservePicturesOn(ctx, connectionSettings(ctx.db), row.id, user.id, 1));
      return true;
    } catch (e) {
      if (e instanceof AppError && e.code === 'RATE_LIMITED') return false;
      throw e;
    }
  };
  /** One picture request; the failure (if any) is logged as codes and its reservation given back when nothing was charged. */
  const attempt = async (step: PictureTestFailure['step'], prompt: string, references: ImageInput[]): Promise<GeneratedImage | AiCallError> => {
    const t0 = performance.now();
    try {
      const img = await generateImage(ctx, { connection: row, model, prompt, shape: 'square', quality: 'low', references, timeoutMs });
      if (img.inputTokens !== null || img.outputTokens !== null) recordTokens(ctx, row.id, user.id, { inputTokens: img.inputTokens ?? 0, outputTokens: img.outputTokens ?? 0 });
      if (await decodes(img)) return img;
      throw new AiCallError('BAD_RESPONSE', null, true, 'NOT_AN_IMAGE');
    } catch (e) {
      if (!(e instanceof AiCallError)) throw e;
      if (!mayHaveCharged(e)) refundPictures(ctx, row.id, user.id, 1);
      log?.({ step, failure: e.failure, detail: e.detail, providerHint: e.providerHint, httpStatus: e.httpStatus, connectionType: row.type, model, elapsedMs: Math.round(performance.now() - t0) });
      return e;
    }
  };
  if (!reserve()) return done({ image: false, imageReference: false, failure: 'OVER_BUDGET', httpStatus: null });
  const first = await attempt('image', TEST_IMAGE_PROMPT, []);
  if (first instanceof AiCallError) {
    recordImageTest(ctx.db, row, model, { image: false, imageReference: false }, ctx.now());
    return done({ image: false, imageReference: false, failure: first.failure, httpStatus: first.httpStatus });
  }
  // The second picture uses the first as its reference: no other picture is ever sent by the test.
  if (!reserve()) {
    recordImageTest(ctx.db, row, model, { image: true, imageReference: false }, ctx.now());
    return done({ image: true, imageReference: false, failure: 'OVER_BUDGET', httpStatus: null });
  }
  const second = await attempt('reference', TEST_REFERENCE_PROMPT, [{ mimeType: first.mimeType, bytes: first.bytes }]);
  const imageReference = !(second instanceof AiCallError);
  recordImageTest(ctx.db, row, model, { image: true, imageReference }, ctx.now());
  // A model that takes no reference pictures at all (Imagen) is not a failure of the connection: nothing was sent.
  const refFailure = second instanceof AiCallError && !(second.failure === 'NOT_AVAILABLE' && !second.sent) ? second : null;
  return done({ image: true, imageReference, failure: refFailure?.failure ?? null, httpStatus: refFailure?.httpStatus ?? null });
}
