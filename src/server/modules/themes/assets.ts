import fs from 'node:fs';
import path from 'node:path';
import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import { isThemeKey, isThemeSlug } from '../../../shared/themes.ts';
import { BUNDLE_LIMITS, pictureFile, SHA256 } from '../../../shared/themePackage/bundle.ts';
import { tx, type Db } from '../../db/client.ts';
import { customThemes, files, pendingFileRemovals, themeAssets, themeRevisions } from '../../db/schema.ts';
import type { RequestContext } from '../../lib/context.ts';
import { requireUser } from '../../lib/context.ts';
import { newId } from '../../lib/crypto.ts';
import { conflict, notFound } from '../../lib/errors.ts';
import { queueRemovals } from '../files/removals.ts';
import { assertQuota } from '../files/service.ts';
import { newStorageKey, storagePath } from '../files/storage.ts';
import { hashThemeAsset } from '../files/themePicture.ts';
import type { InspectedAsset } from './bundle.ts';

export function revisionAssets(db: Db, key: string, revision: number) {
  return db.select({ asset: themeAssets, file: files }).from(themeAssets)
    .innerJoin(files, eq(files.id, themeAssets.fileId))
    .where(and(eq(themeAssets.themeKey, key), eq(themeAssets.revision, revision), isNull(files.deletedAt), eq(files.kind, 'theme_asset'))).all();
}

export function assetHashes(db: Db, key: string, revision: number): Record<string, string> {
  return Object.fromEntries(revisionAssets(db, key, revision).map(({ asset }) => [asset.slot, asset.sha256]));
}

export function assetBytes(ctx: RequestContext, key: string, revision: number): Map<string, Buffer> {
  return new Map(revisionAssets(ctx.db, key, revision).map(({ asset, file }) => {
    const bytes = readBytes(ctx, file);
    if (hashThemeAsset(bytes) !== asset.sha256) throw notFound('Theme picture');
    return [pictureFile(asset.slot), bytes];
  }));
}

function liveFile(db: Db, sha: string) {
  return db.select().from(files).where(and(eq(files.sha256, sha), eq(files.kind, 'theme_asset'), isNull(files.deletedAt))).get();
}

/** Only the admin bundle importer asks this, using a digest computed from the bytes it received. */
export function hasStoredThemePicture(db: Db, sha: string): boolean {
  return liveFile(db, sha) !== undefined;
}

export function themeStorageBytes(db: Db): number {
  return db.select({ n: sql<number>`coalesce(sum(${files.size}), 0)` }).from(files)
    .where(and(eq(files.kind, 'theme_asset'), isNull(files.deletedAt))).get()?.n ?? 0;
}

export function assertThemePictureRoom(ctx: RequestContext, size: number) {
  assertQuota(ctx, null, size);
  if (themeStorageBytes(ctx.db) + size > BUNDLE_LIMITS.school) throw conflict('Theme picture storage is full', { reason: 'QUOTA_GLOBAL' });
}

/** No await between journalling paths, renaming them and committing the revision (single DB writer). */
export function withThemeFiles<T>(ctx: RequestContext, assets: InspectedAsset[], save: (ids: ReadonlyMap<string, string>) => T): T {
  const actor = requireUser(ctx);
  const now = ctx.now();
  const ids = new Map<string, string>();
  const fresh: Array<{ id: string; key: string; staged: string; asset: InspectedAsset }> = [];
  let size = 0;
  for (const asset of assets) {
    const { sha256 } = asset.lock;
    if (ids.has(sha256)) continue;
    const reused = liveFile(ctx.db, sha256);
    if (reused) {
      if (hashThemeAsset(readBytes(ctx, reused)) !== sha256) throw notFound('Theme picture');
      ids.set(sha256, reused.id);
    } else {
      const id = newId(), key = newStorageKey(), staged = newStorageKey();
      ids.set(sha256, id);
      fresh.push({ id, key, staged, asset });
      size += asset.bytes.length;
    }
  }
  assertThemePictureRoom(ctx, size);
  const journal = fresh.flatMap(({ key, staged }) => [{ area: 'uploads' as const, key }, { area: 'uploads' as const, key: staged }]);
  const forget = (key: string) => ctx.db.delete(pendingFileRemovals).where(and(eq(pendingFileRemovals.area, 'uploads'), eq(pendingFileRemovals.key, key))).run();
  tx(ctx.db, () => queueRemovals(ctx.db, journal, now));
  try {
    for (const { key, staged, asset } of fresh) {
      const temp = storagePath(ctx.config, staged), target = storagePath(ctx.config, key);
      fs.mkdirSync(path.dirname(temp), { recursive: true });
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(temp, asset.bytes, { flag: 'wx', flush: true });
      if (hashThemeAsset(fs.readFileSync(temp)) !== asset.lock.sha256) throw new Error('Theme picture storage verification failed');
      fs.renameSync(temp, target);
    }
    return tx(ctx.db, () => {
      for (const { id, key, asset } of fresh) ctx.db.insert(files).values({
        id, storageKey: key, sha256: asset.lock.sha256, size: asset.bytes.length, kind: 'theme_asset',
        sniffedMime: 'image/webp', uploadedByType: 'user', uploadedById: actor.id, createdAt: now,
      }).run();
      const result = save(ids);
      for (const { key } of journal) forget(key);
      return result;
    });
  } catch (error) {
    for (const { key } of journal) {
      try {
        fs.rmSync(storagePath(ctx.config, key), { force: true });
        forget(key);
      } catch { /* the durable removal queue retries */ }
    }
    throw error;
  }
}

