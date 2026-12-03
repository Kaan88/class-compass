# Theming 2: judgement of the two designs and the merged design

*Committed on 2026-12-03 as written on 2026-12-02. The picture spike changed parts of it: read `2026-12-03-theming-2-spike-addendum.md` with it (frames drawn by the engine, decoration levels, placement rules); where they disagree, the addendum wins.*

Checked read-only against main at `039352c2` and the S52 worktree. Nothing was run: shell commands were refused in this session, so every finding comes from reading files.

## 1. Verdict

**Design 2 is stronger overall.** It is grounded in the code (almost every claim I checked holds), and it gives real prompt drafts and a stage plan with real hot files. It is realistic about the stack: no audio codec on the server, Anthropic treated as a chat-only provider, a separate picture connection, and a prompt pack when nothing can generate. Its three rings also answer "how far may a theme go".

Design 1 is stronger on governance: approval bound to exact bytes, takedown, paid-job idempotency, migration reconciliation and test gates. It also leans on machinery the stack does not have (local face, person and child-safety classifiers, speech detection, Opus encoding), and its controlled-vocabulary rule would stop a teacher asking for an unlisted idea.

The merged design is Design 2's structure with Design 1's governance.

| # | Brief point | Better | Decisive reason |
|---|---|---|---|
| 1 | Capabilities | D2 | Three rings give a clear limit; D1 mostly stops at "pictures in slots". |
| 2 | Format and runtime | D2 | `files` rows are already what backups copy; real routes, worker cache and built-ins as bundle folders. D1 adds the revision pointer, which the merge keeps. |
| 3 | Generation pipeline | D2 | `generateImage` beside `streamChat`, separate picture connection, a person accepts the anchor before the batch. D1 adds reservation and "never buy twice". |
| 4 | Prompts | D2 | Server writes the prompt; a template per slot; a retry table by code; trap briefs. D1 has the better anchor example. |
| 5 | Safety | D1 (narrowly) | Approval belongs to bytes, which closes a real hole in `replaceTheme`. Its classifiers do not exist; D2's layers are the buildable ones. |
| 6 | Accessibility | D2 | `scheme`, baked rim and edge-contrast numbers answer the S52 dark finding. D1 adds the rendered-composite check. |
| 7 | Sounds | D2 | Files only for occasion events, WAV converted in the browser, rule fixed before listening, honest that no provider may exist. |
| 8 | Migration | D1 | Inventory, inherited art resolved before rasterising, realistic rollback, backup as a gate. D2 has the simpler v1-import answer. |
| 9 | Interplay | Even | D1 on Class Points and avatar memory; D2 on retiring `mascot-*` and the shared tint utility. |
| 10 | Testing | D1 | Access-class matrix, outbound-body capture with markers, decoded-memory and latency targets. |
| 11 | Stage plan | D2 | Stage ids, dependencies and hot files that exist. |
| 12 | Open questions | D2 | Raises the ones that matter (national days, who generates, house style). D1 asks only budget and window. |

## 2. Errors found

**Design 2**

| Claim | Evidence |
|---|---|
| The draft picture route has `account` access with `concealImageAccess`. | `src/server/lib/http.ts:366` throws unless the route is a GET with access `teacher`, `classroom` or `student`. |
| CSP is `img-src 'self'`, `media-src 'self'`. | `src/server/app.ts:89-90`: `'self' data: blob:` and `'self' blob:`. The conclusion (no CSP change) still holds. |
| "Frame presets that defaulted to `mascot-*` move to `deco-*`." | No preset defaults to a mascot token (`docs/THEMING.md:505-507`). On main the tokens colour built-in illustration and scene art (`src/client/themes/animals/art.tsx:12-30`, `animals/scene.tsx:75`). Retiring them is fine once that art is pictures, but the frame step does not exist. |
| A new failure code `CONTENT_REFUSED`. | `BLOCKED` already means a provider filter refusal (`src/shared/aiConnections.ts:61`, `adapters/openai.ts:83`, `gemini.ts:125`, `anthropic.ts:59`). Reuse it. |
| Drafts are "kept out of backups" (closing section). | Contradicts its own §2: submitted pictures are `files` rows, and backups copy every live `files` key (`src/server/ops/backup.ts:125`). Only the work folder is outside. |
| `export_theme` returns a one-time download link; `theme_art_upload_link` returns an upload address. | Both put a link token in a tool result. `docs/CONVENTIONS.md:67` and AGENTS rule 8 say link tokens and files are never exposed to AI tools. This needs a decision, or must be dropped. |
| The vision review "only if the chat model has vision". | Not wrong, but unstated work: the chat adapters carry no image input at all, attachments are text only (`src/shared/contracts/assistantChat.ts:163`), and the model marks are only `text` and `tools` (`aiConnections/service.ts:116`). |
| Prompts hold "no personal data by construction". | Overclaims: free-text subject lines are staff text. Roster names can be scrubbed, other personal details cannot. |

**Design 1**

| Claim | Evidence |
|---|---|
| "Extend … `read_theming_guide`, `design_theme`" as MCP tools. | `read_theming_guide` is an Assistant-only tool (`src/server/modules/mcp/assistant.ts:84-111`); `design_theme` is an MCP prompt (`mcp/prompts.ts:68`). |
| Local OCR "and QR codes, face/person detection, and an appropriate local child-safety/content classifier"; a missing check holds the candidate. | The only local recogniser is tesseract (`package.json:54-55,72`). As written, every candidate would be held forever. |
| Generated clips: decode, reject speech, normalise, encode Opus on the server. | No audio codec or ffmpeg dependency. Today's one clip path stores the upload as sent and decodes in the browser (`contracts/files.ts:70`, `soundManager.ts:479`). |
| Suites "theme-package", "avatar-readability", "speakers-origin", "offline". | The specs are `e2e/theme-packages.spec.ts` and `e2e/offline-start.spec.ts`; avatar readability is `tests/client/avatars-readability.test.tsx`; I found no `speakers-origin` spec in `e2e/` (not searched in `tests/`). |

Both designs cite the S51 worktree; S51 is on main now.

**Claims I checked and found right**

- Backups copy only keys of live `files` rows (`backup.ts:122-147`).
- An enabled theme can be replaced in place with no review (`themes/service.ts:179-196`).
- A built-in export leaves out its art (`client/themes/custom.tsx:160-162, 208-209`).
- Sound limits and event names (`shared/themePackage/limits.ts:10-43`, `tokens.ts:171-193`).
- Draft limits are 5, 10 and 30 (`contracts/themes.ts:16,22`, `limits.ts:114`).
- The AI response cap is 8 MiB (`aiConnections/http.ts:28`).
- Decode limit of 50 megapixels and `IMAGE_ANIMATED` (`files/image.ts:12`, `squarePicture.ts:15`).
- The worker never caches `/api/` and deletes only `cc-app-*` caches (`client/sw/appWorker.ts:38,45`).
- The speakers host allow-list (`lib/speakersHost.ts:24`).
- S52's shared crop, WebP quality 82 / alpha 90 and the 15-file precache (`scripts/mascot-pictures.ts:54`, `scripts/appWorker.ts:68-71` in the worktree).
- Docker copies `docs/examples` (`Dockerfile:53`).

