import { z } from 'zod';
import { LookPath, lookChanges, LookSettings } from '../../../../shared/themePackage/customLook.ts';
import type { LookEdit, LookState } from '../../../../shared/contracts/themeLooks.ts';
import { claimLookTab } from '../../../lib/lookTab.ts';

export type SavedLook = z.infer<typeof LookState>;
export type EditInput = z.infer<typeof LookEdit>;
const Snapshot = z.object({ look: LookSettings, pins: z.array(LookPath) });
export type Snapshot = z.infer<typeof Snapshot>;
const Raw = z.array(z.object({ path: LookPath, value: z.unknown().optional() })).max(256);
const Stored = z.object({ version: z.number(), base: Snapshot, draft: Snapshot, raw: Raw.optional() });
export type Pending = Omit<z.infer<typeof Stored>, 'raw'> & { committed?: Snapshot | undefined };

export function atPath(value: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) =>
    node && typeof node === 'object' && Object.hasOwn(node, key) ? (node as Record<string, unknown>)[key] : undefined, value);
}

export function setAtPath<T>(source: T, path: string, value: unknown): T {
  const [key, ...tail] = path.split('.');
  if (!key || ['__proto__', 'prototype', 'constructor'].includes(key)) return source;
  const copy: Record<string, unknown> = { ...(source as Record<string, unknown>) };
  if (tail.length) copy[key] = setAtPath(copy[key], tail.join('.'), value);
  else if (value === undefined) delete copy[key];
  else copy[key] = value;
  return copy as T;
}

export function sameSnapshot(a: Snapshot, b: Snapshot) {
  return !lookChanges(a.look, b.look).length && a.pins.length === b.pins.length && a.pins.every((pin) => b.pins.includes(pin));
}

export function editOf(saved: SavedLook, draft: Snapshot): EditInput {
  return { id: saved.id, version: saved.version, edit: { kind: 'set',
    look: draft.look, pins: draft.pins, releasePins: saved.pins.filter((pin) => !draft.pins.includes(pin)) } };
}

/** Reapply only this tab's changes; never overwrite a whole newer look with an old snapshot. */
export function reapply({ base, draft }: Pending, latest: Snapshot): Snapshot {
  let look = latest.look;
  for (const path of lookChanges(base.look, draft.look)) look = setAtPath(look, path, atPath(draft.look, path));
  return { look, pins: [...new Set([
    ...latest.pins.filter((pin) => !base.pins.includes(pin) || draft.pins.includes(pin)),
    ...draft.pins.filter((pin) => !base.pins.includes(pin)),
  ])] };
}

export function readDraft(key: string): Pending | null {
  try {
    const parsed = Stored.safeParse(JSON.parse(sessionStorage.getItem(key) ?? 'null'));
    if (!parsed.success) return null;
    const { raw, ...pending } = parsed.data;
    if (!raw?.length) return pending;
    return { ...pending, committed: pending.draft, draft: { ...pending.draft,
      look: raw.reduce((look, { path, value }) => setAtPath(look, path, value), pending.draft.look) } };
  } catch { return null; }
}

export function keepDraft(key: string, pending: Pending | null) {
  try {
    if (pending) {
      const committed = pending.committed ?? pending.draft;
      const raw = lookChanges(committed.look, pending.draft.look).map((path) => ({ path, value: atPath(pending.draft.look, path) }));
      claimLookTab();
      sessionStorage.setItem(key, JSON.stringify({ version: pending.version, base: pending.base,
        draft: { look: committed.look, pins: pending.draft.pins }, ...(raw.length ? { raw } : {}) }));
    } else sessionStorage.removeItem(key);
    return true;
  } catch { return false; }
}
