/**
 * Hidden skeletons of the coming built-in themes (S56g, D-321). A skeleton has everything a theme needs
 * except its look: names, a full validated palette, typography, shape, motion and its own sounds, but no
 * pictures, no frame, no scene and no `art.tsx`. Its art slots are empty (never another theme's art), and
 * without `pictures` the v2 engine draws nothing for it. `SKELETON_KEYS` (shared/themes.ts) keeps it out
 * of every picker, and the registry draws it only under `drawnKey`. The S57 stage of a theme replaces its `index.ts` with the real definition.
 */
import type { BuiltinThemeKey } from '../../shared/themes.ts';
import type { ThemeDefinition } from './types.ts';

/** An empty art slot. */
const Nothing = () => null;

type Own = Pick<ThemeDefinition, 'colors' | 'typography' | 'shape' | 'avatar' | 'icons' | 'patternOpacity' | 'motion' | 'sounds' | 'soundParams' | 'celebration' | 'sets' | 'derivedTokens'>;

export function skeletonTheme(key: BuiltinThemeKey, own: Own): ThemeDefinition {
  return {
    key,
    labelKey: `theme.${key}`,
    descriptionKey: `theme.${key}.description`,
    mascotNameKey: `theme.${key}.mascot`,
    level: 'calm',
    decoOpacity: 0,
    patternSize: 40,
    Mascot: Nothing,
    Decoration: Nothing,
    Pattern: Nothing,
    illustrations: { lockScreen: Nothing, emptyState: Nothing, threshold: Nothing, startLesson: Nothing, endLesson: Nothing, celebration: Nothing },
    ...own,
  };
}
