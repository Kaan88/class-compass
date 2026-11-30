/**
 * A durable queue for bytes whose row is already gone (third pass, 2026-11-30, M8; D-223).
 *
 * Soft-deleted files keep their `files` row, so `sweepDeletedFileBytes` finds their bytes again. Hard
 * erasure of a student deletes the rows and unlinks afterwards, and an unlink that failed (a locked file,
 * a full or read-only disk, a crash right after the commit) would leave bytes that nothing points at and
 * nothing retries. The erasure therefore writes the storage keys into `pending_file_removals` in the same
 * transaction as the delete; a key leaves the queue only after its unlink succeeded (or the file was
 * already gone), and the sweep retries what is left. Only the random key is stored: no student, no name.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import type { Config } from '../../config.ts';
import type { Db } from '../../db/client.ts';
import { pendingFileRemovals } from '../../db/schema.ts';
import { storagePath } from './storage.ts';

export type RemovalArea = 'uploads' | 'quarantine';
export interface Removal {
  area: RemovalArea;
  key: string;
}

// The picture quarantine's own key shape (`avatars/pictures.ts`; the files module does not import that one).
const QUARANTINE_KEY_RE = /^[0-9a-f-]{36}$/u;

/** Call inside the transaction that deletes the rows. */
export function queueRemovals(db: Db, removals: readonly Removal[], now: number): void {
  for (const r of removals) db.insert(pendingFileRemovals).values({ area: r.area, key: r.key, createdAt: now }).onConflictDoNothing().run();
}

/** The absolute path of a queued key; null when the key could never name a file of ours (nothing to unlink). */
function pathOf(config: Pick<Config, 'uploadsDir' | 'avatarQuarantineDir'>, r: Removal): string | null {
  try {
    if (r.area === 'uploads') return storagePath(config, r.key);
    return QUARANTINE_KEY_RE.test(r.key) ? path.join(config.avatarQuarantineDir, r.key) : null;
  } catch {
    return null;
  }
}

/**
 * Unlinks the given keys (every queued key when none are given) and takes each one out of the queue only
 * when its bytes are gone. Never throws; a key that cannot be removed stays for the next sweep. Returns
 * how many keys left the queue.
 */
export async function runRemovals(deps: { db: Db; config: Pick<Config, 'uploadsDir' | 'avatarQuarantineDir'> }, only?: readonly Removal[]): Promise<number> {
  const todo: Removal[] = only ? [...only] : deps.db.select({ area: pendingFileRemovals.area, key: pendingFileRemovals.key }).from(pendingFileRemovals).all();
  let done = 0;
  for (const r of todo) {
    const p = pathOf(deps.config, r);
    try {
      if (p) await fsp.rm(p, { force: true });
    } catch {
      continue; // still there: tried again at the next sweep
    }
    deps.db.delete(pendingFileRemovals).where(and(eq(pendingFileRemovals.area, r.area), eq(pendingFileRemovals.key, r.key))).run();
    done += 1;
  }
  return done;
}