export function saveAssetRefs(ctx: RequestContext, key: string, revision: number, assets: InspectedAsset[], ids: ReadonlyMap<string, string>) {
  for (const { id, lock, origin = 'uploaded' } of assets) {
    const fileId = ids.get(lock.sha256);
    if (!fileId) throw new Error('Theme picture file missing');
    ctx.db.insert(themeAssets).values({
      themeKey: key, revision, slot: id, fileId, sha256: lock.sha256, lockJson: lock,
      origin, createdBy: requireUser(ctx).id, createdAt: ctx.now(),
    }).run();
  }
}

function markUnreferenced(db: Db, ids: Set<string>, now: number) {
  for (const id of ids) {
    if (db.select({ id: themeAssets.fileId }).from(themeAssets).where(eq(themeAssets.fileId, id)).get()) continue;
    db.update(files).set({ deletedAt: now }).where(and(eq(files.id, id), eq(files.kind, 'theme_asset'), isNull(files.deletedAt))).run();
  }
}

export function discardThemeRevision(db: Db, key: string, revision: number, now: number) {
  const ids = new Set(revisionAssets(db, key, revision).map(({ asset }) => asset.fileId));
  db.delete(themeRevisions).where(and(eq(themeRevisions.themeKey, key), eq(themeRevisions.revision, revision))).run();
  markUnreferenced(db, ids, now);
}

export function dropThemeFiles(db: Db, key: string, now: number) {
  const ids = new Set(db.select({ id: themeAssets.fileId }).from(themeAssets).where(eq(themeAssets.themeKey, key)).all().map(({ id }) => id));
  db.delete(themeRevisions).where(eq(themeRevisions.themeKey, key)).run();
  markUnreferenced(db, ids, now);
}

export function pruneThemeRevisions(db: Db, now: number): void {
  tx(db, () => {
    for (const row of db.select().from(themeRevisions).where(lt(themeRevisions.retiredAt, now - BUNDLE_LIMITS.retention)).all()) {
      const theme = db.select().from(customThemes).where(eq(customThemes.key, row.themeKey)).get();
      if (theme?.revision === row.revision || theme?.publishedRevision === row.revision) continue;
      db.delete(themeRevisions).where(and(eq(themeRevisions.themeKey, row.themeKey), eq(themeRevisions.revision, row.revision))).run();
    }
    // A rollback without restoring the database may have cascaded away references in the old app.
    db.update(files).set({ deletedAt: now }).where(and(eq(files.kind, 'theme_asset'), isNull(files.deletedAt),
      sql`not exists (select 1 from theme_assets where file_id = ${files.id})`)).run();
  });
}

function readBytes(ctx: RequestContext, file: { storageKey: string }): Buffer {
  try {
    return fs.readFileSync(storagePath(ctx.config, file.storageKey));
  } catch {
    throw notFound('Theme picture');
  }
}

export function readThemePicture(ctx: RequestContext, key: string, sha: string, access: 'public' | 'admin' | 'teacher', revision?: number) {
  if (!isThemeSlug(key) || !SHA256.test(sha)) throw notFound('Theme picture');
  const row = ctx.db.select().from(customThemes).where(eq(customThemes.key, key)).get();
  if (!row || (access === 'public' && (isThemeKey(key) || row.status !== 'enabled' || row.publishedRevision === null)) ||
      (access === 'teacher' && (row.createdBy !== ctx.user?.id || row.status !== 'draft' || revision !== row.revision))) throw notFound('Theme picture');
  const rev = access === 'public' ? row.publishedRevision : revision;
  const match = rev === null || rev === undefined ? undefined : revisionAssets(ctx.db, key, rev).find(({ asset }) => asset.sha256 === sha);
  if (!match) throw notFound('Theme picture');
  const bytes = readBytes(ctx, match.file);
  if (hashThemeAsset(bytes) !== sha) throw notFound('Theme picture');
  return bytes;
}
