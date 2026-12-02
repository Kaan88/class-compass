# S46 Class Points round 2: stage brief

Status: built (S46, 2026-12-01 to 12-02; reviewed seven times, then by Fable with the fixes in S49, not deployed). Where the build differs from this brief, the
decisions say so: D-241 (level meter), D-242 (card total and "just got" band), D-243 (circles, chooser), D-244 (upload flow),
D-245 (board layout; the timer row is `routine 5 | timer 4 | counters 3`, not the widths in 7.2 and 7.3). Source: the owner's feedback of 2026-12-01 on the test site,
answered against the mockup page `docs/design/class-points-mockups/round2-cards-upload.html` (Option C
for the card). The owner's decisions below are final; this brief says how to build them. S46 is done
before the student page redesign (S47). **Nothing is deployed** by this stage.

Numbers reserved here: stage **S46** (one stage, built in the order a → e of section 2 in one worktree), decisions
**D-241 … D-245** (the last used is D-240), requirement **CRD-4**, **CPT-20**, **CPT-21** (new) and
CPT-10, CPT-12 (reworded). **No migration** (if one turns out to be needed, the next free number is
0049; take it only after the final rebase). This brief continues `2026-11-30-class-points-plan.md`
(S38) and the S45 decisions D-233 … D-240; where they disagree, this brief wins for the six items.

All names in this file, the tests and the screenshots are fictional.

## 1. Decisions (owner, 2026-12-01)

| # | Topic | Decided |
|---|---|---|
| 1 | Classroom student card | **Option C.** The Class Points total is a **tag in the card's top-right corner** (star + number; **nothing at 0**), apart from the counter row. The reminder level becomes **wordless**: **3 small squares that fill (0..3), plus "!" at the top level**; the number of filled squares carries the level (never colour alone); screen readers still hear the level word (`aria-label`). This replaces the OK / A few / Several / Many words on **every classroom card for every counter**; teacher screens and reports keep the words. |
| 2 | The "just got" line (D-220 exception for a minus) | Drawn **over** the card's counter row (a band covering the count and the meter, left of the + button), absolutely positioned so **nothing on the card or the board moves**. The + is never covered and taps pass through the band (`pointer-events: none`). **30 s** for plus and minus. **Plus fades in and out** (no fade with reduced motion). **Minus appears and disappears with no animation and no sound.** A new give replaces the line; the corner tag updates at once. |
| 3 | Picture shape | Character and avatar pictures are **circles everywhere** (board cards, give screen, My characters, the student chooser, the hall board). The stored picture stays a 512 × 512 WebP of the chosen square (`encodeSquarePicture`, no original kept). Crop to fill; **move-and-zoom is optional** at upload (default centre crop; "Adjust (optional)" per picture; teachers may upload dozens). The upload text says circle, not square. |
| 4 | Choosing a character | No picture icon under each name; **only the chosen character** shows a **tick on the circle**, the word **"Chosen"** and an **accent border**; the **whole card is the button**. |
| 5 | Uploading character pictures | **One flow** for one, many or a .zip (90 MB a request and 150 pictures a minute stay). Chosen pictures show **at once as round thumbnails with the file name**; the **name is prefilled from the file name when usable** (rules in section 6.2), otherwise empty and marked **"Name needed"** (icon + text). Per thumbnail: name field, **"Adjust (optional)"**, **"Remove"**. Files too big or invalid are shown with the reason and left out. The tick is the app's big `.cc-tick` (as in PictureReview). The button says what it does (**"Add 5 pictures"**) and a line under it says **what is missing** (names, tick) instead of a silent disabled state. After adding: a status line **"N pictures added"** and the new pictures marked **"New"** in the library. The upload screen is a **teacher-area screen**: no class theme styling. |
| 6 | Board layout (class 3-B) | Today's goal and the Class Points box are **both on the board**, together in the **second row (focus \| Today's goal \| Class Points box)**; the **counters move beside the timer**; the student cards keep their rows; **check the fit with 40 children**. When Class Points is switched on in a class whose teacher already stored a layout, **add the box (second row) and leave the rest untouched**. Never rename or remove a `BOX_KEYS` key; teach `migrateLayout` if needed. |

**Choices this brief makes** (not asked; the review or the owner may change them):

