# Class Stars mockups

Static HTML mockups for `docs/design/class-points-brief.md` (section 10): the five board concepts, Star tiles with Options A/B/C, and the supporting teacher and student screens, in Turkish (default) and English.

**Open:** double-click `index.html`. No build, no network. `mockups.css` holds the app's `--cc-*` token values (default theme "classroom", plus "explorer" and "animals" behind the Theme buttons); `mockups.js` draws the frames and runs the demo.

**Choices the brief left open:** the class has 19 children, first names only (the brief's twelve plus seven); on the S strip a long Turkish line shows as many items as fit, never a cut word (so two names plus "+N", not three); Star tiles' 4a/4c/4b are shown in Option order A, B, C; the album wall's L box scrolls a little at 19 children; the "Needs work" chips on the phone (Option B) are neutral, not warning-coloured; at 1280 × 720 the mountain flattens and shows 10 per camp plus "+N"; the jar's S strip drops the reward when it does not fit.

**Not real:** static fictional data; the board's routine, timer, counter, grid and dock are simplified drawings; the mascot, avatars and stickers are simple original shapes, not the app's art; there is no sound; class-facing text follows the page's language switch here, while the app would use the class's language; the live demo is shared by all five boards and forgets everything on reload; static frames are marked `inert` (pictures, described by their captions).

**After the decisions (2026-11-25):** `give.html` (with `give.js`) is the one classroom screen that gives stars and achievements, opened by one dock button: Layout 1 (tabs, recommended) and Layout 2 (one list) on a phone and on the board, with the first-target show and tell, the jar, Undo and "Given this lesson" working.

It reuses `mockups.js` through `window.CCMock` and keeps its own demo state, forgotten on reload; Option B deductions are deliberately absent, as they live in the teacher area.

**After the rethink (2026-11-29):** `points.html` (with `points.js` and `points.css`) is the ClassDojo-like redesign from the brief's "Rethink" section: the teacher's rules worth plus or minus points, minus points shown on the board, rewards at point thresholds (characters that open, or a privilege the teacher plans), characters from pictures the teacher uploads, no ranking. It replaces the Class Stars pages above wherever they disagree; those stay for reference.

Screens: the board with the module on (cards with character and points, a minus on a card, the S strip and the dock button, 1280 × 720 and a phone, the child's card); the give screen on the board and on a phone; a reward reached (celebration, reduced motion, the character chooser, a privilege "added to the list"); the student's own page; and the teacher area: rules, reward steps, my characters, privileges, class overview with reset, take-away and history.

The live screens share one demo state (give, Undo, reach 50 or 100, choose a character, plan and tick a privilege, reset, take away, void), forgotten on reload. The characters are original simple shapes standing in for uploaded pictures. Recommendations are in the thick-bordered boxes; choices made and open questions (for the teacher, also in Turkish) are at the end of the page. `mockups.js` additionally exports its board parts (`PART`) for this page.

**Round 2 (2026-12-01):** `round2-cards-upload.html` (one file, no other files needed) is the page the owner answered for S46 (`docs/design/s46-class-points-round2.md`): the board card with the points tag in the corner (Option C) and the "just got" line drawn over the counter row (try a plus, a minus and a whole-class give), the wordless reminder meter, the one upload flow with round thumbnails, names from file names and optional move-and-zoom (in the teacher area's own look), the chooser with a tick only on the chosen character, and the sketch of Today's goal and the points box sharing the second row. Fictional names; forgotten on reload except the theme switch.