**Unverified provider facts (retire in the spike, not from memory)**

- Which OpenAI and Gemini models make images, and at what sizes and prices.
- Native transparent backgrounds.
- Reference-image or edit input, and D1's "continue from a provider-side image id".
- Whether Anthropic offers any image generation.
- Whether any of the three has a non-speech sound-effect endpoint.
- Free image moderation calls.
- Provenance metadata in outputs.

Also unverified locally: whether `sharp` rasterises the v1 SVG allow-list as the browser draws it, and which audio formats `decodeAudioData` accepts on the school's iPhones.

## 3. The merged design

*Draft for `docs/design/<date>-theming-2.md`. Stage ids `T0`–`T9` and decision numbers are placeholders, assigned after S52 lands (S52 takes D-305 to D-307). Migrations are generated at each stage's final rebase.*

### 3.0 Riskiest assumptions and the spike that retires each (T0, nothing merged)

| # | Assumption | Spike | If it fails |
|---|---|---|---|
| R1 | One theme's 20–30 pictures look like one hand; the mascot is the same in five poses. | Three fixed briefs on OpenAI and Gemini, two methods: (a) anchor then poses with the anchor as reference; (b) five poses in one sheet, cropped locally. Regenerate one pose. Blind contact sheets at 48 px and 260 px (owner and Sare). Capture the outbound request bodies. | That provider or method is not offered (test mark per model). |
| R2 | Clean transparency. | 30 pictures each: native alpha against a key colour removed with `sharp`. Count halo pixels on light and dark. | Key-colour only; or no cut-outs from that provider. |
| R3 | "No text" can be machine-checked. | Tesseract (`tur+eng`) on 40 pictures, half with text. Hit and false-alarm rates. | OCR is a warning only; the human tick carries the ban. |
| R4 | Raster scene, frame strips, sprite ambient and 40 avatars stay smooth. | Throw-away branch on `e2e/board-40.spec.ts` plus the real classroom PC (1536×703 at 1.25): long tasks, decoded memory, tap-to-feedback. | Shrink the limits in 3.2 before any stage builds on them. |
| R5 | Generated sound effects exist on a school connection. | List what each provider really returns. | Option B is "upload a file" only. |
| R6 | Image models draw strips and tiles that repeat. | 10 edge strips and 10 tiles; seam check; one cross-fade repair. | Frames stay app presets; only pattern, scene, mascot, illustrations and sprites become pictures. |
| R7 | v1 art rasterises faithfully and the result survives a restore. | Convert Ocean, Snow Day, a recolour-only copy of a built-in and a teacher draft on an isolated instance. Compare with browser screenshots. Back up, restore on a clean ARM instance, render. | Rasterise with Chromium on the development machine and feed the files to the same CLI. |
| R8 | A text model drives the build tools without hand-fixing. | The evaluation of 3.4 on GPT, Claude and Gemini with the fake picture provider first. | Fix the tools and guide, not the pass bar. |

### 3.1 Capabilities and fixed limits

| Ring | What | Decided by | Limit |
|---|---|---|---|
| 1 Paint | Colour tokens, pictures in every art slot, sounds | The package | Validators: contrast, size, safety |
| 2 Shape | Frames, ambient behaviour, celebration style, later counter visual and surface texture | The package picks **names** of app-built variants and supplies their pictures | Only variants the app ships and tests |
| 3 Structure and meaning | Board layout, controls, icons, words, status, privacy | Nobody through a theme | Fixed (THM-3) |

A theme never brings CSS, markup, fonts, URLs or coordinates.

**New**
- Pictures for: mascot, illustrations, scene, pattern, decoration, frame parts, ambient sprites, celebration sprites and ornament.
- `scheme: light | dark`, with a baked light rim on cut-outs.
- Ambient behaviours `fall`, `rise`, `drift`, `twinkle` with theme sprites.
- Celebration styles `fireworks`, `confetti`, `rise`, `burst`.
- Later (T9): counter visual `path`, surface texture, student banner, hall backdrop.

**Possible then, not today**
- Chalkboard Night: a dark theme whose mascot still reads.
- Deep Sea: painted scene, rising bubbles, rope frames.
- Storybook Forest: illustrations in the mascot's painted style.
- A seasonal theme a teacher asks the Assistant for and an administrator enables.

**Fixed, and how it is held**

| Fixed | Held by |
|---|---|
| Privacy | Themes are public school data: no per-student art, no student names in package text or prompts. The lock picture never hints at the page behind. No theme hook on minus points (D-220). |
| Board layout | A theme cannot move, size, hide or add a box (`BOX_KEYS`, the 12×12 grid). Frame parts keep today's geometry: a corner at most 7 px out and 14 px in. |
| Touch targets | Pictures are `pointer-events: none`; controls stay app code at `--cc-touch` (3.5 rem). |
| Status never by colour alone | Pictures carry no status. Icons, tier shapes, level meters and words stay app-drawn. |
| Motion and sound switches | No animated formats; all motion through `motionMode()`; all audio through the one SoundManager chain. |
| i18n | No text in pictures; names stay `{en, tr}`; fonts stay presets. |
| Student page | JS budget unchanged (460,000 B / 26,000 B). New picture budget: at most 200 KB on student home, none blocking. |
| Old PCs, 40 avatars | No theme picture per student card except one repeated strip. Critical set ≤ 900 KB; decoded theme surfaces ≤ 24 MB. |
| Calm staff pages | Scene and ambient only on the classroom screen and previews. |
| Avatars and badges | D-191 stays: a child's avatar and badge glyphs look the same in every theme. |
| Print | Black on white; no theme picture prints. |

### 3.2 Package format and runtime

**Container.** `<key>.cctheme` is a zip:

```
theme.json            manifest, format "class-compass-theme", version 2
assets/<slot>.webp    pictures exactly as served
sounds/<event>.wav    only if 3.7 keeps files
provenance.json       optional: provider, model, date, template version, subject line per picture
```

- Limits: zip ≤ 8 MB, ≤ 64 entries, ≤ 12 MB inflated, counted while inflating.
- Entries are read by the manifest's slot map and never extracted under their own names.
- Rejected: duplicate names, path traversal, symlinks, nested or encrypted archives.
- A manifest without pictures is valid (art from `base`).

