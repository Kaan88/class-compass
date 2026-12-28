# Making a picture theme with an assistant: walkthrough and acceptance scenario

**Status:** design preparation, 2026-12-26; the parts about today were brought up to date with S58a on 2026-12-28 (the
recolour packages of D-338, on its branch and not deployed yet). Nothing here is built, decided or approved by this file. The rules come from the [stage brief](2026-12-03-theming-2-stages.md) (S58 to S62) and, where
it is silent, the [merged design](2026-12-02-theming-2-design.md). Points neither settles are in section 6.

**Gate update (owner, 2026-12-26).** The owner has reviewed the six themes and approved proceeding with the
test-site switchover, not a production deploy. S59 still waits until S58b is deployed on test;
S61 needs S59 and S60, S62a needs S59, S62b needs S61 and S62a.

**Full-package acceptance (owner request, not yet verified).** From the in-app Assistant and from an authorized
MCP client, create a complete fictional theme, not just a recolour. Set its supported visual fields and artwork,
and give it an original sound identity. Author the package's `sounds` settings and event-specific cue overrides;
do not just select the base theme's sound or promise an audio file. Validate every supported event's resolved cue
against the existing duration and loudness limits. Preview a chosen cue by explicit action and respect mute and
the event's sound switch. Submit the draft, have an administrator approve the exact revision, export it and import
it into a fresh test installation. Compare the visual manifest, picture slots and resolved cues to the approved
revision; fail on a silently lost override or fallback to base art or sound in an authored slot. Also exercise an
over-limit cue: it must not be publishable. Existing synthesized cues are the first supported format; packaged
audio recordings are a separate S64 listening decision, not a prerequisite for assistant-authored sounds.

## 1. What works now, and what does not

| Step | Now (recolour packages, since S58a) | After S59, S61, S62 (pictures) |
|---|---|---|
| Design and check a package | Chat and MCP: `theme_schema`, `validate_theme`, `preview_theme`. Chat only: `read_theming_guide` | Same tools on format v2 (S62a) |
| Art | All pictures come from the base: scene, mascot with its name, illustrations, pattern, moving pictures. `art`, `scene`, the old `frame` and `ambient` in a file are left out with a warning | Own pictures per slot |
| Frame and level | `outline` (presets and numbers) and `level`; left out, they are the base's | The same |
| Sound | `sounds` settings and hand-made cues per event (`overrides`), kept exactly through draft, preview and export | The same; recordings are a separate decision (S64) |
| Make a picture | **No screen or tool.** S60 has only the connection, the teacher switch, the budgets and "Test pictures" | Slot grid (S61); `theme_build_*`, `theme_art_generate` (S62b) |
| Save | `import_theme_draft`: a **draft** | `theme_build_submit`: a pending revision |
| See it | `preview_theme` is **text only**. Real preview: the chat's **Preview theme** button, or Admin → Themes | Adds every level, board and phone size |
| Change a saved draft | Only an administrator (**Replace the saved theme**). The same key again is `THEME_KEY_TAKEN` | A new revision |
| Put it live | An administrator presses **Enable**. No tool can | An administrator publishes one exact revision, with the tick |

**Who may do it now**
- **Teacher, in the chat:** the chat and "AI tools" must both be on, with a ready chat connection. The teacher
  confirms the draft on a card. At most 5 drafts wait per teacher and 10 from all teachers.
- **Teacher, over MCP:** "AI tools" on and a token with `themes:draft`. The teacher can also use `export_theme`, but
  has no real preview: only an administrator can open the saved draft.
- **Administrator:** the same with `themes:write`, plus `list_custom_themes`, import, replace, enable and delete.

**A draft from before S58a does not last.** On each site the first start with S58a deletes every stored package and draft
and ends the waiting chat cards (D-337). A draft made after that stays.

## 2. The fictional brief

> **Tide Pool Morning** / *Gelgit Havuzunda Sabah*, key `tidepool-morning`, base `deepsea`. A quiet rock pool just
> after sunrise. Sand, soft teal and a little coral. Mascot: a small round hermit crab with a cream spiral shell, two
> short eye stalks and one coral claw larger than the other. No writing, no flags, no people.

It names no person, school, class or place.

**First picture set: 8 pictures.** Five mascot poses (all or none), `scene.back`, `pattern` and `frame.cornerAccent`;
`scene.strip` is a crop of the scene. Filling every slot takes up to 29 pictures, more than the default 20 a day per
person, so a full theme needs at least two days or a higher limit.

## 3. Walkthrough

### 3.1 Today: a recolour on Deep Sea

