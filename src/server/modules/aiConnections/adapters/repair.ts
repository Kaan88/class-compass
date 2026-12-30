/**
 * What the three adapters share for a request a provider may refuse (production incident 2026-11-25,
 * Anthropic HTTP 400 after a tool round; S41 applies it to OpenAI-style and Gemini too):
 * strings made well-formed before they are sent, and a refused request's error read for the server
 * log as codes only (never the provider's sentence).
 */
import crypto from 'node:crypto';
import { AI_EFFORTS, type AiEffort } from '../../../../shared/aiConnections.ts';
import { AiCallError, readText, statusError, type AiHttpResponse } from '../http.ts';

/** Half of a surrogate pair on its own (text cut in the middle of an emoji): a provider can refuse the whole request. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
export const wellFormed = (s: string) => s.replace(LONE_SURROGATE, '�');
/** The same for every string (and key) inside a tool call's arguments (a theme package the model wrote can hold emoji). */
export const wellFormedDeep = (v: unknown): unknown =>
  typeof v === 'string' ? wellFormed(v) : Array.isArray(v) ? v.map(wellFormedDeep) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [wellFormed(k), wellFormedDeep(x)])) : v;

/**
 * A provider's own call id (opaque to us) as it goes back in a request: kept when `valid` accepts it, otherwise
 * a hash of it, so the call and its result (which pass through here with the same id) still match and a
 * lone surrogate or a character the provider's format refuses cannot break the next round.
 */
export const repairedCallId = (id: string, valid: (id: string) => boolean): string =>
  valid(id) ? id : `cc_${crypto.createHash('sha256').update(id, 'utf16le').digest('hex').slice(0, 24)}`;

/**
 * A tool's name as it goes back in a request (FR2). A name of ours always passes. A name the model made up
 * (`multi_tool_use.parallel`, one with a space, none at all) is stored with its refused call and goes back
 * in every later request of the chat, where each provider checks it against its own pattern and refuses the
 * whole request: so it is rewritten to the pattern all three accept (a letter or underscore first, then
 * letters, digits, `_` and `-`, 64 at most). The same for a call and for its result.
 */
const TOOL_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/u;
export const repairedToolName = (name: string): string => {
  if (TOOL_NAME.test(name)) return name;
  const plain = name.replace(/[^A-Za-z0-9_-]/gu, '_');
  return (/^[A-Za-z_]/u.test(plain) ? plain : `_${plain}`).slice(0, 64);
};

/** The kinds of refused request told apart in the server log. */
const REFUSAL_KINDS: Array<[RegExp, string]> = [
  [/prompt is too long|exceed.*context|context.{0,20}(?:length|window)|maximum context|too many tokens|token limit|payload size|request (?:size|body).{0,30}(?:exceed|too large)/iu, 'PROMPT_TOO_LONG'],
  [/non-whitespace|must be non-empty|cannot be empty|must have a text parameter|must not be empty|empty (?:text|content|string)|oneof field .data./iu, 'BLANK_TEXT'],
  [/max_tokens|max_completion_tokens|maxOutputTokens/iu, 'MAX_TOKENS'],
  [/function call turn|function response turn|tool_use|tool_result|tool_call_id|tool_calls|tool messages?|function_call|functionCall|functionResponse|thought_?signature/iu, 'TOOL_PAIRING'],
  [/surrogate|unicode|utf-?8|invalid escape|invalid .{0,20}character/iu, 'BAD_UNICODE'],
  [/credit balance|billing|quota/iu, 'BILLING'],
  [/input_schema|json schema|function.{0,30}(?:parameters|schema)|(?:tool|function).{0,30}schema|invalid schema/iu, 'TOOL_SCHEMA'],
  [/roles must alternate|first message|must be a user turn|turn order|interleav\w*|alternat\w* (?:roles|turns)/iu, 'TURN_ORDER'],
  [/content (?:management |safety )?polic(?:y|ies)|usage polic(?:y|ies)|content.?filter|flagged (?:as|by|for)/iu, 'CONTENT_POLICY'],
  [/reasoning_content|reasoning[_.]effort|output_config|thinking[ _]?(?:block|is not|mode|budget|level)|(?:extended|adaptive) thinking|support thinking|(?:think|reasoning) value/iu, 'REASONING'],
];

