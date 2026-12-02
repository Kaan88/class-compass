/**
 * `npm run gen:character-art -- <source-folder>` (S51, D-302): makes the bundled Class Points character pictures
 * (`src/server/modules/classPoints/art/<key>.webp`) from the owner's originals.
 *
 * The source folder holds `singles/<key>.png` for every starting character and `staged/<group>-<stage>.png` for every
 * stage of a staged character (keys from `builtInArt.ts`). Each picture becomes a 512 × 512 WebP through the same
 * encoder as an uploaded character picture or avatar (`encodeSquarePicture`: the centre square, quality 85, no
 * metadata). A missing picture stops the run before anything is written; a file the catalogue does not name is
 * reported and left out. Rerunnable: it overwrites the bundled files. An optional second argument
 * writes somewhere else (the test uses it).
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ART_DIR, STAGED_CHARACTERS, STARTING_CHARACTERS, stageKey } from '../src/server/modules/classPoints/builtInArt.ts';
import { encodeSquarePicture } from '../src/server/modules/files/squarePicture.ts';

/** Every picture the catalogue needs: [file under the source folder, key]. */
export function sourcePictures(): Array<{ file: string; key: string }> {
  return [
    ...STARTING_CHARACTERS.map(({ key }) => ({ file: path.join('singles', `${key}.png`), key })),
    ...STAGED_CHARACTERS.flatMap((g) => g.stages.map((_, i) => {
      const key = stageKey(g.key, i + 1);
      return { file: path.join('staged', `${key}.png`), key };
    })),
  ];
}

export async function convertCharacterArt(source: string, out = ART_DIR): Promise<{ written: string[]; ignored: string[] }> {
  const wanted = sourcePictures();
  const missing: string[] = [];
  const inputs: Array<{ key: string; bytes: Buffer }> = [];
  for (const { file, key } of wanted) {
    try {
      inputs.push({ key, bytes: await readFile(path.join(source, file)) });
    } catch {
      missing.push(file);
    }
  }
  if (missing.length) throw new Error(`Missing pictures in ${source}: ${missing.join(', ')}`);
  const known = new Set(wanted.map((w) => path.basename(w.file)));
  const ignored: string[] = [];
  for (const dir of ['singles', 'staged']) {
    for (const name of await readdir(path.join(source, dir))) if (name.endsWith('.png') && !known.has(name)) ignored.push(path.join(dir, name));
  }
  const encoded = await Promise.all(inputs.map(async ({ key, bytes }) => ({ key, webp: await encodeSquarePicture(bytes) })));
  await mkdir(out, { recursive: true });
  for (const { key, webp } of encoded) await writeFile(path.join(out, `${key}.webp`), webp);
  return { written: encoded.map((e) => e.key), ignored };
}

if (import.meta.main) {
  const [source, out] = process.argv.slice(2);
  if (!source) {
    console.error('Usage: npm run gen:character-art -- <source-folder> [output-folder]');
    process.exit(1);
  }
  const { written, ignored } = await convertCharacterArt(path.resolve(source), out ? path.resolve(out) : ART_DIR);
  console.log(`Wrote ${written.length} pictures to ${out ?? ART_DIR}.`);
  if (ignored.length) console.log(`Not in the catalogue, left out: ${ignored.join(', ')}`);
}
