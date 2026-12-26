/**
 * The two states of a built-in key that a school has already imported a theme under (S56g, D-321): a hidden
 * skeleton, or finished. A test file sets the state itself, so deleting a line from `SKELETON_KEYS` (S57)
 * neither breaks these tests nor leaves one state untested:
 *
 *   vi.mock('../../src/shared/themes.ts', async (load) => (await import('../theme-state.ts')).themeState(await load(), 'strawberry-milk', 'finished'));
 */
import type * as Themes from '../src/shared/themes.ts';

export function themeState(real: unknown, key: Themes.BuiltinThemeKey, state: 'skeleton' | 'finished'): typeof Themes {
  const m = real as typeof Themes;
  // The module's own list, so its functions see the change too.
  const list = m.SKELETON_KEYS as Themes.BuiltinThemeKey[];
  const at = list.indexOf(key);
  if (state === 'finished' && at >= 0) list.splice(at, 1);
  if (state === 'skeleton' && at < 0) list.push(key);
  return { ...m, SELECTABLE_THEME_KEYS: m.THEME_KEYS.filter((k) => !m.isSkeletonTheme(k)) as typeof m.SELECTABLE_THEME_KEYS };
}