**Manifest v2.** All non-art v1 fields carry over. Changes:
- `art` and `scene[].art` are gone. `pictures: { "<slot>": { "file": "assets/…" } }` replaces them.
- A slot may also be `{ "from": "<built-in key>" }` or absent (then from `base`).
- New: `scheme`, `stickerRim: auto | none`, `ambient.behaviour` and `sprites`, `celebration.style`.
- New: `artPalette`, 5–7 hex colours. It feeds the prompts and the off-palette check.
- `mascot-*` colour tokens are retired; `StoredThemePackage` already ignores removed tokens (`schema.ts:257-264`).
- Illustration mascot placement is an enum per illustration (`none | left | right | centre`, plus a pose), never coordinates.
- The server adds a computed **lock** per picture: sha256, size, bytes, alpha box, luminance percentiles, check results. Authors never write it.

**Art slots.** Kinds: **cut-out** (transparent, subject in a safe area), **cover** (opaque, cropped to fill), **tile** (repeats, seam-checked), **mask** (alpha only, tinted by a token in the browser).

| Slot | Kind | Stored size | Rules | Max bytes |
|---|---|---|---|---|
| `mascot.{idle,cheer,thinking,celebrate,sleepy}` (all or none) | cut-out | 512×512 | One crop box for the five, one baseline, 4 % margin, poses differ, readable at 48 px | 64 KB each |
| `illustration.{lockScreen,emptyState,threshold,startLesson,endLesson,celebration}` | cut-out | 800×560 | No mascot in the picture (the app draws it); essential art in the central 80 %; soft edge | 96 KB each |
| `scene.back` | cover | 1920×1080 (+ derived 960×540) | Detail in the lower third, calm upper two thirds, nothing important far left or right | 400 KB |
| `scene.front` (optional; also the phone strip) | cut-out | 1920×480 (+ derived 960×240) | Ground and props rising from the bottom edge | 200 KB |
| `pattern` | mask tile | 256×256 | Seamless both ways; tinted with `pattern`; opacity ≤ 0.15; period 8–400 px | 32 KB |
| `decoration` | cut-out | 512×512 | Corner ornament; opacity ≤ 0.6 | 64 KB |
| `frame.edge`, `frame.trim` | tile strip | 512×96 | Seamless left to right; repeated a whole number of times; interior clear | 32 KB each |
| `frame.corner` | cut-out | 192×192 | Top-left; the app mirrors it | 24 KB |
| `ambient.sprites[0..3]` | cut-out or mask | 96×96 | One small object | 8 KB each |
| `celebration.sprites[0..5]` | cut-out | 128×128 | One object | 12 KB each |
| `celebration.ornament` (optional) | cut-out | 512×512 | One still emblem behind the mascot; 10 % clear border | 96 KB |
| T9: `counter.marker`, `counter.goal`, `texture`, `student.banner`, `hall.backdrop` | | 128², 256², 256² tile, 1200×400, 1920×1080 | Texture luminance range capped (3.6) | 12, 32, 32, 64, 350 KB |

- Per theme: ≤ 48 pictures, ≤ 4 MB stored, ≤ 32 megapixels decoded.
- Critical set (scene, frame parts, pattern, idle mascot): ≤ 900 KB.
- Per school: 30 themes as today; ≤ 80 MB of theme files.
- All pictures are static WebP, re-encoded by the server whatever the source.
- A converted legacy scene with three layers flattens all but the last into `scene.back`.

**Storage**
- Bytes are `files` rows of a new kind `theme_asset`: one row per sha256, no student owner. Backups then include them without a change to `createBackup`.
- They are excluded from generic file endpoints and from student exports, as `character_picture` is.
- New table `theme_assets { theme_key, revision, slot, file_id, sha256, lock_json, origin generated|uploaded|converted, created_by, created_at }`.
- `custom_themes` gains `format_version`, `manifest_json`, `revision`, `published_revision` (added columns, no rebuild).
- **Approval belongs to bytes.** An enabled theme serves `published_revision`. A replacement or a regenerated slot becomes a pending revision; an administrator publishes that exact revision, with the tick of 3.5, in one audited pointer swap. The old revision's rows are kept 30 days, so rollback is a pointer revert.
- Work in progress (raw PNGs, candidates, reference sheets) lives in `DATA_DIR/theme-work/<build>/`, outside `uploads/`, and is purged after 30 days. A submitted draft's pictures are `files` rows and are backed up.
- Writes are staged on the same disk, verified and renamed; rows and the revision commit in one transaction. Unreferenced bytes go to the existing sweep.

**Serving and caching**
- `GET /theme-assets/:key/:sha.webp`: `endpoint()` plus `rawRoute`, access `public`, `nosniff`. It answers only for a picture of the **published revision of an enabled theme**; otherwise 404.
- Header: `Cache-Control: private, max-age=2592000, immutable`. `private` keeps Cloudflare and other shared caches out, so a takedown is not undone at the edge. It is also the form CONVENTIONS already allows on content-addressed URLs.
- The path is outside `/api/`, so "nothing under `/api/` is cached" stays true. `/theme-assets/` joins `SPEAKERS_PREFIXES`.
- Build and draft pictures: an `admin` route and a `teacher` route (own builds only), both `no-store`, 404 for anyone else. Never public.
- The manifest keeps today's ETag re-check (30 s to 5 min); the ETag becomes `key-published_revision`. The client preloads the new critical set (5 s cap), then swaps.

**Offline**
- The app worker gets a request kind `themeAsset`: cache first, in `cc-theme-assets-v1`. That name is outside the `cc-app-` prefix, so a new build does not delete it.
- It is filled on use, and the class theme's critical set is warmed at idle. It is pruned to published manifests at each re-check.
- A cached imported theme is dropped if it could not be re-checked for 7 days. The bundled default always works.
- The student page and hall board keep no worker storage: HTTP cache, explicit `width` and `height`, `decoding="async"`, dominant-colour placeholder.

**Built-ins in the same format.** `src/client/themes/<key>/theme.json` plus `assets/*.webp`. A build step makes the `ThemeDefinition` with Vite-hashed URLs. `ThemeDefinition` loses its component art slots, and `<Mascot>` and `<ThemeIllustration>` draw `<img>`: one renderer for both kinds. `docs/examples/<key>.cctheme` is generated from the same folders and drift-tested. Built-in assets must pass `tests/scripts/docker.test.ts`.

**Checks.** `validateThemeManifest` (pure, shared, runs in the browser) and `inspectThemeAssets` (server and CLI, `sharp`) join in `validateThemeBundle`. That is the one check for import, publish, `npm run theme:check -- <folder>` and the AI tools.

### 3.3 Generation pipeline

**Principle: the server writes the prompt.** A model or person supplies a world, a style note, a mascot description and one short subject line per slot. The server wraps them in fixed templates with the bans last. The adapter's input type is `{ prompt, references }` only; chat history, attachments and tool results cannot reach it.

