/**
 * The write of an administrator's password reset, shared by Admin → Accounts and the server CLI
 * (`admin:reset-password`), so the two cannot drift apart (second review of S40, 2026-11-30: the CLI
 * left the re-authentication lock and the emailed reset links alive). Runs inside the caller's
 * transaction.
 */
import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { users } from '../../db/schema.ts';
import { audit } from '../../lib/audit.ts';
import type { Actor } from '../../lib/context.ts';
import { revokeEmailLinks } from './emailSignIn.ts';
import { clearLoginFailures, clearReauthFailures, invalidateResetTokens, revokeAllUserMcpTokens, revokeAllUserSessions } from './service.ts';

export function applyAdminPasswordReset(db: Db, actor: Actor, userId: string, passwordHash: string, now: number, auditAction: 'auth.password_reset_admin' | 'auth.password_reset_cli'): void {
  // Also the way back from email-link sign-in (e.g. SMTP was turned off, D-108).
  db.update(users).set({ passwordHash, mustChangePassword: true, signInMethod: 'password', updatedAt: now }).where(eq(users.id, userId)).run();
  revokeAllUserSessions(db, userId, now);
  // An emailed reset link issued before the reset (or a sign-in link, invite or code) must not replace
  // the new password afterwards.
  invalidateResetTokens(db, userId, now);
  revokeEmailLinks(db, userId, now);
  revokeAllUserMcpTokens(db, actor, userId, now, 'password_reset');
  // The temporary password has to work for the forced change at once (S40, D-228): a lock on
  // re-authentication from before the reset must not stand in the way, and neither must the account's own
  // sign-in lock (wrong guesses are often why the administrator was asked; the emailed reset clears it too).
  clearReauthFailures(db, userId);
  clearLoginFailures(db, userId);
  audit(db, actor, { action: auditAction, entity: 'user', entityId: userId }, now);
}
