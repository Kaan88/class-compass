# S48 Three owner items: one account chooser, "by when" for goals, whole words on every screen (brief)

Status: brief, 2026-12-02. The owner's three items below are decided; this file says how they are built.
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

## Build order

1. Item 1 server and client, tests (`tests/server/same-email-signin.test.ts`, e2e for the email chooser).
2. Item 2 server, notification, client, tests.
3. Item 3 audit, fixes, the e2e spec.
4. Docs (DECISIONS, CONVENTIONS, guides EN/TR, ROADMAP), full `npm run check`, build, the whole e2e
   suite and the visual baseline.