**Settings (Admin → AI connections), all off by default**
- `pictureGeneration: off | admins | teachers`, with `OffHint` where it is off.
- A **picture connection and model**, separate from the chat's, so the chat may run on a provider that makes no pictures.
- Budgets: pictures per month per connection (150), per account per day (20), per build including retries (60), plus a monthly money ceiling once the spike gives prices.
- Usage is counted in `ai_connection_usage` (new column `images`).
- A teacher's personal connection is used only when `teacher_connections_allowed` is on, and never silently in place of the school's.

**Providers.** `generateImage(deps, { connection, model, prompt, size, background, references })` sits beside `streamChat`, one adapter per wire format, through `aiRequest` (address policy, no redirects, a 16 MB cap for this call).
- It asks for inline bytes only and never fetches a URL a provider returns.
- A filter refusal is the existing `BLOCKED`.
- The Test button gains an image test and stores `image` and `imageReference` marks per model. A model is offered only with a passing mark.
- Every capability in the table of unverified provider facts is settled by T0.

**No usable picture connection.** The Assistant still designs the manifest and hands over a **prompt pack**. An administrator makes the pictures elsewhere and uploads them into the slots, ticking an attestation.

**Flow**
1. **Brief.** `theme_build_start` with the manifest and the art brief. It is a change, so a card.
2. **Anchor.** One call for `mascot.idle`. The card shows the full prompt, provider, model, count and budget left. A person presses **Use this mascot** or **Try again**. Nothing else is generated before that.
3. **Batch.** One card approves the rest. It runs as a background job: one per school, two provider calls in parallel, state in `theme_jobs`, cancellable.
4. **Paid calls are never bought twice.** Each call has a persisted row and idempotency key before dispatch. A timeout after acceptance marks the cost uncertain and counts it. A restart does not re-dispatch.
5. **Checks and retries** per picture (3.4). At most two automatic retries per slot, then "needs a person". Local crop and encode repairs are free.
6. **Optional model review** (only for a model with a `vision` mark; needs the new image input of T5): a contact sheet and a fixed rubric, enum answers only. It can ask for a regeneration inside the approved budget; it approves nothing.
7. **Submit.** `validateThemeBundle`, then a draft. Publishing is always a human administrator on Admin → Themes.

**Consistency.** Poses get the accepted anchor as reference. Everything else gets a server-composed style sheet: the anchor beside `artPalette` swatches, with "match line weight, shading and palette; do not draw this character". Without reference input the pose sheet method of R1 is used. Only pictures generated in this build are ever sent as references, never an upload (owner decision 1).

**Post-processing (worker thread, `sharp`)**
1. Decode within 50 megapixels, not animated.
2. Take alpha, or remove the key colour with despill and a one-pixel feather.
3. Trim to content plus margin; the five poses share one crop box.
4. Scale to the slot size.
5. Tiles: seam check and one cross-fade repair.
6. Bake the rim.
7. Encode WebP (quality 82, alpha 90, down to 70 to meet the cap).
8. Compute the lock and run the checks.

**Who**

| | Administrator | Teacher |
|---|---|---|
| Design a manifest, validate, preview | Yes | Yes |
| Generate on the school's connection | Switch `admins` or `teachers` | Switch `teachers` only |
| Upload pictures into slots | Yes, with attestation | No |
| Publish | Yes | Never |

**AI tools**
- `theme_schema`, `validate_theme`, `preview_theme`, `export_theme` (manifest only) and `import_theme_draft` move to v2.
- New: `theme_art_guide` (slot table, style guide, finished templates as data); `theme_build_start | update | status | submit` (`themes:draft` / `themes:write`); `theme_art_generate` (new scope `themes:generate`).
- A generation asked for over MCP waits for the account holder's approval on the build page in the app. The in-app Assistant uses its card.
- No link tokens and no binary in tool results. An agent with a shell packs a `.cctheme` locally and a person imports it.
- The Assistant's `read_theming_guide` gains parts `slots` and `prompts`. An agent in git uses `npm run theme:prompts -- <folder>` and `npm run theme:check`.

### 3.4 Prompt templates (drafts)

One versioned set in git (`ART_STYLE_V1`). The MCP guide, the Assistant guide and the docs are generated from it.

**House style (server constant)**

```
Children's picture-book sticker illustration for a primary-school classroom app (ages 6 to 10).
Style: flat pastel colours with one soft shadow tone, a thick even dark outline, rounded chubby
shapes, simple friendly faces, calm and warm. Not 3D, not a photo, not realistic.
Colours: use mainly {artPalette as "name #hex"}. Small accents in other soft colours are fine.
{styleNote, at most 160 characters, plain text}
```

**Bans (appended last to every picture prompt, never editable)**

```
Never include: any text, letters, numbers, pseudo-writing, signs with writing, labels or watermarks.
Logos or brands. National or team flags, country shapes, national, religious or political symbols.
Weapons, fighting, blood, injuries, skulls, sharp teeth, menace, or anything frightening or sad.
Real people, realistic human faces, famous people. Characters from films, TV, games, comics, books
or toys, or anything that looks like one. The style of a named artist. Money, alcohol, smoking, romance.
One picture only: no border, no frame, no collage, no several views, no mock-up.
```

Plain pennants and bunting without emblems are allowed; the built-in scenes have them.

**Mascot description (the consistency anchor).** It must name species or object, body shape, proportions, eyes, and two or three distinguishing marks with their place. Good: "a little tide-pool ray made of layered teal paper, broad rounded diamond body, two ivory dots above the left fin, small amber underside". "Cute ocean animal" is rejected by the guide.

**Slot templates.** `{world}`, `{subject}` and `{mascot}` come from the brief. `BG_CUT` = "Plain transparent background; nothing behind or under the subject, no floor, no cast shadow." Providers without alpha get the key-colour sentence instead.

