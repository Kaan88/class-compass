# S53: avatar pictures (the elementary set replaces the drawn avatars)

Brief written 2026-12-03 by the lead session. Copy this file to `docs/design/2026-12-03-s53-avatar-pictures.md` in your first commit.

## Owner's decisions (settled; quote them in DECISIONS where they become rules)

1. The avatar creator stays; every part is now a raster picture layer from the approved "elementary" set (the Class Points character style). Owner on the final page: "very good, nothing to change".
2. **Eye colour is a new choice** in the creator: brown, honey, hazel, green, blue, grey (owner: "yes"). On the three darkest skin tones the renderer lightens brown and hazel toward white before tinting (skin 10/11/12: brown 12/20/28 %, hazel 6/10/14 %).
3. **Hijab and headscarf are removed** from the creator (owner decision 2026-12-02). Stored or frozen avatars that use them must keep working and show **long hair** instead. `src/shared/avatars.ts` and `tests/client/avatars-defaults.test.ts` say keys are never removed: the owner overrides that for these two keys only; keep them accepted when reading, never offered, never produced by random/generated/ready-made code, mapped to `long` on read; update the tests and say so in DECISIONS.
4. Colours stay theme tokens (`--cc-avatar-*`): the renderer reads the active theme's token values and tints the grey layers with them (multiply), so themes keep working. Very dark hair (black, darkBrown; navy on creatures if needed) is lifted about 14 % toward white so strands stay visible.
5. The old SVG drawing code (`src/client/avatars/AvatarArt.tsx`, 1,362 lines) is replaced, not kept beside the pictures (owner prefers one path; same direction as the theme work).
6. Test site first, after review. **Production only on the owner's explicit word.** A full `npm run check` before every push.

## The art (input)

`C:\Users\kaank\AppData\Local\Temp\claude\278afe826572befd\6eff9ff6-9f12-47e6-a28a-4599a792ef18\scratchpad\elem\final\`:
- 229 transparent 1024×1024 PNG layers (flat folder), all lined up on one template;
- `manifest.json`: THE spec. Draw order (z) for persons and creatures, every file's part/key/role/tint rule, unlocks, the person template anchors, for all 30 species the eye/mouth/hat/accessory anchors (scale, rotation; scarf rotates, medal never), mouth families (person, beak, jaw, muzzle, snout-small, snout-fangs), layers drawn above the hat, accessories not allowed per species, colour rules (per-skin feature and lip colours with interpolation, iris colours and the dark-skin lift, hair lift, hat = yellow when the accent equals the top colour, background disc + white pattern at an opacity, slim/broad = horizontal stretch of the round body and tops), and the eyeColor values;
- `compose.py`: the reference compositor (follows only the manifest); `_people.png`, `_creatures.png`, `_48px.png`: what correct output looks like; `assembly-report.md`: anchor changes and leftovers; `page/` + `page/specs.json`: 54 owner-approved renders with the parts they use (use them as visual test fixtures: your renderer's output for those specs should match closely).
- Known: the reference compositor applies the background veil only on exact colour matches. **The app must use its own `coloursClash` (near pairs) as today.**

Ship the layers in the repo as WebP (transparent; pick the size from the largest place an avatar is shown times 2 for high-density screens, probably 512 px; keep quality high enough that the 14 px outlines stay clean) with a script that converts from the PNG folder, so the art can be regenerated. Check `.dockerignore`/Dockerfile if the server must serve them (tests/scripts/docker.test.ts).

## What to build

- **Renderer**: a client component that composes an avatar from a spec following the manifest: grey layers tinted by multiply with the theme's token colours, fixed layers as they are, the creature eye/mouth placement with per-eye scaling, species mouths, hats placed per species with the "above the hat" layers, accessories at anchors, pets, background disc + pattern, the veil by `coloursClash`, slim/broad stretch, hair lift, iris lift, feature and lip colours per skin. Canvas compositing with a cache keyed by (spec, theme colours, size) is the obvious route; whatever you choose must be fast with 30 avatars on the classroom board and must not block the main thread visibly. Keep the existing accessible names (`describeAvatar`, TR_WITH, OPTION_NAMES) and add the eye colour to them in English and Turkish.
- **Everywhere an avatar is drawn today** switches to the renderer (grep for AvatarArt and its exports): classroom board, cards, picker and creator (with the face crop), student page, reports, Super Speakers board if it shows avatars, printing if any. Respect reduced motion; no new animations.
- **The creator**: eye-colour row (6 swatches with names, status not by colour alone, touch targets ≥ `var(--cc-touch)`); hijab and headscarf gone from the hair options; randomise includes eye colour.
- **Spec and defaults**: add `eyeColor` to the avatar spec schema with a default for specs without it (`honey`, the approved look). `generatedAvatar` and `READY_MADE` are frozen (D-169): do not change their draw order; derive eyeColor for them from a separate stable hash so existing children's generated avatars only gain an eye colour and change nothing else. Unlock rules (`AVATAR_UNLOCKS`, `lockedPartsOf`) unchanged.
- **Student page size budget** (`scripts/student-budget.ts`, D-151) must pass: pictures load as images, not inside JS bundles. Offline: follow what S52 did for mascots (precache pattern built from the folder, warm-up) only as far as it makes sense for 229 small files; record the choice.
- Remove the old SVG avatar code and anything only it used.

## Tests and checks

Unit tests for the spec (eyeColor default, hijab/headscarf → long on read, frozen defaults unchanged except eyeColor), the manifest-driven placement maths, the colour rules (feature/lip interpolation, iris lift, hair lift, veil by coloursClash, hat yellow rule), accessible names in both languages. A jsdom/canvas or Playwright check that renders the 54 fixture specs and compares against `final/page/*.png` within a tolerance (pick a sensible metric; say what it is). E2E specs that open the creator and the board still pass (grep `e2e/` for avatar test ids and labels; update any changed text in every spec). The visual baseline (`npm run test:visual`, D-189) will change: update only after looking at the diffs (OPERATIONS → "Visual baseline"). `npm run check` green, `npm run build` passing.

## Bookkeeping

- Decisions: **D-309 to D-314** (renumber only if main already took them). No migration expected (the spec is JSON); if you need one, generate it only after your final rebase (AGENTS.md step 4; next free number).
- ROADMAP: an S53 section with honest boxes (real-device check of avatars on the classroom display stays open).
- `docs/design/fable-review-backlog.md`: add S53 as unreviewed by Fable.
- THEMING/EXTENDING/guides: update what mentions the drawn avatars or hijab/headscarf.
- Commits start with `S53:` and end with the Co-Authored-By line from CLAUDE.md. Stage files with explicit paths. Do NOT push: the lead reviews and merges.
