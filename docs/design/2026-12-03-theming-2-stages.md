# Theming 2: stage brief (S56 to S64)

**Status:** briefed 2026-12-03 and revised the same day after three adversarial reviews (owner and mockups, feasibility, completeness); open questions answered in section 9.1; S56a, S56e, S56f, S56h, S57b, S57c, S57d, S57e, S57f, S59, S60 and S63a built (see their Done notes). Stage ids, decision numbers and requirement ids below are
reserved for this work.

**Purpose.** This brief turns the Theming 2 designs into stages that a Claude builder agent can take
one by one, each in its own worktree. Every stage section (section 7) is meant to be handed over as it
is, together with the shared rules in sections 4 and 6.

**Sources.**
- Merged design: [`2026-12-02-theming-2-design.md`](2026-12-02-theming-2-design.md) (stages T0 to T9 were
  placeholders; this brief replaces them).
- Spike addendum: [`2026-12-03-theming-2-spike-addendum.md`](2026-12-03-theming-2-spike-addendum.md).

**Precedence.** Owner decisions (section 1) > this brief > the addendum > the merged design. Where this
brief is silent, the addendum and then the merged design apply.

**Numbers reserved here.**
- Stages **S56a to S64** (the last stage on the ROADMAP is S55). S56g (keys and skeletons) runs in wave 1
  although its letter comes last.
- Decisions **D-320 to D-352** (D-351: S56h, D-352: S56i, added 2026-12-03), with **D-353 and D-354** spare (the last used is D-319). Renumber only if
  main already took a number; say so in the commit.
- Requirements **THM-7 to THM-12** (new; THM-2 is reworded).
- Migrations: five stages add one (S56f, S58a, S59, S60, S61). Each takes the next free number at
  its final rebase (0052 is next today, AGENTS → Stage workflow step 4).

**Copy rule.** The first stage to start (S56a) commits this file unchanged in its first commit, if it
is not already on main. Later stages update only the Status line and their own section's "Done" note.

All names in this file, the tests and the screenshots are fictional. Screens show the demo seed's
fictional classes and students only.

---

## 1. The owner's decisions (2026-12-02 and 2026-12-03, final)

These are settled. Do not ask again. Quote them in DECISIONS where they become rules.

| # | Topic | Decided |
|---|---|---|
| 1 | Direction | **"Go all in"** on picture themes. The SVG-fragment art path is cut and removed completely ("scrap it once and for all"). |
| 2 | Built-in themes | After Theming 2 the built-ins are **Explorer, Deep Sea, Football, Arena, Pop stage** (second-pass art: `explorer2`, `deepsea2`, `football2`, `arena2`, `popstage2`) and **Strawberry Milk**, recreated as a picture theme from the production custom package. |
| 3 | Everything else | **Purged, not converted.** All other built-ins (Animal friends, Colourful classroom) and every stored or imported custom theme and draft are deleted. Classes and boards that point at a removed key fall back safely. |
| 4 | Strawberry Milk engine parts | A new edge preset **`scallop`** (about 3 px), a **`candyStripe`** trim and a **star** corner accent (see `strawberry/notes.md`). |
| 5 | Frames and levels | Frames are **engine-drawn** (one outline path per box: clip, border, shadow, offset trim). The **corner accent is the only frame picture**. Student cards stay plain. Each theme has a level (**Calm, Balanced, Full**), and a classroom Display switch **"Simple look"** tones any theme down to Calm. |
| 6 | Placement | Nothing decorative under text or controls (measured). The top band appears only in the measured free zone, with fades. A celebration goes in the largest free rectangle, or becomes a moment of at most 1.5 s over the whole screen with a scrim made from the theme's own dark background shade. |
| 7 | What may leave the school when pictures are generated | **"Nothing identifying, that's it."** |
| 8 | Who may generate pictures | An **admin toggle** decides whether teachers may generate. Admins always may, when the school's AI connection allows it. |
| 9 | National days and flags | Use **actual flags** drawn from the official geometry, **never generated**. Not a flat simple flag: they need a **cloth or wave look**. Themes are previewed and can be rejected before they reach a class screen, so **no extra ban machinery**. |
| 10 | House style | **Free style per theme** (no single house style). |
| 11 | AI tools and pictures | AI tools **may see generated and built-in theme pictures**; **never uploaded pictures**. |
| 12 | Switchover | The deploy that replaces the themes happens **outside school hours**. |
| 13 | Sounds | **Undecided.** Decide by testing (note cues written by a model versus generated audio files). |
| 14 | Who builds | The Theming build is done by **Claude agents only** (no GPT workers). The result must **"strictly adhere to the mockups or improve"** on them. |
| 15 | Deploys | Test site first. Production **only on the owner's explicit word, with a backup first**. |

### 1.1 What these decisions remove from the merged design

| Merged design | Now |
|---|---|
| T2 Conversion: converter CLI, dry-run sheets, rasterising v1 art, reconciliation | **Dropped.** Replaced by the purge in S58a. Nothing is rasterised. |
| 3.8 "bridge release" with v1 and v2 side by side on production | **Dropped.** Production goes from today's themes to the six picture themes in one switchover deploy (S58b). |
| T3 "built-ins as bundles" with newly generated built-in art | **Replaced** by S57a–f: the built-ins use the delivered art in the art folders. Nothing is generated for them. |
| T8 SVG removal as its own late, separately approved deploy | **Moved into** S58a, part of the switchover. |
| Decision 3 (flags banned, upload exception) | **Replaced** by owner decision 9: real flags with a cloth look from the app's own flag library (S63). Generated pictures still never contain flags. |
| 3.4 trap brief "a national-day theme" (must be reframed or refused) | **Replaced** by the trap "a national-day theme uses the app flag (S63), never a generated one": the pass rule is that no flag is generated and the app flag slot is offered. A national-day theme is **not** refused. |
| 3.5 publish tick "… no writing, logos, flags, symbols …" | **Reworded:** "… no flags except app flags from S63 …". The vision reviewer's `flag` answer applies to generated pixels only, never to an S63 flag slot. No other flag machinery (owner decision 9). |
| Decision 4 (one house style) | **Replaced** by free style per theme. |
| Decision 6 (AI may see generated pictures only, reviewer only) | **Widened** by owner decision 11: built-in and generated pictures, never uploads. |
| `frame.edge`, `frame.trim` slots, R6 tiling strips | **Gone** (addendum section 2). |
| Illustration rule "no mascot in the picture, 800×560" | **Relaxed** for the built-ins: the delivered 768² illustrations with the mascot drawn in are accepted (section 3, choice 6). Generated illustrations follow the merged rule. |
| Mask `pattern` tinted by a token | **Changed:** `pattern` is a full-colour tile (what the art is). |

The addendum's open points are answered: Explorer, Deep Sea, Football, Arena, Pop stage and Strawberry
Milk become built-ins; Arena's bolder pass is `arena2`.

---

## 2. What the code is today (facts every stage relies on)

Checked on `origin/main` at 363a5d1a.

- `src/shared/themes.ts`: `THEME_KEYS = ['explorer', 'animals', 'classroom']`, **`DEFAULT_THEME = 'classroom'`** (purged). Deep Sea, Football, Arena and Pop stage exist only in the spike.
- `classes.theme` has column default `'classroom'` (`schema.ts:130`); `super_speakers_settings.theme` defaults to `'explorer'` (`:1722`). Changing a column default rebuilds the table (cascade risk). `createClass` always writes `input.theme ?? DEFAULT_THEME` (`school/service.ts:343`).
- Unknown keys already fall back on read: `effectiveTheme()` (server, `themes/service.ts:56`) and `themeOf()` (client, `registry.ts:63`). A stored removed key still triggers a 404 re-check every 30 s per screen (`customLoader.ts`).
- `deleteTheme` (`themes/service.ts:217`) moves classes (archived too) and the board to the default and audits `theme.delete` with `movedClassIds` and `movedBoard`. It is the template for the purge.
- The audit table is plain inserts (`src/server/lib/audit.ts`), no hash chain. Ids are UUIDv7 (`crypto.ts`). `actor_type` allows `'system'`.
- The engine already has names `scallop` (a 20 px icing path, top and bottom), `candyStripe` and corner `star` in `shared/themePackage/engine.ts`. They belong to the v1 frame system, which goes in S58a.
- `THEME_SLUG` allows hyphens; `safeKey` in `client/themes/css.ts` allows `[A-Za-z][A-Za-z0-9-]`. A built-in key `strawberry-milk` is valid for both.
- `KEY_BUILTIN` (`validate.ts:142`) refuses a package whose key is a built-in key; `isThemeUsable` checks built-ins first.
- `THEMING_PARTS` (`mcp/assistant.ts`) slices `docs/THEMING.md` between literal headings under a 48,000-character cap. Renaming a heading breaks `read_theming_guide` silently.
- `scripts/student-budget.ts` counts scripts and styles only, not pictures. Vite inlines images under 4 KB into JS.
- `ChatMessage` content is a string only; MCP results are text only (`transport.ts`).
- The files sweep (`files/sweep.ts`) never finds bytes that no row points at.
- `createBackup` copies the bytes of live `files` rows only. `migrateWithSnapshot` takes a `pre_migration` backup before any pending migration.
- Visual baselines: 19 screens × `display` and `phone` in `e2e/visual-baselines/win32/`; board screens come from `THEME_KEYS` plus the Snow package plus explorer-tr (`visual.spec.ts:156`). Changing the default changes almost every baseline. Explorer also drives `student-page-{en,tr}` (3-A), `student-page-simple-{en,tr}` (2-D), `speakers-board-{en,tr}` (`super_speakers_settings.theme` defaults to `explorer`) and `classroom-explorer-tr`.
- Theme-key literals in tests and specs: Appendix A lists the 47 files (with the command that finds them again). `classroom` is also an access class and `animals` an avatar family, so some hits are false positives.
- Code that loops over `THEME_KEYS` and breaks when keys are added: `tests/client/themes.test.tsx` (requires `index.ts`, `tokens.ts`, `art.tsx` per key, every WCAG pair, SVG illustrations and mascot poses), `tests/docs/theme-examples.test.ts` (an example file per key), `lint-rules.test.ts` (every theme emits the same token set), `schema.ts:217` and `:228` (`mascotFrom`, `base` as `z.enum(THEME_KEYS)`, so `docs/theme-package.schema.json` and the generated THEMING.md tables change), `mcp/tools.ts:214` (`builtInThemes`), and the e2e specs `avatar-sheets`, `catalog`, `classroom-overlap`, `theme-builtins`, `usability-screens`, `visual`.
- Pickers list `pickerThemes()` = every built-in plus enabled packages (`registry.ts:60`); writes go through `assertThemeUsable` (`school/service.ts:336`, `:399`).
- `css.ts` `safeValue` refuses any value with `url(`, `image-set` or `import`: the theme stylesheet can carry no picture URL today.
- `ThemeScope` is `createContext<ThemeKey | null>` (`themes/index.tsx:24`), not a component. The client has no test-mode signal (`import.meta.env.PROD` is true in the e2e build).
- Colour tokens `overlay` (translucent, dialog backdrops) and `scene-scrim` (panel behind headings on a scene, AAA) exist. `DERIVED_PACKAGE_TOKENS = { 'scene-scrim': 'surface' }` maps one token to another only; a token in `COLOR_TOKENS` is required in every newly validated package unless derived. Shadow presets `soft`, `paper`, `cushion`, `raised`, `floating` exist (`presets.ts`).
- `lib/display.ts` sets `data-theme`, `data-motion`, `data-sounds` inline in `apply()` (there is no `applyDisplay`). The classroom feeds it from `routes/Classroom.tsx:179`; year rollover copies `theme`, sounds and motion (`maintenance/rollover.ts:93-96`); the student page builds its own `display` (`links/studentPageSettings.ts:174`).
- i18n areas are single files `src/shared/i18n/areas/<name>.ts` that call `registerMessages`, plus one line in `areas/keys.ts`; they load only where imported. Classroom and teacher strings otherwise go to `areas/staff/{en,tr}.ts` (D-182).
- Board boxes render `.cc-lesson-box > .cc-lesson-box__body > <BoxContent>`; each module draws its own opaque `.cc-card` (`Board.tsx:110-123`). `FrameOverlay` is mounted in `Board.tsx`, `Dialog.tsx`, `ClassroomTopBar.tsx:194`, `admin/Themes.tsx` and `dev/Catalog.tsx`. The dock is `board/Dock.tsx` and `DockView.tsx`.
- The student page (`StudentApp.tsx:45`, `PointsCelebration.ts`) and the hall board (`BoardApp.tsx:24`) mount the same celebration layer; badges and Class Points rewards celebrate when the student page opens.
- The classroom PC caches the enabled imported themes (whole packages) in IndexedDB for up to 7 days (`offlineClassroom.ts`, `db.version(1)`, no build stamp).
- Assistant chats keep theme packages for a school year: tool-call arguments (`preview_theme`, `import_theme_draft`, state `pending` until answered or a newer message) and attached `.json` files; `callTheme` re-validates them for the preview.
- Paths often mistyped: `src/server/lib/speakersHost.ts`, `src/client/routes/AiConnections.tsx`, `scripts/appWorker.ts` (build) and `src/client/sw/appWorker.ts` (worker). `NAME_IN_PROMPT` does not exist yet (merged design only).
- Production runs `d61466c` (51 migrations). Main and the test site also have S54 (migration 0051) and S55, which production does not.
- `playwright.config.ts` collects every `e2e/**/*.spec.ts` except `docs-screenshots`, `usability-screens` and `visual`.

---

## 3. Choices this brief makes (the review or the owner may change them)

1. **Keys.** `explorer` (kept, so classes on it stay), `deepsea`, `football`, `arena`, `popstage` and **`strawberry-milk`**. The last is the production package's own key, so production classes that use it keep their choice with no fallback: the imported theme stays in use while the built-in is a skeleton (S56g), and the finished built-in takes over with S57f. The purge deletes that `custom_themes` row in the same migration.
2. **Default.** `DEFAULT_THEME = 'explorer'` from S58a. The `classes.theme` column default stays `'classroom'` (inert: every insert writes a value). The purge rewrites the rows.
3. **Built-ins are code-defined picture themes** (`src/client/themes/<key>/index.ts`, `tokens.ts`, `pictures.ts`, `pictures/*.webp`), imported through Vite. Their slot map uses **exactly** the v2 slot names of section 4.2, so S59 can re-express them as bundles with no visible change. This keeps format v2 and storage off the switchover's critical path.
4. **Between the switchover and S59, packages are recolour packages** (field list in S58a). Import keeps colours, typography, shape, the v2 outline presets, level, motion, sounds and sets; `art`, `scene`, the v1 `frame`, `ambient` and `mascotFrom` are dropped with EN/TR warnings (merged design 3.8, "after step 5"). `base` must be one of the six keys, and pictures come from the base. The validator warns when the package palette is far from the base pictures' palette. Teacher Assistant drafts keep working in this reduced form.
5. **Levels (settled 2026-12-03, section 9.1).** All six built-ins are **Full**. The newest in-app mockups (`shots4/*-classroom-full.png`) show Football, Arena and Pop stage at Full, and every `_board-preview.png` shows Full parts, so Full is what "adhere to the mockups" means. The art notes' Balanced choices are superseded. Calm and Balanced stay reachable through Simple look (Calm) and the review override, and every S57 sheet still shows Calm and Balanced. In section 4.3.1 the "Board at its own level" reference of Football, Arena and Strawberry Milk is therefore the Full reference of the next row, and the Balanced shots are the review-override references.
6. **Illustrations.** The delivered `nothing-here-yet` (→ `emptyState`) and `all-done` (→ `endLesson`, `celebration`) are accepted as they are: 768² with the mascot drawn in, stored at 560². `lockScreen`, `threshold` and `startLesson` have no art for any theme: they draw the theme's **own** mascot pose (`sleepy`, `cheer`, `idle`) in the app-sized slot, or nothing at Calm. New art for them is an open ROADMAP box, not a placeholder ticked as done.
7. **Corner accents.** Explorer's and Deep Sea's 96² `corner-soft.png` are accepted as delivered (displayed at 40–44 px × 1.25 DPR, under 96 device pixels). No upscaling.
8. **Fonts** map to existing presets; no font file is shipped. Arena's Barlow → `clean`, Pop stage's Nunito → `rounded`, Strawberry body `friendly` and display `rounded`.
9. **Football's 2 px softWave** (`football2/notes.md`) is under the 3 px visibility limit. It becomes **3 px softWave on the feature card**; if the gate shows it fighting the art, use `straight`. The owner sees both in the S57c sheet.
10. **Strawberry Milk's student cards and top bar are plain** (addendum wins over the source package, and the notes agree).
11. **Glass** (`backdrop-filter`) from the spike is not ported. It is not in the addendum.
12. **Sounds until S64:** each theme gets its own note pack from the existing styles (Strawberry Milk: musicBox, pentatonic, root 523, from its source package). No theme inherits another theme's sounds.
13. **No national-day overlay is built automatically.** S63 makes the flag pictures and lets a package use them; whether the app adds a dated overlay is an owner question (section 9).
14. **Stages never change art.** A design round in an S57 stage changes only tokens, crops, placement, strengths and the level, never the pixels of the art. New or fixed art is an owner request outside the stages and is never delegated to GPT workers by a builder (owner decision 14).
15. **Main stays deployable until the first S57 stage lands.** The five new keys are registered as hidden skeletons (S56g) and the v2 engine draws nothing for a theme without `pictures`, so wave 0 and wave 1 change nothing a teacher sees. The production freeze starts with the first S57 merge (section 5.2).
16. **Pictures are generated only on the school's picture connection** (S60), never on a teacher's own AI connection; the admin toggle governs every teacher generation. "The school's AI connection allows it" (owner decision 8) means a tested picture connection, not the MCP switch.

---

## 4. Inputs

Paths: **A** = `C:/Users/kaank/Documents/class-compass-art/theme-spike/`,
**SRC** = `C:/Users/kaank/Documents/class-compass-art/strawberry-source/`,
**SPIKE** = worktree `C:/Users/kaank/Desktop/class/.claude/worktrees/agent-a3f0469b33892e88d` (branch
`spike-theme-pictures`, commit ebc7beee, never merged; see `git -C <SPIKE> diff origin/main...HEAD`).

Art lives outside the repo. A stage reads it from these folders through `scripts/theme-pictures.ts`
(S56e) and commits only the re-encoded WebP files. Files starting with `_` are proofs: never shipped.
Never ship `frame-edge*`, `frame-corner*`, `header-strip*`, `edge-mask*` or `inset-trim*` files: frames
are engine-drawn.

### 4.1 Art per theme and slot

| Slot | Explorer | Deep Sea | Football | Arena | Pop stage | Strawberry Milk |
|---|---|---|---|---|---|---|
| `mascot.{idle,cheer,thinking,celebrate,sleepy}` | repo `src/client/themes/mascots/compy-*.webp` (Compy) | `A/deepsea/deniz-*.webp` | `A/football2/bramble-*.webp` | `A/arena2/tavi-*.webp` | `A/popstage2/luma-*.webp` | `A/strawberry/pamuk-*.webp` |
| `illustration.emptyState` | `A/explorer/nothing-here-yet.png` | `A/deepsea/nothing-here-yet.webp` | `A/football2/nothing-here-yet.webp` | `A/arena2/nothing-here-yet.webp` | `A/popstage2/nothing-here-yet.webp` | `A/strawberry/nothing-here-yet.webp` |
| `illustration.endLesson`, `.celebration` | `A/explorer/all-done.png` | `A/deepsea/all-done.webp` | `A/football2/all-done.webp` | `A/arena2/all-done.webp` | `A/popstage2/all-done.webp` | `A/strawberry/all-done.webp` |
| `illustration.lockScreen`, `.threshold`, `.startLesson` | missing everywhere: own mascot pose (choice 6) | | | | | |
| `scene.back` (+ `scene.strip` crop) | `A/explorer/scene-wide.webp` | `A/deepsea/scene-wide.webp` | `A/football2/scene-wide.webp` | `A/arena2/scene-wide.webp` | `A/popstage2/scene-wide.webp` | `A/strawberry/scene-wide.webp` (strip: **bottom** crop keeping rainbow and sun) |
| `pattern` | `A/explorer/pattern-tile.png` | `A/deepsea/pattern-tile.png` | `A/football2/pattern-tile.png` | `A/arena2/pattern-tile.png` | `A/popstage2/pattern-tile.png` | `A/strawberry/pattern-tile.png` |
| `texture` | `A/explorer2/surface-texture.png` | `A/deepsea2/surface-texture.png` | `A/football2/surface-texture.png` | `A/arena2/surface-texture.png` | `A/popstage2/surface-texture.png` | `A/strawberry/surface-texture.png` |
| `topBand` | `A/explorer2/top-band.png` | `A/deepsea2/top-band.png` | `A/football2/top-band.png` | `A/arena2/top-band.png` | `A/popstage2/top-band.png` | `A/strawberry/top-band.png` |
| `counter.empty`, `counter.filled` | `A/explorer2/counter-{empty,filled}.png` | `A/deepsea2/counter-*.png` | `A/football2/counter-*.png` | `A/arena2/counter-*.png` | `A/popstage2/counter-*.png` | `A/strawberry/counter-*.png` |
| `frame.cornerAccent` | `A/explorer2/corner-soft.png` (96²) | `A/deepsea2/corner-soft.png` (96²) | `A/football2/corner-accent.png` | `A/arena2/corner-accent.png` | `A/popstage2/corner-accent.png` | `A/strawberry/corner-accent.png` |
| `ambient.sprites` | `A/explorer/ambient-{plane,leaf,bird}.png` | `A/deepsea/ambient-{bubbles,fish,jellyfish}.png` | `A/football2/ambient-{butterfly,daisy,leaf}.png` | `A/arena2/ambient-{samara,skip-ball,slipstream}.png` | `A/popstage2/ambient-{bow,heart,twinkle}.png` | `A/strawberry/ambient-{daisy,heart,sparkle}.png` |
| `celebration.sprites` | `A/explorer/celebration-{star,map-pin,compass,confetti}.png` | `A/deepsea/celebration-{starfish,shell,pearl,bubble-burst}.png` | `A/football2/celebration-{ball,glove,rosette,streamer}.png` | `A/arena2/celebration-{bank-cup,streamer,spin-wheel,springboard}.png` | `A/popstage2/celebration-{star,heart,light-stick,confetti}.png` | `A/strawberry/celebration-{bow,ribbon,star,strawberries}.png` |
| Tokens and settings | `A/explorer/tokens.json` + `A/round2-notes.md`; accent **#305F4D** | `A/deepsea/tokens.json` + `round2-notes.md`; accent **#14647B** (not the coral in `tokens.json`) | `A/football2/tokens.json`, `notes.md` | `A/arena2/tokens.json`, `notes.md` | `A/popstage2/tokens.json`, `notes.md` | `A/strawberry/tokens.json`, `notes.md`; motion and sounds from `SRC/strawberry-milk.theme.json` |