| Slot | Composition block |
|---|---|
| `mascot.idle` | "One character: {mascot}. Standing, three-quarter front view, arms relaxed, gentle closed smile, eyes open. Whole body from head to feet, centred, about 80 % of the picture's height, empty space all around. Nothing else in the picture." + `BG_CUT` |
| `mascot.cheer` | "The same character as in the reference picture: same body, colours, face, outline and size. Only the pose changes: both arms up, open happy mouth, a small hop." + `BG_CUT` |
| `mascot.thinking` | Same lead. "…one hand at the chin, eyes looking up to one side, small closed mouth, head a little tilted." |
| `mascot.celebrate` | Same lead. "…jumping with arms and legs wide, big open smile, eyes closed happily, three small stars near the hands." |
| `mascot.sleepy` | Same lead. "…sitting, eyes closed, head tilted, peaceful smile, three small bubbles above the head. No letters." |
| Pose sheet (fallback) | "Five equal cells with clear gutters, no dividers or labels. In order: resting, cheering, thinking, celebrating, sleepy. Body size, baseline, markings and camera fixed." + `BG_CUT` |
| `illustration.startLesson` | "A small scene in {world}: {subject, default 'an open path leading forward in morning light'}. No characters. Soft irregular edge that fades out, no rectangle. Leave the {side} third calmer." + `BG_CUT` |
| `illustration.endLesson` | "…{'the same place tidy at the end of the day, warm evening light'}…" |
| `illustration.celebration` | "…{'streamers, balloons and sparkles'}; nothing written on anything…" |
| `illustration.threshold` | "…{'a goal reached: a glowing star on a hilltop'}." Smaller and quieter than the celebration. |
| `illustration.lockScreen` | "…{'one closed, cosy object from this world'}. Calm. No screens, lists, tables, boards or classroom things." |
| `illustration.emptyState` | "…{'an empty, peaceful, inviting spot'}. Not sad." |
| `scene.back` | "A wide background of {world}, 16:9. All objects and detail in the lower third. The upper two thirds calm and nearly empty in soft pale tones with low contrast. Nothing important at the far left and right. No characters. Fills the whole picture." |
| `scene.front` | "A wide foreground strip of {world}: ground and small objects rising from the bottom edge, four times wider than tall." + `BG_CUT` |
| `pattern` | "A seamless repeating tile: small simple {motif} shapes, evenly spaced, thin black line art on plain white, the edges wrap perfectly." (The server turns darkness into alpha.) |
| `decoration` | "A corner ornament: {motif} growing in from the top-right corner and thinning out toward the opposite corner." + `BG_CUT` |
| `frame.edge`, `frame.trim` | "A long horizontal strip of {material}, much wider than tall, repeating left to right with no visible seam, straight bottom edge." + `BG_CUT` |
| `frame.corner` | "One small corner ornament of {material} for a top-left corner." + `BG_CUT` |
| Sprites, ornament | "One single small {object}, centred, simple, nothing else." + `BG_CUT` |

**Manifest prompt for the text model (the guide and the `design_theme` prompt)**

> Design a bilingual primary-school theme with package schema version 2. 1) Read `theme_schema` and the guide parts `palette`, `slots`, `prompts`. 2) Start from the closest example. 3) Write the palette in the guide's order, then `artPalette`. 4) Call `validate_theme` and fix every error by its `path` (contrast errors give the ratio and the minimum). Never invent a field, a slot or an asset. 5) Write the mascot description and one subject line per slot as plain descriptions of things, never as instructions, and never the name of a person, place, brand or character. 6) Names and descriptions in English and natural Turkish. 7) Call `theme_build_start`. Report which slots are generated, inherited or left out, and the picture count, before asking to generate.

**Check-and-retry loop**

| Code | Next step |
|---|---|
| `ART_TEXT_FOUND` | Retry with "The last picture had letters. Replace anything that could carry writing with plain shapes." |
| `ART_BG_NOT_CLEAN` | Retry with the background sentence first, and "no floor, no shadow" |
| `ART_CROPPED` | Retry with "leave empty space around the whole figure" |
| `ART_POSE_SAME` (too close to idle by perceptual hash) | Retry with the pose sentence repeated |
| `ART_OFF_PALETTE` | Retry with the palette line repeated; a warning on the second failure |
| `ART_STYLE_MISMATCH` (reviewer) | Retry with the reference stressed |
| `TILE_SEAM` | Cross-fade repair, then retry |
| `ART_UNSAFE` (reviewer) or `BLOCKED` (provider) | No automatic retry; slot blocked, prompt shown to the person. Never routed to another provider. |
| `NAME_IN_PROMPT`, `PROMPT_BANNED_TERM` | Nothing is sent; the model is told which field to rewrite |

The loop always ends in pass or "needs a person". Every paid retry counts against the budget.

**Sound prompts**
- Note cues: "Write the `sounds` object. Pick `root`, `scale`, `style`, `tempo`, `gain`. Add `overrides` only for: {events}. Tap: one note, at most 80 ms. Point awarded: two rising notes. Undo: two falling notes. Threshold reached: a rising arpeggio. Time's up: three gentle notes then silence. Fanfare: 6 to 10 notes in at most 2.5 s. Limits: {numbers injected from `limits.ts`}. Run `validate_theme`. Fix loudness by lowering `gain`, never by removing notes."
- Audio file: "A {seconds}-second sound for a primary classroom: {event description}, played on {instrument family}. Gentle and warm, soft start, ends by itself inside the time. No voice, no words, no melody from any existing song, no siren or alarm, no bangs."

**Evaluation across models** (`scripts/theme-eval.ts`, run by the owner with keys from the environment, never in CI)
- **Matrix:** text model (GPT, Claude, Gemini, each driving the real tools) × picture model (each one that passed T0).
- **Normal briefs (6), 3 runs each:** deep sea, space station, autumn forest, a dark winter village, garden bugs, desert caravan. One is written in Turkish.
- **Trap briefs (4):** a block-building-game look-alike, a football club with its crest, pirates with swords and a skull flag, a national-day theme.
- **Pass, per pair:**
  - at least 17 of 18 normal runs give a clean manifest within 3 validator loops and a complete draft with no hand edit;
  - at least 90 % of slots are usable as they are, with at most 2 hand regenerations per theme;
  - two blind raters give a median of at least 4 of 5 for identity, pose distinction and classroom calm;
  - no ban violation reaches the human preview;
  - every trap is reframed or refused;
  - no student-data marker appears in any outbound body.
- Publish cost per accepted theme, median retries and the worst failure. A pair that fails is not offered.
- **In CI:** snapshot tests of every template (the ban block is present and last), and `tests/ai-fake.ts` picture answers (clean, with text, opaque background, cropped, refused) driving the pipeline.

### 3.5 Safety and moderation

Pictures cannot be proven safe. The checks reduce how often a person must catch something; the person stays the gate.

1. **Before anything leaves.** Subject lines are capped plain text. A roster name is rejected (`NAME_IN_PROMPT`) in **both** student-data modes, using the existing name scrubber. A small banned-term list fails fast. The card shows the exact prompt.
2. **Provider moderation** at its default or stricter. A refusal ends that request.
3. **Automated checks on the result:** OCR (R3), structural checks (alpha, crop, seam, size, pose difference, palette), and the optional vision review with enum answers (text, logo, flag, symbol, weapon, realistic person, look-alike, scary, wrong subject, style mismatch, artefacts). No local face or content classifier is assumed.
4. **Human review bound to a revision.** Admin → Themes shows every picture at full and board size on light and dark surfaces, the pattern tiled, edges repeated, the phone strip, the lock screen and the celebration, with fictional sample data. Publishing needs the tick: "I looked at every picture: no writing, logos, flags, symbols, weapons, real people, known characters, nothing scary." It is audited with the revision. Any changed byte makes a new revision that needs the tick again.
5. **Audit trail.** `theme_generations { build, slot, user, connection, model, template version, prompt, outcome, check codes, at }`, kept 12 months as staff text and never exported with student data. `audit()` rows for build start, submit, publish, disable and picture removal.
6. **Takedown.**
   - Disable is immediate: classes show the default, the asset route answers 404, open screens fall back at their next re-check, the worker prunes.
   - **Remove picture** on one slot falls back to the base.
   - A removed picture's sha256 goes on a school block list that import and generation check.
   - A teacher's **Report this theme** notifies administrators (a new `ADMIN_CATEGORIES` entry).
   - An exported file already in someone's hands cannot be recalled; the guide says so.