/** The error types and codes the three providers document for a refused request: anything else is logged as `unknown` / dropped (a code is never free text). */
const KNOWN_TYPES = new Set(['invalid_request_error', 'request_too_large', 'unprocessable_entity', 'bad_request', 'INVALID_ARGUMENT', 'FAILED_PRECONDITION', 'OUT_OF_RANGE', 'invalid_request', 'error', 'image_generation_user_error']);
const KNOWN_CODES = new Set([
  'context_length_exceeded', 'string_above_max_length', 'array_above_max_length', 'invalid_value', 'invalid_type', 'invalid_prompt',
  'missing_required_parameter', 'unsupported_value', 'unsupported_parameter', 'integer_below_min_value', 'integer_above_max_value',
  'empty_array', 'invalid_request_error', 'invalid_function_parameters', 'tool_use_failed', 'rate_limit_exceeded', 'insufficient_quota',
  // Picture requests (S60): a safety refusal (OpenRouter's moderation: `moderation_flagged`) and an unsupported size or format.
  'moderation_blocked', 'moderation_flagged', 'content_policy_violation', 'invalid_size', 'invalid_image', 'invalid_image_format',
  'model_not_found', 'billing_hard_limit_reached', 'invalid_api_key',
]);
const typeOf = (v: unknown): string | null => (typeof v === 'string' && KNOWN_TYPES.has(v) ? v : null);
const codeOf = (v: unknown): string | null => {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 100 && v <= 599 ? String(v) : null;
  return typeof v === 'string' && (KNOWN_CODES.has(v) || /^[1-5][0-9]{2}$/u.test(v)) ? v : null;
};

/**
 * The names of the request's own fields (Anthropic, OpenAI-style, Gemini) a field path may hold. A path is
 * only ever rebuilt from these words and indexes, so it can name where the refusal is and never hold
 * something a model or person wrote (an argument's name, a response key, a quoted value).
 */