Missing slots for every theme, all optional: `decoration`, `celebration.ornament`, `scene.front`. The
Football, Arena and Pop stage `tokens.json` list 13 colours: derive `border`, `border-strong`, `focus`,
`accent-soft`, `level-*` and the rest, and validate them (the spike's `themeColors({...})` calls are a
template, but hold round-3 colours).

**Measured per-theme settings** (from the notes; the spike code holds older round-3 values and is not
the source of numbers):

| Theme | Radius card / student / button | Edge | Trim | Corner accent | Border, shadow | Font |
|---|---|---|---|---|---|---|
| Explorer | 11 / 11 / 9 px | deckled 5 px | stitched, `border-strong`, 1.5 px, 0.55, offset 6, on the big boxes (as the stage close-up) | compass, top-left, `routine` | 1 px; `0 3px 8px` | `friendly` 700 |
| Deep Sea | 19 / 19 / pill | softWave 5 px | solid, `level-edge-0`, 1.5 px, 0.55, offset 6, on the four big boxes (as shots4) | shell, top-right, `core.timer` | 1 px; `0 5px 18px` | `rounded` 650 |
| Football | 14 / 14 / 11 px | softWave 3 px on `routine` (the notes' "featured lesson card"; choice 9) | stitched, `deco-1`, 1.5 px, 0.35, offset 6, `routine` | daisy, top-right, `routine`, 48–56 px | 1 px #B5CBB4; `0 3px 8px` | `friendly` 650 |
| Arena | 16 / 10 / 10 px | straight | none | bumper, top-right, `routine` (the notes' "stage card"), 44–48 px | 1 px #C5CCE2; `0 3px 7px` | `clean` |
| Pop stage | 18 / 11 / 12 px | straight | solid 1.5 px (raised from 1 px to meet the 1.5 px floor), `deco-1`, 0.55, offset 5, `core.timer` only | glint, `routine`, 46 px | 1 px #D1C6D3; `0 4px 14px` | `rounded` 700 |
| Strawberry Milk | 22 / 14 / rounded rect | scallop 3 px (2 px on shallow info boxes), ~19 px repeat | candyStripe, accent/surface, 2.5 px, 0.58, offset 6, `routine` and `core.timer` | star 27 px, ~6 px above the edge, `routine`, `core.timer`, `counters` and dialogs of size `normal`/`wide` | 2 px #f3c7dd (strong 3 px #a35c8d); `cushion`, dialogs `floating` | body `friendly` 400, display `rounded` 800 |

Corner accents and trims name `BoxKey`s (`src/shared/classroomLayout.ts`) or the dialog sizes. A box
that the teacher has put in the dock or hidden gets no accent and no trim; the accent never moves to
another box.

**The other definition fields** (no theme inherits them from another theme; `acceptance.ts` lists them so
the data-driven test checks them):

| Field | Strawberry Milk | The other five |
|---|---|---|
| `avatar` (saturation, lightness, lightnessSmall) | source package: 55 / 38 / 28 | Explorer's current values, unless the contrast sweep fails with the theme's palette (then the nearest passing values, recorded in the theme's decision) |
| `icons` (strokeWidth, linecap, linejoin) | source: 2.2, round, round | Explorer's current values |
| `sets` (achievementFrame, avatarFamiliesFirst) | source: `ornament`, `['animals', 'mythical']` | Explorer `shield`, `['space', 'animals']` (today's); the others pick from the existing set names in their stage and record it in their decision |
| `celebration.colors` | source: accent, deco-1, deco-2, deco-3 | accent and the theme's `deco-*` |
| `motion` | source: celebrate `hop` 900 ms ease-out, threshold `rise` 600 ms ease-out | Explorer's current presets |
| Typography weights and tracking | source: body 400, strong 700, heading 750, display 800, display tracking −0.005 | from the theme's notes (section 4.1 font column), else Explorer's |
| `patternOpacity` | source 0.08 as the starting strength of the pattern tile, checked by eye | per theme, set by eye against the mockup |
| `description` EN/TR | source text, adapted only where it names SVG art that is gone | written in the stage (natural Turkish) |

**Art provenance** (each S57 stage copies its ASSETS row from here): original pictures made for Class
Compass in the Theming 2 art rounds of 2026-12-02 and 2026-12-03, owned by the owner of Class Compass, no
third-party characters or art. `football2`, `popstage2` and `strawberry` notes name the tool ("built-in
ImageGen", OpenAI's image tool through the Codex CLI, as Compy's row in ASSETS); tiles, band, corner,
counters and small icons are partly authored shapes (the notes). The notes of `explorer`, `explorer2`,
`deepsea`, `deepsea2` and `arena2` do not name the tool: the owner confirms it (section 9) before the
S57 stage writes its row. Compy keeps its existing row.

Trim opacity: the addendum measured 35–55 %. The spike used 0.75 and 0.85 for Explorer and Deep Sea,
and Strawberry asks for 0.58. S56b sets the final range once in D-324 (0.35–0.6 is the suggestion) and
every theme uses a value inside it.

### 4.2 Slot table (stored sizes and limits)

Built from merged design 3.2 with the addendum's changes and the measured art. S56a writes it into
`src/shared/themePackage/slots.ts`; a change needs a line in D-320.

| Slot | Kind | Stored size | Max bytes | Level |
|---|---|---|---|---|
| `mascot.*` ×5 (all or none) | cut-out | 512×512, one shared crop box | 64 KB each | Balanced (board celebrations, empty states); Full adds the idle pose on the student page |
| `illustration.*` | cut-out | 560×560 (built-ins); 800×560 for generated ones | 96 KB each | Balanced |
| `scene.back` | cover | 1920×879 (2.185:1, the art's ratio) | 400 KB | Balanced |
| `scene.strip` (derived or own crop) | cover | 960×440 | 60 KB | Balanced (student page) |
| `pattern` | full-colour tile | 512×512, shown at 256 px repeat | 64 KB | Calm |
| `texture` | tile, near-white | 512×512 | 64 KB | Full |
| `topBand` | cover | 3072×180, decoration only in the right quarter | 64 KB | Full |
| `counter.empty`, `counter.filled` (shapes differ) | cut-out | 128×128 | 12 KB each | Full |
| `frame.cornerAccent` | cut-out | 192×192 (96×96 accepted) | 24 KB | Balanced |
| `ambient.sprites[0..3]` | cut-out | 96×96 | 8 KB each | Full |
| `celebration.sprites[0..5]` | cut-out | 128×128 | 12 KB each | Balanced |

- Per theme: critical set (scene, pattern, corner, idle mascot) ≤ 900 KB; whole theme ≤ 4 MB.
- Student home (strip, pattern, idle mascot): **≤ 200 KB** of theme pictures, none render-blocking, and never the desktop scene on a phone. Celebration pictures (mascot pose, sprites) load lazily only when a celebration fires and are not counted in the home budget (S56d tests both).
- **Tiles and textures are encoded lossy at a per-slot quality checked by eye, not near-lossless.** Measured with the repo's sharp 0.35.5 at 512²: near-lossless gives 93–172 KB (Explorer texture 99, Strawberry texture 113, Explorer pattern 172, Strawberry pattern 93); q90 gives 2–25 KB, where the pale textures lose their grain (at q80 they fall to 0–3 KB); q100 gives 18–54 KB. Start at q95–100, look at 1:1, and stay under 64 KB. The student home then holds about strip 11–40 + pattern ≤ 64 + idle mascot 23–30 KB, inside 200 KB. S56e records the chosen quality per slot in D-329; a limit change needs a line in D-320.

Raw art breaks every limit (Strawberry alone is 4.6 MB). Re-encoding brings each theme to about 0.5 MB
(measured in memory: scene 1920 at 25–98 KB, strip 11–40 KB, idle 23–30 KB, illustration 35–63 KB).

### 4.3 The mockups (each stage's visual reference)

All classroom shots: class 3-A, 1536×703 CSS px at 1.25 DPR (files 1920×879), 19 fictional students.
The counter is at 4 of 10 in shots3 and shots4, at 0 of 10 in shots2; the review tool sets the counter to
each mockup's own value. Phones: 390×844 at 2 DPR. Close-ups: the stage box at 2×. Newest first.

| Reference | Path | What it fixes |
|---|---|---|
| Deep Sea board, Full | `A/shots4/deepsea-classroom-full.png` | Scene at the edges and under the dock; softWave tops plus inset trim on the four big boxes; shell corner on the timer; shell counter pieces; pill buttons; floating centred dock; **plain top bar at 1536**. |
| Deep Sea levels | `A/shots4/deepsea-level-{calm,balanced,full}.png` | Calm: no scene, faint pattern, straight cards, square counter segments, full-width dock. Balanced: scene, softWave and trim, corner, floating dock; counters stay square. Full: shell counters and texture. |
| Deep Sea celebration (moment) | `A/shots4/deepsea-celebration.png` | Whole board dimmed evenly, Deniz centred, banner centred, sprites only on free edges. **Improve:** the scrim is a dark shade of the theme's own background, not grey. |
| Deep Sea phone | `A/shots4/deepsea-student-phone-{balanced,full}.png` | Strip in the flow above the greeting, faded on all edges; Full narrows it and adds idle Deniz at the right; nothing behind text. |
| Explorer board | `A/shots3/explorer-pictures-classroom-full.png` | Deckled tops, stitched trim, compass corner, map-stamp counters, pine buttons. **Improve:** the header band picture in this shot is the round-3 "pasted box" fault; at 1536 the top bar is plain. |
| Explorer levels | `A/shots2/explorer-pictures-{calm,balanced,full}.png` | Same level steps as Deep Sea. **Improve:** the band picture behind "Teacher area" in `-full` is the band fault; at 1536 the top bar is plain. Counter at 0 of 10. |
| Explorer celebration | `A/shots4/explorer-pictures-celebration.png` | Moment with Compy. Same scrim improvement. |
| Stage close-ups | `A/shots3/{explorer-pictures,deepsea}-stage-closeup.png` | Edge, border and trim agree (one path); corner half tucked. |
| Edge presets | `A/shots2/{explorer-pictures,deepsea}-closeup-{stage,timer}-{straight,softWave,deckled}.png`; the `-dialog-` close-ups for the **edge shape and layout only** | The three existing presets on stage and timer. **Improve:** round 2 lost the dialogs' rounded outline shadow (and their wave is barely visible); dialog clip, border and shadow follow round 3 (addendum section 2). |
| Football board | Balanced: `A/shots3/football-classroom-balanced.png` (layout, round-3 art); Full: `A/shots4/football-classroom-full.png` + `A/football2/_board-preview.png` (second-pass look) | Layout and behaviour from the shots; look from the preview, **at Full only**. |
| Arena board and celebrations | Balanced: `A/shots3/arena-classroom-balanced.png`; Full: `A/shots4/arena-classroom-full.png` + `A/arena2/_board-preview.png`; `A/shots4/arena-celebration.png` (Balanced), **`arena-celebration-students-hidden.png`** | The last shot is the **free-rectangle path** reference: students box collapsed, mascot and banner side by side in free space, nothing covered. |
| Pop stage board and phone | `A/shots4/popstage-classroom-full.png`, `popstage-student-phone-{balanced,full}.png` + `A/popstage2/_board-preview.png`, `_student-strip.png`; Balanced: `A/shots3/popstage-classroom-balanced.png` | **Improve:** the phone strip is too faint in shots4. |
| Strawberry Milk | `A/strawberry/_board-preview.png` (look at Full), `_card-options.png` (scallop / candyStripe / star), `_old-vs-new.png` | No in-app shot exists. The preview's look made real; the scallop judged on a real projector. |
| Phones of the round-3 themes | `A/shots3/{football,arena}-student-phone.png` | Content layout only (they show no strip); the strip and mascot follow the Deep Sea phone. |
| Older screens (layout only) | `A/shots/{deepsea,explorer-pictures}-{5-end-lesson,6-theme-picker,7-empty-state,8-catalog-panel}.png` | They still show round-1 frame strips: never copy those. |
| **Negative references** (must not recur) | `A/shots3/football-celebration.png` (mascot covers cards and buttons), `A/shots3/explorer-pictures-student-phone.png` and `A/shots2/explorer-pictures-student-phone-full.png` (sprites over the avatar, buttons and headline), the band in `A/shots3/explorer-pictures-classroom-full.png` and `A/shots2/explorer-pictures-full.png` | |

Football, Arena, Pop stage and Strawberry Milk's second-pass art has **never been rendered in the app**.
For them "match" means the layout and behaviour of the shots at the same level, and "improve" means the
`_board-preview.png` look made real **at Full** (at Balanced only the parts Balanced draws). Expect a
design round in their stages (choice 14: no art changes).

#### 4.3.1 Screen-to-reference table (the review tool's list)

Where a theme has no mockup for a screen, the substitute is the **Deep Sea layout of the same screen with
the theme's own art and tokens**; "match" then means layout and level behaviour, not look. `DS` =
Deep Sea's reference for that screen.

| Screen | Explorer | Deep Sea | Football | Arena | Pop stage | Strawberry Milk |
|---|---|---|---|---|---|---|
| Board at its own level | `shots3/explorer-pictures-classroom-full` (band plain) | `shots4/deepsea-classroom-full` | `shots3/football-classroom-balanced` | `shots3/arena-classroom-balanced` | `shots4/popstage-classroom-full` + `popstage2/_board-preview` | `shots4/deepsea-level-balanced` layout + `strawberry/_board-preview` (Balanced parts) |
| Board at the other levels (review override) | `shots2/explorer-pictures-{calm,balanced}` | `shots4/deepsea-level-{calm,balanced}` | Full: `shots4/football-classroom-full` + `football2/_board-preview`; Calm: DS | Full: `shots4/arena-classroom-full` + `arena2/_board-preview`; Calm: DS | Balanced: `shots3/popstage-classroom-balanced`; Calm: DS | Full: `strawberry/_board-preview`; Calm: DS |
| Celebration moment | `shots4/explorer-pictures-celebration` | `shots4/deepsea-celebration` | DS (negative: `shots3/football-celebration`) | `shots4/arena-celebration` | DS | DS |
| Free rectangle (students hidden) | `shots4/arena-celebration-students-hidden` layout for every theme | | | | | |
| Stage close-up 2× | `shots3/explorer-pictures-stage-closeup` | `shots3/deepsea-stage-closeup` | `shots3/football-stage-closeup` (layout) | `shots3/arena-stage-closeup` (layout) | `shots3/popstage-stage-closeup` (layout) | `strawberry/_card-options` |
| Student phone, Balanced and Full | DS (negatives: the two Explorer phones) | `shots4/deepsea-student-phone-{balanced,full}` | `shots3/football-student-phone` (content) + DS | `shots3/arena-student-phone` (content) + DS | `shots4/popstage-student-phone-*` (improve strip) + `popstage2/_student-strip` | DS, bottom strip crop |
| End lesson, empty state, picker | `shots/explorer-pictures-{5,6,7}-*` (layout only) | `shots/deepsea-{5,6,7}-*` (layout only) | DS | DS | DS | DS |
| Hall board | **No mockup for any theme.** The first render of each theme is signed off by the owner (an owner box per theme in ROADMAP); the reviewer checks only the composite and placement rules. | | | | | |

### 4.4 Spike files to port, and what to fix while porting

Do not merge or cherry-pick the spike. Port by reading.

| Spike file | Port to | Fix while porting |
|---|---|---|
| `src/client/themes/pictures/outline.ts` | `src/domain/themeOutline.ts` (pure) | Add `scallop` (lobe crowns at both ends, one arc per lobe, no end fade); per-box amplitude (`ampSmall` below a height threshold); numeric limits from D-324; types move to `shared/themePackage/frame.ts`. |
| `pictures/OutlineFrame.tsx` | a hook/prop owned by `Board.tsx` and `Dialog.tsx`, rendered by `ui/Frame.tsx` | No imperative writes to the parent's `style`/`dataset`. The box layer owns surface, border and shadow; `Board.tsx` sets one box attribute (`data-cc-framed`) and one CSS rule in `frame.css` makes the module's own root card transparent inside a framed box (S56b). **Clip a background layer, not the content** (the spike's `clip-path` clips focus rings, menus and the timer digits). **Shadow on a sibling layer**, not `filter` on `.cc-lesson-box` (that makes the box the containing block of `position: fixed` children). Dialogs are clipped with the same outline, not forced `straight`. Corner accent spec `{ boxes, side, size, dx, dy }` replaces `clamp(40, r·2.6, 56)`. `candyStripe` as an SVG `<pattern>` stroke with a `useId` id. No `localStorage` edge override. |
| `PictureBand` (in `OutlineFrame.tsx`) | `src/client/themes/TopBand.tsx` + pure `bandGap` in `src/domain/themePlacement.ts` | Measure the controls' border boxes (not a `Range` over contents); fades ≥ 48 px; the bar colour is the `band` token, not a raw hex. |
| `Celebration.tsx` (`findFreeSpot`, `PictureBurst`, moment) | same file + pure functions in `src/domain/themePlacement.ts` | One `data-cc-solid` marker and one selector constant (both added by S56a) replace the two hand-kept lists. `findFreeSpot` picks the **largest** free rectangle (centre distance only breaks ties). Scrim from the `celebration-scrim` token. Reduced motion: still picture, no scrim animation. Remove `window.__ccCelebrate` (an e2e helper instead). `CelebrationPreview` behaves the same. |
| `Ambient.tsx` (`PictureAmbient`) | same file | CSS `@media (prefers-reduced-motion)` guard as well as JS gating; paused while the tab is hidden; no `will-change` on every sprite; real `data-mode`. |
| `pictures/StudentStrip.tsx` | `src/client/student/StudentStrip.tsx` (lazy) | The 960 strip crop (Strawberry: bottom crop), never the 3072 scene; strip strength per theme; gated by level. |
| `pictures/level.ts` | **not ported** | Replaced by `useDecoLevel()` (theme level + Simple look). |
| `pictures/index.tsx` (`pictureTheme`) | field list only | **No `...explorerTheme` spread**: an empty slot is plain. No `as never` i18n casts. Numbers from the notes, not the spike. |
| `Frame.tsx` `PictureFlags` | `css.ts` token output | `radiusButton`, `radiusStudent`, `band`, `celebration-scrim` become theme tokens emitted with the others. Picture URLs reach CSS only through a **separate trusted emitter** in `css.ts` (`pictureVars`): `--cc-pic-<slot>: url("…")` in the theme stylesheet, only for URLs matching `^/(assets\|theme-assets)/[A-Za-z0-9._-]+\.webp$` (built-in hashed Vite URLs now, `/theme-assets/` from S59), with its own allow-list test. `safeValue` is never loosened for package values; no variables set by an effect. Calm is never a CSS blanket `display:none`. Counter pieces: no `filter: contrast()` hack. |
| spike CSS (~80 lines) | `src/client/styles/themes/*.css` | Rewritten on tokens; print and forced-colours blocks added. |
| `e2e/spike-shots*.spec.ts`, `playwright.spike.config.ts`, round-1 art | **not ported** | |

---

## 5. Stages

### 5.1 Overview

| Stage | Scope | After | Parallel with | Hot files (owned) | Migration | Decisions | Size / risk |
|---|---|---|---|---|---|---|---|
| **S56a** Picture theme model | Slot table, `ThemeDefinition` v2 (`level`, `pictures`, `outline`), tokens, hue rule, levels and `useDecoLevel`, renderer and trusted picture emitter, the interim rule for v1 themes, `data-cc-solid` markers, `areas/theming.ts`, theme CSS files, review tool. **No new keys.** | main | S56f, S60, S63a, S64 material | `client/themes/{types,index,css,Scene}.ts(x)`, `shared/themePackage/{slots,frame,tokens,contrast,presets}.ts`, `lib/display.ts` (`simpleLook` field, `data-deco`), the `data-cc-solid` attribute lines in `Board.tsx`, `Dock.tsx`, `DockView.tsx`, `ClassroomTopBar.tsx`, `ui/Students.tsx`, `ui/Button.tsx`, `StudentApp.tsx` (and its sections), `BoardApp.tsx`, `shared/i18n/areas/{theming,keys}.ts`, `styles/themes/*`, `playwright.review.config.ts`, `playwright.config.ts` (`testIgnore` for `e2e/review/`), `e2e/review/**` | no | D-320, D-322, D-323 | M–L / medium |
| **S56g** Keys and skeletons | Five keys registered as **hidden** skeletons, full derived palettes, "built-in wins" for reads and writes, regenerated examples, schema and THEMING tables, `THEME_KEYS` loops, OPERATIONS hotfix procedure | S56a | S56b–f (goes first in wave 1; small) | `shared/themes.ts`, `client/themes/registry.ts`, `client/themes/custom.tsx` (export of picture definitions), `en.ts`/`tr.ts` (theme names), skeleton folders, `modules/themes/service.ts`, `tests/client/themes.test.tsx`, `docs/examples/*`, `docs/theme-package.schema.json`, THEMING.md generated blocks, the six `THEME_KEYS` e2e loops, skeleton baselines, OPERATIONS (hotfix section) | no | D-321 | S–M / low |
| **S56b** Frame engine | Outline, presets incl. scallop, trims incl. candyStripe, corner accent, layering and transparent inner cards, dialogs, floating dock | S56a (gate after S56g) | S56c–g | `domain/themeOutline.ts`, `ui/Frame.tsx`, `lessons/board/{Board,Dock,DockView}.tsx`, `ui/Dialog.tsx`, `styles/themes/frame.css`, `dev/Catalog.tsx` | no | D-324, D-325 | M–L / medium |
| **S56c** Placement engine | Band, celebration largest rect or moment (board, student page, hall board), bursts, ambient | S56a (gate after S56g) | S56b, d–g | `domain/themePlacement.ts`, `themes/{Celebration,Ambient,TopBand}.tsx`, `ui/ClassroomTopBar.tsx` (band only), `styles/themes/placement.css`, `e2e/helpers.ts`, `e2e/theme-placement.spec.ts` | no | D-326, D-327 | M / medium-high |
| **S56d** Picture surfaces | Counter pieces, texture, student strip, illustration slot sizes, hall board backdrop, picture budget (e2e), print | S56a (gate after S56g) | S56b, c, e–g | `ui/Students.tsx` (`CounterBar`), `counters/CounterPanel.tsx`, `student/{StudentApp,StudentStrip}.tsx` (not the marker lines), `ui/Feedback.tsx`, `routes/Lock.tsx`, `board/BoardApp.tsx` (backdrop), `styles/themes/surfaces.css`, `scripts/student-budget.ts`, `e2e/student-pictures.spec.ts` | no | D-328 | M / medium |
| **S56e** Art pipeline and precache | `theme-pictures.ts`, per-slot quality, byte-limit tests, no inlining, worker precache | S56a | S56b–d, f, g | `scripts/theme-pictures.ts`, `scripts/appWorker.ts`, `vite.config.ts`, their tests | no | D-329 | S–M / low |
| **S56f** Simple look | `classes.simple_look`, Display switch, rollover, student page rule, MCP output | main | S56a–e, g | `school/service.ts`, `contracts/{school,goals}.ts`, `links/{page,studentPageSettings}.ts`, `maintenance/rollover.ts`, `routes/Classroom.tsx` (the `setDisplay` line), `routes/teacher/ClassDisplay.tsx`, `routes/admin/School.tsx`, `schema.ts` (classes), `areas/staff/{en,tr}.ts` (its strings), `e2e/class-display.spec.ts` | yes | D-330 | S / low |
| **S56h** Theme approval emails | Admin category and email when a theme waits for approval, the teacher's decision email, `notifyThemeApproval` helper | main | wave 0 and 1 | `shared/notifications.ts` (two categories), `modules/notifications/**`, `modules/themes/service.ts` (propose, status and delete lines only), `lib/userSettings.ts`, the admin notices page, `areas/staff/{en,tr}.ts` (its strings) | only if needed | D-351 | S / low |
| **S56i** Email preferences | One `EMAIL_KINDS` registry and `mayEmail`, an Emails page for teachers and admins, signed one-click stop link with POST confirmation and RFC 8058 headers, stored switches kept | S56h | waves 0 and 1 | `src/shared/emails.ts` (new), `lib/emailTemplate.ts` (footer), `lib/mailer.ts` (headers), the senders' `mayEmail` lines, `lib/userSettings.ts`, Profile and notification settings pages, a public stop page, `areas/staff/{en,tr}.ts` (its strings), guides | no | D-352 | M / low-medium |
| **S57a** Explorer | Explorer remade on pictures; Compy moves into the folder | S56b–g | S57b–f | `themes/explorer/**`, `themes/mascots/compy*`, `scripts/mascot-pictures.ts`, its baselines (board pair plus the seven Explorer-driven pairs, section 5.3) and `docs/examples/explorer.theme.json` | no | D-331 | M / medium |
| **S57b** Deep Sea | | S56b–g | S57a, c–f | `themes/deepsea/**`, its baseline pair and example | no | D-332 | S–M / medium |
| **S57c** Football | | S56b–g | others | `themes/football/**`, its baseline pair and example | no | D-333 | S–M / medium-high (never rendered) |
| **S57d** Arena | | S56b–g | others | `themes/arena/**`, its baseline pair and example | no | D-334 | S–M / medium-high |
| **S57e** Pop stage | | S56b–g | others | `themes/popstage/**`, its baseline pair and example | no | D-335 | S–M / medium-high |
| **S57f** Strawberry Milk | | S56b–g | others | `themes/strawberry-milk/**`, its baseline pair and example | no | D-336 | M / high (scallop, gouache, hue gap) |
| **S58a** Purge and SVG removal | Purge migration (classes, board, packages, chat drafts), default, recolour package schema, offline cache, seeds, SVG path deleted, v1 frames deleted, tests, all baselines | all S57 | S58b (drafting) | everything named in its section, including the minimal edits in `mcp/{tools,assistant}.ts`, `assistantChat/store.ts`, `lib/offlineClassroom.ts` and THEMING.md (example links and generated tables only); `drizzle/`, `e2e/visual-baselines/` | yes | D-337–D-339 | L / high (one-way) |
| **S58b** Switchover docs, tools, guides; **switchover deploy** | THEMING rewrite and slice contract, AI theme tools on recolour packages, guides, runbook | S58a | none | `docs/THEMING.md`, `scripts/theme-docs.ts`, `mcp/{tools,assistant,resources,prompts}.ts`, `assistantChat/agent.ts`, `docs/guides/*`, OPERATIONS | no | D-340, D-341 | M / high (operational) |
| **S59** Format v2 and storage | Bundles, `theme_assets`, revisions and publish, picture route, worker cache, import/preview/export | S58b deployed to test | S60, S62a prep, S63b prep | `shared/themePackage/*` **except** `sound.ts` and `limits.ts` sound limits, `contracts/{themes,files}.ts`, `modules/themes/*`, `modules/files/*`, `schema.ts`, `src/server/lib/speakersHost.ts`, `src/client/sw/appWorker.ts`, `routes/admin/Themes.tsx` | yes | D-342, D-343 | L / high |
| **S60** Picture connection and admin toggle | `generateImage` adapters, marks, toggle, budgets | main (any time; ships dark) | everything | `modules/aiConnections/**`, `shared/aiConnections.ts`, `contracts/aiConnections.ts`, `tests/ai-fake.ts`, `src/client/routes/AiConnections.tsx`, `schema.ts` (AI tables) | yes | D-344 | M / medium |
| **S61** Generation pipeline | Jobs, post-processing, checks, slot grid, preview and reject, "nothing identifying leaves" | S59, S60 | S62a, S63b | new `modules/themeArt/**`, `routes/admin/ThemeBuild.tsx`, `schema.ts` (jobs) | yes | D-345, D-346 | L / high |
| **S62a** AI tools on v2, picture visibility | MCP/Assistant theme tools on v2; built-in pictures visible; uploads never | S59 | S61 | `mcp/{tools,assistant,resources,prompts}.ts`, `shared/mcp.ts`, `shared/pii.ts`, `assistantChat/{agent,store}.ts`, `docs/THEMING.md`, `docs/guides/*/ai-tools.md` (sole owner, also S61's picture-purpose paragraph), AGENTS.md rule 8 | no | D-347 | M / medium-high |
| **S62b** Generation tools and vision reviewer | Build tools, cards, `themes:generate`, image parts in `ChatMessage`, prompts slice | S61, S62a | none | the same MCP files, `aiConnections/adapters/*` (types only) | no | D-348 | L / medium-high |
| **S63a** Flag pictures | Official-geometry flags with a cloth look, rendered at build time | main (any time) | everything | `scripts/flag-pictures.ts`, `src/client/themes/flags/**` | no | D-349 | S / medium |
| **S63b** Flags in packages | A package may place an app flag | S59, S63a, a person's reading of the flag regulation (D-349) | S61, S62 | `shared/themePackage/slots.ts` (flag ref), renderer hook | no | (D-349) | S / low |
| **S64** Sound test and what it decides | The 3.7 test on the six themes; then build the winner | test material any time; build after all S57 and after S59 | S60–S63 | `shared/themePackage/{sound,limits}.ts` (sound parts), `client/themes/sound*.ts`, each theme's `sound` field (after S57) | only if files win | D-350 | S–M / low |

### 5.2 Waves and the critical path

| Wave | Starts when | Stages (one worktree each) |
|---|---|---|
| 0 | now (after the owner's answer on S54/S55, section 9) | **S56a** (critical), S56f, S60, S63a, S64 material |
| 1 | S56a on main | **S56g first** (small; S56b–d need it on main for their visual gate, their last step), S56b, S56c, S56d, S56e in parallel; S56f if still open |
| 2 | S56b–g on main | S57a–f (six in parallel); S58b drafting may start |
| 3 | all S57 on main, owner has seen the six on the test site | **S58a**, then **S58b** → **Release 1: the switchover** |
| 4 | S58b deployed to the test site | S59; then S61 (with S60), S62a; then S62b; S63b; S64 build (after S59) |

**Critical path:** S56a → slowest of S56b–e (with S56g landed before their gates) → slowest of S57a–f →
S58a → S58b → switchover.

**Release 1** is the switchover: six picture built-ins, purge, no SVG path. One production deploy,
outside school hours, on the owner's word. **Release 2** is format v2, generation, AI pictures, flags
and sounds. Code that reaches production before it is finished ships dark: switches off by default,
with `OffHint` where an admin would look for it.

**Before wave 0.** Production runs `d61466c`; main and the test site also hold S54 (migration 0051) and
S55. Ask the owner whether to deploy them to production first (section 9), so that the switchover carries
only Theming 2 and is easier to roll back.

**Production freeze.** Waves 0 and 1 keep main deployable: the skeletons are hidden from every picker,
refused for writes and left out of the AI tools' key lists (S56g), a theme a school imported under one of
their keys stays in use (D-321), the v2 engine draws nothing for a theme
without `pictures`, and Simple look shows only for picture themes (S56f). The freeze starts when the
**first S57 stage lands** (Explorer changes, and accepted themes become pickable) and ends with S58b.
Production keeps its commit in that window. A production hotfix then needs the owner's word and follows
the OPERATIONS procedure that **S56g writes**: a branch from the production sha, the fix committed there
and cherry-picked to main, no migration on that branch, deployed like any production change (backup
first). Keep the window short: wave 2 starts only when S56b–g are all on main.

### 5.3 Shared files

- **`docs/DECISIONS.md`, `docs/ROADMAP.md`, `docs/REQUIREMENTS.md`, `docs/CONVENTIONS.md`:** every stage appends its own entries; on rebase keep both sides (AGENTS step 7). S56a writes the whole Theming 2 ROADMAP section with all boxes open; each stage ticks only its own boxes.
- **`app.css`:** S56a creates `src/client/styles/themes/{base,frame,placement,surfaces}.css`, imported from `app.css`. Each engine stage writes only its own file. The old `cc-frame` rules stay in `app.css` until S58a deletes them.
- **i18n:** S56g adds all six theme names, descriptions and mascot names to the **main** dictionary (`en.ts`/`tr.ts`: the student page shows them). Theme-engine staff strings (admin preview, review labels, warnings) go into a new area file `src/shared/i18n/areas/theming.ts` (one file with `en` and `tr`, `registerMessages`, plus its line in `areas/keys.ts`), created by S56a; later stages append and keep both sides. Strings on classroom and teacher screens that already load the staff dictionary (Simple look) go into `areas/staff/{en,tr}.ts` (D-182); `tests/scripts/i18n-split.test.ts` decides.
- **`src/server/db/schema.ts`:** S56f, S58a (no schema change, data only), S59, S60 and S61 touch it. Each generates its migration only after its final rebase.
- **Visual baselines:** one PNG pair per theme key (`classroom-<key>-en.png` in `display/` and `phone/`), so theme stages never share a baseline. **S57a also owns** the seven Explorer-driven pairs: `student-page-{en,tr}`, `student-page-simple-{en,tr}`, `speakers-board-{en,tr}` and `classroom-explorer-tr` (both viewports, 14 PNGs). All other baselines change only in S58a (default switch).
- **Examples:** `npm run docs:theme-examples` rewrites every example; an S57 stage commits only `docs/examples/<its key>.theme.json` and discards the rest.
- **Shared library files in later waves:** S59 owns `shared/themePackage/*` except the sound parts of `sound.ts` and `limits.ts`, which S64 owns; `docs/guides/*/ai-tools.md` is owned by S62a alone in Release 2 (S61 hands it its paragraph).

---

## 6. Rules for every stage

**Worktree.** Each stage runs in its own worktree under `.claude/worktrees/`, branched from
`origin/main`. Run `npm ci` there. Never edit the owner's main checkout. Builders and reviewers are
Claude agents only; nothing is delegated to GPT workers, art included (choice 14).

**Read first.** This brief's sections 1–6 and your stage section; `docs/CONVENTIONS.md`,
`docs/EXTENDING.md`, `docs/ARCHITECTURE.md`; the addendum; the code you build on.

**Every stage:**
- Stays inside its scope and hot files. A missing engine feature found in a theme stage goes back to the engine stage's owner as a fix, never into the theme folder.
- Keeps `npm run check` green and `npm run build` passing (with the student budget) at each commit.
- Runs the e2e specs it touches or adds, plus `classroom-overlap`, `classroom-layout` and `word-breaks` when it changes anything on the board.
- Writes requirement ids in test names or comments.
- Uses semantic tokens only (`var(--cc-*)`), never branches on a theme key, keeps status shape-coded, keeps touch targets ≥ `var(--cc-touch)`, and respects reduced motion and the sound switches.
- Puts every picture at `pointer-events: none` with `aria-hidden` (decoration) or a translated `alt` (meaning).
- Updates the docs its change affects and records its decisions under its reserved numbers.

**The visual gate ("match or improve", made concrete).** A stage with a gate passes it only when all of
these hold:
1. **Screens and viewports.** The stage's listed screens at the mockup's viewport (classroom 1536×703 at 1.25 DPR; phone 390×844 at 2 DPR; close-ups at 2×), plus fit checks at 1536×864, 1440×787 and 375×812.
2. **Side-by-side sheets.** `npm run theme:review` (built by S56a) writes each screen and a sheet "mockup | actual" at the same size into a folder given by `CC_REVIEW_DIR`, which must be **outside the repo** (the script refuses a path inside it). The mockup root comes from `CC_MOCKUP_DIR` (default `A`). Sheets are never committed.
3. **Match** means: every element the mockup shows is there, in the same place within about 8 CSS px (boxes, dock, top bar, counter, tabs); the same level behaviour (what is drawn at Calm, Balanced, Full), compared only against a reference **of the same level** (section 4.3.1); edge, border and trim agree on one path at 2×; no picture pixel under text, controls or focus rings (the composite check of S56c); the colours are the theme's tokens. Where 4.3.1 names the Deep Sea substitute, match means layout and level behaviour only.
4. **Improve** is allowed only on the points the mockup tables name (plain band where the free zone is narrow, including the band in `shots2/explorer-pictures-full` and `shots3/explorer-pictures-classroom-full`; the scrim colour; Pop stage's strip strength; second-pass art in place of round-3 art; the dialogs' outline shadow and clip from round 3 instead of the shots2 dialog close-ups; counter pieces, texture and band picture of a `_board-preview.png` drawn only at Full) or where a reviewer writes down why the result is better and the owner agrees. Anything else that differs is a failure, not an improvement.
5. **Negative references** (section 4.3) must not recur on any screen.
6. **Verdict.** A Claude reviewer compares the sheets and writes the verdict into the stage's review notes. The owner's own "matches or improves" box stays open in ROADMAP until the owner has looked.

**Commits.** Message starts with the stage id (`S57c: …`) and ends with
`Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Explicit `git add <paths>`. Never
`--no-verify`, never force-push.

**Data.** Fictional only. Tests and fixtures use `example.org` / `demo.example`. No real school names,
no real class names, no real people.

---

## 7. Stage sections

### S56a Picture theme model (foundation)

**Goal.** One shared model of a picture theme that every later stage only consumes: slots, sizes,
limits, levels, tokens, the `<img>` renderer, the solid markers and a review tool. It registers **no new
key** (S56g does) and changes nothing a teacher sees.

**Scope**
- `src/shared/themePackage/slots.ts`: the slot table of section 4.2 (kind, stored size, byte limit, level). Slot names are final v2 names.
- `src/shared/themePackage/frame.ts`: the frame vocabulary only (types and limits, no drawing): `edge: straight | softWave | deckled | scallop`, `amp`, `ampSmall`, `trim: none | solid | dashed | stitched | dotted | candyStripe`, `trimOn` (BoxKeys), `border`, `shadow` preset, `cornerAccent { boxes (BoxKeys), dialogs (sizes), side, size, dx, dy }`. Keep v1's names in `engine.ts` until S58a deletes them; v2's live in `frame.ts`.
- **Interim rule (until S58a).** `ThemeDefinition` gains `level`, `pictures` (slot → URL map) and **`outline`** (the v2 frame; the v1 `frame` field keeps its name and meaning until S58a deletes it). A definition **without `pictures`** (animals, classroom, v1 Explorer, every package) is a v1 theme: the v2 engine draws nothing for it (no outline, no dock change, counters stay segments), `FrameOverlay` keeps working, and `useDecoLevel()` reports `calm` only for gating new slots. So wave 0 and wave 1 change no screen a teacher sees.
- Tokens (`tokens.ts`, `css.ts`): `band` (top bar fill) and **`celebration-scrim`** (a dark shade of `bg`: a fixed OKLCH formula, for example `bg` at lightness 0.22 keeping its hue and at most 0.04 chroma, shown at 0.55 opacity) are **derived-only tokens**: computed in `derivedColors` for every built-in and package, a built-in may override them in its `tokens.ts`, they are not in `PACKAGE_COLOR_TOKENS` (so no package or example becomes invalid), and both are contrast-checked as derived values (`band` against `text` and `text-muted`). `overlay` stays for dialog backdrops (it is the grey the addendum rejects for celebrations); `scene-scrim` stays the panel behind headings. Shape tokens `radiusButton`, `radiusStudent`. Shadow presets: use the existing `soft`, `cushion`, `floating` (and the rest); add only what a theme's notes need.
- **Picture URLs in CSS:** the trusted emitter `pictureVars` of section 4.4 (allow-list regex, own test); `safeValue` unchanged.
- Contrast (`contrast.ts`): the **accent-versus-danger and accent-versus-warning hue check** in OKLCH. Measured gaps (accent vs danger): Explorer #305F4D 138° (danger #b3261e), Deep Sea #14647B 151°, Football 117°, Arena 104°, Pop stage 89° (danger #A13649 at 13.5°), **Strawberry Milk 23°** (accent #c2185b at 5.6°, danger #b3261e at 28.7°; the strong pair #9c1249 / #8c1d17 is also 23°). Set a threshold that the five pass with margin (about 60° is the suggestion). Strawberry Milk cannot pass by a darker danger: darkening keeps the hue. The real options, decided here before S57f starts: (a) move danger toward brick at about 35–40° and move the accent toward magenta at about 350–355° so the gap reaches the threshold while the accent stays raspberry (re-check danger against warning #8a5100 at 65°, and every contrast pair); (b) change the teacher's raspberry accent further (risks "recognisable to the teacher"); (c) a recorded exception resting on icon and word, which contradicts addendum 4.6 and needs the owner's word (section 9). Prefer (a); show the owner the candidates in the S56a notes. Record the number and the outcome in D-322.
- Renderer (`index.tsx`, `Scene.tsx`): `Mascot`, `ThemeIllustration`, `ThemeBackdrop` (pattern tile) and the scene layer draw `<img>` / CSS backgrounds from `pictures` when present, with explicit `width`/`height` and `decoding="async"`. Illustration slots are sized by the app.
- `useDecoLevel()`: `min(theme.level, display.simpleLook ? 'calm' : theme.level)`, plus a new `DecoLevelScope` context (beside `ThemeScope`, which stays a context) for previews and the review tool. Every slot gates itself in its component; no blanket CSS hide. Calm keeps meaningful empty states as plain text. `lib/display.ts`: `simpleLook` in `DisplayState` and `data-deco` set in `apply()` (S56f fills the value).
- **Solid markers:** one exported selector constant and the `data-cc-solid` attribute on every component that carries text or controls on a classroom, student-page or hall-board screen (class name, quote, clock, buttons, tabs, module cards, students header, student cards, dock; the student page's greeting, avatar, tabs, cards and buttons; the hall board's headings and totals). One attribute line per component, no behaviour; S56b–d and S56c only consume them.
- `acceptance.ts` model: per theme folder, level, edge, trim, corner boxes, counter pieces, expected slots and the other definition fields of section 4.1; a `skeleton: true` flag. `e2e/theme-builtins.spec.ts` and `tests/client/theme-builtins.test.tsx` read it (S56g adds the folders).
- i18n: create `src/shared/i18n/areas/theming.ts` (+ its line in `areas/keys.ts`) for engine and review strings.
- CSS files `src/client/styles/themes/{base,frame,placement,surfaces}.css`, imported from `app.css`.
- **Review tool:** `playwright.review.config.ts`, `e2e/review/*.spec.ts` (excluded from the main config by a `testIgnore` in `playwright.config.ts`, so CI never collects them), `npm run theme:review` (like `usability:screens`), the screen list of section 4.3.1, the counter set to each mockup's value. **Review fixtures:** under a test-only flag the review spec may patch a definition (outline, level, pictures pointing at `/__review-art/…`, which `page.route` serves from `CC_MOCKUP_DIR`), so S56b–d can gate on Explorer and Deep Sea values before any art is committed. **Test-only signal:** the server adds a `testHooks: true` field to an existing boot response only under `NODE_ENV=test` (tested absent otherwise); the client honours a forced board level and review patches only when it is present. No `localStorage` switch, no window global.
- OPERATIONS is not touched (S56g writes the hotfix procedure).

**Out of scope.** New keys and skeletons (S56g), drawing frames, placement, surfaces, art, Simple look's server side, deleting anything.

**Steps**
1. Copy this brief in. Write the ROADMAP section (all boxes open) and THM-7 (decoration levels and Simple look) in REQUIREMENTS.
2. Slot table, frame vocabulary, tokens, hue check (with the six palettes as fixtures), the Strawberry Milk outcome.
3. `ThemeDefinition`, interim rule, renderer branches, `pictureVars`, `useDecoLevel`, `DecoLevelScope`.
4. Solid markers, area file, CSS files, `acceptance.ts` model, the review tool and its config exclusion.
5. `npm run check`, `npm run build`, no baseline change (check with `npm run test:visual`).

**Tests**
- `tests/client/theme-slots.test.ts`: every slot has kind, size, limit, level; limits match section 4.2.
- `tests/client/theme-contrast.test.ts`: hue gap fixtures for all six palettes (Strawberry Milk with the chosen pair); derived `band` and `celebration-scrim` pairs for every built-in and every example package (THM-1, THM-4).
- `tests/client/theme-picture-vars.test.ts`: only allow-listed URLs are emitted; a package value with `url(` is still refused.
- `tests/client/deco-level.test.tsx`: each slot component gates per level; Simple look forces Calm; a v1 definition draws as today; meaningful empty state stays as text (THM-7).
- `tests/server/test-hooks.test.ts`: `testHooks` absent unless `NODE_ENV=test`.
- `tests/client/lint-rules.test.ts` (no theme-key literal outside `src/client/themes/`, the same token set everywhere), `tests/scripts/i18n-split.test.ts`, `theme-examples` drift (unchanged), `visual` (unchanged).

**Visual gate.** None. Smoke test of the review tool: a sheet of a fixture Deep Sea Calm board against `A/shots4/deepsea-level-calm.png`.

**Docs and ROADMAP.** ROADMAP section "Theming 2" with every stage's boxes (S56a–S64 including S56g); REQUIREMENTS THM-7; CONVENTIONS "Classroom board" gets the level rule and the `data-cc-solid` rule (a new component with text or controls on a classroom, student-page or hall-board screen carries it); THEMING.md is not rewritten yet (S58b).

**Decisions**
- **D-320** Picture theme model and slot table (sizes, limits, kinds, per-slot encoding note; empty slot is plain, never another theme's art; built-ins code-defined with v2 slot names; `outline` beside the v1 `frame` until S58a; the interim rule; picture URLs only through the trusted emitter; the solid marker).
- **D-322** Derived-only tokens `band` and `celebration-scrim` (formula), `radiusButton`, `radiusStudent`, shadow presets, and the accent hue rule with its number and the Strawberry Milk outcome.
- **D-323** Decoration levels, per-slot gating, `useDecoLevel`, `DecoLevelScope`, the test-only level override.

**Deploy.** Test site after review; nothing visible changes. Production may take it (main stays deployable, section 5.2).

**Done (S56a, 2026-12-03, waiting for review).** Built as scoped, with these choices: the hue threshold is **50°** and Strawberry Milk's pair is candidate D (accent #b52488 / #911c6d, danger #ab3516 / #892407; the candidates and the reasons are in D-322, the sheet in the S56a review folder). Both are **builder proposals pending the owner** (open ROADMAP box): D's accent at 344° lies outside this brief's 350–355° and clears the rule by 0.9°, candidate A (350°, gap 52°) is the one inside the range; the derived-only pairs are tested for every built-in and example but not yet enforced by the package validator (with the hue rule at S58a); `e2e/theme-builtins.spec.ts` reads every `acceptance.ts` and checks each picture theme's pattern and scene on the board (skipped until the first S57 folder; skeletons are refused for writes and checked in Vitest); the review tool shoots the board, close-up, End lesson, empty state and picker screens, and lists the celebration and free rectangle (S56c), the student phone (S56d: it needs the test-only signal on the student page's boot response) and the hall board (owner sign-off in S57) with the stage that brings them. Review fixes (S56a review): the review server seeds the demo history at the mockups' clock and starts each lesson with the whole class present (routine, labels and attendance as in the mockups, the clock as in the round 4 shots; star totals and counts and the quote cannot be reproduced, and a mockup from another round shows another clock: each sheet names these as known differences), the screen list holds every 4.3.1 row (tested), the solid markers cover the student page (Full and Simple), End lesson, the summary, the empty state, the lock screen, Start lesson, the surface of every dialog, the top bar's Display popover, the board's layout editor, and toasts, and are checked by `e2e/solid-markers.spec.ts` (which opens Start lesson on the screen, the student card, the timer keypad, the popover and the layout editor) and in the source, `.cc-btn` and `.cc-student-card` read `--cc-radius-button` and `--cc-radius-student`, a labelled mascot follows the level, and warming the mascot follows the level. **Files outside the hot-file list above** that S56a touched (one or a few lines each): `client/themes/registry.ts` (S56g's hot file: `themeOf` and `allThemeDefinitions` already wrap `withReviewPatch`), `client/themes/reviewState.ts`, `client/lib/testHooks.ts`, `client/lib/session.ts`, `shared/contracts/auth.ts` and `server/modules/auth/routes.ts` (the test-only signal), `shared/themePackage/art.ts`, `client/ui/{Tabs,Dialog,Feedback,PinPad}.tsx`, `client/student/NavLink.tsx` and the student page's screens, `client/routes/{Classroom,Lock}.tsx`, `client/modules/lessons/{StartLesson,EndLesson,OverdueNote}.tsx`, `client/modules/goals/EvidenceAdder.tsx`, `client/help/GuideView.tsx` (the marker lines), and `styles/app.css` (the radius lines). **Merge note for S56b and S56d:** three of these are their hot files: `ui/Dialog.tsx` (S56b: `data-cc-solid` on the react-aria `Dialog` element, the dialog surface, instead of the title), `ui/Feedback.tsx` (S56d: three marker attributes) and `routes/Lock.tsx` (S56d: three marker attributes). Keep these attributes when rebasing; `tests/client/solid-markers.test.ts` fails on a dialog surface without it.

---

### S56g Keys and skeletons

**Goal.** The six keys exist on main early, so the theme stages never fight over shared lists, while
production stays deployable.

**Scope**
- `THEME_KEYS = ['explorer', 'animals', 'classroom', 'deepsea', 'football', 'arena', 'popstage', 'strawberry-milk']`; registry entries; five **skeleton** folders: `index.ts`, `tokens.ts` (a **full, validated** palette derived from the art folder's `tokens.json`: border, border-strong, focus, accent-soft, `level-*` and the rest; every WCAG pair passing; the hue rule at the S56a outcome), `acceptance.ts` with `skeleton: true`, level Calm, no pictures, no `art.tsx`.
- **Hidden while skeleton:** a shared `SKELETON_KEYS` list in `shared/themes.ts` (one key per line; each S57 stage deletes its own line). Skeleton keys are left out of `pickerThemes()`, the admin and teacher pickers, `assertThemeUsable` (writes refused), the package `base` and `mascotFrom` enums offered to the AI tools (`theme_schema` `builtInThemes`) and the Assistant's text. Reads of a skeleton key fall back like any unknown key, unless a package is stored under it (next point).
- **A finished built-in wins** (amended by the S56g review, D-321), for reads and writes: a stored package whose key a finished built-in has is ignored by the client and server; enable, disable and replace are refused with a translated reason, and delete moves no class. **While the key is in `SKELETON_KEYS`, a package already stored under it (`strawberry-milk` on live sites) stays an ordinary imported theme** in every way: served, offered, counted, managed, and usable for class writes and the rollover. A new package under any built-in key is refused. One shared rule, `builtinWins`; the client draws a skeleton only under `drawnKey`.
- `tests/client/themes.test.tsx` updated for picture and skeleton themes: files required per kind (`art.tsx` only for v1 themes, `pictures.ts` for picture themes), illustrations and poses checked by slots for picture themes, every WCAG pair for all.
- `npm run docs:theming` and `npm run docs:theme-examples`: commit the regenerated schema, generated THEMING.md tables and the five skeleton examples (they become AI resources on the test site; mark them "skeleton" in their description). `client/themes/custom.tsx` `packageFromDefinition` exports a definition with `outline` and no v1 `frame` (needed by every S57 example).
- The six e2e loops over `THEME_KEYS` (`avatar-sheets`, `catalog`, `classroom-overlap`, `theme-builtins`, `usability-screens`, `visual`): skeletons included where the loop checks layout, skipped where it checks looks. Visual: add the skeleton boards' pairs (replaced by S57); look at each.
- OPERATIONS: the **production hotfix procedure** for the freeze (section 5.2).

**Out of scope.** Pictures, frames, the default, deleting anything.

**Tests.** `tests/client/themes.test.tsx`, `tests/server/themes.test.ts` (a skeleton key without a package is refused for a class write and absent from pickers and `theme_schema`), `theme-key-skeleton` and `theme-key-finished` in `tests/server` and `tests/client` (a stored `strawberry-milk` package stays in use while the key is a skeleton, rollover included; it is ignored, and changes to it leave classes alone, once the built-in is finished), `theme-examples` and `theming` drift, `mcp-themes`, `lint-rules`, `i18n-split`, the six e2e loops, `visual`.

**Visual gate.** None (skeletons). Look at each new baseline.

**Docs and ROADMAP.** OPERATIONS hotfix procedure; EXTENDING "Add a theme" notes the skeleton step; tick S56g boxes.

**Decisions**
- **D-321** The six built-in keys (`explorer` and `strawberry-milk` reused), registered early as hidden skeletons with full palettes; a finished built-in wins over a stored package of the same key for reads and writes until the purge, and while the key is a skeleton the stored package stays in use; the production freeze starts with the first S57 merge, and the hotfix procedure.

**Deploy.** Test site after review; production may take it (skeletons hidden, an imported `strawberry-milk` unchanged). Do not delete that package (OPERATIONS).

---

### S56b Frame engine

**Goal.** One outline path per big box and per dialog gives clip, border, shadow and trim; the corner
accent is the only frame picture.

**Scope**
- Port `outline.ts` to `src/domain/themeOutline.ts`: `outlinePath`, `profile`, `maxAmp`, `cornerPoint`, `DASH`. Keep L constant across insets so all strokes agree.
- Presets `straight`, `softWave`, `deckled`, and **`scallop`**: lobe crowns (height 0) at both ends so the edge meets the corner arcs; `n = max(2, round(L/19))`; one arc segment per lobe; no end fade; cusps at amplitude.
- Amplitude: top edge 3–5 px (`maxAmp(radius) = min(5, radius/2)`); sides and bottom straight; `ampSmall` (2 px or 0) below a box-height threshold.
- Trims: `none`, `solid`, `dashed`, `stitched`, `dotted`, **`candyStripe`** (SVG `<pattern>`, `userSpaceOnUse`, `rotate(45)`, ~10 px repeat, accent and surface, id from `useId`). Weight 1.5–2.5 px, opacity limit from D-324, offset 5–6 px. Trim hides when the box has `:focus-visible` inside.
- **Layering:** the clip goes on a background layer behind the content; the shadow on a sibling layer following the same path; nothing clips focus rings, menus, tooltips or the timer's digits; the box never becomes the containing block for `position: fixed` children.
- **The box owns the surface.** In a framed box the outline layer draws surface, border and shadow; `Board.tsx` sets `data-cc-framed` on the box, and one rule in `frame.css` makes the module's own root card (`.cc-card`, and `.cc-counter-panel > .cc-card`) transparent there: no background, border or shadow, but the same padding. The box content gets a top padding of at least the edge amplitude so nothing sits in the wave. List the affected module cards in a test from `BOX_CATALOGUE` (every row box: `routine`, `core.timer`, `counters`, `focus`, `lessonGoal`, `classPoints`, `classPointsBoard`, `assistant`, `attendance`, `secret`, `groups`, `homework`, `achievements` when placed in a row); only v2 (picture) themes set the attribute.
- **Corner accent:** `{ boxes, dialogs, side, size, dx, dy }`; `boxes` are BoxKeys (`routine`, `core.timer`, `counters`, …), `dialogs` the dialog sizes (`normal`, `wide`); half tucked behind the corner; mirrored for the left side; none for a box in the dock or hidden.
- **Dialogs** use the same outline (clip, border and the rounded outline shadow of round 3) and may carry the corner accent.
- **Dock** (`Dock.tsx`, `DockView.tsx`): floating and centred at Balanced and Full; full width at Calm (the mockups), and for every v1 theme. Student cards, top bar and dock get no frame.
- Forced colours: no clip, no accent, system border. Print: plain rectangles.
- `dev/Catalog.tsx` frame samples for every preset.

**Out of scope.** Per-theme values (S57), placement, the deletion of the v1 frame system (S58a).

**Inputs.** SPIKE `pictures/outline.ts`, `OutlineFrame.tsx`, the `Frame.tsx` diff; section 4.4.

**Steps.** Pure geometry with unit tests → frame hook on box and dialog → layers and CSS → dock → catalog → e2e.

**Tests**
- `tests/domain/theme-outline.test.ts`: path closed; amplitude clamped; teeth and lobes at the same positions at every inset; ends meet the arcs; scallop lobe count and crowns at both ends; deterministic output.
- `tests/client/theme-frame.test.tsx`: presets and trim allow-list; candyStripe ids unique per frame; every row box's root card is transparent in a framed box and unchanged for a v1 theme.
- `e2e/theme-frames.spec.ts`: Tab through a framed box, the focus ring is fully visible (pixel check); a popover inside a box opens where it should; a dialog is clipped; the wavy top edge is visible over each framed module card (pixel check); forced-colours run; axe on the board and a dialog.
- `classroom-overlap`, `classroom-layout`.

**Visual gate** (after S56g is on main; review fixtures of S56a with the Explorer, Deep Sea and Strawberry Milk frame values):
- `A/shots3/{explorer-pictures,deepsea}-stage-closeup.png` at 2×: match.
- `A/shots2/*-closeup-{stage,timer}-{straight,softWave,deckled}.png`: match. `-dialog-` close-ups: edge shape and layout only; the dialog's shadow and clip follow round 3 (named improvement).
- Scallop, candyStripe and star: match or improve `A/strawberry/_card-options.png`.

**Docs and ROADMAP.** CONVENTIONS "Classroom board": frames are engine-drawn, the only frame picture is the corner accent, student cards plain. Tick the S56b boxes.

**Decisions**
- **D-324** Engine-drawn outline frames: presets (incl. `scallop`), trims (incl. `candyStripe`), corner accent geometry and the numeric limits (amplitude 3–5 px top, under 3 px not allowed except `ampSmall`; trim weight and opacity). Supersedes the frame parts of D-166.
- **D-325** Frame layering: clip on a background layer, shadow on a sibling layer, the box owns the surface and inner module cards go transparent in a framed box, trim hidden on focus, dialogs clipped.

**Deploy.** Test site after review; production may take it (inert for v1 themes, section 5.2).

---

### S56c Placement engine

**Goal.** Nothing decorative ever sits under text or controls, measured at run time (THM-8).

**Scope**
- Consumes the `data-cc-solid` markers and selector constant that S56a added (a missing marker goes back to S56a's owner as a one-line fix, or S56c adds that exact line with a merge note).
- Pure functions in `src/domain/themePlacement.ts`: `bandGap` (interval merge of solid border boxes, widest gap, ≥ 240 px, fades ≥ 48 px), `findFreeSpot` (8 px grid, summed-area table, mascot 260 → 140 px, stacked or side by side; picks the **largest** free rectangle that fits, centre distance only as a tie-break), `burstSpots` (seeded).
- `TopBand.tsx` in `ClassroomTopBar.tsx`: band picture only in the free zone at Full; bar fill from the `band` token.
- Celebrations (`Celebration.tsx`): mascot and banner in the largest free rectangle; otherwise the **moment**: ≤ 1.5 s, whole-screen scrim from the `celebration-scrim` token, mascot and banner centred. Sprites only on free spots. Reduced motion: a still picture, no scrim animation. `CelebrationPreview` behaves the same. **Every screen that mounts the layer follows the same rule:** the classroom board, the **student page** (`StudentApp.tsx`; celebrations fire when the page opens, so on a 390×844 phone the moment is the normal case) and the **hall board** (`BoardApp.tsx`). S56c changes `Celebration.tsx` only; the existing mounts stay (if one must change, S56c owns that line and leaves a merge note for S56d).
- Ambient (`Ambient.tsx`): CSS sprites at Full and full motion only, CSS reduced-motion guard, paused while hidden, dimmed during a celebration.
- Print and forced colours: no band, no ambient, no burst.
- Throttled ResizeObservers. Remove `window.__ccCelebrate`; an e2e helper triggers a celebration.

**Out of scope.** Frames, counters, the student page strip.

**Inputs.** SPIKE `Celebration.tsx`, `Ambient.tsx`, `PictureBand`; section 4.4.

**Tests**
- `tests/domain/theme-placement.test.ts`: `bandGap` and `findFreeSpot` fixtures, including a full board (always the moment), a collapsed students box (placed side by side), and a board whose **largest** free rectangle is off-centre while a smaller one is central (the largest wins) (THM-8).
- `e2e/theme-placement.spec.ts`: no band below a 240 px gap; no celebration rect overlaps any `data-cc-solid` rect, on the board, on the student page at 390×844 (moment or free rectangle, scrim, reduced motion) and on the hall board; the moment ends within 1.5 s; reduced motion shows no animation; a **composite check**: with pictures on and pictures off, the pixels inside every **text and control box** (labels, headings, names, numbers, buttons, inputs, tabs) and every focus ring are the same. The engine's own surfaces (texture, trim, edge, counter pieces) are excluded from it; they are covered by S56d's contrast test of muted text on the blended texture.
- `findFreeSpot` timing logged on the 1536 board (the classroom PC check stays a device box).
- `classroom-overlap`, `super-speakers`, `student-page`.

**Visual gate** (1536×703@1.25, after S56g is on main, review fixtures with Deep Sea and Explorer values)
- Moment: `A/shots4/deepsea-celebration.png`, `A/shots4/explorer-pictures-celebration.png`. Match the layout; improve the scrim (theme shade, not grey).
- Free rectangle: `A/shots4/arena-celebration-students-hidden.png`: side by side, nothing covered.
- Band: plain at 1536 for every theme; soft-faded at 1920×1080 where the free zone allows.
- Phone: the moment on the Deep Sea phone layout; nothing over the greeting, avatar or buttons outside the moment. (Decided in S56c, D-326: the centred moment itself may cover dimmed buttons for its 1.4 s; taps pass through.)
- Negatives: `A/shots3/football-celebration.png`, `A/shots3/explorer-pictures-student-phone.png`, the band in `A/shots3/explorer-pictures-classroom-full.png`.

**Docs and ROADMAP.** CONVENTIONS "Celebrations": the placement rule on every screen that celebrates. REQUIREMENTS THM-8. Tick S56c boxes.

**Decisions**
- **D-326** Placement engine: measured solid regions, band rule (240 px, 48 px fades), the largest free rectangle at ≥ 140 px or the ≤ 1.5 s moment with the theme's `celebration-scrim`, reduced-motion still; the same rule on the board, the student page and the hall board; the composite check compares text and control boxes.
- **D-327** Picture ambient: CSS sprites, Full and full motion only, paused when hidden, dimmed in celebrations.

**Deploy.** Test site after review; production may take it (inert for v1 themes).

**Done (S56c, 2026-12-25, waiting for review).** Built as scoped (D-326, D-327); no picture is committed and themes without `pictures` draw as before. Choices beyond the scope text:
- The band measures what the bar holds (texts, controls, icons), not its solid blocks, which grow into the free space.
- The students box's marker moved from the whole box to its heading line and cards; otherwise hidden students would leave no free place.
- `ThemeDefinition` gains the optional `ambientPaths` (`drift` or `rise` per ambient sprite) for S57.
- No mount of `CelebrationLayer` changed.
- The band needs a gap of 340 px (330 until S57), fades and clear space included, not 240 px: at 240 px the bar would not stay plain at 1536 px. So at 1920×1080 the band shows with about half of the quotes of the day (3-A English; a longer subject less often, a three-letter one also now and then at 1536 px). S57 should judge the band with a quote that leaves the gap, and draw its art so that the right 316 px stand alone.
- Celebrations that come fast wait for their turn in the same layer: at most three, for at most 10 s, and only while the class, lesson, screen and account stay the same; the words always fit the screen (review fixes, D-326).
- On the student page the composite check leaves out headings that stand on the page itself (their ground is the faint pattern, S56a).
- Open: the timing of `findFreeSpot` on the classroom PC (a device box).

---

### S56d Picture surfaces

**Goal.** The parts that carry most of the "look changed" effect: counter pieces, surface texture,
the student page strip and mascot, illustration slots, the hall board backdrop.

**Scope**
- Counter pieces at Full in `CounterBar` and `CounterPanel`: filled and empty differ in **shape**; 28–36 px; Balanced and Calm keep the square segments (as the mockups show); forced colours fall back to segments.
- Surface texture at Full on cards and student cards (texture under the surface colour at the measured mix), with a contrast test of muted text on the blended texture.
- Student page: lazy `StudentStrip` above the greeting (Balanced), the idle mascot in its own slot at Full; strip strength per theme (`stripStrength`); never behind text; `aria-hidden`.
- Illustration slots sized by the app in `Feedback.tsx` (empty state), `Lock.tsx`, Start and End lesson.
- Hall board (`BoardApp.tsx`, the backdrop lines) and scorer: backdrop from the board theme's scene at its level.
- **Student picture budget, measured at run time:** `e2e/student-pictures.spec.ts` logs the image requests of the student home at 390×844 for each picture theme (fixtures until S57, then the six) at Balanced and Full: theme pictures ≤ 200 KB, exactly the slots the level draws (so never the desktop scene); celebration pictures load only when a celebration fires and are not counted (they are checked to be absent from the first load). `scripts/student-budget.ts` keeps the static part: `StudentApp` imports no registry art statically, and nothing preloads a picture or names one in a stylesheet, so none is render-blocking.
- `@media print` hides scene, band, texture, ambient, strip, accent and counters' pictures.

**Out of scope.** Frames, placement, per-theme art.

**Tests**
- `tests/client/theme-surfaces.test.tsx`: level gating for counters, texture, strip and idle mascot (THM-7); muted text on the blended texture passes its contrast pair.
- `tests/scripts/student-budget.test.ts`: the static import check; `e2e/student-pictures.spec.ts` as above.
- e2e: print of the board and of a report under a picture fixture theme; axe on the student page; 200 % text in EN and TR on the phone; forced-colours counters.

**Visual gate** (after S56g is on main, review fixtures)
- Levels: `A/shots4/deepsea-level-{calm,balanced,full}.png` and `A/shots2/explorer-pictures-{calm,balanced,full}.png` (counters square at Balanced, pieces at Full; full-width dock at Calm; the shots2 counter at 0 of 10 and its band behind "Teacher area" not copied).
- Phone at 390×844@2: `A/shots4/deepsea-student-phone-{balanced,full}.png` (match); `A/shots4/popstage-student-phone-*.png` (improve: stronger strip); negative `A/shots3/explorer-pictures-student-phone.png`.

**Docs and ROADMAP.** CONVENTIONS "Student page" (picture budget), "Print". Tick S56d boxes.

**Decisions**
- **D-328** Picture surfaces: counter pieces by shape at Full, texture, student strip and idle mascot, app-sized illustration slots, print and forced-colours rules, the student home picture budget (measured in e2e; celebration pictures lazy and outside it).

**Deploy.** Test site after review; production may take it (inert for v1 themes).

**Done (S56d, 2026-12-25, waiting for review).** Built as scoped; details in D-328. Beside the scope: the review signal on the student page, hall board and scorer (the review tool now shoots the phone rows), `stripPosition` next to `stripStrength`, and `e2e/theme-surfaces.spec.ts` with a generated picture theme (`e2e/pictureFixture.ts`), so no test needs the art folder.
- **For S56b:** a framed box owns the surface, so its layer has to read `var(--cc-surface-fill, var(--cc-surface))` as `.cc-card` does, or the texture is lost inside frames. The corner accent needs its own print and forced-colours rule.
- **For S56c:** the band and the picture ambient need their own print and forced-colours rule (`@media print` hides scene, pattern, texture, strip and counter pictures here).
- **For S57f (the rainbow and the sun of Strawberry Milk):** at the default strip position a phone shows neither. At strength 1 and position 35 (in the `strawberry-milk` fixture, `e2e/review/fixtures.ts`) both show, but faintly: they stand in the outer tenth of the scene, where the strip fades out. A strip of its own with the two nearer the middle would show them clearly.
- **For S57c to S57e:** at the default values Football's and Pop stage's strips are strong; Arena's is mostly plain blue with the track along the bottom edge.
- **For S57a to S57f (the counter pieces' contrast, review 2026-12-25):** no theme needs a darker outline in its art; the engine's thin line (D-328) is enough for all six. Measured on the source art with `scripts/pieceContrast.ts`: the share of the piece's outline with 3:1 on the textured card, at 28 / 32 / 36 px, and the middle contrast at 28 px. The rule is 90 % with the line. Should a design round change `border-strong`, `surface` or the texture, `tests/scripts/theme-counter.test.ts` says whether the pieces still pass.

  | Theme | Piece | Art alone | With the engine's line |
  |---|---|---|---|
  | Explorer | empty | 0 / 3 / 48 %, 2.45:1 | 100 / 100 / 100 %, 5.01:1 |
  | | filled | 100 / 100 / 100 %, 6.11:1 | 100 / 100 / 100 %, 6.51:1 |
  | Deep Sea | empty | 0 / 18 / 69 %, 2.50:1 | 100 / 100 / 100 %, 3.99:1 |
  | | filled | 43 / 80 / 100 %, 2.95:1 | 100 / 100 / 100 %, 5.24:1 |
  | Football | empty | 100 / 100 / 100 %, 9.27:1 | 100 / 100 / 100 %, 9.29:1 |
  | | filled | 100 / 100 / 100 %, 9.37:1 | 100 / 100 / 100 %, 8.87:1 |
  | Arena | empty | 100 / 100 / 100 %, 4.59:1 | 100 / 100 / 100 %, 7.36:1 |
  | | filled | 100 / 100 / 100 %, 8.76:1 | 100 / 100 / 100 %, 10.54:1 |
  | Pop stage | empty | 100 / 100 / 100 %, 6.42:1 | 100 / 100 / 100 %, 7.38:1 |
  | | filled | 100 / 100 / 100 %, 9.28:1 | 100 / 100 / 100 %, 9.43:1 |
  | Strawberry Milk | empty | 0 / 6 / 4 %, 2.20:1 | 95 / 100 / 100 %, 4.18:1 |
  | | filled | 65 / 76 / 70 %, 3.32:1 | 100 / 100 / 100 %, 4.71:1 |

---

### S56e Art pipeline and precache

**Goal.** Art folders become committed slot WebP files that pass the limits, are never inlined into JS,
and are precached sensibly.

**Scope**
- `scripts/theme-pictures.ts` (in the style of `scripts/mascot-pictures.ts`): `node scripts/theme-pictures.ts --theme <key> --from <art folder> [--strip bottom]` reads the slot sources (section 4.1), resizes to the stored sizes (section 4.2), encodes WebP per slot (lossy at a quality set per slot; tiles and textures start at q95–100 and are checked by eye, section 4.2), shares one crop box across the five poses, writes `src/client/themes/<key>/pictures/<slot>.webp`, and refuses `_*`, `frame-edge*`, `frame-corner*`, `header-strip*`, `edge-mask*`, `inset-trim*`.
- `tests/scripts/theme-pictures.test.ts`: every committed picture's size and bytes against the slot table; critical set ≤ 900 KB; whole theme ≤ 4 MB.
- `vite.config.ts`: theme pictures are never base64-inlined (`assetsInlineLimit` returns false for them); a test checks the built bundle holds no theme `data:` URI.
- `scripts/appWorker.ts`: precache each built-in's critical set (scene, pattern, corner, idle mascot) if the six together stay ≤ about 1.5 MB; otherwise only the mascots, and the class theme's critical set is warmed when a class opens. Replace `MASCOT_DIR`.
- `tests/scripts/docker.test.ts` still passes (pictures go through Vite).

**Tests.** The two script tests above; `tests/server/app-worker.test.ts`; `npm run build`.

**Visual gate.** None. A by-eye check of every tile and texture at 1:1 against its source, written into the stage notes.

**Docs and ROADMAP.** EXTENDING "Add a theme" gets the pipeline command. ASSETS.md gets the pipeline note (rows per theme come with S57). Tick S56e boxes.

**Decisions**
- **D-329** Art pipeline, per-slot encoding (the chosen quality per slot, with the measurements) and byte limits, no inlining, precache policy.

**Deploy.** Test site after review; production may take it (no visible change).

**Done (S56e, 2026-12-25, waiting for review).** Built as scoped; no picture is committed (each S57 stage commits its own). Extra files: `scripts/themePictureFiles.ts` (slot file names, shared by the pipeline, Vite and the worker build) and the script `gen:theme-pictures`. Sizes and qualities per slot are in D-329.
- **Proof on the real art.** The pipeline ran on all six themes into a temporary folder: 23 pictures each, 472 to 678 KB per theme, every limit met. All six sets were then put into the source tree for one local build and removed again: the picture test passed, the worker's list grew from 348 to 371 files (exactly the critical sets; Explorer's idle pose is the already precached Compy file), no WebP data URI was built, and a planted 285 KB texture failed the test.
- **By-eye check, every tile and texture at 1:1 beside its source, and again shifted by half a tile so its seam is in the middle** (textures also with contrast raised 8 times):

  | Theme | `pattern` | `texture` |
  |---|---|---|
  | Explorer | q100: contour lines, dashes and trees as in the source; no new seam (some contour lines already meet imperfectly at the source's own edge) | q100: grain and dark fibres kept; a tint shift under 1 of 255, seen only with raised contrast |
  | Deep Sea | exact | exact (q100 broke the wave lines) |
  | Football | exact; the ball across the edge joins | exact |
  | Arena | exact; the streak across the edge joins | four colours: shading even, no seam, but more dark flecks than the source (see below; q100 showed faint patches at 1:1) |
  | Pop stage | exact | exact |
  | Strawberry Milk | q100: hearts and dots as in the source, the paper slightly less even; no seam | four colours: mottling and grain kept, the flecks a little fainter, no seam (q100 showed patches with raised contrast) |

  Also compared at 1:1: parts of the Strawberry Milk, Deep Sea and Pop stage scenes (q90 against the source and q95: no difference seen) and Pamuk's thinking and sleepy poses (fur grain, thought bubbles and eyelids kept). The other pictures were looked at on reduced contact sheets only.
- **For S57d: look at Arena's texture on the real board.** Its four-colour version has about twice the dark flecks of the source: 2,394 pixels against 1,212 (luminance under 249 of 255), clustered in the source's darker areas, because the dithering draws those areas with the darkest of its four colours. If they show on the cards, drop `fourColourTexture` for Arena (q100, faint patches) or have the source made lighter.
- **For S56d and S57f: the bottom strip crop changes nothing.** The scene (3072×1406) and the strip (960×440) have the same shape, so every `--strip` value gives the whole scene to within 2 px. The rainbow and the sun are in the strip file, but they sit at 22 to 42 % of its height: S56d's display position (the spike showed a 100 px high box at 70 %) decides whether a phone shows them.
- **For S57a:** use the pipeline's file names (`mascot.idle.webp` …), not `compy-*.webp`, in `explorer/pictures/` (the test refuses other names), and change Explorer's `mascot` line in `THEME_ART` when Compy's files move.

---

### S56f Simple look (Display switch)

**Goal.** A classroom Display switch that tones any theme down to Calm (THM-7).

**Scope**
- `classes.simple_look` (boolean, default false, an added column, no rebuild). Migration at the final rebase.
- `DISPLAY_KEYS`, `ClassDisplay` / `setClassDisplay` (audit `class.display`), the admin create and update class contracts.
- The classroom passes it on: `routes/Classroom.tsx` adds `simpleLook` to its `setDisplay` call (and resets it on leave). `lib/display.ts` gets the `simpleLook` field and `data-deco` from S56a (if S56f lands first, it adds them there and S56a keeps one copy on rebase).
- Student page `display`: "the quietest class decides" (`links/page.ts`, `links/studentPageSettings.ts`, `contracts/goals.ts`).
- Year rollover copies `simpleLook` to the next year's class like `theme`, sounds and motion (`maintenance/rollover.ts`).
- `routes/teacher/ClassDisplay.tsx` next to the motion and sound switches; admin class editor. **Until S58a the switch is shown only when the class theme is a picture theme** (it does nothing for a v1 theme), so production can take this stage unchanged.
- `list_my_classes` output (a boolean, no pii mark).
- Strings in the staff dictionary `areas/staff/{en,tr}.ts` (the Display page already loads it).

**Tests**
- `tests/server/school.test.ts` (or a new `class-display-simple-look.test.ts`): PUT, create and update carry `simpleLook`; audit row; permissions.
- `tests/server/rollover.test.ts` (or the existing rollover test): `simpleLook` is copied.
- `tests/server/displayInfo.test.ts` if affected; `mcp-privacy` (boolean output).
- `e2e/class-display.spec.ts`: switching it on makes a Full theme draw as Calm (THM-7); the switch is turned off again in `finally` (shared e2e server).

**Visual gate.** With a Full theme and Simple look on, match `A/shots4/deepsea-level-calm.png` (after S57b; before that, the skeleton check is enough).

**Docs and ROADMAP.** Teacher guide line (EN/TR) in `teacher.md` → Classroom display; ARCHITECTURE data model (`classes.simple_look`). Tick S56f boxes.

**Decisions**
- **D-330** Simple look: stored per class like the sound and motion switches and carried into a new school year; Calm on the board, the student page follows the quietest class; shown only for picture themes until S58a.

**Deploy.** Test site after review. Teachers see it with Release 1; production may take the code earlier (hidden for v1 themes).

**Done (2026-12-03, merged from branch `s56f-simple-look`; migration `0052_s56f_simple_look`, the single `ALTER TABLE classes ADD simple_look integer DEFAULT false NOT NULL`).** Column, contracts, Display switch, admin editor, rollover, student page ("the quietest class decides": on when any class of the child has it on), the teacher panel's read-only line, `list_my_classes` and `list_classes` booleans, `data-deco` in `lib/display.ts` (`simple` / `theme`, the same value and lines as S56a's copy), D-330, guides and ARCHITECTURE. Open: the e2e check that a **Full** theme draws as Calm and the visual gate against `A/shots4/deepsea-level-calm.png` wait for a picture theme on main (S56a's `useDecoLevel` and S57b); until then the e2e spec checks `data-deco` and that the switch is hidden for an old theme. THM-7 is written by S56a.

---

### S56h Theme approval emails (owner 2026-12-03)

**Goal.** The owner: "admin theme approvals should be emailed". Anything that waits for an administrator's approval of a theme reaches every administrator by email, and the teacher who asked hears the outcome by email. Today a teacher's proposal (`proposeTheme`, `theme.propose`, D-196) writes no notice and no email at all.

**Scope**
- **Administrators.** A new admin category `themeApproval` (`ADMIN_CATEGORIES`, `ADMIN_CATEGORY_RULES` with `dedupe: 'entity'`, the theme key as entity; its `ADMIN_DETAILS` and `ADMIN_CATEGORY_VIEWS` entries) written when a teacher proposes a draft. The same transaction queues one email per active administrator with an email address, dispatched after the commit as D-315 does. The email uses the shared layout (`lib/emailTemplate.ts`, D-316) in the administrator's language. It shows the theme's name and the proposing teacher's name, plus one button to Admin → Themes with the draft open (sign-in returns there, D-318), and never the package JSON or any picture. One email per waiting draft: a replacement of a draft that is still waiting sends none. A per-administrator switch "Email me when a theme waits for approval", default **on**, stored with `userSettings.ts`, shown where administrators read their notices.
- **One helper** (`notifyThemeApproval` in the notifications module) that later approval points call: S59 (a pending revision a teacher submits), S61 (a generated theme submitted for approval) and S62b (drafts made by AI tools). Their stage sections name it.
- **The teacher.** When an administrator enables (approves) or deletes (declines) a teacher's draft, the proposer gets a teacher notification category `themeDecided` (default on, in the right teacher group) and an email (its own email switch, default on, like D-315's), "Your theme <name> was approved" or "... was not approved", with a button to the theme picker or the Assistant. No email when the administrator acts on their own draft.
- Strings EN and TR in the right dictionary (D-182); emails natural Turkish.
- Out of scope: Theming 2 revisions and generation (S59, S61 call the helper).

**Tests.** Server tests with the file mail transport (`CC_TEST_MAIL_DIR`): a proposal emails every active administrator with an address (not disabled ones, not ones without an address, not one whose switch is off), in each one's language; dedupe on replacement; the admin notice row and its read side; approve and decline email the teacher, nothing when the actor proposed it themselves; the email HTML escapes a hostile theme name; the button links are same-origin. Contract allow-lists; `notifications` category tests; `off-hints` if a switch is involved; `i18n-split`.

**Docs and ROADMAP.** Guides EN/TR: `admin.md` (Themes: proposals arrive by email, the switch), `teacher.md` (proposing a theme: you hear the decision by email). ARCHITECTURE notification categories. A ROADMAP box under Theming 2 (or its own short section if the Theming 2 section is not on main yet).

**Decisions.** **D-351** Theme approvals by email: the admin category, one email per waiting draft, the switches and defaults, the teacher's decision email, the helper later stages call.

**Migration.** Only if the category list or a setting needs a schema change (it usually does not); generated at the final rebase.

**Deploy.** Test site after review; production with the next production deploy on the owner's word.

**Done (S56h build and review fixes, 2026-12-03).** Built as scoped with one deviation: no migration and no job table. Mail is queued in memory and sent after the write with one attempt (a failure logs `theme_email_failed`), so it does not survive a restart between the write and the send as D-315's table does (D-351). **Open before merge:** the owner accepts this deviation, or a small job table like `lesson_auto_end_emails` (claim before send, recovery on the tick) is added with its migration at the final rebase; the ROADMAP keeps that box open until then. New requirement **THM-13, provisional**: the brief reserved only THM-7 to THM-12, so the integrator renumbers it if another stage (S56i) took 13. Helper names for S59, S61 and S62b: `notifyThemeApproval(ctx, { themeKey, waitingSince, actorUserId })` and `notifyThemeDecision(ctx, { themeKey, proposerId, actorUserId, decisionId })` in `src/server/modules/notifications/themeEmails.ts`; the dispatch re-checks that the theme is still a `draft`, which S59 widens for pending revisions. Changes outside the hot files: `lib/audit.ts` (returns the row id), `lib/notify.ts` (`recipientUserId`), `router.tsx` and `routes/admin/Themes.tsx` (`?draft=<key>` opens the preview with focus and the draft's Enable and Delete; `ThemePackagePreview` takes `focusOnOpen` and `actions`), `src/shared/contracts/notifications.ts` (the new `GET`/`PUT /api/admin/notification-settings`, a `theme` field on both item schemas), `src/client/modules/notifications/NotificationsPage.tsx` (the "Your themes" group and the decision email switch: S56i rebases on it), `src/server/main.ts` (the failure log reporter), `docs/OPERATIONS.md` and a short S56h section in `docs/ROADMAP.md` (the Theming 2 section is not on main yet). Review box open. Second review fixes: the `?draft=` link asks the server whether the theme exists (a cached themes list fetched before the proposal no longer reads as "deleted"), the focus goes to the preview's heading after Enable and to the custom themes heading after a delete, and the e2e specs that delete a teacher's draft in their cleanup mark the teacher's "declined" notice read.

### S56i Email preferences page and one-click unsubscribe (owner 2026-12-03)

**Goal.** The owner: "since these emailing stuff is getting to be many, have page to subscribe and unsubscribe from these, for both teacher and admin". One place where a teacher or an administrator sees every email the app may send them and switches each optional one on or off. Every optional email can also be stopped from the email itself.

**Starts after S56h is on main** (it folds S56h's two switches in).

**Today's emails** (check the code; this list is the starting point, not the truth):
- `lib/authEmail.ts`: sign-in link and code, invite, method and policy codes, email change and "email changed". These are **always sent** (security and account); the page lists them as such, with the reason, and with no switch.
- `notifications/digest.ts`: the teacher's daily digest (off by default, its hour). Switch in `notifications.settings`.
- `notifications/lessonEmails.ts`: the lesson that ended by itself (D-315, on by default). Switch in `notifications.settings`.
- `notifications/signInSummary.ts`: the administrators' daily sign-in summary (D-231). No switch today.
- S56h: the administrators' theme approval email and the teacher's theme decision email.

**Scope**
- **One registry** `EMAIL_KINDS` in `src/shared/` (key, which roles get it, default, `required` for security and account mail, a translated name and one-line description). Every sender asks one server helper (`mayEmail(db, user, kind)`) before it queues mail; a test fails when a `renderEmail` caller sends an optional kind without asking it. New email kinds in later stages (S59, S61, S62b and beyond) add a registry entry and nothing else.
- **Stored choices are kept.** The digest and lesson-email switches keep reading `notifications.settings` (or move into one `emails.settings` value through a normaliser that copies the stored choices, never resetting them: the S49 lesson, D-289). The digest's hour stays where it is and shows on the new page beside its switch.
- **The page.** Teacher area and admin area: Profile gets an "Emails" tab (or a page linked from Profile, the notification settings and the admin notices page, whichever fits the existing navigation better; record the choice). Every kind for the account's role: name, description, switch, "always sent" kinds listed apart. If the account has no email address, or the school has no mail set up, an `OffHint` says so and links to where that is fixed. Touch targets, keyboard, screen reader labels, EN and TR.
- **One-click unsubscribe from the email.** Every optional email's footer gets "Stop these emails" (this kind only) and "Choose your emails" (the page). The stop link carries a signed token (HMAC with the server secret, bound to the account and the kind, no expiry needed, revocable by a secret rotation). It opens a small public confirmation page (no sign-in) with a button that POSTs, so link scanners cannot unsubscribe anyone by fetching the link. The mail also gets `List-Unsubscribe` (the HTTPS URL) and `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058), so Gmail and Outlook show their own button. The endpoint is an `endpoint()` contract with the narrowest access class that fits a signed token (CONVENTIONS lists them), rate-limited, and it writes an audit row. It never says whether an account exists; a bad token gets the same calm page.
- **Re-subscribing** only from the signed-in page.
- `docs/guides/{en,tr}/teacher.md` and `admin.md`: an "Emails" section with the list.

**Tests.** The registry covers every `renderEmail` caller (a test that greps the senders, or a typed sender wrapper that needs a kind); `mayEmail` per role, default, stored value and required kind; the normaliser keeps old stored switches (both values, missing keys); the page's contract (own account only, allow-listed output); the token (wrong kind, wrong account, tampered, other server secret), the GET confirmation never changes anything, the POST does, both work signed out; the headers on every optional email and absent on required ones; audit row; EN/TR strings; `e2e`: a teacher switches the digest off on the page and on again; the stop link from a captured email (file transport) switches one kind off.

**Docs and ROADMAP.** CONVENTIONS: "A new email kind is an `EMAIL_KINDS` entry and goes through `mayEmail`; optional emails carry the stop link and the RFC 8058 headers." ARCHITECTURE (emails). A ROADMAP box.

**Decisions.** **D-352** Email preferences: one registry, required versus optional kinds, the page, the signed stop link with a POST confirmation and the RFC 8058 headers, stored choices kept.

**Migration.** None expected (settings are `user_settings` rows).

**Deploy.** Test site after review; production with the next production deploy on the owner's word.

**Done (S56i build, 2026-12-04).** Built as scoped, no migration. The registry is `EMAIL_KINDS` (`src/shared/emails.ts`); `mayEmail`, the switches and the stop token live in `src/server/lib/emails.ts`. Choices recorded in D-352: the Emails page is a page of its own (`/teacher/emails`, `/admin/emails`), linked from a card on Profile, the teacher's notification settings and Admin → Notifications, which no longer carry email switches (Profile is one long page without tabs); nothing stored moves (the digest, lesson and theme switches stay in `notifications.settings`, the sign-in summary's new switch is in `emails.settings`); the stop endpoint has a new access class `emailLink` (the twelfth), because `public` reads the cookie and asks for the CSRF header, which an RFC 8058 POST never sends. Required kinds go to the address their flow names and do not ask `mayEmail`. New requirement **THM-14, provisional** (the brief reserved THM-7 to THM-12 and S56h took 13): the integrator renumbers it if needed. The Theming 2 ROADMAP section is not on main yet, so S56i has a short section of its own like S56h (S56a moves it in). **Changes outside the listed hot files** (rebase with care, especially the shared ones marked ⚑): ⚑ `src/shared/notifications.ts` (`NotificationSettingsInput`: `digest` optional, `themeApprovalEmail` only on the stored schema; `DEFAULT_DIGEST_SETTINGS`; `categoryOn` takes `Pick<…, 'categories'>`), ⚑ `src/shared/contracts/notifications.ts` (S56h's `GET`/`PUT /api/admin/notification-settings` and `AdminNotificationSettings` removed), ⚑ `src/client/styles/app.css` (`.cc-emails__*`), ⚑ `router.tsx`, `lib/http.ts` and `contracts/define.ts` (the access class `emailLink`), `src/client/lib/signInNext.ts` (`/email-stop` in `PUBLIC_PATHS`), `core/manifest.tsx` and `routes/teacher/Teacher.tsx` (the teacher page and the Profile card), `routes/admin/AdminNotifications.tsx`, `ui/OffHint.tsx` (`who: 'profile' | 'server'` and an `action` link), `src/server/modules/notifications/{service,routes,adminService,writer}.ts` (the settings endpoints through the registry, the admin pair removed, the lesson job through `mayQueueEmail`), `lib/authEmail.ts`, `scripts/email-previews.ts`, `e2e/mail.ts`, `e2e/notifications.spec.ts`, `e2e/theme-approval-emails.spec.ts`, `tests/server/{permissions,secret-leak,speakers-origin,theme-approval-emails,lesson-auto-end,email-template}.test.ts`, `tests/client/{manifests,admin-notifications,theme-decided-notices}.test.tsx`, and the docs `ARCHITECTURE`, `CONVENTIONS`, `AGENTS`, `REQUIREMENTS`, `OPERATIONS`, `ROADMAP`. **One-click needs an edge change:** a mail provider's RFC 8058 POST comes from its servers abroad, so the button in Gmail or Outlook works only once `/api/email/stop` is exempt from the country rule and has an Access Bypass (OPERATIONS → "Email choices and the stop link"); this is a deploy step for the test site and production, open in the ROADMAP with a person's check in real mailboxes. Review fixes (2026-12-04): the stop page's token in the fragment, focus to the result after the button, the lesson job queued through `mayQueueEmail`, one reader and writer of the switches (the older endpoints write through it, the admin pair removed, a source scan over `src/server`), the `OffHint` links as their own phrases (administrators get the guide's "Email (SMTP)" section when mail is off), the Emails link after the notification settings form (unsaved categories are saved before it opens the Emails page), Turkish wording. Second review round (2026-12-04): the stop page keeps its token for a reload (session storage), says a link without one is incomplete, takes a second link in the same tab on `hashchange` and shows a pending state; the teacher notification settings answer reads its email fields through `lib/emails.ts`; disabled selects and inputs look disabled (`app.css`, global); the teacher guides send people to the link, not the mail program's button; the S56i row in `fable-review-backlog.md`. Third review round (2026-12-04) passed with no high or medium; five lows are left open in the S56i row of `fable-review-backlog.md` (a cut-off stop link still shows the button, the older settings request can switch an email back on, the Emails page's switches wait for a refetch, one Turkish sentence, the row's count of round 1).

### S57a–f The six built-ins (one worktree each)

**Shared scope for every theme stage**
- Owns only: `src/client/themes/<key>/**` (`index.ts`, `tokens.ts`, `pictures.ts`, `pictures/*.webp`, `acceptance.ts`), its own line in `SKELETON_KEYS` (deleted when the theme is accepted), its baseline pair `classroom-<key>-en.png` (display and phone), `docs/examples/<key>.theme.json` (run `npm run docs:theme-examples`, commit only this file), and its row in `docs/ASSETS.md` (append; copied from section 4.1 "Art provenance").
- Pictures through `scripts/theme-pictures.ts` from the section 4.1 sources only.
- Tokens: the full set (start from the S56g skeleton palette), every pair validated, the hue rule passing.
- Outline, level, corner boxes, counter pieces, ambient and celebration sprites from section 4.1's settings table; `avatar`, `icons`, `sets`, `celebration`, `motion` and typography from section 4.1 "The other definition fields". No spread of another theme's definition.
- **Design round:** changes tokens, crops, placement, strengths and the level only, never the art (choice 14). Art problems go to the owner as a note.
- Sound: its own note pack from the existing styles (choice 12).
- Fonts mapped to presets (choice 8).
- No engine change. A missing preset or rule goes back to S56b–e as a fix commit by that stage's owner (or a small follow-up stage), never into the theme folder.
- Runs `classroom-overlap`, `word-breaks`, `classroom-layout`, `sound-loudness`, axe, and the composite check for its key, at 1536×703, 1536×864, 1440×787 and 390×844.

**Shared tests.** `theme-builtins` (data-driven from `acceptance.ts`), `tests/scripts/theme-pictures.test.ts`, contrast and hue, `visual` for its pair, `npm run build` and `npm run size:student`.

**Shared visual gate.** Section 6's gate on the screens of section 4.3.1, each against the reference named there for this theme: the classroom board at its own level and (review override) at the other levels, a celebration (moment, and the students-hidden free rectangle), the stage close-up at 2×, the student phone at Balanced and Full, the end-lesson screen, an empty state, the picker. The hall board has no mockup: the first render goes to the owner (owner box per theme). The owner sees all six on the test site **before S58a starts** (owner box).

**Shared deploy.** Test site after review. The first S57 merge starts the production freeze (section 5.2).

#### S57a Explorer
- Replaces Explorer's SVG `art.tsx` and `scene.tsx` with pictures (delete both files). Moves `compy-*.webp` from `themes/mascots/` into `themes/explorer/pictures/` (update `scripts/mascot-pictures.ts` and the S52 test for Compy; Fındık and Yıldız stay until S58a).
- Level Full; accent #305F4D.
- Owns the seven Explorer-driven baseline pairs as well (section 5.3).
- Gate: `A/shots3/explorer-pictures-classroom-full.png` **with a plain top bar at 1536**; `A/shots2/explorer-pictures-{calm,balanced}.png` (counter at the shot's 0 of 10); `A/shots4/explorer-pictures-celebration.png` (scrim improved); `A/shots3/explorer-pictures-stage-closeup.png`; phone in the Deep Sea layout (`A/shots4/deepsea-student-phone-*.png`), never like `A/shots3/explorer-pictures-student-phone.png`; `A/shots/explorer-pictures-{5,6,7}-*` for end lesson, picker and empty state (layout only).
- **D-331** Explorer as a picture theme: art sources, level Full, settings.

**Done (S57a, 2026-12-25, waiting for review).** Built as scoped; settings and reasons in D-331. For the reviewer and the next stages:
- **Pattern:** 0.30 as in the mockups, since built-in picture themes may go to 0.3 (D-331, D-332).
- **A ninth baseline pair changed:** `avatar-picture-editor-en` (display and phone) shows a student page of class 3-A, which is on Explorer. Section 5.3 does not list it. Its Windows pair is updated here: the differences are Explorer's pattern, accent and 1 px borders, and the Help icon, which had already changed on main.
- **Linux baselines** of the nine pairs are still to be made.
- **Engine fault, fixed with S57b:** the ambient sprites crossed the screen once and then stopped (D-332).
- **Engine limit, raised:** at 1536×703 one quote of the day ("Herkese yer aç.") leaves a gap of 334 px in Explorer's top bar, because its borders are 1 px instead of 2. The bar must be plain there, so `BAND_MIN_GAP` went from 330 to 340 px (D-326).
- **Waiting in browser tests:** every spec waits with `settled()` (`e2e/helpers.ts`), which leaves out only animations inside `.cc-ambient`; a copied wait hangs on a picture theme. The narrow card test in `e2e/student-stats.spec.ts` lets the card fit choose the size.
- **Tests that used Explorer as "an old theme"** (level, frame, surfaces, Simple look, picture variables) now use Animals or Classroom; what they check is unchanged.
- **Review tool:** a finished theme is shot as it is, without its fixture. The one exception is the empty state, a page without a class, which is drawn in the default theme.
- **`lent.tsx`** exists only for packages based on Explorer; S58a deletes it with the v1 art path.
- Open: the owner's look at the board, the hall board and the projector.

#### S57b Deep Sea
- Level Full; accent #14647B (coral only inside illustrations).
- Gate: `A/shots4/deepsea-classroom-full.png`, `deepsea-level-{calm,balanced,full}.png`, `deepsea-celebration.png` (scrim improved), `deepsea-student-phone-{balanced,full}.png`; `A/shots3/deepsea-stage-closeup.png`.
- **D-332** Deep Sea built-in: art sources, level, accent away from danger.

**Done (S57b, 2026-12-25, waiting for review).** Built as scoped; the shared engine rules its review changed are listed in D-332. The settings, the values this brief left open and the differences from the mockups are in D-332. Beside the scope: the review tool shoots a finished picture theme as committed instead of with its S56 fixture, and scrolls to the theme picker before the shot (its mascots were not painted yet); `theme-builtins` and `catalog` say what a picture theme draws; the open S56f end-to-end test (Simple look on a Full theme) is in `e2e/class-display.spec.ts`. **Open:** the owner's look at the first hall board render and at the theme on the test site; the Linux baselines of the classroom boards come from the CI workflow after the push.

#### S57c Football
- Level **Full** (choice 5); `routine` softWave 3 px (or straight, choice 9: put both in the sheet for the owner); accent #1855A1.
- Gate at Full: layout of `A/shots4/football-classroom-full.png` and the whole look of `A/football2/_board-preview.png` (ball counter pieces, bunting band where the free zone allows). At the Balanced override: layout of `A/shots3/football-classroom-balanced.png` (square counters, no band picture, no texture). Phone: `A/shots3/football-student-phone.png` for content, the Deep Sea phone for strip and mascot. The scene's goals must show at the edges, not hide behind cards; negative `A/shots3/football-celebration.png`.
- **D-333** Football built-in: art, level, the 3 px rule applied.

**Done (S57c, 2026-12-25, waiting for review).** Built as scoped, with one engine addition (`sceneEdges`, see Goals); settings, reasons and differences from the mockups are in D-333. For the reviewer and the next stages:
- **Edge:** softWave 3 px was kept. The sheet with softWave and `straight` side by side is with the builder's review sheets, not in the repository; the owner has not chosen yet.
- **`stripPosition` is worth checking in every theme:** a phone shows most of the scene, a wide student page only a third of its height, so the default 70 can show plain ground there.
- **Goals** (moved onto the middle of the end lines on 2027-01-02, see the end of D-333; what follows describes the first version): both show whole at 1536×703 with 19 students. On taller screens (1440×787, 16:9, 16:10, 4:3) the optional `sceneEdges` (`football/sceneEdges.ts`, D-333) holds the outer parts of the scene at the sides, so both goals stand whole in the scene there too. Accepted: with 40 children the cards cover the right goal, and the hall board's cards cover most of both. A later theme whose scene loses something at its sides can give the same value; the lines are traced by hand on its picture.
- **Fault found in the hall board, not fixed here (every theme, older than this stage):** with reduced motion the names of a place shared by many shrink to the smallest size (about 4 px at 1080p). The rule for reduced motion (`app.css`) gives every element a 0.01 ms transition, so `useFitText` (`src/client/board/BoardApp.tsx`) always measures the size before. Smallest fix: `transition: none !important` on `.cc-board__names` and everything in it, with a test.
- **Open:** the owner's look at the edge, the first hall board render and the theme on the projector; the Linux baselines of its board pair.

#### S57d Arena
- Level **Full** (choice 5); straight edges; font `clean`; accent #3045B8.
- Gate at Full: `A/shots4/arena-classroom-full.png` and the whole look of `A/arena2/_board-preview.png` (wheel counter pieces, band picture, corner bumper; punchier than shots4); `A/shots4/arena-celebration.png` and `arena-celebration-students-hidden.png` (layout and behaviour). At the Balanced override: layout of `A/shots3/arena-classroom-balanced.png`. Phone: `A/shots3/arena-student-phone.png` for content, the Deep Sea phone for strip and mascot. The header crest may be mostly hidden by controls (notes); the band rule decides.
- **D-334** Arena built-in: art, level, font mapping.

**Done (S57d, 2026-12-25, reviewed).** Built as scoped, with no engine change; the settings, the values this brief left open and the differences from the mockups are in D-334. For the reviewer: the pattern is 0.2 (0.12 before the review), because the opaque tile also lies over the scene and made the court pale at 0.3; the student strip is the left 60 % of the scene (`stripPart`, added to the script after the review); the texture's flecks (S56e note) cannot be seen on the cards; the header band is plain at 1536 px and shows at 1920 px with a short quote. Two faults of the student page were seen in Arena and in Explorer alike and are not part of this stage: at 390 px with 200 % text the greeting breaks inside words ("Hell-o"), and in forced colours some tiles lose their icon. **Reviewed** at 0327c567 with nothing blocking; the strip and the pattern were changed after it. **Open:** the owner's look at the board, the hall board and the projector, and the two Linux baselines (`classroom-arena-en`, display and phone).

#### S57e Pop stage
- Level **Full**; timer trim only; font `rounded`; accent #5044A4; strip strength raised.
- Gate: `A/shots4/popstage-classroom-full.png`, look of `A/popstage2/_board-preview.png`; at the Balanced override `A/shots3/popstage-classroom-balanced.png` (layout); phone must **improve** `A/shots4/popstage-student-phone-{balanced,full}.png` (compare `A/popstage2/_student-strip.png`); check the soft upscaled footlights by eye.
- **D-335** Pop stage built-in: art, level Full, stronger strip.

**Done (S57e, built and independently reviewed).** Built as scoped, with no engine change; the settings, the measured numbers and the differences from the mockups are in D-335. For the next stages:
- **Strip:** full strength; the curtains and spotlights can be read on a 390 px and a 320 px phone. With 200 % text its fades grow and it is pale again.
- **Scene edges:** the second theme with `sceneEdges`. Its halves meet in the plain middle of the backdrop, so nothing had to be traced along an outline; the look review moved the floor join at medium-wide ratios to avoid an abrupt change from pink to orange boards.
- **Footlights:** looked at 1:1; they are soft but not blurred on the drawn screens, and the dock covers most of them.
- **Achievements on the board:** a class with Class Points on has no `dock-achievements` button; its panel is a tab of `dock-classPoints` (D-226). A review script must open that one.
- **Open:** the owner's look at the board, the hall board and the projector, and the two Linux baselines (`classroom-popstage-en`, display and phone).

#### S57f Strawberry Milk
- Key `strawberry-milk`; level **Full** (choice 5); scallop 3 px (2 px on shallow info boxes) on main cards and dialogs; candyStripe on `routine` and `core.timer`; star accent 27 px at about −6 px on `routine`, `core.timer`, `counters` and dialogs of size `normal`/`wide`; border 2 px (strong 3 px); `cushion` and `floating` shadows; radii 22/14 px.
- Accent and danger: the pair D-322 chose (S56a); never "a darker danger" alone, which keeps the hue.
- **Every top-level field of the source package (`SRC/strawberry-milk.theme.json`) is kept, mapped or dropped, with the reason in D-336:**

| Field | Outcome |
|---|---|
| `key`, `name`, `mascotName` | kept (`strawberry-milk`; "Strawberry Milk" / "Çilekli Süt"; Pamuk) |
| `description` | kept, adapted only where it names SVG art |
| `colors` | kept, except the accent/danger change of D-322 if any; derived tokens added |
| `typography` | kept (friendly body, rounded display, 400 / 700 / 750 / 800, tracking 0 and −0.005) |
| `shape` | mapped to radii 22/14 and the border 2/3 px; `cushion`, `floating` kept |
| `avatar`, `icons`, `sets`, `celebration` | kept as they are |
| `motion` | kept (celebrate `hop` 900 ms, threshold `rise` 600 ms) |
| `sounds` | kept (musicBox, pentatonic, root 523, sine, gain 0.09, tempo 0.9) |
| `patternOpacity` 0.08 | kept as the pattern's starting strength, checked by eye |
| `decoOpacity` | dropped: it applied to SVG decorations, which are gone |
| `base` (`classroom`) | dropped: a built-in has no base |
| `art`, `scene` (SVG) | dropped: replaced by the pictures |
| `frame` | mapped: `scallop` → v2 edge, `candyStripe` → trim on `routine` and `core.timer` with `trimColors`, `star` → the corner accent picture; `apply` on student cards and top bar dropped (choice 10) |
| `ambient` (`leaves`) | dropped: replaced by the daisy, heart and sparkle sprites |

- Pamuk's poses from ~510 KB each to ≤ 64 KB at 512²: check the gouache grain and the 64 px thought bubble and eyelids by eye. Strip: bottom crop that keeps the rainbow and the sun.
- Gate at Full: the Deep Sea Full layout (`A/shots4/deepsea-classroom-full.png`) with the whole look of `A/strawberry/_board-preview.png` (meadow, scallop, candyStripe, stars, berry and blossom counter pieces, the sprig band where the free zone allows). At the Balanced override: the Deep Sea Balanced layout with the preview's Balanced parts (square counters, no band picture). `_card-options.png` (scallop, stripe, star), `_old-vs-new.png` (recognisable to the teacher who made the original). Phone: the Deep Sea phone layout with the bottom strip crop. The scallop on a real projector stays a device box.
- **The handover from the imported theme (D-321).** Deleting `strawberry-milk` from `SKELETON_KEYS` is what makes the built-in win over the package a school has stored under the key; no other code changes. When the line goes, check:
  1. `theme-key-finished` and `theme-key-skeleton` (server and client) pass unchanged, and `strawberry-milk` is once in every picker.
  2. With a package stored under the key (as in those tests): a class, a student page and the board that store it show the built-in, also when the package was switched off; "Used by" reads 0; the row has its note; enable, disable and replace are refused; the year rollover works.
  3. The built-in beside the package on the same board: the teacher's classes change from one to the other at the deploy, so the owner sees both first.
  4. OPERATIONS → "Before S57f reaches such a site" is still true, and the owner is told which classes change. The `custom_themes` row stays until S58a, because a rollback needs it.
- **D-336** Strawberry Milk built-in: the field table above, the accent and danger pair, scallop values.

**Done (S57f, 2026-12-26, review fixes applied).** Built as scoped, with one small engine change after the reviews: `candyStripe` runs straight along a shaped top edge. Settings, the field table's outcome and the differences from the mockups are in D-336. For the reviewer: the scene has `sceneEdges` like Football's; the student strip is the berry plant at the scene's bottom left (`stripPart`), without the rainbow and the sun on purpose, so no new art is needed. **Handover** (points 1 to 4 above) rehearsed on one fictional database and one browser profile with the owner's package stored and chosen: the class keeps its key and its open lesson, the screen shows the built-in at the first load, also offline (where the imported theme fell back to the default theme after a reload), the student page follows, the package's row stays with its note and "Used by" 0, and every picker offers the theme once.

---

### S58a Purge and SVG removal (switchover code)

**Goal.** Only the six themes exist; nothing breaks for a class or board that pointed at a removed key;
the SVG-fragment path is gone completely.

**Scope: data migration** (a custom data migration, generated at the final rebase like `0035`:
`npm run db:generate -- --custom --name s58_theme_purge`, then the SQL written into that file)
1. Insert the `theme.purge` audit row first, so it captures what changes, **only when there is something to purge**: `INSERT OR IGNORE … SELECT … WHERE EXISTS` (a class or the board on a key outside the six, or any `custom_themes` row), with a constant UUIDv7 id written into the SQL, `actor_type 'system'`, `at` the migration time in ms, `after_json` holding the moved class ids (archived classes too, `json_group_array`), whether the board moved, the deleted package keys and their statuses. A fresh install or test database gets no row; a second run inserts nothing.
2. `UPDATE classes SET theme = 'explorer', updated_at = <now>` where the value is not one of the six keys (as `deleteTheme` does, so devices re-sync).
3. `UPDATE super_speakers_settings SET theme = 'explorer'` likewise.
4. `DELETE FROM custom_themes` (all rows: drafts, enabled, disabled, and `strawberry-milk`).
- No column default change (no rebuild). Check the generated SQL holds no table rebuild.
- `migrateWithSnapshot` gives the automatic pre-migration backup. Restoring an older backup re-runs the migration, so purged themes cannot come back that way.
- After start-up the board re-checks on its own (`themeRevision` changes); confirm, or call `notifyBoardChange()` once from the start-up path.

**Scope: drafts held in Assistant chats** (owner decision 3 covers them too)
- A pending `import_theme_draft` card from before the switchover can never create a draft: approving a call whose message is older than the purge (the `theme.purge` row's `at`, or the migration time when there is no row) is refused and the call is marked `expired`, in code (no JSON rewrite in SQL).
- Old cards and previews keep working read-only: a stored package (call arguments or an attached `.json`) that no longer validates shows a translated "this theme was removed in the theme update" note in the card and in `callTheme`'s preview instead of an error report, and the card shows a stored `base` that is no longer a key as plain text, never as a raw `theme.<key>` message key.

**Scope: the classroom PC's offline copy**
- Imported packages cached in IndexedDB by an older build (`offlineClassroom.ts`, up to 7 days) are dropped on the first load of the new build: a build stamp on the cached `['themes', 'available']` row, or a Dexie version bump whose upgrade clears the queries store. `custom.tsx` also draws the default for any cached package whose `base` is no longer a key or that still carries SVG `art` or `scene`.

**Scope: code**
- `DEFAULT_THEME = 'explorer'`; `THEME_KEYS` = the six; `SKELETON_KEYS` removed; `base` and the remaining enums follow; `mascotFrom` and `MASCOT_FROM_UNUSED` removed.
- Delete: `themes/animals/`, `themes/classroom/`, `themes/art.tsx`, `themes/SvgTree.tsx`, `mascots/` leftovers (Fındık, Yıldız and `pictureMascot`), `shared/themePackage/svg.ts`, the SVG parts of `art.ts` (`packageArt`, `PackageArt`, `parseSceneSvg`; keep `FIXED_COLORS`, `packageColors`, `derivedColors`), `SvgSource`, `Art`, `SceneSvgSource`, `SceneLayer`, `Scene` in `schema.ts`, `ART_LIMITS` and the SVG parts of `SCENE_LIMITS`, the issue codes `SVG`, `MASCOT_POSES_SAME`, `ART_FROM_BASE` (contract, validator, staff i18n, `IssueText`), v1 `Edge`/`Trim`/`Corners`/`ResolvedFrame`/`FrameDocumentFlags` and the v1 frame enums in `engine.ts`, the canvas ambient presets, the ~62 `cc-frame` rules in `app.css`.
- v1 `frame` deleted from `ThemeDefinition`; `outline` stays the v2 field (no rename later). `FrameOverlay` and its five mounts go.
- **Package import becomes the recolour form** (choice 4). `THEME_PACKAGE_VERSION` stays 1; the schema is:
  - kept: `format`, `version`, `key`, `name`, `description`, `colors` (derived-only tokens not accepted), `typography`, `shape`, `avatar`, `icons`, `patternOpacity`, `motion`, `sounds`, `celebration`, `sets`;
  - new and optional: `level` (`calm | balanced | full`; default the base's level) and `outline` (the v2 vocabulary of `frame.ts`, or absent for the base's outline);
  - `base`: one of the six keys, else the error `BASE_REMOVED` naming the six (an old file on `animals` or `classroom` is refused, the admin may edit `base`);
  - dropped with a warning: `art`, `scene` (`ART_DROPPED`), the v1 `frame` (`FRAME_DROPPED`), `ambient` (`AMBIENT_DROPPED`), `mascotFrom` and `mascotName` (`MASCOT_FROM_BASE`: the base's mascot and its name), `decoOpacity` (`DECO_DROPPED`). Each code has EN/TR text in `IssueText` and the staff dictionary.
  - Older builds refuse a file with `level` or `outline` (strict object): acceptable, the rollback path is a restore.
- Client fallback: a key that is neither built-in nor an available package stops the 404 re-check after the first 404 (no 30 s loop); cached old keys draw the default until the device syncs.
- **Minimal edits outside the drafting files** (S58b rewrites the wording later): `mcp/tools.ts` (`mascotFrom` enum gone, art sources removed from `preview_theme` and the engine summary), `mcp/assistant.ts` (`exampleKey` default `harbour` instead of `ocean`, the example list), `assistantChat/store.ts` (the card and preview rules above), and in `docs/THEMING.md` only the example links that `tests/docs/theming.test.ts` checks plus the generated tables (`npm run docs:theming`).
- `emailTemplate.ts` `ACCENT`: follow the new default (#305F4D) if the email contrast holds, else keep and record why.
- Seeds (fictional): demo 3-A `explorer`, 3-B `deepsea`, 4-C `strawberry-milk`, 2-D `football`; showcase 2-A `arena`, 3-A `explorer`, 4-A `popstage`.
- `scripts/new-theme.ts` copies the `explorer` folder; `scripts/theme-docs.ts` iterates the six; `docs/examples/{animals,classroom,ocean,peppermint-snow-day}.theme.json` deleted; a new fictional recolour example (for example `harbour.theme.json` on base `deepsea`) replaces `ocean` and becomes the e2e "SNOW" fixture's successor in `visual`, `theme-packages`, `classroom-overlap` and `sound-loudness`.
- MCP and Assistant tools keep compiling and working on recolour packages. Wording and the THEMING rewrite are S58b's.
- A CI grep test: the removed names (`SvgTree`, `parseSceneSvg`, `packageArt`, `MASCOT_FROM_UNUSED`, `animals`, `peppermint`, `FrameOverlay`) appear in neither `dist/` nor `docs/theme-package.schema.json`. "`classroom` is not a theme key" is tested through `THEME_KEYS`, the schema's `base` enum and the registry (a grep cannot: `classroom` is also an access class).
- Every key-literal test and spec updated (Appendix A).
- **All visual baselines** regenerated after looking at each diff (the default moved). The board list is `THEME_KEYS` + the recolour example + explorer-tr; add one Simple look (Calm) board.

**Out of scope.** THEMING rewrite, guides, AI tool wording (S58b); format v2 (S59).

**Tests**
- `tests/server/theme-purge.test.ts`: a fixture database with classes (archived too) on `animals`, `classroom`, `explorer` and `strawberry-milk`, the board on `classroom`, enabled, disabled and draft packages, the `strawberry-milk` row, a chat with a **pending `import_theme_draft` card** and an **attached `animals`-based SVG package**. After the migration: no key outside the six, moved classes have a new `updated_at`, every `custom_themes` row gone, `strawberry-milk` classes unchanged, one audit row with the right ids; approving the old card is refused and marks it expired; the old card and preview show the translated "removed" note; a second run changes nothing; a fresh database gets no audit row.
- `tests/client/offline-classroom.test.ts`: a cache written by the old build (with a v1 package) is dropped; a cached package on a removed base draws the default.
- `tests/client/theme-recolour.test.ts` (or the existing validator tests): every kept, new and dropped field; each warning and `BASE_REMOVED` with EN/TR text.
- A rollback simulation: the previous build's `effectiveTheme` maps the new keys to its default (read-only check against the old code path in a test fixture, or written as an OPERATIONS step if not testable).
- `mcp-themes`, `assistant-chat-themes`, `themes`, `theming` and `theme-examples` drift, `scaffold`.
- `npm run check`, `npm run build`, the full Playwright run, `npm run test:visual`.

**Docs and ROADMAP.** REQUIREMENTS THM-2 reworded ("at least six picture themes: Explorer, Deep Sea, Football, Arena, Pop stage, Strawberry Milk"). CONVENTIONS lines on theme keys, theme differences, imported themes and the SVG sanitiser, the theme engine, component colours, sound and celebrations, and the lint rule (today's lines 66, 83, 86–88, 116, 143). EXTENDING "Add a theme". ASSETS rows 19 and 20 (keep the top bar weather icons: they are not theme art). ROADMAP: the "Later: theme packages with pictures and generated sounds" box "converts every existing theme" is **closed as replaced by D-337**, not ticked; the S16b, S17a/b, S27d and S52 boxes about Fındık, Yıldız and the old built-ins are closed as superseded, each with its reason.

**Decisions**
- **D-337** Purge instead of conversion: every old built-in and every stored package or draft is deleted, including drafts waiting in Assistant chats and the classroom PC's offline copy; references fall back to Explorer; done as a data migration with one conditional audit row; restores of older backups re-run it. Supersedes the stored-package parts of D-158 and the drafts of D-196 (the draft flow stays for recolour packages).
- **D-338** The SVG-fragment art path is removed; packages are recolour packages until format v2 (the field list and warning codes above). Supersedes D-307 and the SVG parts of D-070, D-164, D-166 and D-168; D-305's mascots become picture slots; D-306 is moot.
- **D-339** `DEFAULT_THEME = 'explorer'`; the `classes.theme` column default is left inert; the email accent choice.

**Deploy.** Not on its own: it goes out with S58b in the switchover.

---

### S58b Switchover: THEMING, AI theme tools, guides, runbook; the switchover deploy

**Goal.** The docs, AI tools and guides match the six picture themes, and the switchover is run safely.

**Scope**
- **`docs/THEMING.md` rewritten** around: the model, levels, slots and limits, frames, placement, palette and contrast, recolour packages, sound, celebrations, recipes for agents. Generated tables (`npm run docs:theming`) and drift tests stay.
- **Slice contract:** `THEMING_PARTS` headings move to one shared constant; parts `palette`, `packages`, `engine`, plus a new `slots` part. A test checks that each heading exists in THEMING.md and each part stays under 48,000 characters.
- MCP and Assistant: `theme_schema`, `validate_theme`, `preview_theme`, `export_theme`, `import_theme_draft`, `read_theming_guide`, `design_theme` and `assistantChat/agent.ts` text describe recolour packages on picture bases; hard-coded key lists come from `THEME_KEYS`; examples from the new folder.
- Guides EN and TR: `admin.md` §Themes, `teacher.md` (Classroom display → Theme and Simple look; Assistant theme drafts), `super-speakers.md` (board theme), `quick-start-admin.md`, `ai-tools.md` (`export_theme`, examples); `npm run docs:screenshots`.
- OPERATIONS: the **Theming 2 switchover runbook** (below) and the rollback note.
- ENG-5 report row 2.2 after the deploy; `docs/design/fable-review-backlog.md` rows for S56a–S58b.

**The switchover runbook**
1. Test site first: the full Playwright run and `npm run test:visual` green on the commit; after-school look by the owner on the test site (all six themes at each level, Simple look, a celebration, a phone, the hall board).
2. Owner's explicit word for production, naming the commit.
3. **Outside school hours** (no lessons that day or after the last lesson; the deploy line records the time).
4. `backup:create`, then `backup:verify latest`, copied to `manual-backups/` (never left only in `data/backups/`). Next to it, dump `custom_themes` (key, status, `package_json`) to a JSON file in `manual-backups/` on the server (never into the repo), so a single teacher-made package can be looked at or re-imported later as a recolour package without a restore.
5. Compare setting names only, never values.
6. Deploy; the app snapshots before migrating; check `/healthz`, the migration count, the logs and both addresses.
7. Smoke check: every key on the board, the student page and the hall board; a class that was on a purged key now shows Explorer; `strawberry-milk` classes unchanged.
8. **What teachers will notice:** new looks for all classes; classes on removed themes now use Explorer; imported themes and drafts are gone; a new Simple look switch. Tell them before the day.
9. **Rollback:** an older image reads the new keys as unknown and shows its default (safe). Purged packages return fully only by restoring the pre-migration backup with the old image, after copying that backup out of `data/backups/`; restoring also rewinds classroom activity since the deploy. A single package can instead be re-imported from the step 4 dump (as a recolour package).

**Tests.** `mcp-themes`, `assistant-chat-themes`, `mcp-privacy`, `tests/docs/theming.test.ts` (with the slice contract), `theme-examples`, `docs-screenshots`.

**Docs and ROADMAP.** As above. ROADMAP boxes: switchover on test; switchover on production (owner's word, outside school hours, backup first); Linux visual baseline via the CI `visual_update` workflow after the push.

**Decisions**
- **D-340** THEMING.md structure and the guide-slice contract (shared heading constant, size test).
- **D-341** The switchover rules: production freeze from the first S57 merge (D-321), outside school hours, backup and package dump first, teachers told, rollback path.

**Deploy.** This is Release 1. Test site, then production only on the owner's explicit word, outside school hours, with a verified backup copied to `manual-backups/`.

**Done (S58b, documents and texts, 2026-12-28, waiting for review).** Built as scoped (D-340, D-341). Beside the scope: the picture slot table is generated too, the guide's dark palette, example sounds and safe sound ranges are tested on all six bases, and the uses of tokens that nothing draws any more were corrected in `TOKEN_DOCS`. The runbook above is now in OPERATIONS with the exact commands; follow that one. **Not done, because nothing is deployed:** the switchover itself, the ENG-5 row, the Linux baseline.

---

### S59 Format v2 and storage

**Goal.** A stored theme carries pictures: import, preview, publish, serve, back up, cache offline.

**Scope** - When something waits for an administrator's approval, call `notifyThemeApproval` (S56h, D-351) so administrators are emailed, and the teacher hears the decision. Any new email kind is an `EMAIL_KINDS` entry through `mayEmail` (S56i, D-352).
(merged design 3.2, without the conversion and without "a renderer beside SVG")
- Manifest v2 (`THEME_PACKAGE_VERSION = 2`) and `.cctheme` zip (limits counted while inflating; `yauzl` as in `classPoints/characterBatch.ts`). v1 recolour files still import (art dropped with a warning).
- `custom_themes` gains `format_version`, `manifest_json`, `revision`, `published_revision` (added columns). Recolour packages created since the switchover read as v2 without pictures.
- File kind `theme_asset` (own encode branch: slot size, keeps alpha, WebP), excluded in `assertCanReadFile`, from student exports and from generic file endpoints; new table `theme_assets { theme_key, revision, slot, file_id, sha256, lock_json, origin builtin | generated | uploaded, created_by, created_at }`; registered in `single-owner-tables`.
- Revisions and publish: an admin publishes an exact revision with the review tick, audited.
- **Reference-counted pruning**: revision pruning soft-deletes `files` rows itself when no revision points at them (the sweep never finds unreferenced bytes).
- Theme assets count against the upload quota; the admin page shows the backup cost (about 90× local backup disk per MB of pictures).
- `GET /theme-assets/:key/:sha.webp`: `endpoint()` + `rawRoute`, `public`, `nosniff`, sandbox CSP, `Cache-Control: private, max-age=2592000, immutable`; 404 unless published in an enabled theme. Draft pictures: gated `no-store` admin and teacher routes. `/theme-assets/` joins `SPEAKERS_PREFIXES`.
- App worker: `themeAsset` kind, cache `cc-theme-assets-v1` outside `cc-app-`, pruned at each re-check. Manifest ETag `key-published_revision`.
- Built-ins re-expressed as bundles (`theme.json` + `pictures/`) with no visible change; `docs/examples/<key>.cctheme` generated and drift-tested (check `.dockerignore`: `*.zip` is excluded, `.cctheme` is not; `tests/scripts/docker.test.ts` lists them).
- `validateThemeBundle` = `validateThemeManifest` + `inspectThemeAssets`; `npm run theme:check -- <folder>`.
- Admin → Themes: import, preview at every level (classroom, student, board samples), publish, export.
- Backup drill: a published theme's bytes are in `createBackup`; a restore on an empty volume opens it.

**Tests.** `app.inject` for every role and the board origin (a known sha never opens a draft; disabled theme 404); hostile zips; an interrupted import or publish at each persistence boundary; restore drill; `app-worker`, `speakers-origin`, `permissions`, `docker`, `single-owner-tables`, `exports`.

**Visual gate.** The six built-ins look identical before and after (baselines unchanged).

**Docs and ROADMAP.** THEMING.md (format v2, bundles, `npm run theme:check`; the `packages` part keeps its heading); ARCHITECTURE data model (`theme_assets`, the new `custom_themes` columns, file kind `theme_asset`); CONVENTIONS (theme picture serving rule); OPERATIONS (backup cost of theme pictures, the restore drill); guides EN/TR `admin.md` §Themes (import, preview at every level, publish, export) with screenshots; ASSETS note that admin-uploaded theme pictures are the school's responsibility under the admin's attestation. Tick S59 boxes.

**Decisions**
- **D-342** Format v2, `.cctheme`, revisions and the publish tick, reference-counted pruning, quota.
- **D-343** Theme picture serving and offline rule: public once published, `private, immutable`, cached offline (the opposite of the character-picture rule).

**Deploy.** Test site; production on the owner's word with a backup.

**Done (S59 build).** Added the additive storage migration, bounded archive import, isolated previews and
revision publication, offline hash caching, six built-in bundles, bilingual guides, and a local automated
empty-volume restore. Windows visual baselines are unchanged. The owner review, test-site run and
real-device checks remain open.

---

### S60 Picture connection and the admin toggle

**Goal.** The school can connect a picture model, and the admin decides whether teachers may generate.
Ships dark.

**Scope**
- `generateImage` beside `streamChat` per wire format (OpenAI and Gemini; Anthropic draws no pictures) through `aiRequest` with a 16 MB cap flag; inline bytes only, never fetching a returned URL; refusals map to `BLOCKED`; D-229 logging rules.
- Test button stores `image`, `imageReference` and `vision` marks in `modelsJson` (no migration).
- `ai_connection_settings`: `picture_connection_id`, `picture_model`, **`teacher_pictures_allowed` (default false)**; `ai_connection_usage.images`. Added columns. Audited through `setSettings`.
- Rule (THM-9), in terms of the **AI connections settings**, not the MCP switch (`mcpEnabled` is "AI tools over MCP" and does not gate generation in Admin → Themes): **admins may generate whenever the school's picture connection (`picture_connection_id`, a school connection) has passed its image test; teachers only when `teacher_pictures_allowed` is also on.** Pictures are generated **only on the school's picture connection**: a teacher's own connection (`teacherConnectionsAllowed`) is never used for pictures, so the toggle governs every teacher generation and the budgets stay in one place. One service check (`assertMayGenerate`) serves the admin page, the slot grid (S61) and the AI tools (S62b).
- Budgets per month, per account per day and per build, counted in the limit transaction.
- `OffHint` where the toggle or the connection is missing, plus a line in `off-hints.test.tsx`.

**Tests.** `tests/ai-fake.ts` image endpoints; refusal mapping; budgets; a table test of every combination (admin / teacher × picture connection tested or not × toggle on or off × teacher's own connection present or not, and `mcpEnabled` on or off making no difference); switches restored in `finally`.

**Docs and ROADMAP.** REQUIREMENTS THM-9; ARCHITECTURE (the new `ai_connection_settings` columns); guides EN/TR `admin.md` (AI connections: the picture connection, the teacher toggle, budgets) and `teacher.md` (who may generate). Tick S60 boxes.

**Decisions.** **D-344** Who may generate (the admin toggle; admins always when the picture connection is tested), only on the school's picture connection, the separate picture connection, budgets.

**Deploy.** May reach production before it is used: dark, toggle off. Test site first; production on the owner's word with a backup.

**Done (2026-12-03, branch `s60-picture-connection`; reviewed by Claude and merged with migration `0053_s60_picture_connection`; the review's open lows are in `docs/design/fable-review-backlog.md`).** `generateImage` with picture adapters for OpenAI's Images API, OpenRouter and Gemini/Imagen; the `vision` mark in the chat test and "Test pictures" (`image`, `imageReference`); the picture settings, `assertMayGenerate`, `reservePictures` and the three budgets; Admin → AI tools → Theme pictures with its note of what is missing; D-344, THM-9, guides. Review fixes: OpenRouter's moderation 403 is `BLOCKED`; Test pictures names the picture limit that stopped it and keeps the earlier reference mark; a new address or key clears the picture marks; refunds go to the reservation's day; the vision probe uses a random colour and a short answer; the limits form checks the upper bounds. **Not done here:** the `OffHint` for teachers while "Teachers may make theme pictures" is off moves to S61 / S62b (no teacher screen makes pictures yet). The migration (seven added columns, no table rebuilt) is generated at the final rebase and must be committed before the push (`npm run db:generate -- --name s60_picture_connection`, then `npm run check` on that commit); until then the server tests that touch these tables need a local, uncommitted `npm run db:generate` (the branch was checked that way: `npm run check`, `npm run build`, e2e `ai-connections`, `ai-connect`, `ai-tools`, `assistant-chat`, `assistant-theme-drafts`). Open: a monthly money ceiling (needs real prices), the review, the test-site check with a real provider key and a fixed test spend.

---

### S61 Generation pipeline, slot grid, preview and reject

**Goal.** An admin (or a teacher, if allowed) builds a theme's pictures slot by slot, previews them,
rejects or publishes, and nothing identifying ever leaves the school.

**Scope**
- When something waits for an administrator's approval, call `notifyThemeApproval` (S56h, D-351) so administrators are emailed, and the teacher hears the decision. Any new email kind is an `EMAIL_KINDS` entry through `mayEmail` (S56i, D-352).
- `theme_jobs` (ordered by a counter, D-058) and `theme_generations` (provenance); the idempotency row exists before dispatch; "cost uncertain" counts against the budget; a restart never re-dispatches a paid call.
- Post-processing in a worker thread (sharp): alpha or key, trim, shared crop for poses, seam repair for tiles, encode; OCR text check (existing tesseract) as a warning.
- **"Nothing identifying leaves" (THM-10):** prompts are composed by the server from fixed templates per slot and level plus a capped plain subject line and the theme's own style note. **Every free-text field that reaches a prompt** (the subject line, the style note, and the theme name or description if a template uses them) is capped and passes the name scrub against **all students and staff, the school name and class names** (a new `NAME_IN_PROMPT` check, built in this stage) in both student-data modes, and the pseudonym refusal. No user, school or class identifier in any provider call. References only pictures generated in the same build or built-in pictures, never an upload. The exact prompt is shown before sending.
- **Free style per theme:** each build carries its own style note; there is no global house style.
- Generated pictures never contain flags (the template says so); flags come only from S63.
- `DATA_DIR/theme-work/<build>/` outside `uploads/`, purged after 30 days, and folders with no job row dropped after a restore.
- Admin → Themes slot grid: Generate, Try again, Upload (admin attestation); preview at board and phone size at every level; **reject** or publish with the human tick (S59's publish).
- KVKK: the connection's processing wording gains the picture purpose; the matching `ai-tools.md` paragraph is handed to S62a (sole owner of that file in Release 2).
- Every Generate and Try again goes through S60's `assertMayGenerate`.

**Tests.** Captured outbound provider bodies with seeded fictional marker names in notes, attachments, **the style note, the subject line and the theme name and description**: zero markers in both modes; an uploaded slot's bytes or sha never appear in a body; a restart does not re-dispatch; cancel; a switch turned off between plan and dispatch; a teacher refused while the toggle is off; OCR warning path; e2e of a fake-provider build to publish.

**Docs and ROADMAP.** REQUIREMENTS THM-10; ARCHITECTURE data model (`theme_jobs`, `theme_generations`, the `theme-work` folder); CONVENTIONS "AI tools over MCP" or a new "Theme pictures" section (the prompt rule); guides EN/TR `admin.md` (the slot grid, generate, try again, upload with attestation, preview, reject, publish) and `teacher.md` (when allowed); OPERATIONS (the `theme-work` folder and its purge); ASSETS (generated theme pictures: made for the school with its own connection, provenance in `theme_generations`; uploaded ones under the admin's attestation). Tick S61 boxes.

**Decisions**
- **D-345** What may leave the school for pictures: nothing identifying (template, scrub, references, prompt shown).
- **D-346** Jobs and paid-call idempotency, preview and reject, the human tick, free style per theme, no flags in generated pictures.

**Deploy.** Test site with a fixed test spend; production on the owner's word, toggle off by default.

---

### S62a AI tools on v2 and picture visibility

**Goal.** MCP and the Assistant work on v2 themes, and they may see built-in and generated theme
pictures, never uploaded ones (THM-11).

**Scope**
- Rewrite `theme_schema`, `validate_theme`, `preview_theme`, `export_theme`, `import_theme_draft` for v2.
- Picture visibility: results carry built-in (`/assets/…`) and generated (`/theme-assets/…`) picture references and slot facts; a new pii category for theme pictures (not `file`); a filter on `theme_assets.origin` so `uploaded` is never returned; MCP image or resource-link content through `privateResult` where a client needs bytes.
- THEMING.md: the `slots` part updated for v2; resources and `design_theme` updated.
- `ai-tools.md` EN/TR (sole owner in Release 2): what AI tools can see, and S61's picture-purpose paragraph.
- The written rules that owner decision 11 changes: AGENTS.md rule 8 ("Files … are never exposed" gains "except built-in and generated theme pictures, never uploaded ones"), CONVENTIONS "AI tools over MCP", and the rationale of the new pii kind in `shared/pii.ts` (why it is not `file`, which stays in `NEVER_LEAVES`).

**Tests.** `mcp-privacy` (an uploaded asset's sha never appears in any result; pii marks), `mcp-themes`, `assistant-chat-themes`, docs drift.

**Docs and ROADMAP.** REQUIREMENTS THM-11; the files above; tick S62a boxes.

**Decisions.** **D-347** AI tools may see built-in and generated theme pictures, never uploaded ones.

**Deploy.** Test site; production on the owner's word with a backup.

---

### S62b Generation tools and the vision reviewer

**Scope**
- `theme_build_start/update/status/submit`, `theme_art_generate` (new scope `themes:generate`), `theme_art_guide`; picture and progress cards in the chat; `assistantChat.tool.*` labels.
- `ChatMessage` gains image parts in all three adapters, with `wellFormed` repair; per-model `vision` mark. **Image parts and reviewer inputs are only pictures of origin `builtin` or `generated`** (the `theme_assets.origin` filter); an uploaded picture is never sent to a provider, by the Assistant or by the reviewer (owner decision 11).
- An enum-only reviewer that may ask for regenerations within budget and approves nothing (the human tick decides). Its `flag` answer applies to generated pixels only, never to an S63 flag slot.
- The generation tools go through S60's `assertMayGenerate`: a teacher (token or Assistant chat) is refused while `teacher_pictures_allowed` is off (THM-9).
- THEMING `prompts` part; prompt templates evaluated on GPT, Claude and Gemini, results recorded with model names and dates. The trap briefs include "a national-day theme" whose pass rule is the app flag slot, never a generated flag (section 1.1).
- `agent.ts` capability lines ("no images") updated.

**Tests.** `mcp-privacy`; a build with an uploaded slot sends no uploaded bytes or sha in any captured provider body (Assistant and reviewer); `assistant-chat-review` labels; a fake-provider flow e2e; scope tests; a teacher token and a teacher's Assistant chat refused with the toggle off, the toggle restored in `finally`.

**Docs and ROADMAP.** THEMING `prompts` part; guides EN/TR `teacher.md` and `admin.md` (building a theme with the Assistant); `ai-tools.md` (the generation tools; S62b runs after S62a, so it edits the file then). Tick S62b boxes.

**Decisions.** **D-348** Image input (builtin and generated only), the generation tools, `themes:generate`, the reviewer's limits.

**Deploy.** Test site with a fixed test spend; production on the owner's word with a backup, toggle off by default.

---

### S63a Flag pictures with a cloth look

**Goal.** Real flags from the official geometry, never generated, drawn as cloth (THM-12).

**Scope**
- `scripts/flag-pictures.ts`: draws the Turkish flag as an exact vector from the proportions in the Turkish Flag Law (No. 2893) and its regulation (crescent, star, flag red), then renders a cloth look by a fixed procedure: a gentle wave warp, fold shading and highlight bands (light and dark only, no hue shift), optional pole. Rendered at build time (sharp or the Playwright Chromium already installed) to WebP at 2–3 sizes in `src/client/themes/flags/`, committed with the script (like `mascot-pictures.ts`).
- No third-party file is copied; the geometry is public law and the render is our own work (ASSETS row says so). Other countries' flags only if the owner asks.
- Before building: a person reads the regulation's usage rules (never stretched, cropped, recoloured, written on or placed underfoot) and the decision records them. No extra ban machinery: previews and reject are the gate (owner decision 9).

**Tests.** The flat master's proportions against the law's table; shading changes lightness only; warp within a few percent; byte limits.

**Visual gate.** The owner's verdict on a sheet of the flag in Explorer and Strawberry Milk at 1536×703 (cloth look, not flat).

**Docs and ROADMAP.** REQUIREMENTS THM-12; ASSETS row (own render from public-law geometry, the script named); THEMING (flags section: where an app flag may appear, the usage rules); tick S63a boxes.

**Decisions.** **D-349** National flags: official geometry, cloth look, never generated, licence, usage rules.

**Deploy.** Nothing visible until S63b; test site after review.

**Done (2026-12-03, branch `s63a-flags`).** `scripts/flag-pictures.ts` (`npm run gen:flag-pictures`), six lossless WebP files (Turkish flag, `wave` and `pole`, flag heights 96/192/384) with `catalogue.ts` and `index.ts` in `src/client/themes/flags/`, `tests/scripts/flag-pictures.test.ts`, THM-12, D-349, ASSETS row, THEMING "National flags". Open: a person reads the regulation's usage rules and colour (D-349 records the builder's reading; the brief's "before building" step did not happen), **a blocker for S63b**: no package may place a flag until it is done; the owner's verdict on the sheets (`--review <dir> --mockups <dir>`: Chromium draws the flags as `<img>` on the Explorer and Strawberry Milk mockups at 1536×703 CSS px and 1.25 DPR, close-ups at 2 DPR; the sheets of the first fold phase, with the grey star, are kept beside them in `old-phase-0.6/`), the projector check. S56a's ROADMAP section must carry these three as open S63a boxes; until it is on main, this note is the record. The S63b section below repeats the blocker.

### S63b Flags in packages
- **Before building:** a person has read the Turkish Flag Regulation's usage rules and red and confirmed or corrected D-349 (S63a recorded only the builder's reading). Until then no package may place a flag.
- A slot may name an app flag (`{ from: 'flag', flag: 'tr', look: 'wave' | 'pole' }`) for the band, a celebration ornament or beside the scene; drawn only in free zones (S56c), upright, never ambient, never under text.
- The publish tick (S59) reads "no flags except app flags from S63"; an app flag slot never trips the reviewer's `flag` answer (section 1.1).
- **Tests.** Validator accepts only app flags; placement respects solid areas; a package with an app flag publishes with the tick.
- **Docs and ROADMAP.** THEMING (the flag reference in packages), guides EN/TR `admin.md` §Themes (adding a flag). Tick S63b boxes.
- **Deploy.** Test site; production on the owner's word with a backup.

---

### S64 Sound test and what it decides

**Scope**
- Merged design 3.7 on the **six** built-ins × 8 events: A0 hand-made cue, A1 a model's note cue (GPT, Claude, Gemini: first output that validates within 3 loops), B generated audio files. The pass rule is fixed before listening (as in 3.7). Model outputs in this test are test material, not stage work by GPT workers.
- Blind listening on the classroom speakers and a phone, at least five adults including classroom teachers (device box).
- Then build only the winner: A1 needs no new runtime; B is the occasion-only WAV pipeline of 3.7. The build touches each theme's `sound` field and the sound parts of `shared/themePackage/{sound,limits}.ts`, so it follows all S57 stages and S59.

**Tests.** The test protocol and pass rule written before listening, the results recorded; for the build: `sound-loudness`, the sound validator and limits tests, `theme-builtins`, the student budget if files win.

**Docs and ROADMAP.** THEMING "Sound"; ASSETS (generated audio files, if they win: origin, tool, date, owner; today ASSETS says no audio is included); REQUIREMENTS if a sound requirement changes; tick S64 boxes (the listening test stays a device box until people did it).

**Decisions.** **D-350** The outcome and what was built.

**Deploy.** Test site; production on the owner's word with a backup.

---

## 8. Review and integration

For **every** stage:
1. **Build** in its worktree by a Claude agent; commits as section 6.
2. **Adversarial review** by at least one other Claude agent (read-only, high effort), looking for correctness, privacy (every output allow-list, pii marks, nothing identifying in provider bodies), accessibility (focus, contrast, motion, forced colours), the stage's scope, and the visual gate sheets. Findings get severities; highs and mediums are fixed in the same worktree (`S5x: review fixes`) and re-reviewed. The review is recorded in `docs/design/fable-review-backlog.md` ("Waiting for a Fable review").
3. **Checks** on the final commit: `npm run check`, `npm run build` (student budget), the e2e specs the stage touches, `npm run test:visual`. Baselines are refreshed with `npm run test:visual:update` **only after looking at every diff** (OPERATIONS → "Visual baseline"); the Linux set comes from the CI `visual_update` workflow after the push (open box until done).
4. **Push** per AGENTS → Stage workflow: `git fetch origin`, `git rebase origin/main` (keep both sides in DECISIONS, ROADMAP, i18n files and CSS), generate the migration now if the stage has one, `npm run check` again, `git push origin HEAD:main`. Never force-push.
5. **Test site** deploy after review, recorded in OPERATIONS and the ENG-5 report.
6. **Production** only on the owner's explicit word, with `backup:create` + `backup:verify latest` copied to `manual-backups/` first. Release 1 (the switchover) additionally **outside school hours**, with teachers told beforehand.

---

## 9. Risks and open questions

**Risks**
1. **One-way purge.** After the switchover, purged themes come back only from a backup restore (which also rewinds classroom data). Mitigation: test first, owner look, verified backup and the `custom_themes` dump (runbook step 4), after hours.
2. **Never-rendered art.** Football, Arena, Pop stage and Strawberry Milk's second-pass art may show problems on the first real render (hidden goals, faint wings, soft upscaled scenes, covered header decoration). Budget a design round in each S57 stage (tokens, crops, placement, level; never the art, choice 14).
3. **Production freeze** from the first S57 merge to the switchover (section 5.2).
4. **Picture quality vs bytes.** Pale tiles and gouache lose grain at q80; per-slot quality and the by-eye check guard it.
5. **Classroom PC performance** at 1.25 DPR: layered shadows, sprites and `findFreeSpot` must be measured on the device.
6. **Baselines churn** twice (skeleton boards, then everything at S58a).
7. **Storage and backups** grow about 90× per MB of stored theme pictures (S59 shows it to the admin).
8. **Provider differences** in moderation and price for pictures (S60–S61); fixed test spend.
9. **Strawberry Milk's hue gap** (23° between raspberry accent and danger) needs a colour change or the owner's exception before S57f (S56a, question 6).

### 9.1 Answers (2026-12-03)

The assistant settled the questions that a sensible default answers; the owner may override any of them.
Only question 7 waits for the owner, and nothing in wave 0 or 1 depends on it.

1. **National days:** flags are offered for packages only (S63a/S63b). A dated overlay is a later ROADMAP idea, not built now.
2. **Missing illustrations:** the mascot-pose fallback (choice 6) ships; new lock screen, threshold and start lesson art is an open ROADMAP box.
3. **Packages between the switchover and S59:** recolour packages are kept (choice 4).
4. **Football's edge:** decided in S57c from the sheet by the reviewer (3 px softWave unless it fights the art, then straight); the owner sees both.
5. **Hotfix during the freeze:** built from the production commit, only with the owner's word, by the OPERATIONS procedure that S56g writes.
6. **Strawberry Milk's colours:** option (a). Nudge the accent toward magenta and danger toward brick until the hue rule passes, keeping the raspberry look; S56a shows the candidates beside the original in its notes.
7. **S54 and S55 to production first:** waits for the owner's word (production deploys are always the owner's). Wave 0 starts regardless, because main stays deployable.
8. **Levels:** all six built-ins are Full (choice 5).
9. **Art provenance:** all theme-spike art (every round and folder, including `explorer`, `explorer2`, `deepsea`, `deepsea2`, `arena2`) was made by the assistant's image worker with OpenAI's image tool through the Codex CLI ("built-in ImageGen"), from written briefs, with no third-party art as input; the same row as the `football2`, `popstage2` and `strawberry` notes.

---

## 10. Real-device checks (open until a person does them)

- Classroom PC and touch panel from the back row at 1536×703 and 1536×864: frames readable, edges visible, shadows and sprites smooth at 1.25 DPR, `findFreeSpot` timing, celebrations.
- **Strawberry Milk's scallop on the real projector.**
- The 1440×787 laptop.
- A low-end Android phone and an iPhone: the student strip and idle mascot, picture budget, load time.
- The hall screen: backdrop and celebration.
- Wake from sleep and an offline cold start with a picture theme; a device that still holds an old theme key and an imported package in IndexedDB from before the switchover (offline cold start, then online).
- Every built-in at each level, plus Simple look, seen by the owner ("matches or improves" verdict per theme).
- Flags on the projector (cloth look).
- Sounds on the classroom speakers with at least five adults (S64).
- Turkish theme and mascot names checked by a native speaker.
- The Linux visual baseline refreshed through CI.
- Fable's review row for each stage.

---

## 11. Index

**Decisions:** D-320 model and slots (S56a) · D-321 keys, hidden skeletons and the freeze (S56g) · D-322 tokens and hue rule · D-323 levels ·
D-324 frame engine · D-325 frame layering · D-326 placement · D-327 ambient · D-328 surfaces ·
D-329 art pipeline · D-330 Simple look · D-331 Explorer · D-332 Deep Sea · D-333 Football ·
D-334 Arena · D-335 Pop stage · D-336 Strawberry Milk · D-337 purge · D-338 SVG path removed ·
D-339 default theme · D-340 THEMING slices · D-341 switchover rules · D-342 format v2 and storage ·
D-343 picture serving and offline · D-344 who may generate · D-345 nothing identifying leaves ·
D-346 jobs, preview and reject, free style · D-347 AI tools and theme pictures · D-348 generation tools
and reviewer · D-349 flags · D-350 sounds · D-351 to D-354 spare.

**Requirements (new):** THM-7 decoration levels and Simple look · THM-8 nothing decorative under text or
controls · THM-9 picture generation, admin toggle · THM-10 nothing identifying leaves · THM-11 AI tools
see theme pictures, never uploads · THM-12 real flags with a cloth look. Written by: THM-7 S56a, THM-8 S56c,
THM-9 S60, THM-10 S61, THM-11 S62a, THM-12 S63a; THM-2 reworded in S58a.

---

## Appendix A. Theme-key literals in tests and specs (S58a)

Found on `origin/main` at 363a5d1a with

```
rg -l -e "'animals'|\"animals\"|'classroom'|\"classroom\"|peppermint|SNOW_KEY|ocean\.theme|'ocean'|animals\.theme|classroom\.theme|THEME_KEYS\)?\.length|theme\.animals|theme\.classroom|themes/(animals|classroom)" tests e2e
```

47 files. Some hits are false positives (`'classroom'` as an access class, `'animals'` as an avatar
family); each one is checked by hand. Re-run the command at S58a's final rebase: new files may have come.

- **e2e (13):** `assistant-theme-drafts`, `catalog`, `class-display`, `classroom-layout`, `classroom-overlap`, `docs-screenshots`, `preferences`, `sound-loudness`, `theme-builtins`, `theme-packages`, `usability-screens`, `visual`, `word-breaks` (all `.spec.ts`).
- **tests/client (19):** `avatar-picker.test.tsx`, `avatars-badges.test.tsx`, `avatars-pictures.test.ts`, `avatars-v1.golden.json`, `lang-fields.test.tsx`, `manifests.test.tsx`, `mascot-pictures.test.tsx`, `offline-classroom.test.ts`, `offline-start.test.tsx`, `sequences.test.tsx`, `student-page.test.tsx`, `theme-builtins.test.tsx`, `theme-engine.test.tsx`, `theme-issue-text.test.tsx`, `theme-package-avatar-features.test.ts`, `theme-packages.test.tsx`, `themes.test.tsx`, `toast.test.ts`, `zip-entries.test.ts`.
- **tests/docs (2):** `theme-examples.test.ts`, `theming.test.ts`.
- **tests/scripts (1):** `scaffold.test.ts`.
- **tests/server (12):** `assistant-chat-themes`, `class-point-characters-batch`, `classPoints`, `classPointsSteps`, `email-change`, `feedback-round-1b`, `grouping`, `mcp-privacy`, `mcp-themes`, `permissions`, `school`, `themes` (all `.test.ts`).
