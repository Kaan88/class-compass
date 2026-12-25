/**
 * The provider-neutral chat format (S19a, D-179) that the assistant's agent loop (S19b) speaks. Each
 * adapter translates it to one wire format (Anthropic Messages, OpenAI Chat Completions, Gemini
 * generateContent) and translates the streamed reply back into `ChatEvent`s. Tools are described once,
 * from the existing MCP tool definitions (`tools.ts`), and translated per adapter (Anthropic tools,
 * OpenAI function calling, Gemini function declarations).
 */
import crypto from 'node:crypto';
import type { AiEffort } from '../../../../shared/aiConnections.ts';
import type { NetPolicy } from '../urlSafety.ts';

/** A tool the model may call: the MCP tool's name, description and input JSON Schema. */
export interface ToolDefinition {
  name: string;
  description: string;
  /** A JSON Schema object (`type: 'object'`). */
  inputSchema: Record<string, unknown>;
}

export interface ToolCall {
  /**
   * The provider's id for the call. When the provider sends none (Gemini may not), the adapter makes
   * one up that is unique across the conversation (`newCallId`) and sets `generatedId`, so it is used
   * only to pair the result with the call here and is never sent back to the provider.
   */
  id: string;
  generatedId?: true;
  name: string;
  arguments: Record<string, unknown>;
  /** The model sent arguments that were not a JSON object; `arguments` is then `{}`. */
  invalidArguments?: true;
  /** Opaque provider data that must travel back with the call (Gemini's thought signature). */
  signature?: string;
}

/** The picture formats sent to or accepted from a provider (S60). */
export type ImageMime = 'image/png' | 'image/webp' | 'image/jpeg';

/** A picture sent to a provider: its bytes and format (inline, never a URL). */
export interface ImageInput {
  mimeType: ImageMime;
  bytes: Buffer;
}

export type ChatMessage =
  | {
      role: 'user';
      content: string;
      /**
       * Pictures with the text (S60, D-344): only the connection test's own test picture uses this (the
       * `vision` mark). S62b decides what else may carry pictures (built-in and generated theme pictures,
       * never uploads); nothing stores them.
       */
      images?: ImageInput[];
    }
  | {
      role: 'assistant';
      content: string;
      toolCalls?: ToolCall[];
      /**
       * The model's hidden reasoning for this message, held in the agent's run memory only (never stored,
       * shown or logged; D-203). The OpenAI adapter sends it back (`reasoning_content`, or `reasoning` on OpenRouter) on a message
       * with tool calls when the target asks for it (`ProviderTarget.sendReasoning`).
       */
      reasoning?: string;
      /**
       * The whole reply as Anthropic sent it, thinking blocks and signatures included (D-358): run memory
       * only, like `reasoning`. The Anthropic adapter sends it back as it came; every other adapter ignores it.
       */
      thinkingTurn?: ThinkingTurn;
    }
  | { role: 'tool'; toolCallId: string; name: string; content: string; isError?: boolean };

/** The content blocks of one Anthropic reply with thinking in it, in the order they came (opaque to everyone but that adapter). */
export type ThinkingTurn = Array<Record<string, unknown>>;

export type StopReason = 'end' | 'toolUse' | 'length' | 'other';

/**
 * What a streamed reply yields: text as it arrives, the model's hidden reasoning as it arrives (never
 * shown; counted for the token estimate and, for some providers, sent back during the same run), each
 * complete tool call, the token usage as soon as the provider reports it (possibly several times, each
 * one the total so far: a consumer keeps the last one and records it once, so a reply cut short still
 * counts what it used), then `done` last.
 */
export type ChatEvent =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'toolCall'; call: ToolCall }
  /** The reply's blocks to send back with its tool results (Anthropic, only when a thinking level was asked for; D-358). */
  | { type: 'thinkingTurn'; blocks: ThinkingTurn }
  | { type: 'usage'; inputTokens: number; outputTokens: number }
  | { type: 'done'; stop: StopReason };

/** Where and how an adapter sends its request (resolved from a connection by `provider.ts`). */
export interface ProviderTarget {
  /** Without a trailing slash, e.g. `https://api.openai.com/v1`. */
  baseUrl: string;
  policy: NetPolicy;
  /** The key or access token; null for an OpenAI-compatible server without one. */
  secret: string | null;
  /** OpenAI's own API wants `max_completion_tokens`; compatible servers and OpenRouter take `max_tokens`. */
  maxTokensField?: 'max_tokens' | 'max_completion_tokens';
  /**
   * Send an assistant message's reasoning back in this field when it made tool calls (D-203):
   * `reasoning_content` for OpenAI-compatible servers (DeepSeek requires it in a tool loop),
   * `reasoning` for OpenRouter (its assistant-message field). Unset: never sent back.
   */
  sendReasoning?: ReasoningField;
  /** Where the OpenAI adapter puts a thinking level (D-358): `reasoning_effort`, or OpenRouter's `reasoning: {effort}`. Unset: never sent. */
  effortField?: 'reasoning_effort' | 'reasoning';
}

