# Class Points (ClassDojo-like): decisions and build plan

Status: plan, 2026-11-30. Nothing is built. This file replaces `class-points-brief.md` (kept for its
history and background) wherever they disagree. Mockups: `docs/design/class-points-mockups/points.html`
(the 2026-11-29 redesign; `index.html` and `give.html` are the earlier "Class Stars" design).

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
| 5 | Rule 7 limit | A minus shows on a classroom screen in exactly two places: on the child's board card for **30 seconds** ("−1 Did not listen", icon and words, not colour alone), and as a named line in the give screen's "Given this lesson" list until the lesson ends. **No classroom screen ever shows a child's minus history** (not the tapped student card, not the box, not a count). Minus points make **no sound and no animation**. |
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

**Choices this plan makes** (from the mockup page, not asked again; say if any is wrong):

- Undo of a give that reached a step removes that reached step only if it is not yet celebrated on the board, as for achievements.
- The board card's points mark shows the total in words ("48 points"); at 0 it shows "0", which is now a real number and not a failure state.
- A privilege step's text is class-facing (`{ en?, tr? }`, the class's languages).
- An archived character picture can no longer be chosen; children who have it keep it.

## 2. Rule 7 exception (D-220)

The new text, to go into AGENTS.md rule 7 and CONVENTIONS ("Classroom student card", a new bullet
"Class points") in S38a:

> Class points are the one exception: a minus point may appear on a classroom screen, only as it
> happens (on the child's card for 30 seconds and in the give screen's list of this lesson), without
> sound or animation, and never as a history, count or list of a child's minus points. The student
> page never lists minus points. Everything else on classroom screens stays positive-only.

Tests enforce it: a marker scan of every classroom response finds no list of a student's minus events
beyond the current lesson's gives, and the classroom card and student page allow-lists carry no
negative value. D-121, D-154 and CNT-9 get "refined by D-220" notes, not a rewrite.

## 3. Data model

Appended to `src/server/db/schema.ts`; UUIDv7 ids, epoch ms, local dates. Only
`src/server/modules/classPoints/` reads or writes these tables (single-owner test).

| Table | Holds | Notes |
|---|---|---|
| `class_point_rules` | `context_id`, `default_key`, `label_json`, `icon`, `value` (−10..10, ≠0), `sort_order`, `archived_at` | Audited edits. At most 16 active (8 plus, 8 minus) so the give screen stays one screen. |
| `class_point_events` | The ledger: `batch_id` (opId), `context_id`, `lesson_id`, `student_id`, `rule_id`, `value`, label/icon snapshots, `occurred_at`, `local_date`, `given_by`, void columns | Append-only; only the void columns change. Unique `(batch_id, student_id)`. |
| `class_point_resets` | `context_id`, `student_id`, `batch_id` (one batch for a class reset), `at`, `by` | A reset is a row, not a deletion; undoable in the teacher area for 10 minutes. |
| `class_point_steps` | `context_id`, `threshold`, `kind` (`character` / `privilege`), `label_json`, `sort_order`, `archived_at` | A character step links pictures through `class_point_step_pictures`. |
| `class_point_reached` | `context_id`, `student_id`, `step_id`, `reached_at`, snapshots, `celebrated_at`, `seen_at`, privilege state (`owed / planned / done`) and date, `taken_at`, `taken_by`, `take_reason` | **Unique `(student_id, step_id)`**: reached once ever (decision 7). Taking away sets `taken_*`; giving back clears it. |
| `class_point_pictures` | `owner_user_id`, `file_id` → files, `name_json`, `character_id` (optional stage group), `stage`, `starting` (in the starting set), `archived_at` | Per teacher. Bytes go through the avatar picture pipeline (sniff, refuse animated/HEIC, re-encode to a 512 px WebP without metadata); a `files` row owned by the teacher, so backups include them. |
| `class_point_characters` | `owner_user_id`, `name_json` | Optional stage groups. |
| `class_point_choices` | `context_id`, `student_id`, `picture_id`, `chosen_at` | The child's current character in this class+subject. |

**The total** is computed, not stored: the live events after the child's latest reset, in time order,
each step clamped at 0 (decision 6). Because of the clamp it is a running sum, not a plain `SUM`; it is
computed in one pass per class (a class of 40 is a few thousand small rows). A void recomputes from the
reset point, so totals are always the same whichever order the voids came in.

**A step is reached** when a give takes the total to or past its threshold and the child has no row for
it yet. Voids and resets never remove a reached row (decision 10).

