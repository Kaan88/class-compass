/**
 * Theme keys (SX, D-070; open keys since S14g, D-158).
 * - `THEME_KEYS` lists the **built-in** themes. The client theme registry
 *   (`src/client/themes/registry.ts`) must define exactly these keys (type- and test-enforced), so a
 *   new built-in theme becomes selectable everywhere (admin class editor, teacher preview, catalogue,
 *   e2e/axe loops) by adding one key here plus its theme folder. Labels are the i18n keys
 *   `theme.<key>` (test-enforced in en + tr).
 * - Since S14g a class (and the Super Speakers board) may also use an **imported theme package**
 *   whose key is a slug (`THEME_SLUG`). `classes.theme` is therefore an open string: the contract
 *   checks the slug shape, the server checks that it is usable (`assertThemeUsable`: built-in or an
 *   enabled package) and reads fall back to `DEFAULT_THEME` when a package is disabled.
 * - A **finished** built-in wins over a stored package of the same key (S56g, D-321, `builtinWins`): the
 *   package is ignored for reads and writes, and nothing done to it moves a class or the board. While
 *   the key is a hidden skeleton, a package already stored under it stays an ordinary imported theme.
 */
export const THEME_KEYS = ['explorer', 'animals', 'classroom', 'deepsea', 'football', 'arena', 'popstage', 'strawberry-milk'] as const;
/** A built-in theme key. */
export type BuiltinThemeKey = (typeof THEME_KEYS)[number];
/** Any theme key: a built-in key or the slug of an imported theme package. */
export type ThemeKey = string;
/** Theme of new classes and of every screen outside a class (sign-in, teacher area). */
export const DEFAULT_THEME: BuiltinThemeKey = 'classroom';
/** Is this a built-in theme key? */
export const isThemeKey = (v: string): v is BuiltinThemeKey => (THEME_KEYS as readonly string[]).includes(v);
export const isBuiltinTheme = isThemeKey;

/**
 * Built-in keys registered early as hidden skeletons (S56g, D-321): the key, its names and a full
 * validated palette exist, the pictures and frames do not. A skeleton is in no picker, is refused for
 * every write, is left out of the AI tools' key lists, and a class that stores its key shows the default
 * theme, unless the school has an imported theme stored under the key: that one is used as before. The
 * S57 stage that finishes a theme deletes its line here; nothing else makes it selectable, and from then
 * on the built-in wins over such a package (`builtinWins`).
 */
export const SKELETON_KEYS: readonly BuiltinThemeKey[] = [
  'deepsea',
  'football',
  'arena',
  'popstage',
  'strawberry-milk',
];
/** Is this a built-in theme that is still a hidden skeleton? */
export const isSkeletonTheme = (v: string): boolean => (SKELETON_KEYS as readonly string[]).includes(v);
/** The built-in themes people and AI tools may choose or build on: every key that is not a skeleton. */
export const SELECTABLE_THEME_KEYS = THEME_KEYS.filter((k) => !isSkeletonTheme(k)) as [BuiltinThemeKey, ...BuiltinThemeKey[]];
/** Is this a built-in theme that may be chosen? */
export const isSelectableTheme = (v: string): v is BuiltinThemeKey => isThemeKey(v) && !isSkeletonTheme(v);
/**
 * The one rule for a key that is both a built-in's and a stored package's (S56g, D-321), on the server and
 * the client: a finished built-in wins and the package is ignored; a skeleton does not, so the package is
 * used like any imported theme. A new package may take neither key (`KEY_BUILTIN`).
 */
export const builtinWins = (v: string): v is BuiltinThemeKey => isSelectableTheme(v);
/**
 * The key a built-in is drawn under in the catalogue, the review tool and the tests: a skeleton has a key of
 * its own there (the double hyphen is refused by `THEME_SLUG`, so no class can store it), because its plain
 * key means "the imported theme of this key, else the default" on every screen. Any other key is unchanged.
 */
export const drawnKey = (key: string): string => (isSkeletonTheme(key) ? `cc-skeleton--${key}` : key);
export const themeLabelKey = (key: BuiltinThemeKey) => `theme.${key}` as const;

/**
 * Shape of every theme key: 3–32 characters, lower-case letters, digits and single hyphens, starting
 * with a letter. Theme keys end up in CSS selectors and keyframe names, so nothing else is allowed.
 */
export const THEME_SLUG = /^[a-z](?:[a-z0-9]|-(?=[a-z0-9])){2,31}$/u;
export const isThemeSlug = (v: string): boolean => THEME_SLUG.test(v);
