/**
 * From a stored connection to a request (S19a, D-179): the secret is opened only here, just before a
 * request, and never leaves the process; the address and its network policy come from the type (the
 * providers' fixed https APIs, public addresses only) or from the administrator's base URL (local
 * addresses only when ticked). `streamChat` is the entry point for the assistant's agent loop (S19b);
 * `generateImage` (S60, D-344) the one for theme pictures, called only after `reservePictures`.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { EFFORTS_OF_TYPE, PICTURE_TYPES, WIRE_FORMAT, type AiConnectionType, type AiEffort } from '../../../shared/aiConnections.ts';
import { chatgptAvailable } from '../../config.ts';
import { aiConnections } from '../../db/schema.ts';
import type { AppDeps } from '../../lib/context.ts';
import { openSecret, sealSecret } from '../../lib/crypto.ts';
import { anthropicAdapter } from './adapters/anthropic.ts';
import { geminiAdapter } from './adapters/gemini.ts';
import { geminiImageAdapter, openAiImageAdapter, openRouterImageAdapter } from './adapters/images.ts';
import { openAiAdapter } from './adapters/openai.ts';
import { imageMimeOf, type Adapter, type ChatEvent, type ChatMessage, type EffortRequest, type GeneratedImage, type ImageAdapter, type ImageInput, type ImageRequest, type ProviderTarget, type ReasoningField, type ToolDefinition } from './adapters/types.ts';
import { AI_IMAGE_TIMEOUT_MS, AiCallError, aiRequest, readJson } from './http.ts';
import { checkBaseUrl, type NetPolicy } from './urlSafety.ts';

export type ConnectionRow = typeof aiConnections.$inferSelect;

/** The HKDF purpose of connection secrets; the row id is the AAD (a secret copied to another row does not open). */
export const SECRET_PURPOSE = 'ai-connection-secret';
export const sealConnectionSecret = (deps: Pick<AppDeps, 'config'>, id: string, secret: string) => sealSecret(deps.config.SECRET_PEPPER, SECRET_PURPOSE, id, secret);
export const openConnectionSecret = (deps: Pick<AppDeps, 'config'>, row: Pick<ConnectionRow, 'id' | 'secretCipher'>) => openSecret(deps.config.SECRET_PEPPER, SECRET_PURPOSE, row.id, row.secretCipher);

/** The providers' own APIs (used when tests do not inject a local fake). */
export const PROVIDER_BASE: Record<'anthropic' | 'openai' | 'gemini' | 'openrouter', string> = {
  anthropic: 'https://api.anthropic.com',
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com',
  openrouter: 'https://openrouter.ai/api/v1',
};

const ADAPTERS: Record<(typeof WIRE_FORMAT)[AiConnectionType], Adapter> = { anthropic: anthropicAdapter, openai: openAiAdapter, gemini: geminiAdapter };

/** A fixed address, or the test's local fake for it (which may be on loopback). */
export function fixedAddress(deps: Pick<AppDeps, 'aiProviderUrls'>, key: keyof NonNullable<AppDeps['aiProviderUrls']>, fallback: string): { url: string; policy: NetPolicy } {
  const override = deps.aiProviderUrls?.[key];
  return override ? { url: override.replace(/\/+$/u, ''), policy: 'local' } : { url: fallback.replace(/\/+$/u, ''), policy: 'public' };
}

/** "Sign in with ChatGPT" keeps its tokens as one sealed JSON value. */
interface ChatgptTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number | null;
}

const parseTokens = (raw: string | null): ChatgptTokens | null => {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as ChatgptTokens;
    return typeof v.accessToken === 'string' ? v : null;
  } catch {
    return null;
  }
};

/** Exchanges an authorization code or a refresh token at the ChatGPT token address (form body, public client with PKCE). */
export async function chatgptTokenRequest(deps: AppDeps, params: Record<string, string>): Promise<ChatgptTokens> {
  const token = fixedAddress(deps, 'chatgptToken', deps.config.AI_CHATGPT_TOKEN_URL ?? '');
  const res = await aiRequest({
    url: token.url,
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ client_id: deps.config.AI_CHATGPT_CLIENT_ID, ...params }).toString(),
    policy: token.policy,
  });
  const d = (await readJson(res)) as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
  if (typeof d?.access_token !== 'string' || !d.access_token) throw new AiCallError('BAD_RESPONSE', null, true, 'BAD_TOKEN_REPLY');
  return {
    accessToken: d.access_token,
    refreshToken: typeof d.refresh_token === 'string' ? d.refresh_token : null,
    expiresAt: typeof d.expires_in === 'number' ? deps.now() + d.expires_in * 1000 : null,
  };
}

