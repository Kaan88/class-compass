/**
 * What a person sees and takes away in Profile: their signed-in sessions (S39, D-227) and their passkeys (S33,
 * D-210). A file of its own because the student page loads `contracts/auth.ts` and never needs these.
 */
import { z } from 'zod';
import { Passkey, PinString } from './auth.ts';
import { Empty, endpoint, Ok } from './define.ts';

/**
 * What shows that the person is there (D-357): nothing more, their PIN, their password, or a new ordinary
 * sign-in. Taking something away in Profile, and changing one's own AI connections, ask for it only from a
 * session that a yes on a phone made: nobody proved themselves on that screen, so whoever won it with a relayed
 * code must not sign the owner out, nor leave a connection behind that receives the owner's chats.
 */
export const Proof = z.enum(['none', 'pin', 'password', 'signin']);
export type Proof = z.infer<typeof Proof>;
/** The proof itself, always in the body. */
export const ProofInput = { pin: PinString.optional(), currentPassword: z.string().min(1).max(200).optional() };

// ---------------------------------------------------------------- the person's own sessions (S39, D-227)
/**
 * One of the person's own signed-in sessions, described coarsely so they can recognise it: a browser
 * and a system family (from the User-Agent when it was made; null for sessions older than S39), how
 * they signed in, and when. No IP address, no cookie value, no hash: `id` only names the session for
 * ending it.
 */
export const OwnSession = z.object({
  id: z.string(),
  /** The session making this request ("This device"). */
  current: z.boolean(),
  browser: z.enum(['chrome', 'edge', 'firefox', 'safari', 'opera', 'samsung', 'other']).nullable(),
  os: z.enum(['windows', 'macos', 'ios', 'android', 'chromeos', 'linux', 'other']).nullable(),
  method: z.enum(['password', 'email_link', 'invite', 'google', 'passkey', 'sso', 'phone']).nullable(),
  /** The session is in classroom mode (a classroom screen): signing it out locks that screen out. */
  classroomScreen: z.boolean(),
  createdAt: z.number(),
  lastSeenAt: z.number(),
});

export const listOwnSessions = endpoint({ method: 'GET', path: '/api/auth/sessions', access: 'account', input: Empty, output: z.object({ sessions: z.array(OwnSession), proof: Proof }) });

/** Sign one of the other sessions out (the current one signs out with `logout`). */
export const endOwnSession = endpoint({ method: 'DELETE', path: '/api/auth/sessions/:sessionId', access: 'account', input: z.object({ sessionId: z.string().min(1).max(64), ...ProofInput }), output: Ok });

/**
 * "Sign out everywhere else": every other session of this person ends; AI tool tokens stay. `currentSessionId`
 * is the session the person was shown as "this device": a request made with another session's cookie
 * (another account signed in in another tab) is refused with `WRONG_SESSION`.
 */
export const endOtherOwnSessions = endpoint({ method: 'POST', path: '/api/auth/sessions/end-others', access: 'account', input: z.object({ currentSessionId: z.string().min(1).max(64), ...ProofInput }), output: z.object({ ended: z.number() }) });

// ---------------------------------------------------------------- the person's own passkeys (S33, D-210)
export const listPasskeys = endpoint({ method: 'GET', path: '/api/auth/passkeys', access: 'account', input: Empty, output: z.object({ passkeys: z.array(Passkey), proof: Proof }) });

export const removePasskey = endpoint({ method: 'DELETE', path: '/api/auth/passkeys/:passkeyId', access: 'account', input: z.object({ passkeyId: z.string().min(1).max(64), ...ProofInput }), output: Ok });
