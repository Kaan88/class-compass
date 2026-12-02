# S49 Fixes from the Fable review of S46, S47 and S48: stage brief

Status: built (2026-12-02), not deployed. Decisions D-287 to D-299 and D-301 (D-300 is S50's). No migration. Source: an independent Fable review
of S46 (Class Points round 2), S47 (student page redesign) and S48 (same-email chooser, "by when", whole words), which
could not run tests; every finding was checked in the code before it was fixed. Two were marked "fix before
production" (S47-1, S48-1).

## Findings and what was done

| Finding | Severity | Done | Decision |
|---|---|---|---|
| S47-1 Listen falls back to an online voice | Medium, before production | Only `localService` voices; no button with online voices only; guides EN/TR | D-287 |
| S48-1 Passkey chooser names other accounts | Medium-low, before production | Own account plus "Another account with this email address" (the address's ordinary mail); names only after its code or link | D-288 |
| S46-1 `test.fail` covers the whole 1280×720 test | Medium | Chips fit by the routine box's width from 24rem; the floor holds; `test.fail` removed | D-291 |
| S46-2 Zip limit counts skipped entries | Medium | 200 counts pictures only; 1000 directory entries hard cap; browser and server | D-292 |
| S47-2 A stored row that no longer parses becomes the defaults | Medium | Read field by field (`normaliseSettings`); CONVENTIONS and AGENTS pitfall | D-289 |
| S47-3 Leave without an answer says "could not be saved" | Medium/low | Own line "You have not left yet", retried when online (the page is not shown as left: the cookie stays) | D-290 |
| S46-3 No page-wide memory cap for unpacked pictures | Medium/low | 200 MB of unpacked pictures; async, lazy thumbnails | D-293 |
| S46-4 A board-made park stored as removed | Low | Not stored unless touched or already stored | D-294 |
| S46-5 Name rule drops real words | Low | Version words only at the end, photo/image only with a number, only picture extensions | D-295 |
| S46-6 Corner total shrinks to ~9 px | Low | Corner as wide as the class's longest total | D-296 |
| S46-7 Setters inside state updaters | Low | `commit` computes the list first | D-293 |
| S46-8 Picture budget spent before the name check | Low | Name first | D-293 |
| S46-9 Arrow keys only; 75 % opacity button | Low | Four nudge buttons; secondary look in checked tokens | D-297 |
| S46-10 Docs (review count, ROADMAP box, zip header, "8 MB", `inZip` reuse) | Low | All fixed | D-292, D-293 |
| S47-4 iOS needs `speak()` in the tap | Low/medium | Engine loaded with the button; start watchdog | D-287 |
| S47-5 Avatar saves outside `useStudentRun` | Low | Try again in place; refusals in words | D-298 |
| S47-6 Two classes with one subject | Low | Panel line and teacher guide EN/TR (by design, D-260) | D-298 |
| S47-7 Simple rewording refused only on the client | Low | Refused on the server (`ENTRY_REWORD_OFF`) | D-298 |
| S47-8 Back on the well-done card leaves the screen | Low | The card has its own history entry | D-298 |
| S47-9 A pinned goal that is not open | Low | Unpinned when it leaves open or is hidden | D-298 |
| S47-10 Turkish words; staff keys in the main dictionary | Low | "sözcük", "Geçen sefer"; the two error keys stay (every `error.*` key is a student key by the split rule) | D-298 |
| S47-11 Brief: review count, entry target | Low | Corrected (five rounds; 13 kB entry aim missed, D-276) | — |
| S47-12 Layout switch swaps the screen | Low | A screen keeps the view it was opened with | D-298 |
| S48-2 Code-locked row and link stay open | Low | A right code uses up the whole mail | D-288 |
| S48-3 Shared link dies with its first row | Low | Found by its token row in any state; serves the mail's active rows | D-288 |
| S48-4 No audit of lists | Low | `auth.account_choice`, `auth.passkey_choice_email` (lists stay 5-minute, not single-use, like D-216) | D-288 |
| S48-5 Account at its limit silently left out | Low | Documented in the administrator guide | D-288 |
| S48-6 Per-goal notifications scan | Low | One read for all due goals; no migration | D-299 |
| S48-7 Hyphenation lint gaps | Low | `-webkit-`, later declarations, inline styles | D-299 |
| S48-8 Bell tile and titles at 200 % text (unsure) | Low | Checked: they fit; the new e2e check found a big student button ("İlk hedefimi seç") past the screen, fixed | D-299 |
| S48-9 Reopen and set the day in one request | Note | The day is checked against the new status | D-299 |
| Main session: by-when line wraps the clock and the year | — | Clock and words together, the date whole | D-298 |
| Main session: demo days in the past | — | Days from the demo's today, a third "Soon" | D-301 |
| Main session: corrected preset on existing schools | — | Start-up fix of the preset and its goals' snapshots, only where the old words remain | D-301 |

## Not done, and why

- S47-3's second half (show "You left" at once and retry quietly): the HttpOnly session cookie stays until the server
  ends it, so a reload would reopen the child's page on a shared tablet (D-290).
- S46-3's small preview bitmaps: the browser's lazy, asynchronous decoding of the thumbnails was judged enough (D-293).
- S48-4's single-use lists: kept like Google's (D-216), audited now.
- S48-6's index: not needed after the single read (no migration).
- S47-10's move of `error.TOO_MANY_TILES` and `error.GOAL_NOT_PINNABLE`: the split test counts every `error.*` key as one
  the student page can show.