1. Ask: "Make a calm tide pool theme from Deep Sea. Sand, soft teal, a little coral."
2. The assistant reads the example `deepsea` (chat: `read_theming_guide`; MCP: `export_theme` or the example resource),
   then changes the key, both names and the colours.
3. `validate_theme` until there are no errors. Notes are allowed. `TILE_LEFT_OUT` is likely here: with sand-coloured cards
   Deep Sea's picture in the top bar does not fit, and a pattern or texture the text could not be read on is left out too;
   that place is then plain. `SCRIM_DEFAULT` only says that `scene-scrim` was not set.
4. Chat: `import_theme_draft` shows a card. Press **Preview theme**, look, then **Yes**. MCP: the tool saves the draft
   when called; the app shows no card, so the AI app's own confirmation is the only one.
5. Administrators get a notice and one email. One of them opens the draft, looks, then presses **Enable** or **Delete**.
6. The teacher hears the decision and, if it was enabled, chooses the theme in Class settings.

Result: Deep Sea in the new colours, with its reef scene, its turtle Deniz, its illustrations and its wavy frame (or an
`outline` of the package's own). The pictures keep their own colours. No rock pool and no hermit crab: the assistant must
say so and never promise pictures. Hand-made cues in `sounds.overrides` are allowed today and are checked for length and
loudness.

### 3.2 Planned: the same brief with its own pictures

| # | Step | Tool or screen (proposed unless marked) | Stage |
|---|---|---|---|
| 1 | Colours, names, frame, level | `theme_schema`, `validate_theme` (exist; move to v2) | S62a |
| 2 | Slot sizes and prompt rules | `theme_art_guide` | S62b |
| 3 | Start the build: manifest, style note, one plain subject line per slot | `theme_build_start` (a card) | S62b |
| 4 | One picture first: `mascot.idle`. The person sees the exact prompt, model, count and budget left | `theme_art_generate`, or **Generate** in the slot grid | S62b / S61 |
| 5 | **Use this mascot** or **Try again**. Nothing else is made before this | Card or build page | S61 / S62b |
| 6 | Approve the other seven; they run in the background | One card, then `theme_build_status` | S61 / S62b |
| 7 | Preview at Calm, Balanced and Full, on board and phone | Build page | S59 / S61 |
| 8 | Change one slot if needed | `theme_build_update`, then `theme_art_generate` | S62b |
| 9 | Submit | `theme_build_submit`, `notifyThemeApproval` (helper exists) | S62b / S59 |
| 10 | Look at every picture, tick, publish or reject | Admin → Themes, a person only | S59 / S61 |

Over MCP, a paid step waits for the account holder's approval in the app (merged design 3.3). No tool publishes.

## 4. Acceptance scenario with the fake provider

**Setup.** `tests/ai-fake.ts` serves the chat and the pictures; `script()` in `tests/assistant-fake.ts` plays the model.
Fictional accounts: an administrator, Teacher A and Teacher B. One class uses Explorer. Limits stay at 150 a month,
20 a day and 60 a build. The administrator passes "Test pictures" (2 pictures), then turns the teacher switch on.
Every switch is restored in `finally`.

| # | Action | Expected | Teacher A today / month / build |
|---|---|---|---|
| 1 | A sends the brief in chat; the model calls `theme_build_start` | A card. Nothing is stored or sent to the picture endpoint before Yes | 0 / 2 / 0 |
| 2 | A approves the first mascot | One picture request. Its prompt is the one shown, with no user, school or class identifier | 1 / 3 / 1 |
| 3 | A accepts it and approves the other seven; the fake crops one | One automatic retry (`ART_CROPPED`), counted; eight usable pictures | 9 / 11 / 9 |
| 4 | A previews, then submits from chat | Revision 1 waits. One notice and one email per administrator. The class still shows Explorer; the picture route answers 404 | 9 / 11 / 9 |
| 5 | A and B try to publish, in the app and by tool | The app refuses (403); no such tool exists | no change |
| 6 | The administrator looks at every picture, ticks and publishes revision 1 | One audit entry naming the revision; A hears the decision; the theme can now be chosen | no change |
| 7 | A chooses it for the class; then, over MCP (`themes:draft`, `themes:generate`), asks for a new `pattern` | The request waits in the app; nothing is sent until A approves it there, then one picture | 10 / 12 / 10 |
| 8 | A submits over MCP | Revision 2 waits. The class still shows revision 1. Results hold no token, link token or picture bytes | no change |
| 9 | The administrator rejects revision 2 | Revision 1 stays live; A hears the decision | no change |

The scenario passes only if every captured request went to the fake, and none held the marker names planted in the
notes, attachments, style note, subject lines, and theme name and description.

**Fake work needed first.** The fake answers every picture request with the same opaque 64 × 64 blue square. It needs
answers per slot: clean cut-out, cropped, opaque background, with writing, seamless tile, and a time-out after acceptance.

## 5. Expected results for the hard cases

"Exists" means S60's code already behaves this way; the rest is for the named stage to build and test.

**Teacher switch off**

| Case | Expected |
|---|---|
| A teacher asks for a picture (chat, MCP or grid) | Refused with `AI_PICTURES_TEACHERS_OFF` (check exists). No paid card, no request, nothing counted. `themes:generate` on the token changes nothing |
| The same teacher designs a theme without new pictures | Still works: check, preview, draft |
| An administrator asks | Works if the picture connection is ready and tested |
| The switch goes off after approval, before a slot is sent | That slot is refused at dispatch; finished pictures stay in the build; a call already sent stays counted |
| "AI tools" is off, the teacher switch on | Chat and MCP are closed; the slot grid still works |
| The teacher has a connection of their own | Never used for pictures (exists) |

**Upload privacy**

| Case | Expected |
|---|---|
| A picture attached in the chat | Refused, as now: only .json, .txt and .md |
| A teacher uploads into a slot | Refused; only an administrator may, with the attestation |
| An administrator uploads a `pattern`, then someone asks the assistant about the theme or for another picture | The upload's bytes, sha and address appear in no tool result, chat message, reference picture, reviewer input or provider request |
| A student, staff, school or class name in a subject line, style note or theme name that reaches a prompt | `NAME_IN_PROMPT` in both student-data modes. Nothing sent or counted; the answer names the field, not the person |

**Budget and retry**

| Case | Expected |
|---|---|
| A month, day or build limit is reached | `AI_PICTURES_MONTH_LIMIT`, `_DAY_LIMIT` or `_BUILD_LIMIT`. Nothing sent or counted (exists). Finished slots are kept |
| The provider refuses with an HTTP error, or the request never left | The picture is given back, on the day it was counted (exists) |
| A time-out after sending, or a safety block inside a normal answer | Stays counted as "cost uncertain" (rule exists) |
| `BLOCKED` | No automatic retry, no other provider; a person rewrites the subject line |
| A picture fails a check | At most two automatic retries per slot, each counted, then "needs a person" |
| Writing found by OCR | A warning for the person (S61), not an automatic paid retry |
| The server restarts during a build | No paid call is sent again; the person chooses **Try again**, a new counted picture |

**Revision changes**

| Case | Expected |
|---|---|
| A slot changes after submit | A new revision; an earlier look or tick does not carry over |
| The administrator has revision 2 open while revision 3 arrives | Publishing acts on revision 2 exactly or is refused; it never publishes unseen pictures |
| A draft that still waits is changed | No second email for the same wait (rule exists) |
| A live theme gets a pending revision | Classes keep the published one; pending pictures are 404 to the public |
| The theme is disabled | Classes show the default theme; its pictures answer 404 |

Today there are no revisions: **Replace the saved theme** on an enabled theme goes live at once.

## 6. Open points for the stage builders

None is decided here.

1. **Empty slots (S59).** Today's recolour packages take every picture from `base` (D-338). The merged design takes a missing slot from `base`; D-320 says an empty slot is plain and is
   never filled from another theme. A theme with only 8 pictures depends on the answer.
2. **Where a teacher works (S61).** The brief lets an allowed teacher build, but its only named screen is
   `routes/admin/ThemeBuild.tsx`. The preview and the MCP approval need a place a teacher can open.
3. **Rejecting a revision (S59).** Today "declined" means the theme was deleted, and `readThemeDecision` knows only
   `theme.enable` and `theme.delete`. Rejecting revision 2 must not delete a live revision 1.
4. **Names that are also words (S61).** The current name filter matches most name parts in lower case too. With a
   student called Deniz, the Turkish word *deniz* (sea) would be refused in a sea theme, and Deep Sea's own mascot is
   called Deniz. The refusal text needs to help the teacher.
5. **Switch off, build finished (S61/S62b).** May a teacher still start or submit a build that needs no new picture?
6. **Uploaded slots in tool results (S62a).** May a tool say "this slot was filled by a person", without the picture?
7. **Old wording (S58b).** THEMING.md still has sections about drawn scenes and frames, under a note that they are
   history. The `design_theme` prompt and the MCP server instructions say only administrators may save
   a draft; teachers with `themes:draft` can too.
