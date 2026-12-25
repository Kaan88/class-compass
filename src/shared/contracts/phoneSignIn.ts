/**
 * Signing in on a classroom screen with a phone that is signed in (D-357, `modules/auth/phoneSignIn.ts`). A file
 * of its own because the student page loads `contracts/auth.ts` and never needs these.
 */
import { z } from 'zod';
import { Me, OwnSession, PinString } from './auth.ts';
import { Empty, endpoint, Ok } from './define.ts';

/** The path the QR code opens on the phone; the token is in the fragment (`#t=`). */
export const PHONE_APPROVE_PATH = '/approve-screen';
const PhoneToken = z.string().min(20).max(200);
const DeviceBrowser = OwnSession.shape.browser;
const DeviceSystem = OwnSession.shape.os;

/**
 * The screen asks: a QR code (`link`) and the short code to compare. Its own secret is set as an HttpOnly
 * cookie and is in no answer. `requestId` names the request for this page's own polling and opens nothing.
 */
export const startPhoneSignIn = endpoint({
  method: 'POST',
  path: '/api/auth/phone/start',
  access: 'public',
  input: Empty,
  output: z.object({ requestId: z.string(), link: z.string(), code: z.string(), expiresInMs: z.number() }),
});

/**
 * The screen's poll, proven by its cookie. `signed_in` once, after a yes on the phone; `denied` once, after a
 * no. Unknown, used and expired requests all get the same 401 (`PHONE_SIGN_IN_INVALID`).
 */
export const collectPhoneSignIn = endpoint({
  method: 'POST',
  path: '/api/auth/phone/collect',
  access: 'public',
  input: z.object({ requestId: z.string().min(1).max(64) }),
  output: z.discriminatedUnion('status', [z.object({ status: z.literal('waiting') }), z.object({ status: z.literal('denied') }), z.object({ status: z.literal('signed_in'), me: Me })]),
});

/** The screen goes back or asks for a new code: the open request stops working. Always the same answer. */
export const cancelPhoneSignIn = endpoint({ method: 'POST', path: '/api/auth/phone/cancel', access: 'public', input: z.object({ requestId: z.string().min(1).max(64) }), output: Ok });

/**
 * What the phone shows before the teacher answers: the short code, the kind of device and when it asked.
 * `proof`: what the yes needs besides the press (nothing after a fresh passwordless sign-in on this phone,
 * the PIN, the password of an account without a PIN, or a new sign-in). Changes nothing.
 */
export const inspectPhoneSignIn = endpoint({
  method: 'POST',
  path: '/api/auth/phone/inspect',
  access: 'teacher',
  input: z.object({ token: PhoneToken }),
  output: z.object({ code: z.string(), browser: DeviceBrowser, os: DeviceSystem, requestedAt: z.number(), expiresInMs: z.number(), proof: z.enum(['none', 'pin', 'password', 'signin']) }),
});

/** "Yes, sign in that screen". `code` is the short code the teacher confirmed. */
export const approvePhoneSignIn = endpoint({
  method: 'POST',
  path: '/api/auth/phone/approve',
  access: 'teacher',
  input: z.object({ token: PhoneToken, code: z.string().min(1).max(10), pin: PinString.optional(), currentPassword: z.string().min(1).max(200).optional() }),
  output: Ok,
});

/** "No": the request ends and the screen says so. */
export const denyPhoneSignIn = endpoint({ method: 'POST', path: '/api/auth/phone/deny', access: 'teacher', input: z.object({ token: PhoneToken }), output: Ok });

/**
 * What became of the yes, for the phone session that gave it and nobody else: still waiting for the screen,
 * signed in, never signed in (the yes lives ten seconds), or signed out again.
 */
const Outcome = z.object({ outcome: z.enum(['waiting', 'signed_in', 'not_signed_in', 'signed_out']) });
export type PhoneOutcome = z.infer<typeof Outcome>['outcome'];
export const phoneSignInOutcome = endpoint({ method: 'POST', path: '/api/auth/phone/outcome', access: 'teacher', input: z.object({ token: PhoneToken }), output: Outcome });

/** "Not my screen: sign it out": takes this phone's own yes back, or ends the session it made. */
export const undoPhoneSignIn = endpoint({ method: 'POST', path: '/api/auth/phone/undo', access: 'teacher', input: z.object({ token: PhoneToken }), output: Outcome });
