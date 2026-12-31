/**
 * Theme vocabulary shared by the client theme registry, the theme package validator (server, admin
 * preview, MCP) and the generated docs (S14g, D-158). Moved here from `client/themes/types.ts`, which
 * re-exports everything, so existing imports keep working.
 *
 * `TOKEN_DOCS` says what every colour token is for; `scripts/theme-docs.ts` turns it into the token
 * table in docs/THEMING.md (drift-tested). A new token needs an entry (type-checked).
 */

/** Semantic colour tokens, emitted as `--cc-<name>`. Values are colour literals (hex). */
export const COLOR_TOKENS = [
  'bg',
  'surface',
  'surface-2',
  'text',
  'text-muted',
  'border',
  'border-strong',
  'accent',
  'accent-strong',
  'accent-soft',
  'accent-text',
  'focus',
  'success',
  'success-soft',
  'warning',
  'warning-soft',
  'danger',
  'danger-strong',
  'danger-soft',
  'on-strong',
  'overlay',
  'shadow-color',
  // panel behind headings that sit on a theme scene (S17a, D-166); packages may leave it out (= surface)
  'scene-scrim',
  // "visible on the classroom display" banner (PIN-5)
  'display-banner-bg',
  'display-banner-text',
  'display-banner-border',
  // counter depth levels neutral → amber → deeper amber → red (CNT-6), always with numbers + words
  'level-0',
  'level-1',
  'level-2',
  'level-3',
  'level-edge-0',
  'level-edge-1',
  'level-edge-2',
  'level-edge-3',
  // counter colour keys (CNT-12): teachers pick a name, never a raw colour
  'counter-accent',
  'counter-accent-edge',
  'counter-teal',
  'counter-teal-edge',
  'counter-plum',
  'counter-plum-edge',
  'counter-rust',
  'counter-rust-edge',
  'counter-leaf',
  'counter-leaf-edge',
  'counter-berry',
  'counter-berry-edge',
  'segment-on',
  'segment-off',
  'avatar-text',
  // icon accent (menu tiles, illustrations' line work)
  'icon-accent',
  // decorations, background pattern, mascot and illustrations (always subtle)
  'deco-1',
  'deco-2',
  'deco-3',
  'pattern',
  'mascot-body',
  'mascot-belly',
  'mascot-accent',
  'mascot-ink',
  'mascot-cheek',
  'art-sky',
  'art-ground',
  'art-light',
  // avatars and badges (S13c, D-124): named colours, skin tones and hair colours only; never raw colours in specs
  'avatar-red',
  'avatar-orange',
  'avatar-yellow',
  'avatar-green',
  'avatar-teal',
  'avatar-blue',
  'avatar-navy',
  'avatar-purple',
  'avatar-pink',
  'avatar-brown',
  'avatar-grey',
  'avatar-mint',
  'avatar-skin-1',
  'avatar-skin-2',
  'avatar-skin-3',
  'avatar-skin-4',
  'avatar-skin-5',
  'avatar-skin-6',
  'avatar-skin-7',
  'avatar-skin-8',
  'avatar-skin-9',
  'avatar-skin-10',
  'avatar-skin-11',
  'avatar-skin-12',
  'avatar-hair-black',
  'avatar-hair-darkBrown',
  'avatar-hair-brown',
  'avatar-hair-auburn',
  'avatar-hair-ginger',
  'avatar-hair-blonde',
  'avatar-hair-lightBlonde',
  'avatar-hair-grey',
  'avatar-hair-white',
  'avatar-hair-blue',
  'avatar-hair-pink',
  'avatar-hair-purple',
  'avatar-ink',
  'avatar-outline',
  'avatar-white',
  'avatar-blush',
  'badge-bronze',
  'badge-silver',
  'badge-gold',
  'badge-plain',
  'badge-ink',
  'badge-shine',
  // printed QR cards (S13b2, D-120): always pure black on white, the same in every theme
  'print-ink',
  'print-paper',
] as const;
export type ColorToken = (typeof COLOR_TOKENS)[number];
export type ThemeColors = Record<ColorToken, string>;