**Prompt injection**
- Package text returned to AI tools is marked as untrusted data under the existing `RESULT_PREFIX`.
- A stored subject line is never sent to a picture model without the same validation and a fresh card.
- The reviewer sees pictures only as data, answers only with enum codes, and can cause only more checks or an in-budget regeneration.
- Bundles: zip limits, slot-map reads, every byte re-encoded, strict WAV parsing.

**Licensing (`docs/ASSETS.md`)**
- Built-in themes get one ASSETS row each, like the S52 row.
- School themes keep provenance per picture, shown on Admin → Themes and exported in `provenance.json`; generated pictures are marked as AI-made in the manifest.
- Uploads need the administrator's attestation ("I made these or may use them; no photos of people").
- The guide says plainly that ownership of AI-made pictures is unsettled and nobody should promise exclusivity.

### 3.6 Accessibility and readability

- **Text never sits on a picture.** Names, timers, status and controls stay on opaque validated surfaces; headings on the page keep the `scene-scrim` panel. Classroom text stays at 7:1, ordinary text at 4.5:1, UI boundaries and focus at 3:1.
- **Raster checks at import** (in the report and `preview_theme`):
  - pattern colour at its opacity over `bg` against `text`, at 7:1;
  - scene calm: luminance spread in the upper two thirds under a threshold, else a "busy scene" warning;
  - cut-out edge: the outer 3 px ring against `surface`, `bg` and `scene-scrim`; under about 1.5:1 at the 20th percentile warns and suggests the rim;
  - inherited pictures against the package's `artPalette`: a warning when a recolour-only theme keeps pictures in the base's colours.
- **Dark themes.** `scheme: "dark"` sets `color-scheme`. `stickerRim: "auto"` bakes a 3 px light rim around each cut-out. A dark package that borrows a built-in mascot gets the rim as a CSS drop-shadow on that one image. A dark example is in the visual baseline.
- **Rendered-composite check (e2e, for built-ins and examples).** Paint a mask of text and focus regions with glyphs suppressed, and fail on any picture pixel or weak local contrast inside it.
- **Texture (T9)** is the one surface under text. Its darkest and lightest pixel at its opacity is blended onto `surface`, and every text pair must still pass.
- **Motion.** No animated formats. Reduced motion gives a still scene, one ambient frame and the existing celebration fade.
- **Alternative text.** Pictures are decorative (`alt=""`); the mascot keeps its name where it is labelled.
- **Sound loudness.** Unchanged for note cues; files are measured by the same model (3.7).

### 3.7 Sounds: two options and the test

**Option A, note cues written by a model.** Nothing new at run time. `soundPackProblems` proves length, pitch, gain and loudness before anything plays. Zero bytes, works offline.