/** The assistant-message field a provider takes its own reasoning back in (D-203). */
export type ReasoningField = 'reasoning_content' | 'reasoning';

/** A chosen thinking level and how this model takes it (`AiModelJson.effortForm`). */
export interface EffortRequest {
  level: AiEffort;
  form: 'adaptive' | 'budget' | null;
}

export interface StreamRequest {
  target: ProviderTarget;
  model: string;
  system: string;
  messages: ChatMessage[];
  tools: ToolDefinition[];
  maxTokens: number;
  /** How hard the model should think; left out, the request is what it was before D-358, byte for byte. */
  effort?: EffortRequest | undefined;
  signal?: AbortSignal | undefined;
  /** The total limit of the request (default `AI_TOTAL_TIMEOUT_MS`); the Test button sets a short one. */
  timeoutMs?: number | undefined;
}

export type Adapter = (req: StreamRequest) => AsyncGenerator<ChatEvent>;

/** Parses tool arguments sent as a JSON string (OpenAI) or an object (Anthropic, Gemini). */
export function parseArguments(raw: unknown): { args: Record<string, unknown>; invalid: boolean } {
  let v = raw;
  if (typeof raw === 'string') {
    if (raw.trim() === '') return { args: {}, invalid: false };
    try {
      v = JSON.parse(raw);
    } catch {
      return { args: {}, invalid: true };
    }
  }
  if (v === undefined || v === null) return { args: {}, invalid: false };
  if (typeof v !== 'object' || Array.isArray(v)) return { args: {}, invalid: true };
  return { args: v as Record<string, unknown>, invalid: false };
}

/** The longest tool call id OpenAI accepts (a chat may move to an OpenAI connection). */
export const MAX_CALL_ID_LENGTH = 40;

/** A tool call id for a provider that sent none: unique across turns, so an agent loop can key on it; at most 40 characters. */
export const newCallId = () => `cc_call_${crypto.randomUUID().replace(/-/gu, '')}`;

/** A tool call; `id` null means the provider sent none (a unique one is made and marked `generatedId`). */
export const toolCall = (id: string | null, name: string, raw: unknown, signature?: string): ToolCall => {
  const { args, invalid } = parseArguments(raw);
  return {
    id: id ?? newCallId(),
    ...(id === null ? { generatedId: true as const } : {}),
    name,
    arguments: args,
    ...(invalid ? { invalidArguments: true as const } : {}),
    ...(signature ? { signature } : {}),
  };
};

// ---------------------------------------------------------------- pictures (S60, D-344)
/**
 * The shape of a generated picture. Providers offer a few fixed sizes (OpenAI 1024², 1536 × 1024,
 * 1024 × 1536; Gemini aspect ratios), so a caller asks for a shape and crops to its slot afterwards (S61).
 */
export type ImageShape = 'square' | 'landscape' | 'portrait';

/**
 * What a picture adapter gets: a prompt and reference pictures, nothing else (merged design 3.3: chat
 * history, attachments and tool results cannot reach it). The server writes the prompt (S61).
 */
export interface ImageRequest {
  target: ProviderTarget;
  model: string;
  prompt: string;
  shape: ImageShape;
  /** `transparent` is asked for where the model supports it (OpenAI's GPT image models); elsewhere S61 keys the background out. */
  background: 'opaque' | 'transparent';
  /** OpenAI's GPT image models only: `low` for tests and drafts. Other models ignore it. */
  quality?: 'low' | 'medium' | 'high' | undefined;
  /** Reference pictures (pictures made in the same build or built-in pictures; never an upload, S61). */
  references: ImageInput[];
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
}

/** A generated picture: its bytes (checked to be a PNG, WebP or JPEG) and the tokens the provider reported, if any. */
export interface GeneratedImage {
  bytes: Buffer;
  mimeType: ImageMime;
  inputTokens: number | null;
  outputTokens: number | null;
}

export type ImageAdapter = (req: ImageRequest) => Promise<GeneratedImage>;

/** The format of picture bytes by their first bytes, or null when they are not a PNG, WebP or JPEG. */
export function imageMimeOf(b: Buffer): ImageMime | null {
  if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return 'image/png';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return null;
}