export const sealChatgptTokens = (deps: AppDeps, id: string, t: ChatgptTokens) => sealConnectionSecret(deps, id, JSON.stringify(t));

/** A concurrent refresh or a new sign-in may have replaced the token while we waited for the provider. */
function renewedChatgptAccessToken(deps: AppDeps, row: ConnectionRow): string | null {
  const stored = deps.db.select().from(aiConnections).where(eq(aiConnections.id, row.id)).get();
  if (!stored || stored.deletedAt !== null) throw new AiCallError('NEEDS_KEY');
  if (stored.secretCipher === row.secretCipher) return null;
  const tokens = parseTokens(openConnectionSecret(deps, stored));
  return tokens?.accessToken && (tokens.expiresAt === null || tokens.expiresAt > deps.now()) ? tokens.accessToken : null;
}

// Only one provider refresh per connection in this process. A rotating refresh token is single-use.
const chatgptRefreshes = new WeakMap<AppDeps['db'], Map<string, Promise<string>>>();

/** The ChatGPT access token, refreshed (and stored again) when it is about to expire. */
async function chatgptAccessToken(deps: AppDeps, row: ConnectionRow): Promise<string> {
  const tokens = parseTokens(openConnectionSecret(deps, row));
  if (!tokens) throw new AiCallError('NEEDS_KEY');
  if (tokens.expiresAt === null || tokens.expiresAt - deps.now() > 60_000) return tokens.accessToken;
  const renewed = renewedChatgptAccessToken(deps, row);
  if (renewed) return renewed;

  let pending = chatgptRefreshes.get(deps.db);
  if (!pending) chatgptRefreshes.set(deps.db, pending = new Map());
  const existing = pending.get(row.id);
  if (existing) return existing;
  if (!tokens.refreshToken) throw new AiCallError('KEY_REJECTED');
  const refresh = refreshChatgptToken(deps, row, tokens.refreshToken);
  pending.set(row.id, refresh);
  try {
    return await refresh;
  } finally {
    pending.delete(row.id);
  }
}

async function refreshChatgptToken(deps: AppDeps, row: ConnectionRow, refreshToken: string): Promise<string> {
  let fresh: ChatgptTokens;
  try {
    fresh = await chatgptTokenRequest(deps, { grant_type: 'refresh_token', refresh_token: refreshToken });
  } catch (e) {
    if (!(e instanceof AiCallError)) throw e;
    // A new sign-in may have supplied a usable token while the refresh was in flight.
    const renewed = renewedChatgptAccessToken(deps, row);
    if (renewed) return renewed;
    throw e;
  }
  const next = { ...fresh, refreshToken: fresh.refreshToken ?? refreshToken };
  // Never write over a newer sign-in or back to a deleted row. Refresh is not a configuration edit.
  const written = deps.db
    .update(aiConnections)
    .set({ secretCipher: sealChatgptTokens(deps, row.id, next) })
    .where(and(eq(aiConnections.id, row.id), isNull(aiConnections.deletedAt), eq(aiConnections.secretCipher, row.secretCipher!)))
    .returning({ id: aiConnections.id })
    .get();
  if (written) return next.accessToken;
  const renewed = renewedChatgptAccessToken(deps, row);
  if (!renewed) throw new AiCallError('NEEDS_KEY');
  return renewed;
}

/**
 * The field in which a connection type's assistant messages with tool calls carry their reasoning back
 * during one run's tool loop (D-203), or null: DeepSeek and similar servers behind an OpenAI-compatible
 * address require `reasoning_content`; OpenRouter takes it as `reasoning` (the field it streams it in).
 * Never OpenAI's own API or ChatGPT (which keep reasoning on their side), never Anthropic or Gemini
 * (other formats).
 */