/** Tokens no theme (built-in or package) may change: printed QR codes scan best as pure black on white (D-120). */
export const FIXED_COLOR_TOKENS = ['print-ink', 'print-paper'] as const satisfies readonly ColorToken[];
export type FixedColorToken = (typeof FIXED_COLOR_TOKENS)[number];
/**
 * The only tokens that may be translucent (`#rrggbbaa`): layers drawn over other colours (dialog dim,
 * shadows, avatar outlines). None of them is in a contrast pair or the avatar check, so every colour
 * whose contrast is checked is opaque `#rrggbb` (test-enforced): a translucent text, surface or focus
 * colour would pass the maths and still be unreadable on screen.
 */
export const TRANSLUCENT_COLOR_TOKENS = ['overlay', 'shadow-color', 'avatar-outline'] as const satisfies readonly ColorToken[];
export const isTranslucentToken = (t: string): boolean => (TRANSLUCENT_COLOR_TOKENS as readonly string[]).includes(t);
/** The colour tokens a theme package lists: every token except the fixed print colours. */
export const PACKAGE_COLOR_TOKENS = COLOR_TOKENS.filter((t): t is Exclude<ColorToken, FixedColorToken> => !(FIXED_COLOR_TOKENS as readonly string[]).includes(t));
export type PackageColorToken = (typeof PACKAGE_COLOR_TOKENS)[number];
export const isColorToken = (v: string): v is ColorToken => (COLOR_TOKENS as readonly string[]).includes(v);
/**
 * Package colour tokens that may be left out (S17a, D-166): their value then comes from another token
 * of the same package (never from the base theme, whose colours may not suit the package's text).
 */
export const DERIVED_PACKAGE_TOKENS = { 'scene-scrim': 'surface' } as const satisfies Partial<Record<PackageColorToken, PackageColorToken>>;
export type DerivedPackageToken = keyof typeof DERIVED_PACKAGE_TOKENS;
export const isDerivedPackageToken = (t: string): t is DerivedPackageToken => Object.hasOwn(DERIVED_PACKAGE_TOKENS, t);

/**
 * Derived-only colour tokens (S56a, D-322): computed from a theme's own colours for every built-in and
 * every package (`derivedOnlyColors` in `art.ts`) and emitted with the other tokens. A built-in may
 * override them in its `tokens.ts` (`ThemeDefinition.derivedTokens`); a package never lists them, so
 * they are not in `COLOR_TOKENS` or `PACKAGE_COLOR_TOKENS` and no package or example changes.
 * - `band`: the classroom top bar's fill (today the surface colour); `text`, `text-muted` and
 *   `accent-strong` (the subject) on it are contrast-checked.
 * - `celebration-scrim`: the whole-screen scrim of a celebration moment (S56c): a dark shade of the
 *   theme's own `bg` (`CELEBRATION_SCRIM`), translucent. Dialog backdrops keep `overlay`; headings on a
 *   scene keep `scene-scrim`.
 */
export const COUNTER_FILLS = ['counter-teal', 'counter-plum', 'counter-rust', 'counter-leaf', 'counter-berry'] as const;
export const DERIVED_ONLY_TOKENS = ['band', 'celebration-scrim', 'accent-strong-text', 'counter-icon-ink'] as const;
export type DerivedOnlyToken = (typeof DERIVED_ONLY_TOKENS)[number];
export type DerivedOnlyColors = Record<DerivedOnlyToken, string>;
/** The scrim formula: `bg` at this OKLCH lightness, its hue kept, chroma capped, shown at this opacity. */
export const CELEBRATION_SCRIM = { lightness: 0.22, maxChroma: 0.04, opacity: 0.55 } as const;
export const DERIVED_ONLY_DOCS: Record<DerivedOnlyToken, TokenDoc> = {
  band: { group: 'page', use: 'Fill of the classroom top bar (derived: the surface colour unless a built-in sets it). Text and hints on it are contrast-checked (S56a).' },
  'celebration-scrim': { group: 'page', use: 'Whole-screen scrim of a celebration moment (derived: a dark shade of bg, translucent; S56a).' },
  'accent-strong-text': { group: 'accent', use: 'Text or icon on accent-strong (derived, not in packages).' },
  'counter-icon-ink': { group: 'counters', use: 'Icon on the five counter fills (derived, at least 3:1).' },
};

