# S47 Student page redesign: Simple and Full layouts (brief)

Status: brief, 2026-12-02. S47a is built (settings, server checks, teacher panel, pin, stars; D-260 to D-265 and D-269 recorded; migration `drizzle/0049_s47_student_page.sql`, which is **deleted and generated again after the final rebase on `origin/main`**, AGENTS.md Stage workflow step 4). S47b is built (one frame, home goal card, goal list and one-goal screen, Full in the new design; D-266 to D-268 and D-270). S47c is built (the Simple layout; D-271 to D-273). S47d is built (Listen, the special pages, guides, pictures, the budget; D-274 to D-276). Five review rounds are fixed (D-277 to D-281; the third also retook the guide screenshots of the student page), and the Fable review's findings in S49 (D-287, D-289, D-290 and the S49 brief). Open are the person and CI checks of section 9. The owner's decisions below are final; a builder works
from this file, part by part, in the order of "Build parts". Decision numbers D-260 onward belong to
S47 (the parallel stage S46, Class Points round 2, holds D-241 to D-259). All names in this file and in
the mockup are fictional.

The design is the clickable mockup `docs/design/mockups/student-page-final.html` (open it in a browser:
the phone, the teacher panel beside it, the notes under each screen, and the four lists at the bottom:
"What was wrong in the prototype, and what changed", "Full keeps everything today's page does", "What
Full gains", "Decisions made here"). Build what it shows, in the real app's components and `--cc-*`
tokens, in English and Turkish. Where the mockup and this brief disagree, this brief wins (three places
are listed under "Where the mockup is out of date").

## 1. Goals

1. One new design for the student page, used by **both** layouts. The owner likes it better than
   today's page.
2. **Simple** for younger children: big tiles, few words, short steps, read aloud.
3. **Full** keeps every feature today's page has (the mockup's "Full keeps everything" checklist is the
   acceptance list) and only gains (the mockup's "What Full gains" list).
4. The teacher sets the layout, the tiles and their order, and a few options for each class and
   subject. A tile switched off means the feature is off for children in that subject, on the server
   too.
5. Nothing changes for anyone who does not touch the new panel: existing classes stay Full with every
   tile they have today, in today's order.

## 2. Owner decisions (final, 2026-12-01 and 2026-12-02; do not ask again)

1. **Two layouts, one design.** Simple (younger children, big tiles, read aloud) and Full (everything
   today's page does, in the new design). Simple shares the design language. Full must not lose any
   function.
2. **Who sets the layout.** The teacher, per class **and** subject, in Class setup → Student page.
   Existing classes stay Full. New classes in grades 1 and 2 start Simple.
3. **Tiles.** The teacher chooses which tiles show and their order, per class+subject, separately for
   each layout. My goals is always on and always first; the current goal is on home. A tile switched
   off means the feature is off for children in that subject, enforced on the server, not only hidden.
4. **Simple limits and options.**
   - At most 6 tiles, counting My goals.
   - Faces in How is it going?: the teacher chooses 3 or 5; Simple starts with 3. Three faces are
     saved as 1, 3 and 5, so reports keep one scale.
   - In Simple a face is enough (words optional). In Full words stay **required**, as today.
   - Simple "Say why" saves a voice recording as work for that goal, shown only when the school
     allows voice.
   - Simple New goal is a button inside My goals, behind the teacher switch "Children can add a goal",
     with a second switch for own words.
5. **Goal on home.** The teacher can pin one goal per child; otherwise the newest open goal.
6. **Simple avatar screen.** Ready-made avatars plus Surprise me, **and** sending a picture (with the
   teacher's approval, as today). Making an avatar from parts stays Full-only.
7. **Names.** "Points" / "puan" with a star, in both layouts, for Class Points. The achievements level,
   which also counted "points", is renamed **"stars" / "yıldız"**.
8. **Listen** (read aloud) on every screen if the teacher leaves it on. v1 uses the device's speech
   synthesis only; recorded audio comes later if real-device checks show poor Turkish voices. The
   real-device check stays open.
9. **Sizes.** The small top-bar buttons at 46 px are accepted; every main action is at least 56 px.
10. **Turkish words accepted:** Dinle, Bütün hedeflerim, Hedefim bu, Nedenini söyle, Değiştir ya da sil,
    Sayfadan çıkılsın mı?, Harikasın.
11. **Every usability fix in the mockup's review list applies**, in both layouts:
    - one top bar with Help, EN | TR and Listen in the same place on every screen;
    - no goal or points shown twice on home;
    - a calm empty state with one next step on every screen;
    - a goal list and a one-goal screen in both layouts;
    - buttons say what is missing instead of going dead ("Tap a goal first.", "Tap a face first.",
      "Write a few words first.", "Take a picture first.", "Record something first.");
    - five clearly different faces, each with its word, the chosen one ticked;
    - Show my work shows a preview before Save;
    - the steps, the caption ("A few words") and the My work list are kept;
    - the points bar runs from the last reward to the next, with both numbers;
    - characters stay in My points;
    - locked achievements have a dashed outline and a lock, nothing dimmed, no invented features;
    - after a save Full returns where the child started, with a "Saved" line;
    - nothing a child reads is under 14 px;
    - an offline line; a failed save keeps the child's words and offers Try again;
    - error, loading and "link stopped" pages.
12. **No deploy, no push** in this stage.

### Where the mockup is out of date

- The panel's small text under "Children can send a picture" says "Shown in the Full layout", and the
  Simple avatar note says "sending a picture [is] in Full". Decision 6 replaced that: Simple can send a
  picture. Drop the text.
- The mockup shows Say why only when the Simple way "Say it" is on **and** the school allows voice.
  Decision 4 names only the school switch; see D-264 for the rule built.
- The mockup always draws EN | TR. The app keeps today's rule: the switch shows only when the class has
  two languages (`e2e/student-page.spec.ts` checks that an English-only class has no "Türkçe").

## 3. What the child sees (both layouts)

The mockup's notes per screen are the specification. In short:

| Screen | Both layouts | Simple | Full |
|---|---|---|---|
| Top bar | Home: Help (with word), EN \| TR, Listen (with word). Other screens: Back (with word), Help, EN \| TR, Listen as round icon buttons with names. 46 px. | | |
| Home | Avatar, "Hello, {name}!", class · subject; subject buttons only with several subjects; one goal card (the home goal, its topic picture and "Last time: {face}"); "All my goals ({n})"; "What do you want to do?" and the tiles in the teacher's order; the privacy line and Leave (asks first). The points tile shows the star and the total; the homework tile says "{n} to do"; "New!" marks what is unseen. A child with no goal sees one next step ("Choose my first goal", or "Your teacher will give you a goal."). | At most 5 tiles after My goals, big; an odd last tile runs the full width. | Every tile the class uses, New goal among them. |
| My goals | Open goals first (topic picture, "Set by the teacher" or "My own goal", last face), then "Goals I did", then "From my teacher" (feedback not about one goal). Read-only note in a closed class. | New goal button here (only here), if the teacher allows it. | New goal button here and a tile on home. |
| One goal | The goal's words, practice ideas, review day, outcome; one main action "Tell how it is going", then Add my work and I did it! (own goals only); "What was written about this goal" (faces, words, teacher's feedback, newest first); "My work for this goal"; "Change or delete" folded, every delete asks first. A teacher's goal has no I did it! and no Delete. | Entries can be deleted, not reworded. | Change my words with sentence starters, as today. |
| New goal | "Step n of total" with bars; never a faded button. | 2 steps: topic, then a ready goal (or own words if allowed); "This is my goal" saves. No practice ideas. | 3 steps as today: topic, a ready goal or My own words with starters, practice ideas. |
| How is it going? | "Which goal?" only with two or more open goals. Faces from the new face component. | 3 or 5 faces; after a face: "Write why" and "Say why" as free extras; Done needs a face only. | Today's steps: five faces, or "Something I learned" / "Note to myself", then words with starters (required). After Save the child lands on that goal with the new line and a "Saved" line. |
| Show my work | Pick a way, (Which goal? only with two or more goals), the camera / recorder / box, a **preview**, then Save my work. | Only the ways the teacher switched on and the school allows (Take a picture, Say it, Write it, Film it), as big tiles. | All nine ways in four groups (with words, with pictures, with sound, with video); a way the school has off is not shown. Which goal, For all my learning first; A few words; the sending bar for big files; the My work list with the child's own Delete. |
| My points | The character, total and one bar from the last reward to the next with both numbers and "{n} more points to go"; Choose my character (saved at the tap, says so), later characters marked "At {n} points"; My rewards (Reached / Next / Later); My privileges with their day; never a minus point. The class switch for two classes stays. | | |
| My achievements | Locked: dashed outline and a lock, the tier word and "3 of 5"; nothing dimmed. | A grid; a tap shows what it is for; two next achievements with a bar. | The level in **stars**, earned newest first (tier word, what for, day, who gave it), Show all, Next achievements closest first. |
| My homework | Look only: the task, its details, the due day in words, the teacher's mark with its picture, Show older homework. | | |
| My avatar | "Your class sees this picture of you."; Pause by the teacher as today. | Ready-made (three families), Surprise me, Use my own picture. | Ready-made or Make my own (person or character, part by part), Surprise me, Randomise all, Undo, parts to earn, Use my own picture. |
| After a save | | A short "Great job, {name}!" / "Harikasın, {name}!" card; OK goes back where the child started. | Back where the child started, with a "Saved" line (role status). |
| Special pages | Loading; "We could not open your page just now" with Try again; "This link no longer works"; after Leave "You left your page" / "Scan your card to open it again."; the offline line on top of any screen. | | |

The mockup's string table (`const T` in the HTML) holds the EN and TR words; strings the app already
has were copied from `src/shared/i18n` there, so reuse the existing keys where the words match.

## 4. Data model and contracts

### 4.1 Settings per class and subject (D-260)

A class+subject can have two teaching contexts (two teachers). The owner said "per class and subject",
so the setting is keyed by `(class_id, subject_id)`, not by context; any teacher with an active
context in that class+subject reads and changes the same row.

New table `student_page_settings` (no student column, so no erasure or `ENROLMENT_HISTORY_TABLES`
entry; exports pick it up from the schema):

| Column | Type | Note |
|---|---|---|
| `class_id` | text, FK classes, PK part | |
| `subject_id` | text, FK subjects, PK part | |
| `layout` | text `'simple' \| 'full'` | |
| `simple_json` | text | `{ order: Tile[], on: Record<Tile, boolean> }` |
| `full_json` | text | same shape; each layout keeps its own tiles and order |
| `faces` | integer 3 \| 5 | Simple only |
| `own_goal` | integer (bool) | Simple only ("Also in their own words") |
| `ways_json` | text | `{ camera, voice, text, video }` booleans, Simple only |
| `listen` | integer (bool) | both layouts |
| `updated_at`, `updated_by` | | |

No row means the defaults, computed on read (a student page read never writes):

- Layout: the class's start layout (4.2).
- Simple: order `howIsItGoing, showMyWork, points, achievements, avatar, homework, newGoal`; on: all
  but `homework`; `newGoal` on ("Children can add a goal"); faces 3; own words on; ways camera and
  voice on, text and video off (the mockup's defaults); listen on.
- Full: order `newGoal, howIsItGoing, showMyWork, points, achievements, homework, avatar` (today's
  `TILE_ORDER` with the avatar tile last, as today); all on; listen on.

Shared constants and schemas in a new `src/shared/studentPage.ts` (plain constants and Zod, safe for the
student bundle):

```ts
export const STUDENT_LAYOUTS = ['simple', 'full'] as const;
// 'goals' (My goals) is implicit: always on, always first, drawn as the goal card.
export const STUDENT_TILES = ['newGoal', 'howIsItGoing', 'showMyWork', 'points', 'achievements', 'homework', 'avatar'] as const;
export const SIMPLE_MAX_TILES = 6; // counting My goals; Simple's newGoal is an option, not a tile
export const SIMPLE_WAYS = ['camera', 'voice', 'text', 'video'] as const;
export const FACE_VALUES = { 3: [1, 3, 5], 5: [1, 2, 3, 4, 5] } as const;
export function effectivePage(settings, available): StudentPageView; // one pure function, used by the page and every write check
```

`order` is a permutation of all seven keys in both layouts (in Simple the position of `newGoal` is
ignored and its `on` is the "Children can add a goal" switch). Tile names match the client `Screen`
names in `src/client/student/nav.ts`.

**Module-off tiles and the six-tile cap.** A tile can be on only while its module is on in that
context (points → `classPoints`, achievements → `achievements`, homework → `homework`; goals tiles →
`goals`). The stored `on` is kept when a module is off, and the panel shows an OffHint (D-233) instead
of a switch. The Simple cap counts tiles that are on **and** available. The PUT refuses a seventh; if a
module is switched on later and pushes Simple over six, the read serves the first five in order and
the rest count as off (the panel shows them as "over the limit"). `effectivePage` is the only place
that decides this.

### 4.2 Start layout per class (D-261)

`classes.student_page_start_layout` text NOT NULL DEFAULT `'full'` (ADD COLUMN with a constant default:
no table rebuild; every existing class becomes Full).

- `createClass` (`school/service.ts`) sets `'simple'` when `grade` is 1 or 2. Null grade and grade 0
  stay Full.
- A later grade change (`updateClass`) does not change it. A year rollover goes through `createClass`,
  so 1 → 2 starts Simple and 2 → 3 starts Full; settings rows are not copied (as module switches).
- The demo seed inserts classes directly: demo 2-D (grade 2) is set to `'simple'` on purpose, so the
  demo and the test site show Simple. Check `e2e/pages-a11y.spec.ts` (teacher pages on 2-D only) and
  `tests/server/seed.test.ts`.
- `classes.gradeHint` (staff dictionary) and the admin guide say that grades 1 and 2 start with the
  Simple student page.

### 4.3 Pinned goal (D-265)

Columns on `goals`: `pinned_at` integer and `pinned_by` text, both nullable (ADD COLUMN). At most one
pinned goal per (student, subject): pinning clears the others in the same transaction. Goals rows are
already erased with the student and already in the goals history tables.

- `PUT /api/teacher/contexts/:contextId/students/:studentId/pinned-goal` `{ goalId: Id | null }`,
  access `teacher`, `assertOwnsContext`, `assertClassWritable`, `assertStudentInClass`, the goal must
  be the student's, in the context's subject, active and not hidden. Audit `goal.pin` / `goal.unpin`
  (EN and TR labels). No `mcp` opt-in (`teacherUpdateGoal` is an AI tool; the pin stays out of it).
- `Goal.pinned: boolean` in the DTO (the teacher's goal card shows "Pinned to home" with an icon and
  words, and a Pin / Unpin button for active, unhidden goals).
- `StudentGoalsSection.homeGoalId: Id | null`, computed on the server: the pinned goal if it is
  active and not hidden, otherwise the newest active goal, otherwise null.

### 4.4 Contracts

New file `src/shared/contracts/studentPageSettings.ts`, so the student bundle never loads teacher
endpoints:

- `GET /api/teacher/contexts/:contextId/student-page` → `{ settings, owned }`. `owned` is read-only for
  the panel's OffHints: module availability per tile, the school media flags (photos, audio, video,
  documents), the class's avatar settings, the class animations switch, `classWritable`,
  `startLayout`.
- `PUT /api/teacher/contexts/:contextId/student-page` with the whole `settings` object → `{ settings }`.
  Access `teacher` (PIN-gated in classroom mode); `assertOwnsContext`, `assertClassWritable`; Zod checks
  the permutation, faces 3 | 5, the ways; the service checks the six-tile cap against availability.
  Audit `student_page.settings` (entity `class`, details carry `subjectId` and what changed) in the
  same transaction, time from `ctx.now()`, user from `actorUserId(ctx.actor)`. No `mcp` opt-in.

Changes to existing contracts:

- `StudentPage.subjects[]` gets `page: StudentPageView`:
  `{ layout, tiles: Tile[] /* effective, ordered, on only; Simple without newGoal */, newGoal: boolean,
  ownGoal: boolean, faces: 3 | 5, ways: SimpleWay[] | null /* null in Full: every way the school
  allows */, listen: boolean }`. It is computed from the answering (oldest) context of that subject.
  The client fixtures in `tests/client/student-page.test.tsx` and `student-points.test.tsx` get a
  `fullPage()` helper.
- `studentAddEntry` / `studentUpdateEntry`: `body` becomes optional for the student endpoints only (a
  `StudentEntryBody`; the teacher endpoints keep `EntryBody`).
- `StudentGoalsSection.homeGoalId`; `Goal.pinned`.
- `StudentAchievementsSection.level.points` is renamed `level.stars`; `levelFor()` in
  `src/shared/achievements.ts` returns `stars` (D-269).
- `studentSetAvatar` and the avatar picture upload take `subjectId` (D-262).

### 4.5 "Off means off" on the server (D-262)

One helper, `studentPageViewFor(ctx, scope, subjectId)` in a new
`src/server/modules/links/studentPageSettings.ts`, returns the answering context and its
`effectivePage`. `writableSubject` in `goals/student.ts` uses the same answering context, so the page,
the write checks and the section merge never disagree (co-teaching, or a child in two classes with one
subject).

| Where | Check | Reason (FEATURE_DISABLED unless noted) |
|---|---|---|
| `links/page.ts` | skip a contribution whose tile is off **before** the context loop, so a later context cannot slip the section in | |
| `createGoal` | `newGoal` off → refuse; Simple with own words off and no `presetId` → refuse | `NEW_GOAL_OFF`, `OWN_GOAL_OFF` |
| `addEntry`, `updateEntry` | `howIsItGoing` off → refuse; Simple with 3 faces: confidence must be 1, 3 or 5; empty body allowed only for `self_assessment` in Simple; Full needs words | `TILE_OFF`, `FACE_NOT_OFFERED` (invalid), `WORDS_REQUIRED` (invalid) |
| `addEvidence` | `showMyWork` off → refuse, except Say why (D-264); Simple: the way must be on (text → text, audio → voice, file+image → camera, file+video → video; link and document never) | `TILE_OFF`, `WAY_OFF` |
| `uploadEvidenceFile` | stays "any writable context" (it has no subject); the attach step decides, loose uploads go after 1 h as today | |
| points | `studentPointsSection` not built; `studentChooseCharacter` and `studentSeenRewards` refuse / no-op when the tile is off for that context's subject (a gate only: S46 owns these files) | `TILE_OFF` |
| achievements | section not built; `studentSeenAchievements` no-op | |
| homework | section not built (no student writes exist) | |
| avatar | `studentSetAvatar` and the picture upload refuse unless the avatar tile is on in the given subject; "Pause avatar changes" keeps its any-class-wins rule | `TILE_OFF` |
| Listen, "from parts" | client only (a Surprise me avatar is a random part spec; the server cannot tell it apart) | |

Each new reason gets `error.*` words in the **main** dictionary (the student page shows them) in EN and
TR. A module switched on with its tile off keeps working in the classroom and the teacher area; only
the student surface stops. The panel and the teacher guide say so.

### 4.6 Face-only entries (D-263)

`goal_entries.body` stays NOT NULL; a face-only entry stores `''` (no table rebuild). `assertStudentText`
skips an empty body. The teacher's `EntryLine`, the goal reports and the AI tool `student_goals` render
an empty body as the face word only. Confidence stays 1 to 5, so `goals/report.ts`,
`client/reports/chartLabels.ts` and the achievement facts need no change.

### 4.7 Say why (D-264)

Say why is an audio evidence with the goal's id, sent after the face entry. It shows in Simple when the
How tile is on and the school allows audio (the owner's words), whether or not the Show my work tile or
its "Say it" way is on. `addEvidence` accepts audio with a `goalId` in Simple when either Show my work
with the voice way, or How is it going? with school audio, allows it. If the recording fails to save
after the entry saved, the recording is kept on screen with Try again.

## 5. Privacy notes

- The page shows only the child's own records, as today (STU-2, STU-5). No new data reaches the child:
  the settings are about features, not about other children.
- The pinned goal is the child's own goal; the pin is set by a teacher of that class+subject only.
- Never a minus point on the student page (rule 7, D-220): My points keeps its "never a minus point"
  rule in every state, and the points tile shows the total only.
- Say why is a voice recording: it follows the school's audio consent switch (`evidenceAudio`, off by
  default) and the existing evidence rules (STU-8). Video stays behind `evidenceVideo`.
- Listen uses the device's own speech synthesis: the page's text is read by the browser and never sent
  to a server of ours (on some devices the platform voice may use the vendor's online service; the
  student guide's "For parents" part says so).
- Leave really forgets the device's session (as today) and now asks first.
- The new teacher endpoints do not opt into AI tools. `Goal.pinned` (a boolean) reaches the existing
  `student_goals` tool and needs no `pii()` mark; an empty `body` is still a marked string.
- Fictional data only in tests, seeds, screenshots and the guides' pictures.

## 6. Build parts

Run the parts in order (each builds on the one before; they share `src/client/student/`, so they do not
run in parallel with each other). Every part keeps `npm run check` green and `npm run build` passing,
fixes every e2e spec its change breaks (grep `e2e/` and `tests/` for each changed label or test id),
records its decisions, and commits with `S47x: …`. S46 runs in parallel and owns the classroom student
card, the board layout, character pictures, My characters and round avatar and character pictures;
keep S47 edits in `ClassPointsSection.tsx`, `classPoints/*`, `contracts/classPointsStudent.ts`,
`AvatarPanel.tsx`, `AvatarPictureScreen.tsx` and `app.css` around L8306 small, and expect to merge.

### S47a Settings, data model, server enforcement, teacher panel and pin

Scope: sections 4.1 to 4.7 and the teacher side.

- Schema, migration (`npm run db:generate -- --name s47_student_page`: the table, the `classes` column,
  the two `goals` columns). **The migration is regenerated after the final rebase on `origin/main`**
  (AGENTS.md Stage workflow step 4; S46 may take 0049).
- `src/shared/studentPage.ts`, the new contracts file, the contract changes of 4.4.
- Server: settings service and routes, `links/page.ts`, `goals/student.ts`, `goals/teacher.ts` (pin),
  `goals/dto.ts`, `achievements/service.ts` (seen gate, stars), `avatars/service.ts`,
  `avatars/pictures.ts`, the classPoints gate, `createClass`, the demo seed.
- Teacher panel: a new setup page "Student page" (`teacherPages` entry in
  `src/client/modules/links/manifest.tsx`, `group: 'setup'`, `setupTab: 'classes'`, `order: 38`, path
  `student-page`), new `src/client/routes/teacher/StudentPageSettings.tsx`: the class · subject select,
  Layout (Simple / Full), "Tiles on home" with My goals locked first, move up / down icon buttons
  (as `RuleRow` in `ClassPointsRules.tsx`) and `Toggle`s, "{n} of 6" and "Simple shows six tiles at
  most. Switch one off first.", Options (Simple: faces 3 / 5, Children can add a goal + Also in their
  own words, Ways to show work with "Off for the whole school"; Full: the hint "Full always has five
  faces, My own words and every way to show work that the school allows."), Listen, the class's avatar
  switches labelled as whole-class settings (existing `setAvatarSettings`), "Set by the school"
  read-only with OffHints, and a link to Class settings for Movement. A link to the panel from Class
  settings. Each layout keeps its own tiles when the teacher switches layout.
- Teacher goal card: Pin to home / Unpin, "Pinned to home" shown in words and an icon.
- `EntryLine` and the teacher views render a face-only entry.
- The student client respects `page.tiles` order and drops off tiles (a small change in `tilesOf`), so
  today's page already follows the panel until S47b replaces it.
- Strings: panel strings in `src/shared/i18n/areas/staff/`, error reasons in the main dictionary;
  audit labels for `student_page.settings`, `goal.pin`, `goal.unpin`.

Decisions: **D-260** settings per class+subject, the answering context, defaults on read; **D-261**
start layout column, grades 1-2, demo 2-D; **D-262** a tile off is a feature off on the server
(`effectivePage`, module-off tiles, the cap, the avatar subject, reasons); **D-263** face-only entries
and the 1/3/5 scale; **D-264** Simple ways and Say why; **D-265** pinned goal and the home goal.

Tests:
- New `tests/server/student-page-settings.test.ts`: defaults (existing class Full with every tile on, in
  today's order); a new grade-1 or grade-2 class is Simple, grade 3 / null / 0 Full, a grade change does
  not flip it, rollover; the six-tile cap at PUT and the clamp at read; module-off tiles; ownership
  (another teacher's context 403, a co-teacher of the same class+subject sees the same row); archived
  class or year read-only; the audit row; two contexts of one subject use the oldest; an off tile is not
  served by a later context.
- `goals.test.ts` / `goals-evidence.test.ts`: each FEATURE_DISABLED reason; 3 faces allow only 1/3/5;
  Simple allows an empty body with a face, Full still requires words; New goal and own words switches;
  ways in Simple; Say why with the work tile off; pin and unpin (one per student and subject, hidden or
  achieved goals fall back to the newest open goal).
- `achievements.test.ts` (`level.stars`), `class-points-student.test.ts` (tile off), `avatar-pictures`
  and avatar tests (subject gate), `student-links.test.ts` (page shape), `seed.test.ts` /
  `seed-history.test.ts` (2-D Simple, sections), `admin-usability.test.tsx` (audit labels),
  `manifests.test.tsx` (the new setup page), `permissions.test.ts` (automatic), `mcp-privacy.test.ts`.
- e2e: a new `e2e/student-page-settings.spec.ts` (the panel at phone width, axe, keyboard order
  buttons, the cap message, OffHints; restores the settings in `finally`).

### S47b Shared shell and components, Full layout with every existing feature

Scope: the new design in Full; everything in the mockup's "Full keeps everything" and "What Full
gains" lists.

- Shell: one top bar for every screen (Back on screens, Help, EN | TR when the class has two languages,
  a place for Listen), 46 px pills; Back keeps `data-testid="student-back"` and moves into
  `.cc-student__bar`; `#student-screen-title` keeps the focus rule.
- Separate "screens the child can open" from "tiles on home": My goals and the one-goal screen are
  always openable; `tilesOf` returns home tiles only. New screens in `nav.ts`: `goal` (one goal),
  with `goal` and `step` sharing today's nav keys and the stale-step rule.
- Home: the goal card (home goal, last face), "All my goals ({n})", tiles in the teacher's order, the
  star and total on the points tile, "{n} to do" on homework (`localToday`), "New!", the empty state,
  the privacy line and Leave (the confirm comes in S47d; keep today's Leave until then).
- My goals list and the one-goal screen (D-266): today's `MyGoals.tsx` splits into the list and the
  goal screen; both stay in the eager chunk (`tests/scripts/student-imports.test.ts` keeps `MyGoals`
  eager). "Change or delete" folded; Change my words, delete with InlineConfirm, Add my work
  (`ADD_WORK_FIRST_STEP`, `data-add-work-for`, "Your work is saved with this goal."), I did it!,
  "What was written about this goal", "My work for this goal", review day, outcome, "From my teacher".
- How is it going? (Full): skip Which goal with one open goal; the new faces; "Or write"; words with
  starters required; after Save, back on the goal with the new line.
- New goal (Full): three steps as today with step bars; no `isDisabled` Save: the button answers with
  what is missing (D-267).
- Show my work (Full): nine ways in four groups; a preview before Save for every way (today's camera
  and recorder previews, plus the file list, the link and the text); A few words; the sending bar; the
  My work list.
- New `src/client/student/StudentFace.tsx` (D-268): five clearly different faces drawn with theme
  tokens, a word under each, a tick on the chosen one; `IconFace` stays for the lesson screens.
- My points: the bar from the last reward to the next with both numbers, "At {n} points" on later
  characters (only the lines S46 does not own).
- My achievements: locked dashed with a lock, nothing dimmed; the level in stars (D-269).
- After a save: Full returns where the child started with a "Saved" line (`finish()`, role status)
  (D-270).
- 14 px minimum for every text a child reads; sentence case; no transparency dimming.

Decisions: **D-266** one frame for both layouts, home goal card instead of a My goals tile, list plus
one-goal screen; **D-267** a student-page button never goes dead, it says what is missing (rule in
CONVENTIONS); **D-268** the student face set and the 14 px floor; **D-269** the level is counted in
stars; **D-270** after a save Full returns to the start with a Saved line, and Show my work previews
before Save.

Tests: `student-page.test.tsx` (tiles vs screens, the goal screen focus and delete, edit focus in the
fold, starters), `student-goal-work.test.tsx`, `student-points.test.tsx` (bar text with both numbers),
`student-usability.test.tsx` (locked badges keep the tier word and `.cc-badge__count`),
`goals-evidence.test.tsx`, `video-evidence.test.tsx` (preview before Save), a test that no student-page
button is `isDisabled`. e2e to update: `student-page.spec.ts`, `student-goal-work.spec.ts`,
`goals-edit.spec.ts`, `goals-evidence.spec.ts`, `video-evidence.spec.ts`, `feedback-round-1b2.spec.ts`,
`button-groups.spec.ts`, `achievements-avatars.spec.ts`, `class-points-student.spec.ts`,
`turkish-class.spec.ts`, `help.spec.ts`.

### S47c Simple layout

Scope: every Simple screen of the mockup, sharing S47b's frame and components.

- Home with at most five tiles after My goals, big, the odd last tile full width (the button-groups
  check: no empty grid track).
- My goals with the New goal button when the teacher allows it; the one-goal screen (entries deleted,
  not reworded).
- New goal in two steps, "This is my goal" / "Hedefim bu"; own words only when allowed.
- How is it going?: 3 or 5 faces (saved 1/3/5), Write why and Say why as free extras, Done needs a
  face ("Tap a face first.").
- Show my work: the teacher's ways that the school allows as big tiles, then the goal (two or more
  goals only), the camera / recorder / box, the preview, Save my work; "Your teacher has not chosen a
  way yet." when none is left.
- The well-done card "Great job, {name}!" / "Harikasın, {name}!" with OK back to the start.
- My achievements as a grid with tap-to-see and two next achievements.
- My avatar: Ready-made in three families, Surprise me, Use my own picture (with approval, as today); no
  Make my own (an optional `mode` prop on `AvatarPanel`, default Full, so the avatar tests keep
  passing). The avatar screen follows the layout of the subject it was opened from.
- Simple screens are lazy chunks (preloaded after the first render, as the writing screens) with their
  CSS in a lazily imported `simple.css`, so the budget's pre-render total grows little.

Decisions: **D-271** what Simple holds (screens, done card, New goal inside My goals, two steps);
**D-272** the Simple avatar screen (ready-made, Surprise me, own picture; parts Full-only, client side
only); **D-273** Simple achievements and the odd-tile rule.

Tests: a new `tests/client/student-simple.test.tsx` (tile cap and order, faces 3 and 5 values, Done
without a face answers, Say why only with school audio, ways filtered, done card returns to the start,
avatar without Make my own); a new `e2e/student-simple.spec.ts` on demo 2-D or a 3-A context set to
Simple in the test and restored in `finally` (EN and TR, axe and h1 focus on every screen, 375 px, 200 %
text); `button-groups.spec.ts` gets the Simple screens.

### S47d Listen, the special pages, guides, pictures and the budget

- **Listen** (D-274): `speechSynthesis` only; reads the screen's marked text (`data-say` on titles,
  questions, tile and choice labels, card text) top to bottom with a visible outline on the part being
  read; a second tap stops; stops on screen change; uses a voice for the page's language (`tr-TR`,
  `en-*`), waits for `voiceschanged`; the button is hidden where the device has no speech synthesis or
  no voice for that language; the engine is a lazy chunk loaded on the first tap (the availability check
  is a few lines, copied from `lessons/timeUp.ts`). The teacher's Listen switch hides it. The
  real-device check of Turkish voices stays open.
- **Leave asks first** ("Sayfadan çıkılsın mı?" with "Yes, leave" / "No, stay"), then the "You left
  your page" page without a reload.
- **Loading page** during the link exchange and the first load (today the exchange renders nothing).
- **Offline line** (`navigator.onLine` and the `online` / `offline` events, and a failed fetch) on top
  of any screen; a **failed save** keeps the child's words and shows "This could not be saved now.
  Nothing is lost. Try again." with a Try again button in place (role alert), beside the toast.
- The "could not open" and "link stopped" pages in the new frame (keep `student-link-retry`,
  `student-link-gone`).
- Celebrations: checked in both layouts (once per visit, quiet or still with the class switches and
  reduced motion; a tile switched off drops that section's celebration).
- Guides EN and TR: `student.md` (Simple and Full, the goal card and the one-goal screen, Listen,
  Leave asks first, the offline line, stars), `quick-start-student.md`, `teacher.md` (the Student page
  panel: layout, tiles and "off means off", faces, add a goal, ways, Listen as the device voice, Pin to
  home), `quick-start-teacher.md`, `admin.md` (grades 1-2 start Simple). Screenshots through
  `npm run docs:screenshots` (student pictures change; new: the panel, Simple home), every picture used
  in both languages (`tests/docs/guides.test.ts`).
- Visual baseline (D-189): `student-page-en/tr` and probably `avatar-picture-editor-en` change; add
  `student-page-simple-en/tr`; update the Windows set only after looking at the diff; the Linux set is
  refreshed by the CI `visual_update` workflow after a push (open item, no push in this stage).
- Usability crawl: Simple screens, the one-goal screen, My points, homework, Leave confirm and the left
  page, the offline line, a failed save.
- CONVENTIONS: "Student page layouts and tiles" (per class+subject, off means off through
  `effectivePage`, buttons never dead, 14 px floor, new screens lazy unless on the home path).
  ARCHITECTURE: the new table and columns. ROADMAP boxes ticked honestly.

Decisions: **D-274** Listen with the device voice; **D-275** the special pages (loading, offline,
failed save, Leave asks first, the left page); **D-276** the budget and the lazy CSS split, if a budget
figure or the lazy rule changes.

Tests: Listen with a stubbed `speechSynthesis` (jsdom has none; headless Chromium has no voices), the
offline line with `context.setOffline` in e2e, a failed save keeping the words (client test with a
rejected request), Leave confirm and the left page, the loading page.

## 7. Student page size budget

Today (D-151, D-182, D-191): 346.7 kB gzip before the first render, entry 10.7 kB; the budget is
460 kB / 26 kB (`scripts/student-budget.ts`). S47 aims to stay under **375 kB / 13 kB** without
changing the budget. *Result (D-276):* 371.6 kB (the 375 kB aim met) with an entry of 16.9 kB, so the 13 kB entry aim was
**missed**: the home path is eager on purpose (no loading frame on home); the budget itself was kept.

- The home path (shell, top bar, home, the goal list and the one-goal screen, the face component)
  is eager; MyGoals stays eager as `tests/scripts/student-imports.test.ts` requires.
- Simple screens, the well-done card, Listen's engine, NewGoal, HowIsItGoing, ShowMyWork, GoalAddWork,
  EvidenceAdder, SentenceStarters, `common.tsx`, the text checks and the large word lists stay or
  become lazy; extend the import test with the new lazy files.
- New CSS for the home path goes in `app.css` (it counts); Simple-only and Listen CSS go in lazily
  imported stylesheets (as `avatarPicture.css`).
- No teacher code in the student bundle: the settings contracts live in their own file; the panel's
  strings are in the staff dictionary.
- Each part runs `npm run build` and `npm run size:student` and writes the figures in its commit and,
  at the end, in the budget comment.

## 8. Risks

1. **Many specs use the My goals tile** (about eight specs and tests, the docs screenshots and the
   usability crawl). S47b updates them in the same part.
2. **Skipping Which goal** shifts step numbers in `student-page.spec.ts`, `button-groups.spec.ts`, the
   docs and the crawl.
3. **S46 overlaps** in `ClassPointsSection.tsx`, avatar art, `app.css`, the visual PNGs, the migration
   number and the DECISIONS / ROADMAP entries. Keep both sides on rebase; regenerate PNGs and the
   migration after the final rebase.
4. **Co-teaching**: everything uses the answering context of `links/page.ts`; a test covers it.
5. **Listen** quality on real phones is unknown, especially Turkish voices: a person's check.
6. **The budget**: watch it per part, not at the end.

## 9. Open after S47 (person checks, not build work)

Build work still open at the end of S47: none. The guide screenshots of the student page (`student-page`,
`student-simple`, `student-simple-how`) were retaken in the third review (D-279), and the Student page panel
(`student-page-settings`) in the fourth review (D-280); retake them again with
`npm run docs:screenshots` after any later change to a student screen they show.

- Listen with Turkish and English voices on a low-end Android phone and an iPhone.
- Simple tried with a few first and second graders (Sare).
- Turkish words read through by Sare in place.
- The Linux visual baseline refreshed after the push.
