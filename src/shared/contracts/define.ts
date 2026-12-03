import { z } from 'zod';
import type { McpScope } from '../mcp.ts';
import { pii } from '../pii.ts';

/**
 * Access classes (ARCHITECTURE §3). Every endpoint MUST declare exactly one; the server refuses
 * to start otherwise and tests enumerate all endpoints.
 * - public:    no session (login, health, student link exchange)
 * - classroom: signed-in teacher; allowed while the classroom PIN lock is engaged
 * - teacher:   signed-in teacher; requires PIN unlock when the session is in classroom mode
 * - admin:     signed-in administrator; requires PIN unlock in classroom mode
 * - student:   student session derived from a personal link
 * - user:      any signed-in teacher or admin; allowed while locked (own profile/session basics only)
 * - account:   any signed-in teacher or admin; requires PIN unlock in classroom mode (password, PIN changes)
 * - scorer:    Super Speakers scorer session derived only from an admin-made scorer link (S12, D-128):
 *              search the school list, award +1, undo own awards, own recent awards. Nothing else.
 * - display:   read-only Super Speakers board session from a display link (S12, D-128): the board only.
 * - mcp:       the AI tools endpoint `/mcp` (S14h1, D-160): a bearer token only, never a cookie; bearer
 *              tokens are refused on every other access class.
 * - oauth:     the OAuth 2.1 protocol endpoints for AI apps (S14h2, D-160): discovery documents,
 *              client registration, authorize, token, revoke. Called by the AI provider's servers, by
 *              native apps and by the browser on its way to the consent page, so no cookie is read and
 *              no CSRF header is needed (nothing ambient: public clients prove themselves with PKCE and
 *              their codes or refresh tokens); a bearer token is refused; they answer only while the
 *              school's AI tools switch is on. The consent itself is an `account` endpoint.
 * - emailLink: a signed link from an email (S56i, D-352: "Stop these emails"). The signed token in the
 *              request is the only credential: no cookie is read and no CSRF header is needed (an RFC 8058
 *              one-click POST comes from the mail provider's server, which sends neither), a bearer token
 *              is refused, and the actor is the system. Only for actions a signed token may take on its own.
 */
export type Access = 'public' | 'classroom' | 'teacher' | 'admin' | 'student' | 'user' | 'account' | 'scorer' | 'display' | 'mcp' | 'oauth' | 'emailLink';
/** Every access class (the permission matrix iterates these). */
export const ACCESS_CLASSES = ['public', 'classroom', 'teacher', 'admin', 'student', 'user', 'account', 'scorer', 'display', 'mcp', 'oauth', 'emailLink'] as const satisfies readonly Access[];

/**
 * An endpoint offered to AI tools as a generated MCP tool (S14h1, D-160). Only `classroom`, `teacher`
 * and `admin` endpoints may opt in (checked at start-up). `description` is written for an AI client:
 * what the tool returns and what is withheld. `cost` counts against the token's rate limit (default 1).
 */
export interface McpExposure {
  scope: McpScope;
  tool: string;
  description: string;
  readOnly: boolean;
  cost?: number;
}
export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface Endpoint<I extends z.ZodType = z.ZodType, O extends z.ZodType = z.ZodType> {
  method: Method;
  /** Fastify-style path, e.g. /api/classes/:classId */
  path: string;
  access: Access;
  /** Input = path params + query (GET) or path params + JSON body (others). */
  input: I;
  /** Output schema doubles as a serialisation allow-list: unknown fields are stripped. */
  output: O;
  /** Responses carry sensitive data: forbid caching (always true for non-public). */
  sensitive?: boolean;
  /**
   * Usable by an account that still has an admin-issued temporary password (`mustChangePassword`).
   * Every other `classroom`/`teacher`/`admin`/`account` endpoint refuses such accounts with
   * 403 MUST_CHANGE_PASSWORD; `user` endpoints (me, logout, lock/unlock, preferences) stay open.
   */
  allowWithTemporaryPassword?: boolean;
  /**
   * A background poll (S14e3: the notifications bell): in classroom mode it still needs the PIN unlock
   * like any `teacher`/`admin`/`account` endpoint, but it never slides the unlock window (PIN-7), so a
   * screen left open with nobody at it still relocks on the server.
   */
  background?: boolean;
  /** Protected binary GET (D-223): a rejected principal or locked session sees the same 404 as an unknown image. */
  concealImageAccess?: true;
  /** S14h1 (D-160): expose this endpoint as an MCP tool. Its output schema must mark personal data with `pii()`. */
  mcp?: McpExposure;
}

export function endpoint<I extends z.ZodType, O extends z.ZodType>(e: Endpoint<I, O>): Endpoint<I, O> {
  return e;
}

export const Empty = z.object({});
export const Ok = z.object({ ok: z.literal(true) });

/** Standard error body. `code` is stable and used for i18n on the client. */
export const ErrorBody = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
});
export type ErrorBody = z.infer<typeof ErrorBody>;

/** A staff-editable label in both languages (D-161: marked `label`, so names typed into it are replaced for AI tools). */
export const LocalizedText = z.object({ en: z.string().max(200).optional(), tr: z.string().max(200).optional() }).meta(pii('label'));
export { pii };

/** Stable error codes shared by client and server. */
export const ErrorCodes = {
  VALIDATION: 'VALIDATION',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  PIN_REQUIRED: 'PIN_REQUIRED',
  PIN_LOCKED_OUT: 'PIN_LOCKED_OUT',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  CSRF: 'CSRF',
  FEATURE_DISABLED: 'FEATURE_DISABLED',
  INTERNAL: 'INTERNAL',
} as const;
export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];
export type LocalizedTextValue = z.infer<typeof LocalizedText>;
