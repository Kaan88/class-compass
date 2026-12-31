/** Budget for idle celebration warming on student and hall screens (D-370). */
import { statSync } from 'node:fs';
import type { BuiltinThemeKey } from '../../../shared/themes.ts';
import type { PictureManifest } from '../../../shared/themePackage/bundle.ts';
import { PICTURE_BUDGETS, SLOTS } from '../../../shared/themePackage/slots.ts';
import type { RequestContext } from '../../lib/context.ts';
import { storagePath } from '../files/storage.ts';
import { revisionAssets } from './assets.ts';

const CHEER = 'mascot.cheer';
const CELEBRATE = 'mascot.celebrate';
const SLOTS_TO_WARM = [...PICTURE_BUDGETS.studentHomeSlots, CHEER, CELEBRATE] as const;
type Slot = typeof SLOTS_TO_WARM[number];
type SizedPicture = { identity: string; bytes: number };
type ResolveSize = (source: BuiltinThemeKey | 'own', slot: Slot) => SizedPicture | undefined;

export function idlePairFits(base: BuiltinThemeKey, pictures: PictureManifest | undefined, sizeOf: ResolveSize): boolean {
  const sourceOf = (slot: Slot) => {
    if (!pictures) return base;
    const ref = pictures[slot];
    return !ref || Array.isArray(ref) ? undefined : 'from' in ref ? ref.from : 'own' as const;
  };
  const pairSource = sourceOf(CHEER);
  if (!pairSource || pairSource !== sourceOf(CELEBRATE)) return false;
  const assets = new Map<Slot, SizedPicture>();
  for (const slot of SLOTS_TO_WARM) {
    const source = sourceOf(slot);
    if (!source) continue; // An explicit manifest can omit a home slot.
    const asset = sizeOf(source, slot);
    if (!asset || !Number.isSafeInteger(asset.bytes) || asset.bytes <= 0 || asset.bytes > SLOTS[slot].maxBytes) return false;
    assets.set(slot, asset);
  }
  if (assets.get(CHEER)?.identity === assets.get(CELEBRATE)?.identity) return false;
  const distinct = new Map([...assets.values()].map(({ identity, bytes }) => [identity, bytes]));
  return [...distinct.values()].reduce((total, size) => total + size, 0) <= PICTURE_BUDGETS.studentHome;
}

export function publishedIdlePair(ctx: RequestContext, key: string, rev: number, base: BuiltinThemeKey, pictures: PictureManifest | undefined): boolean {
  const owned = new Map((pictures ? revisionAssets(ctx.db, key, rev) : []).map(({ asset, file }) => [asset.slot, { asset, file }]));
  return idlePairFits(base, pictures, (source, slot) => {
    try {
      if (source !== 'own') {
        const info = statSync(new URL(`../../../client/themes/${source}/pictures/${slot}.webp`, import.meta.url));
        return info.isFile() ? { identity: `${source}/${slot}`, bytes: info.size } : undefined;
      }
      const row = owned.get(slot);
      if (!row) return undefined;
      const info = statSync(storagePath(ctx.config, row.file.storageKey));
      return info.isFile() && info.size === row.file.size ? { identity: row.asset.sha256, bytes: info.size } : undefined;
    } catch { return undefined; }
  });
}