- **Decision 4 is read as the character chooser** (`CharacterChooser.tsx`: the tapped board card, the give screen, the step celebration), because the mockup's "My characters" grid has a chosen state and the teacher's library page has none. The library page (also titled "My characters") gets the circles and the "New" mark; the student page's chooser gets the circle in S46 and the chosen treatment with S47's redesign.
- **The corner keeps its space while Class Points is on**, whatever the totals (an empty corner at 0), so the first point does not move the name. The + then sits in the counter row only (section 4.1).
- **A card without a counter row** (counters off, or an away card with nothing else in the row) shows the "just got" line as a small pill inside the card's bottom-right corner (icon and signed value only; the mockup's "On the bottom edge" variant), still drawn over the card.
- **A .zip is opened in the browser** to show its pictures as thumbnails, with no new dependency (`DecompressionStream('deflate-raw')` and a small reader of the zip directory). A browser that cannot do it sends the zip as one row, named on the server by the same rule.
- **"New" lasts until the page is left** (the ids of the last upload are kept in the page's state; no contract change, no column).
- **One name per picture**, stored in the languages the page's name fields show (as the S45 batch does); each language is editable later with "Edit picture".
- **After the goal is switched off again**, a stored layout keeps the counters beside the timer (nothing moves back by itself); a class with no stored layout gets the default board again.
- The "Chosen" word is `aria-hidden` (the button's `aria-pressed` carries the state), so the button's name stays the character's name.

## 2. Order of work and commits

One worktree, five parts, each committed when `npm run check` is green (`S46: …` messages):

- **a. Layout (item 6)**: shared layout model, domain edit, tests. Smallest blast radius; settles the board before the cards are measured.
- **b. Card (items 1 and 2)**: meter, corner tag, "just got" band, fit, e2e board checks, visual baseline.
- **c. Circles and the chooser (items 3 and 4)**: CSS, starter art, chooser, student page circle.
- **d. Upload (item 5)**: shared name rule, contract field, client flow, zip reader, adjust editor, library "New".
- **e. Docs and review pass**: DECISIONS, CONVENTIONS, EXTENDING, REQUIREMENTS, guides EN/TR, guide screenshots, ROADMAP ticks.

**Hot files** (S46 owns them until it lands on main): `src/shared/classroomLayout.ts`,
`src/domain/classroomLayout.ts`, `src/client/ui/Students.tsx`, `src/client/modules/types.ts`,
`src/client/modules/registry.ts`, `src/client/modules/lessons/board/Box.tsx` and `cardFit.ts`,
`src/client/modules/classPoints/*` (cardAddon, classPointsClient, CharacterChooser, CharacterLibrary,
new upload files), `src/shared/contracts/classPointCharacters.ts`,
`src/server/modules/classPoints/characterBatch.ts`, `starterArt.ts`, `src/client/student/PictureEditor.tsx`
(move of pure maths only), `src/client/student/ClassPointsSection.tsx` (shape only; S47 takes it next),
`en.ts` / `tr.ts`, `areas/staff/en.ts` / `tr.ts`, `app.css`, `e2e/board-40.spec.ts`,
`e2e/class-points.spec.ts`, `e2e/classroom-layout.spec.ts`, `e2e/lesson-goals.spec.ts`,
`e2e/catalog.spec.ts`, `docs/CONVENTIONS.md`, `docs/EXTENDING.md`, `docs/DECISIONS.md`,
`docs/REQUIREMENTS.md`, `docs/ROADMAP.md`, `docs/guides/{en,tr}/teacher.md`.

## 3. Item 1: the wordless level meter (D-241, CRD-4)

**Today.** `LevelChip` (`src/client/ui/Students.tsx` L95-104) draws `span.cc-level[data-level]` with an
icon and the word `card.level.N`; its only user is `StudentCard` (L225). The teacher Counters page uses
its own keys (`counters.level.N`), reports do not use the chip: both keep their words unchanged.

**Build.**

- Replace `LevelChip` with `LevelMeter` in `Students.tsx`: `span.cc-level-meter[data-level=N]`, `role="img"`, `aria-label` = `t('card.levelMeter', { level: t('card.level.N') })`; three `<i>` squares, the first N filled (`data-filled`), and a bold "!" after them at level 3 (inside the image, so it is not read twice). Drop the now unused `IconAlert`, `IconDot`, `IconUp` imports.
- New key `card.levelMeter` in the **main** dictionary (`src/shared/i18n/en.ts`, `tr.ts`; the student page imports `Students.tsx`, D-182): EN "Level: {level}", TR in natural Turkish (e.g. "Düzey: {level}"). Keep `card.level.0..3`. Do not hard-code "reminders": the counter's name varies.
- Look: squares drawn in `currentColor` (`--cc-text`): an outline for an empty square, solid for a filled one, sized from the card variables. The meter keeps the `--cc-level-N` background as the supplementary colour (CNT-6), and the text colour on `level-N` is already contrast-checked (`themePackage/contrast.ts` L100-103), so **no new contrast pair** and no `npm run docs:theming` change. Never a raw colour (`tests/client/lint-rules.test.ts`). The old stripe pattern goes (the count of squares carries the level).
- CSS: replace the `.cc-level` card rules (app.css L991-1023, L3163, L3197, L3214, L6462) with `.cc-level-meter`. The meter is narrower than "Several", so cards do not grow; recheck the tight and snug steps anyway.
- Catalog previews (`src/client/dev/Catalog.tsx`), `admin/Themes.tsx` and `ui/ThemePreview.tsx` render `StudentCard` and show the meter too (they preview classroom cards).

**Tests.** `tests/client/components.test.tsx` L69-77: assert the `aria-label` and the number of filled squares for 0..3 and the "!" at 3, in EN and TR (CRD-4); L79-89 (absent, no count) still apply. `e2e/catalog.spec.ts` L39-40: the visible words "Çok sayıda" / "Many" become the meter's `aria-label`. `e2e/board-40.spec.ts` `overlaps()` (L186-215): count `.cc-level-meter` instead of `.cc-level`. `tests/scripts/i18n-split.test.ts` must pass (the new key is main).

## 4. Item 2: the corner tag and the "just got" band (D-242, CPT-10)

### 4.1 Why the card moves today, and the shape that stops it

Both Class Points things are `marks` inside the meta flex row (`cardAddon.tsx` L32-48): they take width,
can wrap the row on narrow cards, and `marks.length` is part of `cardShape` (`Box.tsx` L88-91), so the
line's arrival and its end after 30 s make `useCardFit` refit the whole grid; a whole-class give moves
every card. The total from 0 to 1 does the same, and triggers the `:has([data-mark='classPoints'])`
squeeze rules (app.css L3178-3198).

**New card fields** (`src/client/modules/types.ts` `StudentCardExtras`; document them in EXTENDING
→ `studentCardAddons`):

- `cornerTag?: { value: number; label: string } | null`: the total. Absent or null at 0.
- `justGot?: { key: string; sign: 'plus' | 'minus'; value: string; words: string; label: string; endsAt: number } | null`: the line; `key` is the give's `batchId` (a new give replaces it and restarts it).
- And on the add-on's result (`StudentCardAddon.useAddon` return): `reservesCorner?: boolean`, true while Class Points is on for the context, whatever the totals. `Box.tsx` sets a `data-corner` attribute on the students grid from it and passes it to `useCardFit` as an input (a class-level change, not a per-give change).

Neither field is in `cardShape`; `marks` keep only the other add-ons' marks (achievements, group).
`cardAddon.tsx` stops pushing the `classPoints` and `classPointsChange` marks; the key
`classPoints.cardTotalUnit` is removed from both staff dictionaries if nothing else uses it. The file
header changes to "plus fades, minus has no animation and no sound".

### 4.2 The corner tag

- A direct child of `article.cc-student-card`: `span.cc-student-card__tag`, `role="img"`, `aria-label` = `classPoints.cardTotalLabel` ("Class points: {count}"); visible: `IconStar` + the number, no words. Nothing rendered at 0.
- The card is `position: relative` always (today only with a frame, app.css L1699-1703).
- While `[data-corner]` is on the grid, every card template gets a `tag` area at the end of the name row, and the **+ sits in the counter row only** (today it spans both rows in the default `s*`, snug and `.cc-classroom` templates, where a top-right tag would overlap it): e.g. default `'avatar name tag' / 'avatar meta add'`, unfitted `'avatar name tag' / 'meta meta add'`, tight and snug `'name name tag' / 'avatar meta add'`, the one-row card without a counter `'avatar name tag'`, `.cc-classroom` likewise. The tag area has a fixed width from the card variables (wide enough for three digits), so the first point and a four-digit total never move the name. Exact templates are the builder's, measured; the rule is: the tag never overlaps the + or the name, and nothing moves when the total changes.
- `z-index: 2` (above `.cc-frame--over`, z 1, and the frame's drift, app.css L1675-1688 and L1763-1773), always inside the card (the students scroller clips anything outside the first row).
- Tokens only (e.g. `--cc-warning-soft` background with `--cc-text`, or the accent-soft pair; pick one that already has a checked pair in `contrast.ts`).
- Shown on an away card too (it is a positive thing; marks already show on away cards).

### 4.3 The "just got" band

- A direct child of the article, never inside `.cc-student-card__meta` (a child there would defeat `.cc-student-card__meta:empty` and cause its own shift): `span.cc-student-card__just-got[data-sign]`, `grid-area: meta; position: absolute; inset: 0;` so its containing block is exactly the counter row's grid area, left of the + in every template, with no layout effect. `pointer-events: none`, `z-index: 2`, an opaque token background (success-soft with the plus icon, danger-soft with the minus icon and a dashed edge, as in the box: never colour alone).
- Content: icon + signed value + the rule's words when the band is wide enough; in tight / snug and in narrow cards the icon and signed value only (a container query or the ladder classes; **never an ellipsis**, CONVENTIONS S29 / D-200; fix the existing ellipsis of `.cc-student-card__mark-words` at app.css L8173-8192 only if it is still used).
- `role="img"` with the label `classPoints.cardChange` ("{value} {rule}"). **No `role="status"` per card** (40 cards would speak at once); the Class Points box already announces (`PointsBoard.tsx` L76).
- **Fallback without a counter row** (`:has(> .cc-student-card__meta:empty)` or no meta): a pill inside the card's bottom-right corner, icon and signed value only, still absolutely positioned and inside the card.
- **Timing.** Keep the 30 s logic in `classPointsClient.ts` as it is (`endsAt`, `visibleChanges`, `useChanges`, `onLessonAnswer`, `undoGive`, `MINUS_SHOWN_MS`); export a small getter `lineEndsAt(batchId)` for the fade-out. `GiveScreen.tsx` and `PointsBoard.tsx` keep using `useChanges` untouched. Newest change wins as today (`recent` is newest first).
- **Plus fade.** An opacity-only fade-in (about 200 ms; do not reuse `cc-fade-in`, which has a `translateY`) and a fade-out (about 400 ms) started when the remaining time is under 450 ms, by a JS phase (`data-leaving`) set from `lineEndsAt`. Do **not** use one 30 s keyframe: the global reduced-motion rule (app.css L88-97) shortens every animation to 0.01 ms, which would jump to its last frame (opacity 0) and hide the line at once. With `motionAllowed(display)` false (reduced motion or the class's animations off) neither phase runs and the line simply appears and disappears.
- **Minus**: no transition and no animation at all (CSS animations only on `[data-sign='plus']`), and no sound (nothing changes in `giveToStudents`: `playEvent('pointAwarded')` is for a plus only). The D-220 exception keeps its three places and its 30 s; only the plus gains a fade.

### 4.4 Tests

- `tests/client/class-points-feedback.test.tsx` L212-224 (marks `['classPoints']`, `['classPointsChange']`): rewrite for `cornerTag` and `justGot`; nothing at 0; a newer give replaces the line; a minus has no animation class (CPT-10, CPT-8).
- `tests/client/card-fit.test.tsx`: the tag and the band render as direct children of the article; `cardShape` does not change when a line appears or the total goes 0 → 1 (D-242).
- New: the plus fade phases with fake timers (in, hold, leaving at under 450 ms, gone at 30 s) and no phase with reduced motion; the band has `pointer-events: none` (jsdom: class and computed style where possible).
- Rerun unchanged: `class-points-client.test.tsx` (timing L88-100), `class-points-give-box.test.tsx`, `class-points-steps-client.test.tsx`, `student-stats.test.tsx`, `tests/scripts/i18n-split.test.ts`, `tests/client/lint-rules.test.ts`.
- `e2e/class-points.spec.ts`: `cardOf` (L55) and L168-176: new selectors (`.cc-student-card__tag` aria "Class points: N", `.cc-student-card__just-got` aria "+2 Great idea", gone after 30 s, the earlier 45 s wait stays as the upper bound); **new check**: the bounding boxes of every card and of every + are the same (±0.5 px) before, during and after a whole-class give and a minus; a tap on the + under a live band records a reminder. Update L299 and L652 if they read the old marks.
- `e2e/board-40.spec.ts`: `overlaps()` includes the tag; the band is excluded from the overlap count (it covers the count and meter by design) but asserted never to overlap the + and to stay inside its card; L559 (`[data-mark="classPoints"]` count = class size) becomes the tag; CPT-12's `givePoints` (L411-419) leaves bands live during the display checks, which is now the point of the check. `FLOOR`, `ALL_FIT` and the phone card height under 120 px (`checkPhone`) must still pass: **do not loosen them**; if the reserved corner costs a floor, shrink the tag or rework the template and say what was measured.
- `e2e/theme-builtins.spec.ts` `cueOnCards` (L170-184): the tag is not under the "more students" cue.
- `e2e/counters.spec.ts` L164 (the count element stays), `e2e/classroom-layout.spec.ts`, `e2e/lesson-goals.spec.ts`: rerun.
- Visual baseline (D-189): `e2e/visual-baselines/win32/{display,phone}/classroom-*.png` change. Look at every diff, then `npm run test:visual:update` (OPERATIONS → "Visual baseline").

## 5. Items 3 and 4: circles and the chooser (D-243, CPT-12)

**Already circles** (`.cc-avatar`, app.css L816-845): board cards (the character replaces the avatar
through `replacementPictureUrl`), the tapped card, the give screen list, the hall board
(`src/client/board/BoardApp.tsx` L181), the student avatar panel and picture screen, the teacher's
review of student pictures. Leave them.

**Rounded squares that become circles:** `.cc-character-art` (app.css L8213-8219; used in
`CharacterLibrary.tsx` L213, `CharacterChooser.tsx` L61, `ClassPointsSteps.tsx` L151) and
`.cc-points-art` (app.css L8333-8352; the student page, `ClassPointsSection.tsx` L22-27 and L88-92):
`border-radius: 50%`, `aspect-ratio: 1`, `object-fit: cover`. `.cc-points-art--none` becomes a circle
too.

**Starter art** (`src/server/modules/classPoints/starterArt.ts`): drawn on rounded squares; puff's
lower-right sparkle (about (86..92, 75..87) in the 100 box) falls outside the inscribed circle. Check
every starter inside the circle and move what is cut (or draw the background as a circle). Keys stay.

**Upload text:** `classPoints.character.fileHint` (staff en L3585, tr L3581) says "shown as a circle" /
natural Turkish ("daire içinde gösterilir"); any other "square" in the upload strings likewise.

**The chooser** (`CharacterChooser.tsx` L58-66): each option stays one `Button` (the whole card),
`aria-pressed` for the selected one (`picked ?? current`), variant secondary for all (no primary fill);
content: the circle, the name, and for the selected one only: an accent border (`--cc-accent`, thicker
than the normal border), a tick badge on the circle (`IconCheck` in a round accent badge with a surface
ring) and the word **"Chosen"** (`classPoints.character.chosenMark`, EN "Chosen", TR "Seçili"; **not**
`classPoints.character.chosen`, which is "Files chosen: {count}"), `aria-hidden`. The `IconImage` under
every name goes. "This one!" stays. Used in `StudentCardDialog.tsx` L135, `GiveScreen.tsx` L133,
`StepCelebration.tsx` L186: check each at a phone width and at 200 % (`e2e/button-groups.spec.ts`
L222-228 keeps `.cc-character-choices` fitting in both languages).

**Student page** (`ClassPointsSection.tsx`): circles only; its options keep "Mine" until S47. Run
`npm run build` (student budget) and `npm run size:student`.

**Tests.** `tests/client/class-points-open-card.test.tsx` L92-110 (chooser: one tick, the word on the
selected one only, no icon on the others, the button's name is the character's name);
`class-points-feedback.test.tsx` L86-108; `student-points.test.tsx` L125-188 (classes unchanged, shape
by class); `class-points-step-editor.test.tsx`; e2e `class-points.spec.ts` L291, L383-386, L660-663
(`exact: true` names must still match); `class-points-student.spec.ts` L81-91 (reads the name as the
first span: keep the markup or update the locator). Visual baseline `student-page-*.png` if "My points"
is in view.

## 6. Item 5: one upload flow (D-244, CPT-20)

### 6.1 The page

`CharacterLibrary.tsx` `PictureUpload` (L52-129) is replaced by a new `CharacterUpload.tsx` in the
same module. Teacher area, plain app look: no class theme (the class theme is for classroom screens only). Order, as in the
mockup's Part 2:

1. The rules text (unchanged) and the hint "Still JPG, PNG or WebP up to 8 MB each, or a .zip of them. Pictures are shown as a circle."
2. A drop zone with one button **"Choose pictures"** (`input type=file multiple`, accept JPG/PNG/WebP and .zip; keyboard path through the button; drop is an extra).
3. Once files are chosen: a status line "{n} pictures ready · {m} need a name", then the **thumbnails** (a wrapping grid; fine at 375 px and at 200 %): per picture a **round preview** (object URL, `object-fit: cover`, exactly what children will see), the **file name**, a **name field** labelled uniquely ("Name: kite_mouse.png"), prefilled by the rule in 6.2, **"Name needed"** (warning icon + text) while empty, and the buttons **"Adjust (optional)"** and **"Remove"**. A refused file shows its circle (when it decodes), name and the **reason** ("Too big (12.4 MB). Up to 8 MB. It will not be added.", "Not a picture we can use", "Inside the .zip: …"), is left out of the count, and has only "Remove".
4. The big tick: `<label className="cc-tick cc-tick--choice">` as in `PictureReview.tsx` L111-114, text for one or many (`_one` / `_other`): "These pictures show no real child or private person, and I may use them in my class." Shown with the thumbnails, not before them (today everything waits for the tick).
5. The button **"Add {count} pictures"** (`_one` / `_other`) with the upload icon. It is never `isDisabled`: while something is missing it carries `aria-disabled="true"` and `aria-describedby` to the line under it, which says what is missing with an info icon ("One picture needs a name.", "3 pictures need a name. Then tick the box above.", "Tick the box above to add the pictures.", "Remove the picture that is too big, or choose others."). Pressing it then emphasises the line and moves the focus to the first missing thing (the first empty name field, else the tick).
6. After adding: the status line **"{count} pictures added to My characters."** takes the focus (FR3, as `BatchResults` does today, L29-32), the thumbnails clear, the tick clears, and the new pictures carry a **"New"** mark (icon + text, `classPoints.character.newMark`) in the library below until the page is left. Pictures the server refused (animated, `RATE_LIMITED`, the switch went off) stay listed under the status line with their reason in words and a "Try these again" button that puts them back as thumbnails.

Object URLs are revoked on Remove, after sending and on unmount. "Make a character in stages" and
"Edit picture" stay as they are; the local `PictureEditor` component in `CharacterLibrary.tsx`
(L131-164) is renamed (e.g. `EditPictureDialog`) to avoid the clash with the student `PictureEditor`.
The library cards (`displayPictures`, L209-234) keep their h3 / h4 headings (e2e finds rows by them).

The page holds up to 150 pictures at a time (the per-minute budget) and says so when more are chosen.

### 6.2 The name rule (shared)

A new `src/shared/characterNames.ts` (not `src/shared/classPoints.ts`, which the student page loads)
exports `nameFromFileName(fileName: string, locale?: 'en' | 'tr'): string`, returning `''` when the
name is not usable. The client prefills with it; the server uses it for zip entries sent as a zip and
for a picture sent without a name. It replaces `characterBatch.ts` L36-38.

1. Take the base name (after the last `/` or `\`); remove the extension.
2. If it starts like a camera or screenshot name, return `''`: case-insensitive, the words IMG, DSC, PXL, DCIM, MVIMG, VID, Screenshot, "Screen Shot", WhatsApp, Photo, image, untitled, download, scan as a whole first word, or IMG / DSC / PXL / VID / MVIMG / DCIM directly followed by a digit, `_` or `-` (so "Photographer owl" and "Imagine" stay usable).
3. Remove `(1)`-style counters; split on `_`, `-`, `.` and spaces; drop pure numbers and the words v2 (any `v` + digits), final, copy, kopya, son, new, edit, edited (case-insensitive).
4. Usable only if at least two letters (`\p{L}`) remain; else `''`.
5. Casing: if every word starts with a capital, keep the words as written ("Pebble_Bot.png" → "Pebble Bot"); otherwise lowercase them and capitalise the first letter ("night_owl_v2_final.png" → "Night owl"), with Turkish-aware casing (İ/ı, UX-5; `upperTr` / `lowerTr` from `src/shared/text/turkish.ts`) when the locale is `tr`.
6. At most `CHARACTER_NAME_MAX` (60) characters, cut at a word boundary.

Examples to test (from the mockup): `Pebble_Bot.png` → "Pebble Bot"; `night_owl_v2_final.png` →
"Night owl"; `puffy-cloud (1).png` → "Puffy cloud"; `fox-friend.webp` → "Fox friend"; `IMG_2041.jpg` →
""; `Screenshot 2026-11-30 at 14.02.png` → ""; `WhatsApp Image 2026-11-30.jpeg` → ""; `2041.png` → "";
`ıhlamur_kedi.png` (tr) → "Ihlamur kedi" ("I", Turkish casing of "ı").

### 6.3 Contract and server

- `uploadCharacterBatch` (`src/shared/contracts/classPointCharacters.ts` L86-91, `characterBatch.ts`): the multipart body gains one text field **`names`** before the file parts: a JSON array of strings, at most `CHARACTER_BATCH.pictures` entries, index-aligned with the **picture** parts in order (a zip part has no entry; its pictures are named by the rule). Each entry trimmed, at most `CHARACTER_NAME_MAX`; an empty entry falls back to `nameFromFileName`, then to `NAME_REQUIRED` as today. A malformed `names` refuses the request before anything is read (`BAD_REQUEST`); a field after the first file part is ignored. The query flags `{ confirmed, en, tr }` stay.
- The app-wide multipart limits (`src/server/app.ts` L82: `fields: 10, fieldSize: 4096`) stay; the batch's `req.parts` options (characterBatch.ts L222) raise only `fields` (a few) and `fieldSize` (16 KiB: 50 Turkish names of 60 characters in JSON fit).
- An adjusted picture arrives as a 512 × 512 PNG made by the browser; it goes through `ingestTemp` and `encodeSquarePicture` like any picture (same geometry, re-encoded to WebP, no metadata). A picture not adjusted is sent as the original file and centre-cropped on the server, which is what the CSS circle previewed. (An adjusted animated WebP becomes a still frame; acceptable, note it in D-244.)
- Budget and limits unchanged: 150 pictures a minute per account (`pictureBudget.ts`), 6 batch requests a minute, `CHARACTER_BATCH` (50 pictures, 90 MB a request, 50 MB a zip, 200 entries, 100 MB unpacked), 8 MB a picture. The page splits its pictures into requests of at most 50 pictures and 90 MB, sent one after another; a `RATE_LIMITED` picture is listed (6.1 step 6). Fix the stale comment at `characterRoutes.ts` L14.
- The single upload `uploadCharacter` stays (API and its tests); the page no longer calls it.

### 6.4 Zip in the browser

`src/client/modules/classPoints/zipEntries.ts`: reads the end-of-central-directory record and the
central directory of a chosen .zip (`File.slice`, no full copy), refuses an encrypted or a ZIP64 archive
as a whole (reason in words), skips folders, `__MACOSX/`, `.DS_Store`, `Thumbs.db` and dotfiles, keeps
only the base name of each entry, inflates `deflate` entries with `DecompressionStream('deflate-raw')`
(stored entries as they are), counts bytes while inflating and stops at the `CHARACTER_BATCH` limits
whatever sizes the zip declares (200 entries, 100 MB unpacked), and returns `File`s that then go through
the same checks as chosen pictures. Nothing is written anywhere. Without `DecompressionStream` the zip is
one row ("A .zip: its pictures are named from their file names") sent as the zip itself. Unit tests
build zips with the dev dependency `jszip` (stored, deflated, a folder, `__MACOSX`, a lying size, an
encrypted flag, more than 200 entries).

### 6.5 Adjust (optional)

- Move the pure maths of `src/client/student/PictureEditor.tsx` (`EditState`, `START`, `ZOOM_*`, `turnedSize`, `scaleOf`, `clampState`, `keyMove`, `pictureMatrix`, `drawInto`) to `src/client/ui/pictureCrop.ts` and re-export them from `PictureEditor.tsx`, so `tests/client/picture-editor.test.tsx` L16 and the student chunk are unchanged.
- A small inline `CircleAdjust.tsx` for the teacher: the circle stage, drag with the pointer, arrow keys to move, a labelled zoom slider, "Done"; no brightness, turns or mirror; its own staff strings. Opening a file as in `AvatarPictureScreen.tsx` L33-41 (`createImageBitmap` with `imageOrientation: 'from-image'`). The exported picture: a 512 × 512 PNG through `drawInto`.
- Default for every picture: the centre crop with no work by the teacher.

### 6.6 Strings

Staff dictionary EN and TR (natural Turkish): the upload texts above, `_one` / `_other` for counts,
`classPoints.character.chosenMark`, `classPoints.character.newMark`, the name-needed and reason
texts (reuse `classPoints.character.batch.reason.*` where they fit). Remove keys that become unused
(and the already unused `classPoints.character.uploadOff`, D-236).

### 6.7 Tests

- `tests/server/class-point-characters-batch.test.ts`: import `nameFromFileName` from the shared file; the naming cases of 6.2 (L69-80 change: `kite_mouse.png` → "Kite mouse", `Reading-Owl.JPG` stays "Reading Owl", the long name is cut at a word boundary so L78 expects at most `CHARACTER_NAME_MAX`); `names` field: per-picture names used, an empty entry falls back, a malformed field refuses before reading, more entries than pictures, a name over 60 characters, a field after the files ignored (CPT-20).
- New `tests/domain/character-names.test.ts`: the whole rule table, Turkish casing.
- `tests/client/character-library-upload.test.tsx` (rewrite): thumbnails appear before the tick; prefilled and "Name needed"; Remove; a too-big and a non-picture file listed with reasons and left out; the button text "Add 5 pictures"; with something missing the button stays focusable, `aria-disabled`, described by the line, and pressing it moves the focus; the upload input `{ confirmed, en, tr }` plus `names`; splitting into requests (51 pictures → 2 requests); the status line takes the focus; "New" marks; object URLs revoked.
- New `zipEntries` tests (6.4) and `pictureCrop` / `CircleAdjust` tests (the exported PNG is 512 × 512; arrow keys move; centre crop by default).
- `tests/client/off-hints.test.tsx` (the uploads-off hint stays).
- `e2e/class-points.spec.ts` CPT-12 @mobile (L548-700): one flow for one picture, three pictures and a zip; the tick by its new text; "Add 3 pictures"; the `/picture-batches?` response; "3 pictures added"; "New" in the library; one "Adjust (optional)" used; axe on the page. Library headings follow the new name rule.

## 7. Item 6: Today's goal and the Class Points box together (D-245, CPT-21)

### 7.1 What happens today (reproduced)

In 3-B (Lesson goals on; demo seed `src/server/seed/history/lessonGoals.ts`), row 2 is
`focus:3 lessonGoal:4 counters:5`. `classPointsBoard` (parked kind) tries `addRowBox(…, onlyBesidePartners)`
beside the counters, then beside the focus; the row's minimum widths are 3 + 3 + 4 = 10, so the room (2)
is under its minimum (3) and it is pushed into `dock`, parked and not drawn. When the goal is switched
on after the box, the "goal wins" block (`effectiveLayout`, L414-429) parks the box. Once the teacher
saves any edit, the auto-parked box is stored in `dock` and from then on reads as "she took it off".

### 7.2 Target

- **Without Today's goal**: unchanged (D-234): row 1 `routine 8 | timer 4`, row 2 `focus 3 | counters 6 | classPointsBoard 3`.
- **With Today's goal and Class Points** (default board): row 1 `routine 5 | timer 3 | counters 4` (the only split: their minimum widths are 5 + 3 + 4 = 12; *built as `routine 5 | timer 4 | counters 3`, with `counters.minW` 3 and `placeMinW` 4: at timer 3 the timer stacked, D-245*), row 2 `focus 3 | lessonGoal 6 | classPointsBoard 3`, row heights unchanged (h3, h1, students h7, dock h1), the student grid keeps its rows. The mockup's sketch (Part 4) leaves the routine out; with the routine on it is the row above.
- The same result **whatever order** the two modules were switched on in.

### 7.3 Model changes (`src/shared/classroomLayout.ts`, no change to `BOX_KEYS` or the stored format)

- `BoxSpec.nextTo` becomes an ordered list of candidates (`nextTo?: readonly { key; w }[]`), replacing `nextToFallback`. `lessonGoal`: `[{ focus, 4 }]`. `classPointsBoard`: `[{ lessonGoal, 3 }, { counters, 3 }, { focus, 3 }]`, so with the counters moved up the box never lands in the timer row.
- A new catalogue field on the box that may give way, e.g. `counters: { …, movesTo: { after: 'core.timer' } }`: "when a box added beside its partners finds no room in this box's row, this box may move right after `after`, in that box's row, at its minimum width or more, taking width from that row (widest first); only if that row has the room; never a new row".
- `rowWidths` generalised to a list of wanted row shapes, each applied only while the row holds exactly those boxes **and they were at default (or previously applied rowWidths) widths**; a teacher's own widths are kept and the widest box gives room (D-234's rule). Shapes: `{ focus 3, counters 6, classPointsBoard 3 }` (today), `{ focus 3, lessonGoal 6, classPointsBoard 3 }`, and on the timer row `{ routine 5, core.timer 3, counters 4 }` (*built as `{ routine 5, core.timer 4, counters 3 }`, D-245*).
- `effectiveLayout`: the "goal wins" eviction (L414-429) is replaced by one **make-room** step used by every row box that is added beside its partners (`lessonGoal` and `classPointsBoard`): try beside the partners; if no room, on a clone move each box of the partner row that has `movesTo`, then try again; commit only if it fits. Only if that fails: `lessonGoal` still wins over a parked-kind box (D-188, the old eviction as the last resort), and `classPointsBoard` is parked (never a new row).
- `migrateLayout` (L182-196) needs **no new reading**: a layout stored before Class Points was on has no `classPointsBoard` and gets it through `effectiveLayout`; a layout that holds it (in a row or parked) is the teacher's. Confirm with tests; add a reading only if a test shows a stored shape that cannot be told apart.
- `src/domain/classroomLayout.ts` `fromDock` ("Show as a box", ~L127) uses the same make-room step instead of `addRowBox(next, key, 2)`, which today makes a new h2 row above the student grid. This is also the way back for a box auto-parked and saved in S45 (7.5).
- Update the catalogue comments (L84-100). `Board.tsx`, `registry.ts`, the server (`classroomLayout/service.ts` only migrates and validates) need no change.

**"Leave the rest untouched" for a stored layout:** the box goes into the teacher's row 2 when it has
room (her own widths, widest gives room). If the row is full (focus | goal | counters), the counters'
move to the timer row is the only other change (it is the owner's arrangement in decision 6); if her
timer row cannot give the counters their minimum, the box is parked and the editor offers "Show as a
box". Nothing else moves, and no row changes height.

### 7.4 Fit (the risk)

D-234 records that the counters in the timer row broke the 40-children floors **for the default board
without the goal** (that board does not change). With the goal on, check:

- `e2e/board-40.spec.ts`: a new block with `lessonGoals` and Class Points on: the box visible in row 2, the counters in the timer row with no overflow, `FLOOR` met at all four `SIZES` (L45-50), with reminder boxes on (`setReminderBoxes`).
- `e2e/lesson-goals.spec.ts` L270-366 again with Class Points on: the routine at 5/12 keeps the six stage names whole on one or two lines (D-200, `fitStepper`) and the Learning-goal stage with a 140-character goal and three topics (D-197) keeps a whole row of cards, EN and TR.
- `e2e/classroom-layout.spec.ts`: add `classPoints` to a combo (its `MODULES` list L30-36 has none) and a goal + Class Points fit check after the "fit with Lesson goals on" test (L348-413).

If a floor falls: first the counters panel's own narrow mode in a tall box (wrapping inside h3 is fine
within its row), then the routine's compact chips (the existing fit modes), then lowering
`counters.minW` to 3 (`routine 6 | timer 3 | counters 3`; it only loosens validation, stored layouts
stay valid). **Never loosen a floor or an assertion.** If none keeps every floor, stop and report the
measurements: that is an owner decision.

### 7.5 Tests

`tests/domain/classroom-layout.test.ts`: L126-149 (`MODULE_BOXES` expectations that assume the box
parked: `focus:3 lessonGoal:4 counters:5`, etc.) rewritten for the new rows; L157-171 property test
(valid, every available box placed, idempotent `effectiveLayout(eff)` equal to `eff`) still passes with
`availableArb` L79; L377-387 "crowded" flips to box in row 2 and counters in row 0, row heights unchanged;
L396-411 "goal wins in either order" becomes "the same board in either order" plus idempotence; its last
line (goal off again) expects a stored layout to keep the counters up and the box in row 2, and no stored
layout to give the default board; L389-395 (give button in the stored dock → parked) and L430-441
(remembered while off) unchanged; L413-428 (fallback beside focus, her own widths) rechecked under the
new candidate order; new: a stored row 2 at her own widths with room, a full one, a timer row with no
room (box parked), `fromDock` with make-room (no new row). `tests/server/classroom-layout.test.ts`
L90-106, `tests/client/manifests.test.tsx` L147-157 and `class-points-feedback.test.tsx` L132-134:
rerun. `e2e/class-points.spec.ts` L321-360 (pre-S45 layout, goal off): unchanged.

**Test site note (not a code change):** layouts saved on the test site since S45 with the goal and
Class Points both on may hold the auto-parked box, which reads as removed by the teacher. Production
(aeb0cc5) has no Class Points keys. After S46 is deployed there, "Show as a box" (now without a new
row) or "Reset layout" in 3-B brings it back; tell the owner.

## 8. Decisions to record

- **D-241** — Classroom cards show the reminder level as a wordless meter (three squares, "!" at the top, the level word for screen readers); teacher screens and reports keep the words. Changes CONVENTIONS L102 ("Card levels show number + pattern + word").
- **D-242** — Class Points on the board card: the total as a corner tag (nothing at 0, the corner kept while the module is on) and the "just got" band over the counter row, absolutely positioned and outside the fit's card shape, so nothing moves; plus fades, minus does not; the + never covered. Refines D-177, D-183, D-220 (placement only; the three places and 30 s stay), D-234 and D-235's mark wording; changes CPT-10 ("total in words").
- **D-243** — Character pictures are circles everywhere; the starter art fits a circle; the chooser marks only the chosen character (tick, "Chosen", accent border).
- **D-244** — One upload flow: thumbnails first, names from file names by a shared rule, optional adjust in the browser, a zip opened in the browser, per-picture names in the batch request, "N pictures added" and "New". Refines D-236 (naming rule, the page). No new dependency.
- **D-245** — Today's goal and the Class Points box share the second row; the counters give way to the timer row through a catalogue rule (`movesTo`), the same in either order; replaces D-234's "goal wins / parked when Today's goal is on" and amends D-188's note.

## 9. Requirements

- **CRD-4** (new): the classroom card shows a counter's level as a meter of three squares (filled = level, "!" at the top), never colour alone, with the level word as its accessible name.
- **CPT-10** (reworded): the board card shows the total as a corner tag (star + number, nothing at 0) and, for 30 seconds, the last change over the counter row (icon, sign and words where they fit); nothing on the card or the board moves; a plus fades, a minus has no sound or animation.
- **CPT-12** (add): pictures are shown as circles; the chooser marks only the chosen character.
- **CPT-20** (new): one upload flow for one picture, many or a .zip: round previews, names from usable file names, "Name needed", optional adjust, reasons for refused files, a button that names its action and a line that says what is missing, "N pictures added" and "New".
- **CPT-21** (new): with Today's goal and Class Points on, the second row holds focus, the goal and the Class Points box, the counters sit beside the timer, in either order of switching on, with the 40-children floors kept; a stored layout gets the box without other changes.

## 10. Docs to update

- `docs/CONVENTIONS.md`: L74 (the batch and naming rule), L102 (level words → meter), L110 (Class points paragraph: the card mark of the total and the minus line → tag and band), L111 (classroom board: marks, the level chip in tight/snug, what is in the card shape; the tag and band are not).
- `docs/EXTENDING.md`: L106 and near L116 (`studentCardAddons`: `cornerTag`, `justGot`, `reservesCorner`), the layout catalogue fields (`nextTo` list, `movesTo`, `rowWidths` list).
- `docs/DECISIONS.md`: D-241 … D-245; a pointer from D-234 and D-236 to the new numbers.
- `docs/REQUIREMENTS.md`: section 9.
- `docs/guides/en/teacher.md` L429-437 (the card shows the total "48 points" → the star tag; the line over the counter row; the meter) and L478-492 (upload), and the same places in `docs/guides/tr/teacher.md` (about L436-437 and L480-490). Guide screenshots: `npm run docs:screenshots` for the board and the give screen (`e2e/docs-screenshots.spec.ts` L436 and L463 change with the goal and the box together); look at every changed picture.
- `docs/design/class-points-mockups/README.md`: the line for `round2-cards-upload.html` (added with this brief).
- `docs/ROADMAP.md`: tick S46 boxes honestly; the real-device checks stay open.

## 11. Done means

- `npm run check` green, `npm run build` passing (student budget), `npm run size:student` looked at.
- e2e run and passing: `board-40`, `class-points`, `class-points-student`, `classroom-layout`, `lesson-goals`, `catalog`, `counters`, `theme-builtins`, `button-groups`, and the visual baseline after looking at the diffs.
- Generic code only: no branch on a class, a theme or a module name in the board (the catalogue says what moves).
- No deploy.

## 12. Open points (not blocking)

- Whether 30 s is right for the plus line too (the mockup's footer question; decision 2 says 30 s for both, built so).
- Turkish phone and Windows screenshot names ("Ekran görüntüsü", "Ekran Resmi") are not in the owner's list; adding them is a small change to the rule if the owner wants it.
- The counters' double-tap notice (meta, `flex-basis: 100%`) still changes a card's height for a moment; it is deliberately outside the card shape and is left as it is.
- Real-device checks: the band read from the back of a real classroom, the fade on the smartboard, a real zip from a teacher's computer and phone, 3-B on the test site after a deploy the owner asks for.
