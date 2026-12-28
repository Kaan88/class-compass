/**
 * What the theme purge removed stays out of the built client (S58a, D-337, D-338): run by `npm run build` after
 * `vite build`, like the student page budget, because only the build knows what is shipped. The sources and the
 * package schema are checked by `tests/docs/theme-purge-names.test.ts` with the same list of names.
 *
 * Some names cannot be searched for as they are. `animals` is also a family of avatars and `classroom` an access
 * class: the built files are searched for them as theme keys (the label key, the `data-theme` block). `peppermint`
 * is an ordinary word of the spelling lists, which are a chunk of their own (`largeWords-…`).
 *
 *   node scripts/removed-names.ts     check dist/client (exit code 1 when a removed name is in it)
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/** Names of the removed drawing path, the old skeletons and the old example theme. */
export const REMOVED_NAMES = /SvgTree|parseSceneSvg|packageArt|MASCOT_FROM_UNUSED|MASCOT_POSES_SAME|ART_FROM_BASE|FrameOverlay|FrameDocumentFlags|SKELETON_KEYS|peppermint/iu;
/** The removed keys where only a theme key stands, and the classes of the removed frames (`data-cc-framed` stays). */
const REMOVED_KEYS = /\btheme\.(?:animals|classroom)\b|data-theme=\\?["'`]?(?:animals|classroom)\b|\bcc-frame(?!d)/u;
/** The pictures of the removed mascots. */
const REMOVED_FILES = /^(?:findik|yildiz)[-.]/u;
const TEXT = /\.(?:js|css|html|json|webmanifest)$/u;
const SPELLING = /^largeWords-[\w-]+\.js$/u;

/** Every removed name found in the files of `dir`, as "file: name" (empty = clean). */
export function removedNamesIn(dir: string): string[] {
  const out: string[] = [];
  for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' }).toSorted()) {
    const name = basename(file);
    const shown = file.replaceAll('\\', '/');
    if (REMOVED_FILES.test(name)) out.push(`${shown}: a picture of a removed mascot`);
    if (!TEXT.test(name)) continue;
    const text = readFileSync(join(dir, file), 'utf8');
    for (const pattern of SPELLING.test(name) ? [REMOVED_KEYS] : [REMOVED_NAMES, REMOVED_KEYS]) {
      const found = pattern.exec(text);
      if (found) out.push(`${shown}: ${found[0]}`);
    }
  }
  return out;
}

if (import.meta.main) {
  const dir = join(import.meta.dirname, '..', 'dist', 'client');
  if (!existsSync(join(dir, 'index.html'))) {
    console.error('dist/client is missing: run vite build first');
    process.exit(1);
  }
  const found = removedNamesIn(dir);
  if (found.length) {
    console.error(`Removed theme names are in the built client (S58a):\n${found.map((f) => `  ${f}`).join('\n')}`);
    process.exit(1);
  }
  console.log('Removed theme names: none in dist/client');
}