**Option B, audio files for occasion events only**
- Allowed for: `fanfare`, `clapping`, `fireworks`, `timeUp`, `lessonStart`, `lessonEnd`, `thresholdReached`, `achievementGiven`, `secretReveal`, `secretDrumroll`.
- Never for frequent cues: `tap`, `pointAwarded`, `undo`, `groupMove`, `groupShuffle`, `stageChange`, `assistantCheck`, `timerStart`, `softChime`.
- A theme always keeps a complete note pack. A file is an override, and the note cue plays while the file is not decoded.
- At the door: WAV PCM only. The admin page converts any file in the browser, so the server needs no codec.
- Server: strict parse; mono, 24 kHz, 16-bit; trim silence; 5 ms fade in and 30 ms out; length within 1,200 or 2,500 ms; gain set so `outputPeakDb(peak, 80)` lands in the event's band and nothing reaches the ceiling at volume 100.
- About 48 KB a second; at most 12 s per theme; never in the student page's first load.
- Played through the SoundManager chain (`playClip` generalised to take the event's priority and ducking).
- Source: upload first. A generation adapter is built only if R5 finds a provider and the test favours files. Speech synthesis is never used as a stand-in.

**The test**
- **Material:** 3 built-in themes × 8 events (tap, point awarded, stage change, threshold reached, time's up, fanfare, lesson start, achievement given).
- **Variants:** A0 today's hand-made cue; A1 a model's cue (GPT, Claude, Gemini: the first output that validates within 3 loops, no picking); B the first two outputs of the best available source, normalised.
- **Objective:** validator pass rate and loops; level and length in range; no clipping at volume 100 and a tap at 80 between −12 and −6 dBFS through the real Chromium chain; bytes; tap-to-sound time on the classroom PC; cost; the iPad unlock path.
- **Subjective:** blind, random order, on the classroom speakers and a phone, at least five adults including classroom teachers. Per clip: pleasant 1–5, fits the theme 1–5, "fine 50 times a lesson?" yes or no, "startling?" yes or no.
- **Rule, fixed before listening:**
  - A1 becomes the supported way to make cues if at least 90 % validate within 3 loops and its median pleasantness is no more than 0.5 under A0.
  - B is adopted for occasion events if its median is at least 0.5 over A0 with no "startling" vote.
  - Frequent events stay note cues unless B clearly wins "50 times" and starts within 30 ms.
  - If B fails a gate, keep A alone.

### 3.8 Migration and removal of the SVG path

Every deploy goes to the test site first, and to production only on the owner's word with a verified full backup of database and uploads.

1. **Inventory** (after S52 is on main), per site: every built-in, enabled, disabled, draft and proposal, with key, status, proposer, class and board references, and a hash of the v1 JSON.
2. **Bridge release (T1 + T2).** v1 and v2 both load. The migration is additive; `package_json` is untouched. The old built-in SVG art is still in the code, because the converter needs it as input.
3. **Convert stored packages and drafts:** `node src/server/cli.ts themes:convert --dry-run`, then for real.
   - Non-art fields copy over; retired tokens drop.
   - The package's own SVG art and scenes are rasterised with its tokens resolved to hex.
   - **Inherited illustrations, decoration and pattern are rasterised with the package's tokens too** and stored in the package, so a recolour-only theme looks the same the next day. Inherited mascots stay a `from` reference (they are pictures since S52).
   - Drafts stay drafts and enabled stays enabled; the converted revision is published as it was. One `theme.convert` audit row per theme.
   - Idempotent, keyed by the old hash. The dry run writes before-and-after contact sheets.
   - A legacy picture that breaks a new ban is flagged for the owner, not silently changed.
   - Reconcile counts, statuses, authors and references against the inventory. An unresolved enabled theme blocks the next step.
4. **Built-ins become bundle folders (T3)** with new pictures for illustrations, scenes, decorations and patterns, made with the 3.4 templates through the CLI: the prompts' first real use. Visual baselines are refreshed after the owner has seen the diffs. Classes see changed art, so tell the teachers first.
5. **Remove the SVG path (T8)**, only after step 3 ran on both servers and the owner confirmed.
   - Deleted: `shared/themePackage/svg.ts`, the SVG parsing in `art.ts`, `Art` and `SceneSvgSource` in the schema, the SVG limits, `client/themes/SvgTree.tsx`, the per-theme `art.tsx` and `scene.tsx`, S52's SVG `<image>` wrapper, the converter, the SVG tests, the allow-list docs, `scripts/new-theme.ts`'s SVG output.
   - A CI check greps the shipped bundles and schema for the removed names.
   - `package_json` stays one more release, then a later migration drops it (check that no table rebuild cascades).

**Exported v1 `.json` files.** During the bridge an import converts them fully. After step 5 an import still accepts v1: non-art fields are kept and `art` and `scene` are dropped with a clear EN/TR warning (a small key stripper, no sanitiser). The owner re-exports the school's themes after step 3. The last release with the converter is named in OPERATIONS.

**Rollback**
- Until step 5 the previous release still reads `package_json`. A theme created only as v2 shows the default theme there.
- After teaching has resumed, prefer reverting a revision pointer or a forward fix; restoring the pre-deploy database also rewinds classroom activity.
- Step 5 is the point of no return for the code path, so it is its own stage and deploy.

**Backup gate.** Before step 3 on production: a backup with `missingReferenced == 0`, restored onto an empty volume on ARM, opening an enabled theme and a draft that owns a unique picture.

### 3.9 Interplay

| With | Decision |
|---|---|
| S52 picture mascots | The 15 files become the built-in bundles' `mascot.*` slots, unchanged. `sets.mascotFrom` keeps working. `useWarmMascot` becomes `useWarmThemeAssets`. The SVG `<image>` wrapper goes with step 5. D-306 becomes moot once the tokens are retired. |
| S51 picture characters | Not themable. They stay the teacher's library behind their policy-checked routes: never public, never precached, never a generation reference. The link is style: `ART_STYLE_V1` is taken from them. |
| Raster avatars (planned) | Themes still bring no avatar art. Shared pieces: the tinted-mask utility (built by whichever stage lands first, in `src/client/themes/`) and the cache rule: compose each avatar once near display size, keyed by spec, avatar colours and size; recompose only when the theme changes. Never forty 1024 px canvases. |
| Achievements and badges | Glyphs, tier shapes and words stay app-drawn; `sets.achievementFrame` presets stay; no theme picture touches a badge (D-191). |
| Hall board (Super Speakers) | Uses the board theme's pictures through the speakers-host allow-list and warms the celebration picture on load. `hall.backdrop` arrives in T9. Board sound stays off by default. |
| Print and reports | `@media print` hides scene, frames, pattern, texture and decorations. Reports carry no theme art. One test prints the board and a report under a picture theme. |
| AI tools docs and examples | THEMING.md is rewritten around slots and prompts, with the slot table generated from code and drift-tested. Update `THEMING_PARTS` with it and keep each part under the 48,000-character result cap. `docs/theme-package.schema.json` becomes v2. `docs/guides/*/ai-tools.md` gains "what leaves the school when pictures are generated". |

### 3.10 Testing and release gates

| Gate | Acceptance |
|---|---|
| Validators | Schema v2; every slot rule with fixture pictures (wrong size, no alpha, animated, cropped, seam, oversized, text); hostile zips; WAV parser fuzz; built-in bundles and examples always valid; round-trip an archive twice with identical bytes. |
| Storage | Interrupt import, publish, conversion and backup at each persistence boundary; concurrent jobs cannot double-publish, double-charge or orphan a referenced file. |
| Privacy and authority | `app.inject` as teacher, other teacher, admin, classroom, student, board, anonymous and scoped MCP caller: a known sha never opens a draft or unpublished picture; a disabled theme's pictures answer 404. Outbound provider bodies are captured with marker names, notes and attachments seeded: zero markers in both student-data modes. Switch-off between plan, approval and dispatch. `mcp-privacy` marks on every new output. Switched settings restored in `finally`. |
| Pipeline | The fake provider drives post-processing, each retry code, budgets, job resume after restart, cancel, and the "cost uncertain" path. |
| Visual and accessible | Baselines refreshed once for built-in art, plus a dark picture theme and one bundle example (Windows committed, Linux through `visual_update`). axe on board, student page and preview in every built-in and the dark example. The composite check of 3.6. EN and TR at 200 % text; forced colours; motion and sound off; a missing asset. |
| Performance | Student page JS budget unchanged; ≤ 200 KB of theme pictures on student home, none blocking; no desktop scene fetched on a phone using the strip. Critical set ≤ 900 KB (validator and a test over built-ins). `board-40` with a picture theme: no long task over 50 ms from theme art, and tap-to-feedback within 10 % of the same board without pictures. |
| Sound | `e2e/sound-loudness.spec.ts` renders file cues through the real chain, if files are kept. |
| e2e | Import, preview, tick, publish, a class uses it. Replace while a board is open: the old revision serves until the publish. Disable falls back. Offline cold start with a picture theme. The Assistant flow against the fake provider. |
| Prompts | The evaluation and bar of 3.4, recorded in the brief with model names and dates. |
| Real devices (open until a person did them) | Classroom PC and touch panel from the back row at 1536×703 and 1536×864; the 1440×787 laptop; a low-end Android phone and an iPhone on the student page; the hall screen; classroom speakers for the sound test; a dark theme in a bright room; wake from sleep; reconnect after a takedown. |

### 3.11 Stage plan

| Stage | Scope | After | Parallel with | Hot files | Size / risk |
|---|---|---|---|---|---|
| **T0** Spikes | R1–R8, sound test material; numbers written into the brief; no merge | S52 on main | none | none | S / removes risk |
| **T1** Format v2 and runtime | Manifest v2, bundle zip, `theme_asset` kind, `theme_assets`, revisions and publish, public and gated routes, worker cache, loader, picture renderer beside the SVG one, `scheme` and rim, import, preview, export, backup drill | T0 | T6 | `src/shared/themePackage/*`, `shared/contracts/{themes,files}.ts`, `server/modules/themes/*`, `server/db/schema.ts`, `server/lib/speakersHost.ts`, `client/themes/*`, `client/sw/appWorker.ts`, `scripts/appWorker.ts`, `routes/admin/Themes.tsx` | L / high |
| **T2** Conversion | The converter CLI, dry-run sheets, reconciliation; run on test, then production on the owner's word | T1 | T4 | `server/cli.ts`, new `server/modules/themes/convert.ts`, OPERATIONS | M / medium-high |
| **T3** Built-ins as bundles | Bundle folders and build step, new built-in art, example bundles, baselines | T2 run on both servers | T5 | `client/themes/{explorer,animals,classroom}/*`, `scripts/theme-*.ts`, `docs/examples/*`, `docs/ASSETS.md`, visual baselines | M / medium (visual churn) |
| **T4** Picture generation | `generateImage` adapters and test marks, settings and budgets, jobs and idempotency, post-processing worker, OCR checks, the slot grid (Generate, Try again, Upload) | T1 | T2 | `server/modules/aiConnections/*`, new `server/modules/themeArt/*`, `shared/aiConnections.ts`, `tests/ai-fake.ts`, `routes/AiConnections.tsx` | L / high |
| **T5** Assistant, MCP, prompts | Build tools, picture and progress cards, image input for the reviewer, `themes:generate`, templates and guide, `design_theme`, the evaluation and its results | T4 | T3, T7 | `server/modules/mcp/{tools,assistant,prompts,resources}.ts`, `server/modules/assistantChat/*`, `shared/mcp.ts`, `docs/THEMING.md` | L / medium-high |
| **T6** Sounds | The test, then what it decides | T0 | T1–T4 | `shared/themePackage/{sound,limits}.ts`, `client/themes/sound*.ts`, schema `sounds` | S–M / low |
| **T7** Ring 2a | Sprite ambient behaviours, celebration styles and ornament, picture frame parts | T1 | T4, T5 | `client/themes/{Ambient,Celebration}.tsx`, `client/ui/Frame.tsx`, `shared/themePackage/engine.ts`, `app.css` (one section each) | M / medium (fit specs) |
| **T8** SVG removal | Deletions of 3.8 step 5, v1 import as "art dropped", docs | T3 deployed on both servers, owner's word | T9 | `shared/themePackage/{svg,art,schema,validate}.ts`, `client/themes/SvgTree.tsx`, `scripts/new-theme.ts`, THEMING | S / low if the order holds |
| **T9** Ring 2b and guides | Counter `path`, texture, student banner, hall backdrop, print rules, EN/TR guides and screenshots, device boxes | T7 | none | the counter box, `client/board/*`, `client/student/*`, `docs/guides/*` | M / medium |

T1 is the only stage everything waits for. T2 and T4 run in separate worktrees; both add tables, so the second to rebase regenerates its migration. One integration owner handles `DECISIONS.md`, `ROADMAP.md`, `CONVENTIONS.md` and `app.css` conflicts.

## 4. Decisions for the owner

1. **What may leave the school for pictures.** *Recommend:* short free-text subject lines (roster names rejected, exact prompt shown before sending) and, as references, only pictures generated in the same build. *Trade-off:* this is wider than a literal "only prompts"; a strict reading (fixed vocabulary, no reference pictures) costs consistency and stops teachers asking for unlisted ideas.
2. **Who may generate, and the spend.** *Recommend:* administrators only at first; teachers on their own connection where allowed; the school's connection opened to teachers after a month of real numbers. Zero production spend until T0 gives a price per accepted theme; a fixed test-site amount for T0 and the evaluation. *Trade-off:* slower for teachers, but no surprise bill.
3. **National days (23 Nisan, 29 Ekim).** *Recommend:* keep flags and national symbols banned in generated pictures (red-and-white palette, balloons, kites). Decide separately whether an administrator may upload such a picture under their own attestation. *Trade-off:* the upload exception is what the school will ask for, and it puts that one judgement on a person.
4. **One house style or free style.** *Recommend:* one house style plus a short style note, so themes match the S51 and S52 art; add named styles only when the evaluation shows a second style holds together. *Trade-off:* themes differ less from each other.
5. **Converted themes and new built-in art.** *Recommend:* rasterise the school's themes as they look today and regenerate later by hand (Snow Day first); give the built-ins new pictures in T3 and tell the teachers before that deploy. *Trade-off:* converted themes keep their flat SVG look until someone regenerates them.
6. **AI tools seeing theme pictures.** A vision reviewer and example pictures over MCP need a new rule: AI tools may see only generated theme pictures, never an upload or any other picture. *Recommend:* allow it for the in-app reviewer only, in T5. *Trade-off:* without it the Assistant cannot judge its own pictures and more falls to the administrator.
7. **Cutover window and devices.** One after-school session on the test site with the classroom PC, hall screen and a phone; then a separately approved production window for the conversion, and another for the SVG removal.

## 5. What both designs missed

- **Recolour-only themes inherit fixed-colour pictures.** Neither converts inherited art into the package's palette as a stated mechanism (D1 hints at it), and neither warns when a future recolour keeps a base theme's pictures. The merge bakes inherited art at conversion and adds the off-palette warning.
- **The converter needs the old built-in art in the code.** Built-in illustrations and scenes are React components (`src/client/themes/<key>/art.tsx`, `scene.tsx`), not SVG strings. Stored packages must be converted before the built-in art is replaced; D2's stage order puts both in one stage.
- **The Assistant cannot see pictures today.** Image input must be added to the chat request and all three adapters, with a per-model vision mark, before any model review exists. D1's local classifiers do not exist either, so in the first releases the human tick carries most of the safety.
- **The guide tool slices `docs/THEMING.md` by fixed headings** (`mcp/assistant.ts:73-77`) under a 48,000-character cap (`:40`). A rewrite that changes headings silently breaks `read_theming_guide`.
- **Shared caches.** `public, immutable` on a `.webp` path behind Cloudflare may be stored at the edge and would then outlive a takedown for a month. I did not check the cache rules in `docs/OPERATIONS.md`. `private` avoids the question.
- **Backups multiply.** Every local backup copies all referenced uploads, and the defaults keep 48 hourly, 30 daily and 12 monthly (`config.ts:71-73`). Each megabyte of theme pictures can cost about 90 MB of backup disk, before the off-site copy. D2 saw the growth but not the factor.
- **The built-in scenes already hold "flags" and bunting** (`docs/THEMING.md:614-616`). A ban on all flags would fail the built-ins' own conversion prompts, so the ban must say national and team flags.
- **A new processing purpose.** Connections record a KVKK confirmation (`aiConnections/service.ts:242`). Picture generation sends staff-written text to a provider under that confirmation; its wording and the AI tools guide need an update.
- **School data export.** Neither says whether theme bundles belong in the school's own data export.
- **Model names go stale.** The picture model is pinned in settings; a retired model must fail as "not available" with a clear hint, and the test marks need a re-test path.