## 4. Screens (mockup sections in brackets)

**Classroom**
- **Board cards** (points.html §1): character instead of avatar, the points mark, the 30-second minus line. `studentCardAddons` plus a new card hook for the picture, so the student grid stays one component.
- **Box** (§1): an S strip (4×1) with the last change and the give button; placed by the teacher, dock button by default (so `e2e/board-40.spec.ts` floors stay).
- **Combined give screen** (§2, `give.html`): one dock button "Points and achievements" / "Puan ve başarı"; children, groups, "Everyone here"; plus and minus rule groups; result line with Undo; "Given this lesson". When only one of the two modules is on, only its part shows.
- **Celebration and choosing** (§3): a step reached plays the existing `fanfare` and `celebrate()`; a character step offers "Choose now" / "Later"; a privilege step says "Added to the list". With the class's animation and sound switches and reduced motion.
- **Board celebrates phone gives** (decision 18): the lesson state carries reached rows not yet celebrated; a browser marked as a classroom display (`lib/classroomDevice.ts`) plays them once and sends `classPoints.celebrated`. This is a **recorded exception to the "sound only in the action's path" rule (D-175)**, limited to classroom displays and to rows created by another device; the giving device still celebrates at once.
- **Tapped student card** (§1): points, character, next step, rewards reached. No minus anything.

**Student page** (§4): new screen "My points" / "Puanlarım": total, character and the choice among unlocked pictures, steps with what is next, privileges owed and planned, recent plus points. One celebration the first time it is opened after a step.

**Teacher area** (§5–§9)
- Rules editor (`group: 'setup'`): TR/EN names, icon, value −10..+10, reorder, archive, copy from another class.
- Reward steps editor: thresholds, kind, pictures or privilege text, add more steps.
- My characters (per teacher, in her profile area): upload with the tick, stages, starting set, which classes use a picture, archive.
- Privileges (`group: 'today'`, tile badge = owed count): owed / planned / done.
- Class overview: each child's points, character and rewards; reset a child or the class (the dialog says characters and rewards stay); take away / give back with a reason; history with filters and void.

## 5. Integration with what exists

- **Module shape**: as `class-points-brief.md` section 6 (manifests, lesson state, outbox commands, classroom card item, student page section, reports), with stars → points, reasons → rules, targets → steps, and no jar or periods.
- **Achievements**: the combined give screen replaces the Achievements dock button and panel (D-226). A `classPoints` achievement category with lifetime rules (first point, 50/100/200 plus points earned, first step, a privilege done) comes in S38e; achievements count **plus points only**, so a minus never blocks one.
- **Avatars**: the child's own avatar is untouched; the character is per class+subject and only replaces the avatar on that class's board cards and the tapped card. The upload pipeline is shared with `avatars/pictures.ts` (extract the sharp step into a small helper, no behaviour change).
- **Files and backups**: pictures are `files` rows owned by the teacher; the teacher's data export lists them. When a teacher account is deleted, her pictures stay while a class uses them (as other teacher-made content) — see open points.
- **AI tools**: read-only, through the report section (`reports:read`), pseudonyms while student data is off. Giving, undo, resets and pictures are never offered.
- **Reports**: per student plus and minus counted separately, steps reached `n(v, d)`, privileges done; minus counts visible to the teacher only (hidden from `viewer: 'admin'`). No overall score, no rank, name order.
- **Demo history**: a generator gives plus and minus points in 3-A English, one reset, one privilege planned and done, a starting set of fictional characters (original art).

## 6. Stages

| Stage | Delivers | Size |
|---|---|---|
| **S38a Rules, points and the combined give screen** | Module, tables `rules`, `events`, `resets`; rules editor; `give` / `undo` commands; the clamped total; the combined dock button and screen (replacing the achievements button and panel); the board card points mark and 30-second minus line; the S box; class overview with reset and history/void; the rule 7 exception text and its tests; demo history. | L |
| **S38b Reward steps, privileges and celebrations** | Tables `steps`, `reached`; the steps editor; crossing logic (once ever); celebrations including the board celebrating phone gives; the privileges list and tile badge; take away / give back. | L |
| **S38c Characters** | Tables `pictures`, `characters`, `step_pictures`, `choices`; My characters page with uploads; starting set; choosing on the board; the character replacing the avatar on this class's cards. | L |
| **S38d Student page** | "My points" screen; choosing a character at home; first-visit celebration; student page size budget checked (`npm run size:student`). | M |
| **S38e Achievements, reports, guides** | Achievement category and rules; report section and timeline; AI read through reports; user guides EN/TR. | M |

