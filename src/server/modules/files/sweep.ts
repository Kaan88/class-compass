/**
 * Retry for bytes of deleted files (D-223 second review). Deleting a file commits `deleted_at` and the audit
 * first and unlinks the bytes afterwards; an unlink that fails (a locked file, a full or read-only disk) is
 * swallowed there, so the row says "deleted" while the bytes stay. This sweep (start-up and every
 * `DELETED_BYTES_SWEEP_MS`) lists the uploads folder and unlinks every file whose row has `deleted_at`.
 * Backups copy only keys a live row points at (`createBackup`), so such bytes never leave the server in the
 * meantime. A key the sweep cannot remove is simply tried again next time.
 * Hard erasure has no row left to find: its keys wait in `pending_file_removals` (`removals.ts`) and the
 * sweep unlinks those first (third pass, 2026-11-30).
 */
import fsp from 'node:fs/promises';
import { isNotNull } from 'drizzle-orm';
import { files } from '../../db/schema.ts';
import type { AppDeps } from '../../lib/context.ts';
import { uploadKeys } from '../../ops/backup.ts';
import { runRemovals } from './removals.ts';
import { storagePath } from './storage.ts';
import { pruneThemeRevisions } from '../themes/assets.ts';

export const DELETED_BYTES_SWEEP_MS = 30 * 60_000;

/** Unlinks the bytes of deleted files that are still on disk; returns how many it removed. */
export async function sweepDeletedFileBytes(deps: Pick<AppDeps, 'db' | 'config' | 'now'>): Promise<number> {
  // Bytes whose rows are already gone (hard erasure) wait in a durable queue; retry them first.
  pruneThemeRevisions(deps.db, deps.now());
  const queued = await runRemovals(deps);
  const deleted = new Set<string>();
  for (const f of deps.db.select({ k: files.storageKey, t: files.thumbStorageKey }).from(files).where(isNotNull(files.deletedAt)).all()) {
    deleted.add(f.k);
    if (f.t) deleted.add(f.t);
  }
  if (!deleted.size) return queued;
  let removed = 0;
  for (const key of await uploadKeys(deps.config.uploadsDir)) {
    if (!deleted.has(key)) continue;
    try {
      await fsp.rm(storagePath(deps.config, key), { force: true });
      removed += 1;
    } catch {
      // Tried again at the next sweep.
    }
  }
  return queued + removed;
}