const FIELD_NAMES = new Set([
  'messages', 'contents', 'tools', 'system', 'system_instruction', 'systemInstruction', 'model', 'max_tokens', 'max_completion_tokens', 'maxOutputTokens',
  'tool_choice', 'tool_config', 'toolConfig', 'generationConfig', 'generation_config', 'temperature', 'stream', 'stream_options', 'thinking',
  'content', 'text', 'type', 'id', 'name', 'role', 'parts', 'function', 'function_call', 'function_response', 'functionCall', 'functionResponse',
  'tool_calls', 'tool_call_id', 'tool_use_id', 'tool_use', 'tool_result', 'input_schema', 'parameters', 'function_declarations', 'functionDeclarations',
  'source', 'data', 'reasoning_content', 'thought_signature', 'thoughtSignature', 'inline_data', 'inlineData',
  'reasoning', 'reasoning_effort', 'effort', 'output_config', 'thinking_config', 'thinkingConfig', 'thinking_level', 'thinkingLevel', 'thinking_budget', 'thinkingBudget',
  'args', 'arguments', 'response', 'input', 'properties', 'required', 'items', 'schema', 'background',
]);
/** After one of these the path can hold what the model or a person wrote (an argument's name, a response key, a schema property name): the path ends there. */
const DATA_SEGMENTS = new Set(['args', 'arguments', 'response', 'input', 'properties']);
/** `messages.3.content`, `messages[3].content`, `messages.[3].content`, `contents[2].parts[0]`. */
const PATH_SHAPE = /^[A-Za-z_][A-Za-z0-9_]{0,40}(?:(?:\.?\[|\.)[A-Za-z0-9_]{1,40}\]?){0,10}$/u;
const pathOf = (v: unknown): string | null => {
  if (typeof v !== 'string' || !PATH_SHAPE.test(v)) return null;
  let out = '';
  let afterData = false;
  for (const seg of v.split(/(?=[.[])/u)) {
    const name = seg.replace(/^\.?\[?|\]$/gu, '');
    if (name === '') {
      out += seg; // the lone dot before a bracket (`messages.[3]`)
      continue;
    }
    const isIndex = /^[0-9]{1,4}$/u.test(name);
    if (afterData || (out === '' ? !FIELD_NAMES.has(name) : !isIndex && !FIELD_NAMES.has(name))) break;
    out += seg;
    if (DATA_SEGMENTS.has(name)) afterData = true;
  }
  return out.replace(/\.$/u, '') || null;
};

/** The longest message `refusalHint` reads for a kind: a provider's error can be a megabyte. */
const MESSAGE_READ_CHARS = 2000;

export interface RefusalFacts {
  /** The provider's error type or status word (`invalid_request_error`, `INVALID_ARGUMENT`). */
  type: unknown;
  /** The provider's error code (`context_length_exceeded`, 400). */
  code?: unknown;
  /** The field the provider names, when its error has a field of its own (`param`, a field violation). */
  field?: unknown;
  /** The provider's sentence: read for a kind (fixed patterns) and a leading field path (allow-listed words); never logged. */
  message: unknown;
  /** The field names a message that starts with one (Anthropic: `messages.3.content.0.text: ...`). */
  leadingPath?: RegExp;
}

/**
 * The log hint of a refused request (D-229, second review): the error type and code when they are on the
 * lists of documented ones, a kind from a fixed list and a field path rebuilt from the request's own field
 * names and indexes. The provider's sentence is read here for the kind and is never logged, whatever it
 * quotes: a validator can echo a child's name in any quoting style, and no scrub can promise to find them all.
 */
export function refusalHint(f: RefusalFacts): string {
  const message = typeof f.message === 'string' ? f.message.slice(0, MESSAGE_READ_CHARS) : '';
  const type = typeOf(f.type) ?? 'unknown';
  const code = codeOf(f.code);
  const kind = REFUSAL_KINDS.find(([re]) => re.test(message))?.[1] ?? 'OTHER';
  // Gemini's validator names a field as `at 'contents[1].parts[0]'`: only words from FIELD_NAMES and indexes survive.
  const named = pathOf(/at '([^']{1,80})'/u.exec(message)?.[1]);
  const path = pathOf(f.field) ?? pathOf(f.leadingPath?.exec(message)?.[0]) ?? named ?? undefined;
  return [type, code && code !== type ? code : '', kind, path].filter(Boolean).join(' ');
}

/** Codes that name a cause which is not the thinking level (`otherCauseOf`). */
const OTHER_CAUSE_CODES = new Set([
  'string_above_max_length', 'array_above_max_length', 'invalid_prompt', 'empty_array', 'invalid_function_parameters', 'tool_use_failed', 'rate_limit_exceeded', 'insufficient_quota',
  'moderation_blocked', 'moderation_flagged', 'content_policy_violation', 'invalid_size', 'invalid_image', 'invalid_image_format',
]);
const LIMIT_CAUSE = /^(?:PROMPT_TOO_LONG|MAX_TOKENS|context_length_exceeded|max_tokens|max_completion_tokens|(?:generation_?config\.)?maxOutputTokens)$/iu;
const OTHER_KINDS = new Set(REFUSAL_KINDS.map(([, kind]) => kind).filter((kind) => kind !== 'REASONING'));
/**
 * Whether a `refusalHint` names a cause other than the thinking level (D-358): `limit` when it is the output
 * limit or the length of the request (a smaller limit can help), `other` for anything else it names (billing, a
 * tool's schema, a content policy, a field that has nothing to do with thinking), null when it names none.
 */
export function otherCauseOf(hint: string | null): 'limit' | 'other' | null {
  const words = (hint ?? '').split(' ');
  if (words.some((w) => LIMIT_CAUSE.test(w))) return 'limit';
  const aboutThinking = (w: string) => /thinking|reasoning|effort|output_config/iu.test(w) || /^generation_?config$/iu.test(w);
  return words.some((w) => OTHER_KINDS.has(w) || OTHER_CAUSE_CODES.has(w) || (pathOf(w) === w && !aboutThinking(w))) ? 'other' : null;
}

