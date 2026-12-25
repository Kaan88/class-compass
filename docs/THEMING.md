# Theming guide (for agents and developers)

How the classroom looks and sounds, and how to change it safely. Written so an AI agent can make a
new theme, a theme package, a new sound cue or a new celebration in one pass. Decisions: D-070
(theme registry), D-105 (teachers choose their class display), D-110 (sound packs, SoundManager,
celebrations), D-145 (unlock, loudness, sound status), D-146 (redrawn creatures), D-158 (theme
packages: import, preview, enable), D-159 (AI guidelines, this guide).
For adding a built-in theme step by step (scaffold, checklist) see [EXTENDING.md](EXTENDING.md#add-a-theme).
Agents: start with [AGENTS.md](../AGENTS.md).

## Two ways to make a theme

| | Built-in theme | Theme package (S14g) |
|---|---|---|
| What it is | TypeScript in `src/client/themes/<key>/` | One JSON file ([schema](theme-package.schema.json), [example](examples/ocean.theme.json)) |
| Who adds it | A developer, with a release | An administrator on **Admin → Themes**, no release |
| Art | React SVG components (`art.tsx`) | Strict SVG fragments, drawn as a sanitised tree; missing art comes from a base theme |
| Motion, fonts, shadows | Keyframes and CSS values from the shared presets | Preset **names** only |
| Sounds | `themeSounds(params, overrides)` | The same parameters, instrument style and overrides as data |
| Checked by | `npm run check` (tests) | The shared validator, on import and before it is enabled |

Both end up as the same `ThemeDefinition` at run time, use the same tokens and pass the same limits.
Start a package from **Export** of the closest theme on Admin → Themes: every field is filled in.

## The model in one paragraph

A theme is **one `ThemeDefinition` object** (`src/client/themes/types.ts`). A built-in theme lives in
its own folder `src/client/themes/<key>/`, listed in `src/client/themes/registry.ts` and in
`THEME_KEYS` (`src/shared/themes.ts`); an imported package is turned into the same object by
`definitionFromPackage` (`src/client/themes/custom.tsx`). It fills every slot: colour tokens,
typography, shape, avatar, icons, mascot (5 poses), decoration, pattern, 6 illustrations, 2 motions,
a **sound pack** and **celebration colours**. Components never branch on the theme key: they use CSS
variables (`var(--cc-*)`) and the helpers in `src/client/themes/index.tsx`. A theme changes how things
look and sound, never what they mean (THM-3).

## Where the active theme comes from

| Screen | Theme |
|---|---|
| Classroom display | the class's `theme` (set by its teachers in Class settings, or by an admin) |
| Student page | the theme of the student's first class |
| Super Speakers board and scorer app | the board theme in Admin → Super Speakers |
| Teacher and admin pages, sign-in | `DEFAULT_THEME` |
| Previews, catalogue, Admin → Themes | the nearest `ThemeProvider` / `ThemeScope` |

`setDisplay()` (`src/client/lib/display.ts`) holds the classroom's display state: theme, the class
switches (animations, sounds), the device sound switch, the class volume and the time's-up choice.

**Theme keys are open strings (D-158).** A class or the board stores a built-in key or the slug of an
imported package. Writes go through `assertThemeUsable(db, key)` (built-in, or a package that is
**enabled**; else 400 `THEME_NOT_AVAILABLE`); reads go through `effectiveTheme(db, key)`, which gives
`DEFAULT_THEME` for a package that is a draft, disabled or deleted. On the client `themeOf(key)` falls
back the same way, and `installThemeStyles()` loads the package the display needs from
`GET /api/themes/custom/:key` (public, enabled only, also served on the Super Speakers host). It
re-checks that package with its ETag (304 when unchanged) when the display changes, when the page
becomes visible and every five minutes, at most every 30 s, so a **replaced** package reaches open
screens without a reload; the Super Speakers board also gets a change signal (its version includes the
package's revision). Deleting a package moves its classes and the board to `DEFAULT_THEME` (audited);
disabling keeps their choice. Editors therefore receive the **stored** choice: the admin class editor
and the Super Speakers settings read `theme` as stored plus `themeAvailable`, the teacher's contexts
carry `chosenTheme` next to the shown `theme`, and the pickers (`ThemePicker switchedOff`) say the
choice is switched off instead of ticking the default. Forms send `theme` only when it was changed, and
the server writes it only when it differs from the stored key, so saving other fields never replaces it.

## Slots and limits (test-enforced in `tests/client/themes.test.tsx` and by the package validator)

| Slot | Rules |
|---|---|
| `colors` | Every `COLOR_TOKENS` entry, hex `#rrggbb`; only `overlay`, `shadow-color` and `avatar-outline` (`TRANSLUCENT_COLOR_TOKENS`, in no contrast pair) may be `#rrggbbaa`. A translucent colour in a pair counts as 1:1. WCAG pairs from `shared/themePackage/contrast.ts` (AA body, AAA classroom text, 3:1 UI). Literals only in `base.ts` and `<theme>/tokens.ts` (or in a package). |
| `Mascot` | Five poses `idle`, `cheer`, `thinking`, `celebrate`, `sleepy`, all different. Built-in themes: five transparent WebP pictures (512×512) in `src/client/themes/mascots/` (Explorer's in its own `pictures/` folder, S57a), set as `mascotPictures` plus a `Mascot` body drawing them as an SVG `<image>` (S52, D-305); the pictures keep their own colours and ignore `mascot-*`. A package brings SVG instead: 100×100, coloured with `var(--cc-mascot-*)`. |
| `illustrations` | 200×140, decorative. The lock screen art must not hint at the page behind it. |
| `motion` | `celebrate`, `threshold`: a preset from `shared/themePackage/motion.ts`, played once; `reduced` is the shared fade. |
| `sounds` | A full `ThemeSoundPack` (one cue per event below) or `null` (silent theme), checked by `soundPackProblems`. |
| `celebration.colors` | 2–8 colour tokens used for the fireworks (read from the CSS variables at run time). |
| `colors` → avatars (S13c) | `avatar-<colour>` (12 catalogue colours), `avatar-skin-1`…`avatar-skin-12`, `avatar-hair-<colour>`, `avatar-ink`, `avatar-outline`, `avatar-white`, `avatar-blush`. Every avatar part is drawn with these, so a theme restyles all 120+ ready-made avatars and every creator combination by changing tokens. Keep the 12 skin tones a wide, realistic range. |
| `colors` → badges (S13c) | `badge-bronze`, `badge-silver`, `badge-gold`, `badge-plain` (frame fills), `badge-ink` (glyph and outline, ≥ 3:1 on every fill, test-enforced) and `badge-shine`. The tier is always also shown by frame shape (circle, hexagon, rosette, rounded square) and written as a word, never colour alone. |

### Limits

Quoted from `src/shared/themePackage/limits.ts` (the tests and the package validator use the same
numbers; loosening one is a decision in DECISIONS.md):

<!-- BEGIN GENERATED limits (npm run docs:theming; do not edit by hand) -->

| What | Limit |
|---|---|
| Package file | ≤ 512 KB; names ≤ 40 characters, descriptions ≤ 160; at most 30 imported themes per school |
| One SVG picture | ≤ 400 elements, ≤ 20 KB, groups nested ≤ 12 deep |
| Decoration / pattern opacity | ≤ 0.6 / ≤ 0.15 (≤ 0.3 for a built-in picture theme's tile, contrast measured on it); pattern tile 8–400 px |
| Motion | 150–1500 ms, plays once, opacity turns at most 1×; reduced motion = fade only |
| Sound cue length | ≤ 1200 ms; secretDrumroll, clapping, fireworks, fanfare, timeUp ≤ 2500 ms; ≤ 64 notes |
| Sound note | gain ≤ 0.3; tones 150–2500 Hz (a glide may end at ≤ 3000 Hz); noise band ≤ 5000 Hz |
| Loudness | a tap at class volume 80 peaks between -12 and -6 dBFS; no cue reaches 0 dBFS at volume 100 |
| Sound parameters | root 150–1000 Hz, gain 0.05–0.2, tempo 0.5–2 |
| Sound style (S17b) | `tones`, `bells`, `marimba`, `chimes`, `musicBox` (default `tones`); app-defined partials whose gains add up to the note gain, inside the note; partials above 8000 Hz are left out |
| Typography | weights 400–900; letter-spacing -0.05–0.1 em; system font presets only |
| Shape | radius 0–2 rem (small 0–1.5 rem); borders 1–4 px (strong 1–6 px); shadow presets only |
| Icons and avatars | icon stroke 1.5–3; avatar saturation 0–100 %, lightness 10–90 % |
| Celebration colours | 2–8 colour tokens |
| Scene (S17a) | 1–3 layers; each ≤ 1500 elements, ≤ 60 KB, groups nested ≤ 12 deep; opacity 0.3–1; maxHeightVh 20–100 |
| Frames (S17a) | presets only; trimColors 2–3 colour tokens, cornerColors 1–3 |
| Ambient (S17a) | density 10–150 particles on 1920×1080 (fewer on smaller screens); ≤ 30 frames a second; one still frame without full motion |
| Sets (S17a) | avatarFamiliesFirst 0–4 families |

<!-- END GENERATED limits -->

### Badge icons and avatars (S13c, D-124, D-125)

- **Add a badge icon:** add the key to `BADGE_ICONS` (`src/shared/achievements.ts`) and its 24×24 single-path glyph to `GLYPHS` (`src/client/achievements/icons.tsx`); the Record type and `tests/client/avatars-badges.test.tsx` make sure every key has a distinct glyph. Draw it yourself in the same line style (round caps, 1.8 stroke); never copy an icon set.
- **Add an avatar part:** add the option to `PERSON_PARTS` / `CREATURE_PARTS` (and `OPTION_NAMES` in EN and TR for the accessible name) in `src/shared/avatars.ts`, then add its layer pictures to the art set and rebuild `src/client/avatars/layers/` and `layers.json` with `npm run gen:avatar-layers -- <folder>` (S53, D-309: the avatars are composed from pictures; the folder's `manifest.json` says which layers a spec draws and where). Colours stay `--cc-avatar-*` tokens (multiplied onto grey layers). The server validates specs against the same catalogue, so an unknown value is refused until it is added there. An option can unlock with a default badge through `AVATAR_UNLOCKS`.
- **Creature faces (S14a, D-146; S53, D-309):** the manifest (`layers.json`, `species`) says where each species' eyes, mouth, hat, headphones, scarf, medal and backpack go (anchors, scale, rotation) and which mouth family it has (`person`, `beak`, `jaw`, `muzzle`, `snout-small`, `snout-fangs`); layers that belong in front of a hat (ears, horns, the unicorn mane) are simply later in draw order.
- **Readable, fair faces and frozen defaults (S17c, D-169; the faces are pictures since S53, D-312):** the art draws its own eyes and mouths with colours per skin tone, so `avatar-ink`, `avatar-outline` and `avatar-blush` no longer draw avatar features (they stay valid tokens; `avatar-white` is the veil over a background that blends with the body). The package validator keeps its rule: When you change avatar colours, keep `avatar-ink` or `avatar-white` at **3:1 or more** against every `avatar-<colour>` and `avatar-skin-*`, and the two against each other (`avatarFeatureFailures` in `src/shared/themePackage/contrast.ts`: the package validator reports every avatar colour or skin tone that breaks it as a `CONTRAST` error on `colors.avatar-ink`, `preview_theme` shows the worst body, and `tests/client/theme-package-avatar-features.test.ts` checks the rule on the built-in themes and the Snow Day example; S21a, D-173). A body on a background of the same or a near colour (`AVATAR_NEAR_COLOURS`) gets a light white veil over the background. Catalogue keys are only ever added (a child's stored avatar must stay valid); `generatedAvatar` and `READY_MADE` come from the frozen v1 lists in `src/shared/avatarDefaults.ts`, so a new family or option never changes anybody's default avatar. `/dev/avatars` and `e2e/avatar-sheets.spec.ts` draw review sheets of every species in every colour.
- **Themes choose and recolour the built-in art sets; they do not bring their own badge or avatar art** (owner decision in the S17 plan, `docs/design/2026-11-11-theme-engine.md` → "Art sets", 2026-11-09; D-191). A theme draws a frame around the achievement art (`sets.achievementFrame`), puts avatar families first (`sets.avatarFamiliesFirst`), borrows a built-in mascot (`sets.mascotFrom`; S17a, see [Scenes, frames, ambient and sets](#scenes-frames-ambient-and-sets-s17a-d-166)) and changes badges and avatars through the tokens above. Theme-specific badge glyph variants and theme-supplied avatar families or parts (custom SVG) are out of scope: a child's badges and stored avatar look the same in every theme, and new glyphs, families or parts are added to the built-in catalogue for every theme (`GLYPHS` in `client/achievements/icons.tsx`, `AvatarArt.tsx`, the frozen keys above).

## Palette design and contrast

Design the palette in this order; the validator and `tests/client/themes.test.tsx` check every pair.

1. **Page and cards.** `bg`, `surface` and `text` first: classroom text must reach **7:1** on both
   (it is read from the back of the room). `surface-2` and `accent-soft` carry text at 4.5:1.
   `text-muted` needs 4.5:1 on `bg`, `surface` and `surface-2`.
2. **Accent.** `accent` and `accent-strong` carry `accent-text` (button labels) at 4.5:1;
   `accent-strong` is also link text on `bg`, `surface` and `accent-soft` (4.5:1). Pick the accent
   from the theme's world (sea blue, map teal), not a new meaning.
3. **Status.** `success`, `warning`, `danger` keep their meanings in every theme (green, amber, red
   family) and reach 4.5:1 on `surface` and on their `-soft` backgrounds. Status is never colour
   alone: icons and words always come with it.
4. **Counter levels.** `level-0`…`level-3` stay neutral → amber → deeper amber → soft red (CNT-6),
   each with `text` at 4.5:1; the colour is never alone: on the classroom card the meter fills one of
   three squares per level (a "!" at level 3) and names the level for screen readers (D-241); the
   level's word is shown on no screen.
5. **UI parts at 3:1.** `border-strong`, `focus`, `icon-accent`, `segment-on` and the counter colours
   on `surface`.
6. **Art.** `deco-*`, `mascot-*`, `art-*` and `pattern` are decorative (no contrast rule) but stay
   calm: decoration opacity ≤ 0.6, pattern ≤ 0.15 (≤ 0.3 for the tile of a built-in picture theme).
7. **Avatars and achievements.** `avatar-text` on every avatar hue (the theme's saturation and
   lightness), `badge-ink` on every badge fill. Usually copy them from the base theme.
8. `print-ink` and `print-paper` are fixed black on white (D-120) and are not part of a package.

### Token table

<!-- BEGIN GENERATED tokens (npm run docs:theming; do not edit by hand) -->

110 colour tokens, emitted as `--cc-<token>`. Contrast rules use WCAG ratios (`fg on bg ≥ min`). Values are those of the built-in themes.

#### Page, cards and text

| Token | Used for | Contrast | explorer | animals | classroom | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|---|---|
| `bg` | Page background. Classroom text on it needs 7:1 (AAA). | under text ≥ 7; under text-muted ≥ 4.5; under accent-strong ≥ 4.5; under focus ≥ 3 | `#f4efe3` | `#f2f7ef` | `#f7f8fc` | `#eaf6f8` | `#eff7e8` | `#edf1ff` | `#fbf5ef` | `#fff0f6` |
| `surface` | Cards, dialogs and inputs. Classroom text on it needs 7:1 (AAA). | under text ≥ 7; under text-muted ≥ 4.5; under accent-strong ≥ 4.5; under success ≥ 4.5; under warning ≥ 4.5; under danger ≥ 4.5; under border-strong ≥ 3; under focus ≥ 3; under icon-accent ≥ 3; under segment-on ≥ 3; under counter-teal ≥ 3; under counter-plum ≥ 3; under counter-rust ≥ 3; under counter-leaf ≥ 3; under counter-berry ≥ 3 | `#fffaf0` | `#ffffff` | `#ffffff` | `#fafdfd` | `#fffef8` | `#fffcf5` | `#fffcf7` | `#ffffff` |
| `surface-2` | Secondary surfaces: table stripes, panels inside cards, the empty counter segment. | under text ≥ 4.5; under text-muted ≥ 4.5 | `#efe4cc` | `#e3f0dc` | `#eef1f8` | `#d8ecef` | `#dceed8` | `#dfe7ff` | `#ede8fa` | `#fce4ef` |
| `text` | Body and classroom text. | on bg ≥ 7; on surface ≥ 7; on scene-scrim ≥ 7; on surface-2 ≥ 4.5; on accent-soft ≥ 4.5; on level-0 ≥ 4.5; on level-1 ≥ 4.5; on level-2 ≥ 4.5; on level-3 ≥ 4.5 | `#14182b` | `#14182b` | `#14182b` | `#123440` | `#173d36` | `#182440` | `#271e3b` | `#3a1f3c` |
| `text-muted` | Hints and secondary text (4.5:1 on bg, surface and surface-2). | on bg ≥ 4.5; on surface ≥ 4.5; on surface-2 ≥ 4.5 | `#4f4a3d` | `#45574a` | `#4a5170` | `#405f6a` | `#3f564e` | `#43516f` | `#594c68` | `#6d3b63` |
| `border` | Quiet dividers and card outlines (decorative, no contrast rule). | – | `#c3b49c` | `#c4d8b8` | `#c9cfe0` | `#bbd5d7` | `#b5cbb4` | `#c5cce2` | `#d1c6d3` | `#f3c7dd` |
| `border-strong` | Borders of inputs and controls (3:1 on surface). | on surface ≥ 3 | `#5b5140` | `#47604a` | `#4a5170` | `#405f6a` | `#3f564e` | `#5d6b93` | `#7b6a8c` | `#a35c8d` |
| `overlay` | Dim layer behind dialogs (usually translucent, #rrggbbaa). | – | `#14182b8c` | `#14182b8c` | `#14182b8c` | `#1234408c` | `#173d368c` | `#1824408c` | `#271e3b8c` | `#3a1f3c8c` |
| `shadow-color` | Colour of card and dialog shadows (usually translucent). | – | `#51493829` | `#14182b1f` | `#14182b1f` | `#244b5429` | `#224c3724` | `#18244029` | `#34244e26` | `#3a1f3c24` |
| `scene-scrim` | Panel behind headings and text that sit on a theme scene (S17a). Classroom text on it needs 7:1 (AAA). Optional in packages: then the package surface. | under text ≥ 7 | `#fffaf0` | `#ffffff` | `#ffffff` | `#fafdfd` | `#fffef8` | `#fffcf5` | `#fffcf7` | `#fff7fb` |

#### Accent, focus and status

| Token | Used for | Contrast | explorer | animals | classroom | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|---|---|
| `accent` | Primary buttons, selected states, links; the default counter colour and bar segment. | under accent-text ≥ 4.5 | `#305f4d` | `#7a35a6` | `#2f5bd3` | `#14647b` | `#1855a1` | `#3045b8` | `#5044a4` | `#b52488` |
| `accent-strong` | Pressed primary buttons and accent text on the page and cards. | under accent-text ≥ 4.5; on surface ≥ 4.5; on bg ≥ 4.5; on accent-soft ≥ 4.5 | `#244a3c` | `#642b88` | `#2448ad` | `#0e4b5d` | `#123d78` | `#25358d` | `#37307a` | `#911c6d` |
| `accent-soft` | Selected rows, active navigation, soft accent backgrounds. | under text ≥ 4.5; under accent-strong ≥ 4.5 | `#ebddab` | `#efe2f7` | `#dfe7fb` | `#d3eaf0` | `#dce8f7` | `#dde3fb` | `#e6e1f8` | `#ffdfef` |
| `accent-text` | Text on accent and accent-strong (primary button labels). | on accent ≥ 4.5; on accent-strong ≥ 4.5 | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` |
| `focus` | Keyboard focus ring (3:1 on bg and surface). | on bg ≥ 3; on surface ≥ 3 | `#14182b` | `#b0470c` | `#b25e00` | `#123440` | `#173d36` | `#182440` | `#271e3b` | `#0f7a6b` |
| `success` | Success text and chips. | on surface ≥ 4.5; on success-soft ≥ 4.5; under on-strong ≥ 4.5 | `#17733f` | `#17733f` | `#17733f` | `#23664e` | `#276345` | `#176346` | `#14675c` | `#17733f` |
| `success-soft` | Success alert background. | under success ≥ 4.5 | `#dcf3e5` | `#dcf3e5` | `#dcf3e5` | `#dbf0e6` | `#d9f0df` | `#d8f0e4` | `#d6f1ea` | `#dcf3e5` |
| `warning` | Warning text and icons. | on surface ≥ 4.5; on warning-soft ≥ 4.5 | `#8a5100` | `#8a5100` | `#8a5100` | `#80571b` | `#855114` | `#805015` | `#805311` | `#8a5100` |
| `warning-soft` | Warning alert background. | under warning ≥ 4.5 | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fcf0d3` | `#fff0cd` | `#fff0d2` | `#fff0d4` | `#fff1d1` |
| `danger` | Error text and destructive buttons. | on surface ≥ 4.5; on danger-soft ≥ 4.5; under on-strong ≥ 4.5 | `#b3261e` | `#b3261e` | `#b3261e` | `#a13649` | `#a13649` | `#a13649` | `#a13649` | `#ab3516` |
| `danger-strong` | Pressed destructive buttons. | – | `#8c1d17` | `#8c1d17` | `#8c1d17` | `#7e2a39` | `#7e2a39` | `#7e2a39` | `#7e2a39` | `#892407` |
| `danger-soft` | Error alert background. | under danger ≥ 4.5 | `#fde3e1` | `#fde3e1` | `#fde3e1` | `#fbe3e6` | `#fbe3e6` | `#fbe3e6` | `#fbe3e6` | `#fde3e1` |
| `on-strong` | Text on danger and success fills. | on danger ≥ 4.5; on success ≥ 4.5 | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` |

#### Display banner (PIN-5)

| Token | Used for | Contrast | explorer | animals | classroom | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|---|---|
| `display-banner-bg` | Background of the "visible on the classroom display" banner. | under display-banner-text ≥ 4.5 | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` |
| `display-banner-text` | Text of the display banner (4.5:1 on its background). | on display-banner-bg ≥ 4.5 | `#14182b` | `#14182b` | `#14182b` | `#123440` | `#173d36` | `#182440` | `#271e3b` | `#3a1f3c` |
| `display-banner-border` | Border of the display banner. | – | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` |

#### Counter levels (CNT-6)

| Token | Used for | Contrast | explorer | animals | classroom | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|---|---|
| `level-0` | Student card level 0 (no reminders): neutral. | under text ≥ 4.5 | `#efe4cc` | `#e3f0dc` | `#eef1f8` | `#d8ecef` | `#dceed8` | `#dfe7ff` | `#ede8fa` | `#f7e6ee` |
| `level-1` | Student card level 1: light amber. Never alone: the meter on a classroom card fills one of three squares per level (a "!" at level 3) and names the level for screen readers; the word is shown on no screen. | under text ≥ 4.5 | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` |
| `level-2` | Student card level 2: deeper amber. | under text ≥ 4.5 | `#ffd27a` | `#ffd27a` | `#ffd27a` | `#ffd27a` | `#ffd27a` | `#ffd27a` | `#ffd27a` | `#ffd27a` |
| `level-3` | Student card level 3: soft red. | under text ≥ 4.5 | `#fde3e1` | `#fde3e1` | `#fde3e1` | `#fbe3e6` | `#fbe3e6` | `#fbe3e6` | `#fbe3e6` | `#fde3e1` |
| `level-edge-0` | Edge of a level 0 card. | – | `#8d7a58` | `#c4d8b8` | `#c9cfe0` | `#4a9ea5` | `#b5cbb4` | `#c5cce2` | `#d1c6d3` | `#f3c7dd` |
| `level-edge-1` | Edge of a level 1 card. | – | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` |
| `level-edge-2` | Edge of a level 2 card. | – | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` |
| `level-edge-3` | Edge of a level 3 card. | – | `#b3261e` | `#b3261e` | `#b3261e` | `#a13649` | `#a13649` | `#a13649` | `#a13649` | `#ab3516` |

#### Counter colours (CNT-12)

| Token | Used for | Contrast | explorer | animals | classroom | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|---|---|
| `counter-accent` | Counter colour "accent": bar segments and the counter's chip. | – | `#305f4d` | `#7a35a6` | `#2f5bd3` | `#14647b` | `#1855a1` | `#3045b8` | `#5044a4` | `#b52488` |
| `counter-accent-edge` | Edge and pressed state of counter colour "accent". | – | `#244a3c` | `#642b88` | `#2448ad` | `#0e4b5d` | `#123d78` | `#25358d` | `#37307a` | `#911c6d` |
| `counter-teal` | Counter colour "teal": bar segments and the counter's chip. | on surface ≥ 3 | `#1f6f5c` | `#1f6f5c` | `#1f6f5c` | `#1f6f5c` | `#1f6f5c` | `#1f6f5c` | `#1f6f5c` | `#1f6f5c` |
| `counter-teal-edge` | Edge and pressed state of counter colour "teal". | – | `#175646` | `#175646` | `#175646` | `#175646` | `#175646` | `#175646` | `#175646` | `#175646` |
| `counter-plum` | Counter colour "plum": bar segments and the counter's chip. | on surface ≥ 3 | `#7a35a6` | `#7a35a6` | `#7a35a6` | `#7a35a6` | `#7a35a6` | `#7a35a6` | `#7a35a6` | `#7a35a6` |
| `counter-plum-edge` | Edge and pressed state of counter colour "plum". | – | `#642b88` | `#642b88` | `#642b88` | `#642b88` | `#642b88` | `#642b88` | `#642b88` | `#642b88` |
| `counter-rust` | Counter colour "rust": bar segments and the counter's chip. | on surface ≥ 3 | `#c25a22` | `#c25a22` | `#c25a22` | `#c25a22` | `#c25a22` | `#c25a22` | `#c25a22` | `#c25a22` |
| `counter-rust-edge` | Edge and pressed state of counter colour "rust". | – | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` |
| `counter-leaf` | Counter colour "leaf": bar segments and the counter's chip. | on surface ≥ 3 | `#4f8a37` | `#4f8a37` | `#4f8a37` | `#4f8a37` | `#4f8a37` | `#4f8a37` | `#4f8a37` | `#4f8a37` |
| `counter-leaf-edge` | Edge and pressed state of counter colour "leaf". | – | `#17733f` | `#17733f` | `#17733f` | `#17733f` | `#17733f` | `#17733f` | `#17733f` | `#17733f` |
| `counter-berry` | Counter colour "berry": bar segments and the counter's chip. | on surface ≥ 3 | `#d6406a` | `#d6406a` | `#d6406a` | `#d6406a` | `#d6406a` | `#d6406a` | `#d6406a` | `#d6406a` |
| `counter-berry-edge` | Edge and pressed state of counter colour "berry". | – | `#8c1d17` | `#8c1d17` | `#8c1d17` | `#8c1d17` | `#8c1d17` | `#8c1d17` | `#8c1d17` | `#8c1d17` |
| `segment-on` | Filled segment of the class counter bar (3:1 on surface). | on surface ≥ 3 | `#305f4d` | `#7a35a6` | `#2f5bd3` | `#14647b` | `#1855a1` | `#3045b8` | `#5044a4` | `#b52488` |
| `segment-off` | Empty segment of the class counter bar. | – | `#efe4cc` | `#e3f0dc` | `#eef1f8` | `#d8ecef` | `#dceed8` | `#dfe7ff` | `#ede8fa` | `#f7e6ee` |

#### Icons, decoration, mascot and illustrations

| Token | Used for | Contrast | explorer | animals | classroom | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|---|---|
| `icon-accent` | Menu tile icons and line work in illustrations (3:1 on surface). | on surface ≥ 3 | `#a8480f` | `#3f7a2c` | `#6a4fc4` | `#14647b` | `#1855a1` | `#3045b8` | `#5044a4` | `#8e4a86` |
| `deco-1` | Decoration and illustration colour 1. | – | `#1f6f5c` | `#5f9b45` | `#8fc3ef` | `#7dcbc9` | `#69b66d` | `#7950ce` | `#c1b4d1` | `#ffb3d1` |
| `deco-2` | Decoration and illustration colour 2. | – | `#c8642c` | `#ef8a3c` | `#ffd166` | `#ffa58a` | `#ffd065` | `#ff842f` | `#73d7c5` | `#ffd166` |
| `deco-3` | Decoration and illustration colour 3. | – | `#cdbf9f` | `#7a35a6` | `#8b6fd6` | `#e9c876` | `#58c4bc` | `#ffce46` | `#ffc46c` | `#b39ddb` |
| `pattern` | Lines of the faint background pattern (drawn at patternOpacity). | – | `#8a6d3b` | `#5f9b45` | `#2f5bd3` | `#14647b` | `#1855a1` | `#3045b8` | `#5044a4` | `#d6689b` |
| `mascot-body` | Body of an SVG mascot (package art; the built-in picture mascots ignore it). | – | `#1f6f5c` | `#ef8a3c` | `#8b6fd6` | `#2f5bd3` | `#2f5bd3` | `#2f5bd3` | `#2f5bd3` | `#f2a7c3` |
| `mascot-belly` | SVG mascot belly, eye whites and light parts (picture mascots ignore it). | – | `#fffaf0` | `#ffe6d1` | `#dfe7fb` | `#dfe7fb` | `#dfe7fb` | `#dfe7fb` | `#dfe7fb` | `#fff0f6` |
| `mascot-accent` | SVG mascot accents, and the sparkles in built-in illustrations. | – | `#c8642c` | `#5f9b45` | `#ffd166` | `#ffd166` | `#ffd166` | `#ffd166` | `#ffd166` | `#ffd166` |
| `mascot-ink` | SVG mascot eyes, mouth and outlines (picture mascots ignore it). | – | `#14182b` | `#14182b` | `#14182b` | `#123440` | `#173d36` | `#182440` | `#271e3b` | `#3a1f3c` |
| `mascot-cheek` | SVG mascot cheeks (drawn translucent); also the pencil trim of the classroom frame. | – | `#e2557a` | `#e2557a` | `#e2557a` | `#e2557a` | `#e2557a` | `#e2557a` | `#e2557a` | `#f0709b` |
| `art-sky` | Illustration sky. | – | `#e3efe9` | `#e6f2fb` | `#dcecfb` | `#d3eef2` | `#d9eef5` | `#dfe7ff` | `#ede8fa` | `#ffe3f0` |
| `art-ground` | Illustration ground. | – | `#e6d6b0` | `#cfe6c4` | `#e8e2f8` | `#f0dfb5` | `#bfe0b4` | `#ffe0b8` | `#f6dcc8` | `#c9f0dd` |
| `art-light` | Illustration sun, lamp and highlights. | – | `#fff3cf` | `#fff4d6` | `#fff7d6` | `#fff7d6` | `#fff7d6` | `#fff7d6` | `#fff7d6` | `#fff7d6` |

#### Avatars (S13c)

| Token | Used for | Contrast | explorer | animals | classroom | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|---|---|
| `avatar-text` | Initials on generated avatar circles (checked over every hue). | on every avatar hue ≥ 3 (big) / 4.5 (small) | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` |
| `avatar-red` | Avatar colour "red" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#d9483b` | `#d9483b` | `#d9483b` | `#d9483b` | `#d9483b` | `#d9483b` | `#d9483b` | `#d9483b` |
| `avatar-orange` | Avatar colour "orange" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#e8833a` | `#e8833a` | `#e8833a` | `#e8833a` | `#e8833a` | `#e8833a` | `#e8833a` | `#e8833a` |
| `avatar-yellow` | Avatar colour "yellow" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#f2c94c` | `#f2c94c` | `#f2c94c` | `#f2c94c` | `#f2c94c` | `#f2c94c` | `#f2c94c` | `#f2c94c` |
| `avatar-green` | Avatar colour "green" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#4caf6a` | `#4caf6a` | `#4caf6a` | `#4caf6a` | `#4caf6a` | `#4caf6a` | `#4caf6a` | `#4caf6a` |
| `avatar-teal` | Avatar colour "teal" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#2a9d8f` | `#2a9d8f` | `#2a9d8f` | `#2a9d8f` | `#2a9d8f` | `#2a9d8f` | `#2a9d8f` | `#2a9d8f` |
| `avatar-blue` | Avatar colour "blue" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#3b7dd8` | `#3b7dd8` | `#3b7dd8` | `#3b7dd8` | `#3b7dd8` | `#3b7dd8` | `#3b7dd8` | `#3b7dd8` |
| `avatar-navy` | Avatar colour "navy" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#2c3e7a` | `#2c3e7a` | `#2c3e7a` | `#2c3e7a` | `#2c3e7a` | `#2c3e7a` | `#2c3e7a` | `#2c3e7a` |
| `avatar-purple` | Avatar colour "purple" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#8a5cc2` | `#8a5cc2` | `#8a5cc2` | `#8a5cc2` | `#8a5cc2` | `#8a5cc2` | `#8a5cc2` | `#8a5cc2` |
| `avatar-pink` | Avatar colour "pink" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#e46aa6` | `#e46aa6` | `#e46aa6` | `#e46aa6` | `#e46aa6` | `#e46aa6` | `#e46aa6` | `#e46aa6` |
| `avatar-brown` | Avatar colour "brown" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#8d5b3e` | `#8d5b3e` | `#8d5b3e` | `#8d5b3e` | `#8d5b3e` | `#8d5b3e` | `#8d5b3e` | `#8d5b3e` |
| `avatar-grey` | Avatar colour "grey" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#8a93a6` | `#8a93a6` | `#8a93a6` | `#8a93a6` | `#8a93a6` | `#8a93a6` | `#8a93a6` | `#8a93a6` |
| `avatar-mint` | Avatar colour "mint" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#8fd6c0` | `#8fd6c0` | `#8fd6c0` | `#8fd6c0` | `#8fd6c0` | `#8fd6c0` | `#8fd6c0` | `#8fd6c0` |
| `avatar-skin-1` | Skin tone 1 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#fde3cf` | `#fde3cf` | `#fde3cf` | `#fde3cf` | `#fde3cf` | `#fde3cf` | `#fde3cf` | `#fde3cf` |
| `avatar-skin-2` | Skin tone 2 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#f8d5b8` | `#f8d5b8` | `#f8d5b8` | `#f8d5b8` | `#f8d5b8` | `#f8d5b8` | `#f8d5b8` | `#f8d5b8` |
| `avatar-skin-3` | Skin tone 3 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#f1c29a` | `#f1c29a` | `#f1c29a` | `#f1c29a` | `#f1c29a` | `#f1c29a` | `#f1c29a` | `#f1c29a` |
| `avatar-skin-4` | Skin tone 4 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#e8b07f` | `#e8b07f` | `#e8b07f` | `#e8b07f` | `#e8b07f` | `#e8b07f` | `#e8b07f` | `#e8b07f` |
| `avatar-skin-5` | Skin tone 5 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#d99a68` | `#d99a68` | `#d99a68` | `#d99a68` | `#d99a68` | `#d99a68` | `#d99a68` | `#d99a68` |
| `avatar-skin-6` | Skin tone 6 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#c68652` | `#c68652` | `#c68652` | `#c68652` | `#c68652` | `#c68652` | `#c68652` | `#c68652` |
| `avatar-skin-7` | Skin tone 7 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#b07142` | `#b07142` | `#b07142` | `#b07142` | `#b07142` | `#b07142` | `#b07142` | `#b07142` |
| `avatar-skin-8` | Skin tone 8 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#965c35` | `#965c35` | `#965c35` | `#965c35` | `#965c35` | `#965c35` | `#965c35` | `#965c35` |
| `avatar-skin-9` | Skin tone 9 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#7d4a2a` | `#7d4a2a` | `#7d4a2a` | `#7d4a2a` | `#7d4a2a` | `#7d4a2a` | `#7d4a2a` | `#7d4a2a` |
| `avatar-skin-10` | Skin tone 10 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#653a22` | `#653a22` | `#653a22` | `#653a22` | `#653a22` | `#653a22` | `#653a22` | `#653a22` |
| `avatar-skin-11` | Skin tone 11 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#4f2d1b` | `#4f2d1b` | `#4f2d1b` | `#4f2d1b` | `#4f2d1b` | `#4f2d1b` | `#4f2d1b` | `#4f2d1b` |
| `avatar-skin-12` | Skin tone 12 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#3b2115` | `#3b2115` | `#3b2115` | `#3b2115` | `#3b2115` | `#3b2115` | `#3b2115` | `#3b2115` |
| `avatar-hair-black` | Hair colour "black". | – | `#1f1a17` | `#1f1a17` | `#1f1a17` | `#1f1a17` | `#1f1a17` | `#1f1a17` | `#1f1a17` | `#1f1a17` |
| `avatar-hair-darkBrown` | Hair colour "darkBrown". | – | `#3e2a1f` | `#3e2a1f` | `#3e2a1f` | `#3e2a1f` | `#3e2a1f` | `#3e2a1f` | `#3e2a1f` | `#3e2a1f` |
| `avatar-hair-brown` | Hair colour "brown". | – | `#6b4428` | `#6b4428` | `#6b4428` | `#6b4428` | `#6b4428` | `#6b4428` | `#6b4428` | `#6b4428` |
| `avatar-hair-auburn` | Hair colour "auburn". | – | `#8e3b22` | `#8e3b22` | `#8e3b22` | `#8e3b22` | `#8e3b22` | `#8e3b22` | `#8e3b22` | `#8e3b22` |
| `avatar-hair-ginger` | Hair colour "ginger". | – | `#c4622d` | `#c4622d` | `#c4622d` | `#c4622d` | `#c4622d` | `#c4622d` | `#c4622d` | `#c4622d` |
| `avatar-hair-blonde` | Hair colour "blonde". | – | `#d9b45a` | `#d9b45a` | `#d9b45a` | `#d9b45a` | `#d9b45a` | `#d9b45a` | `#d9b45a` | `#d9b45a` |
| `avatar-hair-lightBlonde` | Hair colour "lightBlonde". | – | `#ecd796` | `#ecd796` | `#ecd796` | `#ecd796` | `#ecd796` | `#ecd796` | `#ecd796` | `#ecd796` |
| `avatar-hair-grey` | Hair colour "grey". | – | `#9a9a9a` | `#9a9a9a` | `#9a9a9a` | `#9a9a9a` | `#9a9a9a` | `#9a9a9a` | `#9a9a9a` | `#9a9a9a` |
| `avatar-hair-white` | Hair colour "white". | – | `#ececec` | `#ececec` | `#ececec` | `#ececec` | `#ececec` | `#ececec` | `#ececec` | `#ececec` |
| `avatar-hair-blue` | Hair colour "blue". | – | `#3b6fd1` | `#3b6fd1` | `#3b6fd1` | `#3b6fd1` | `#3b6fd1` | `#3b6fd1` | `#3b6fd1` | `#3b6fd1` |
| `avatar-hair-pink` | Hair colour "pink". | – | `#e07bb0` | `#e07bb0` | `#e07bb0` | `#e07bb0` | `#e07bb0` | `#e07bb0` | `#e07bb0` | `#e07bb0` |
| `avatar-hair-purple` | Hair colour "purple". | – | `#7d4fc0` | `#7d4fc0` | `#7d4fc0` | `#7d4fc0` | `#7d4fc0` | `#7d4fc0` | `#7d4fc0` | `#7d4fc0` |
| `avatar-ink` | Avatar eyes, mouths and fine lines. | on avatar-white ≥ 3; it or avatar-white on every avatar colour and skin tone ≥ 3 | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` |
| `avatar-outline` | Thin avatar outlines (usually translucent ink). | – | `#1d203340` | `#1d203340` | `#1d203340` | `#1d203340` | `#1d203340` | `#1d203340` | `#1d203340` | `#1d203340` |
| `avatar-white` | Eye whites, teeth and highlights in avatars. | under avatar-ink ≥ 3; it or avatar-ink on every avatar colour and skin tone ≥ 3 | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` |
| `avatar-blush` | Avatar cheeks. | – | `#f0807f` | `#f0807f` | `#f0807f` | `#f0807f` | `#f0807f` | `#f0807f` | `#f0807f` | `#f0807f` |

#### Achievements (S13c)

| Token | Used for | Contrast | explorer | animals | classroom | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|---|---|
| `badge-bronze` | Bronze achievement frame. | – | `#c07a3f` | `#c07a3f` | `#c07a3f` | `#c07a3f` | `#c07a3f` | `#c07a3f` | `#c07a3f` | `#c07a3f` |
| `badge-silver` | Silver achievement frame. | – | `#a9b2c3` | `#a9b2c3` | `#a9b2c3` | `#a9b2c3` | `#a9b2c3` | `#a9b2c3` | `#a9b2c3` | `#a9b2c3` |
| `badge-gold` | Gold achievement frame. | – | `#e5b631` | `#e5b631` | `#e5b631` | `#e5b631` | `#e5b631` | `#e5b631` | `#e5b631` | `#e5b631` |
| `badge-plain` | Special (untiered) achievement frame. | – | `#6c8cd5` | `#6c8cd5` | `#6c8cd5` | `#6c8cd5` | `#6c8cd5` | `#6c8cd5` | `#6c8cd5` | `#6c8cd5` |
| `badge-ink` | Achievement glyph and outline (3:1 on every frame fill). | – | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` |
| `badge-shine` | Highlight on achievement frames. | – | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` |

#### Printed cards (fixed)

| Token | Used for | Contrast | explorer | animals | classroom | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|---|---|
| `print-ink` | Printed QR codes and cut lines: always black, the same in every theme (D-120). (fixed, not in packages) | on print-paper ≥ 7 | `#000000` | `#000000` | `#000000` | `#000000` | `#000000` | `#000000` | `#000000` | `#000000` |
| `print-paper` | Printed card paper: always white, the same in every theme (D-120). (fixed, not in packages) | under print-ink ≥ 7 | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` |

<!-- END GENERATED tokens -->

## Theme packages (S14g, D-158)

A package is a JSON file. Everything in it is data: hex colours, numbers inside fixed ranges, preset
names and strict SVG. Nothing in it is CSS, script or markup that is drawn as markup; the CSP is
unchanged. One source of truth for every check: `src/shared/themePackage/` (the server, the admin
preview, the MCP tools of S14h and the tests use it).

| File | What |
|---|---|
| `schema.ts` | The zod schema (strict: an unknown or misspelt field is an error) → [theme-package.schema.json](theme-package.schema.json) |
| `tokens.ts` | Colour tokens and what each is for, poses, illustrations, motions, sound events |
| `limits.ts` | The limits above and the loudness model |
| `contrast.ts` | WCAG maths and the contrast pairs |
| `presets.ts`, `motion.ts` | Font stacks, shadows and motion keyframes, by name |
| `sound.ts` | `makeSoundPack` and `soundPackProblems` |
| `svg.ts` | The strict SVG tokenizer and sanitiser |
| `validate.ts` | `validateThemePackage(text)` → the report (`errors`, `warnings`, `stats`) and the package |

### Fields

| Field | Content |
|---|---|
| `format`, `version` | `"class-compass-theme"`, `1` |
| `key` | The slug classes store: 3–32 lower-case letters, digits and single hyphens, starting with a letter; never a built-in key; unique in the school |
| `name`, `description`, `mascotName` | `{ "en": …, "tr": … }`, plain text (names ≤ 40 characters, description ≤ 160) |
| `base` | A built-in theme: it supplies art the package leaves out, and colour tokens added to the app after the package was made |
| `colors` | Every token of the table above except `print-ink` / `print-paper`; opaque `#rrggbb`, except `overlay`, `shadow-color` and `avatar-outline`, which may be `#rrggbbaa` |
| `typography` | `body` and `display` font presets (`system`, `friendly`, `clean`, `playful`, `rounded`, `wide`, `book`), four weights, letter-spacing in em |
| `shape` | `radiusRem`, `radiusSmRem`, `borderPx`, `borderStrongPx`, `shadow` and `shadowRaised` presets (`none`, `soft`, `paper`, `cushion`, `raised`, `floating`) |
| `avatar`, `icons` | Avatar saturation and lightness (big and small initials); icon stroke width, linecap, linejoin |
| `decoOpacity`, `patternOpacity` | ≤ 0.6, ≤ 0.15 |
| `motion` | `celebrate` (`hop`, `squash`, `pop`, `sway`, `grow`) and `threshold` (`slideIn`, `rise`, `settle`, `grow`, `fade`), each with `durationMs` and `easing` |
| `sounds` | `null` (silent) or `{ root, wave, style?, scale, gain, tempo, overrides? }` (`style`: the instrument style, S17b, see [Instrument styles](#instrument-styles-s17b-d-168); `overrides`: hand-made cues per event, as `ToneNote` lists) |
| `celebration.colors` | Colour tokens of the fireworks |
| `art` (optional) | `mascot` (all five poses), `illustrations` (any of the six), `decoration`, `pattern`, `patternSize` |
| `scene`, `frame`, `ambient`, `sets` (optional, S17a) | The theme engine: art behind the app, app-drawn frames, a silent background animation, built-in sets. See [Scenes, frames, ambient and sets](#scenes-frames-ambient-and-sets-s17a-d-166) |

### SVG allow-list

Art is an SVG **fragment**: the content of the `<svg>` element (100×100 for the mascot and the
decoration, 200×140 for illustrations, `patternSize` for the pattern tile), without the `<svg>`
element itself. Single or double quotes both work, so it can be written inside JSON strings.

- **Elements:** `g`, `path`, `circle`, `ellipse`, `rect`, `line`, `polyline`, `polygon`. Only `g` may contain other elements.
- **Geometry:** `d` (path data), `cx` `cy` `r`, `rx` `ry`, `x` `y` `width` `height`, `x1` `y1` `x2` `y2`, `points`.
- **Paint:** `fill` and `stroke` are `none`, `currentColor` or `var(--cc-<colour token>)` only. No colour literals.
- **Presentation:** `stroke-width`, `stroke-linecap`, `stroke-linejoin`, `stroke-dasharray`, `opacity`, `fill-opacity`, `stroke-opacity`, `fill-rule`.
- **Transform:** `translate`, `scale`, `rotate`, `skewX`, `skewY`, `matrix` with numbers only.
- **Never:** ids, `class`, `style`, `href` / `xlink:href`, event handlers (`on…`), `filter`, `mask`, `url()`, text, `image`, `use`, `foreignObject`, `script`, `a`, comments, CDATA, entities (`&…;`), doctypes, processing instructions.
- **Size:** at most 400 elements, 20 KB and 12 nested groups per picture.

The sanitiser never repairs: anything outside the list is an error with the reason and position. The
client draws the resulting tree with `createElement` in `src/client/themes/SvgTree.tsx` (never
`dangerouslySetInnerHTML`), passing only allow-listed attributes. Generated CSS is checked once more
(`safeKey`, `safeValue` and preset-only keyframes in `themes/css.ts`).

### Import, preview, enable

1. **Admin → Themes → Import a theme:** choose the file or paste the JSON (it can be edited there),
   then **Check package**. The report lists errors (they block saving) and notes (art from the base
   theme, a silent theme).
2. **Preview** appears for a package without errors: the classroom board, the student home, the
   board podium, every mascot pose and illustration, the celebration (button), every sound and the
   contrast table. It is drawn under a preview key, so nothing live changes.
3. **Save as draft.** A draft can be previewed again from the table but cannot be chosen.
4. **Enable.** The package is checked again (limits may have changed since the import), then
   teachers see it in Class settings → Display, and admins in the class editor and Super Speakers.
5. **Disable** keeps the classes' choice; they show the default theme until it is enabled again.
   **Delete** needs the key typed; classes and the board move to the default theme.
6. **Export** gives any theme as a package: an imported one exactly as stored, a built-in one with a
   new key (`<key>-copy`) and "(copy)" names, without art (its art comes from `base`).

Checking the same key again offers **Replace the saved theme**, which keeps its status. Open screens
that show it pick up the new package within a few minutes (an open board usually at once); a reload is not needed.

### Worked example: `ocean`

[docs/examples/ocean.theme.json](examples/ocean.theme.json) is a complete package (fictional; also
the fixture of `tests/server/themes.test.ts`, `tests/client/theme-packages.test.tsx` and
`e2e/theme-packages.spec.ts`).

Next to it, `docs/examples/<key>.theme.json` holds one package per built-in theme
([explorer](examples/explorer.theme.json), [animals](examples/animals.theme.json),
[classroom](examples/classroom.theme.json)): exactly what **Admin → Themes → Export** downloads (key
`<key>-copy`, "(copy)" names; the art stays with the base theme). They are generated from the theme
definitions by `npm run docs:theme-examples`, and `tests/docs/theme-examples.test.ts` fails when a
built-in theme changes and the files were not regenerated (D-164). Run it after changing a built-in
theme's colours, typography, shape, motion or sounds.

[deepsea](examples/deepsea.theme.json), [football](examples/football.theme.json), [arena](examples/arena.theme.json) and
[popstage](examples/popstage.theme.json) are the same export of **picture themes** (S57b to S57e, D-332 to D-335). A package has no field for a picture theme's frame, so each file has its theme's
colours, shapes, motion and sounds, no frame, and the pictures of its base as the drawn slots a package can show.

The file of `strawberry-milk` is a **skeleton** (S56g,
D-321): the palette of a coming built-in theme, without pictures or a frame. That theme cannot be
chosen, exported or used as a `base` yet, so do not start a package from it. The token table above
shows its colours too. A theme the school had already imported under this key stays in use
until the built-in is finished; a new package cannot take such a key.

[peppermint-snow-day](examples/peppermint-snow-day.theme.json) (S17a, D-166) is the example of the
theme engine: a reindeer mascot and snowy pictures, a three-layer village scene (far hills, fir trees,
cottages with lit windows and string lights; `cover`, `bottom`, `bottomStrip`), snow-drift frames with
a candy stripe on the routine and timer and frost corners, slow snowfall, snowflake achievement
frames and sounds in the `bells` style (S17b). `tests/client/theme-engine.test.tsx` keeps it valid. It is an example: it is not enabled
anywhere.

- **Palette.** `bg` `#eef6f8` (sea foam) and white `surface` with `text` `#0f2430` (deep sea): 7:1+
  on both. `accent` `#0b6e8a` (sea blue) with white labels; `accent-strong` one step darker for
  links. `focus` stays a warm rust (`#a8480f`) so the focus ring is never mistaken for the accent.
  Status, level, avatar and achievement colours are copied from the base theme `classroom`.
  `art-ground` is sand, `art-sky` a pale sky, `deco-*` sea, sun and coral.
- **Mascot "Dalga the whale".** One body (shadow, tail, body, belly, fin, cheeks) shared by the five
  poses; only the face and extras change: dot eyes and a smile (`idle`), happy eyes, open mouth and a
  spout (`cheer`), eyes up and thought bubbles (`thinking`), a big spout with sparkles
  (`celebrate`), closed eyes and a drawn "Z Z" (`sleepy`; letters are paths, text is not allowed).
- **Art.** `startLesson`, `endLesson` and `celebration` are sea scenes; `lockScreen`, `emptyState`
  and `threshold` are left out on purpose and come from `classroom` (the report notes this).
  Decoration: waves and bubbles. Pattern: bubbles and a wave line on a 60 px tile at opacity 0.07.
- **Type and shape.** `rounded` headings, `system` body text, slightly rounder cards (1.2 rem).
- **Motion.** `sway` (a boat on a calm sea) for celebrations, `rise` for the full class bar.
- **Sound.** Soft sines on a pentatonic scale from G4 (392 Hz), a little slower (`tempo` 0.9),
  `gain` 0.1 (a tap peaks near −9.5 dBFS at volume 80), and a hand-made three-note time's-up cue.

To try it: Admin → Themes → choose `docs/examples/ocean.theme.json` → Check package → look at the
preview → Save as draft → Enable → Class settings → Display → Ocean.

### Checklist for a package

- [ ] Start from **Export** of the closest theme; change `key`, the names (EN and TR), `base`.
- [ ] Colours: follow "Palette design and contrast"; keep status, level and achievement meanings.
- [ ] Art (optional): only the allowed SVG; five different mascot poses; nothing that hints at
      private pages on the lock screen; original drawings only (no copied icon sets or characters).
- [ ] Motion and sound: presets and parameters inside the limits; listen to every cue in the preview.
- [ ] **Check package** shows no errors; read the notes.
- [ ] Look at the preview: classroom, student page, board, celebration (with and without reduced
      motion), sounds, contrast table. Then on the classroom display itself, from the back of the room.
- [ ] Save as draft, enable, choose it for one class first.
- [ ] Fictional data only: a package holds no names of real people, schools or places.

### For AI agents: making a package

Read this file and [theme-package.schema.json](theme-package.schema.json), start from an exported
package (or the `ocean` example), change it, and run the validator before handing it over:

```ts
import { readFileSync } from 'node:fs';
import { validateThemePackage } from './src/shared/themePackage/validate.ts';
const { report } = validateThemePackage(readFileSync('my.theme.json', 'utf8'));
console.log(report.errors, report.warnings);
```

Fix every error (the `path` says where; contrast errors give the ratio and the minimum). Never put
real people or a real school in a package. Enabling a theme stays a human action on Admin → Themes.

A package can also bring a scene, frames, a background animation and sets (S17a): see
[Scenes, frames, ambient and sets](#scenes-frames-ambient-and-sets-s17a-d-166) and its recipe, and the
complete example [peppermint-snow-day](examples/peppermint-snow-day.theme.json).

**MCP theme tools (S14h1, D-160; S16b, D-164).** An AI assistant connected to `/mcp` (personal
token or OAuth, `docs/guides/en/ai-tools.md`) can make a package as well as an agent in the git
folder. What it gets:

| Here in git | Over MCP |
|---|---|
| This guide | Resource `classcompass://docs/theming` (relative links rewritten: documents that are resources become `classcompass://` links, other files are named as repository files) |
| `docs/theme-package.schema.json` | Resource `classcompass://themes/package-schema`, tool `theme_schema` |
| `docs/examples/*.theme.json` | Resources `classcompass://themes/examples/<key>` (`ocean`, `peppermint-snow-day` with a scene, frames, snowfall and sets, and one per built-in theme) |
| Export on Admin → Themes | `export_theme`: a built-in key gives the same package as the admin page (`<key>-copy`); an imported theme its stored package (teachers: enabled themes; administrators with `themes:write`: any). Read-only |
| `validateThemePackage` | `validate_theme` (the same report; nothing is saved) |
| `/dev/catalog` and the admin preview | `preview_theme`: the report, the base theme, every colour token with its value and source (package, base theme, fixed print colour), every contrast pair with ratio, minimum and pass, the worst avatar hue for big and small initials, the avatar faces (ink on its rim and the worst avatar colour or skin tone, S21a), and which mascot poses, illustrations, decoration and pattern come from the base theme. No images are drawn |
| Import on Admin → Themes | `import_theme_draft`: saves a **draft** only. Administrators need `themes:write`; teachers need `themes:draft` (S27d, D-196): their draft records them and Admin → Themes shows "Proposed by <teacher>"; at most 5 drafts wait per teacher and 10 from all teachers, which never count against the administrators' limit of imported themes |

The server's instructions (sent on `initialize`) and every theme tool's description point at this
guide and the examples, so an assistant that does not read resources by itself still finds them; the
prompt `design_theme` walks through the checklist above. Looking at the real preview and **enabling**
a theme stay human actions on Admin → Themes.

**Theme drafts in the Assistant chat (S27d, D-196).** The in-app Assistant (teachers on their
Assistant page, administrators on Admin → Assistant) has no MCP resources, so it reads this guide with
`read_theming_guide` (part `palette`, `packages` or `engine`, or a complete `example` package) and
uses `theme_schema`, `validate_theme`, `preview_theme` and `import_theme_draft`. A teacher's chat
has only these drafting tools (never `list_custom_themes`, `export_theme`, enable, disable or delete);
`import_theme_draft` is a change, so it waits for the teacher's Yes on a card that shows the key, the
names, the base theme, the size and what happens next. A package with validation errors gets no card:
the model is told the errors. A teacher can also attach a `.json` theme file (up to 200 KB) to a
message: the chat keeps it exactly as attached under a reference (`file-1` …), and `validate_theme`,
`preview_theme` and `import_theme_draft` take `attachment: "file-1"` instead of `package`, so a
package is never copied through the model (whose output limit would cut it off) and the name filter
never changes what is saved (D-196 review). A JSON block in an answer has **Download as file**. The draft is never enabled or assigned
to a class by any tool; an administrator looks at the preview and enables it on Admin → Themes.

## Scenes, frames, ambient and sets (S17a, D-166)

A theme can do more than recolour the app. Four optional fields (built-in themes set them in their
`ThemeDefinition`, packages as data; format version stays 1, so older packages load unchanged):

| Field | What it does | Drawn by |
|---|---|---|
| `scene` | 1–3 SVG layers of viewport-scale art fixed **behind** the app (a village, a meadow, a classroom wall) | `themes/Scene.tsx` (`ThemeScene`, mounted in the root layout) |
| `frame` | Card silhouettes (`edge`), a band around chosen board boxes (`trim`) and corner accents (`corners`), **app-defined presets only** | `ui/Frame.tsx` (`FrameOverlay`) on board boxes, student cards, the top bar, the dock, dialogs; app.css for other cards |
| `ambient` | A silent snowfall or falling leaves on one canvas between the scene and the content | `themes/Ambient.tsx` (`ThemeAmbient`) |
| `sets` | Choose and recolour built-in sets: the achievement frame, the avatar families shown first, whose mascot to borrow (a borrowed picture mascot is not recoloured, D-306) | `achievements/icons.tsx`, the avatar picker, `themes/custom.tsx` |

The presets and their default colour tokens (generated from `src/shared/themePackage/engine.ts`):

<!-- BEGIN GENERATED engine (npm run docs:theming; do not edit by hand) -->

| Field | Presets |
|---|---|
| `scene.layers[].fit` | `cover`, `contain`, `width`, `height` |
| `scene.layers[].anchor` | `bottom`, `top`, `center`, `bottom-left`, `bottom-right`, `top-left`, `top-right` |
| `scene.smallScreens` | `full`, `bottomStrip`, `hidden` |
| `frame.edge` (default `snowColor`) | `none` (surface), `snowDrift` (art-ground), `scallop` (surface), `torn` (surface) |
| `frame.trim` (default `trimColors`) | `none` (accent, surface); `candyStripe` (accent, surface); `garland` (deco-1, deco-2, deco-3); `lights` (deco-2, deco-3, deco-1); `frost` (art-ground, border); `stitched` (deco-2, surface); `pencil` (deco-2, deco-3, text-muted) |
| `frame.corners` (default `cornerColors`) | `none` (border); `frost` (art-ground, border); `holly` (deco-1, deco-3); `star` (deco-2, text-muted); `compass` (deco-2, text-muted); `leaf` (deco-1, icon-accent) |
| `frame.apply` | `boardBoxes`, `studentCards`, `topBar`, `dock`, `cards`, `dialogs`; default `boardBoxes`, `studentCards`, `topBar` |
| `frame.trimOn` | board box keys; default `routine`, `core.timer` |
| `ambient.preset` | `none`, `snowfall`, `leaves` |
| `ambient.speed` / `ambient.size` | `slow`, `medium`, `fast` / `small`, `mixed`, `large` |
| `sets.achievementFrame` | `classic`, `ornament`, `snowflake`, `star`, `shield` |

<!-- END GENERATED engine -->

### Scene

```json
"scene": {
  "layers": [
    { "art": "<path d='M0 700 C…' fill='var(--cc-art-sky)'/>", "viewBox": "0 0 1920 1080", "fit": "cover", "anchor": "bottom" },
    { "art": "…", "viewBox": "0 0 1920 1080", "fit": "cover", "anchor": "bottom", "maxHeightVh": 60 }
  ],
  "opacity": 1,
  "smallScreens": "bottomStrip"
}
```

- **Art** is the same strict SVG as all package art (allow-list above, colours only as
  `var(--cc-<token>)`, `none` or `currentColor`), with larger limits per layer (see Limits). It is
  drawn back to front, `aria-hidden`, without pointer events, below the tile pattern.
- **Fit and anchor** become the layer's `preserveAspectRatio`: `cover` fills the screen and crops
  (the anchor stays in view: `bottom` keeps the ground), `contain` shows the whole layer, `width` /
  `height` fit one side. `maxHeightVh` keeps a layer in the lower (or upper) part of the screen.
  On the classroom display (1536×703 with the browser bars, 1536×864 in full screen, 1920×1080)
  a 1920×1080 `cover` + `bottom` scene keeps its whole width at 16:9 and crops the sky when the
  window is wider than it is tall; draw the important things in the lower half and away from the
  far left and right edges.
- **Small screens** (below 40rem): `full` keeps every layer, `bottomStrip` shows only the last layer
  as a strip along the bottom, `hidden` shows none.
- **Text never sits on the scene.** Boxes, the top bar and the dock keep their surfaces; headings and
  lines directly on the page get a panel in `scene-scrim` (`html[data-scene]` in app.css). The
  validator checks `text` on `scene-scrim` at 7:1. A package may leave `scene-scrim` out: it is then
  the package's own `surface` (a note in the report).
- A scene is never inherited from the base theme, and Export of a built-in theme leaves its scene
  out (it is code, like the rest of its art).
- **Only on the classroom screen** (S17b, D-168). The scene and the ambient layer are drawn while the
  classroom screen shows (and inside previews). The teacher area, the admin pages and the sign-in pages
  use the default theme's colours, mascot and pattern without its scene, so tables and forms stay calm.

### Frame

```json
"frame": { "edge": "snowDrift", "trim": "candyStripe", "trimOn": ["routine", "core.timer"], "corners": "frost" }
```

- Only `edge` is required. `apply` lists the surfaces (default board boxes, student cards and the
  top bar; also `dock`, `cards` for ordinary cards on other pages and `dialogs`). `trimOn` lists
  board box keys (`BOX_KEYS` in `src/shared/classroomLayout.ts`; default the routine and the timer).
- Colours are **token names**: `snowColor` (the edge), `trimColors` (2–3) and `cornerColors` (1–3).
  Each preset has defaults (the table above). Nothing in a frame is CSS or SVG from the package.
- **Drawn in CSS pixels** (S17b, D-168): an edge or a long trim measures its own box and repeats its
  motif (a snow bump, a scallop, a torn tooth, a leaf, a bulb) a whole number of times; ends (a
  pencil's eraser and tip, the rounded ends of a drift) keep their size. A wide box gets more bumps,
  never wider ones. A snow drift is a puffy 30 px cap with a soft shadow edge and drips down both
  sides on board boxes, 20 px on student cards, 20 px under the top bar.
- With a scene, the classroom dock is content-width and centred on wide screens, so the scene shows
  on both sides (decided by `html[data-scene]`); on a phone the dock is one line of whole buttons,
  "More" and End lesson, and "More" opens every button over a few lines (S23b, D-183): no dock button
  is ever cut off or drawn under another, in any theme.
- The overlays sit outside the content box: the content's padding, its hit areas and the focus
  outline are unchanged (overlays over the card fade away while keyboard focus is inside it). Student
  cards, ordinary cards, the classroom top bar (its class name and buttons reach its corners) and
  phones get the edge only (the classroom screen's Compact density did too until S27c removed it, D-195); a board box's corner is a 21 px ornament on the box corner, at
  most 7 px out into the gaps and 14 px in, so it never sits on a control (e2e checks every corner against
  the board's buttons, links and the class name in every built-in theme and Snow Day); dialogs get the edge and the
  corners (drawn just inside their top, because dialogs scroll); the trim is only on the board boxes
  in `trimOn`.

### Ambient

```json
"ambient": { "preset": "snowfall", "density": 60, "speed": "slow", "size": "mixed", "color": "art-ground" }
```

- One canvas, at most 30 frames a second, paused while the page is hidden, sized in device pixels
  (1.25 on the classroom PC; capped at 2, and at 1.5 on phones). `density` is the number of
  particles on a 1920×1080 screen.
- It runs only with full motion: with the class animation switch off or reduced motion it draws
  **one still frame**, also when reduced motion is switched on while the page is open. It is not part of the celebrations and dims while one is on screen. It is
  silent.
- A picture theme has no canvas: its `ambient.sprites` move slowly in the space around the boxes, at Full
  with full motion only, and are absent otherwise (S56c, D-327). The definition's optional `ambientPaths`
  says for each sprite whether it crosses sideways (`drift`) or upwards (`rise`).
- A built-in picture theme with something important at the sides of its `scene.back` may give the optional `sceneEdges`
  (S57c, D-333; `themes/types.ts`): the picture is drawn again at each side, cut along that outline, so a 16:9 or 4:3 screen
  does not cut it off. Football cuts along the outlines of its trees (`football/sceneEdges.ts`); Pop Stage, whose backdrop is
  the same on both sides, lets the two halves meet in the plain middle (`popstage/sceneEdges.ts`, D-335). It is not a field
  of theme packages.

### Sets

```json
"sets": { "achievementFrame": "snowflake", "avatarFamiliesFirst": ["animals", "mythical"], "mascotFrom": "animals" }
```

- `achievementFrame` draws an ornament **around** the tier shape of every achievement (the tier
  keeps its shape, its colour token and its word). Students see it on their page too.
- `avatarFamiliesFirst` only reorders the avatar picker (families and ready-made avatars); nothing is
  hidden and a child's saved avatar never changes with the theme.
- `mascotFrom` is the built-in theme whose mascot a package without mascot art uses (default: the
  base theme's).
- **One mascot everywhere:** built-in illustrations draw the active theme's mascot (a mascot context
  in `themes/art.tsx`), so a package that keeps base illustrations shows its own mascot in them.
- **Picture mascots (S52, D-305).** The built-in mascots (Compy, Fındık, Yıldız) are pictures, not SVG
  code: `<Mascot>` draws a plain `<img>` (decorative `alt=""`, or the mascot name where it is labelled;
  explicit width and height; `lazy` for a grid below the fold), and illustrations draw the same file as
  an SVG `<image>` in the 100×100 box. A package that brings `art.mascot` (SVG, five poses) draws its
  SVG exactly as before. A package without mascot art gets the **picture** of `sets.mascotFrom`, else of
  its base theme. **`mascot-*` colour tokens do not recolour a picture**: a package that only changed
  `mascot-*` tokens to recolour the borrowed built-in mascot now shows the picture in its own colours;
  to recolour a mascot, bring SVG mascot art (the `ocean` and `peppermint-snow-day` examples have
  some). The tokens stay valid and still colour package SVG art, the sparkles and confetti of built-in
  illustrations and the classroom frame's trim. The three built-in example files carry no mascot art
  (a built-in's art stays with its theme), so AI tools find complete SVG mascot examples in `ocean`
  and `peppermint-snow-day`. The pictures are original (docs/ASSETS.md); the crop and conversion are
  `scripts/mascot-pictures.ts`.

### The built-in themes (S17b, D-168)

Animals and Classroom use the v1 engine (mockup `docs/design/mockups/2026-11-11-theme-engine/ThemedBoard.dc.html`); Explorer is a picture theme since S57a (D-331) and has no v1 scene, frame or ambient:

| Theme | Scene | Frame (edge / trim on routine and timer / corners) | Ambient | Sets | Sound style |
|---|---|---|---|---|---|
| Explorer (Compy) | pictures: hills, a tent, round trees, a dotted trail; map-line pattern | outline (D-324): `deckled` / `stitched` on the four big boxes / compass on the lesson box | pictures at Full: paper plane, leaf, bird | `shield`; space, animals | `marimba` |
| Animals (Fındık) | meadow, sun, clouds, round trees, flowers, a burrow | `none` / `garland` (leaf vine with flowers) / `leaf` | `leaves`, slow | `classic`; animals, sea | `musicBox` |
| Classroom (Yıldız) | sunny classroom wall, windows, bunting, bookshelves, a plant, a star | `scallop` / `pencil` / `star` | none | `star`; robots, space | `chimes` |

The scenes of Animals and Classroom are React SVG in `src/client/themes/<key>/scene.tsx`: tokens only and within the package
scene limits (`tests/client/theme-builtins.test.tsx` runs them through the same sanitiser); the last
layer is the phone strip, so it carries the ground and the props. Export (and the generated
`docs/examples/<key>.theme.json`) includes the frame, ambient, sets and sound style, not the scene.

### Recipe for agents: a scene, frames and snow

1. Start from a valid package (an export, `ocean` or [peppermint-snow-day](examples/peppermint-snow-day.theme.json)).
2. Draw the scene in a 1920×1080 box, far to near (sky and far hills, trees, houses), only with
   tokens (`art-sky`, `art-ground`, `deco-*`, `mascot-*`, `surface`); use `opacity` on shapes for
   lighter tones. Keep every layer under the limits; `fit: cover`, `anchor: bottom`.
3. Pick a frame from the presets, choose token colours that suit the palette, keep `trimOn` short
   (one or two boxes).
4. Add `ambient` only if it suits the world (snow, leaves) and keep `density` modest (40–80).
5. Run `validateThemePackage` (or `validate_theme` over MCP; `preview_theme` lists the engine fields
   with every default filled in) and fix every error. Look at the Admin → Themes preview with
   **Motion on** and **Motion off**; enabling stays an administrator's step.

## Sound

### Events

`SOUND_EVENTS` in `types.ts`. Code names the **event**, never a sound:

| Event | Played when | Priority |
|---|---|---|
| `tap` | class counter tap, attendance tap | 1 |
| `pointAwarded` | a counter tap for one student | 1 |
| `undo` | undo of a tap or a shuffle | 1 |
| `stageChange` | routine stage changes | 2 |
| `groupShuffle` | groups shuffled | 2 |
| `assistantCheck` | an assistant duty ticked | 2 |
| `thresholdReached` | a tap that fills the class bar | 3 |
| `secretDrumroll`, `secretReveal` | Secret Student reveal show | 3 |
| `timeUp` | the timer ends and the class chose "chime" (or as the fallback) | 4 |
| `softChime` | the end of a celebration or reveal show with reduced motion or animations off | 2 |
| `fanfare`, `clapping`, `fireworks` | the end of the reveal show, celebrations (full motion only) | 4 |
| `lessonStart` | Begin lesson pressed (S14a) | 3 |
| `lessonEnd` | Save and end lesson pressed (S14a) | 3 |
| `timerStart` | the lesson timer is started (S14a) | 2 |
| `achievementGiven` | an achievement given in class without the celebration (S14a) | 3 |
| `soundTest` | **Test sound** in the Display popover, the "Turn sound on" chip (S14a) | 2 |
| `groupMove` | a student moved to another group (declared in S14a, played from S14c) | 1 |

### Making a pack

```ts
import { makeSoundPack } from '../soundPack.ts';

sounds: makeSoundPack(
  { root: 523, wave: 'triangle', scale: 'major', gain: 0.11, tempo: 1 },
  { timeUp: [{ freq: 660, at: 0, dur: 900, type: 'sine', gain: 0.15 }] }, // optional overrides
),
celebration: { colors: ['accent', 'deco-1', 'deco-2', 'deco-3', 'success'] },
```

- `root` (Hz) and `scale` (`major` bright, `pentatonic` playful) set the melody; `wave` the timbre
  (`sine` soft, `triangle` warm, `square` buzzy — use sparingly); `tempo` > 1 is snappier; `gain` 0.05–0.2.
- A `ToneNote` is `{ freq, to?, at, dur, type, gain }`: `to` glides the pitch; `type: 'noise'` is
  band-passed white noise centred on `freq` (claps ~1.4–2.3 kHz, drums ~250–350 Hz, crackle ~3 kHz).
- `style` (S17b) picks the instrument; see below.
- Everything is synthesized. **Never add audio files** to a theme; if a recorded sound is ever
  needed it must be CC0 and listed in [ASSETS.md](ASSETS.md) with its source and licence.

### Instrument styles (S17b, D-168)

`sounds.style` (packages) or `style` in `themeSounds` (built-in themes) chooses how every tone note
of the pack sounds; the melody, timing and gains stay the same:

| Style | Character | Used by |
|---|---|---|
| `tones` | the plain `wave` oscillator of S13b (the default when `style` is absent) | Ocean |
| `bells` | bright, slightly inharmonic overtones that ring out | Snow Day |
| `marimba` | a warm wooden note with the 4th harmonic, quick to fade | Explorer |
| `chimes` | airy, a soft attack and a slow shimmer | Classroom |
| `musicBox` | a plucked comb tine: very fast attack, short bright overtones | Animals |

A style is data (`SOUND_VOICES` in `src/shared/themePackage/sound.ts`): sine partials, each with a
frequency ratio, a share of the note's gain and how long it lasts inside the note, plus an attack.
The shares add up to 1 and every partial ends by the note's end. Partials with their own attacks,
decays and (for bells and chimes) inharmonic ratios never line up, so their sum would peak 1 to 3 dB
under the note's gain; `notePartials` therefore simulates the note as the SoundManager plays it
(`partialsPeak`, at 192 kHz so it finds the peak of the continuous wave, wherever the output samples
fall: S21a) and scales the shares so the sum really peaks at the note's gain. So every
limit above (note gain, cue length, loudness at volume 80 and 100, the switches, the volume, the
unlock path) applies unchanged and `soundPackProblems` checks a styled pack exactly like a plain one;
a test renders what the SoundManager schedules and checks the tap of every built-in theme and Snow
Day against −12..−6 dBFS, and `e2e/sound-loudness.spec.ts` renders every cue through Chromium's real
chain (S21a). Partials above
8,000 Hz are left out. Noise notes (claps, drum rolls, crackle) are not styled. A package never puts
a style inside a note; its `overrides` play in the theme's style. In Admin → Themes the preview says
"Instrument: …" and its sound buttons play in that style; over MCP `theme_schema` lists the styles,
`validate_theme` refuses an unknown one and `preview_theme` reports `soundStyle`.

### Playing

- In components: `const play = useThemeSound(); play('groupShuffle')`.
- Outside components (command senders): `playEvent('tap')` from `src/client/themes/index.tsx`.
- With an explicit display state (previews, "Try" buttons): `playThemeSound(display, theme, name)`.

All three go through the **SoundManager** (`src/client/themes/soundManager.ts`): one AudioContext,
the class volume on a master gain, mute when the class or device switch is off, priorities with
ducking (a louder cue lowers quieter ones to 30 %, a quiet cue under a loud one starts at 30 %), taps
closer than 50 ms merged. Never create an `AudioContext` or call `speechSynthesis` from a component.

### Unlock, loudness and status (S14a, D-145)

- **Unlock.** Browsers start WebAudio only from a user gesture. `installSoundUnlock()` (in each
  `main.tsx`) listens to `pointerdown`, `pointerup`, `touchend`, `click` and `keydown` and keeps
  listening until the context really runs; it arms again when the browser suspends or interrupts the
  context or the page is shown again. `sounds.unlocked` is the context state, never a guess. A control
  that unlocks audio in its own press handler carries `data-unlocks-sound` (`SELF_UNLOCK_ATTR`).
- **Loudness.** Master (class volume, squared curve) → compressor (−24 dB, ratio 6, hard knee,
  attack 1 ms; the browser adds about +12 dB makeup) → makeup ×2.2 → soft ceiling → speakers. Notes
  stay ≤ 0.3 each. A tap at volume 80 must peak between −12 and −6 dBFS and no cue may reach 0 dBFS at
  volume 100: `outputPeakDb(playedPeak(cue), volume)` models what a cue reaches (`playedPeak` follows
  the note envelopes and plays the noise samples themselves); the clip check takes the worst case
  instead, every overlapping note at its full gain (`loudestMoment`), through `compressedPeakDb`, the
  level before the ceiling. `tests/client/themes.test.tsx` checks every theme's pack. A
  theme that makes its taps much quieter or its chords much louder fails there; change `gain` in
  `makeSoundPack`.
- **What really plays (S21a, D-173).** `e2e/sound-loudness.spec.ts` runs the SoundManager in Chromium
  on an OfflineAudioContext for every event of every built-in theme, Snow Day and every style at
  volume 80 and 100, with and without the soft ceiling, and checks both sides of the model: every cue
  plays between 1.6 dB under (tone cues; cues with noise 0.5 dB) and 0.75 dB over
  `outputPeakDb(playedPeak(cue), volume)`, and before the ceiling at most 0.75 dB over
  `compressedPeakDb`. Measured: 1.4 dB under (a 44 ms square tap, whose attack shaves the peak) to
  0.65 dB over; taps within 0.25 dB; noise cues within 0.1 dB. The model (since the S21a review) adds
  up what each note really has left at each moment: the SoundManager's envelopes (exponential attack,
  exponential decay to 0.0001 by the note's end) and, for noise, the same buffer and band-pass at
  48 kHz. Adding the full gains of every note whose window overlaps (`loudestMoment`) put tonal
  sequences 3 to 7 dB and the drum roll 12 to 19 dB over what plays. Levels at volume 80 (dBFS):

  | Cue | Explorer | Classroom | Styles at gain 0.1 |
  |---|---|---|---|
  | tap | −8.6 | −10.4 | −9.3 to −9.6 |
  | soft chime | −10.2 | −12.0 | −11.1 |
  | stage change | −6.1 | −7.9 | −6.8 to −7.0 |
  | fanfare | −3.6 | −4.6 | −3.8 to −4.3 |
  | clapping | −10.4 | −10.8 | −11.2 |
  | Secret Student drum roll | −20.6 | −22.3 | −21.5 |

  The drum roll is low noise (260 to 340 Hz through a narrow band), so it plays about 12 dB under a
  tap; whether it is loud enough under the reveal on the classroom speakers is the owner's hearing
  check (S17b), not changed here. Three things in the chain explain the "7 dB under" of the S17b
  review and are handled:
  - a **new compressor** reaches its makeup gain only after it has run for a while (its level detector
    starts at zero), so a cue started at once played up to 12 dB quieter. The SoundManager plays the
    first sound of a new chain `LOUDNESS.settleMs` (300 ms) after it built the chain; later cues start
    at once;
  - Chromium reads an oscillator frequency that is set only by an event at the note's start once per
    128-sample block: the first block played at the default 440 Hz, every partial of a styled note in
    phase, up to 2.7 dB over the note's gain. Oscillators now start at their own frequency;
  - over the threshold the compressor needs its **attack** to pull a sudden start down, so the first
    milliseconds pass over the settled curve: 1.7 dB with the old 3 ms attack; with 1 ms at most
    0.65 dB for the class packs and 1 dB for the loudest packs the parameters allow. A **soft ceiling**
    (a WaveShaper, linear up to −3 dBFS, never reaching −1 dBFS) follows, so no transient, chord of
    notes at the cap or loud clip can reach 0 dBFS. Taps and every class pack at volume 80 stay under
    its knee; at volume 100 the loudest cues (fanfare, time's up: about −3 dBFS; gain-0.2 packs up to
    −1.4 dBFS before the ceiling) sit a little into the knee and come out at most 0.25 dB quieter, and
    chords of 5 or 10 notes at the gain cap (up to +2.2 dBFS before it) come out under −1 dBFS. The
    spec checks that the ceiling bends them exactly by `softCeiling` (within 0.1 dB).
- **Status.** `useSoundStatus()` (from `themes/index.tsx`) returns `running`, `locked`, `unavailable`,
  `mutedClass`, `mutedDevice` or `volumeZero` plus a snapshot (context state, last cue). The classroom
  top bar shows "Sound is off · Turn sound on" for `locked` and `mutedDevice`, and the Display popover
  has the Sound check with **Test sound** and **Copy diagnostics**. Use the hook for any other screen
  that must say why it is silent; do not read the AudioContext yourself.

### Time's up

`modules/lessons/timeUp.ts`: `planTimeUp(setting, can)` decides voice / clip / chime / none
(fallbacks: no English voice → chime, no clip → chime, sounds off → none); `announceTimeUp()` plays
it. The voice list is cached and refreshed on `voiceschanged` (`currentVoices()`), because browsers
fill it late. The teacher's clip is fetched ahead with `preloadTimeUp()` when the class is opened.

## Celebration

`celebrate(message?)` from `src/client/themes/Celebration.tsx`, mounted once (`<CelebrationLayer/>` in
the root layout):

| Class animations | OS reduced motion | What shows |
|---|---|---|
| on | no | full-screen mascot (`celebrate` pose + `celebrate` motion), canvas fireworks in `celebration.colors`, ~2.5 s |
| on | yes | mascot and still stars, opacity fade only (`cc-motion-reduced`) |
| off | — | nothing on screen |

Sounds come from `celebrationCues(mode)` in `src/client/themes/sequences.ts`: fanfare, then clapping
and fireworks with full motion; one `softChime` with reduced motion or animations off. They follow the
sound switches in every row. The overlay has
`pointer-events: none` and `role="status"` with the message, so it never blocks the teacher.

**In a picture theme** (S56c, D-326) there are no fireworks and nothing covers a text or a control: the
mascot and the message stand in the largest free rectangle of the screen for the same ~2.5 s, with
`celebration.sprites` on free spots. Where no rectangle holds a mascot of 140 px it is a moment of 1.4 s:
the whole screen under the `celebration-scrim` token, mascot and message in the middle. With reduced motion
both are still pictures. The classroom, the student page, the hall board and the preview follow the same rule.
Celebrations that come while one is on screen are shown after it, never as flashes: at most three wait, none
longer than 10 s, and none once the class, the lesson, the screen or the account has changed. One that waits
sounds with its picture. The message is always whole, in smaller letters when it is long.

**The top band** (`topBand`, Full, S56c, D-326) is no part of a celebration but follows the same idea: it is
drawn only in a gap of at least 340 px between the texts and controls of the classroom's top bar, faded over
48 px at both ends; otherwise the bar is plain in the `band` colour. The picture keeps its right edge, so its
right 316 px must look complete alone.

The Secret Student reveal (`modules/secret/SecretPanel.tsx`) is a sequence built the same way: a
state machine (countdown 3-2-1 → drum roll → cards one by one → fanfare) driven by timeouts, with a
"Show at once" button; with animations off it is skipped. Its cues come from `revealCue(mode, step)`:
the full show with full motion, only a closing `softChime` otherwise. A new sequence should get its
cues from a function in `sequences.ts` too, so reduced motion is handled in one place.

## National flags (S63a, D-349)

The app ships real flags that a theme package may place (S63b), drawn from the official geometry and
rendered as cloth. There is no national-day feature: no picture appears by date. A flag is **never
generated** by an image model, and a generated theme picture never contains a flag (THM-12).
Today the app has the Turkish flag only; other countries' flags come only if the owner asks.

- **Where the pictures come from.** `npm run gen:flag-pictures` (`scripts/flag-pictures.ts`) draws the flat
  master as an exact vector from the table of the Turkish Flag Law (No. 2893): length 1.5 G, outer crescent
  circle of diameter 0.5 G centred 0.5 G from the sleeve seam, inner circle of 0.4 G with its centre 1/16 G
  further towards the fly, the star's circumscribed circle of 0.25 G starting 1/3 G from the inner circle,
  sleeve 1/30 G, flag red `#E30A17`. It then renders the cloth by a fixed procedure: a gentle wave that
  moves each column of the flag up or down as a whole (at most 3.5 % of the flag's height; every column
  keeps its height, and the emblem tilts with the cloth by at most 12°, as on a real waving flag), fold shading and highlight bands that only darken or lighten (no hue shift; the
  folds fall so the star stays in the light and the emblem's white takes half the fold shadow, so the
  crescent and the star read as one white), and for the `pole` look a neutral grey pole with a finial and
  the white sleeve (tube-shaded, with a neutral hairline along its top and bottom). The result is committed as lossless WebP in `src/client/themes/flags/`; the flat master
  itself is never shipped.
- **Looks and sizes.** `wave` (the cloth alone, for a band or an ornament) and `pole` (on a pole), each with
  a flag field 96, 192 or 384 device pixels tall (`FLAG_PICTURES` and `flagPicture()` in
  `src/client/themes/flags/index.ts`; sizes and byte limits in `catalogue.ts`). Pick the smallest size whose
  flag is at least as tall as the drawn flag in device pixels.
- **Where an app flag may appear.** Only where a theme package places it (S63b: the top band, a celebration
  ornament, or beside the scene), in a free zone measured like every other decoration: upright, never under
  text, controls or focus rings, never as an ambient sprite. In a celebration it is a still ornament: it
  appears and goes without a transition (no fade, move, scale, rotation, opacity or transform animation)
  and is never part of a burst or confetti. Nothing in the app shows a flag before S63b.
- **Usage rules** (the builder's reading of Law 2893 and the Turkish Flag Regulation, pending a person's
  check against the regulation's text, which must happen before S63b lets a package place a flag; D-349;
  every caller keeps them): show the picture whole and at its own aspect (no crop, no stretch, no
  `object-fit: cover`); never tint, filter, recolour, fade, mirror, rotate or animate it; draw or write
  nothing over it; never use it as a floor, a strip along the bottom edge that other things stand on, a
  background pattern or anything that is stepped or sat on; never on clothing, covers or advertising. A flag carries meaning, so it gets a translated `alt` (not
  `aria-hidden`).
- **No extra ban machinery.** Themes are previewed and can be rejected before they reach a class screen;
  that is the gate (owner decision 9 of the Theming 2 brief).

## Recipes for agents

**New theme package** (no code) — see "Checklist for a package" above: export the closest theme,
change it, run `validateThemePackage`, import it on Admin → Themes.

**New built-in theme** — `npm run new:theme -- <key>`, then edit `tokens.ts` (colours: keep contrast),
`art.tsx` (illustrations; only `tok('…')` colours; the mascot is pictures, D-305), `index.ts` (motion, `makeSoundPack`
options, celebration colours). Run `npm run check` and `npx playwright test e2e/catalog.spec.ts`.
Open `/dev/catalog`: every pose, illustration, sound button and "Play the celebration".

**New sound event** — add the name to `SOUND_EVENTS` (`src/shared/themePackage/tokens.ts`), a
priority to `SOUND_PRIORITY` (`soundManager.ts`), a cue in `makeSoundPack`
(`src/shared/themePackage/sound.ts`; every theme and every package then has it), a label
`sound.<event>` in the staff dictionary `src/shared/i18n/areas/staff/en.ts` and `tr.ts` (D-182; in the
main dictionary `src/shared/i18n/en.ts` and `tr.ts` only if the student page shows it, which
`tests/scripts/i18n-split.test.ts` checks), and call `playEvent('<event>')` where it happens. The theme test
and the package validator check every pack.

**New colour token** — add it to `COLOR_TOKENS` and `TOKEN_DOCS` (`src/shared/themePackage/tokens.ts`),
give it a value in `base.ts` (and the theme token sheets where it differs), add its pair to
`CONTRAST_PAIRS` if it is text or UI on a surface, then `npm run docs:theming`. Packages made before
it get the value of their base theme; new packages must list it.

**New preset** (font, shadow, motion) — add it to `presets.ts` / `motion.ts`, run
`npm run docs:theming` (the schema lists presets) and say in DECISIONS.md why it is needed. A preset
is never raw CSS from a package.

**New celebration trigger** — call `celebrate(t('…'))` after the action succeeded (or optimistically
with the action). Do not celebrate on page load or on a poll: only on a teacher's action on this screen.
Pass `{ cause: <award ids> }`, and `{ place }` from `celebrationPlace()` when the call waits for the server (D-326).

**Do not** branch on `theme.key`, put colour literals outside token files, loop or repeat sounds,
play anything louder than gain 0.3, start audio before the first user gesture, render package art as
markup, or accept CSS from a package.
