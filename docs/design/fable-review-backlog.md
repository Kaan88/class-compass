# Fable review backlog

Work that reached main without a review by Fable, kept so a Fable session can review it when the
usage limits allow (owner, 2026-11-30: "keep a history for fable to review later"). Until then the
work is built by a Sonnet worker (effort high) and reviewed by an Opus reviewer (effort high,
read-only).

When Fable has reviewed an item, move it to "Reviewed" with the date and the fix commits, and change
the stage's ROADMAP note (for example "a Sonnet worker, an Opus review; Fable review 2026-12-…").

## How to review an item

Check out the commit range, read the stage's brief (`docs/design/2026-11-30-class-points-plan.md` for
S38), AGENTS.md and `docs/CONVENTIONS.md`, then look for correctness bugs, broken project rules
(privacy, access classes, outbox commands, i18n, tokens) and claims in docs or the ROADMAP that the code
does not back.

## Waiting for a Fable review

| Item | Commits | Built by | Reviewed by | Notes |
|---|---|---|---|---|
| S63a Flag pictures (Theming 2; no migration) | `ace5aa4e`, `985d443c`, `72e87bfb`, `5f118db4` (hashes before the rebase onto main; the pushed commits keep these subjects) | Claude builder | first Claude review: 11 findings, 2 of them high or medium; the written list was lost before fixing, so the fixes in `72e87bfb` were rebuilt from the partial work and not checked finding by finding against it. Second Claude review: 12 findings (2 medium, 10 low), checked one by one and fixed in `5f118db4`. Third Claude review (correctness and UI/accessibility gate lenses): passed, no high or medium, five lows left open (listed in Notes) | First-round fixes (as rebuilt): no fold shadow on the star and half shadow on the emblem's white (the star read as grey beside the crescent), review sheets drawn by Chromium at 1536×703 and 1.25 DPR with the file `flagPicture()` picks, review folder refused inside the repository and the main checkout, `--mockups` required, emblem position tested through the wave, all six files checked against the script, docs honest that the usage rules await a person's reading of the regulation (a blocker for S63b). Second-round fixes: the blocker now also stands in the S63b section and its row of the stage table, D-349 no longer claims a ROADMAP box that does not exist yet, a CONVENTIONS line for the flag usage rules, the celebration rule (a flag appears and goes without a transition), the star's tilt with the cloth stated and tested (at most 12°), a hairline and stronger tube shade on the sleeve, strict command line (a missing value or mockup stops the run), the review folder check no longer accepts `<root>/..name`, the Explorer sheet without the band picture and with captions, the star test selects the star's own pixels. Fable: judge whether the 12° tilt is acceptable for a national flag or the wave should be damped over the emblem. Open: that reading, the owner's verdict on the sheets, the projector check. Lows left open by the third review: (1) D-349 states two geometry readings of the law's table as settled (E measured between the hoist-side points of the two circles; L = 1.5 G as the red field without the sleeve M), so the person who reads the regulation for S63b should be asked to confirm them too (a different reading moves the star or changes the length by about 2 %); (2) `tests/scripts/flag-pictures.test.ts` allows an average difference of 0.05 per channel between the committed files and a fresh render, although they are identical, so a small neutral hand edit would pass (require exact equality); (3) the regulation reading and the projector check need their own open S63a ROADMAP boxes in S56a's Theming 2 section (the integration adds a short S63a section with them until S56a lands); (4) the Strawberry Milk review sheet still puts the wave flag in the top bar at 1536×703, where the band is plain for every theme (move it or say so in the caption, and note that a flag in the band stays outside the edge fades); (5) on `flags-1to1.png` the label "flat master (not shipped) 96" is clipped by its 200 px cell. |
| S56f Simple look (Theming 2; migration generated at the merge, `s56f_simple_look`) | the `S56f:` commits on main (`095c9df8`, `0259d8c4`, `d41122de`, `ecfe856b` before the rebase onto main; the pushed commits keep their messages; plus the backlog, migration and rebase commits) | Claude (Opus 5.5 subagents) | Claude reviewers (correctness, UI and accessibility gate); the review fixes are `ecfe856b` | Checked: `classes.simple_look` through the Display and admin class contracts (audit `class.display`), rollover copy, the student page rule (the quietest class decides, a child in two classes), `list_my_classes` / `list_classes` booleans, `data-deco` in `lib/display.ts` (`simple` / `theme`, as in S56a), the switch shown only for picture themes, EN/TR strings, D-330. No high findings. **Open lows:** (1) `e2e/class-display.spec.ts`: the test name says the classroom and the student page "draw at Calm", but it only checks `data-deco` (nothing reads it until S56a's `useDecoLevel` and S57b land), and its first `toHaveAttribute('data-deco', 'theme')` is always true; rename it to what it checks and add the Full-draws-as-Calm assertion after S56a and S57b. (2) `docs/guides/tr/teacher.md`: the new line calls the switch "düğme"; the guide calls switches "anahtar" ("Bu anahtar, sınıf yeni resimli temalardan birini kullanmaya başlayınca görünür; şimdiki temalarda gösterilmez."). Also open by design: the visual gate against `A/shots4/deepsea-level-calm.png`. |
| S60 Picture connection and the admin toggle (Theming 2; migration `0053_s60_picture_connection`, seven added columns, no table rebuilt) | `e933850a`, `a5fae3cc`, `9a7821b6` (hashes before the rebase onto main; the pushed commits keep these subjects), then the migration and integration commits | Claude builder | Claude reviews (correctness, privacy, scope, UI/accessibility gate lenses): the first round's findings fixed in `9a7821b6` (OpenRouter moderation 403 is `BLOCKED`, Test pictures names the limit that stopped it and keeps the earlier reference mark, a new address or key clears the picture marks, refunds on the reservation day, the vision probe with a random colour and a short answer, upper bounds in the limits form); the re-review passed with no high or medium, six lows (one of them the missing migration and this row, done at integration) | Open lows from the last review, not fixed: (1) the picture marks can still belong to a key that never passed Test pictures: `finishOAuth` (OpenRouter sign-in) writes a new key without clearing the marks, and `recordImageTest` writes `image: true` onto the fresh row even when the key, address or local-network flag changed during the test (up to 2 × 45 s), so D-344's "a new key clears the marks" holds only for `updateConnection`; fix both and test them; (2) Imagen probably refuses a blocked prompt with HTTP 400 `INVALID_ARGUMENT`, which maps to `PROVIDER_ERROR`, not `BLOCKED` (not confirmed against the live API; check it in the real-provider test on the test site, then map by codes only, D-229); (3) a blocked Test pictures tells the admin to rephrase a prompt they never wrote (reuses `aiConn.failure.BLOCKED`; add a picture-test reason in EN and TR); (4) the vision probe accepts at most 3 words, so "The square is blue." counts as not seeing (raise to about 6, keep the colour guards, add the cases); (5) a test in `tests/server/ai-pictures.test.ts` is still named "reads the red square" although the square is never red. Fable: check that the THM-9 rule (admins whenever the picture connection passed its test, teachers only with the toggle, never a teacher's own connection, `mcpEnabled` irrelevant) is enforced in `assertMayGenerate` alone, and that the budgets are counted in the limit transaction. Also open: a monthly money ceiling (needs real prices) and the test-site check with a real provider key and a fixed test spend. |
| S56h Theme approval emails (Theming 2; no migration, no schema change) | `d2d560e8`, `0848e54c`, `987a973f`, `3ae86870`, `ecfc2dc9` (hashes before the rebase onto main; the pushed commits keep these subjects) | Claude builder | Claude reviews (correctness, UI and accessibility gate lenses), three rounds: round 0 and 1 findings fixed in `987a973f` and `3ae86870` (failure log code `theme_email_failed`, the draft link asks the server and puts focus on the preview heading with Enable and Delete, neutral admin notice, digest rule, e2e cleanup of decline notices, honest ROADMAP and D-351); the last round's three lows fixed in `ecfc2dc9` (the preview takes focus only on a new request, not on mount; a link to a theme already decided shows its state line instead of nothing; the Admin → Notifications intro and empty text in EN and TR mention themes that wait for approval); no high | Open, for the owner (medium, both lenses): the brief asks for email "dispatched after the commit as D-315 does", but the code (`src/server/modules/notifications/themeEmails.ts`) sends from an in-memory queue (`setImmediate`) with one attempt, no job table, no claim and no recovery on the tick, so a restart between the write and the send loses that email (the notice stays). D-351, OPERATIONS, the brief's Done note and the ROADMAP call this a deviation the owner has not accepted (open ROADMAP box). If the owner refuses, add a `theme_emails` table like `lesson_auto_end_emails` (claim before send, pending rows picked up by the 5-minute tick) with its migration at that stage's final rebase, and add S56h to the brief's migration list. Fable: check that no email or notice carries more than the theme and teacher names, that the teacher's decision notice is never written for an administrator's own draft, and that the per-account email switches are honoured at send time. Also open: both emails in real Gmail, Apple Mail and Outlook inboxes in EN and TR (a person's check). |

| Ultrareview findings, fixed by Sonnet, awaiting Fable review (no migration) | the `UR:` commits on branch `worktree-agent-a3a2064e715cb4fe7` (not pushed) | Sonnet (Claude Opus 5.5 trailer per CLAUDE.md) | not yet | Eight items: (1) the Class Points card mark is not drawn at a total of 0 (owner decision), the D-220 minus line kept; e2e `board-40` now gives every child a point first; (2) D-224 recorded in CONVENTIONS and DECISIONS as an owner-confirmed exception (2026-12-01), no behaviour change; (3) character uploads share one 150-pictures-a-minute per-account budget (`pictureBudget.ts`, in memory and per process; new batch reason `RATE_LIMITED`; D-236 updated); (4) `classPointsCard` reads one child (`totalsOf` / `peaksOf` filter the ledger by student ids); (5) passkey autofill: only quick ceremony refusals count toward the 5-try stop, start failures back off 1, 2, 4 ... 60 s and `online` / tab shown ends the wait; (6) `namesOrCount` helper (a child who left no longer leaves a stray comma); (7) rule move buttons use `IconUp` and the new `IconDown`; (8) `MODULE` imported from `access.ts`, one shared `cleanLabel` (steps.ts), schema comment on `pictureIdsSnapshotJson`. Fable: check that a junk file in a batch costing a picture of budget is acceptable, and that the autofill backoff cap of 60 s is right. |

## Open lows from Fable's check of S49 (2026-12-02, not fixed)

Fable (cc-fable, effort medium) checked S49 (`4fb97b2..2f4bf4f`) against its own review of S46 to S48:
fit to push, both before-production items fixed (Listen uses device voices only; after a passkey the
chooser names no other account), no high or medium findings. Its first low (the big student button at a
large text size split words that could wrap) is fixed in S49's last commit. These six lows are open:

1. `src/client/styles/app.css` (routine compact chips, D-291): the 24rem width rule applies to every routine
   box, so a box 24 to 40rem wide (a small tablet, a narrow layout) now shows stage numbers only where it
   used to wrap chips with names. The owner should look at one tablet-width board.
2. `src/server/modules/links/studentPageSettings.ts`: the JSON columns are read by Drizzle as JSON, so text
   that is not valid JSON throws before `normaliseSettings` (D-289) runs and the child's page answers 500.
   Only valid JSON of the wrong shape is normalised.
3. `src/client/student/StudentApp.tsx`: the held view keeps the whole view, not only the layout, so a child
   on My goals can see a stale button until leaving the screen (the server refuses the save; nothing leaks).
4. `src/client/student/nav.ts`: after Back from the well-done card, Forward lands on its entry with no card;
   a reload on a card entry goes back twice under StrictMode in development only.
5. `src/server/modules/goals/student.ts`: `status: 'achieved'` together with `reviewOn` is now refused with
   `GOAL_NOT_OPEN` (the client never sends both).
6. `src/client/modules/classPoints/CharacterUpload.tsx`: two drops made while a zip is still opening both
   read the same list, so the page can hold about twice its memory budget for unpacked pictures.

## Second review by GPT-6.2 Astra (for Fable to double-check)

On 2026-11-30 the owner asked for a stand-in review of everything above "as Fable would", including the
decisions the lead (the Claude session) made without the owner, followed by a fix loop. Seven read-only
GPT-6.2 Astra (effort high) reviews ran on main at `0cbb7f9`; Sonnet workers fix the findings on branches
`fix-s39-s44`, `fix-s38c`, `fix-s40-s43`, `fix-s41-s42`, `fix-s38ab`, `fix-s38de`; one Astra job re-checks
all fixes at the end. Fable: check that the findings were real, that the fixes are right, and that
nothing was missed; the full finding lists are summarised below (fix commits are added when merged).

| Area | Astra's main findings (High first) | Lead decisions judged by Astra |
|---|---|---|
| S38a points core | Erasure can make a later give reuse a `seq` below another child's reset (points lost); a queued give carries only the rule id (a rule changed from +1 to −1 deducts); the 30 s minus window can be lost when the query cache replaces the response object; the give list after midnight and an outbox replay can return old named deductions; rate limit on device time; module off still serves rules; Undo compares with today's threshold; erasure deletes the command-log time Undo needs; give screen empty after an offline reload; polling stamp not roster-bound. | Undo on server arrival: sound. Roster-bound totals: sound. Achievements row swap: **changed**: display-only, a save must not persist the substituted key. |
| S38b steps, privileges, celebrations | The owed-privileges badge poll extends the PIN unlock (missing `background`); Undo uses the current threshold instead of the earned snapshot; the celebration queue is per context not per lesson (undone gives still announced, replays after remount); cue age loses offline/transit time; once-per-tab bookkeeping fails after reload and with 400 keys; old offline snapshots crash the watcher; the pre-save count is optional in practice; the badge counts archived classes. | Take-away reason in full export only: sound (fix the "only you" wording). One card per give: sound. No sort column: sound. Taken-away steps in `reachedIds`: sound. |
| S38c characters and step link | A failed file unlink after removal leaves the picture in later backups; a takedown does not reach an open card or chooser; a deactivated teacher's class stays writable from home; a stale step editor can re-grant a picture; a real reach can get no "Choose now" anywhere; no starting set on day one; an empty character step can be reactivated. | Later additions extend grants: sound. Service-enforced link: sound. "Choose now" only on the giving device: **changed**: offer it on the celebrating board too. Admins list/remove without viewing: sound, add a shared picture reference. |
| S38d student page, S38e reports and badges | Undo can revoke a badge another give earned (time window instead of provenance); guides promise confidentiality the exports do not give; home celebrations ignore the class sound/animation switches; a focus refetch celebrates twice; a second class with the same subject is unreachable at home; report coverage, denominators and rule values are wrong in edge cases; Undo correction stops while Achievements is off; "Start fresh" misses a privilege done later; archived records can be marked seen. | Quiet reaches not celebrated at home: sound. S38d under D-221: sound. Undo revokes the give's badges: sound policy, **changed** attribution to batch provenance. Minus teacher-only in reports: sound. Starter seeding: **changed**: on teacher enablement. |
| S39 sessions, S44 passkeys | **High:** a passkey challenge is not consumed on the server (parallel or replayed finishes can both sign in); a passkey removed during verification can still yield a session. Bulk sign-out can act on another account after a tab switch; autofill does not recheck visibility or the classroom marker after waits; a browser `AbortError` stops autofill; `userHandle` ignored; cross-origin not rejected. | `email webauthn`: sound. Start limit 300/15 min: sound. |
| S40 lock and admin notices, S43 sign-in summary | **High:** an in-flight password check can outlive an administrator's reset; the CLI reset does not clear the lock or invalidate mailed reset links. Every 429 writes to SQLite synchronously; concurrent PIN checks miscount; summary mail goes to unverified admin addresses; DST-skipped midnight; a grouped notice purged by its old creation date; the always-on notice can be switched off by a stored value. | 100/15 min per address: sound. `localDate`: sound. Always-on notice: sound (enforce it in the writer). |
| S41 provider repairs, S42 Secret Student late reveal | **High:** a child's name can reach the server log (corner quotes, possessive apostrophes, field paths); a command replay after relock returns late reveal names without the PIN; Save can put a teacher-only note on the classroom read; a late "Secret star" badge can identify the Secret Student in today's announcement. A queued `lesson.end` can write secret outcomes past the window. | "A late save without Reveal still reveals": **changed**: an unrevealed round stays sealed unless the teacher presses Reveal (accepted by the lead). |

The lead accepted every **changed** decision above; Fable should confirm or reverse them.

**Fix commits (all Sonnet workers, merged 2026-11-30 after `npm run check` and `npm run build` on the rebased branch):**

| Fix branch | Commits on main | Migration | Notes for Fable |
|---|---|---|---|
| fix-s40-s43 | `56b1f5b` | none | Shared admin/CLI reset (`auth/passwordReset.ts`), re-verification inside the write transaction, 429s counted in memory and flushed every minute (loss bound ~1 min, D-231), `endOfLocalDay` corrected for skipped midnights (also moves lesson day-end in such zones). |
| fix-s39-s44 | `0de3490`…`6b2ec33` | none | Passkey challenge single use via a marker row in `auth_attempts` (no new table; reasoning in D-232); guarded credential update in the session transaction; `userHandle` required. |
| fix-s38c | `8a39c05` | none | File-bytes sweep and backups copy only referenced keys (generic for all files); `pictureVersion` against stale step editors; starters seeded on module enablement (`onContextModuleEnabled`). |
| fix-s41-s42 | `1efc29b`…`cc3db69` | 0045 (`lessons.was_auto_ended`, backfilled) | Provider prose never logged; `redactReplay` on secret commands; late Secret Student awards are quiet; one PIN/arrival rule for secret answers on both paths; a late save never reveals. |
| fix2-secret | (this series, branch `fix2-secret`) | none | Astra re-check H2/H3/M7 + test hygiene: late Secret Student turns are `late` facts (`isLateSecretRound`) so an award that depends on one is quiet however late it is evaluated, and secret-rule badges (also a teacher's custom `secret_earned`) stay off the classroom card; secret command replays always answer `{ acknowledged: true }`, `lesson.end` replays drop the reflection note (receipt only when no longer the actor's); one late writer for outcomes (Save), unchanged outcomes write nothing; `secret-leak.test.ts` deterministic (own data dir, fixed statfs, pinned rows, declared statuses, first-difference report, positive control on the reveal read); D-230 first description states the arrival-only rule; the ai-adapters log test renamed honestly and an emitted-line test added in `assistant-chat-stream.test.ts`. |
| fix2-points | (this series, branch `fix2-points`; commits `eee635d`, `5b655fb`, `1f5f90f`, `0fa0083` before the lead merges) | none | Astra re-check H1/H5/H6, M1-M6, the seen predicate, the `error.reason.CHARACTER_*` keys: a give replay is projected to `{ batchId }`; a give without `ruleValue` is refused on its first execution (`RULE_NOT_CONFIRMED`, dismiss-only); the minus line counts from the request start; the celebration queue knows pending/confirmed/refused/displayed cards, drops on module off and writes storage once per answer; every picture link replacement needs `pictureVersion`; report coverage, closure-only headline, `ladderAt` from the step audit entries, exclusive period end, rule rows by recorded label; a done privilege keeps `done_at`; layout edits apply by key with the boxes the teacher touched (`storableLayout(…, touched)`). Open for Fable: reading step history from `audit_events` (a pruned audit falls back to the row), and refusing every unversioned give (an old tab must reload). |
| fix-s38de | `daa6b62`…`623662e` | 0046 (award `source_batch_id`, privilege `done_at`) | Undo by batch provenance; student page gets the class display switches; second class of a subject reachable at home; report coverage/denominators/rule rows; a later reward waits for the next visit (badges still celebrate on arrival, D-122). |
| fix-s38ab | `d721d9d`…`d0a1bee` | 0047 (`class_point_seq` counter, `accepted_at`, hand-written backfills) | Durable seq counter; `ruleValue` at the tap (`RULE_CHANGED`); minus window timed on arrival; give answer is only `{ batchId }`; void reason blank in the per-student export; celebration queue rewritten (per lesson, fanfare claimed once per give per tab, played keys expire after 12 h). |

A note on process: two workers used `git stash`, which is shared across worktrees, and briefly swapped
files; both recovered and the lead checked the trees before merging. Workers are now told never to use it.
`tests/server/secret-leak.test.ts` failed once under full-suite load in two separate runs and passes alone;
the Astra re-check looks at it.

**Astra re-check of all fixes (one job, 2026-11-30, on `7a6ac1d`).** Most items fixed correctly; it found
6 High and 10 Medium left, mostly in states a fresh-database test does not reach:
- **Upgrade-state replay.** A pre-upgrade Class Points receipt still returns named deductions; an old
  queued give without `ruleValue` can still change sign.
- **Secret Student disclosure.** Deferred or custom Secret Student awards can still disclose. Command
  replay is weaker than the classroom reads (including the End Lesson reflection note).
- **Passkeys and PIN.** A passkey registration can survive lost-device recovery. A replaced PIN can
  still finish an in-flight unlock.
- **Class Points.** The named-minus window can be stretched by transit time. Stale step editors without
  a version still re-grant pictures. The layout save can still persist the substitution when indexes
  shift. Celebration queue states are confused, with heavy storage work. Report edge cases remain.
  Re-saving a done privilege moves `done_at`.
- **Backups, erasure and the sign-in summary.** Backup completeness counts listed keys rather than
  copied ones. Erased bytes are not retried after hard deletion. A failed refusal-counter flush can be
  skipped by the summary.

It judged every changed lead decision sound and implemented, apart from the layout save (M2). On the
secret-leak flake: the test compares status, ETag and body, and shares `./data-test`, so another test
can change the maintenance output. That is plausible but not a diagnosis. Fixed in a third pass by
Sonnet workers on `fix2-points`, `fix2-secret` and `fix2-auth`, verified by Opus (high), because the
owner limited Astra to one re-check. Full report: kept by the lead; the summary is above.

The table rows near the top still describe the state before these passes. In particular:
- S41's log now drops provider prose entirely rather than scrubbing quotes.
- Undo now attributes badges by batch, not by time.
- The student page has one opening celebration, and a badge can still celebrate on arrival (D-122).

**Third pass verified by Opus (high), 2026-11-30, on `1c9d203`.** Every High and Medium of the Astra
re-check is fixed; M7 apart from small leftovers. The new problems it found were Low. Four of them
were fixed in `a600f3d`:
- the `ACCOUNT_CHANGED` message;
- the same-day End Lesson replay keeping the note;
- a log code when the summary waits for a flush;
- consistent review notes.

Verdict: ready for the test site, not yet for production. Still open for Fable:
- **M7 leftovers.** A second late End Lesson from another fill-in tab can overwrite answers. The server
  still accepts late `secret.recordOutcome` from old clients. Check that leaving the fill-in unsaved
  warns the teacher.
- **Old classroom tabs.** A tab running the client from before `ruleValue` has every give refused until
  it reloads, and its old client shows a failing Retry. Teachers reload classroom screens once at the
  production deploy.
- **Celebration card.** This tab's own confirmed card can stay until closed.
- **Passkey counter rows.** The `passkey_reg_epoch:` rows are never cleaned when an account is deleted.
- **Step ladder.** It falls back to `archivedAt` when audit entries are missing.

Before production:
- a Fable (or Opus) review of the third pass;
- check, build and the touched e2e specs green on CI;
- a decision on the M7 leftover;
- migrations 0039–0048 run on a copy of a production-shaped database, with a restore drill;
- the real-device checks;
- the owner's explicit request.

**Fable review, 2026-12-01 (one session, sequential, on `2859061`).** Everything in this section and in the table that was above it was read: privacy first (rule 7 and D-220, Secret Student, children's screens, logs, exports, AI tools), then sign-in, passkeys, locks, sessions and uploads, then the ledger, erasure, backups and migrations 0039 to 0048, then the clients. Two things were changed (`e9fc72d`): D-239 (Medium, privacy, from S45: the give screen as a box held a named list of the lesson's minus points) and D-240 (Low, an administrator reset left the sign-in lock). The decisions are in D-238. `npm run check` (3,596 tests) and `npm run build` pass; `e2e/class-points.spec.ts` passes on both projects (the only spec the fixes touch; the full suite was not run here).

The "still open for Fable" list above, answered:
- **M7 leftovers.** A second late End Lesson is refused (`LESSON_ENDED`), it cannot overwrite. A late `secret.recordOutcome` follows the fill-in's own rule. Leaving the fill-in unsaved does **not** warn: open, for the owner (D-238).
- **Old classroom tabs.** Confirmed as decided: reload classroom screens once at the production deploy, and deploy outside lessons.
- **Celebration card.** Left as it is.
- **Passkey counter rows.** Accounts are never deleted; nothing to clean.
- **Step ladder.** Confirmed, with the note in D-238 about a future audit purge.

Open after this review (a person or the owner, nothing guessed):
- real-device checks: the Class Points box and the give screen as a box on a classroom display; a real zip from a teacher's computer and phone; passkey autofill on real phones and browsers; "My characters" at phone width and 200 % zoom;
- owner: a warning when the late fill-in is left unsaved; "one notification per give"; the always-visible "switched off" notes (both already listed in the ROADMAP's S45 section);
- before production: CI green on the touched e2e specs, migrations 0039 to 0048 on a copy of a production-shaped database with a restore drill, the owner's explicit request.

## Questions for Fable

Design questions raised by workers that the plan does not settle; the owner asked (2026-11-30) that
Fable look at them. Answer here, then record the outcome in the plan or a decision.

| Raised | Question | Context |
|---|---|---|
| S38b builder, 2026-11-30 | Should a teacher get a notification when a child earns a privilege (a privilege step becomes owed)? Not built. | Today the privileges page and its menu tile badge show what is owed (D-222). A notification would go through `notify()` (CONVENTIONS → "Teacher notifications"); weigh noise in a class where many children pass a step at once (one per give, or a daily line?). |
| S38e builder, 2026-11-30 | Should the administrator ever see minus counts in Class Points reports? Today no (plan section 10's recommendation, recorded in D-225 as awaiting the owner); AI tools never. | Teacher-only follows AGENTS rule 7's spirit; an administrator handling a family complaint might need them. Note (S38e review): only reports hide them; the audit log (`classPoints.give` values) and both exports (`class_point_events`) still carry minus points, for accountability and subject access requests. |
| S38e review, 2026-11-30 | Notification volume: the first whole-class plus give with Achievements on sends one `achievementEarned` notification per child (on by default, also to the giving teacher). Batch into one line per give, skip the giver, or leave? | `notify()` per award from the achievements evaluation; see CONVENTIONS → "Teacher notifications". |

**Owner answers, 2026-12-01** (built in S45 on 2026-12-01, D-237 and the change note on D-225; "one line per give" waits for the owner's confirmation):

- Privilege owed: **yes**, notify the teacher (through `notify()`, a new category, EN/TR).
- Minus counts for the administrator: **yes**, the administrator sees them in Class Points reports (D-225 to be updated; still counts only, no named history on classroom screens; AI tools still never).
- Badge notification volume: **no opinion**; Fable or the builder proposes a default (for example one line per give instead of one per child) and the owner confirms.

## Checked: nothing older is missing a review

On 2026-11-30 the commits since 2026-11-15 were checked. S35, S36 and S37 and the sign-in guide
DOCS item were each built by an Opus worker and had two Fable review rounds (ROADMAP notes). The other
code commits of that time (`07404eb`, `f8f22ca`, `47e39c3`, `290be62`, `aeb0cc5`, `e821a4d`) were
written by Fable itself. The earlier Class Stars design commits (`ed0af76`, `bc1a212`, `51778ee`) are
design files written by Opus and superseded by the plan above; they need no separate review.

## Open lows from Fable's check of S51 (2026-12-02, not fixed)

Fable (cc-fable) reviewed S51 and then its fix commits: fit to push. Two lows are open:

1. `src/client/ui/Fields.tsx` (`Toggle`): the description under a switch is a plain sibling span with no
   `aria-describedby`, so a screen reader does not read it when the switch gets focus (here: the hidden
   built-in count under "Show built-in pictures"). This affects every switch in the app; fix it in the shared component.
2. `src/client/modules/classPoints/CharacterPicturesAdmin.tsx`: the switch is drawn only while the list has
   data. If the built-ins request fails, the switch may disappear until the page is reopened (not confirmed by running it).

## Open lows from Fable's check of S52 (2026-12-02, not fixed)

Fable (cc-fable) reviewed S52, then checked its fixes twice: fit to push. One low is open:

1. The hall board warms only the `celebrate` mascot picture (`CelebrationLayer`), while `ThemeIllustration` there may draw other poses in place, so such a picture can appear late.

## Reviewed

| Item | Commits | Reviewed | Fix commits | Notes |
|---|---|---|---|---|
| S53 Avatar pictures (D-309 to D-314; no migration) | the `S53:` commits (`git log --grep='^S53'`) | Opus (high, read-only), 2026-12-03: no high, four medium (stuck draw queue, rollback with `eyeColor`, backpack loss not flagged, stale jobs) and lows; Fable not yet | the `S53: review fixes` commits and the rollback-command fix | New renderer (canvas, lazy chunk, cache), eye colour, retired hair, frozen defaults with a separate eye hash, 54-fixture pixel check. Open: real-device check; owner confirms the two simplifications of D-309. |
| S52 Picture mascots for the built-in themes (D-305 to D-307; no migration) | the `S52:` commits (`git log --grep='^S52'`) | Fable, 2026-12-02 (read only; review, then two checks of the fixes) | the fix commits of the review (precache, warm-up, long-press, tests, docs) and of the first check (warm-up moved to `CelebrationLayer`, precache pattern from the folder) | Fit to push. One medium (the mascot pictures were not in the app worker's precache, so a celebration offline drew an empty box) and several lows, fixed; one low open above. Not done: the owner's confirmation of D-306 (the `mascot-*` tokens do not recolour a picture), the real-device and dark-surface check, the check that the poses of one mascot share one crop, the Linux visual baseline. |
| S51 Class Points character pictures (D-302 to D-304, migration 0050) | `9eea0f4d`..`76857cfd` | Fable, 2026-12-02 (read only; review, then a check of the fixes) | `4746af62`, `567e1ba8`, `76857cfd` | One medium (the admin picture list showed every built-in), four lows; fixed, two lows open above. Moon Moth stays earned-only in libraries made before S51 (D-303). Not done: the owner's look on the test site, the Turkish names check, the Linux visual baseline. |
| S46 Class Points round 2, S47 student page redesign, S48 chooser, "by when", whole words (D-241 to D-286) | `2e3ba71`..`8b1ff6b` | Fable, 2026-12-02 (read only; after Opus high reviews of each stage) | the `S49:` commits (D-287 to D-299, D-301) | 33 findings, two "before production" (Listen's online voice, the passkey chooser naming other accounts); every one checked in the code and fixed or answered in `docs/design/s49-review-fixes.md`. Not done by this review: real devices (Listen voices on iPhone and Android), the Linux visual baseline. |
| S45 Class Points feedback round 1 (D-233…D-237, D-225 changed; no migration) | the `S45:` commits of 2026-12-01 | Fable, 2026-12-01 (one session, read sequentially; after unreviewed) | `e9fc72d` | Reviewed; fixes D-239 (the give screen as a box listed every minus of the lesson by name for the whole lesson). Confirmed: `showsMinus` (never an `mcp` actor, the Assistant chat included), names of a give notice resolved at read time, the zip batch (entry names only as labels, counted while inflating, encrypted refused, temp files removed), `migrateLayout` / `storableLayout`. Low, left: a refused part is still read up to its own limit after the batch limit; open: the real-device checks of the ROADMAP section. **FR3 (Fable, 2026-12-01, second session: the parts the first did not read):** "My characters" (`CharacterLibrary.tsx`, the batch UI, `OffHint`) and the S45 styles read for labels, focus, touch targets, status in words, phone width and 200 % zoom. Fixed: when an upload finished, the tick was cleared and the focused upload button went with it, so the focus fell back to the page (now on the answer's heading after a batch, on the tick after one picture). Styles: tokens only, no theme-key branch, nothing clipped; no change. Left, low: `.cc-student-card__mark-words` sets `text-overflow` on an inline span (no effect); an away child in "Choose children" is dimmed and disabled without a word. |
| S38b domain logic: clamped total, step rule, Undo plan | `5b1e737`, `b64a426`, `8eafeaf` | Fable, 2026-12-01 (one session, read sequentially; after Opus (two rounds, 2026-11-30)) | none | Reviewed, no finding: clamp, reset boundary, peak rule and the fail-closed number handling read against the server and the client prediction. |
| S39 own sessions in Profile (D-227, migration 0039) | `4916be2`…`6e256ae` | Fable, 2026-12-01 (one session, read sequentially; after Opus (one round, 2026-11-30; no significant findings, low fixes made)) | none | Reviewed, no finding (own sessions, `WRONG_SESSION`, bulk sign-out bound to the verified account). Client screen re-read 2026-12-01 (FR2): fixed, low: after "Sign out" on a row the focus was lost with the row (now on the section heading). No session id, address or cookie value is shown. |
| S41 adapter repairs (D-229) | `b1cab09`, `20754c8`, `ccaa886` | Fable, 2026-12-01 (one session, read sequentially; after Opus (two rounds, 2026-11-30)) | none | Reviewed, no finding: provider prose is never logged; the hint is allow-listed types, codes, kinds and field paths. Adapters re-read beyond `repair.ts` 2026-12-01 (FR2): fixed, medium: a tool name the model made up (`multi_tool_use.parallel`, one with a space, none) went back unchanged in every later request of the chat, which a provider refuses with HTTP 400 from then on; now `repairedToolName` for call and result. Not tried against a real provider. Left as it is: `lastFinishReason` logs the provider's finish reason when it is one plain ASCII word (D-203). |
| S42 Secret Student reveal in the late fill-in (D-230) | up to `50420eb` | Fable, 2026-12-01 (one session, read sequentially; after Opus (one round, 2026-11-30; fixes made)) | none | Reviewed, no finding; M7 leftovers judged in D-238. Open: a warning on leaving the fill-in unsaved (owner). |
| S44 passkey autofill (D-232) | up to `3abe775` | Fable, 2026-12-01 (one session, read sequentially; after Opus (two rounds, 2026-11-30)) | none | Reviewed, no finding (single-use challenge by marker row, guarded counter update, registration epoch). Open: real-device checks. Client re-read 2026-12-01 (FR2): autofill read again, no finding. Profile → Passkeys fixed, low: it said "You have no passkeys yet" when its list could not be loaded, and a second press on Remove sent a second request. Left: after a passkey is removed the focus falls to the page (the dialog's opener is gone, as in other remove dialogs); a passkey sign-in does not follow `next` (since S33). |
| S40 address-change notice and re-authentication lock (D-228) | `dc7f5ed`…`8a23de0` | Fable, 2026-12-01 (one session, read sequentially; after Opus (two rounds, 2026-11-30; fixes made)) | `e9fc72d` | Reviewed; fixes D-240 (the administrator and CLI reset left the account's sign-in lock standing). Admin → Notifications and the bell re-read 2026-12-01 (FR2): no finding (a notice names the account, never the address). |
| S43 daily sign-in summary for admins (D-231, migration 0040) | `a25bbff`, `355a146` | Fable, 2026-12-01 (one session, read sequentially; after Opus (one round, 2026-11-30; fixes made)) | none | Reviewed, no finding (counts only, the window never closes over queued refusals, mail only to verified addresses). |
| S38a Class Points: rules, points, combined give screen (D-219..D-226, migration 0041) | `97e6cc3`…`e28038d` | Fable, 2026-12-01 (one session, read sequentially; after Opus (two rounds, 2026-11-30; fixes made)) | `e9fc72d` | Reviewed, no finding in the server core (durable `seq`, `ruleValue` at the tap, `{ batchId }` answers, Undo from `accepted_at`, the classroom GET scan); the client finding is D-239. |
| S38c Class Points characters (D-223, migration 0042) | up to `1cf964b` | Fable, 2026-12-01 (one session, read sequentially; after Opus (one round, 2026-11-30; fixes made)) | none | Reviewed, no finding (image access by class, roster and child; removal queue; starters). **FR3 (Fable, 2026-12-01, second session):** the wording added since 2026-11-29 read in both languages (458 staff keys and 73 main keys, none missing, dictionaries as D-182 says). Fixed: the "no rules yet" line named a Class setup tab that does not exist ("Progress" / "İlerleme"); "void them" where the button says "Take back"; Turkish: "artı 1 puan" instead of "1 puan artı", "öğretmen alanı", "şifre" and "yapıldı" used as elsewhere. Left for the owner: the reports say "yaşanan ayrıcalık" where the pages say "Yapıldı" (the guide uses it too). |
| S38b Class Points reward steps, privileges, celebrations (D-221, D-222, D-224, migration 0043) | `fc3f7c1`…`16c4513` | Fable, 2026-12-01 (one session, read sequentially; after Opus (one round, 2026-11-30; fixes made)) | none | Reviewed, no finding. Left as it is: this tab's own confirmed celebration card stays until the teacher closes it. **FR3 (Fable, 2026-12-01, second session):** `stepCelebrations.ts` and `StepCelebration.tsx` read line by line against D-224 (one card per give, "Choose now" / "Later", a card another device brought closes by itself, quiet reaches, `celebrate()` for the sound, animation and reduced-motion switches; nothing about a minus; no link to Secret Student anywhere in the module). Fixed: on a board whose roster had not arrived yet the card and the fanfare's words had no name ("reached 10 points!"); the card now waits for the roster. |
| S38e Class Points achievements, report section, guides (D-225) | `7f493b5`, `35938d8`, `e2e4d5e` | Fable, 2026-12-01 (one session, read sequentially; after Opus (three rounds, 2026-11-30; fixes made)) | none | Reviewed, no finding (report counts with denominators, `ladderAt`, retract by batch). |
| S38c follow-up: characters unlocked by reward steps (migration 0044) | `fa6f930`, `cc8b2f7`, `02a2ea7` | Fable, 2026-12-01 (one session, read sequentially; after Opus (one round, 2026-11-30; fixes made)) | none | Reviewed, no finding (`pictureVersion`, snapshots, unlinking never revokes). |
| S38d student page "My points" (CPT-13, no migration) | `6d2bb9e`…`d3eb429` | Fable, 2026-12-01 (one session, read sequentially; after Opus (one round, 2026-11-30; fixes made)) | none | Reviewed, no finding (allow-listed outputs: own positive things only). Client re-read 2026-12-01 (FR2, a second Fable session: `src/client/student/` without the celebration code and "My characters", which another session read; the `FR2:` commits): fixed, medium: a refetch that failed (the connection dropped, a busy server) replaced the whole page with "Something went wrong" and dropped what the child had typed, and a first load that failed had no way on. Now only a refused link (401) takes the page away and a failed first load offers "Try again". Confirmed: no minus value, count or history in the section or its screen; a page read writes nothing (the one write on open is the "seen" report after a celebration, D-122). |
| Astra second review, its re-check and the three fix passes (fix-s40-s43, fix-s39-s44, fix-s38c, fix-s41-s42, fix2-secret, fix2-points, fix2-auth with migration 0048, fix-s38de, fix-s38ab, the Low fixes) | as listed in the section above | Fable, 2026-12-01 | `e9fc72d` | The findings read as real and the fixes as right; nothing High or Medium was found left in them. The five changed lead decisions are confirmed (D-238). Migrations 0039 to 0048 are additive (add column, create table, backfill; no table rebuild). Not done by this review: the migrations on a copy of a production-shaped database, a restore drill, any real device. |
| Class points rethink: records of the answers | `14a5ff0`, `2bb98b3` | Fable, 2026-11-30 | `0e6ae6b` | The quotes agree with the answers listed in the plan; the conversation itself was not available to the review. The section now points to the plan and names the two answers the plan overrides. The ROADMAP line was left for S38a, which rewrites it. |
| Class Points plan | `325e113` | Fable, 2026-11-30 | `0e6ae6b` | Plan corrected; the list of changes is its section 11. Several changes affect S38a (ledger `seq`, reset columns, the strip in the rule 7 exception, the dock button constraints). |
