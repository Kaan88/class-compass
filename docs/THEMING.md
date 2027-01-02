# Theming guide (for agents and developers)

How the classroom looks and sounds, and how to change it safely. Written so an AI agent can make a complete theme
package, its sounds included, in one pass. Every number here comes from the code or is tested against it.
Adding a built-in theme step by step (scaffold, art, checklist): [EXTENDING.md](EXTENDING.md#add-a-theme).
Agents working in the repository start with [AGENTS.md](../AGENTS.md). Structure of this guide: D-340.

- **Make a theme without code:** "Recolour packages" (format, recipe, dark themes), "Palette and contrast", "Sound".
- **Understand what is drawn:** "Decoration levels", "Picture slots and limits", "Frames", "Placement".
- **Change the app:** "Recipes for agents" at the end.

## The model

There are six **built-in themes**, all picture themes (D-337). A school can add a recolour of a built-in theme or a
version 2 picture bundle with its own pictures (D-342).

| | Built-in theme | Theme package |
|---|---|---|
| What it is | A manifest and pictures in `src/client/themes/<key>/`, with app-owned display settings | A JSON recolour ([schema](theme-package.schema.json), [example](examples/harbour.theme.json)) or a `.cctheme` bundle |
| Who adds it | A developer, with a release | An administrator on **Admin → Themes**, no release |
| Pictures | Its own files, named in the manifest | The base's pictures for a recolour; named slots and optional built-in references for a bundle |
| Colours, letters, shapes | Token sheet and presets | Hex colours, numbers in ranges and preset names |
| Sounds | `themeSounds(params, overrides)` | The same parameters, instrument style and hand-made cues, as data |
| Checked by | `npm run check` | The shared validator, on import and again when it is enabled |

| Key | Name | Mascot | Frame of the big boxes | Instrument |
|---|---|---|---|---|
| `explorer` (default) | Explorer | Compy, a compass | torn paper edge, stitched line | `marimba` |
| `deepsea` | Deep Sea | Deniz, a turtle | wavy edge, plain line | `chimes` |
| `football` | Football Day | Bramble, a hedgehog | slightly wavy edge, stitched line | `marimba` |
| `arena` | Arena | Tavi, a runner | straight edge, dashed line on the routine; plain timer with a corner bumper | `bells` |
| `popstage` | Pop Stage | Luma, a rabbit | straight edge, plain line | `bells` |
| `strawberry-milk` | Strawberry Milk | Pamuk, a bunny | scalloped edge, candy stripe | `musicBox` |

Both kinds become the same `ThemeDefinition` (`src/client/themes/types.ts`) at run time: a built-in is listed in
`src/client/themes/registry.ts` and in `THEME_KEYS` (`src/shared/themes.ts`), a package goes through
`definitionFromPackage` (`src/client/themes/custom.tsx`). Components never branch on a theme key: they use CSS
variables (`var(--cc-*)`) and the helpers in `src/client/themes/index.tsx`. A theme changes how things look and
sound, never what they mean (THM-3).

### Where the active theme comes from

| Screen | Theme |
|---|---|
| Classroom display | the class's `theme`, set by its teachers in Class settings or by an administrator |
| Student page | the theme of the student's first class |
| Super Speakers board and scorer app | the board theme in Admin → Super Speakers |
| Teacher and admin pages, sign-in | `DEFAULT_THEME` (`explorer`, D-339): its colours, pattern and dialog frame, no scene |
| Previews and the catalogue | the nearest `ThemeProvider` / `ThemeScope` |

A stored theme key is an open string: a built-in key or the key of a package. The server checks a changed key with
`assertThemeUsable` and sends `effectiveTheme` to screens, so a draft, a disabled or deleted package and an unknown
key all show the default theme, never an error. Disabling a package keeps its classes' choice; deleting it moves
them, and the board, to the default. A screen loads an enabled package from `GET /api/themes/custom/:key` (public,
no school data) and checks it again when it becomes visible and every five minutes, so a replaced package arrives
without a reload. During the first load the page uses the default colours without the default's pictures or sounds.
If the request fails or has not finished after 10 seconds, the full default theme applies until a package arrives
(D-363). A celebration that started without sound stays silent; its cues are not replayed.

## Decoration levels

A theme has a `level` that says how many of its pictures are drawn (D-323). Every slot has a lowest level.

| Level | What is drawn |
|---|---|
| `calm` | Colours, letters and the faint background pattern. No scene, frame, mascot or illustration; an empty state stays words |
| `balanced` | Also the scene (the strip of it on the student page), mascot, illustrations, frames with their corner picture, celebration pictures and the floating dock |
| `full` | Also the card texture, the top bar's colour and picture, the counter pieces, the drifting pictures and the mascot on the student page |

- All six built-in themes are `full`. A package may set its own `level`; left out, it is the base's.
- **Simple look** is a switch of the class (Class settings → Classroom display, D-330). It draws any theme, packages
  too, at `calm`, on the classroom screen and on the pages of the class's students. The hall board has no such switch.
- The **hall board** (D-365) also draws the outline on its name plates, bunting in `accent`, `deco-2` and `deco-3`,
  `mascot.cheer` (all from `balanced`) and the first three `ambient.sprites`, still, at `full`. Its plinths are `accent`
  and `accent-strong` with some `deco-2` and `deco-1`, shaded with `shadow-color`; its plates are `surface` with some
  `accent-soft`. Each of these is left out where the text on it would fall under 4.5:1.
- The **scene** is drawn on the classroom screen, the hall board and the scorer, never on a phone. The texture and the
  drifting pictures belong to the classroom screen alone. The student page has the strip instead of the scene.
- In code: `useDecoLevel()` and `slotPicture(def, slot, level)`. Each slot component gates itself; never hide a slot
  with CSS.

## Picture slots and limits

A built-in theme's art is one WebP file per slot (sprite slots: a few). Packages use the same pictures through their
base. The table is generated from `src/shared/themePackage/slots.ts` (D-320):

<!-- BEGIN GENERATED slots (npm run docs:theming; do not edit by hand) -->

| Slot | Kind | Stored size (px) | Largest file | Drawn from | Use |
|---|---|---|---|---|---|
| `mascot.idle` | cutout | 512×512 | 64 KB | `balanced` | The mascot in one pose (all five when using own files, one shared crop box). Balanced: board celebrations and empty states; Full adds the idle pose on the student page. |
| `mascot.cheer` | cutout | 512×512 | 64 KB | `balanced` | The mascot in one pose (all five when using own files, one shared crop box). Balanced: board celebrations and empty states; Full adds the idle pose on the student page. |
| `mascot.thinking` | cutout | 512×512 | 64 KB | `balanced` | The mascot in one pose (all five when using own files, one shared crop box). Balanced: board celebrations and empty states; Full adds the idle pose on the student page. |
| `mascot.celebrate` | cutout | 512×512 | 64 KB | `balanced` | The mascot in one pose (all five when using own files, one shared crop box). Balanced: board celebrations and empty states; Full adds the idle pose on the student page. |
| `mascot.sleepy` | cutout | 512×512 | 64 KB | `balanced` | The mascot in one pose (all five when using own files, one shared crop box). Balanced: board celebrations and empty states; Full adds the idle pose on the student page. |
| `illustration.lockScreen` | cutout | 560×560 or 800×560 | 96 KB | `balanced` | An illustration, sized by the app (560×560 for the built-ins, 800×560 for generated ones). |
| `illustration.emptyState` | cutout | 560×560 or 800×560 | 96 KB | `balanced` | An illustration, sized by the app (560×560 for the built-ins, 800×560 for generated ones). |
| `illustration.threshold` | cutout | 560×560 or 800×560 | 96 KB | `balanced` | An illustration, sized by the app (560×560 for the built-ins, 800×560 for generated ones). |
| `illustration.startLesson` | cutout | 560×560 or 800×560 | 96 KB | `balanced` | An illustration, sized by the app (560×560 for the built-ins, 800×560 for generated ones). |
| `illustration.endLesson` | cutout | 560×560 or 800×560 | 96 KB | `balanced` | An illustration, sized by the app (560×560 for the built-ins, 800×560 for generated ones). |
| `illustration.celebration` | cutout | 560×560 or 800×560 | 96 KB | `balanced` | An illustration, sized by the app (560×560 for the built-ins, 800×560 for generated ones). |
| `scene.back` | cover | 1920×879 | 400 KB | `balanced` | The scene behind the board (2.185:1); detail at the left, right and bottom, the middle quiet. |
| `scene.strip` | cover | 960×440 | 60 KB | `balanced` | The student page strip: a crop of the scene (derived or its own), never the desktop scene on a phone. |
| `pattern` | tile | 512×512 | 64 KB | `calm` | Full-colour background tile, shown at a 256 px repeat and the theme patternOpacity. |
| `texture` | tile | 512×512 | 64 KB | `full` | Near-white surface texture under cards and student cards. |
| `topBand` | cover | 3072×180 | 64 KB | `full` | Top bar band; decoration only in the right quarter, drawn only in the measured free zone. |
| `counter.empty` | cutout | 128×128 | 12 KB | `full` | An empty counter piece (its shape differs from the filled one: status never by colour alone). |
| `counter.filled` | cutout | 128×128 | 12 KB | `full` | A filled counter piece. |
| `frame.cornerAccent` | cutout | 192×192 or 96×96 | 24 KB | `balanced` | The only frame picture: half tucked behind a corner of the boxes the theme names. |
| `ambient.sprites` | cutout | 96×96 | 8 KB, at most 4 pictures | `full` | Drifting ambient sprites (Full and full motion only). |
| `celebration.sprites` | cutout | 128×128 | 12 KB, at most 6 pictures | `balanced` | Celebration burst sprites, only on free spots. |

Budgets of one theme: `scene.back`, `pattern`, `frame.cornerAccent`, `mascot.idle` together at most 900 KB; `scene.strip`, `pattern`, `mascot.idle` (the student home) at most 200 KB; all pictures at most 4 MB.

<!-- END GENERATED slots -->

- **An empty slot is plain.** It is never filled with another theme's picture. Only the lock screen, threshold and
  start lesson illustrations have a stand-in: the theme's own sleepy, cheering and idle mascot.
- **Pictures are never recoloured.** The scene, the mascot and the illustrations keep their own colours in every
  package, whatever its tokens say.
- **Two pictures lie under text:** the pattern (under the page) and the texture (under the cards). The top bar has a
  third, painted on a ground of its own. A package keeps each of them only while its own text can be read there; see
  "Pictures that are left out".
- Pictures are decoration: `aria-hidden` and no pointer events. A mascot that is labelled has a translated `alt`.
- Built-in pictures come from `npm run gen:theme-pictures` (D-329), which checks size and weight. Theme builds
  (S61) also fit generated and uploaded art to the slot. A picture URL reaches CSS only through `pictureVars`
  (`src/client/themes/css.ts`), never through a token value.
- **Art for a theme build:** leave clear space around the full subject of a cut-out. Point contact is fine, but a
  broad cut against the original edge cannot be repaired. Real transparency is best, including inside holes.
  The generation prompt names one fallback key colour for the entire ground and holes, with no gradients, texture
  or shadows. The app removes matching painted ground; a white patch enclosed by ordinary cut-out art (such as a
  mascot's belly) stays. A painted ground that leaves a broad translucent haze is refused. Matching a reference is
  requested only when one is sent; a mascot pose is still fitted by its bounds and shares the other poses'
  baseline. The band fits the whole decoration from the right side into its shallow panel, and card textures use
  pale but visible grain with repaired seams. D-373: pattern prompts ask for simple objects on almost white;
  card grain has no extra words. Small cut-outs get roomy margins, and a named object in extra
  words takes precedence over the suggested motif. Transparent art is cropped at source resolution before
  fitting. Only the unmodified winged float requests a wide canvas and automatic flapping; older
  winged requests with extra words also do not flap. After a cut-off, check the smaller subject request
  before paying again. Generated and uploaded tiles wrap at a quiet join. Try a narrow wrap repair and
  progressively stronger blur before reducing colours or lowering resolution. Colour steps are anchored
  to the tile's most common original colour to keep flat grounds pale. The decoded seam and byte limits
  do not change.
  Saving keeps the checked tile bytes; the same package text contrast checks still apply.
- What a built-in may also set, and a package takes from its base: `sceneEdges` (keeps the sides of the scene on 16:9
  and 4:3 screens, D-333), `ambientPaths` (the sprite moves by index, D-369), `stripStrength` and
  `stripPosition` (the student strip, D-328).

## Frames

The app draws the frame; a theme only names presets, numbers and colour tokens in `outline` (D-324, D-325). One
outline around a box gives its surface, border and shadow, and, moved inward, a decorative line (the **trim**). The
only picture is the **corner accent** (`frame.cornerAccent`), half tucked behind a top corner.

- **What gets a frame:** the big boxes of the classroom board and dialogs, from `balanced`. Student cards, the
  students box, the top bar and the dock have none. Dialogs have no trim. A phone gets the edge only.
- **Where:** `trimOn` and `cornerAccent.boxes` name board boxes. A box that is hidden or in the dock gets nothing,
  and its accent never moves to another box.
- **A trim is only decoration:** it hides while keyboard focus is inside the box.

```json
"outline": {
  "radius": 16, "edge": "scallop", "amp": 4, "ampSmall": 2,
  "border": { "weight": 1, "token": "border" },
  "shadow": "cushion", "shadowDialog": "floating",
  "trim": { "preset": "dashed", "token": "accent", "weight": 1.5, "opacity": 0.5, "offset": 6 },
  "trimOn": ["routine", "core.timer"],
  "cornerAccent": { "boxes": ["routine"], "dialogs": [], "side": "left", "size": 44, "dx": 0, "dy": 0 }
}
```

| Field | Meaning |
|---|---|
| `radius` | Corner radius of the big boxes and dialogs, px |
| `edge`, `amp`, `ampSmall` | Shape of the top edge and how high it is, px; `ampSmall` is for low boxes. With `straight` use 0 for both |
| `border` | Weight (px) and colour token; `strongWeight` and `strongToken` (optional) are for dialogs |
| `shadow`, `shadowDialog` | Shadow presets of boxes and dialogs |
| `trim` | `null`, or the line: preset, colour token, weight, opacity, distance from the edge. `candyStripe` also needs `token2` |
| `cornerAccent` | `null`, or the base's corner picture: boxes, dialog sizes, side, size and offset (negative = away from the box) |

The presets a package may name (generated from the code; the numbers are in the limits table under "Recolour
packages"):

<!-- BEGIN GENERATED engine (npm run docs:theming; do not edit by hand) -->

| Field | Presets |
|---|---|
| `level` | `calm`, `balanced`, `full` |
| `outline.edge` | `straight`, `softWave`, `deckled`, `scallop` |
| `outline.trim.preset` | `none`, `solid`, `dashed`, `stitched`, `dotted`, `candyStripe` |
| `outline.shadow` / `outline.shadowDialog` | `none`, `soft`, `paper`, `cushion`, `raised`, `floating` |
| `outline.cornerAccent.dialogs` | `normal`, `wide` |
| `outline.trimOn` / `outline.cornerAccent.boxes` | `core.timer`, `core.students`, `core.dock`, `routine`, `focus`, `counters`, `attendance`, `assistant`, `secret`, `groups`, `homework`, `achievements`, `lessonGoal`, `classPoints`, `classPointsBoard` |
| `sets.achievementFrame` | `classic`, `ornament`, `snowflake`, `star`, `shield` |

<!-- END GENERATED engine -->

**Sets.** `sets.achievementFrame` draws an ornament around every achievement; its tier keeps its shape, colour and
word. `sets.avatarFamiliesFirst` only changes the order in the avatar picker. Nothing is hidden, and a child's saved
avatar never changes with the theme.

## Placement

Nothing decorative covers a text or a control (THM-8, D-326). The engine measures the screen and uses what is free, so
no theme and no package can set a position.

- **Top bar picture:** only in a gap of at least 340 px between the bar's texts and controls; otherwise the bar is plain.
- **Drifting pictures:** at `full` with full motion only, and each shows only while all of it is clear of every box.
  With reduced motion or the class's animations off there are none (D-327).
- **Celebration:** in the largest free place, or for 1.4 seconds over the darkened screen; see "Celebrations".
- A component with text or controls on the classroom, student or hall screen carries `data-cc-solid`; that is how the
  engine finds it. Headings that stand on the page get a panel in `scene-scrim`.

## Palette and contrast

Colours are semantic tokens. A package must list every token of the table below except `print-ink` and `print-paper`
(always black on white, D-120); only `scene-scrim` may be left out and is then the package's `surface`. Values are
opaque `#rrggbb`; only `overlay`, `shadow-color` and `avatar-outline` may be `#rrggbbaa`.

Choose the palette in this order. The validator checks every pair (WCAG contrast).

1. **Page and cards.** `bg`, `surface` and `text` first. Classroom text is read from the back of the room, so `text`
   needs **7:1** on `bg`, `surface` and `scene-scrim`, and 4.5:1 on `surface-2` and `accent-soft`. `text-muted` needs
   4.5:1 on `bg`, `surface` and `surface-2`.
2. **Accent.** `accent-text` needs 4.5:1 on `accent`. The app derives `accent-strong-text` for text on
   `accent-strong`: it keeps `accent-text` if it reaches 4.5:1 there, otherwise using whichever of black or
   white has higher contrast. `accent-strong` is also link text: 4.5:1 on `bg`, `surface` and `accent-soft`.
3. **Accent apart from danger and warning (D-322).** `accent` must be at least **50°** of OKLCH hue away from `danger`
   and from `warning`, and `accent-strong` from `danger-strong` (error `HUE`). A darker red does not help; another hue
   does. If a red, orange or yellow accent clashes with the selected status inks, keep it by selecting status inks
   that meet the hue gap, or put it into `bg`, `surface-2`, `accent-soft` or a trim. A grey accent passes beside a
   clear red and amber; two greys never do.
4. **Status.** `success`, `warning` and `danger` keep their meaning in every theme (green, amber, red) and need 4.5:1
   on `surface` and on their own `-soft` colour; `on-strong` needs 4.5:1 on `danger` and `success`.
5. **Counter levels.** `level-0` to `level-3` stay neutral, amber, deeper amber, soft red, each with `text` at 4.5:1.
6. **Parts at 3:1 on `surface`:** `border-strong`, `focus` (on `bg` too), `icon-accent`, `segment-on` and the counter
   colours `counter-teal`, `-plum`, `-rust`, `-leaf`, `-berry`. For icons on those five fills, derived
   `counter-icon-ink` uses `on-strong` if it reaches 3:1 on **all five** and otherwise uses `surface`.
   It is not set in a package. Text on a fill still needs at least 4.5:1.
7. **Celebration banner.** During a celebration the screen is dimmed with a dark shade of `bg`. The banner's `surface`,
   or its `border-strong` border, needs 3:1 on it.
8. **Avatars and badges.** Copy them from the base. `avatar-text` is checked on every avatar hue with the `avatar`
   saturation and lightness; `avatar-ink` or `avatar-white` needs 3:1 on every avatar colour and skin tone. Keep the
   12 skin tones a wide, realistic range. `badge-ink` should stay readable on the four badge colours (tested for the
   built-ins, not checked in a package).
9. **Tokens nothing draws.** `pattern`, `mascot-*`, `art-*` and `badge-shine` are kept in the format. Copy them; changing
   them changes nothing on screen.

Status is never colour alone: icons, shapes and words always come with it.

**Two derived colours** are not entries in `colors`. When an imported theme has a band picture, its `band` is
the borrowed picture's ground or the uploaded picture's optional opaque `bandColor`; at `full` it fills the top bar,
also where the bar has no room for the picture. Without a band picture the top bar uses `surface`. Both grounds must pass their text contrast checks. `celebration-scrim` is the dark shade of `bg`.

### Token table

<!-- BEGIN GENERATED tokens (npm run docs:theming; do not edit by hand) -->

110 colour tokens, emitted as `--cc-<token>`. Contrast rules use WCAG ratios (`fg on bg ≥ min`). Values are those of the built-in themes.

#### Page, cards and text

| Token | Used for | Contrast | explorer | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|
| `bg` | Page background. Classroom text on it needs 7:1 (AAA). | under text ≥ 7; under text-muted ≥ 4.5; under accent-strong ≥ 4.5; under focus ≥ 3 | `#f4efe3` | `#eaf6f8` | `#eff7e8` | `#edf1ff` | `#fbf5ef` | `#fff0f6` |
| `surface` | Cards, dialogs and inputs. Classroom text on it needs 7:1 (AAA). | under text ≥ 7; under text-muted ≥ 4.5; under accent-strong ≥ 4.5; under success ≥ 4.5; under warning ≥ 4.5; under danger ≥ 4.5; under border-strong ≥ 3; under focus ≥ 3; under icon-accent ≥ 3; under segment-on ≥ 3; under counter-teal ≥ 3; under counter-plum ≥ 3; under counter-rust ≥ 3; under counter-leaf ≥ 3; under counter-berry ≥ 3 | `#fffaf0` | `#fafdfd` | `#fffef8` | `#fffcf5` | `#fffcf7` | `#ffffff` |
| `surface-2` | Secondary surfaces: table stripes, panels inside cards, the empty counter segment. | under text ≥ 4.5; under text-muted ≥ 4.5 | `#efe4cc` | `#d8ecef` | `#dceed8` | `#dfe7ff` | `#ede8fa` | `#fce4ef` |
| `text` | Body and classroom text. | on bg ≥ 7; on surface ≥ 7; on scene-scrim ≥ 7; on surface-2 ≥ 4.5; on accent-soft ≥ 4.5; on level-0 ≥ 4.5; on level-1 ≥ 4.5; on level-2 ≥ 4.5; on level-3 ≥ 4.5 | `#14182b` | `#123440` | `#173d36` | `#182440` | `#271e3b` | `#3a1f3c` |
| `text-muted` | Hints and secondary text (4.5:1 on bg, surface and surface-2). | on bg ≥ 4.5; on surface ≥ 4.5; on surface-2 ≥ 4.5 | `#4f4a3d` | `#405f6a` | `#3f564e` | `#43516f` | `#594c68` | `#6d3b63` |
| `border` | Quiet dividers and card outlines (decorative, no contrast rule). | – | `#c3b49c` | `#bbd5d7` | `#b5cbb4` | `#c5cce2` | `#d1c6d3` | `#f3c7dd` |
| `border-strong` | Borders of inputs and controls (3:1 on surface). | on surface ≥ 3 | `#5b5140` | `#405f6a` | `#3f564e` | `#5d6b93` | `#7b6a8c` | `#a35c8d` |
| `overlay` | Dim layer behind dialogs (usually translucent, #rrggbbaa). | – | `#14182b8c` | `#1234408c` | `#173d368c` | `#1824408c` | `#271e3b8c` | `#3a1f3c8c` |
| `shadow-color` | Colour of card and dialog shadows (usually translucent). | – | `#51493829` | `#244b5429` | `#224c3724` | `#18244029` | `#34244e26` | `#3a1f3c24` |
| `scene-scrim` | Panel behind headings and text that sit on a theme scene (S17a). Classroom text on it needs 7:1 (AAA). Optional in packages: then the package surface. | under text ≥ 7 | `#fffaf0` | `#fafdfd` | `#fffef8` | `#fffcf5` | `#fffcf7` | `#fff7fb` |

#### Accent, focus and status

| Token | Used for | Contrast | explorer | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|
| `accent` | Primary buttons, selected states, links; the default counter colour and bar segment. | under accent-text ≥ 4.5 | `#305f4d` | `#14647b` | `#1855a1` | `#3045b8` | `#5044a4` | `#b52488` |
| `accent-strong` | Pressed primary buttons and accent text on the page and cards. | on surface ≥ 4.5; on bg ≥ 4.5; on accent-soft ≥ 4.5; under derived accent-strong-text ≥ 4.5 | `#244a3c` | `#0e4b5d` | `#123d78` | `#25358d` | `#37307a` | `#911c6d` |
| `accent-soft` | Selected rows, active navigation, soft accent backgrounds. | under text ≥ 4.5; under accent-strong ≥ 4.5 | `#ebddab` | `#d3eaf0` | `#dce8f7` | `#dde3fb` | `#e6e1f8` | `#ffdfef` |
| `accent-text` | Text on accent (primary button labels and student tile icons). | on accent ≥ 4.5 | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` |
| `focus` | Keyboard focus ring (3:1 on bg and surface). | on bg ≥ 3; on surface ≥ 3 | `#14182b` | `#123440` | `#173d36` | `#182440` | `#271e3b` | `#3a1f3c` |
| `success` | Success text and chips. | on surface ≥ 4.5; on success-soft ≥ 4.5; under on-strong ≥ 4.5 | `#17733f` | `#23664e` | `#276345` | `#176346` | `#14675c` | `#17733f` |
| `success-soft` | Success alert background. | under success ≥ 4.5 | `#dcf3e5` | `#dbf0e6` | `#d9f0df` | `#d8f0e4` | `#d6f1ea` | `#dcf3e5` |
| `warning` | Warning text and icons. | on surface ≥ 4.5; on warning-soft ≥ 4.5 | `#8a5100` | `#80571b` | `#855114` | `#805015` | `#805311` | `#8a5100` |
| `warning-soft` | Warning alert background. | under warning ≥ 4.5 | `#fff1d1` | `#fcf0d3` | `#fff0cd` | `#fff0d2` | `#fff0d4` | `#fff1d1` |
| `danger` | Error text and destructive buttons. | on surface ≥ 4.5; on danger-soft ≥ 4.5; under on-strong ≥ 4.5 | `#b3261e` | `#a13649` | `#a13649` | `#a13649` | `#a13649` | `#ab3516` |
| `danger-strong` | Pressed destructive buttons. | – | `#8c1d17` | `#7e2a39` | `#7e2a39` | `#7e2a39` | `#7e2a39` | `#892407` |
| `danger-soft` | Error alert background. | under danger ≥ 4.5 | `#fde3e1` | `#fbe3e6` | `#fbe3e6` | `#fbe3e6` | `#fbe3e6` | `#fde3e1` |
| `on-strong` | Text on danger and success fills. | on danger ≥ 4.5; on success ≥ 4.5 | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` |

#### Display banner (PIN-5)

| Token | Used for | Contrast | explorer | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|
| `display-banner-bg` | Background of the "visible on the classroom display" banner. | under display-banner-text ≥ 4.5 | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` |
| `display-banner-text` | Text of the display banner (4.5:1 on its background). | on display-banner-bg ≥ 4.5 | `#14182b` | `#123440` | `#173d36` | `#182440` | `#271e3b` | `#3a1f3c` |
| `display-banner-border` | Border of the display banner. | – | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` |

#### Counter levels (CNT-6)

| Token | Used for | Contrast | explorer | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|
| `level-0` | Student card level 0 (no reminders): neutral. | under text ≥ 4.5 | `#efe4cc` | `#d8ecef` | `#dceed8` | `#dfe7ff` | `#ede8fa` | `#f7e6ee` |
| `level-1` | Student card level 1: light amber. Never alone: the meter on a classroom card fills one of three squares per level (a "!" at level 3) and names the level for screen readers; the word is shown on no screen. | under text ≥ 4.5 | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` | `#fff1d1` |
| `level-2` | Student card level 2: deeper amber. | under text ≥ 4.5 | `#ffd27a` | `#ffd27a` | `#ffd27a` | `#ffd27a` | `#ffd27a` | `#ffd27a` |
| `level-3` | Student card level 3: soft red. | under text ≥ 4.5 | `#fde3e1` | `#fbe3e6` | `#fbe3e6` | `#fbe3e6` | `#fbe3e6` | `#fde3e1` |
| `level-edge-0` | Edge of a level 0 card. | – | `#8d7a58` | `#4a9ea5` | `#b5cbb4` | `#c5cce2` | `#d1c6d3` | `#f3c7dd` |
| `level-edge-1` | Edge of a level 1 card. | – | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` | `#8a5100` |
| `level-edge-2` | Edge of a level 2 card. | – | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` |
| `level-edge-3` | Edge of a level 3 card. | – | `#b3261e` | `#a13649` | `#a13649` | `#a13649` | `#a13649` | `#ab3516` |

#### Counter colours (CNT-12)

| Token | Used for | Contrast | explorer | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|
| `counter-accent` | Counter colour "accent": bar segments and the counter's chip. | – | `#305f4d` | `#14647b` | `#1855a1` | `#3045b8` | `#5044a4` | `#b52488` |
| `counter-accent-edge` | Edge and pressed state of counter colour "accent". | – | `#244a3c` | `#0e4b5d` | `#123d78` | `#25358d` | `#37307a` | `#911c6d` |
| `counter-teal` | Counter colour "teal": bar segments and the counter's chip. | on surface ≥ 3 | `#1f6f5c` | `#1f6f5c` | `#1f6f5c` | `#1f6f5c` | `#1f6f5c` | `#1f6f5c` |
| `counter-teal-edge` | Edge and pressed state of counter colour "teal". | – | `#175646` | `#175646` | `#175646` | `#175646` | `#175646` | `#175646` |
| `counter-plum` | Counter colour "plum": bar segments and the counter's chip. | on surface ≥ 3 | `#7a35a6` | `#7a35a6` | `#7a35a6` | `#7a35a6` | `#7a35a6` | `#7a35a6` |
| `counter-plum-edge` | Edge and pressed state of counter colour "plum". | – | `#642b88` | `#642b88` | `#642b88` | `#642b88` | `#642b88` | `#642b88` |
| `counter-rust` | Counter colour "rust": bar segments and the counter's chip. | on surface ≥ 3 | `#c25a22` | `#c25a22` | `#c25a22` | `#c25a22` | `#c25a22` | `#c25a22` |
| `counter-rust-edge` | Edge and pressed state of counter colour "rust". | – | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` | `#6e3f00` |
| `counter-leaf` | Counter colour "leaf": bar segments and the counter's chip. | on surface ≥ 3 | `#4f8a37` | `#4f8a37` | `#4f8a37` | `#4f8a37` | `#4f8a37` | `#4f8a37` |
| `counter-leaf-edge` | Edge and pressed state of counter colour "leaf". | – | `#17733f` | `#17733f` | `#17733f` | `#17733f` | `#17733f` | `#17733f` |
| `counter-berry` | Counter colour "berry": bar segments and the counter's chip. | on surface ≥ 3 | `#d6406a` | `#d6406a` | `#d6406a` | `#d6406a` | `#d6406a` | `#d6406a` |
| `counter-berry-edge` | Edge and pressed state of counter colour "berry". | – | `#8c1d17` | `#8c1d17` | `#8c1d17` | `#8c1d17` | `#8c1d17` | `#8c1d17` |
| `segment-on` | Filled segment of the class counter bar (3:1 on surface). | on surface ≥ 3 | `#305f4d` | `#14647b` | `#1855a1` | `#3045b8` | `#5044a4` | `#b52488` |
| `segment-off` | Empty segment of the class counter bar. | – | `#efe4cc` | `#d8ecef` | `#dceed8` | `#dfe7ff` | `#ede8fa` | `#f7e6ee` |

#### Icons, decoration, mascot and illustrations

| Token | Used for | Contrast | explorer | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|
| `icon-accent` | Menu tile icons and line work in illustrations (3:1 on surface). | on surface ≥ 3 | `#a8480f` | `#14647b` | `#1855a1` | `#3045b8` | `#5044a4` | `#8e4a86` |
| `deco-1` | Decoration colour 1: the frame line of some themes (an outline trim may name it). | – | `#1f6f5c` | `#7dcbc9` | `#69b66d` | `#7950ce` | `#c1b4d1` | `#ffb3d1` |
| `deco-2` | Decoration colour 2: the moon of the weather picture; an outline trim may name it. | – | `#c8642c` | `#ffa58a` | `#ffd065` | `#ff842f` | `#73d7c5` | `#ffd166` |
| `deco-3` | Decoration colour 3: an outline trim may name it. | – | `#cdbf9f` | `#e9c876` | `#58c4bc` | `#ffce46` | `#ffc46c` | `#b39ddb` |
| `pattern` | Kept in the format; nothing draws it (the pattern is a picture of the theme). | – | `#8a6d3b` | `#14647b` | `#1855a1` | `#3045b8` | `#5044a4` | `#d6689b` |
| `mascot-body` | Kept in the format; nothing draws it (a mascot is a picture with its own colours). | – | `#1f6f5c` | `#2f5bd3` | `#2f5bd3` | `#2f5bd3` | `#2f5bd3` | `#f2a7c3` |
| `mascot-belly` | Kept in the format, like mascot-body. | – | `#fffaf0` | `#dfe7fb` | `#dfe7fb` | `#dfe7fb` | `#dfe7fb` | `#fff0f6` |
| `mascot-accent` | Kept in the format, like mascot-body. | – | `#c8642c` | `#ffd166` | `#ffd166` | `#ffd166` | `#ffd166` | `#ffd166` |
| `mascot-ink` | Kept in the format, like mascot-body. | – | `#14182b` | `#123440` | `#173d36` | `#182440` | `#271e3b` | `#3a1f3c` |
| `mascot-cheek` | Kept in the format, like mascot-body. | – | `#e2557a` | `#e2557a` | `#e2557a` | `#e2557a` | `#e2557a` | `#f0709b` |
| `art-sky` | Kept in the format; nothing draws it (illustrations are pictures). | – | `#e3efe9` | `#d3eef2` | `#d9eef5` | `#dfe7ff` | `#ede8fa` | `#ffe3f0` |
| `art-ground` | Kept in the format, like art-sky. | – | `#e6d6b0` | `#f0dfb5` | `#bfe0b4` | `#ffe0b8` | `#f6dcc8` | `#c9f0dd` |
| `art-light` | Kept in the format, like art-sky. | – | `#fff3cf` | `#fff7d6` | `#fff7d6` | `#fff7d6` | `#fff7d6` | `#fff7d6` |

#### Avatars (S13c)

| Token | Used for | Contrast | explorer | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|
| `avatar-text` | Initials on generated avatar circles (checked over every hue). | on every avatar hue ≥ 3 (big) / 4.5 (small) | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` |
| `avatar-red` | Avatar colour "red" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#d9483b` | `#d9483b` | `#d9483b` | `#d9483b` | `#d9483b` | `#d9483b` |
| `avatar-orange` | Avatar colour "orange" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#e8833a` | `#e8833a` | `#e8833a` | `#e8833a` | `#e8833a` | `#e8833a` |
| `avatar-yellow` | Avatar colour "yellow" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#f2c94c` | `#f2c94c` | `#f2c94c` | `#f2c94c` | `#f2c94c` | `#f2c94c` |
| `avatar-green` | Avatar colour "green" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#4caf6a` | `#4caf6a` | `#4caf6a` | `#4caf6a` | `#4caf6a` | `#4caf6a` |
| `avatar-teal` | Avatar colour "teal" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#2a9d8f` | `#2a9d8f` | `#2a9d8f` | `#2a9d8f` | `#2a9d8f` | `#2a9d8f` |
| `avatar-blue` | Avatar colour "blue" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#3b7dd8` | `#3b7dd8` | `#3b7dd8` | `#3b7dd8` | `#3b7dd8` | `#3b7dd8` |
| `avatar-navy` | Avatar colour "navy" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#2c3e7a` | `#2c3e7a` | `#2c3e7a` | `#2c3e7a` | `#2c3e7a` | `#2c3e7a` |
| `avatar-purple` | Avatar colour "purple" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#8a5cc2` | `#8a5cc2` | `#8a5cc2` | `#8a5cc2` | `#8a5cc2` | `#8a5cc2` |
| `avatar-pink` | Avatar colour "pink" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#e46aa6` | `#e46aa6` | `#e46aa6` | `#e46aa6` | `#e46aa6` | `#e46aa6` |
| `avatar-brown` | Avatar colour "brown" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#8d5b3e` | `#8d5b3e` | `#8d5b3e` | `#8d5b3e` | `#8d5b3e` | `#8d5b3e` |
| `avatar-grey` | Avatar colour "grey" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#8a93a6` | `#8a93a6` | `#8a93a6` | `#8a93a6` | `#8a93a6` | `#8a93a6` |
| `avatar-mint` | Avatar colour "mint" (clothes, creature bodies, backgrounds). | under avatar-ink or avatar-white ≥ 3 | `#8fd6c0` | `#8fd6c0` | `#8fd6c0` | `#8fd6c0` | `#8fd6c0` | `#8fd6c0` |
| `avatar-skin-1` | Skin tone 1 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#fde3cf` | `#fde3cf` | `#fde3cf` | `#fde3cf` | `#fde3cf` | `#fde3cf` |
| `avatar-skin-2` | Skin tone 2 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#f8d5b8` | `#f8d5b8` | `#f8d5b8` | `#f8d5b8` | `#f8d5b8` | `#f8d5b8` |
| `avatar-skin-3` | Skin tone 3 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#f1c29a` | `#f1c29a` | `#f1c29a` | `#f1c29a` | `#f1c29a` | `#f1c29a` |
| `avatar-skin-4` | Skin tone 4 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#e8b07f` | `#e8b07f` | `#e8b07f` | `#e8b07f` | `#e8b07f` | `#e8b07f` |
| `avatar-skin-5` | Skin tone 5 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#d99a68` | `#d99a68` | `#d99a68` | `#d99a68` | `#d99a68` | `#d99a68` |
| `avatar-skin-6` | Skin tone 6 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#c68652` | `#c68652` | `#c68652` | `#c68652` | `#c68652` | `#c68652` |
| `avatar-skin-7` | Skin tone 7 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#b07142` | `#b07142` | `#b07142` | `#b07142` | `#b07142` | `#b07142` |
| `avatar-skin-8` | Skin tone 8 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#965c35` | `#965c35` | `#965c35` | `#965c35` | `#965c35` | `#965c35` |
| `avatar-skin-9` | Skin tone 9 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#7d4a2a` | `#7d4a2a` | `#7d4a2a` | `#7d4a2a` | `#7d4a2a` | `#7d4a2a` |
| `avatar-skin-10` | Skin tone 10 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#653a22` | `#653a22` | `#653a22` | `#653a22` | `#653a22` | `#653a22` |
| `avatar-skin-11` | Skin tone 11 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#4f2d1b` | `#4f2d1b` | `#4f2d1b` | `#4f2d1b` | `#4f2d1b` | `#4f2d1b` |
| `avatar-skin-12` | Skin tone 12 of 12 (keep the 12 a wide, realistic range, light to dark). | under avatar-ink or avatar-white ≥ 3 | `#3b2115` | `#3b2115` | `#3b2115` | `#3b2115` | `#3b2115` | `#3b2115` |
| `avatar-hair-black` | Hair colour "black". | – | `#1f1a17` | `#1f1a17` | `#1f1a17` | `#1f1a17` | `#1f1a17` | `#1f1a17` |
| `avatar-hair-darkBrown` | Hair colour "darkBrown". | – | `#3e2a1f` | `#3e2a1f` | `#3e2a1f` | `#3e2a1f` | `#3e2a1f` | `#3e2a1f` |
| `avatar-hair-brown` | Hair colour "brown". | – | `#6b4428` | `#6b4428` | `#6b4428` | `#6b4428` | `#6b4428` | `#6b4428` |
| `avatar-hair-auburn` | Hair colour "auburn". | – | `#8e3b22` | `#8e3b22` | `#8e3b22` | `#8e3b22` | `#8e3b22` | `#8e3b22` |
| `avatar-hair-ginger` | Hair colour "ginger". | – | `#c4622d` | `#c4622d` | `#c4622d` | `#c4622d` | `#c4622d` | `#c4622d` |
| `avatar-hair-blonde` | Hair colour "blonde". | – | `#d9b45a` | `#d9b45a` | `#d9b45a` | `#d9b45a` | `#d9b45a` | `#d9b45a` |
| `avatar-hair-lightBlonde` | Hair colour "lightBlonde". | – | `#ecd796` | `#ecd796` | `#ecd796` | `#ecd796` | `#ecd796` | `#ecd796` |
| `avatar-hair-grey` | Hair colour "grey". | – | `#9a9a9a` | `#9a9a9a` | `#9a9a9a` | `#9a9a9a` | `#9a9a9a` | `#9a9a9a` |
| `avatar-hair-white` | Hair colour "white". | – | `#ececec` | `#ececec` | `#ececec` | `#ececec` | `#ececec` | `#ececec` |
| `avatar-hair-blue` | Hair colour "blue". | – | `#3b6fd1` | `#3b6fd1` | `#3b6fd1` | `#3b6fd1` | `#3b6fd1` | `#3b6fd1` |
| `avatar-hair-pink` | Hair colour "pink". | – | `#e07bb0` | `#e07bb0` | `#e07bb0` | `#e07bb0` | `#e07bb0` | `#e07bb0` |
| `avatar-hair-purple` | Hair colour "purple". | – | `#7d4fc0` | `#7d4fc0` | `#7d4fc0` | `#7d4fc0` | `#7d4fc0` | `#7d4fc0` |
| `avatar-ink` | Kept in the format with its contrast rule; the avatar pictures bring their own faces. | on avatar-white ≥ 3; it or avatar-white on every avatar colour and skin tone ≥ 3 | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` |
| `avatar-outline` | Thin outline of the colour choices in the avatar creator (usually translucent). | – | `#1d203340` | `#1d203340` | `#1d203340` | `#1d203340` | `#1d203340` | `#1d203340` |
| `avatar-white` | Light veil behind an avatar whose colour blends with its background. | under avatar-ink ≥ 3; it or avatar-ink on every avatar colour and skin tone ≥ 3 | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` |
| `avatar-blush` | Cheeks of the drawn check-in faces. | – | `#f0807f` | `#f0807f` | `#f0807f` | `#f0807f` | `#f0807f` | `#f0807f` |

#### Achievements (S13c)

| Token | Used for | Contrast | explorer | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|
| `badge-bronze` | Bronze achievement frame. | – | `#c07a3f` | `#c07a3f` | `#c07a3f` | `#c07a3f` | `#c07a3f` | `#c07a3f` |
| `badge-silver` | Silver achievement frame. | – | `#a9b2c3` | `#a9b2c3` | `#a9b2c3` | `#a9b2c3` | `#a9b2c3` | `#a9b2c3` |
| `badge-gold` | Gold achievement frame. | – | `#e5b631` | `#e5b631` | `#e5b631` | `#e5b631` | `#e5b631` | `#e5b631` |
| `badge-plain` | Special (untiered) achievement frame. | – | `#6c8cd5` | `#6c8cd5` | `#6c8cd5` | `#6c8cd5` | `#6c8cd5` | `#6c8cd5` |
| `badge-ink` | Achievement glyph and outline (3:1 on every frame fill). | – | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` | `#1d2033` |
| `badge-shine` | Kept in the format; nothing draws it. | – | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` |

#### Printed cards (fixed)

| Token | Used for | Contrast | explorer | deepsea | football | arena | popstage | strawberry-milk |
|---|---|---|---|---|---|---|---|---|
| `print-ink` | Printed QR codes and cut lines: always black, the same in every theme (D-120). (fixed, not in packages) | on print-paper ≥ 7 | `#000000` | `#000000` | `#000000` | `#000000` | `#000000` | `#000000` |
| `print-paper` | Printed card paper: always white, the same in every theme (D-120). (fixed, not in packages) | under print-ink ≥ 7 | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` |

<!-- END GENERATED tokens -->

## Recolour packages

A theme may be a standalone recolour JSON file or a version 2 picture bundle (D-342). A recolour keeps its
base's pictures wherever contrast allows. A picture bundle is a ZIP named `<key>.cctheme` with `theme.json`
and static WebP files in `assets/`. Optional `provenance.json` may be supplied as an object; it is not stored or
returned. There is no CSS, markup, font, audio file, arbitrary URL or placement coordinate in a bundle.

### Picture bundles

- Use the slot names and dimensions from “Picture slots and limits”. In `pictures`, e.g.
  `"scene.strip": { "file": "assets/scene.strip.webp" }`. Sprite slots take arrays, and use the zero-based
  position in the filename, e.g. `assets/ambient.sprites.0.webp`. A slot can explicitly borrow from a
  built-in with `{ "from": "explorer" }`. A present picture map leaves unlisted slots plain. Omit the map
  entirely to make a recolour. Mascots with own files require all five poses. Without own files, a bundle may omit poses or borrow them from built-in themes. A bundle can include bounded `sceneEdges`
  in 1920 × 879 picture pixels when the scene needs to keep artwork at its edges on taller screens.
- At most 8 MiB compressed, 64 entries, 12 MiB inflated and 32 million decoded pixels. Extra files, duplicate
  names, path traversal, symlinks, nested archives and encryption are refused. Every picture is decoded and
  checked against slot, critical-set, whole-theme and student-home budgets. Compliant bytes whose
  hash matches a live theme picture on this server or artwork shipped with the app can be kept unchanged.
  A compliant tile can also keep its bytes if its only WebP chunk is the image and its decoded seams pass.
  This excludes separate metadata chunks and bytes after the chunk, but the decoder does not identify
  unused bytes inside the compressed image chunk. Import is not a way to scrub hidden data; use files
  from sources you trust. Other pictures are re-encoded without metadata. A picture that fits its
  slot's limit but grows past it when re-encoded is encoded again at lower quality. Each re-encoding loses a
  little detail, so keep the original `.cctheme` and import that file on every server, rather than exporting
  from one server and importing on the next. An exported cutout
  with an automatic dark-theme rim marks that file reference `rimApplied: true` to avoid adding the rim
  again; the mark does not skip any checks. Text contrast is checked against the actual pattern and
  texture. The server computes a byte lock; never write it yourself.
- Use `npm run theme:check -- <folder>` with `theme.json` and `assets/`, or pass an existing `.cctheme`.
  Built-in examples are `docs/examples/<key>.cctheme`. Their slot maps and original WebP bytes are checked
  against the six built-ins, alongside the JSON recolour examples for authoring.
- Under Admin → Themes, import as a draft, review all three levels on the classroom, student and hall-board
  samples, then attest and publish the exact revision. The hall-board sample is a small podium with the
  theme's colours and pictures, not the layout of the real board (D-365). Saving a replacement does not change the public
  theme. While a replacement is pending, the published and pending revisions have separate Preview and
  Export actions. Public picture URLs use the approved content hash; admin/teacher drafts never use public URLs.
- Version 1 recolours remain accepted: old SVG-era fields are left out with warnings. Never send uploaded images
  to an AI provider.

### Recipe: a new theme with pictures of its own

For administrators (S61, S62). When somebody asks for a **new** theme, this is meant, not a recolour.

1. **Write down the idea:** who the mascot is, which place the scene shows, how it is drawn. No names of real people,
   classes or the school.
2. **Design the package for that idea:** every colour, letters, shapes, frame, sounds, names and descriptions. Read an
   example for the format only; do not adjust its values.
3. **Set `base`** to the built-in theme whose pictures disturb least: it only lends pictures until the build has its own.
4. **Validate** the package, then start the build (`theme_build_start`, or **Describe your theme → More options** on Admin → Themes). To start from words instead, use **Describe your theme**. The school chat model gets the JSON shape and length limits, the rules that combine fields, and the working sound ranges below. If a reply needs repair, the server sends field-specific feedback and only the known, checked parts of the design. The server validates the corrected design before offering any paid pictures. If there is no adaptation explanation, the preview explains the policy: a famous named idea is used only as inspiration for an original theme.
5. **Make the resting mascot first** and have a person look at it. Paid poses need the theme's own resting picture; a single confirmed request can make it first. Illustrations can proceed without it. Each requested picture is paid. With an own resting mascot, a pose without its own picture reuses it for free. If no pose has an own picture, the choices and saved references stay as they are. If only a non-resting pose has an own picture (for example, an upload), all five use the built-in theme's mascot.
6. **Save as a draft** after a person has looked at all pictures. A person publishes it.

### Recipe: a complete package

1. **Choose the base** by its pictures: scene, mascot and pattern stay as they are, so the idea has to suit them
   (harbour or beach → `deepsea`, space or travel → `explorer`, sport → `football` or `arena`, music → `popstage`,
   sweets or spring → `strawberry-milk`).
2. **For a recolour, start from the base's package:** `docs/examples/<key>.theme.json`, or **Export** on Admin → Themes.
   Every field is filled in. For a new theme with its own pictures, use the new-theme recipe above and use the example
   only to learn the format.
3. **Change `key`, `name` and `description`** (English and Turkish). Never use the name of a real person or school.
4. **Colours:** follow the order in "Palette and contrast". Keep the avatar, badge and undrawn tokens of the base.
5. **Letters and shapes:** font and shadow presets, radii and borders. For a frame of its own set `outline`; without it
   the boxes get the base's.
6. **Motion:** one preset for `celebrate`, one for `threshold`.
7. **Sounds:** choose `root`, `scale`, `style`, `gain` and `tempo`, then write two to five cues of your own in
   `sounds.overrides`; see "Recipe: sounds of its own" under "Sound".
8. **Validate,** fix every error, read the notes, and validate again. Then hand it over as a file or save it as a draft.
   A person looks at the preview, listens to it and enables it.

```ts
import { readFileSync } from 'node:fs';
import { validateThemePackage } from './src/shared/themePackage/validate.ts';
const { report } = validateThemePackage(readFileSync('my.theme.json', 'utf8'));
console.log(report.errors, report.warnings);
```

### Fields

| Field | Content |
|---|---|
| `format`, `version` | `"class-compass-theme"`, `2` (version 1 recolours upgrade on read) |
| `key` | What classes store: 3–32 lower-case letters, digits and single hyphens, starting with a letter; not a built-in key; unique in the school |
| `name`, `description` | `{ "en": …, "tr": … }`, plain text |
| `base` | `explorer`, `deepsea`, `football`, `arena`, `popstage` or `strawberry-milk`: the theme whose pictures and mascot it shows |
| `pictures` (optional) | Slot map as above; pictures need a `.cctheme` bundle |
| `scheme`, `stickerRim`, `artPalette` (optional) | `light` / `dark`, `auto` / `none`, and 5–7 opaque hex colours. In dark themes with an automatic rim, the upload encoder outlines cut-outs; borrowed mascots get an app-drawn rim. |
| `ambient` (optional, D-369) | `density` is `few`, `normal` (default) or `many`; `moves` lists up to four moves in sprite order. The old `behaviour` still supplies a default for sprites without an entry: `fall`, `rise`, `drift` or `twinkle`. |
| `illustrationMascots` (optional) | Illustration names mapped to `{placement, pose}`: `none`, `left`, `right` or `centre`; no coordinates. |
| `celebration.style` (optional) | `fireworks`, `confetti`, `rise` or `burst`; changes the sprites' movement within their assigned space. |
| `colors` | Every colour token; see "Palette and contrast" |
| `typography` | `body` and `display`: font presets (`system`, `friendly`, `clean`, `playful`, `rounded`, `wide`, `book`); `weightBody`, `weightStrong`, `weightHeading`, `weightDisplay`; `trackingBody`, `trackingDisplay` in em |
| `shape` | `radiusRem` (cards), `radiusSmRem` (buttons and fields), `borderPx`, `borderStrongPx`; `shadow` and `shadowRaised`: `none`, `soft`, `paper`, `cushion`, `raised`, `floating` |
| `avatar` | `saturation`, `lightness` and `lightnessSmall` of the circles with initials |
| `icons` | `strokeWidth`, `linecap`, `linejoin` |
| `patternOpacity` | How strongly the base's pattern is drawn; 0 hides it |
| `motion` | `celebrate` (`hop`, `squash`, `pop`, `sway`, `grow`, `doubleJump`, `dance`, `wiggle`) and `threshold` (`slideIn`, `rise`, `settle`, `grow`, `fade`), each with `durationMs` and `easing` (`ease`, `ease-in`, `ease-out`, `ease-in-out`, `linear`) |
| `sounds` | `null` (silent) or `{ root, wave, style?, scale, gain, tempo, overrides? }`; see "Sound" |
| `celebration.colors` | 2–8 colour tokens. Kept in the format; nothing draws them |
| `level` (optional) | `calm`, `balanced` or `full`; default: the base's |
| `outline` (optional) | The frame of the big boxes and dialogs; default: the base's. See "Frames" |
| `sets` (optional) | `achievementFrame` and `avatarFamiliesFirst` |

An unknown or misspelt field is an error. By default a package's buttons use `radiusSmRem` and its student cards
`radiusRem`. `shape.borrowCorners: true` uses the built-in base's separate button and student card radii where present;
it is not an arbitrary CSS length.

Ambient example: `"ambient": { "density": "many", "moves": ["flap", "automatic", "spin"] }`.
Moves: `automatic`, `drift`, `rise`, `fall`, `twinkle`, `flap`, `swim`, `pulse`, `sway`, `spin`, `bob`.
An absent entry takes the old `behaviour`, then Automatic. Automatic uses the known move for borrowed built-in art
or a gentle non-folding move for a picture of your own. For `flap`, use a single front- or top-view cutout with
both wings spread and the body in the middle. The build's generated picture for ambient slot 1 follows this recipe
(zero-based). Automatic flap is saved on that file, not on the slot; replacing the file loses its automatic flap.
A named move chosen in `moves` overrides the file setting. In a built-in copy, a replacement float uses
Automatic unless its move was changed or pinned by hand. The built-in drawing retains its facing and hinge
when borrowed again. A compact float list can put `spriteIndex` on a reference to keep its original position;
the saved move list and file paths still follow the compact order. Reopening expands the moves with their pictures unless private motion already holds the original positions. Celebration lists also accept distinct, zero-based `spriteIndex` values within their own slot limit, but never take moves. Old lists without positions still use list order. Density is a cap, not a promise: two, three or four
on a wide classroom display, one, one or two on phones, one, two or three in a preview. The classroom sample
reserves room for the motion preview. Eligible rooms are drawn by usable area before choosing the route, so the longest strip does not win every time. Travel uses speeds suited to each move. Hover moves stay
local. Sprites are normally 36–80 px on wide screens (at most 48 px on phones). Only if no regular flight fits an empty
wide board can one sprite be as small as 32 px, with the same clearance. That sprite can use the full safe span at an edge if it meets the move's minimum travel. No sprite is drawn if it cannot fit.

For a class celebration, choose `doubleJump` for height, `dance` for a step and lean, or `wiggle` for an
on-the-spot sway. Each ends back on the ground, with two beats in a placed celebration and one in the
shorter full-screen moment. Try the largest fitting move from 100%, 85%, 70%, 55%, 40% and 35%,
scaling the reserved space too. If even the smallest move does not fit, keep the one-picture hop in a free place if it fits before considering a moment. Matching decoded `mascot.cheer` and `mascot.celebrate` take turns without blinking.
A missing, mixed or unready pair gets a one-picture hop. Below Full, including for older presets, the pictures
are still. The scrim still fades unless reduced motion is selected.

The student page and hall board may warm the pair only after the first view, while idle. Built-in themes are
budgeted at build time. For an imported theme, the public manifest's server-computed `idleCelebrationPair` is
true only if a matching pair and all present student-home pictures have known sizes for the published revision,
are within their slot limits, and together fit the 200 KB budget. It is not a package setting. If a size is
unknown, the flag is false. The flag is only sent on the opt-in display request (`?pair=1`), not in exports. Previous-release clients still get a readable display package; the server does not change the saved package or remove density and moves from exports.

**Fields of older packages** (`art`, `scene`, `frame`, legacy drawing presets under `ambient`, `mascotName`, `sets.mascotFrom`, `decoOpacity`) are
left out with a warning and never stored. A base that is not one of the six is the error `BASE_REMOVED`.

### Limits

Quoted from `src/shared/themePackage/limits.ts` and `frame.ts`. Loosening one is a decision (DECISIONS.md).

<!-- BEGIN GENERATED limits (npm run docs:theming; do not edit by hand) -->

| What | Limit |
|---|---|
| Package file | ≤ 512 KB; names ≤ 40 characters, descriptions ≤ 160; at most 30 imported themes per school |
| Pattern opacity | ≤ 0.15 (≤ 0.3 for a built-in theme, contrast measured on its tile) |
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
| Outline (S56b) | radius 0–28 px; amp 3–5 px (0 for a straight edge), ampSmall 0–2 px; border 1–3 px; trim weight 1.5–2.5 px, opacity 0.35–0.6, offset 5–6 px; corner picture 24–56 px, moved -12 to 12 px |
| Sets (S17a) | avatarFamiliesFirst 0–4 families |

<!-- END GENERATED limits -->

### Pictures that are left out

The note `TILE_LEFT_OUT` is not an error. It names a picture of the base that this package does not show, because its
text could not be read on it (`src/shared/themePackage/recolour.ts`):

- **Pattern:** left out when `text`, `text-muted`, `accent-strong` or `focus` fails on it at the package's
  `patternOpacity`. A lower `patternOpacity` can bring it back.
- **Texture:** left out when a colour that stands on `surface` fails on it (55 % of `surface` over the tile).
- **Top bar picture:** shown only while `surface` looks almost like the base's; otherwise the bar is plain.

The place is then plain in the package's own colours. That is a good result, not something to repair. The notes
`SCRIM_DEFAULT` (no `scene-scrim`: headings get a panel in the `surface` colour) and `SILENT` are not errors either.

### Dark themes

Dark packages are allowed on every base (D-338). Two things stay as they are: **the scene and the mascot keep their
bright colours**, so dark boxes stand on a light picture, and the texture and the top bar picture are usually left out.
Say so to the person who asked. With `level: "calm"` no scene is drawn and the page is dark all over.

Change more than the first three colours. Everything that stands on `surface` has to become light, every `-soft` colour
and `level-*` dark, and the text on `accent`, `danger` and `success` (`accent-text`, `on-strong`) dark. This set passes
every check on all six bases (tested); lay it over the colours of the base's package:

<!-- dark palette: checked by tests/docs/theming.test.ts -->

```json
{
  "bg": "#101a2b", "surface": "#18243a", "surface-2": "#22304a", "scene-scrim": "#18243a",
  "text": "#f3f6fb", "text-muted": "#b9c5d8", "border": "#33435f", "border-strong": "#8fa3c2",
  "accent": "#7fb2ff", "accent-strong": "#a9ccff", "accent-soft": "#223a5e", "accent-text": "#0d1626", "focus": "#f3f6fb",
  "success": "#7fd6a4", "success-soft": "#173a2a", "warning": "#f0c26a", "warning-soft": "#40311a",
  "danger": "#ff9d94", "danger-strong": "#ffb8b1", "danger-soft": "#4a2222", "on-strong": "#0d1626",
  "display-banner-bg": "#40311a", "display-banner-text": "#f3f6fb", "display-banner-border": "#f0c26a",
  "level-0": "#22304a", "level-1": "#40311a", "level-2": "#5a4010", "level-3": "#4a2222",
  "level-edge-0": "#8fa3c2", "level-edge-1": "#f0c26a", "level-edge-2": "#ffd27a", "level-edge-3": "#ff9d94",
  "counter-accent": "#7fb2ff", "counter-accent-edge": "#a9ccff", "counter-teal": "#4fc0a6", "counter-plum": "#c08be6",
  "counter-rust": "#ee8a55", "counter-leaf": "#86c46c", "counter-berry": "#f27d9e",
  "segment-on": "#7fb2ff", "segment-off": "#22304a", "icon-accent": "#7fb2ff"
}
```

### Import, preview, enable

1. **Admin → Themes → Import a theme:** choose the file or paste the JSON, then **Check package**. The report lists
   errors, which block saving, and notes. Nothing is saved yet.
2. **Preview:** classroom, student page, board, mascot and pictures, celebration, every sound, the contrast table.
3. **Save as draft.** A draft can be previewed but not chosen.
4. **Enable.** The package is checked again; then teachers and administrators can choose it.
5. **Disable** keeps the classes' choice and shows them the default theme. **Delete** moves them to it.
6. **Export** gives an imported theme as stored, and a built-in one under the key `<key>-copy` with "(copy)" names.

Checking a key that exists offers **Replace the saved theme**, which keeps its status. If another save changed
that revision after you checked, check the package again before replacing it.

### Make your own version

On **Themes** (administrators) or **My themes** (teachers), choose **Make my own version** on a built-in theme.
The app opens the look editor for an unpublished copy. No picture is generated or stored; the copy uses the
original pictures, frame and scene layout. The pattern still follows the package opacity limit. Reset restores
the copied look, including its separate button and student-card corners. Editing either corner radius
uses the chosen radii instead. The starting look and borrowed art remain available when a saved copy
is reopened after its working files expire. Teachers explicitly send it for review; administrators save
and publish through the usual draft review. The copy does not require a school chat or picture connection.

### Examples

[harbour](examples/harbour.theme.json) is a complete package written by hand: Deep Sea in sand and harbour blue, with a
scalloped, dashed frame, the `sway` motion and bells, and three cues of its own (a ship's bell for `lessonStart`, a
foghorn for `timeUp`, a rope running out for `groupMove`).

One package per built-in theme is what Export gives: [explorer](examples/explorer.theme.json),
[deepsea](examples/deepsea.theme.json), [football](examples/football.theme.json), [arena](examples/arena.theme.json),
[popstage](examples/popstage.theme.json) and [strawberry-milk](examples/strawberry-milk.theme.json). They are generated
(`npm run docs:theme-examples`, drift-tested).

### Checklist

- [ ] New `key`; names and descriptions in English and Turkish; nothing that names a real person, school or place.
- [ ] The base's pictures suit the idea.
- [ ] Status, counter level and badge colours keep their meaning.
- [ ] Sounds: parameters in the safe range; every cue of its own is short and calm.
- [ ] **Check package** (or `validate_theme`) shows no errors, and the notes are understood.
- [ ] A person looked at the preview with **Motion on** and **Motion off** and played every sound.
- [ ] Tried on the classroom display from the back of the room, with one class first.

### The AI theme tools

| Here in git | Over MCP (`/mcp`, D-160, D-164) | In the Assistant chat (D-196) |
|---|---|---|
| This guide | Resource `classcompass://docs/theming` | `read_theming_guide`: part `slots`, `engine`, `palette`, `packages` or `sound` |
| `docs/theme-package.schema.json` | Tool `theme_schema`, resource `classcompass://themes/package-schema` | `theme_schema` |
| `docs/examples/*.theme.json` | Resources `classcompass://themes/examples/<key>` | `read_theming_guide`: part `example` with `exampleKey` |
| Export on Admin → Themes | `export_theme` | `export_theme` (administrators only) |
| `validateThemePackage` | `validate_theme` | `validate_theme` |
| The preview, without pictures or sound | `preview_theme` | `preview_theme` |
| Import on Admin → Themes | `import_theme_draft` | `import_theme_draft`, after the user's Yes on a card |

- `preview_theme` returns the report, every colour with its source, every contrast pair with its ratio, the frame and
  level, and **every sound cue** with its source (`package` or `generated`), length, limit and level. It draws and plays nothing.
- `export_theme` returns a standalone recolour, not a bundle: it omits picture references, their hashes and
  revision, and bundle-only fields such as `bandColor` and `sceneEdges`. The recolour uses its base's pictures.
- `import_theme_draft` saves a **draft** only. Administrators need `themes:write`; teachers need `themes:draft`, and
  their draft shows "Proposed by" with their name (at most 5 waiting per teacher, 10 from all teachers).
- **No tool enables a theme, gives it to a class or deletes it.** An administrator does that on Admin → Themes.
- In the chat a `.json` file can be attached: the tools then take `attachment: "file-1"` instead of `package`, so the
  file is saved exactly as attached. The prompt `design_theme` walks an MCP client through the recipe above.

## Sound

Every sound is made by the app from numbers: tones and filtered noise. There are **no sound files**, and a package can
bring none. A package can still sound completely its own: `sounds` sets the character of all cues, and
`sounds.overrides` replaces single cues with hand-made ones.

### Events

A theme has one cue for each event. Without an override it is made from the parameters.

| Event | Played when | At most |
|---|---|---|
| `tap` | a class counter or attendance tap; each number of the reveal countdown | 1200 ms |
| `pointAwarded` | a counter tap for one student; a Class Points award above zero that reaches no new step; **Try** beside the volume in Class settings | 1200 ms |
| `undo` | a tap or a shuffle is undone | 1200 ms |
| `stageChange` | the routine moves to another stage | 1200 ms |
| `groupShuffle` | groups are shuffled | 1200 ms |
| `groupMove` | a student moves to another group | 1200 ms |
| `assistantCheck` | a class helper's duty is ticked | 1200 ms |
| `thresholdReached` | a tap fills the class bar | 1200 ms |
| `timerStart` | the lesson timer starts | 1200 ms |
| `timeUp` | the timer ends and the class chose the chime, or its voice or recording cannot play | 2500 ms |
| `lessonStart` | the lesson begins | 1200 ms |
| `lessonEnd` | the lesson is saved and ended | 1200 ms |
| `achievementGiven` | an achievement is given without the celebration | 1200 ms |
| `secretDrumroll` | before the Secret Student cards | 2500 ms |
| `secretReveal` | each Secret Student card | 1200 ms |
| `fanfare` | a celebration, and the end of the reveal | 2500 ms |
| `clapping` | 0.6 s into a celebration | 2500 ms |
| `fireworks` | 0.9 s into a celebration | 2500 ms |
| `softChime` | instead of the celebration cues with reduced motion or animations off | 1200 ms |
| `soundTest` | **Test sound** and **Turn sound on** | 1200 ms |

### Parameters

```json
"sounds": { "root": 523, "wave": "sine", "style": "marimba", "scale": "pentatonic", "gain": 0.1, "tempo": 1 }
```

| Field | Allowed | Safe for a full set | What it does |
|---|---|---|---|
| `root` | 150–1000 Hz | 150–660 | The lowest note of the melodies. 262 = C4 (warm), 392 = G4, 523 = C5 (bright). Higher roots push the firework whistles over the frequency limit |
| `scale` | `major`, `pentatonic` | both | Bright and familiar, or playful without clashing notes |
| `style` | `tones`, `bells`, `marimba`, `chimes`, `musicBox` | all | The instrument of every tone note; left out: `tones` |
| `wave` | `sine`, `triangle`, `square` | `sine`, `triangle` | The tone of the style `tones` (soft, warm, buzzy). The other styles bring their own |
| `gain` | 0.05–0.2 | 0.08–0.14 | How loud the set is. Outside the safe range the tap is too quiet or too loud |
| `tempo` | 0.5–2 | 0.85–2 | Above 1 is snappier. Below 0.85 some cues become too long and need an override |

Every combination inside the safe ranges passes the validator. Outside them it may still pass with overrides for the
cues it names. Arena's 784 Hz major pack passes without overrides; the safe range above covers all listed scales.

| Style | Character | Built-in themes |
|---|---|---|
| `tones` | the plain `wave` | — |
| `bells` | bright overtones that ring out | Arena (G major, 784 Hz, tempo 1.4), Pop Stage (D major, 587 Hz, tempo 1.1) |
| `marimba` | warm wood, quick to fade | Explorer, Football Day |
| `chimes` | airy, a soft start and a slow shimmer | Deep Sea |
| `musicBox` | a plucked comb, very quick start | Strawberry Milk |

### Hand-made cues

`overrides` maps an event to a list of notes. The list **replaces the whole cue** of that event; every other event
keeps its generated one. `root`, `scale`, `gain` and `tempo` do not touch a hand-made cue: write its real frequencies,
times and gains. The instrument style does apply to its tone notes.

A note (`ToneNote`) is `{ freq, to?, at, dur, type, gain }`:

| Field | Meaning | Limit |
|---|---|---|
| `freq` | Pitch in Hz; for `noise` the centre of the band | 150–2500 Hz; `noise` up to 5000 Hz |
| `to` | Optional: the pitch glides here over the note (`noise` does not glide) | 150–3000 Hz |
| `at` | Start in the cue, whole ms | |
| `dur` | Length, whole ms. `at + dur` of the last note is the cue's length | see "Events" |
| `type` | `sine`, `triangle`, `square` or `noise` (under a style other than `tones`, only `noise` or not makes a difference) | |
| `gain` | Loudness of the note | above 0, up to 0.3 |

A cue has 1 to 64 notes. Useful pitches: C4 262, D4 294, E4 330, G4 392, A4 440, C5 523, D5 587, E5 659, G5 784,
A5 880, C6 1047. Useful noise: drum 250–350 Hz, clap 1400–2300 Hz, rustle or crackle about 3000 Hz. A noise note
sounds for at most half a second.

### Loudness

- **The tap** must peak between −12 and −6 dBFS at class volume 80. In a hand-made `tap` the loudest note therefore has
  a gain of **0.05 to 0.08**; the generated tap is 0.6 × `gain`.
- **No cue may distort** at volume 100. The check adds up the gains of all notes that sound at the same moment, each at
  its full gain; the sum must stay **under 2.2**. Eight notes at gain 0.3 on top of each other are refused.
- **Aim for calm, not for the limit.** 0.06–0.1 for cues that come often (`tap`, `pointAwarded`, `groupMove`), 0.1–0.16
  for rare ones (`lessonStart`, `timeUp`, `fanfare`). Children hear these all day.
- Errors have the code `SOUND` and name the event, the value and the limit.

What a cue reaches at volume 80 (dBFS, model `outputPeakDb(playedPeak(cue), 80)`; D-173):

| Cue | Explorer | Strawberry Milk | Harbour |
|---|---|---|---|
| `tap` | −8.6 | −10.4 | −9.5 |
| `softChime` | −10.2 | −12.0 | −11.0 |
| `stageChange` | −6.0 | −7.8 | −6.6 |
| `clapping` | −10.4 | −12.1 | −11.2 |
| `timeUp` | −4.9 | −5.9 | −4.5 |
| `fanfare` | −3.9 | −4.2 | −4.1 |

### What a package cannot change

The class's **Sounds** switch, its volume and the device's own switch always win: when sound is off nothing plays,
whatever the package says. A package cannot make a sound repeat, choose when it plays, or set how cues mix. Every sound
has a visual signal beside it, so `"sounds": null` (a silent theme) loses nothing but the sound. For the end of the timer
the class chooses: a voice, the teacher's recording, the theme's `timeUp` cue or silence.

### Recipe: sounds of its own

1. Name the world in three words (harbour: bell, foghorn, rope) and pick the `style` and `root` that suit it: low and
   slow is calm, high and quick is lively.
2. Set `gain` and `tempo` inside the safe range. The set is now complete and valid.
3. Replace two to five cues that a class hears clearly: `lessonStart`, `lessonEnd`, `timeUp`, `achievementGiven`,
   `groupMove`. Replace `tap` only with something very short (under 100 ms).
4. Rising notes welcome, falling notes finish. Leave the last note longer. Two or three notes are enough.
5. Run `validate_theme`; `preview_theme` then lists every cue with its source, length and level. You cannot hear it, so ask
   the person to play every sound in the preview, and say which cues are your own.

A complete example, a forest: wooden notes, a woodpecker, an owl and leaves (tested):

<!-- sounds example: checked by tests/docs/theming.test.ts -->

```json
{
  "root": 392, "wave": "sine", "style": "marimba", "scale": "pentatonic", "gain": 0.1, "tempo": 0.95,
  "overrides": {
    "lessonStart": [
      { "freq": 392, "at": 0, "dur": 220, "type": "sine", "gain": 0.12 },
      { "freq": 523, "at": 200, "dur": 220, "type": "sine", "gain": 0.12 },
      { "freq": 784, "at": 400, "dur": 600, "type": "sine", "gain": 0.12 }
    ],
    "assistantCheck": [
      { "freq": 880, "at": 0, "dur": 60, "type": "sine", "gain": 0.09 },
      { "freq": 880, "at": 90, "dur": 60, "type": "sine", "gain": 0.09 },
      { "freq": 880, "at": 180, "dur": 90, "type": "sine", "gain": 0.09 }
    ],
    "timeUp": [
      { "freq": 330, "to": 294, "at": 0, "dur": 600, "type": "sine", "gain": 0.16 },
      { "freq": 330, "at": 800, "dur": 300, "type": "sine", "gain": 0.14 },
      { "freq": 330, "to": 262, "at": 1200, "dur": 900, "type": "sine", "gain": 0.16 }
    ],
    "groupMove": [
      { "freq": 3000, "at": 0, "dur": 140, "type": "noise", "gain": 0.08 },
      { "freq": 523, "at": 120, "dur": 140, "type": "sine", "gain": 0.08 }
    ]
  }
}
```

### In the code

- A built-in's `sounds: themeSounds(params, overrides)`; the generator is `makeSoundPack`, the check `soundPackProblems`
  (`src/shared/themePackage/sound.ts`), the limits and the loudness model `limits.ts`.
- Code names the **event**, never a sound: `useThemeSound()('groupShuffle')` in a component, `playEvent('tap')` in a
  command sender, `playThemeSound(display, theme, name)` with an explicit display (previews).
- All go through the **SoundManager** (`src/client/themes/soundManager.ts`): one AudioContext, the class volume, the
  switches, priorities (`SOUND_PRIORITY`: a louder cue lowers quieter ones to 30 %), taps closer than 50 ms merged, and
  a compressor with a soft ceiling, so nothing reaches 0 dBFS. Never create an `AudioContext` or call `speechSynthesis`
  in a component.
- **Unlock (D-145).** Browsers start sound only after a gesture. `installSoundUnlock()` listens for it; a control that
  unlocks sound itself carries `data-unlocks-sound`. `useSoundStatus()` says why a screen is silent.
- A **style** is data (`SOUND_VOICES`): sine partials with a share of the note's gain, scaled so that a styled note peaks
  exactly at its gain. So every limit holds for every style (D-168, D-173); `e2e/sound-loudness.spec.ts` renders every
  cue through Chromium's real chain.
- **Time's up:** `planTimeUp` in `modules/lessons/timeUp.ts` decides voice, recording, chime or nothing.

## Making a theme with pictures

Administrators can start a build on **Admin → Themes** or ask the **Assistant** for an illustrated theme.
Start with a complete, validated recolour package for the colours, frame and sounds. Describe the mascot,
scene and style without names of children, staff, classes or the school. The school's tested picture
connection receives the descriptions, the colours and, where needed, pictures generated in that build;
never uploads or school data. The school pays for each picture.

Make the idle mascot first and inspect it before making the other poses, then make the scene and the
remaining pictures. The Assistant queues only confirmed batches. On request, a vision-tested Assistant
can describe built-in and generated theme pictures, never uploads or refusals. Name the theme; the Assistant can find the ID in a short list of recent builds you can open. It cannot hear the sounds.
Open **Look at the pictures** to review them yourself. Save as a draft and preview it before publishing. Only a person
can publish on **Admin → Themes**. Importing a .json recolour still uses its base pictures.

## Celebrations

`celebrate(message?)` from `src/client/themes/Celebration.tsx`, mounted once in the root layout:

| Class animations | Device asks for less motion | What shows |
|---|---|---|
| on | no | mascot (with the `celebrate` motion), message and the theme's `celebration.sprites` |
| on | yes | the same as a still picture |
| off | – | nothing on screen |

At `calm` and under Simple look the message stands alone. The mascot and message take the largest free place for about
2.5 seconds; where a 140 px mascot does not fit, they stand in the middle of the darkened screen for 1.4 seconds (D-326).
The message is always whole. Celebrations that come together wait for each other, at most three, and never flash.

Sounds come from `celebrationCues(mode)` (`src/client/themes/sequences.ts`): `fanfare`, `clapping` and `fireworks` with
full motion, one `softChime` otherwise. The Secret Student reveal works the same way with `revealCue`. A package changes a
celebration through `motion.celebrate`, those cues and its colours; the pictures are the base's.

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

**A theme package** (no code): "Recipe: a complete package" under "Recolour packages".

**A built-in theme:** `npm run new:theme -- <key>`, then [EXTENDING.md](EXTENDING.md#add-a-theme): colours in `tokens.ts`,
pictures with `npm run gen:theme-pictures`, frame, motion and sounds in the definition. Look at it on `/dev/catalog`.

**A new sound event:** add the name to `SOUND_EVENTS` (`src/shared/themePackage/tokens.ts`), a priority to
`SOUND_PRIORITY` (`soundManager.ts`), a cue in `makeSoundPack` (every theme and package then has it), a row in "Events"
above, a label `sound.<event>` in the staff dictionary in English and Turkish (D-182), and call `playEvent('<event>')`
where it happens.

**A new colour token:** add it to `COLOR_TOKENS` and `TOKEN_DOCS` (`tokens.ts`), a value in `base.ts` and in the themes
where it differs, its pair in `CONTRAST_PAIRS` when it is text or a control, then `npm run docs:theming` and
`npm run docs:theme-examples`. Stored packages get the value of their base; new ones must list it.

**A new preset** (font, shadow, motion, frame edge or trim): add it to its list in `src/shared/themePackage/`, run
`npm run docs:theming` and record why in DECISIONS.md. A preset never becomes free CSS from a package.

**A new celebration:** call `celebrate(t('…'))` after a teacher's action on this screen, never on a page load or a poll.
Pass `{ cause: <award ids> }`, and `{ place }` from `celebrationPlace()` when the call waits for the server (D-326).

**A badge icon:** a key in `BADGE_ICONS` (`src/shared/achievements.ts`) and its own 24×24 line drawing in `GLYPHS`
(`src/client/achievements/icons.tsx`); never copy an icon set. Badges and avatars are the same in every theme: a theme
changes only their colours and the frame around them (D-191).

**An avatar part:** the option in `PERSON_PARTS` or `CREATURE_PARTS` (`src/shared/avatars.ts`) with its name in both
languages, its layers in the art set, then `npm run gen:avatar-layers -- <folder>` (D-309). Only ever add keys: a child's
stored avatar must stay valid. Default avatars come from the frozen lists in `src/shared/avatarDefaults.ts`. The faces are
drawn in the pictures, so `avatar-ink` draws nothing today; its contrast rule stays part of the format (D-312).

**Do not** branch on a theme key, write colours outside token files, fill an empty slot with another theme's picture, put
text on a scene, loop or repeat a sound, start audio before the first gesture, or accept CSS or markup from a package.