**Order:** a → b → c, then d and e in parallel. One migration per stage after its final rebase.
**First version for the teacher to try on the test server:** S38a + S38b + S38c (points, minus points,
steps, privileges, characters on the board). The student page and reports follow.

**Hot files** (one stage at a time): `src/shared/modules.ts`, `src/shared/classroomLayout.ts`,
`src/server/db/schema.ts` and `drizzle/`, `src/server/modules/index.ts`, `src/client/modules/index.ts`,
`src/shared/contracts/classroomCard.ts`, `board/StudentCardDialog.tsx`, the student grid card component
(a, c), `src/client/modules/achievements/AchievementsPanel.tsx` and `manifest.tsx` (a),
`src/server/modules/avatars/pictures.ts` (c, helper extraction only), `src/shared/contracts/goals.ts`
(`StudentPageSection`), `src/client/student/sections.tsx` and `nav.ts` (d), `src/shared/achievements.ts`,
`achievements/facts.ts`, `domain/achievements.ts` (e), `en.ts` / `tr.ts`, `areas/staff/en.ts` / `tr.ts`,
`app.css`, `src/client/lib/offlineClassroom.ts`, `e2e/classroom-layout.spec.ts`, `e2e/board-40.spec.ts`,
`e2e/button-groups.spec.ts`, AGENTS.md, `docs/CONVENTIONS.md`, `docs/DECISIONS.md`, `docs/ROADMAP.md`.

## 7. Decisions to record (reserved numbers)

- **D-219** — Class Points: a per class+subject, opt-in module; teacher-defined rules from −10 to +10; a ledger with voids and reset rows; totals computed with a floor at 0; no periods.
- **D-220** — The rule 7 exception for minus points (section 2).
- **D-221** — Reward steps: one ladder per class+subject, character or privilege steps, reached once ever, kept through minus points and resets, taken away only by the teacher.
- **D-222** — Privileges are an owed list the teacher plans and ticks off.
- **D-223** — Characters: a per-teacher picture library (famous people allowed, no real children or private people, the teacher's tick is enough), optional stages, a starting set, the child's choice per class+subject, replacing the avatar on that class's board only.
- **D-224** — The board celebrates a step reached from another device (refines D-175).
- **D-225** — Class points in reports and AI tools: counts without a score, minus counts teacher-only, read-only for AI tools; achievements count plus points only.
- **D-226** — One classroom screen and one dock button give points and achievements.

## 8. Tests (requirement IDs CPT-1 … CPT-14, to add to REQUIREMENTS)

Idempotent give and offline replay; undo window; the clamped total (property test: any order of
gives, voids and resets gives the same total, never below 0); a step reached exactly once, also on
replay, after a void, after a reset; take away / give back; the rule 7 marker scan (no minus history in
any classroom response; no minus on the student page); the board celebrating a phone give once per
display; picture uploads (sniff, size, the tick required, per-teacher ownership, another teacher cannot
read or use them); module off serves nothing; archived class refuses writes; classroom card and student
page allow-lists; `mcp-privacy`; report `meta`; e2e: give plus and minus from the board at 1920×1080
and `@mobile`, the 30-second minus line, a step celebration and choosing a character, the box in
`e2e/classroom-layout.spec.ts`, the `e2e/board-40.spec.ts` floors with characters on.

## 9. Answers of 2026-11-30 (owner, relaying the teacher; quoted)

Teacher (the mockup page's questions): student page "Total only" (no minus list); "(A) for avatar";
starting characters "yes"; where to choose "like mockup now or later"; value range "-10 +10" and the
total does not go below 0; earn a privilege again after a reset "no"; after 200 "teacher can add";
the minus line on a card "30 seconds".

Owner: class jar "gone"; famous people's photos "yep"; the teacher's own tick "hers enough"; the
rule 7 limit "Yes, as drawn"; the board celebrates a phone give "yes".

## 10. Open points (not blocking S38a)

- What happens to a teacher's character pictures when her account is removed while children still use them (proposal: they stay with the classes, read-only, like other teacher-made content).
- The starter rules (proposal: six plus rules and three minus rules in the class's languages, e.g. "Raised hand +1", "Helped a friend +1", "Did not listen −1").
- Box size on her board (S strip proposed; she may move it).
- Real-device checks (smartboard, her phone, a 1280×720 projector) stay open ROADMAP boxes until someone has done them.
