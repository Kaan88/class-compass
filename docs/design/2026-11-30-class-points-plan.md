# Class Points (ClassDojo-like): decisions and build plan

Status: plan, 2026-11-30; reviewed by Fable the same day (what the review changed is in section 11).
S38a is being built. This file replaces `class-points-brief.md` (kept for its history and background)
wherever they disagree. Mockups: `docs/design/class-points-mockups/points.html` (the 2026-11-29
redesign; `index.html` and `give.html` are the earlier "Class Stars" design).

Numbers reserved here: stage **S38** (S38a–S38e), decisions **D-219 … D-226**. Migrations take the next
free number after each stage's final rebase (today 0039).

All names are fictional.

## 1. Decisions

Sources: the teacher's request (Sare, 2026-11-26), the owner's answers (2026-11-29 and 2026-11-30) and
the teacher's answers to the mockup page's questions (relayed by the owner, 2026-11-30). The quoted
answers are in `class-points-brief.md` → "Rethink"; the 2026-11-30 ones are listed in section 9.

| # | Topic | Decided |
|---|---|---|
| 1 | Name | **Class Points / Sınıf Puanları**, unit "point / puan" (her word). Code key `classPoints`. |
| 2 | Scope | Per class+subject (the teaching context), not shared between teachers. Opt-in module (`contextDefault: 'off'`). |
| 3 | Rules | The teacher's own rules, each with a value from **−10 to +10, never 0**; add, edit, archive, reorder, copy from another of her classes. A starter set is seeded. |
| 4 | Minus points | Allowed, and **shown in the classroom** (an owner exception to AGENTS rule 7, limited as in row 5). A minus lowers the total. |
| 5 | Rule 7 limit | "As drawn" on the mockup page. A minus shows on a classroom screen in exactly three places: on the child's board card for **30 seconds** ("−1 Did not listen", icon and words, not colour alone), as the last change in the strip box, and as a named line in the give screen's "Given this lesson" list until the lesson ends (the list holds Undo). **No classroom screen ever shows a child's minus points from before the running lesson, or a count of them** (not the tapped student card, not the box, not "Lesson saved"). Minus points make **no sound and no animation**. |
| 6 | Floor | A total never goes below **0**. A minus at 0 is recorded, the total stays 0. |
| 7 | Reset | Never automatic; no periods. The teacher resets **one child or the whole class**. Characters and rewards reached are kept, and **a reward already reached is not earned again** after a reset. |
| 8 | Reward steps | One ladder per class+subject set by the teacher, the same for every child. Two kinds: a **character step** (opens pictures to choose from) and a **privilege step** (text such as "Sit next to a friend", "Show and tell"). Example ladder: 50 character, 100 privilege, 200 character. **The teacher can add more steps** after the last one; nothing repeats by itself. |
| 9 | Privileges | Reaching a privilege step puts the child on an **owed** list; the teacher plans the day and ticks it off (owed → planned → done). |
| 10 | Keeping rewards | Minus points never take a reached character or reward away. The teacher can **take one away by hand** (with a reason only she sees) and give it back. |
| 11 | Characters | Pictures the **teacher uploads**, one library **per teacher** for all her classes. Optional **stages** (one character in several pictures). Every child picks from a **starting set from the first day**; each character step opens more. The **child chooses**. |
| 12 | Picture rules | Drawings, cartoon characters **and photos of famous people** are allowed; no photos of real children or private people. The teacher's own confirmation tick is enough (no approval). |
| 13 | Where the child chooses | Both: on the board right after the celebration ("Choose now" / "Later"), and later on their own page (as in the mockup). |
| 14 | Character on the board | **Replaces the avatar** on this class's board cards while the module is on (option A); a child who has not chosen yet keeps the avatar. The avatar stays everywhere else. |
| 15 | Student page (opened at home) | Total, character, the steps with what is next, privileges owed. **No minus points listed** ("total only"); recent plus points may be listed (positive things only, as on the rest of the page). |
| 16 | Ranking | None anywhere: name order, never sorted by points, no top N. |
| 17 | PIN | None to give points on the board (as achievements). Rules, steps, characters, resets, take-aways and voids are `teacher` access (PIN-gated in classroom mode). |
| 18 | Celebration from the phone | A step reached through a point given on the teacher's phone **also celebrates on the board**. |
| 19 | Class jar | **Dropped.** |
| 20 | Give screen | One dock button and one screen give points and achievements (the combined screen of `give.html`, "Points" tab instead of "Stars"); plus and minus rules in two framed groups. |
| 21 | Undo and void | Undo on the give screen for 10 minutes takes back the points and anything they just reached. A later void in the teacher area takes back only the points. |

