/**
 * AI connections for the in-app assistant (S19a, D-179): the kinds of connection, their limits and
 * what each kind needs. A connection is how the school (or, when the administrator allows it, one
 * teacher) reaches a model provider: a type, a display name, the models it may use and a sealed
 * secret. The chat itself is S19b; this file holds only what both sides need to agree on.
 */

/**
 * The connection types (owner decision 2026-11-11: all of them in the first build).
 * - `anthropic`, `openai`, `gemini`: a pasted API key for the provider's own API.
 * - `openrouter`: a pasted key, or "Connect OpenRouter" (OAuth with PKCE; the app receives a key).
 * - `openaiCompatible`: any base URL that speaks the OpenAI Chat Completions API (Mistral, Groq,
 *   Azure, a model on the school's own server), with an optional key. Administrators only.
 * - `chatgpt`: "Sign in with ChatGPT" (a teacher's ChatGPT plan). The slot exists; it stays off until
 *   OpenAI grants Class Compass access (server configuration), and nothing pretends it works.
 */
export const AI_CONNECTION_TYPES = ['anthropic', 'openai', 'gemini', 'openrouter', 'openaiCompatible', 'chatgpt'] as const;
export type AiConnectionType = (typeof AI_CONNECTION_TYPES)[number];

/** Types a teacher may add as a personal connection (no base URLs: only administrators enter addresses). */
export const PERSONAL_CONNECTION_TYPES = ['anthropic', 'openai', 'gemini', 'openrouter', 'chatgpt'] as const satisfies readonly AiConnectionType[];

/** Types that cannot work without a secret (an API key or a signed-in account). */
export const SECRET_REQUIRED: readonly AiConnectionType[] = ['anthropic', 'openai', 'gemini', 'openrouter', 'chatgpt'];
/** Types whose secret comes from a sign-in with the provider rather than a pasted key. */
export const OAUTH_TYPES: readonly AiConnectionType[] = ['openrouter', 'chatgpt'];
/** Types whose key is pasted (OpenRouter both ways). */
export const KEY_TYPES: readonly AiConnectionType[] = ['anthropic', 'openai', 'gemini', 'openrouter', 'openaiCompatible'];

/** Which wire format a type speaks (the adapters, S19a). */
export const WIRE_FORMAT: Record<AiConnectionType, 'anthropic' | 'openai' | 'gemini'> = {
  anthropic: 'anthropic',
  openai: 'openai',
  gemini: 'gemini',
  openrouter: 'openai',
  openaiCompatible: 'openai',
  chatgpt: 'openai',
};

export const AI_CONNECTION_NAME_MAX = 60;
export const AI_MODEL_NAME_MAX = 120;
export const AI_MODELS_MAX = 20;
export const AI_BASE_URL_MAX = 300;
export const AI_KEY_MAX = 1000;
/** Upper bounds for the administrator's limits (a sanity check, not a recommendation). */
export const AI_MONTHLY_TOKENS_MAX = 1_000_000_000;
export const AI_DAILY_MESSAGES_MAX = 10_000;
/** Connections per scope: the school's, and each teacher's own. */
export const AI_SCHOOL_CONNECTIONS_MAX = 20;
export const AI_PERSONAL_CONNECTIONS_MAX = 5;

/** The tool "Test connection" offers the model; a working connection calls it. */
export const AI_TEST_TOOL = 'connection_check';
/** The word the test asks for (in the text reply and as the tool's argument). */
export const AI_TEST_WORD = 'ready';

/**
 * The reasons a request to a provider can fail, as the admin page shows them. Never the provider's
 * own message: it can echo part of a key.
 */
export const AI_FAILURES = ['KEY_REJECTED', 'MODEL_NOT_FOUND', 'RATE_LIMITED', 'PROVIDER_ERROR', 'UNREACHABLE', 'URL_NOT_ALLOWED', 'BAD_RESPONSE', 'TIMEOUT', 'NEEDS_KEY', 'NOT_AVAILABLE', 'OUT_OF_TOKENS', 'PAUSED', 'OVER_BUDGET', 'BLOCKED', 'STREAM_ENDED'] as const;
export type AiFailure = (typeof AI_FAILURES)[number];

// ---------------------------------------------------------------- how hard a model thinks (D-358)
/**
 * The thinking levels a manager may choose for a model, lowest first. "Provider's default" is no level
 * (null): nothing is sent. "Off" (`none`) is not offered: several providers refuse it.
 */
export const AI_EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type AiEffort = (typeof AI_EFFORTS)[number];
/** The levels each type's documentation names (D-358 lists the pages). None for "Sign in with ChatGPT", which is not available. */
export const EFFORTS_OF_TYPE: Record<AiConnectionType, readonly AiEffort[]> = {
  anthropic: ['low', 'medium', 'high', 'xhigh', 'max'],
  openai: AI_EFFORTS,
  gemini: ['minimal', 'low', 'medium', 'high', 'xhigh'],
  openrouter: AI_EFFORTS,
  openaiCompatible: AI_EFFORTS,
  chatgpt: [],
};
/**
 * What is known about one level of one model: the provider lists or accepted it, it refused it, or it is
 * documented but was not tried (some providers list nothing, and one request per level would be too many).
 */
export const AI_EFFORT_STATES = ['accepted', 'refused', 'untried'] as const;
export type AiEffortState = (typeof AI_EFFORT_STATES)[number];

// ---------------------------------------------------------------- theme pictures (S60, D-344, THM-9)
/**
 * The types whose provider can make pictures (`generateImage`): OpenAI's Images API (OpenAI and
 * OpenAI-compatible servers), OpenRouter's image models through chat completions, and Gemini (its image
 * models and Imagen). Anthropic draws no pictures; "Sign in with ChatGPT" is not available. Pictures are
 * made only on the school's picture connection, never on a teacher's own connection.
 */
export const PICTURE_TYPES: readonly AiConnectionType[] = ['openai', 'gemini', 'openrouter', 'openaiCompatible'];

/** The administrator's picture budgets (merged design 3.3): pictures a month on the picture connection, a day per account, per theme build (retries included). */
export const AI_PICTURES_MONTHLY_DEFAULT = 150;
export const AI_PICTURES_DAILY_DEFAULT = 20;
export const AI_PICTURES_BUILD_DEFAULT = 60;
/** Upper bounds of those budgets (a sanity check, not a recommendation). */
export const AI_PICTURES_MONTHLY_MAX = 10_000;
export const AI_PICTURES_DAILY_MAX = 1_000;
export const AI_PICTURES_BUILD_MAX = 1_000;

/** Why the school cannot make theme pictures yet (`pictureReadiness`): no picture connection chosen, the connection is not ready, or its model has not passed the picture test. */
export const AI_PICTURE_NOT_READY = ['noConnection', 'notReady', 'notTested'] as const;
export type AiPictureNotReady = (typeof AI_PICTURE_NOT_READY)[number];
