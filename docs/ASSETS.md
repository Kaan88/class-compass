# Third-party and generated assets

Class Compass ships no copyrighted media. This file lists every non-code asset and where it comes from.

## Audio (S13b, D-110)

| Asset | Source | Licence |
|---|---|---|
| All theme sound cues (tap, undo, stage change, time's up chime, threshold, assistant check, group shuffle, drum roll, reveal, fanfare, clapping, fireworks, point) | Synthesized at run time with WebAudio from the parameters in `src/client/themes/soundPack.ts` and each theme's `index.ts` (oscillators and band-passed generated noise). No audio files. | Part of this code base |
| "Time's up! Time's up!" voice | Spoken by the browser's own speech synthesis (`speechSynthesis`) on the classroom computer. Nothing is downloaded or shipped. | Provided by the operating system / browser |
| Teacher's time's-up clip | Recorded or chosen by the teacher, stored as their own file (`teacher_sound`). Not shipped. | The teacher's own recording |

No CC0 audio is currently included. If one is ever added, list it here with its URL, author and licence.

## Images and icons

| Asset | Source | Licence |
|---|---|---|
| Theme mascots Compy, Fındık and Yıldız (S52): 15 pictures, five poses each (`src/client/themes/mascots/*.webp`; Compy since S57a in `src/client/themes/explorer/pictures/mascot.*.webp`, the same files) | Original pictures generated for Class Compass on 2026-12-02 with OpenAI's image tool (GPT-6.2 Astra through the Codex CLI) from prompts only; no third-party characters, no reference pictures. Cropped and converted to 512×512 WebP by `scripts/mascot-pictures.ts`; the PNG sources are not kept in the repository | Made for Class Compass, part of this code base |
| Explorer theme pictures (S57a, D-331): scene and its student page strip, pattern and texture tiles, top band, two counter pieces, compass corner, two illustrations (one used twice), three ambient and four celebration sprites (`src/client/themes/explorer/pictures/*.webp`, except the mascot, which has the row above) | Original pictures made for Class Compass in the Theming 2 art rounds of 2026-12-02 and 2026-12-03 with OpenAI's image tool through the Codex CLI, from written briefs; no third-party characters or art as input. Tiles, band, corner, counters and small icons are partly authored shapes. Converted by `npm run gen:theme-pictures -- --theme explorer`; the sources are not kept in the repository | Owned by the owner of Class Compass; part of this code base |
| Deep Sea pictures (S57b, D-332): Deniz the turtle in five poses, two illustrations (one used twice), the reef scene and its strip, pattern, texture, top band, counter pieces, corner shell, ambient and celebration sprites; 23 files (`src/client/themes/deepsea/pictures/*.webp`) | Original pictures made for Class Compass in the Theming 2 art rounds of 2026-12-02 and 2026-12-03 with OpenAI's image tool through the Codex CLI, from written briefs, with no third-party art as input and no third-party characters; tiles, band, corner, counter pieces and small icons are partly authored shapes. Converted by `scripts/theme-pictures.ts`; the sources are kept by the owner outside the repository | Owned by the owner of Class Compass; part of this code base |
| Football pictures (S57c, D-333): Bramble the hedgehog in five poses, two illustrations (one used twice), the pitch scene and its strip, pattern, texture, top band, counter pieces, corner daisy, ambient and celebration sprites; 23 files (`src/client/themes/football/pictures/*.webp`) | Original pictures made for Class Compass in the Theming 2 art rounds of 2026-12-02 and 2026-12-03 with OpenAI's image tool through the Codex CLI, from written briefs, with no third-party art as input and no third-party characters; tiles, band, corner, counter pieces and small icons are partly authored shapes. Converted by `scripts/theme-pictures.ts`; the sources are kept by the owner outside the repository | Owned by the owner of Class Compass; part of this code base |
| Arena pictures (S57d, D-334): Tavi the runner in five poses, two illustrations (one used twice), the court scene and its strip, pattern, texture, top band, counter pieces, corner bumper, ambient and celebration sprites; 23 files (`src/client/themes/arena/pictures/*.webp`) | Original pictures made for Class Compass in the Theming 2 art rounds of 2026-12-02 and 2026-12-03 with OpenAI's image tool through the Codex CLI, from written briefs, with no third-party art as input and no third-party characters; tiles, band, corner, counter pieces and small icons are partly authored shapes. Converted by `scripts/theme-pictures.ts`; the sources are kept by the owner outside the repository | Owned by the owner of Class Compass; part of this code base |
| Strawberry Milk pictures (S57f, D-336): Pamuk the bunny in five poses, two illustrations (one used twice), the meadow scene and its strip, pattern, texture, top band, counter pieces, corner star, ambient and celebration sprites; 23 files (`src/client/themes/strawberry-milk/pictures/*.webp`) | Original pictures made for Class Compass in the Theming 2 art rounds of 2026-12-02 and 2026-12-03 with OpenAI's image tool through the Codex CLI, from written briefs that describe the owner's own Strawberry Milk theme package (its SVG bunny, rainbow, hills and stars), with no third-party art as input and no third-party characters; the pattern, texture, corner star, counter pieces and small icons are authored shapes. Converted by `scripts/theme-pictures.ts`; the sources are kept by the owner outside the repository | Owned by the owner of Class Compass; part of this code base |
| National flag pictures (S63a, D-349): the Turkish flag in two looks (`wave`, `pole`) at three sizes (`src/client/themes/flags/*.webp`) | Our own render, made by `scripts/flag-pictures.ts` (`npm run gen:flag-pictures`): the flat master is computed from the construction table of the Turkish Flag Law (No. 2893) and its regulation (public law), the cloth look is a fixed procedure in the same script. No third-party flag file, picture or image model was used | Part of this code base. The flag itself is a national symbol whose use the law governs (usage rules in D-349 and `docs/THEMING.md` → "National flags") |
| Illustrations, decorations, patterns, weather pictures | Original SVG drawn in code (`src/client/themes/*/art.tsx`, `src/client/modules/core/topBar.tsx`), coloured with theme tokens | Part of this code base |
| UI icons | Original SVG paths in `src/client/ui/icons.tsx` | Part of this code base |
| Badge icons (94) and tier frames (S13c) | Original SVG paths drawn for Class Compass (`src/client/achievements/icons.tsx`), stroked and filled with theme tokens. No third-party icon set (D-125) | Part of this code base |
| Avatars: 120+ ready-made characters and the layered creator parts (S13c) | Since S53 (D-309) pictures: the owner's "elementary" avatar set, 229 transparent layers made by the owner with an image generator and owned by the owner (no third-party characters or art), bundled as 512 px lossless WebP files (`src/client/avatars/layers/`) and composed on a canvas from a catalogue (`src/shared/avatars.ts`) and the compact manifest `layers.json`, tinted with theme tokens. The 1024 px masters and the reference compositor `compose.py` are kept by the owner outside the repository for now. Before S53 original SVG shapes drawn in code. Not copied from or imitating South Park or any other show or game (D-125) | Part of this code base |
| Class Points characters (S51, D-302): 24 single characters (the starting set) and 12 characters in three stages | Made by the owner of Class Compass with an image generator (ChatGPT and Codex image generation) and owned by the owner; no third-party characters or art. Bundled as 512 × 512 WebP files (`src/server/modules/classPoints/art/`, names in `builtInArt.ts`), served only through the app's character routes and never published as public assets. They replace the original SVG drawings of S38c (Pebble Bot, Puff Cloud, Fern Snail, Moon Moth), whose names and keys they keep. | Owned by the owner; part of this code base |

### Pictures of the built-in picture themes (S56e, D-329)

`npm run gen:theme-pictures` (`scripts/theme-pictures.ts`) converts the art of a built-in picture theme into the WebP
files in `src/client/themes/<key>/pictures/`, one per slot. The art itself, its proofs and its frame pieces are not kept
in the repository, and the files carry no metadata. The stage that commits a theme's pictures adds that theme's row,
with its origin and licence, to the table above.

## Fonts (test only, never shipped)

The app ships no font: it uses the device's own (`src/shared/themePackage/presets.ts`). Only the e2e job on the Ubuntu CI runner installs fonts, so that text is measured as on a Windows classroom display (D-205). Nothing of them is committed or reaches a build.

| Font | Source | Licence |
|---|---|---|
| Selawik 1.01 (stand-in for `system-ui` and `Segoe UI`) | Microsoft, https://github.com/microsoft/Selawik, release `1.01`, `Selawik_Release.zip` (SHA-256 `3f62c51e05e3b5a1e6241cf92a371f0be2ea1183aa87b30718bbd40832a8d423`), downloaded by `.github/workflows/ci.yml` | SIL Open Font License 1.1 |
| Comic Neue (in the playful preset's own list) | Ubuntu package `fonts-comic-neue` | SIL Open Font License 1.1 |

## Text

| Asset | Source | Licence |
|---|---|---|
| Quote of the day (125 English, 125 Turkish) | Original sayings written for Class Compass (`src/shared/quotes.ts`); no quotations of people or books | Part of this code base |
| Risky-word lists, English and Turkish (S13c) | Written for Class Compass (`src/shared/text/riskyWords.ts`). No third-party list (LDNOOBW or other) was copied; administrators and teachers add their own words (D-123) | Part of this code base |
| Everyday word lists for the nonsense check, English and Turkish (S13c) | Written for Class Compass (`src/shared/text/wordsEn.ts`, `wordsTr.ts`) from common school vocabulary, extended in the S13c review with English-class terms. Always loaded; the larger lists below add to them (D-198) | Part of this code base |
| Larger English word list for the nonsense check (S28b) | Generated by `npm run gen:word-lists` (`scripts/word-lists.ts`) into `src/shared/text/wordsLargeEn.ts` from **SCOWL 2020.12.07** (Spell Checker Oriented Word Lists, Kevin Atkinson; http://wordlist.aspell.net/, release `scowl-2020.12.07.tar.gz` from https://downloads.sourceforge.net/project/wordlist/SCOWL/2020.12.07/, repository https://github.com/en-wl/wordlist): size levels 10, 20, 35 and 40 of the `english`, `american` and `british` word lists, filtered and reduced (D-198). Licence checked in the release's own `Copyright` file | MIT-like (use, copy, modify, distribute and sell with the copyright notices kept): Copyright 2000-2018 Kevin Atkinson; sources in the public domain (12dicts, Moby Words II, Brian Kelk's UK English word list); WordNet 1.6 Copyright 1997 Princeton University (notice and disclaimer on all copies); the `american` and `british` lists made with VarCon, Copyright 2000-2016 Kevin Atkinson and Copyright 2016 Benjamin Titze (same permission), from the Ispell word lists, Copyright 1993 Geoff Kuenning (BSD licence: notice, conditions and disclaimer kept, modified versions marked). Full notices in `src/shared/text/licenses/scowl.txt`, and the same full text in the built chunk (`LARGE_WORDS.notices`), so every browser that loads the lists receives it |
| Larger Turkish word list for the nonsense check (S28b) | Generated by `npm run gen:word-lists` into `src/shared/text/wordsLargeTr.ts` from **Zemberek-NLP 0.18.0** (Ahmet A. Akın, Mehmet D. Akın; https://github.com/ahmetaa/zemberek-nlp, commit 688bd9b3cfde3cf6e3cc9c132609b859fccbf411): `morphology/src/main/resources/tr/master-dictionary.dict` (lemmas) and `first-10K` (the 10 000 most common word forms: a frequency list the Zemberek authors built and ship in the repository; its source corpus is not stated), reduced to folded stems and forms and filtered (D-198). Licence checked in the repository-root `LICENSE` (Apache-2.0, no exception for data, no NOTICE file), which covers these data files; the README's licence line speaks of the code only | Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0); the project's copyright line, our changes and the full licence text in `src/shared/text/licenses/zemberek-nlp.txt`, and the full text in the built chunk too |
| Text-check test corpus (S13c) | Invented child-like sentences and gibberish samples (`tests/domain/text-corpus.ts`); fictional | Part of this code base |
| Google "G" mark on the **Sign in with Google** button (`src/client/assets/google-g.svg`) | Google's standard mark in its own colours, unchanged, used only on that button as Google's sign-in branding guidelines ask | A trademark of Google LLC, not covered by this project's licence; not original and not CC0 |

## Data services (not assets, listed for completeness)

| Service | Use | Terms |
|---|---|---|
| Open-Meteo (`api.open-meteo.com`) | Current weather at the school's coordinates (D-106), cached 30 minutes | Free for non-commercial use, no key; only coordinates are sent |

## Avatar pictures (S53, S55)

The 229 avatar layers in `src/client/avatars/layers/` are the owner's "elementary" set (original art made for Class Compass in the style of the Class Points characters, owned by the owner; no third-party art). Converted from the 1024 px PNGs by `npm run gen:avatar-layers -- <folder>` (`scripts/avatar-layers.ts`); the PNG sources are not kept in the repository. The 54 fixtures in `e2e/fixtures/avatars/` are the owner's approved page renders.

S55 adds 24 species-specific backpack strap layers from GPT image work reviewed by the lead. They share the elementary set's origin and ownership and ship through the same conversion, for 253 WebP files in all. Five additional fixtures were rendered from the patched source manifest with the art set's `compose.py`.
