# S48 Three owner items: one account chooser, "by when" for goals, whole words on every screen (brief)

Status: built, 2026-12-02 (S48a D-282, D-283; S48b D-284, D-285; S48c D-286). No migration was needed. The owner's three items below are decided; this file says how they are built.
Decision numbers D-282 onward belong to S48. A migration only if a part needs one (next free: 0050).
All names in this file, in the tests and in the screenshots are fictional.

## 1. Same-email accounts on every sign-in path

Today one person may have a teacher and an administrator account with the same address (D-108). Google
and the operator's sign-in server ask which account to use (S36, D-216: `{ choose }`, a sealed 5-minute
cookie, `AccountChooser.tsx`). Email links do not ask (one mail per account, the person picks the account
by the mail they open) and passkeys do not ask (a passkey signs its own account in).

- **Email link and code (D-282).** A request for an address that two to ten email-link accounts share
  sends **one** mail with one link and one code. Finishing it (the link or the code) proves the mailbox:
  the server answers the same `{ choose }` list as Google, with a sealed 5-minute cookie on the email-link
  path, and `POST /api/auth/email-link/choose` signs the chosen account in after checking it again (still
  active, still an email-link account, still that address). One account: signed in at once, as today.
  More than ten: one mail per account as before (the "too many accounts" advice of D-216 stays true).
  Rate limits per account, wrong-code counts, the code lock, the audit lines and the session rules are
  the ones of D-108 and D-231, unchanged.
- **Passkey (D-283).** A passkey belongs to one account and proves only that account. After a passkey
  sign-in, when other active accounts carry the same **verified** address as the passkey's account, the
  same chooser is shown: the passkey's own account signs in at once; another account is opened only by
  its own proof, which is a sign-in email (link and code) for that account to that address, the mailbox
  proof of D-282. Accounts that cannot sign in by email link are not listed (they have their own passkey,
  which the browser offers in its own list, or a password).
- `?next=` handling, the alerts' counting (`counted`, `signInPaths`) and sign-out clearing the lists are
  as for Google.

## 2. Goals get a "by when" date

`goals.review_on` / `reviewOn` stays the field (no rename in the contracts or the database: the AI tool
descriptions say "by when date" from now on). The user-facing label is "By when" / "Ne zamana kadar".

- Children see it on the goal card (home and lists, both layouts) and on the one-goal screen, and set or
  remove it on **their own** open goals (`studentUpdateGoal { reviewOn }`): quick choices (in a week, in
  two weeks, in a month) in both layouts, and a day picker in Full. The server checks: the child's own
  goal (`NOT_YOUR_CONTRIBUTION`), open (`GOAL_NOT_OPEN`), not before today in the class's time zone
  (`DATE_IN_PAST`), at most a year ahead (`DATE_TOO_FAR`).
- Reminders (D-284, D-285): a calm "Soon" mark (a clock icon and the word) on the child's open goal from
  three days before the date to the date itself; a teacher notification `goalDueSoon` (goals group, on by
  default) from the notifications tick, once per goal and date, when the date is three days away or
  closer. S47 rules hold: no dead buttons, 14 px floor, Saved line or the well-done card, Listen reads it.

## 3. Whole words on every screen (D-286)

A full fit audit of every screen with the usability crawl (`npm run usability:screens`, now also at
320 px): each picture is checked by `wordBreaks` (`e2e/helpers.ts`), which lists every normal word the
screen breaks in the middle (with or without a hyphen). The findings are fixed with wrapping rules and
room (break only between words where a word fits: `overflow-wrap: break-word` instead of `anywhere` on
labels, `hyphens: manual`, `text-wrap: balance`, minimum widths), never by text under the floors or
looser fit tests. A new e2e spec (`e2e/word-breaks.spec.ts`) fails on a mid-word break on the key
screens in both languages at 320 and 375 px and at board width, so it does not come back.

## Audit results (S48c, D-286)

- **Before** (the crawl of 2026-12-02, 1,663 pictures: every page, state, width, language, the student
  page in the three built-in themes): 61 pictures with words broken in the middle at 100 % text (448
  breaks of 13 kinds: student names in Reports, buttons in Topics and Themes, the theme contrast table,
  the theme engine facts, Remove in Super Speakers, guide headings, the refused-commands row, Listening in
  Start lesson, a scorer name, the bell tile, a Turkish page title at 320 px, the theme previews' podium
  and miniature student cards), and 35 more at 200 % text (542 breaks of 31 kinds). The student page
  showed none in the test fonts, but its tiles and titles asked for `hyphens: auto`: with a phone's wider
  system font that is "My achieve- / ments" at every phone width (reproduced with a wide font).
- **After** (the same crawl; it was stopped for low memory on the machine after five of its nine parts:
  auth and help, teacher, classroom, administration, student page, 1,591 pictures): 6 pictures with breaks
  at 100 % text, all at 320 px in the administration Themes previews (the contrast table's result column,
  the sample podium, the miniature student cards of the new-class preview): open, see ROADMAP. At 200 %
  text in those parts: 2 (a 2rem heading word that cannot fit at 375 px). The Super Speakers, AI tools and
  200 % parts were not re-run; `e2e/word-breaks.spec.ts` covers the scorer and hall board.
- Student page with a wide font (Verdana) at 320 to 414 px: only "achievements" at 320 px in Full and
  Simple still breaks (a 1rem word wider than the tile); Roboto, SF and Segoe fit.

## Build order

1. Item 1 server and client, tests (`tests/server/same-email-signin.test.ts`, e2e for the email chooser).
2. Item 2 server, notification, client, tests.
3. Item 3 audit, fixes, the e2e spec.
4. Docs (DECISIONS, CONVENTIONS, guides EN/TR, ROADMAP), full `npm run check`, build, the whole e2e
   suite and the visual baseline.
