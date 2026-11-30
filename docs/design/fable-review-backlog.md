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
| S38b domain logic: clamped total, step rule, Undo plan | `5b1e737`, `b64a426`, `8eafeaf` | Sonnet worker | Opus (two rounds, 2026-11-30) | Pure functions in `src/domain/classPoints.ts` with property tests; the plan's Undo text in section 3 was updated to the peak rule. |
| S39 own sessions in Profile (D-227, migration 0039) | `4916be2`…`6e256ae` | Sonnet worker | Opus (one round, 2026-11-30; no significant findings, low fixes made) | Session list, per-session and "everywhere else" sign-out, device family from the User-Agent, classroom screen tag. |
| S41 adapter repairs (D-229) | `b1cab09`, `20754c8`, `ccaa886` | Sonnet worker | Opus (two rounds, 2026-11-30) | Privacy-relevant: the quote scrub of logged provider sentences (Turkish apostrophes, other scripts' quotes, 2,000-character bound). Worth a careful Fable look. |
| S42 Secret Student reveal in the late fill-in (D-230) | up to `50420eb` | Sonnet worker | Opus (one round, 2026-11-30; fixes made) | Privacy-relevant: names of a round closed by an automatic end; PIN required, arrival-time window, no late names on the classroom read. Worth a careful Fable look. |
| S44 passkey autofill (D-232) | up to `3abe775` | Sonnet worker | Opus (two rounds, 2026-11-30) | Conditional mediation, separate challenge cookies, start limit 300/15 min. Real-device checks open. |
| S40 address-change notice and re-authentication lock (D-228) | `dc7f5ed`…`8a23de0` | Sonnet worker, finished by a GPT-6.2 Sol worker | Opus (two rounds, 2026-11-30; fixes made) | Security-relevant: per-account lock reserved before the hash check, route limit 100/15 min per address, the general admin notification infrastructure (category rules, dedupe modes, client registry). Linux visual baseline for admin home still to update via CI. |
| S43 daily sign-in summary for admins (D-231, migration 0040) | `a25bbff`, `355a146` | Sonnet worker, finished by a GPT-6.2 Sol worker | Opus (one round, 2026-11-30; fixes made) | Counts only (no identities, IPs or credentials); single wrong PINs not counted; also by email; catch-up before 07:00 dated yesterday. Real SMTP delivery and the owner's screen check open. |
| S38a Class Points: rules, points, combined give screen (D-219..D-226, migration 0041) | `97e6cc3`…`e28038d` | Sonnet worker | Opus (two rounds, 2026-11-30; fixes made) | Rule 7 exception (minus points only as they happen), Undo 10 min on the server's clock from the give's arrival, combined dock button replacing Achievements in place, marker scan over every classroom GET. Largest item; worth the first Fable look. |

| S38c Class Points characters (D-223, migration 0042) | up to `1cf964b` | GPT-6.2 Sol worker | Opus (one round, 2026-11-30; fixes made) | Teacher picture uploads (tick, admin media switch, admin removal audited), picture route access (owner, own classroom, enrolled students; else 404), lesson-state ETag hashed. Privacy-relevant. |
| S38b Class Points reward steps, privileges, celebrations (D-221, D-222, D-224, migration 0043) | `fc3f7c1`…`16c4513` | Sonnet worker | Opus (one round, 2026-11-30; fixes made) | Reached-once rule on every write path, Undo by the peak, take-away reason private (blank in the per-student export, tap to show), one celebration card per give, auto-closing on other boards (calmer than the plan's one-after-another; judged by me, owner not asked). |

| S38e Class Points achievements, report section, guides (D-225) | `7f493b5`, `35938d8`, `e2e4d5e` | Sonnet worker | Opus (three rounds, 2026-11-30; fixes made) | Minus counts teacher-only in reports (not admin, AI tools, Assistant); Undo takes back the give's automatic badges through a new `activityRetractListeners` hook (time base: the give rows' `occurredAt`). |
| S38c follow-up: characters unlocked by reward steps (migration 0044) | `fa6f930`, `cc8b2f7`, `02a2ea7` | GPT-6.2 Sol worker | Opus (one round, 2026-11-30; fixes made) | Picture ids snapshotted per reach, additions extend earlier grants, removals never revoke; step↔picture link enforced in the service (no FK, to avoid a table rebuild); "Choose now / Later" on the giving device. |
| S38d student page "My points" (CPT-13, no migration) | `6d2bb9e`…`d3eb429` | Sonnet worker | Opus (one round, 2026-11-30; fixes made) | Children's page: own total, ladder, privileges, character choice at home; no minus, no other children; one celebration per visit (badges and rewards combined, quiet reaches not celebrated). No reserved D-number: an "S38d link" paragraph under D-221. |

## Questions for Fable

Design questions raised by workers that the plan does not settle; the owner asked (2026-11-30) that
Fable look at them. Answer here, then record the outcome in the plan or a decision.

| Raised | Question | Context |
|---|---|---|
| S38b builder, 2026-11-30 | Should a teacher get a notification when a child earns a privilege (a privilege step becomes owed)? Not built. | Today the privileges page and its menu tile badge show what is owed (D-222). A notification would go through `notify()` (CONVENTIONS → "Teacher notifications"); weigh noise in a class where many children pass a step at once (one per give, or a daily line?). |
| S38e builder, 2026-11-30 | Should the administrator ever see minus counts in Class Points reports? Today no (plan section 10's recommendation, recorded in D-225 as awaiting the owner); AI tools never. | Teacher-only follows AGENTS rule 7's spirit; an administrator handling a family complaint might need them. Note (S38e review): only reports hide them; the audit log (`classPoints.give` values) and both exports (`class_point_events`) still carry minus points, for accountability and subject access requests. |
| S38e review, 2026-11-30 | Notification volume: the first whole-class plus give with Achievements on sends one `achievementEarned` notification per child (on by default, also to the giving teacher). Batch into one line per give, skip the giver, or leave? | `notify()` per award from the achievements evaluation; see CONVENTIONS → "Teacher notifications". |

## Checked: nothing older is missing a review

On 2026-11-30 the commits since 2026-11-15 were checked. S35, S36 and S37 and the sign-in guide
DOCS item were each built by an Opus worker and had two Fable review rounds (ROADMAP notes). The other
code commits of that time (`07404eb`, `f8f22ca`, `47e39c3`, `290be62`, `aeb0cc5`, `e821a4d`) were
written by Fable itself. The earlier Class Stars design commits (`ed0af76`, `bc1a212`, `51778ee`) are
design files written by Opus and superseded by the plan above; they need no separate review.

## Reviewed

| Item | Commits | Reviewed | Fix commits | Notes |
|---|---|---|---|---|
| Class points rethink: records of the answers | `14a5ff0`, `2bb98b3` | Fable, 2026-11-30 | `0e6ae6b` | The quotes agree with the answers listed in the plan; the conversation itself was not available to the review. The section now points to the plan and names the two answers the plan overrides. The ROADMAP line was left for S38a, which rewrites it. |
| Class Points plan | `325e113` | Fable, 2026-11-30 | `0e6ae6b` | Plan corrected; the list of changes is its section 11. Several changes affect S38a (ledger `seq`, reset columns, the strip in the rule 7 exception, the dock button constraints). |