**Where a row is not a quoted answer.** Rows 5 (no sound, no animation), 10 (the reason, giving back)
and 21 come from the mockup page's list "Choices made here", which the owner and the teacher saw and
did not change. Row 17 is the 2026-11-25 answer "no pin", given when points were positive only; it now
also covers minus points (see open points).

**Choices this plan makes** (not asked; say if any is wrong):

- Undo within 10 minutes removes a step the give reached, whether or not it was already celebrated (row 21). The one exception: a privilege the teacher has already ticked **done** stays.
- The 30 seconds apply to plus and minus lines alike on a card (the mockup proposed ten). In the strip box a minus also leaves after 30 seconds; the strip then shows the last plus of the lesson, or nothing. This is tighter than the drawing, which kept a minus in the strip until the next point.
- The board card's points mark shows the total in words ("48 points"); at 0 it shows "0", which is now a real number and not a failure state.
- A privilege step's text is class-facing (`{ en?, tr? }`, the class's languages).
- An archived character picture can no longer be chosen; children who have it keep it.
- A step added or lowered below points some children already have: they reach it at once, without a celebration; the editor says how many before it saves. The same quiet rule holds when a void of a minus or the undo of a reset lifts a total past a step. Only a give celebrates.
- One step per threshold; a step's kind cannot change once a child has reached it (archive it and add a new one).
- A rule's new value counts for points given from then on; points already given keep theirs.
- Minus counts in reports are for the teacher only, hidden from the administrator's view (carried over from the earlier brief; see open points).

## 2. Rule 7 exception (D-220)

The new text, to go into AGENTS.md rule 7 and CONVENTIONS ("Classroom student card", a new bullet
"Class points") in S38a:

> Class points are the one exception: a minus point may appear on a classroom screen, only in the
> lesson it was given in (on the child's card and in the points box for 30 seconds, and in the give
> screen's list of this lesson), without sound or animation, and never as a history or a count of a
> child's minus points. The student page never lists minus points. Everything else on classroom
> screens stays positive-only.

What this means for the responses:

- The polled lesson state carries each child's total, and changes that are less than 30 seconds old with their age (the server leaves older ones out; the client hides a line by its own timer from the moment it got the response, never by comparing clocks). The strip's last plus may stay for the lesson.
- The give screen's list comes from the module's own classroom GET, for the running lesson only. With no running lesson, or after it ended, no classroom response holds a minus line.
- The classroom card item, the "Lesson saved" summary and every dock badge carry no minus value and no minus count. The card item's `total` is a number from 0 up.
- A total that went down is visible on the card as a smaller number. That is part of the decision.

Tests enforce it: a marker scan of every classroom GET finds a minus rule's name only in the lesson
state within 30 seconds of the give and in the running lesson's give list; the classroom card and
student page allow-lists carry no negative value. D-121, D-154 and CNT-9 get "refined by D-220" notes,
not a rewrite.

## 3. Data model

Appended to `src/server/db/schema.ts`; UUIDv7 ids, epoch ms, local dates. Only
`src/server/modules/classPoints/` reads or writes these tables (add them to
`tests/server/single-owner-tables.test.ts`).

| Table | Holds | Notes |
|---|---|---|
| `class_point_rules` | `context_id`, `default_key`, `label_json`, `icon`, `value` (−10..10, ≠0), `sort_order`, `archived_at` | Audited edits. At most 16 active (8 plus, 8 minus) so the give screen stays one screen. |
| `class_point_events` | The ledger: `seq` (a counter per class+subject, the order of the ledger), `batch_id` (opId), `context_id`, `lesson_id` (null outside a lesson), `student_id` (not null), `rule_id`, `value`, label/icon snapshots, `occurred_at`, `local_date`, `given_by`, void columns | Append-only; only the void columns change. Unique `(batch_id, student_id)` and `(context_id, seq)`. |
| `class_point_resets` | `context_id`, `student_id` (not null), `batch_id` (one batch for a class reset), `after_seq`, `at`, `by`, `undone_at`, `undone_by` | A reset is a row, not a deletion (the counter pattern, D-058 and D-175). A class reset writes one row per child in the class today. Undo in the teacher area for 10 minutes sets `undone_*`. |
| `class_point_steps` | `context_id`, `threshold`, `kind` (`character` / `privilege`), `label_json`, `archived_at` (no sort column: the ladder is ordered by `threshold`, S38b) | A character step links pictures through `class_point_step_pictures`. One live step per threshold. |
| `class_point_reached` | `context_id`, `student_id`, `step_id`, `batch_id` (the give that reached it, null when reached quietly), `reached_at`, snapshots, `seen_at`, privilege state (`owed / planned / done`) and date, `taken_at`, `taken_by`, `take_reason` | **Unique `(student_id, step_id)`**: reached once ever (decision 7). Taking away sets `taken_*`; giving back clears it. Only the give screen's undo deletes a row. |
| `class_point_pictures` | `owner_user_id`, `file_id` → files, `name_json`, `character_id` (optional stage group), `stage`, `starting` (in the starting set), `archived_at` | Per teacher. Uploaded through `ingestUpload` with a new file kind (as `teacher_sound`: `uploaded_by_id` is the teacher, no student owner), re-encoded like avatar pictures (sniffed, animated and HEIC refused, a 512 px WebP without metadata). No quarantine: nobody approves. |
| `class_point_step_pictures` | `step_id`, `picture_id` | Unique pair. The service checks the real character step and the picture owner; no SQLite table rebuild to add a step FK. A reach snapshots the linked IDs in `class_point_reached.picture_ids_snapshot_json`. |
| `class_point_characters` | `owner_user_id`, `name_json` | Optional stage groups. |
| `class_point_choices` | `context_id`, `student_id`, `picture_id`, `chosen_at` | The child's current character in this class+subject. Unique `(context_id, student_id)`. |

**The order of the ledger is `seq`**, not a clock. The server gives each event the next number of its
class+subject inside the transaction that accepts it. A give that waited offline gets its number when
it arrives; its `occurred_at` and `local_date` still say when it was given. Clocks tie and drift (the
test clock stands still), a counter does not.

**The total** is computed, not stored: the child's live (not voided) events with `seq` above the
`after_seq` of their latest reset that was not undone, in `seq` order, each step clamped at 0:
`total = max(0, total + value)` (decision 6). Because of the clamp it is a running sum, not a plain
`SUM`; one pure function in `src/domain/` computes it, in one pass per class (a class of 40 is a few
thousand small rows). A void or an undo recomputes from the reset point, so the total depends only on
which events are live, never on the order the voids came in. The client's optimistic patch uses the
same function, so a minus at 0 does not show −1 for a moment.

Examples to test: +5, −10, +3 gives 3 (not −2); voiding the −10 gives 8; voiding the +5 gives 3; a
reset, then +2, then the reset undone gives the old total plus 2.

**A step is reached** (S38b) by one rule, run after every write that can lift a total or change the
ladder: every live step whose threshold is at or below the child's total, and for which the child has
no row, gets a row. Written by a give, the row carries the give's `batch_id` and is celebrated.
Written by anything else (a void of a minus, a reset undone, a step added or lowered) it has no
`batch_id` and is quiet; a privilege still goes on the owed list. A minus can never reach a step.
Voids and resets never remove a reached row (decision 10). The give screen's undo takes the batch's
events out and then looks at each row the give reached: the row stays (only its `batch_id` is
cleared, so it is no longer celebrated, and a planned privilege keeps its date) when replaying the
child's history without that give would still have reached the step, that is, the highest running
total across the whole history (every reset segment counted, voided events left out) is at or above
the threshold; otherwise the row is deleted, even if the teacher had taken the reward away, so the
step can still be earned legitimately later. A privilege already done stays whatever the total. A
child who has left the class keeps the row. If the undone give was itself a minus, the totals it
lifts reach any steps below them quietly. (Built and reviewed in `src/domain/classPoints.ts`,
`undoReached` with `classPeaks`; 2026-11-30.)

**Erasure and history.** Every table with a student has a not-null column named `student_id`, so
the generic student erasure deletes the rows. Each one is added to `ENROLMENT_HISTORY_TABLES`
(`import/service.ts`; `tests/server/import-review.test.ts` fails otherwise).

## 4. Screens (mockup sections in brackets)

**Classroom**
- **Board cards** (points.html §1): character instead of avatar, the points mark, the change line for 30 seconds. `studentCardAddons` plus a new card hook for the picture, so the student grid stays one component. At 1280×720 and on a phone the line is the icon and "−1"; the rule's words are in the strip.
- **Box** (§1): an S strip (4×1) with the last change and the give button; placed by the teacher, dock button by default (so `e2e/board-40.spec.ts` floors stay). Catalogue entry `classPoints: spec('classPoints', { defaultPlace: 'dock', minW: 4 })`.
- **Combined give screen** (§2, `give.html`): one dock button "Points and achievements" / "Puan ve başarı"; children, groups, "Everyone here"; plus and minus rule groups; result line with Undo; "Given this lesson". When only one of the two modules is on, only its part shows, under that module's name. How to build it is in section 5.
- **Celebration and choosing** (§3): a step reached plays the existing `fanfare` and `celebrate()`; a character step offers "Choose now" / "Later"; a privilege step says "Added to the list". With the class's animation and sound switches and reduced motion. Several children at once: one after another. (Superseded by D-224: one card and one fanfare for the whole give.)
- **Board celebrates phone gives** (decision 18): the lesson state carries the rows reached in this lesson in the last two minutes, each with its age and the key `batchId + studentId + stepId`. Every browser that has this lesson's board open plays a key once: the giving browser in the path of the tap (it knows the key before the server answers), the others when the poll brings it. Played keys are remembered in `sessionStorage`, so a reload does not play again, and a board opened later in the lesson stays quiet. No command and no "which device is the board" flag is needed. (`lib/classroomDevice.ts` cannot be used for this: every browser that opens the classroom route is marked, the teacher's phone too, and it is a hint for the sign-in page only.) This is a **recorded exception to "a cue plays only in the action's path, never from polled state"** (CONVENTIONS → "Sound and celebrations", D-110 and D-175), limited to a step reached in the running lesson.
- **Tapped student card** (§1): points, character, next step, rewards reached. No minus anything.

