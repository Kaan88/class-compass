# Theming 2: what the picture spike taught (addendum)

*Addendum to `docs/design/2026-12-02-theming-2-design.md` (the merged design). Written on 2026-12-03
after four spike rounds on a throw-away branch (`spike-theme-pictures`, never merged). Where this
addendum and the merged design disagree, this addendum wins. Stage ids and decision numbers stay
placeholders until the stages are briefed.*

## 1. What was tried

The owner asked to see picture themes before going all in (2026-12-02), then said "go all in" with two
complaints: the frame edges were too harsh, and the look changed too little apart from the background.
The spike wired picture parts into the real app and screenshotted the real screens (classroom 3-A at
1536×703 at 1.25, a celebration, a stage-box close-up at 2×, the student home page on a 390×844
phone).

| Round | Themes | What it proved |
|---|---|---|
| 1 | Explorer as code, Explorer as pictures, Deep Sea (mascot Deniz) | Pictures look far richer than SVG art; 60 fps with 40 cards; +0.6–1.2 MB per theme; sprites free. Drawn frame strips on every card are busy; a header strip put a tree behind the class name; Deep Sea's coral accent read like the red End lesson button. |
| 2 | Explorer, Deep Sea with new parts (edge masks, inset trim, soft corner, surface texture, top band, counter pieces) | An **engine-computed outline** makes edge, border, shadow and trim agree (section 2). Radius, button shape, counter pieces and texture change the look much more than the background alone. Decoration levels work (section 3). |
| 3 | + Football (Bramble), Arena (Tavi), Pop stage (Luma) | The rules carry over to new worlds drawn from one written spec; all three readable, accents clear of danger red, text contrast well above AA. The remaining faults are placement, not frames: a top-band picture read as a pasted box; a celebration mascot covered names and the dock. |
| 4 | Placement pass | The band picture is drawn only in the measured free zone with soft fades, and not at all when the zone is too narrow (at 1536 px Deep Sea's band is plain): no more pasted box. On the real classroom board no free rectangle ever fits the mascot, so every celebration became the full-screen moment; with the students box hidden the mascot and banner sit in the free space and cover nothing. The student page got a scene strip (Balanced) and the idle mascot (Full); Pop stage's pale scene makes its strip faint. Full level shot for all five themes. |

All art is original: no clubs, crests, real players, game characters, idols, logos, text, letters or
flags. "Arena" is an original game-style world, not a copy of any existing game.

## 2. Frames: drawn by the engine, never by the picture model

**Verdict: workable, keep it.** Round 1's drawn frame strips (rope, vines) were harsh and never lined up
with the card's roundness. A prompt cannot guarantee that separately drawn edges, trims and corners
fit; the engine can.

- The engine computes **one outline path per box** from the theme's settings: `radius`, an `edge`
  preset (`straight`, `softWave`, `deckled`) and an amplitude. That one path is the clip, the border,
  the shadow (on an outer wrapper, so it follows the cut) and, offset inward, the **trim**.
- The trim is an engine-drawn stroke: preset `none | solid | dashed | stitched | dotted`, offset, weight
  and a colour token. Because it is the same path moved inward, trim and edge cannot disagree.
- The **corner accent** is the only frame picture. The engine places it on the path at a corner of big
  boxes only (lesson stage, timer, counter), about 40–44 px, half tucked behind the corner.
- Student cards stay plain (texture, hairline border, the theme's button shape): 40 framed cards were
  busy in round 1 and crowd names.
- Measured limits from round 3: an edge amplitude under 3 px is invisible at classroom distance; the top
  edge may go up to 5 px, the sides and bottom stay at 2 px or straight so the grid does not look
  ragged; trim weight 1.5–2 px at 35–55 % opacity of its token, offset 5–6 px.
- Dialogs use the same outline (round 2 lost their rounded shadow; fixed in round 3).

This replaces the merged design's picture frame parts: `frame.edge` and `frame.trim` are removed from
the slot table (3.2) and from R6 (3.0), and `frame.corner` is renamed `frame.cornerAccent`. Ring 2
gains `frame: { radius, edge, amplitude, border, trim, shadow }` as named presets with numeric limits,
validated like every token. A generated theme never asks the picture model for edges or trims.

## 3. Decoration levels and "Simple look"

The owner wants themes to range from "plain simple cards" to "all in". Each package declares a
**level**, defined by the app, not improvised per theme:

| Level | What is drawn |
|---|---|
| **Calm** | Colours and a faint pattern. Plain cards; no scene, no mascot on the board. |
| **Balanced** | + scene, soft frames (section 2), corner accent, mascot in celebrations and empty states, a scene strip on the student page (in the flow above the greeting, faded on all edges, never behind text; a pale scene needs a stronger strip). |
| **Full** | + top-band picture, surface texture, themed counter pieces, drifting ambient sprites, the mascot's idle pose on the student page. |

- Generation asks for a level and fills only that level's slots; a Calm theme costs a fraction of a
  Full one. A slot a theme leaves empty falls back to plain, never to another theme's art.
- A classroom **Display → "Simple look"** switch tones any theme down to Calm (busy days, a child who
  needs a calmer screen, tests). It sits beside the motion and sound switches and is stored like them.
- Round 3 showed Balanced on the new themes is close to plain on the board: the scene shows only at the
  edges and below the dock. That is intended (the board hides the middle), but the level's name should
  promise no more than that.

## 4. Safe zones and placement rules

1. **Nothing decorative under text or controls.** Measured at run time, not assumed: the app knows where
   the class name, quote, clock and buttons are.
2. **Top band.** A band picture is drawn only in the measured free zone of the top bar, as a full-width
   layer with soft fades (at least 48 px) on both sides; if the free zone is narrower than about 240 px
   the band stays plain. Round 3's band read as a pasted box with a hard edge.
3. **Scenes are drawn for the edges.** Cards cover the middle 70 %: put detail at the left, right and
   bottom; keep the middle quiet. Round 3's football goals were mostly hidden behind cards.
4. **Celebrations never partly cover names or controls.** The mascot and the "Well done!" banner go in
   the largest free rectangle measured at start; if none fits the mascot at 140 px or more, the
   celebration is a brief full-screen moment (soft scrim over the whole board, at most 1.5 s, mascot and
   banner centred, then gone). Sprites only on free spots. Reduced motion: a still picture, no scrim
   animation. Round 3's Arena mascot covered the first student cards and the Attendance button.
   Round 4 showed the classroom board is always full, so the moment is the normal case there: the
   whole board is dimmed evenly, so nothing is half hidden, but a grey scrim (the text colour at 35 %)
   looks muddy. The scrim takes a dark shade of the theme's own background instead, and the moment
   stays at most 1.5 s.
5. **Illustration slots** are sized by the app (empty states got a too-small slot in round 2).
6. **Accent apart from danger and warning.** The accent (buttons) must differ clearly in hue from danger
   (`#A13649`, End lesson) and warning; white on the accent at 4.5:1 or better; every text colour 4.5:1
   on background and surface. Validated, not left to the prompt.
7. **Counter pieces differ in shape**, not only colour (status never by colour alone): Deep Sea's hollow
   shell vs shell with pearl, Explorer's dotted stamp vs perforated stamp.

## 5. Changes to the merged design

| Merged design | Change |
|---|---|
| 3.0 R6 (image models draw tiling strips) | Dropped for frames: frames are engine-drawn. Tiles stay only for pattern and texture. |
| 3.1 Ring 2 | Adds `frame` presets (section 2), `level`, and the counter visual and surface texture move from T9 into T7 (they carry most of the "look changed" effect). |
| 3.2 slots | Remove `frame.edge`, `frame.trim`; `frame.corner` → `frame.cornerAccent` (96×96 display, 192×192 stored). Add `topBand` (3072×180, opaque, decoration only in the right quarter), `texture` (512 tile, near-white), `counter.empty` / `counter.filled` (128², shapes differ). |
| 3.3–3.4 prompts | Templates per level; never a frame strip; the safe-zone rules of section 4 are part of every scene and band template; mascot reference pose sheet as in the spike (one character, five poses, same crop). |
| 3.6 accessibility | Add the accent-vs-danger hue check and the measured text-free zones. |
| 3.11 stages | T7 grows (frame engine, levels, Simple look, placement engine); T9 shrinks. |

## 6. Open for the owner

- The merged design's seven decisions (section 4 there) are still open; "go all in" answers only
  whether to build picture themes at all.
- Arena reads soft and minty, less punchy than a game look; a bolder art pass before it becomes a
  built-in.
- Which spike themes become built-ins (Explorer and Deep Sea look ready; Football, Arena and Pop stage
  are candidates).
- The spike branch and its worktree are deleted once the owner has seen the morning page.
