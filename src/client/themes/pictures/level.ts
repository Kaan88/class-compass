/** SPIKE: decoration level and frame option of a picture theme (the screenshot script overrides them through localStorage). */
import type { ThemePictures } from '../types.ts';

export type DecoLevel = 'calm' | 'balanced' | 'full';

const read = (k: string): string | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(k);
  } catch {
    return null;
  }
};

export function decoLevel(p: Pick<ThemePictures, 'level'> | undefined): DecoLevel {
  if (!p) return 'full';
  const v = read('cc.spike.level');
  return v === 'calm' || v === 'balanced' || v === 'full' ? v : p.level;
}

export function glassOn(p: Pick<ThemePictures, 'glass'> | undefined): boolean {
  const v = read('cc.spike.glass');
  return v === '1' ? true : v === '0' ? false : Boolean(p?.glass);
}
