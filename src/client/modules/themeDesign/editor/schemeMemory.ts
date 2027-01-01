import { lookChanges, LookSettings } from '../../../../shared/themePackage/customLook.ts';
import { z } from 'zod';
import { claimLookTab } from '../../../lib/lookTab.ts';

const Palette = LookSettings.pick({ colors: true, scheme: true });
type Palette = z.infer<typeof Palette>;
const Pair = z.object({ before: Palette, after: Palette });

/** A round trip is reversible across autosave/reload, but not across an intervening colour edit. */
export function priorPalette(key: string, current: Palette, scheme: 'light' | 'dark'): Palette | undefined {
  try {
    const pair = Pair.safeParse(JSON.parse(sessionStorage.getItem(key) ?? 'null')).data;
    if (pair && (pair.before.scheme ?? 'light') === scheme && pair.after.scheme === current.scheme &&
      !lookChanges(pair.after.colors, current.colors).length) return pair.before;
  } catch { /* Tab storage may not be available. */ }
}
export function keepPalette(key: string, before: Palette, after: Palette) {
  try {
    const palette = ({ colors, scheme }: Palette) => ({ colors, scheme });
    if (!key) return;
    claimLookTab();
    sessionStorage.setItem(key, JSON.stringify({ before: palette(before), after: palette(after) }));
  } catch { /* An unsaved setting can still be undone in the open editor. */ }
}
export function forgetPalette(key: string) {
  try { sessionStorage.removeItem(key); } catch { /* Storage disabled. */ }
}
