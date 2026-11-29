/**
 * What the three adapters share for a request a provider may refuse (production incident 2026-11-25,
 * Anthropic HTTP 400 after a tool round; S41 applies it to OpenAI-style and Gemini too):
 * strings made well-formed before they are sent, and a refused request's error read for the server
 * log as codes only.
 */
import { AiCallError, readText, statusError, type AiHttpResponse } from '../http.ts';

/** Half of a surrogate pair on its own (text cut in the middle of an emoji): a provider can refuse the whole request. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
export const wellFormed = (s: string) => s.replace(LONE_SURROGATE, '�');
/** The same for every string (and key) inside a tool call's arguments (a theme package the model wrote can hold emoji). */
export const wellFormedDeep = (v: unknown): unknown =>
  typeof v === 'string' ? wellFormed(v) : Array.isArray(v) ? v.map(wellFormedDeep) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [wellFormed(k), wellFormedDeep(x)])) : v;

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
  [/reasoning_content|thinking (?:block|is not|mode|budget)|extended thinking/iu, 'REASONING'],
];

/** A short plain-word code (error type, status, code): anything else is dropped. */
const codeOf = (v: unknown): string | null => {
  const s = typeof v === 'number' && Number.isInteger(v) ? String(v) : typeof v === 'string' ? v : '';
  return /^[A-Za-z0-9_]{1,50}$/u.test(s) ? s : null;
};
/** A field path (`messages.3.content`, `messages[3].content`, `messages.[3].content`, `contents[2].parts[0]`): anything else is dropped. */
const PATH = /^[A-Za-z_][A-Za-z0-9_]{0,40}(?:(?:\.?\[|\.)[A-Za-z0-9_]{1,40}\]?){0,8}$/u;
/** After one of these segments the path can hold what the model or a person wrote (an argument's name, a response key). */
const DATA_SEGMENTS = new Set(['args', 'arguments', 'response', 'input', 'content']);
/** What may still follow a data segment: an index, or a fixed field name of the request format (`content.0.text`). */
const FIXED_AFTER_DATA = /^(?:[0-9]{1,4}|text|type|id|name|source|data)$/u;
const pathOf = (v: unknown): string | null => {
  if (typeof v !== 'string' || !PATH.test(v)) return null;
  let out = '';
  let afterData = false;
  for (const seg of v.split(/(?=[.[])/u)) {
    const name = seg.replace(/^\.?\[?|\]$/gu, '');
    if (afterData && name !== '' && !FIXED_AFTER_DATA.test(name)) break;
    out += seg;
    if (DATA_SEGMENTS.has(name)) afterData = true;
  }
  return out.replace(/\.$/u, '');
};

/**
 * A quoted part, in any of the ways a validator writes one: straight, backtick, typographic; a backslash
 * escapes a quote inside. A single quote (' ‘ ’) opens only when no letter (any alphabet, Turkish too)
 * comes before it, and closes only when no letter comes after it, so an apostrophe inside a word
 * (`'Elif'in kitabı Ayşe'`, `'Ayşe'nin'`) neither closes nor opens one.
 */
const QUOTED = /(?<!\p{L})['‘’](?:[^'‘’\\]|\\.|['‘’](?=\p{L}))*['‘’](?!\p{L})|"(?:[^"\\]|\\.)*"|`[^`]*`|“[^”]*”|«[^»]*»/gu;
/** A quote character still there after the quoted parts went (an unclosed quote, or one of another script's quotes): what follows it may be quoted text, so the sentence stops there. */
const QUOTE_LEFT = /["`“”„‟«»‹›「」『』＂＇′″´ʼ‚‛]|(?<!\p{L})['‘’]|['‘’](?!\p{L})/u;
/** The longest message `refusalHint` reads: a provider's error can be a megabyte, and the scrub must stay cheap. A cut inside a quote is safe (an unclosed quote stops the sentence). */
const MESSAGE_READ_CHARS = 2000;

/** The validator's sentence with everything it quotes removed (and anything after a quote it cannot close), reduced to plain characters and short. */
export const scrubbedSentence = (message: string): string => {
  const unquoted = message.replace(QUOTED, '<quoted>');
  const cut = QUOTE_LEFT.exec(unquoted);
  return (cut ? unquoted.slice(0, cut.index) : unquoted)
    .replace(/[^A-Za-z0-9 .,:;_()<>=/+-]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 200);
};

export interface RefusalFacts {
  /** The provider's error type or status word (`invalid_request_error`, `INVALID_ARGUMENT`). */
  type: unknown;
  /** The provider's error code (`context_length_exceeded`, 400). */
  code?: unknown;
  /** The field the provider names, when its error has a field of its own (`param`, a field violation). */
  field?: unknown;
  /** The provider's sentence: read for a kind and a leading field path, kept only scrubbed and only for an unknown kind. */
  message: unknown;
  /** The field names a message that starts with one (Anthropic: `messages.3.content.0.text: ...`). */
  leadingPath?: RegExp;
}

/**
 * The log hint of a refused request: the error type, the code, a kind from a fixed list, the field
 * path and, for a kind the list does not know, the provider's sentence with everything it quotes
 * removed (200 characters at most; production 2026-11-25: "OTHER messages" explained nothing). The
 * sentence itself is never passed on to the person.
 */
export function refusalHint(f: RefusalFacts): string {
  const message = typeof f.message === 'string' ? f.message.slice(0, MESSAGE_READ_CHARS) : '';
  const type = codeOf(f.type) ?? 'unknown';
  const code = codeOf(f.code);
  const kind = REFUSAL_KINDS.find(([re]) => re.test(message))?.[1] ?? 'OTHER';
  // Gemini's validator names a field as `at 'contents[1].parts[0]'`: the path is taken, never the rest of the quote.
  const named = pathOf(/at '([^']{1,80})'/u.exec(message)?.[1]);
  const path = pathOf(f.field) ?? pathOf(f.leadingPath?.exec(message)?.[0]) ?? named ?? undefined;
  const sentence = kind === 'OTHER' ? scrubbedSentence(message) : '';
  return [type, code && code !== type ? code : '', kind, path, sentence ? `| ${sentence}` : ''].filter(Boolean).join(' ');
}

/**
 * The error of a refused request. A 400, 413 or 422 body (small, capped) is read for the server log
 * only, through `hintOf` (which gets the parsed body and returns `refusalHint` facts); the provider's
 * sentence is never kept or passed on, apart from what `refusalHint` allows. Any other status, and a
 * body that cannot be read, gives the status alone.
 */
export async function refusedRequest(res: AiHttpResponse, hintOf: (body: any) => RefusalFacts | null, base: AiCallError = statusError(res.status)): Promise<AiCallError> {
  if (res.status !== 400 && res.status !== 413 && res.status !== 422) {
    res.cancel();
    return base;
  }
  try {
    const facts = hintOf(JSON.parse(await readText(res, 64 * 1024)));
    if (facts) base.providerHint = refusalHint(facts);
  } catch {
    /* an unreadable body: the status alone is logged */
  }
  return base;
}
