/**
 * The end of a yes on the phone (D-357) that no screen has collected yet. Everything a teacher does to take an
 * account back must reach it too: a session that does not exist yet cannot be ended, so a relayed code whose
 * screen waits would otherwise collect after "Sign out everywhere else". A file of its own, because the account
 * services call it and `phoneSignIn.ts` builds on them.
 */
import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { phoneSignIns } from '../../db/schema.ts';

/**
 * Call in the transaction of every path that ends a person's sessions or changes how the account proves
 * itself (password, PIN, address, sign-in method, passkeys, deactivation). `revokeAllUserSessions` does it by
 * itself. The rows stay, spent, for the account's limit. A code nobody has answered belongs to no account:
 * its yes is checked against the account and the session as they are at that moment.
 */
export function endPhoneApprovals(db: Db, userId: string): void {
  db.update(phoneSignIns).set({ status: 'used' }).where(and(eq(phoneSignIns.approvedBy, userId), eq(phoneSignIns.status, 'approved'))).run();
}