/**
 * How the providers name the thinking level in a refusal: the field, or a sentence about effort or thinking levels (D-358).
 * Ollama names no field: `"<model>" does not support thinking` and `invalid think value: "max" (must be "high", ...)`.
 */
const EFFORT_PARAMETER =
  /reasoning[_ .]effort|reasoning\.effort|output_config|thinking[_ ]?(?:level|budget|config)|adaptive thinking|thinking\.type|\b(?:does not|doesn't) support thinking\b(?! blocks?)|\binvalid (?:think|reasoning) value\b/iu;
/** The plain word is weaker evidence: read only when the provider names no field, and never in a quoted text. */
const EFFORT_WORD =
  /(?:support|unsupported|invalid|unknown|unrecognized|accept)[^.]{0,80}\beffort\b|\beffort\b[^.]{0,60}(?:not |n't |invalid|unsupported)/iu;
/** A quoted text with a space in it, or a sentence that starts with a message's path: words a person or the model may have written. */
const QUOTED_TEXT = /["\u201c][^"\u201c\u201d]*\s[^"\u201c\u201d]*["\u201d]/gu;
const ABOUT_A_MESSAGE = /^\s*(?:messages|contents|system|tools)[.[]/iu;
const EFFORT_FIELD = /^(?:reasoning(?:_effort|\.effort)?|output_config(?:\.effort)?|thinking(?:\.type)?|generation_?config\.thinking_?config(?:\.\w{1,20})?)$/iu;
/** The part of a refusal that lists what would be accepted ("Supported values are: 'low', 'medium', and 'high'."). */
const ACCEPTED_LIST = /\b(?:supported|allowed|valid|accepted|permitted|available)(?: [a-z_]+){0,4}?\s*:\s*([^.]{1,200})|(?:one of|input should be|only supports?|must be)\s*:?\s*([^.]{1,200})/iu;

/**
 * Whether a refused request was refused because of its thinking level, and the levels the sentence lists as
 * accepted (D-358). Only our own words are read out of the sentence; it is never kept.
 */
export function effortRefusalOf(f: Pick<RefusalFacts, 'field' | 'message'>): { accepted: AiEffort[] | null } | null {
  const message = typeof f.message === 'string' ? f.message.slice(0, MESSAGE_READ_CHARS) : '';
  const field = typeof f.field === 'string' ? f.field : '';
  const said = message.replace(QUOTED_TEXT, ' ');
  if (!EFFORT_FIELD.test(field) && (ABOUT_A_MESSAGE.test(said) || !(EFFORT_PARAMETER.test(said) || (!field && EFFORT_WORD.test(said))))) return null;
  const m = ACCEPTED_LIST.exec(message);
  // "…, got 'max'" after a list names the refused value, not an accepted one.
  const words = new Set((m?.[1] ?? m?.[2] ?? '').split(/\b(?:got|received|but)\b/iu)[0]!.toLowerCase().match(/[a-z_]+/gu) ?? []);
  const accepted = AI_EFFORTS.filter((e) => words.has(e));
  return { accepted: accepted.length ? accepted : null };
}

/**
 * The error of a refused request. A 400, 413 or 422 body (small, capped) is read for the server log
 * only, through `hintOf` (which gets the parsed body and returns `refusalHint` facts); the provider's
 * sentence is never kept or passed on. Any other status, and a
 * body that cannot be read, gives the status alone.
 */
export async function refusedRequest(res: AiHttpResponse, hintOf: (body: any) => RefusalFacts | null, base: AiCallError = statusError(res.status)): Promise<AiCallError> {
  if (res.status !== 400 && res.status !== 413 && res.status !== 422) {
    res.cancel();
    return base;
  }
  try {
    const facts = hintOf(JSON.parse(await readText(res, 64 * 1024)));
    if (facts) {
      base.providerHint = refusalHint(facts);
      if (res.status !== 413) base.effortRefusal = effortRefusalOf(facts);
    }
  } catch {
    /* an unreadable body: the status alone is logged */
  }
  return base;
}
