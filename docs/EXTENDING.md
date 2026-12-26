# Extending Class Compass: modules, themes, languages

Owner request 2026-11-07 (D-069, D-070): adding a module or a theme must be easy, and a theme is
more than colours. This guide is the checklist. Every rule in CONVENTIONS.md still applies.

Both registries are **one list per side** and are test-enforced, so a forgotten line fails
`npm run check` instead of silently doing nothing.

| | Shared key list | Server | Client |
|---|---|---|---|
| Module | `src/shared/modules.ts` (`CONTEXT_MODULE_CATALOG`) | `src/server/modules/<m>/manifest.ts`, listed in `src/server/modules/index.ts` | `src/client/modules/<m>/manifest.tsx`, listed in `src/client/modules/index.ts` |
| Theme | `src/shared/themes.ts` (`THEME_KEYS`, built-in) | `classes.theme`: a built-in key or an enabled theme package (`assertThemeUsable`, D-158) | `src/client/themes/<t>/`, listed in `src/client/themes/registry.ts` |

## Add a module

Start with the scaffold. It generates the skeleton, the registry lines and a test stub:

```sh
npm run new:module -- homeworkTracker --dry-run   # list what would change
npm run new:module -- homeworkTracker
```

It creates:
- a line in `CONTEXT_MODULE_CATALOG`, disabled by default (the administrator's availability). For a module that should be available but off in each class+subject until its teacher switches it on, set `defaultAvailability: 'enabled'` and `contextDefault: 'off'` instead (S25d, D-188: Lesson goals); without `contextDefault` a teacher's switch starts on;
- `module.<key>` in `en.ts` and `tr.ts` (the student page names modules), `<key>.title` and `<key>.placeholder` in the staff dictionary `areas/staff/en.ts` and `tr.ts` (D-182), with the Turkish lines marked `// TODO(tr)`;
- the server manifest and an empty `commands.ts`;
- the client manifest with a placeholder dashboard slot;
- `tests/server/<key>.test.ts`, with `it.todo` entries.

The result typechecks and passes the manifest tests (`tests/scripts/scaffold.test.ts` proves this).
The placeholder panel is **not** a finished feature. Replace it before ticking any ROADMAP box.

### School-wide modules (S12, D-127)

A module that the administrator switches on for the whole school (not per class+subject), like Super
Speakers, is listed in `SCHOOL_MODULE_CATALOG` instead of `CONTEXT_MODULE_CATALOG` (move the
scaffold's line). Its `policyKey` is still the key; it has no `config`; gate it with
`isModuleAvailable(db, key)`. Admin → Modules shows it under "School-wide modules". Its report and
timeline contributions appear while the school switch is on. If it needs its own principals (links,
screens), add an access class in `define.ts` (`ACCESS_CLASSES`), a cookie and a resolver in
`lib/http.ts`, and extend `tests/server/permissions.test.ts` so a session of the new class is proven
to reach only its own endpoints (see D-128). A separate client entry (its own HTML file, like
`scorer.html` and `board.html`) goes into `vite.config.ts` (`input` and the dev rewrite) and is served
by `app.ts` with `no-store`. Super Speakers pages may be served on their own origin (S14f, D-157): a new scorer or board endpoint goes under `/api/scorer…` / `/api/board…` (the CSRF origin class follows the path), and a new page or file they need goes into the speakers-host allow-list in `src/server/lib/speakersHost.ts`.

### Server manifest (`defineServerModule`)

| Field | What it does |
|---|---|
| `key` | The folder name (unique). |
| `policyKey` | The catalogue key that switches the module per class+subject; `null` for always-on core modules. |
| `routes(app, deps)` | Endpoints declared in `src/shared/contracts/<m>.ts` with `endpoint()` and registered with `route()` (access classes, ownership checks in services). |
| `commands` | Outbox commands declared with `command({...})` from `lib/commands.ts`. Only manifests register them (test-enforced). Classroom writes go through commands, which audit and use `ctx.now()`. |
| `lessonState` | `{ key, stamp, build }` contributors to the polled lesson state (classroom-safe only; `stamp` feeds the ETag). Optional `endedBody(db, context, lesson)` (S37, D-218): the body for an ENDED lesson when End Lesson is filled in later; it must be a pure read of that lesson and its own day (no `ensure…`, lazy creation, settle or audit); omitted = null. |
| `lessonSummary` | S28a (D-197): `{ key, build(db, lesson) }` contributors to the "Lesson saved" summary after End Lesson (`summaryOf`: the `lesson.end` result and `GET /api/classroom/lessons/:lessonId/summary`). Classroom-safe only; `key` is a field of the shared `LessonSummary` (`lessonGoal`), rendered by `LessonSummaryView`; return null when there is nothing to show and while the module is off for the class+subject. |
| `endSteps` | `endLessonStep({ key, module, order, input, apply, when?, teacherPart? })`. `module` must equal `policyKey` (checked at start-up). Order below 100 runs before the core reflection. `teacherPart` (D-356) says what Finish later may leave open: `'whole'` = the step is the teacher's alone, and its input sent as `null` is not applied at the end; `'answers'` = the step always runs at the end, and only its teacher answers may follow; omitted = a class step, never applied after a teacher ended the lesson. Every step declares `hasAnswer`: an answer that comes too late is named in `notApplied`, and only a step with a real answer can close a waiting teacher part from another device. The optional `when(db, contextId, lesson)` (S13c, D-126; the lesson since S25d, D-188) leaves the step out unless it applies (the achievements "Well done!" step, order 70, only when the class chose it; the Lesson goals review, order 90, only when the lesson has a goal). Steps are for what a person answers: a lesson nobody ended ends by itself (S37, D-218) and runs **no** step, so what a step records stays "not recorded"; anything that must happen at every end (closing a round, stopping something) belongs in `lessonCloseHooks`. An End Lesson that arrives after that end (it was open on the board, or queued offline) still runs every step on the ended lesson, after its close hooks: `apply` must work there (write only what the teacher answered). A step that cannot be applied any more declares `canApplyLate(db, lesson)` returning false; it is then skipped and named in the summary's `notApplied` (Secret Students does after the deadline, and for a board's end that arrives late on a locked screen; a locked save of the fill-in page is refused whole before any step, D-230). Secret Students is applied late too (the round is revealed in the teacher area by `secret.reveal` / `secret.recordOutcome`, which accept the fill-in lesson through `lessonForFillIn`; its reads are `endedBody` and `lessonFillInSecret`). A late End Lesson saved offline counts from its `clientTime` (when not before the lesson's start and not in the future) against the fill-in deadline. |
| `startSteps` | S14b (D-149): `startLessonStep({ key, module, order, input, onResume?, apply })`, the server side of a client start step whose `useContribution` sends `lesson.start` `steps[key]`. Runs inside the start command after the lesson row and the start-screen attendance; a missing input skips it, an invalid one fails the start (`START_STEP_INVALID`). `onResume: true` also runs it when the start resumes a running lesson (per-day data, like the assistant's duty ticks). `apply` may return `StartStepNotes` for the start result (`dutiesDropped`, `dutiesSkipped`). Every server start step needs a client start step with the same key (test-enforced). |
| `lessonCloseHooks`, `attendanceListeners` | Synchronous hooks inside the writing transaction (D-067). |
| `lessonCancel` | D-360: `{ blockedBy(db, lesson), undo?(ctx, lesson, opId) }`, for a module that stores something for a lesson or whose records a person makes during one. `blockedBy` answers which kinds of records (`LESSON_CANCEL_BLOCKS` in `shared/lessonCancel.ts`, with a string `lesson.cancel.block.<kind>` in both languages) people made since the start; it is a pure read in the classroom poll, so keep it cheap. `undo` runs in the cancelling transaction, puts back what the start wrote (`auditsSinceStart` tells the start's own rows by `byStart`) and returns counts only, for the audit row. `undoOrder` defaults to 0; attendance runs after these undos so `keepsAttendance(db, lesson, change)` can protect records a restored mark would hide. These rules run also while the module is switched off. A new table with a `lesson_id` fails `tests/server/lesson-cancel.test.ts` until its module has a rule. |
| `activityListeners` | S13c (D-126): `(ctx, activity) => void`, called inside the writing transaction when a module calls `emitStudentActivity(ctx, { source, studentIds, contextId?, subjectId? })` from `lib/activity.ts` after a student-related write (goals, evidence, reflections, homework marks, assistant duties, Secret Student outcomes). Achievements re-evaluate their rules here. A new module whose data should earn badges emits activity and adds a rule event to `RULE_EVENTS` / `EVENT_SOURCE` (`shared/achievements.ts`) with its fact in `achievements/facts.ts` and `domain/achievements.ts`. |
| `activityRetractListeners` | S38e (D-225): `(ctx, retraction) => void`, called inside the writing transaction by `retractStudentActivity(ctx, { source, studentIds, contextId?, subjectId?, batchId })` from `lib/activity.ts` after student work was TAKEN BACK. Only the Undo of a Class Points give (inside its 10 minutes) calls it; a void in the teacher area, a reset or a take-away never does. `batchId` is the command whose work was taken back: the module passes the same `batchId` to `emitStudentActivity` when it gives, Achievements stores it on the automatic awards that emit made (`student_achievements.source_batch_id`) and, on a retraction, checks exactly those awards whose rule event is fed by that source and takes back the ones whose rule no longer holds (reason `undo`, audited). Attribution is never by time, and it does not depend on the Achievements switch (Second review 2026-11-30). A module that offers a way to take work back quickly and has badge rules calls it; nothing else should. |
| `reports`, `timeline`, `studentPage` | S11 and S10 hooks. Each contribution is stamped with the manifest's `policyKey` when it is registered, and `reportContributions` / `timelineContributions` / `studentPageContributions(db, contextId)` return only those of core modules and of modules enabled for that class+subject, so a switched-off module's section is never served (CFG-2, ACC-12). **Reports** (S11, D-091): `{ key, order, meta, build(ctx, scope) }` returns a `ReportSectionData` (title, optional note, tables of typed cells) or `null`. `scope` gives the context, period, viewer (`teacher` / `admin`), optional student, the students in the class in the period, `enrolledOn(studentId, date)`, the lessons held and `closed`, the closure days of the school's holiday calendar in the period (S25b, D-186: leave them out of every school-day count, e.g. `schoolDaysBetween(range, today, undefined, scope.closed)`, and show a week whose school weekdays are all closures as `CLOSED` with `weekKind` from `domain/holidays.ts`). Build cells only with `src/server/modules/reports/cells.ts` (`n(v, d)` with its denominator, `NR` not recorded, `ABSENT`, `NA` not in the class, `CLOSED` no school, `text(then, now)` for renamed labels, `date`, `range`, `student`, `days`); never return 0 for something not recorded and never an overall score (RPT-5). A table's `chart` is drawn from the table's own rows, and the table is always shown with it. Hide notes from `viewer: 'admin'` where the teacher wrote them for themselves. Orders in use: 10 overview, 15 lesson topics, 16 lesson goals, 20 attendance, 30 counters, 40 homework, 50 goals, 60/61 reflections, 70/71 assistant and Secret Students, 80 grouping history, 90 achievements, 92 Class Points (minus counts only for the teacher, D-225), 95 Super Speakers. CSV and print come for free. `meta` (S14e1, D-153) is the section's entry in the report catalogue that saved report views and the Customise tree use: `{ title: <i18n key>, tables: [{ key, title, perItem? }] }`, listing every table `build` may return (`perItem: true` for one table per item, keyed `<key>-<id>`, like the counter tables). `build` runs only when the section is requested (`ReportInput.sections`), and the reports module keeps only the requested tables; `tests/server/report-views.test.ts` and the demo-history test check `meta` against the tables actually produced. A new section may also be added to a built-in view in `src/shared/reportViews.ts` (`BUILTIN_VIEWS`). **Timeline**: `{ key, order, build(ctx, scope, studentId) }` returns dated `TimelineEvent`s for one student (only what the teacher may see; no pre-reveal Secret Student identity, no private notes). The student page (S10) serves `studentPage`: the key and data shape must be in the shared `StudentPageSection` union and its screens in `src/client/student/sections.tsx` (S14d, D-151; S47: `STUDENT_SECTIONS[key]` lists `{ screen, label, Icon, on?, tile?, show?, isNew?, mark?, render }`: `on(view)` says whether the child's page view offers the screen (default: its tile is in `view.tiles`), `tile: false` keeps a screen off home, `mark` puts a count on the tile; a new screen name goes into `SCREENS` in `student/nav.ts`; long input is split into short steps with `step` in the address). Since S47 (D-260 to D-262) a teacher orders and switches the tiles per class+subject, and a tile off is the feature off **on the server**: a new student-page feature gets a tile in `STUDENT_TILES` with its module in `TILE_MODULE` and its section key in `SECTION_TILE` (`src/shared/studentPage.ts`), its name in the teacher panel's `TILE_LABEL`, and a check in every student endpoint behind it (`assertTileOn` / `tileOn` from `links/studentPageSettings.ts`, refusing with `TILE_OFF`); the tile order on home comes from `effectivePage`, never from a list in the client (CONVENTIONS → "Student page layouts and tiles"). |
| `classroomCard` | S14e2 (D-154): `{ key, order, build(ctx, { studentId, context, cls, today }) }` adds an item to the classroom student card, which a tapped name opens on the classroom display (`classroom` access, works while the teacher area is locked). The students module checks ownership and enrolment today first and builds only the items of core modules and modules enabled for the class+subject. `key` and the returned data must be a member of the shared `ClassroomCardItem` union (`src/shared/contracts/classroomCard.ts`): positive things only, never attendance, homework, goals or student text, levels, Secret Student data, notes or ranks. Return `null` when there is nothing to show (never a zero that reads as failure) and add the item's renderer to `modules/lessons/board/StudentCardDialog.tsx`. Orders in use: 10 achievements, 15 Class Points (total and selected character), 20 Super Speakers, 30 assistant, 40 counters. `tests/server/classroom-card.test.ts` checks the keys against the union. |
| `notificationSink` | S14e3 (D-155): only the notifications module declares one; it receives every `notify()` event from `lib/notify.ts`. A module whose students do something a teacher should hear about calls `notify(ctx, { category, studentId, subjectId, entity, entityId, actorUserId? })` inside its write (ids only) and adds the category to `shared/notifications.ts` (CONVENTIONS → Teacher notifications). |
| `config` | `{ schema: z.object({...}), defaults }`. A teacher's patch is validated with `schema.partial().strict()`; an invalid one gets 400 `VALIDATION` with `details.reason` `INVALID_MODULE_CONFIG`. Services read it with `moduleConfig(db, contextId, module)`, which returns the defaults overlaid with the stored values that pass the schema (an invalid stored value, e.g. from before SX, falls back to its default); never read `getModuleConfig` (raw JSON) in a service. Services write with `mergeModuleConfig`, which validates the patch the same way. Defaults must satisfy the schema (test-enforced). |

The list order in `SERVER_MODULES` is the registration order, which matters for hooks that run in
sequence.

### Offering a module's data to AI tools (S14h1, D-160, D-161)

AI tools (`/mcp`) get a module's data only through its contracts:

1. Add `mcp: { scope, tool, description, readOnly, cost? }` to a `classroom`, `teacher` or `admin`
   endpoint in `src/shared/contracts/<m>.ts` (registered with `route()`). `scope` is one of
   `MCP_SCOPES` (`src/shared/mcp.ts`): teacher scopes for teacher endpoints, `settings:admin`,
   `themes:write` or `school:read` for admin endpoints. `tool` is a unique snake_case name. A
   hand-written tool for both roles (`role: 'any'`) with a scope names the administrator's scope in
   `scope` and the teacher's in `teacherScope` (S27d, D-196: `import_theme_draft` asks administrators
   for `themes:write` and teachers for `themes:draft`); read the needed scope only with
   `requiredScope` (`modules/mcp/registry.ts`). A change tool may add `precheck` (its own check of the
   arguments): the Assistant chat refuses a call that fails it instead of showing a card.
   `description` is for an AI client: what the tool returns, what it changes, what is withheld.
   Reports and other heavy reads set `cost` (5); the default is 1.
2. Mark the output schema: every string field that could hold personal data gets
   `.meta(pii(kind))` (`none`, `label`, `teacherText`, `staffName`, `studentName`,
   `studentInitials`, `studentText`, `authoredText`, or a kind that never leaves: `note`, `level`,
   `file`, `secret`, `linkToken`). Ids, keys and dates (`id`, `…Id`, `key`, `…On`, `date`, `from`,
   `to`, `status`, `timezone`, `today`) need no mark. A whole object or array can be marked at once.
3. `npm run check`: `tests/server/mcp-privacy.test.ts` checks the marks, calls the new tool (add its
   arguments to `argsFor` there when its required fields are not plain ids) and scans the result for
   marker names and student texts in pseudonymous mode.

A tool that combines several endpoints is a hand-written tool in `src/server/modules/mcp/tools.ts`
(`handTool({...})`, calling endpoints with `callEndpoint` so their checks run). Never expose
exports, erasure, backups, credentials, link tokens or files.

### Client manifest (`defineClientModule`)

| Field | What it does |
|---|---|
| `key`, `policyKey` | Same meaning as on the server. Every client `policyKey` needs a server manifest with the same key (test-enforced). |
| `i18nNamespace` | Prefix of the module's strings. Keys under it must exist in en and tr (the staff dictionary, unless the student page shows them: D-182). |
| `dashboardSlots` | `{ key, module, order, dock?, Component }` on the classroom board (S14b, D-148), shown only while the module is enabled. `key` is the slot's box in `BOX_CATALOGUE` (`src/shared/classroomLayout.ts`): add an entry there with its default place (`row` or `dock`), whether it may be a box and/or a dock button, and its minimum width/height (test-enforced). `dock: { Icon, label, useBadge? }` is its dock button (a badge is a short count the class may see); a slot without `dock` renders its own control in the dock (the attendance button). `Component` gets `{ context, lesson, presentation }`: `'box'` on the board, `'dock'` in the full-screen view its dock button opens (show feedback and undo inside it). A slot may render `null` when it has nothing to show (its box then disappears). **Joining two modules in one dock button (S38a, D-226):** `mergesInto: '<slot key>'` on a slot means the registry leaves it out (no box, no dock button) while that other slot's module is on for the class (Achievements names `classPoints`, so a class with both has one button); `dock.labelFor(context)` lets the hosting slot name its button after what is on ("Points and achievements" with both, the module's own name alone; it reads `context.modules` only); `takesPlaceOf` on the hosting slot's `BOX_CATALOGUE` entry makes `effectiveLayout` put it where the replaced box was in a stored layout, so `achievements` stays in `BOX_KEYS`. The merged module offers its panel as a tab of the combined give screen through the client manifest hook `giveTabs` (`GiveTab`: `{ key, into, module, order, label, Component }`, read through `giveTabsFor` in `registry.ts`). No board file names either module. **A box with no button (S45, D-234):** a `BOX_CATALOGUE` entry with `parked: true` is a box only: while it is not in a row it sits in the layout's `dock` list without being drawn as a button (the layout editor lists it as "not on the screen" and offers "Take off the screen" instead of "Move to lesson tools"), so the invariant "every available box is placed once" holds. Its slot has no `dock` and names itself in the editor with `boxLabel` (a message key). Use it for something the class only reads (the Class Points box); never rename a key to split a box from its button: add a key, and teach `migrateLayout` (`src/shared/classroomLayout.ts`) what an older stored layout meant. **Where an opt-in box goes (S46, D-245):** `nextTo` is an ordered list of `{ key, w }`: the box goes right after the first of them that is in a row with room. A box that may give way names where it goes (`movesTo: { after, afterMinW? }`, the counters after the timer, which they never make narrower than 4): when a box added beside its partners finds no room in their row, those boxes move first (never the partner itself, never into a new row), on a copy kept only when the box then fits (`addBesidePartners`, also used by "Show as a box"). `ROW_SHAPES` lists the widths a row gets when it holds exactly those boxes after an automatic addition, applied only while it held the board's own widths. `placeMinW` is the narrowest the board makes a box by itself when that is more than `minW` (the teacher may still resize to `minW`). |
| `startSteps` | `startStep({ key, module, order, title, initial, Component, useContribution?, useWarmup? })` in Start Lesson. `Component` gets `{ context, value, onChange }`; the value is kept in the per-class start draft. `useContribution(context, value, enabled)` is a hook (called for every registered step, with `enabled` false when the module is off, and then it must add nothing) that returns `{ input, ready }`: `input` is the step's part of the one `lesson.start` command (attendance adds `attendance` + `othersPresent`, routines add `routineTemplateId`, the assistant adds `steps.assistant`), and `ready: false` keeps "Begin" disabled (e.g. while loading). A module's own data goes under `steps[<key>]` with a server `startSteps` entry (S14b; `steps` is merged key by key); only core fields extend `LessonCommands['lesson.start']` itself. `useWarmup(context, enabled)` (S26b, D-190) is a hook for data the step's screen shows that `useContribution` does not load with the initial value: it runs on the classroom's "no lesson" screen, so the data is on the device for an offline start; its query key must be accepted by `isOfflineKey` (`lib/offlineClassroom.ts`, classroom-safe keys only). |
| `endSteps` | `endStepUi({ key, title, audience, initial, Component, TeacherPart?, stillOpen? })`. `key` equals the server step key; every server step needs one (test-enforced). **`audience` (D-356)** is the part of End Lesson it is shown in: `class` = the first part, on the display children see, so `Component` renders nothing private, not even hidden or as an accessible name; `teacher` = the second part, behind the neutral cover. A class step that also asks the teacher something puts that half in `TeacherPart`: both halves share the step's one value (`value` / `onChange`), and a late fill-in shows only `TeacherPart`, so there it must also offer what the class half does. A class step that can be left undone declares `stillOpen(state)` (pure, from the lesson state): the cover then does not say the class part is done, without naming the step. It must match the server step's `teacherPart` (test-enforced): `teacher` = `'whole'`, `TeacherPart` = `'answers'`, a plain class step = omitted. |
| `studentCardAddons` | `{ key, module, useAddon }`: a `summary` beside the student heading, `header` rows above the grid and per-card extras (counts, the attendance chip, `marks`: small `{ key, Icon, value, label }` pills such as this lesson's achievements or the group number, an icon and a number with `label` as the spoken name; the marks of all add-ons are shown together, D-177; S46, D-242: `cornerTag: { value, label } | null`, a number in the card's top-right corner, nothing at 0; `justGot: { key, sign, value, words, label, endsAt, fade } | null`, a line over the counter row's count and level meter for a while (never over a chip, a mark or the double-tap notice where there is room), beside the + button, never covering it, its `key` restarting it; both are drawn over the card and are not part of the card's shape, and the add-on's result may set `reservesCorner: true` to keep every card's corner free while it is on, a class-level fact). `useAddon` is a hook that is always called; with `enabled` false it fetches nothing and returns null. |
| `teacherPages` | `{ key, path, labelKey, Icon, order, menu?, group?, setupTab?, module?, Component }`: the route `/teacher/<path>` inside the PIN gate plus, unless `menu: false`, a tile and nav link (a sub-page such as counter history sets `menu: false`). S14e3 (D-156): `group: 'today'` puts the tile on the teacher menu (daily work only); `group: 'setup'` with `setupTab: 'classes' \| 'lessons' \| 'progress'` puts it in the Class setup hub (both test-enforced for every menu page); `module` hides the tile while the module is off in all of the teacher's class+subjects, and the address then shows an empty state. S24 (D-184): `media` (a `MediaModule` such as `'media.avatarPictures'`) hides the tile and link while that admin media flag is off; `useBadge` is a hook returning a count (or null) shown on the tile and link with its words for screen readers (a background poll, like the Avatar pictures count). `tour: { order, text }` (D-359) adds a stop to the teacher's guided tour at this page's tile ("Add a stop to the guided tour" below). `Component` gets `{ search }`, the URL's string search parameters. Link with `<Link to="/teacher/$page" params={{ page: 'x' }}>` (add `search={{ id }}` to preselect something). |
| `settingsPanel` | `{ Component }`, shown under the module's switch on the class settings page. |
| `invalidations` | Outbox command prefix to the query keys to refresh. |
| `boardWatchers` | S16c (D-165): `{ key, Component }` mounted invisibly with the lesson board (`{ context, layoutSource }`); renders nothing and never sends student data (the one exception: the Class Points step celebration shows a dialog, D-224). |
| `maintenanceTabs` | S16c (D-165): `{ key, order, label, Component }`, a read-only tab on Admin → Maintenance after the built-in ones. |

Ordering is deterministic: lists are sorted by `order`, then by `key`. Orders must be unique per list
(test-enforced), so pick a free multiple of 10.

**Add a stop to the guided tour (D-359).** The tour is for the first minutes of a new person, so most pages
do not belong in it; a stop must replace or beat one that is there.

1. *A module's page on the teacher menu:* give its `teacherPages` entry (`group: 'today'`)
   `tour: { order, text: 'tour.teacher.<key>' }`. The tile already carries the marker, the title is the page's
   `labelKey`, and the stop disappears with the tile when the module is off. Core stops use the orders 10, 20, 30
   and 90, Reports 40; the order follows the quick start guide. Core never names the module.
2. *Another control on the teacher menu or the administration home:* put `data-tour="<key>"` on the control and
   add `{ key, order, title, text }` to `TEACHER_CORE` or `ADMIN_STOPS` (`src/client/tour/staffStops.ts`).
3. *The student page:* the same with `STUDENT_STOPS` (`src/client/student/StudentTour.tsx`), for a control on home.
4. Write the text in English and Turkish (one or two sentences, no title repeated), stay under the limits, then
   update the lists in `tests/client/guided-tour.test.tsx` and `e2e/guided-tour.spec.ts` and look at the stop on a phone and
   at 200 % text, also on a short screen (`TOUR_SHOTS=<folder> npx playwright test e2e/guided-tour.spec.ts` saves every stop).

**Board-only avatar override (S38c, D-223):** `studentCardAddons.cardProps` may provide
`replacementPictureUrl`. `StudentCard` passes it to `Avatar` for that view only, falling back to
the normal avatar if the image is unavailable. A module supplies only its scoped URL; never edit
the avatar directory or the student's own avatar for a board decoration.

### Checklist

- [ ] Catalogue line in `src/shared/modules.ts` (the scaffold adds it).
- [ ] Server manifest listed in `SERVER_MODULES`. Client manifest listed in `CLIENT_MODULES`.
- [ ] Contracts in `src/shared/contracts/<m>.ts`, with access classes and output allow-lists.
- [ ] Classroom writes are commands with audit, `ctx.now()` and `lessonForCommand` for lesson-scoped writes.
- [ ] Gate with `assertModuleEnabled`. Disabled modules keep their data.
- [ ] Schema changes appended to `src/server/db/schema.ts`, then `npm run db:generate -- --name <stage_desc>`.
- [ ] Every string in en **and** tr. Translate the scaffold's `TODO(tr)` lines.
- [ ] Teacher-editable class-facing labels are edited with `LangFields` + `useEditorLocales`; defaults seeded as rows for a class+subject are written with `inLocales(…, seedLocales(cls))` and completed by an `onClassLanguageChanged` listener registered in `routes` (CONVENTIONS → Class language, D-172).
- [ ] UI from `src/client/ui`, semantic tokens only, theme slots via `useTheme()`, `<ThemeIllustration>` and `<Mascot>`. Never branch on a theme key.
- [ ] Tests: HTTP behaviour, permissions (`permissions.test.ts` covers new endpoints automatically), audit, replay. Name requirement IDs in the tests.
- [ ] ROADMAP: add the boxes and tick only what is done. Add DECISIONS entries for new patterns.
- [ ] A demo history generator (below), so the test VM shows the module with weeks of data.
- [ ] Optional: endpoints useful to AI tools opt in with `mcp: {...}` and mark their output with `pii()` (above).
- [ ] Teacher pages set `group`, `setupTab` and `module` (S14e3). If students do something a teacher should hear about: a `notify()` call and a notification category (S14e3, D-155).

## Demo history generators

`seed:demo-history` (OPERATIONS.md, test VM) fills the demo school with about nine past school weeks
of fictional history. It is driven by `src/server/seed/history.ts` and one small generator per module
in `src/server/seed/history/<module>.ts`, listed once in `HISTORY_GENERATORS`
(`src/server/seed/history/generators.ts`). The run builds a weekly timetable for every class+subject,
then walks the school days in order (Europe/Istanbul or the school timezone, weekends and a few fixed
holidays skipped), starting and ending every lesson through the real commands on a backdated clock.
The engine itself is `runHistory(deps, { year, classIds, admin, weeks, generators?, seed?, auditAction? })`:
`seed:showcase` (S50, D-300) runs it on the ODTÜ classes it adds, with `HISTORY_GENERATORS` minus the
school-wide Super Speakers one plus `makeShowcaseGenerator(warn)` (`src/server/seed/showcase/generator.ts`), which
does in those classes what some generators do only in named demo classes (Class Points, Lesson goals) and
adds what a first visit should see ("by when" days relative to today, a pinned goal, student page
settings, this week's podium). A generator that is keyed to a demo class name or login does nothing there.

A generator is `{ key, module, …hooks }` (`HistoryGenerator` in `history/types.ts`):

| Field / hook | When it runs |
|---|---|
| `key` | Name in the printed summary (`h.count(key, 'what', n)`). |
| `module` | The catalogue key (`src/shared/modules.ts`), or `null` for core. The generator is skipped for a class+subject where the module is off, and everywhere when the key is not in this build's catalogue, so a generator can be merged before or after its module. A school-wide module (`SCHOOL_MODULE_CATALOG`, off by default) is switched on by its own generator in `setupSchool` (Super Speakers); so is an opt-in context module (`contextDefault: 'off'`), whose generator switches it on in `setupSchool` for a few class+subjects through the teacher's own endpoint (`setContextModule` as `plan.ctx`, audited), after which its other hooks run there (Lesson goals in 3-B and 4-C English and 3-A Mathematics, S28a, D-197; Class Points in 3-A English, S38a, D-219). |
| `setupSchool(h)` | Once for the whole school, before the class+subject setups: switch a school-wide module on, make its links (as `h.admin`); switch an opt-in context module on where its teacher would use it. |
| `setup(h, plan)` | Once per class+subject before the first lesson: settings, defaults, plans. |
| `startOfWeek(h, plan, week)` | Monday morning, before the week's first lesson. |
| `startInput(h, plan, date)` | Fields merged into the `lesson.start` payload; Start Lesson step inputs go under `steps: { <stepKey>: input }`, and the `steps` of several generators are merged (S28a). |
| `duringLesson(h, lesson)` | While the lesson runs. Place events with `h.during(lesson, 0…1)`. `lesson.state` is the polled lesson state (counters, assistant, groups); `h.present(lesson)` lists who is in the room. |
| `endSteps(h, lesson)` | End Lesson step inputs merged into `lesson.end` (`{ <stepKey>: input }`). |
| `afterLesson(h, lesson)` | Teacher-area work after the lesson (also after an abandoned one). |
| `endOfWeek(h, plan, week)` | After the week's lessons: evening and weekend work (set the time with `h.setTime(h.at(day, 'HH:MM'))`). |
| `endOfSchoolWeek(h, week)` | Once per week for the whole school, after every class+subject's `endOfWeek` (school-wide work, e.g. the week's Super Speakers points). |
| `finish(h)` | Once after the last week: work earlier today, before `h.realNow` (this week's board podium). |

Rules:
- **Write through the app.** Classroom actions go through `h.command(plan.ctx, type, payload)` (the real
  `executeCommand`: audit, command log, `ctx.now()`); a refusal throws unless its `details.reason` is
  in the `allow` list. Teacher-area and student-page actions call the module's service with
  `h.call(endpoint, serviceFn, ctx, input)`, which validates `input` with the endpoint's own schema.
  The student page context is `h.student(studentId)` (the student's permanent link) and the
  administrator's is `h.admin`; a scorer context is `h.admin` with `user: null`, `scorer` set and a
  `scorer` actor. Insert rows directly only where no service exists, and say so in the generator's
  header.
- **Respect the boundaries.** A generator never reads tables another module owns privately (Secret
  Student selections, private notes): it uses what the commands and services return (the reveal
  result, the private-note service), so the boundary tests stay green.
- **Deterministic and fictional.** Use `h.rand/chance/int/pick/shuffle` (mulberry32), never
  `Math.random`; text comes from `history/text.ts` (short child-like English and Turkish sentences,
  links only on example.org / example.com / example.net). Student text must pass the S13c text checks
  (D-123; the services refuse it otherwise, and a test checks every student string in `text.ts`). Keep
  cross-hook state in `h.memo(key, init)`. Never print or log link tokens.
- **The past only.** `h.setTime` refuses an instant at or after the real "now". Lessons never fall on a
  weekend or a holiday.
- Keep it cheap: the whole run (one transaction, about 20–30 s on a laptop) must stay under a minute
  on the test VM. Every student activity re-evaluates the achievement rules once badges have started,
  so the history starts them (quiet backfill) only in the last full week.
- `tests/server/seed-history.test.ts` checks that every generator of a module that is in the catalogue and
  switched on in the demo school (or school-wide) creates something, so a new generator is covered
  automatically.

Example (a points module):

```ts
export const pointsGenerator: HistoryGenerator = {
  key: 'points',
  module: 'points',
  duringLesson(h, lesson) {
    for (const studentId of h.present(lesson).filter(() => h.chance(0.2))) {
      h.during(lesson, 0.3 + h.rand() * 0.6);
      h.command(lesson.plan.ctx, 'points.award', { contextId: lesson.plan.context.id, lessonId: lesson.lessonId, studentId, points: 1 });
      h.count('points', 'points awarded');
    }
  },
};
```

## Add a theme

> **Agents: read [THEMING.md](THEMING.md) first.** It explains the sound packs, the SoundManager,
> celebrations and the time's-up announcement (S13b, D-110), theme packages (S14g, D-158), palette
> design, every colour token and every limit, with recipes for a new theme, a theme package, a new
> sound event, a new token and a new celebration trigger.

**A theme without code (S14g, D-158).** Most new looks do not need a built-in theme: an
administrator imports a **theme package** (JSON) on Admin → Themes. Start from Export of the closest
theme and follow THEMING.md → "Theme packages". Make a built-in theme only when it needs art or
motions the package format cannot express.

A theme is a folder `src/client/themes/<key>/` that fills **every** slot of `ThemeDefinition`
(`src/client/themes/types.ts`). Start with the scaffold, which copies the default theme with renamed
identifiers so the tests stay green while you change it:

```sh
npm run new:theme -- ocean --dry-run
npm run new:theme -- ocean
```

It adds the key to `THEME_KEYS` (so the server accepts `classes.theme = 'ocean'`), the folder, the
registry line, the names in en and tr (Turkish marked TODO) and `tests/client/theme-<key>.test.ts`.

**Hidden skeletons (S56g, D-321).** A key can be registered before its theme is finished, so that several
themes can be built at the same time without touching the shared lists. A skeleton folder has `index.ts`
(`skeletonTheme(key, {...})` from `themes/skeleton.ts`), `tokens.ts` (a full palette that passes every
check) and `acceptance.ts` (`skeleton: true`), and no `art.tsx` or `pictures.ts`. Its key is in
`THEME_KEYS` **and** in `SKELETON_KEYS` (`src/shared/themes.ts`), which keeps it out of the pickers, the
theme writes, the package `base` and `mascotFrom` lists and the AI tools. To finish the theme, fill its
folder, set `skeleton: false` in `acceptance.ts`, delete its line from `SKELETON_KEYS`, and run
`npm run docs:theming` and `npm run docs:theme-examples`. Loop over `SELECTABLE_THEME_KEYS` where people
choose or look at themes, and over `THEME_KEYS` where every registered theme must hold (tokens, contrast,
layout). A skeleton is drawn only under `drawnKey(key)` (the catalogue, the tests); in e2e,
`putClassTheme` and `drawSkeleton` (`e2e/helpers.ts`) show it on the board.

**A finished built-in wins over an imported theme with the same key** (`builtinWins`, D-321). Before you
add a key, check whether a school has imported a package under it. While the key is a skeleton its classes
keep that package; from the deploy that finishes the theme they show the built-in.

### Slots

| File | Slot | Notes |
|---|---|---|
| `tokens.ts` | `colors` (`COLOR_TOKENS`) | Use `themeColors({...})` from `../base.ts`; it derives counter, segment, icon and pattern colours. Covers surfaces, text, accent, focus, success/warning/danger, display banner, counter levels 0–3 with edges, counter colour keys, avatar text, icon accent, decoration, pattern, mascot and art colours. **Colour literals live only in `base.ts` and the `tokens.ts` files** (lint-enforced). |
| `tokens.ts` | `typography` | Body and display font stacks (system fonts only: nothing is downloaded and CSP is `font-src 'self'`), four weights, letter-spacing. |
| `tokens.ts` | `shape` | Radii, border widths, shadows (use `var(--cc-shadow-color)`). |
| `tokens.ts` | `avatar` | Saturation and lightness for avatar circles (big, and small with 4.5:1 initials). |
| `tokens.ts` | `icons` | Stroke width, linecap and linejoin of the line icons (the icon accent style). |
| `art.tsx` | `Mascot` | Five poses `idle`, `cheer`, `thinking`, `celebrate`, `sleepy`, all distinct (test-enforced). Animals and Classroom use pictures: `pictureMascot(PICTURES)` from `themes/mascots/index.tsx` plus `mascotPictures: PICTURES` in `index.ts` (S52, D-305; convert new art with `scripts/mascot-pictures.ts`). A scaffolded theme starts with the default theme's pictures; SVG in a 100×100 box (tokens only) still works. |
| `art.tsx` | `Decoration`, `Pattern` (+ `patternSize`) | Corner decoration and background tile. Kept subtle by `decoOpacity` ≤ 0.6 and `patternOpacity` ≤ 0.15. |
| `art.tsx` | `illustrations` | `lockScreen`, `emptyState`, `threshold`, `startLesson`, `endLesson`, `celebration`, each in a 200×140 box and decorative (`aria-hidden`). The lock screen art must not hint at the page behind it. |
| `index.ts` | `motion` | `celebrate` and `threshold`. Each has `full` and `reduced` variants, plays once and lasts 150–1500 ms. `reduced` is opacity only (`FADE_IN`). No flashing: opacity changes direction at most once. |
| `index.ts` | `sounds` | A sound pack with one cue per classroom event (`SOUND_EVENTS`), usually `themeSounds({ root, wave, style, scale, gain, tempo }, overrides)` (`style`: an instrument style, S17b); `null` means silent. Synthesized only, gain ≤ 0.3, short cues ≤ 1.2 s, celebration cues ≤ 2.5 s (THEMING.md). |
| `index.ts` | `celebration` | `colors`: 2+ colour tokens for the celebration fireworks. |
| `scene.tsx` + `index.ts` (optional, S17a; Animals and Classroom) | `scene`, `frame`, `ambient`, `sets` | The theme engine (THEMING.md → "Scenes, frames, ambient and sets"): scene layers as React SVG components in `scene.tsx` with `viewBox`, `fit`, `anchor` (tokens only, within the package scene limits; the last layer is the phone strip); a frame from presets (`resolveFrame`); an ambient preset; sets. |

All art is coloured with `tok('name')` (that is, `var(--cc-name)`), never literals. Shared building
blocks (`Face`, `Arms`, `Scene`, `Sparkles`, `Confetti`, …) are in `src/client/themes/art.tsx`.

### Theme pictures (S56e, D-329)

A picture theme (a definition with `pictures`, D-320) ships its art as WebP files made by the pipeline, never by hand:

1. Keep the art outside the repository. Add an entry to `THEME_ART` in `scripts/theme-pictures.ts`: which file fills
   which slot. Sizes, byte limits and slot names are in `src/shared/themePackage/slots.ts`.
2. Try it in a folder outside the repository, and compare every tile and texture with its source at 1:1:

   ```sh
   npm run gen:theme-pictures -- --theme <key> --from <art root> --out <temporary folder>
   ```

   The art root is the folder containing the art rounds. For Pop Stage, use `--theme popstage` and pass the
   `theme-spike` folder to `--from`, not its `popstage2` subfolder.

3. Run it without `--out`. It writes `src/client/themes/<key>/pictures/<slot>.webp` (`<slot>.0.webp`, `<slot>.1.webp` …
   for sprites) and removes slot pictures the theme no longer has. `--strip top|center|bottom` picks the part of
   the scene the student strip keeps when the two have different shapes. If the whole scene is too small to read on a phone,
   give the theme's `THEME_ART` entry a `stripPart` (left, top and width as shares of the scene): the strip shows only that part.
   If a 16:9 screen cuts off something at the sides of the scene, give the theme `sceneEdges` (THEMING, D-333).
4. Import the files in the theme's `pictures.ts` and add the art's origin to `docs/ASSETS.md`.
5. Look at the student page on a phone (`npm run theme:review -- -g phone`). If the strip is too pale or shows the wrong part
   of the scene, set `stripStrength` (0 to 1) and `stripPosition` (0 the top, 100 the bottom) in the definition (D-328).
   Pop Stage uses full strength to keep its curtains visible (D-335).

6. Look at the class counter at Full. Both pieces must be seen from the back of the room: at 28, 32 and 36 px on the
   textured card, at least 90 % of the way round each piece has 3:1 within 2 px of its edge. The engine's thin line in
   `border-strong` round every piece counts and is enough for a drawn line of about 2:1; a paler piece needs a darker
   outline in the art. `tests/scripts/theme-counter.test.ts` measures the committed files (D-328), and
   `tests/scripts/theme-texture.test.ts` the text on the texture.

The script writes nothing when a picture is over its limit, would be scaled up, or is a proof or frame piece
(`_*`, `frame-edge*`, `frame-corner*`, `header-strip*`, `edge-mask*`, `inset-trim*`).
`tests/scripts/theme-pictures.test.ts` checks the committed files, also against the theme's `THEME_ART` entry. The build
keeps them as files (never base64) and the classroom's service worker precaches each theme's scene, pattern, corner
accent and idle mascot; the page fetches the other pictures of the theme in use into its cache (`useKeepPictures`),
and an update keeps the cached ones that are still in the build.

### Theme hooks (S14g, D-158)

| Hook | Where | Use |
|---|---|---|
| `validateThemePackage(textOrValue)` | `src/shared/themePackage/validate.ts` | The one check of a package (server, admin page, MCP, tests). |
| `assertThemeUsable(db, key)` / `effectiveTheme(db, key)` / `isThemeUsable(db, key)` | `src/server/modules/themes/service.ts` | Before writing a theme key / when sending one to a screen / with the stored key in an editor (`themeAvailable`), so a round trip keeps a switched-off choice. |
| `themeOf(key)`, `pickerThemes()` | `src/client/themes/registry.ts` | Resolve a key (falls back to the default); list choosable themes. |
| `registerThemePackage(pkg, status, key?)`, `loadThemePackage(key)`, `useAvailableThemes()` | `src/client/themes/custom.tsx` | Make a package a live theme or a preview; load the one the display needs and re-check it (ETag) so a replaced package appears; load the enabled ones for pickers. |
| `<ThemePicker value switchedOff>`, `<ThemeNameLabel theme switchedOff>` | `src/client/ui/ThemePreview.tsx` | Choose a theme; `switchedOff` when the stored choice is an imported theme that is not enabled now. |
| `useThemeLabels(def)`, `useThemeName(key)` | `src/client/themes/index.tsx` | A theme's names (imported themes carry their own). |
| `<SvgTree nodes>` | `src/client/themes/SvgTree.tsx` | Draw sanitised package art. |
| `<ThemeScene contained?>`, `<ThemeAmbient contained? motion?>` | `src/client/themes/Scene.tsx`, `Ambient.tsx` | S17a (D-166): the theme's scene and ambient animation (root layout; previews pass `contained`). |
| `<FrameOverlay surface boxKey? dialogSize?>` | `src/client/ui/Frame.tsx` | S17a: the theme's frame around a card (decorative overlays; nothing when the theme has no frame there). S56b: for a picture theme it draws the engine outline (`ui/OutlineFrame.tsx`) on the board's boxes and dialogs only. |
| `mascotSlot(OwnMascot)`, `MascotContext` | `src/client/themes/art.tsx` | S17a: built-in illustrations draw the active theme's mascot. |
| `themeSounds(params, overrides)` | `src/client/themes/soundPack.ts` | A built-in theme's sounds plus the parameters exported into packages. |
| `presetMotion`, `FONT_PRESETS`, `SHADOW_PRESETS` | `src/shared/themePackage/motion.ts`, `presets.ts` | Motions, fonts and shadows by name (built-in themes use them too). |
| `npm run docs:theming` | `scripts/theme-docs.ts` | Regenerate the token table, the limits and the package schema in the docs. |
| `npm run docs:theme-examples` | `scripts/theme-examples.ts` | Regenerate `docs/examples/<key>.theme.json` for every built-in theme (served over MCP; drift-tested, D-164). |

### What the registry gives you

- **CSS.** `installThemeStyles()` writes one complete token block per theme (`[data-theme='<key>']`, the default theme also on `:root`) plus its keyframes, so nested previews work.
- **React.** `ThemeProvider` (previews and catalogue), `useTheme()`, `<Mascot pose motion>`, `<ThemeIllustration name motion>`, `<ThemeDecoration>`, `<ThemeBackdrop>`, `useThemeMotion()` and `useThemeSound()`. Components use these and never branch on a theme key (theme lint).
- **Every check of the built-in themes iterates `THEME_LIST`**, hidden skeletons included (`SELECTABLE_THEMES` leaves them out: Admin → Themes) (`/dev/catalog`, the e2e axe loop with per-theme screenshots, the contrast and slot tests); the pickers (admin class editor, Class settings, Super Speakers) use `pickerThemes()`, which adds the enabled packages.

### THM-3: same controls, same meanings

A theme changes how things look, never what they are. Every theme keeps the same controls, the same
labels, the same counter levels (number + pattern + word) and the same flows.

### Checklist

- [ ] `npm run new:theme -- <key>`, then edit `tokens.ts`, `art.tsx`, `scene.tsx` and `index.ts`.
- [ ] `npm run check`, which runs:
  - `tests/client/themes.test.tsx`: every slot, WCAG pairs (AA body text, AAA classroom text on page and cards, 3:1 UI and focus), avatar hue sweep, motion and sound limits;
  - `tests/client/lint-rules.test.ts`: no literals outside token sheets, identical token sets, no theme branching.
- [ ] Look at `/dev/catalog` (all poses and illustrations; the animation switch replays motions; sound buttons) in both languages and at 200 % text.
- [ ] `npm run test:e2e -- catalog` (axe on every theme, plus screenshots attached to the report).
- [ ] Translate the `TODO(tr)` lines. Record the theme in ROADMAP and DECISIONS.
- [ ] `npm run docs:theme-examples` (one example package per built-in theme, served over MCP; drift-tested, D-164).
- [ ] `npm run docs:theming` (the token table shows every built-in theme's values; drift-tested).

## Add a language

English and Turkish are complete. A third **interface language** (the words of the app itself) is
scaffolded; a third language for **the labels teachers type** is not (see the end of this section).
D-191.

```
npm run new:language -- <code> <native name>     # e.g. npm run new:language -- de Deutsch
npm run check:language -- <code>                 # what is still untranslated
```

`<code>` is the ISO 639 code (two or three lower-case letters). The scaffold (`scripts/new-language.ts`,
`--dry-run` lists the files, `--root <dir>` works on a copy) writes:

| File | What |
|---|---|
| `src/shared/i18n/<code>.ts` | The main dictionary (what the student page can show, D-182), `satisfies Messages`. |
| `src/shared/i18n/areas/staff/<code>.ts` | The staff dictionary, `satisfies StaffMessages`. |
| `src/shared/i18n/areas/<code>/<area>.ts` | One file per other area dictionary (`areas/keys.ts`), typed by that area's English keys. |
| `src/shared/languages.ts` | `<code>: { nativeName, ready: false }` in `LANGUAGES`. |
| `docs/guides/<code>/*.md` | Every English guide, to translate (screenshots stay the English ones until `docs/guides/img/<code>/` exists). |

Every key starts as the English text with `// TODO(<code>): translate` on its line; every guide starts
with `<!-- TODO(<code>): translate -->`. The type checker keeps the key sets equal: a key added later
without the new language fails `npm run check` (`npm run new:module` and `new:theme` add their keys to a
scaffolded language too, marked the same way).

**Not ready means not offered.** `Locale` (in `shared/languages.ts`, re-exported by `shared/i18n`) is
only the languages with `ready: true`, and the contracts build their locale enums from `LOCALES`
(`contracts/auth.ts`, `contracts/school.ts`, the account fields in `contracts/admin.ts`), so the server
refuses a language that is not ready and no picker can offer it. `npm run check:language -- <code>` passes
when no line or guide is still marked, every dictionary file and guide exists (an area or guide added
after the scaffold needs its own) and every translation keeps the English `{placeholders}`;
`tests/scripts/languages.test.ts` fails when a language is marked ready before that.

Checklist, in order:

- [ ] `npm run new:language -- <code> <native name>`; never commit a half-made language as ready.
- [ ] Translate the marked lines and guides (natural wording, not word for word); delete each mark when done. Plural forms are `_one` / `_other` keys chosen by `Intl.PluralRules` for the language; add the forms the language needs to its own dictionary only if `translate()` learns them first.
- [ ] `npm run check:language -- <code>` until it says "ready"; then set `ready: true` in `src/shared/languages.ts`.
- [ ] `npm run check`. Now `Locale` includes the language and the type checker names every place that holds one entry per locale: `dictionaries`, the area registry and the plural rules in `shared/i18n/index.ts` (load the new main dictionary there; register the staff and area dictionaries in `areas/staff.ts` and each area file), `formatDate` and friends (`'en-GB'` / `'tr-TR'` tags), the database columns typed `{ enum: ['en', 'tr'] }` (`users.locale`, `school_settings.default_locale`, the scorer and board languages; text columns, so a type change and no migration), and every `Record<Locale, …>`.
- [ ] Pickers that list `en` and `tr` by hand (profile, Admin → Users and School, the sign-in switch, Help, the classroom Display popover) list `LOCALES` instead, each with `LANGUAGES[code].nativeName` (a language's own name needs no translation).
- [ ] `tests/client/lint-rules.test.ts` and `tests/scripts/i18n-split.test.ts` compare English and Turkish; add the new language to their dictionary lists.
- [ ] Guides: Help (`client/help/`) shows `docs/guides/<lang>/` for the interface language; add the language to its switch, and take screenshots in it (`docs/guides/img/<code>/`, `npm run docs:screenshots` with the script's language list extended). These places follow `LOCALES` already, with no type error to point at them: Help's picture lookup (`guideImageUrl` in `client/help/guides.ts`), the AI tools' guide resources (`guideResources` / `resourceUriOf` in `server/modules/mcp/resources.ts`), the assistant's guide language (`mcp/assistant.ts`) and the guide checks (`tests/docs/guides.test.ts`). Add `COPY --chown=root:root docs/guides/<code> ./docs/guides/<code>` to the Dockerfile next to the English and Turkish lines; `tests/scripts/docker.test.ts` fails without it.
- [ ] Names are sorted with Turkish collation (`sortByName`, `shared/text/turkish.ts`). Check that this is still right for the new language's users.
- [ ] Record the language in DECISIONS and ROADMAP.

### Labels teachers type: still `{ en, tr }`

Counter names, routines, goal categories, preset goals, homework statuses, group and arrangement names,
holiday names and the other labels teachers and administrators type are stored as `{ en?: string, tr?: string }`
JSON (`LocalizedText`, shown with `pickText` / `pickLabel`, edited with `LangFields`), and a class's main and
second language (`mainLanguage`, `secondLanguageEnabled`, the student page override, the card language)
are `en` or `tr` (`BASE_LOCALES`). An interface language added above therefore changes the app's own
words only; class-facing labels stay English or Turkish. A third class language would need, as its own
stage with a decision first:

1. **Contracts:** `LocalizedText` with an optional key per language (`shared/contracts/define.ts`), the class
   language enums (`contracts/goals.ts`, `contracts/links.ts`, `shared/classLanguage.ts`: modes such as
   `en+tr` become a main language plus a list), and every `{ en, tr }` literal in contracts and seeds.
2. **A migration:** the columns typed `{ enum: ['en', 'tr'] }` for class and student-page languages, and
   any check that a label has `en` or `tr` (`RequiredLocalizedText` and its server twins); the JSON label
   columns themselves need no rewrite (a missing key already falls back).
3. **Editors and fallbacks:** `LangFields` and `useEditorLocales` for any set of languages, `pickText`'s
   fallback order (the class's languages, then English), seeded defaults per language (`inLocales`,
   `completeDefault`, D-172), "Needs translation" across more than two languages, theme package names
   (`name: { en, tr }`) and the Super Speakers board messages.
4. **Text checks:** the student text checks have English and Turkish word lists only (`shared/text/`,
   D-123); a class language needs its own lists before students write in it.

ROADMAP keeps this part open.