export const reasoningFieldOf = (type: AiConnectionType): ReasoningField | null => (type === 'openaiCompatible' ? 'reasoning_content' : type === 'openrouter' ? 'reasoning' : null);
/** Whether a connection type sends reasoning back at all (`reasoningFieldOf`). */
export const sendsReasoningBack = (type: AiConnectionType) => reasoningFieldOf(type) !== null;

/**
 * The thinking level a chat request of this model carries (D-358): the one its manager chose, in the form
 * the model takes; undefined for the provider's default. `refused`: a test or an earlier chat saw the model refuse
 * that chosen level, so it is not sent, and the chat says so once.
 */
export function effortOf(row: ConnectionRow, model: string): { effort: EffortRequest | undefined; refused: AiEffort | null } {
  const m = row.modelsJson.find((x) => x.name === model);
  if (!m?.effort || !EFFORTS_OF_TYPE[row.type].includes(m.effort)) return { effort: undefined, refused: null };
  if (m.efforts?.refused.includes(m.effort)) return { effort: undefined, refused: m.effort };
  return { effort: { level: m.effort, form: m.effortForm ?? null }, refused: null };
}

/** Where a connection's requests go, with what secret. Throws `AiCallError` (NEEDS_KEY, NOT_AVAILABLE, URL_NOT_ALLOWED). */
export async function targetOf(deps: AppDeps, row: ConnectionRow): Promise<ProviderTarget> {
  switch (row.type) {
    case 'anthropic':
    case 'openai':
    case 'gemini':
    case 'openrouter': {
      const secret = openConnectionSecret(deps, row);
      if (!secret) throw new AiCallError('NEEDS_KEY');
      const a = fixedAddress(deps, row.type, PROVIDER_BASE[row.type]);
      const field = reasoningFieldOf(row.type);
      return { baseUrl: a.url, policy: a.policy, secret, maxTokensField: row.type === 'openai' ? 'max_completion_tokens' : 'max_tokens', ...(field ? { sendReasoning: field } : {}), ...(row.type === 'openai' ? { effortField: 'reasoning_effort' as const } : row.type === 'openrouter' ? { effortField: 'reasoning' as const } : {}) };
    }
    case 'openaiCompatible': {
      // Checked again on every use, in case the rules changed since it was saved.
      const checked = checkBaseUrl(row.baseUrl ?? '', row.localNetwork);
      if (!checked.ok) throw new AiCallError('URL_NOT_ALLOWED');
      return { baseUrl: checked.url, policy: row.localNetwork ? 'local' : 'public', secret: openConnectionSecret(deps, row), maxTokensField: 'max_tokens', sendReasoning: 'reasoning_content', effortField: 'reasoning_effort' };
    }
    case 'chatgpt': {
      if (!chatgptAvailable(deps.config)) throw new AiCallError('NOT_AVAILABLE');
      const a = fixedAddress(deps, 'chatgpt', deps.config.AI_CHATGPT_API_BASE ?? '');
      return { baseUrl: a.url, policy: a.policy, secret: await chatgptAccessToken(deps, row), maxTokensField: 'max_completion_tokens' };
    }
  }
}

/**
 * The output cap when the caller gives none. Reasoning models count their hidden thinking against it
 * (OpenAI's o-series and gpt-5, Gemini 2.5 and later), so it is well above a short answer; it stays at
 * 4096 because some older models refuse a larger cap.
 */
export const DEFAULT_MAX_TOKENS = 4096;
export const smallerChatOutputLimit = (limit: number) => Math.max(DEFAULT_MAX_TOKENS, Math.floor(limit / 2));

export interface ChatRequest {
  connection: ConnectionRow;
  model: string;
  system: string;
  messages: ChatMessage[];
  tools: ToolDefinition[];
  maxTokens?: number;
  /** A thinking level (D-358). Only the assistant chat's answers and the test's own level questions set it. */
  effort?: EffortRequest | undefined;
  signal?: AbortSignal;
  /** The total limit of the request (default `AI_TOTAL_TIMEOUT_MS`): the Test button keeps it short. */
  timeoutMs?: number;
  /** Recheck connection tests or in-memory Assistant pictures after target resolution, before serialising. */
  beforeSend?: () => void;
}

