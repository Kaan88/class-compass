/**
 * Simple look (S56f, D-330, THM-7): a class Display switch that tones its theme down to the Calm
 * decoration level on the classroom board and on its students' pages.
 *
 * Until S58a removes the old themes, the switch changes only picture themes: a definition with a
 * `pictures` map (the interim rule S56a writes as D-320). An old theme (and every imported package) draws exactly as it
 * always has, at any level, so the switch would do nothing for it and stays hidden. The stored value is
 * kept either way: a class that switched it on keeps it when its theme changes.
 */
import type { ThemeDefinition } from './types.ts';

export function simpleLookApplies(def: ThemeDefinition): boolean {
  return 'pictures' in def && def.pictures !== undefined && def.pictures !== null;
}