export const MASCOT_POSES = ['idle', 'cheer', 'thinking', 'celebrate', 'sleepy'] as const;
export type MascotPose = (typeof MASCOT_POSES)[number];

export const ILLUSTRATIONS = ['lockScreen', 'emptyState', 'threshold', 'startLesson', 'endLesson', 'celebration'] as const;
export type IllustrationName = (typeof ILLUSTRATIONS)[number];

export const MOTIONS = ['celebrate', 'threshold'] as const;
export type MotionName = (typeof MOTIONS)[number];

/**
 * The theme sound pack (S13b, D-110): one short synthesized cue per classroom event. Every theme
 * fills all of them (usually with `makeSoundPack`); the SoundManager plays them with the class
 * volume, priorities and ducking. Callers name the event, never a sound.
 */
export const SOUND_EVENTS = [
  'tap',
  'undo',
  'stageChange',
  'timeUp',
  'thresholdReached',
  'assistantCheck',
  'groupShuffle',
  'secretDrumroll',
  'secretReveal',
  'fanfare',
  'clapping',
  'fireworks',
  'pointAwarded',
  'softChime',
  // S14a (D-145)
  'lessonStart',
  'lessonEnd',
  'timerStart',
  'groupMove',
  'achievementGiven',
  'soundTest',
] as const;
export type SoundEvent = (typeof SOUND_EVENTS)[number];

/**
 * Instrument styles (S17b, D-168): how a theme's tone notes are voiced. `tones` is the plain
 * oscillator of S13b (the default); the others are app-defined partials and envelopes
 * (`SOUND_VOICES` in sound.ts). Synthesized only, no audio files.
 */
export const SOUND_STYLES = ['tones', 'bells', 'marimba', 'chimes', 'musicBox'] as const;
export type SoundStyle = (typeof SOUND_STYLES)[number];

/** A short synthesized note (WebAudio): no audio files are shipped. */
export interface ToneNote {
  /** Frequency in Hz (for 'noise': the centre of the band-pass filter). */
  freq: number;
  /** Optional glide: the frequency reached at the end of the note. */
  to?: number;
  /** Start offset in ms. */
  at: number;
  /** Length in ms. */
  dur: number;
  /** 'noise' is filtered white noise (claps, drum rolls, firework crackle). */
  type: 'sine' | 'triangle' | 'square' | 'noise';
  /** Peak gain 0..0.3 (gentle); scaled by the class volume. */
  gain: number;
  /**
   * Instrument style of a tone note (S17b): set by `makeSoundPack` from the theme's `style`, never
   * written in a package (its overrides take the theme's style). Absent = `tones`.
   */
  voice?: SoundStyle;
}
export type SoundSpec = readonly ToneNote[];
export type ThemeSoundPack = Record<SoundEvent, SoundSpec>;

/** Groups of the token table in docs/THEMING.md. */
export const TOKEN_GROUPS = {
  page: 'Page, cards and text',
  accent: 'Accent, focus and status',
  banner: 'Display banner (PIN-5)',
  levels: 'Counter levels (CNT-6)',
  counters: 'Counter colours (CNT-12)',
  art: 'Icons, decoration, mascot and illustrations',
  avatars: 'Avatars (S13c)',
  badges: 'Achievements (S13c)',
  print: 'Printed cards (fixed)',
} as const;
export type TokenGroup = keyof typeof TOKEN_GROUPS;

export interface TokenDoc {
  group: TokenGroup;
  use: string;
}