**Student page** (§4): new screen "My points" / "Puanlarım": total, character and the choice among unlocked pictures, steps with what is next, privileges owed and planned, recent plus points. One celebration the first time it is opened after a step. A reward the teacher took away is not listed and her reason is never sent.

**Teacher area** (§5–§9)
- Rules editor (`group: 'setup'`): TR/EN names, icon, value −10..+10, reorder, archive, copy from another class. The editor says "The class sees this" beside a name.
- Reward steps editor: thresholds, kind, pictures or privilege text, add more steps.
- My characters (per teacher, in her profile area): upload with the tick, stages, starting set, which classes use a picture, archive.
- Privileges (`group: 'today'`, tile badge = owed count): owed / planned / done.
- Class overview: each child's points, character and rewards; reset a child or the class (the dialog says characters and rewards stay); take away / give back with a reason; history with filters and void.

## 5. Integration with what exists

- **Module shape**: as `class-points-brief.md` section 6 (manifests, lesson state, outbox commands, classroom card item, student page section, reports), with stars → points, reasons → rules, targets → steps, and no jar, no periods, no `showOnBoard` / `giveFromDisplay` / `deductions` settings. Where section 6 says a classroom response never holds a negative value, section 2 of this file applies instead.
- **Commands**: `classPoints.give` `{ contextId, lessonId, studentIds[1..40], ruleId, givenAt }` and `classPoints.undo` `{ contextId, lessonId, batchId }`, both through `lessonForCommand`; `batch_id = meta.opId`; a repeated opId changes nothing. The give refuses an archived rule and a child not in the class today, and is rate-limited. Undo: the same teacher, within 10 minutes. A give outside a lesson (teacher area) is a `teacher` endpoint with a client `batchId` (D-074). **Deferred (Astra review 2026-11-30): not built in S38a; points are given only from a running lesson. It needs its own decision (PIN, offline, who may give) before it is built.**
- **Lesson state**: the contributor's `stamp` must change on a give, a void, an undo, a reset and its undo, and a rule edit (for example the highest `seq`, the newest `voided_at`, the newest reset `at` / `undone_at`, the newest rule change). `endedBody` is a pure read. Starter rules are seeded by a write (when the module is first opened in the teacher area or by the first classroom GET), never inside the lesson state build.
- **Achievements and the one dock button (D-226)**: the combined screen replaces the Achievements dock button and panel in a class where Class Points is on. Constraints: the box key `achievements` stays in `BOX_KEYS` (a stored layout with an unknown key is invalid and falls back to the default board); boards and the registry never name a module; a client module does not import another module's files; a class with only Achievements on works as before. A way that meets them: a `DashboardSlot` may name a slot it merges into (`mergesInto: 'classPoints'` on the achievements slot; the registry leaves a slot out while its target is on for the class), and a client manifest hook for give-screen tabs (`giveTabs`) through which Achievements offers its panel as the second tab. Record the hooks in EXTENDING. A `classPoints` achievement category with lifetime rules (first point, 50/100/200 plus points earned, first step, a privilege done) comes in S38e; achievements count **plus points only**, so a minus never blocks one.
- **Avatars**: the child's own avatar is untouched; the character is per class+subject and only replaces the avatar on that class's board cards and the tapped card. The picture step is shared with `avatars/pictures.ts` (extract the sharp step into a small helper, no behaviour change).
- **Pictures, files and backups (S38c)**: pictures are `files` rows uploaded by the teacher; they are in backups and in the administrator's full export like other files, and never in a per-student export. There is no per-teacher export. An account is deactivated, never deleted, so a deactivated teacher's pictures stay where children chose them (see open points). A picture is served only by the module's own route: to the owner, to the classroom session of a class+subject of the owner, and to a student of such a class+subject; anything else answers 404. The upload is behind an administrator media switch, as every other picture upload is (CONVENTIONS → "Module gating"). A picture is never offered to AI tools, the Super Speakers board or any public page.
- **AI tools**: read-only, through the report section (`reports:read`), pseudonyms while student data is off. Giving, undo, resets and pictures are never offered. No S38a–d endpoint declares `mcp`.
- **Reports**: per student plus and minus counted separately, steps reached `n(v, d)`, privileges done; minus counts visible to the teacher only (hidden from `viewer: 'admin'`). No overall score, no rank, name order.
- **Demo history**: a generator gives plus and minus points in 3-A English, one reset, one privilege planned and done, a starting set of fictional characters (original art; S51 replaced it with the owner's picture set of 24 singles and 12 staged characters, D-302 to D-304). Each stage adds its own part.

## 6. Stages

| Stage | Delivers | Size |
|---|---|---|
| **S38a Rules, points and the combined give screen** | Module, tables `rules`, `events`, `resets`; rules editor and starter rules; `give` / `undo` commands; the clamped total; the combined dock button and screen (replacing the achievements button and panel); the board card points mark and the 30-second change line; the S box; the classroom card item with the total only; class overview with reset and history/void; the rule 7 exception text and its tests; demo history. | L |
| **S38b Reward steps, privileges and celebrations** | Tables `steps`, `reached`; the steps editor; the reached rule (once ever, quiet or celebrated); undo removing a reached step; celebrations including the board celebrating phone gives; the privileges list and tile badge; take away / give back; next step and rewards on the classroom card. | L |
| **S38c Characters** | Tables `pictures`, `characters`, `step_pictures`, `choices`; My characters page with uploads; starting set; choosing on the board; the character replacing the avatar on this class's cards. | L |
| **S38d Student page** | "My points" screen; choosing a character at home; first-visit celebration; student page size budget checked (`npm run size:student`). | M |
| **S38e Achievements, reports, guides** | Achievement category and rules; report section and timeline; AI read through reports; user guides EN/TR. | M |

**Order:** a → b → c, then d and e in parallel. One migration per stage after its final rebase.
**First version for the teacher to try on the test server:** S38a + S38b + S38c (points, minus points,
steps, privileges, characters on the board). The student page and reports follow.

**S38a stands alone.** It needs no step, picture or student page piece: no `reached` rows, no
celebration, nothing in `StudentPageSection`, no report section. It must already have `seq` on events
and `after_seq` / `undone_*` on resets, so S38b adds tables and rebuilds none.

**Hot files** (one stage at a time): `src/shared/modules.ts`, `src/shared/classroomLayout.ts`,
`src/server/db/schema.ts` and `drizzle/`, `src/server/modules/index.ts`, `src/client/modules/index.ts`,
`src/client/modules/types.ts` and `registry.ts`, `src/server/modules/import/service.ts`
(`ENROLMENT_HISTORY_TABLES`), `tests/server/single-owner-tables.test.ts`,
`src/shared/contracts/classroomCard.ts`, `board/StudentCardDialog.tsx`, the student grid card component
(a, c), `src/client/modules/achievements/AchievementsPanel.tsx` and `manifest.tsx` (a),
`src/server/modules/avatars/pictures.ts` and `src/shared/contracts/files.ts` (c),
`src/shared/contracts/goals.ts` (`StudentPageSection`), `src/client/student/sections.tsx` and `nav.ts`
(d), `src/shared/achievements.ts`, `achievements/facts.ts`, `domain/achievements.ts` (e), `en.ts` /
`tr.ts`, `areas/staff/en.ts` / `tr.ts`, `app.css`, `src/client/lib/offlineClassroom.ts`,
`e2e/classroom-layout.spec.ts`, `e2e/board-40.spec.ts`, `e2e/button-groups.spec.ts`, AGENTS.md,
`docs/CONVENTIONS.md`, `docs/EXTENDING.md`, `docs/DECISIONS.md`, `docs/ROADMAP.md`.

## 7. Decisions to record (reserved numbers)

- **D-219** — Class Points: a per class+subject, opt-in module; teacher-defined rules from −10 to +10; a ledger ordered by a counter, with voids and reset rows; totals computed with a floor at 0; no periods.
- **D-220** — The rule 7 exception for minus points (section 2).
- **D-221** — Reward steps: one ladder per class+subject, character or privilege steps, reached once ever, kept through minus points and resets, taken away only by the teacher; reached quietly when not by a give.
- **D-222** — Privileges are an owed list the teacher plans and ticks off.
- **D-223** — Characters: a per-teacher picture library (famous people allowed, no real children or private people, the teacher's tick is enough), optional stages, a starting set, the child's choice per class+subject, replacing the avatar on that class's board only.
- **D-224** — The board celebrates a step reached from another device (an exception to the D-110 / D-175 rule on cues from polled state).
- **D-225** — Class points in reports and AI tools: counts without a score, minus counts teacher-only, read-only for AI tools; achievements count plus points only.
- **D-226** — One classroom screen and one dock button give points and achievements.

## 8. Tests (requirement IDs CPT-1 … CPT-14, to add to REQUIREMENTS)

Idempotent give and offline replay; undo window; the clamped total (property test: the total depends
only on the set of live events and resets, is never below 0, and equals the worked examples of
section 3); a step reached exactly once, also on replay, after a void, after a reset, after an undo
and a second give; a step added below existing totals is reached quietly; take away / give back; the
rule 7 marker scan (section 2; no minus on the student page); the board celebrating a phone give once
per browser and not after a reload; picture uploads (sniff, size, the tick required, per-teacher
ownership, another teacher cannot read or use them); module off serves nothing; archived class refuses
writes; student erasure removes the rows; classroom card and student page allow-lists; `mcp-privacy`;
report `meta`; e2e: give plus and minus from the board at 1920×1080 and `@mobile`, the 30-second minus
line, a step celebration and choosing a character, the box in `e2e/classroom-layout.spec.ts`, the
`e2e/board-40.spec.ts` floors with characters on, a class with only Achievements on, a class with both.

## 9. Answers of 2026-11-30 (owner, relaying the teacher; quoted)

Teacher (the mockup page's questions): student page "Total only" (no minus list); "(A) for avatar";
starting characters "yes"; where to choose "like mockup now or later"; value range "-10 +10" and the
total does not go below 0; earn a privilege again after a reset "no"; after 200 "teacher can add";
the minus line on a card "30 seconds".

Owner: class jar "gone"; famous people's photos "yep"; the teacher's own tick "hers enough"; the
rule 7 limit "Yes, as drawn"; the board celebrates a phone give "yes".

The rule 7 question the owner answered read: "is it limited to the last change on a card and the
strip, as drawn here, with no list of a child's minus points on any classroom screen?" The give
screen's "Given this lesson" list with minus lines was drawn on the same page (§2).

## 10. Open points (not blocking S38a)

- **Minus points without a PIN.** "No pin" was answered for positive stars. On an unlocked smartboard a child can now tap a minus onto a classmate. Recommendation: keep no PIN (the teacher asked for ClassDojo's speed, Undo is there, every give is in the history with who gave it), and ask the owner once before the test server try-out.
- **The school cannot see or remove a teacher's character pictures.** The tick is hers alone (decided), but the school answers for what its screens show children, and a famous person's photo or a film character can bring a complaint (personal data of a real person, copyright). Recommendation for S38c: the tick's text names both ("no real child or private person; I may use this picture in my class"); an administrator can list and remove any character picture (audited), without approving anything beforehand; the upload sits behind an administrator media switch.
- **A deactivated teacher's pictures** while children still use them (proposal: they stay with the classes, read-only; an administrator can remove them).
- **Minus counts in reports**: teacher-only is this plan's choice. Should the administrator see them, and should an AI tool acting for the teacher get them? Recommendation for S38e: administrator no, AI tools no (leave the minus column out for an `mcp` actor).
- The starter rules (proposal: six plus rules and three minus rules in the class's languages, e.g. "Raised hand +1", "Helped a friend +1", "Did not listen −1").
- Box size on her board (S strip proposed; she may move it).
- Real-device checks (smartboard, her phone, a 1280×720 projector) stay open ROADMAP boxes until someone has done them.

## 11. What the Fable review changed (2026-11-30)

- Decision 5 and section 2: the exception has three places, not two. The strip box was part of the owner's question and was missing; the wording "never a list" contradicted the give screen's list.
- Undo: the earlier text kept a reached step once it was celebrated ("as for achievements"). The giving screen celebrates at once, so Undo would never have removed a step, against decision 21; achievements have no such rule either.
- The ledger is ordered by `seq`, resets hold `after_seq` and `undone_*` (it was "time order").
- One rule says when a step is reached, including the cases the plan left out: a void of a minus, a reset undone, a step added below existing totals.
- The board's celebration of a phone give no longer uses `lib/classroomDevice.ts` (it marks every device that opens the classroom) or a `celebrated` command; `celebrated_at` is gone from `reached`.
- Files: there is no teacher data export and no account deletion; pictures go through `ingestUpload` with their own file kind and route, behind a media switch.
- The combined dock button: constraints and a way to build it without breaking stored layouts.
- New choices and open points are marked as such in sections 1 and 10.