/**
 * Streams one model reply through the connection's adapter (S19b's agent loop calls this after
 * `beginAssistantMessage` and records the `usage` event with `recordTokens`). Errors are `AiCallError`s.
 */
export async function* streamChat(deps: AppDeps, req: ChatRequest): AsyncGenerator<ChatEvent> {
  let target: ProviderTarget;
  try {
    target = await targetOf(deps, req.connection);
  } catch (e) {
    // No chat request was made (no key, an address refused, a token refresh that failed).
    throw e instanceof AiCallError ? new AiCallError(e.failure, e.httpStatus, false, e.detail) : e;
  }
  req.beforeSend?.();
  yield* ADAPTERS[WIRE_FORMAT[req.connection.type]]({ target, model: req.model, system: req.system, messages: req.messages, tools: req.tools, maxTokens: req.maxTokens ?? DEFAULT_MAX_TOKENS, effort: req.effort, signal: req.signal, timeoutMs: req.timeoutMs });
}

// ---------------------------------------------------------------- pictures (S60, D-344)
/** The picture adapter of each type that makes pictures (`PICTURE_TYPES`); Anthropic and ChatGPT have none. */
const IMAGE_ADAPTERS: Partial<Record<AiConnectionType, ImageAdapter>> = {
  openai: openAiImageAdapter,
  openaiCompatible: openAiImageAdapter,
  openrouter: openRouterImageAdapter,
  gemini: geminiImageAdapter,
};

/** Whether a connection type can make pictures. */
export const makesPictures = (type: AiConnectionType) => PICTURE_TYPES.includes(type) && IMAGE_ADAPTERS[type] !== undefined;

/** At most this many reference pictures go with one request, each at most this many bytes. */
export const AI_IMAGE_REFERENCES_MAX = 4;
export const AI_IMAGE_REFERENCE_MAX_BYTES = 4 * 1024 * 1024;

export interface PictureRequest {
  connection: ConnectionRow;
  model: string;
  prompt: string;
  shape?: ImageRequest['shape'];
  background?: ImageRequest['background'];
  quality?: ImageRequest['quality'];
  references?: ImageInput[];
  signal?: AbortSignal;
  /** The total limit of the request (default `AI_IMAGE_TIMEOUT_MS`): the picture test keeps it short. */
  timeoutMs?: number;
  beforeSend?: () => void;
}

/**
 * Makes one picture through the connection's picture adapter. The caller has already reserved it
 * (`reservePictures`, or the picture test's own reservation) and settles it afterwards
 * (`refundPictures` when `mayHaveCharged` is false). Errors are `AiCallError`s; one that failed before
 * any request was made has `sent: false`. Reference pictures are bytes the caller holds (S61: pictures
 * of the same build or built-in pictures, never an upload); they are checked to be pictures here.
 */
export async function generateImage(deps: AppDeps, req: PictureRequest): Promise<GeneratedImage> {
  const adapter = IMAGE_ADAPTERS[req.connection.type];
  if (!adapter || !PICTURE_TYPES.includes(req.connection.type)) throw new AiCallError('NOT_AVAILABLE', null, false);
  const references = req.references ?? [];
  if (references.length > AI_IMAGE_REFERENCES_MAX || references.some((r) => r.bytes.length > AI_IMAGE_REFERENCE_MAX_BYTES || imageMimeOf(r.bytes) !== r.mimeType)) throw new AiCallError('BAD_RESPONSE', null, false, 'NOT_AN_IMAGE');
  let target: ProviderTarget;
  try {
    target = await targetOf(deps, req.connection);
  } catch (e) {
    // No picture request was made (no key, an address refused, a token refresh that failed).
    throw e instanceof AiCallError ? new AiCallError(e.failure, e.httpStatus, false, e.detail) : e;
  }
  req.beforeSend?.();
  return adapter({
    target,
    model: req.model,
    prompt: req.prompt,
    shape: req.shape ?? 'square',
    background: req.background ?? 'opaque',
    quality: req.quality,
    references,
    signal: req.signal,
    timeoutMs: req.timeoutMs ?? AI_IMAGE_TIMEOUT_MS,
  });
}