const counterDoc = <N extends string>(name: N) =>
  ({
    [`counter-${name}`]: { group: 'counters', use: `Counter colour "${name}": bar segments and the counter's chip.` },
    [`counter-${name}-edge`]: { group: 'counters', use: `Edge and pressed state of counter colour "${name}".` },
  }) as Record<`counter-${N}` | `counter-${N}-edge`, TokenDoc>;
const AVATAR_COLOURS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'navy', 'purple', 'pink', 'brown', 'grey', 'mint'] as const;
const HAIR = ['black', 'darkBrown', 'brown', 'auburn', 'ginger', 'blonde', 'lightBlonde', 'grey', 'white', 'blue', 'pink', 'purple'] as const;

/** What every colour token is for (the generated token table). */
export const TOKEN_DOCS: Record<ColorToken, TokenDoc> = {
  bg: { group: 'page', use: 'Page background. Classroom text on it needs 7:1 (AAA).' },
  surface: { group: 'page', use: 'Cards, dialogs and inputs. Classroom text on it needs 7:1 (AAA).' },
  'surface-2': { group: 'page', use: 'Secondary surfaces: table stripes, panels inside cards, the empty counter segment.' },
  text: { group: 'page', use: 'Body and classroom text.' },
  'text-muted': { group: 'page', use: 'Hints and secondary text (4.5:1 on bg, surface and surface-2).' },
  border: { group: 'page', use: 'Quiet dividers and card outlines (decorative, no contrast rule).' },
  'border-strong': { group: 'page', use: 'Borders of inputs and controls (3:1 on surface).' },
  accent: { group: 'accent', use: 'Primary buttons, selected states, links; the default counter colour and bar segment.' },
  'accent-strong': { group: 'accent', use: 'Pressed primary buttons and accent text on the page and cards.' },
  'accent-soft': { group: 'accent', use: 'Selected rows, active navigation, soft accent backgrounds.' },
  'accent-text': { group: 'accent', use: 'Text on accent (primary button labels and student tile icons).' },
  focus: { group: 'accent', use: 'Keyboard focus ring (3:1 on bg and surface).' },
  success: { group: 'accent', use: 'Success text and chips.' },
  'success-soft': { group: 'accent', use: 'Success alert background.' },
  warning: { group: 'accent', use: 'Warning text and icons.' },
  'warning-soft': { group: 'accent', use: 'Warning alert background.' },
  danger: { group: 'accent', use: 'Error text and destructive buttons.' },
  'danger-strong': { group: 'accent', use: 'Pressed destructive buttons.' },
  'danger-soft': { group: 'accent', use: 'Error alert background.' },
  'on-strong': { group: 'accent', use: 'Text on danger and success fills.' },
  overlay: { group: 'page', use: 'Dim layer behind dialogs (usually translucent, #rrggbbaa).' },
  'shadow-color': { group: 'page', use: 'Colour of card and dialog shadows (usually translucent).' },
  'scene-scrim': { group: 'page', use: 'Panel behind headings and text that sit on a theme scene (S17a). Classroom text on it needs 7:1 (AAA). Optional in packages: then the package surface.' },
  'display-banner-bg': { group: 'banner', use: 'Background of the "visible on the classroom display" banner.' },
  'display-banner-text': { group: 'banner', use: 'Text of the display banner (4.5:1 on its background).' },
  'display-banner-border': { group: 'banner', use: 'Border of the display banner.' },
  'level-0': { group: 'levels', use: 'Student card level 0 (no reminders): neutral.' },
  'level-1': { group: 'levels', use: 'Student card level 1: light amber. Never alone: the meter on a classroom card fills one of three squares per level (a "!" at level 3) and names the level for screen readers; the word is shown on no screen.' },
  'level-2': { group: 'levels', use: 'Student card level 2: deeper amber.' },
  'level-3': { group: 'levels', use: 'Student card level 3: soft red.' },
  'level-edge-0': { group: 'levels', use: 'Edge of a level 0 card.' },
  'level-edge-1': { group: 'levels', use: 'Edge of a level 1 card.' },
  'level-edge-2': { group: 'levels', use: 'Edge of a level 2 card.' },
  'level-edge-3': { group: 'levels', use: 'Edge of a level 3 card.' },
  ...counterDoc('accent'),
  ...counterDoc('teal'),
  ...counterDoc('plum'),
  ...counterDoc('rust'),
  ...counterDoc('leaf'),
  ...counterDoc('berry'),
  'segment-on': { group: 'counters', use: 'Filled segment of the class counter bar (3:1 on surface).' },
  'segment-off': { group: 'counters', use: 'Empty segment of the class counter bar.' },
  'avatar-text': { group: 'avatars', use: 'Initials on generated avatar circles (checked over every hue).' },
  'icon-accent': { group: 'art', use: 'Menu tile icons and line work in illustrations (3:1 on surface).' },
  'deco-1': { group: 'art', use: 'Decoration colour 1: the frame line of some themes (an outline trim may name it).' },
  'deco-2': { group: 'art', use: 'Decoration colour 2: the moon of the weather picture; an outline trim may name it.' },
  'deco-3': { group: 'art', use: 'Decoration colour 3: an outline trim may name it.' },
  pattern: { group: 'art', use: 'Kept in the format; nothing draws it (the pattern is a picture of the theme).' },
  'mascot-body': { group: 'art', use: 'Kept in the format; nothing draws it (a mascot is a picture with its own colours).' },
  'mascot-belly': { group: 'art', use: 'Kept in the format, like mascot-body.' },
  'mascot-accent': { group: 'art', use: 'Kept in the format, like mascot-body.' },
  'mascot-ink': { group: 'art', use: 'Kept in the format, like mascot-body.' },
  'mascot-cheek': { group: 'art', use: 'Kept in the format, like mascot-body.' },
  'art-sky': { group: 'art', use: 'Kept in the format; nothing draws it (illustrations are pictures).' },
  'art-ground': { group: 'art', use: 'Kept in the format, like art-sky.' },
  'art-light': { group: 'art', use: 'Kept in the format, like art-sky.' },
  ...(Object.fromEntries(AVATAR_COLOURS.map((c) => [`avatar-${c}`, { group: 'avatars', use: `Avatar colour "${c}" (clothes, creature bodies, backgrounds).` }])) as Record<`avatar-${(typeof AVATAR_COLOURS)[number]}`, TokenDoc>),
  ...(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`avatar-skin-${i + 1}`, { group: 'avatars', use: `Skin tone ${i + 1} of 12 (keep the 12 a wide, realistic range, light to dark).` }])) as Record<Extract<ColorToken, `avatar-skin-${string}`>, TokenDoc>),
  ...(Object.fromEntries(HAIR.map((h) => [`avatar-hair-${h}`, { group: 'avatars', use: `Hair colour "${h}".` }])) as Record<`avatar-hair-${(typeof HAIR)[number]}`, TokenDoc>),
  'avatar-ink': { group: 'avatars', use: 'Kept in the format with its contrast rule; the avatar pictures bring their own faces.' },
  'avatar-outline': { group: 'avatars', use: 'Thin outline of the colour choices in the avatar creator (usually translucent).' },
  'avatar-white': { group: 'avatars', use: 'Light veil behind an avatar whose colour blends with its background.' },
  'avatar-blush': { group: 'avatars', use: 'Cheeks of the drawn check-in faces.' },
  'badge-bronze': { group: 'badges', use: 'Bronze achievement frame.' },
  'badge-silver': { group: 'badges', use: 'Silver achievement frame.' },
  'badge-gold': { group: 'badges', use: 'Gold achievement frame.' },
  'badge-plain': { group: 'badges', use: 'Special (untiered) achievement frame.' },
  'badge-ink': { group: 'badges', use: 'Achievement glyph and outline (3:1 on every frame fill).' },
  'badge-shine': { group: 'badges', use: 'Kept in the format; nothing draws it.' },
  'print-ink': { group: 'print', use: 'Printed QR codes and cut lines: always black, the same in every theme (D-120).' },
  'print-paper': { group: 'print', use: 'Printed card paper: always white, the same in every theme (D-120).' },
};
