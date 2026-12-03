/**
 * Copies the owner's 54 approved avatar renders and five S55 backpack renders with their options into the
 * repository as fixtures of the picture check (D-313, D-317).
 *
 *   node scripts/avatar-fixtures.ts <copy of the patched art folder> --backpack-specs
 *   node scripts/avatar-fixtures.ts <copy of the patched art folder>
 *
 * The first command prints the backpack recipes as JSON. In the copy, render the original page with
 * `python -B compose.py`. Save each backpack `state` to a JSON file and run `python -B compose.py
 * --spec <relative JSON path> --output page/<name>.png --size 320` from the same directory.
 *
 * Output: `e2e/fixtures/avatars/<file>.webp` (the 320 px renders of the reference compositor, lossless WebP)
 * and `e2e/fixtures/avatars/specs.json` (per file, the complete manifest options that made it: the type's
 * defaults merged with the proof recipe, and a species' default third eye). `e2e/avatar-fixtures.spec.ts`
 * draws each state with the real renderer in a browser and compares.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const src = process.argv[2];
if (!src) throw new Error('usage: node scripts/avatar-fixtures.ts <folder> [--backpack-specs]');
const out = join(import.meta.dirname, '..', 'e2e', 'fixtures', 'avatars');
const m = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8')) as Record<string, any>;
const full = (spec: Record<string, any>) => {
  const d = { ...m.defaults[spec.type], ...spec };
  if (d.type === 'creature' && d.thirdEye === undefined) {
    const third = m.species[d.species].thirdEye;
    d.thirdEye = Boolean(third && third.default);
  }
  return d;
};
const name = (prefix: string, i: number) => `${prefix}${String(i).padStart(2, '0')}`;
const creatures = m.proofs.creaturePage as Array<Record<string, any>>;
const backpacks = [
  { species: 'cat', hat: 'cap', accessory: 'backpack' },
  { species: 'boxy', hat: 'none', accessory: 'backpack' },
  { species: 'fish', hat: 'none', accessory: ['backpack', 'headphones'] },
  { species: 'phoenix', hat: 'none', accessory: 'backpack' },
  { species: 'pilot', hat: 'none', accessory: ['backpack', 'headphones'] },
].map((fit) => {
  const recipe = creatures.find((spec) => spec.species === fit.species);
  if (!recipe) throw new Error(`missing creature recipe: ${fit.species}`);
  return { name: `backpack-${fit.species}`, state: full({ ...recipe, ...fit }) };
});
if (process.argv.includes('--backpack-specs')) {
  console.log(JSON.stringify(backpacks, null, 1));
  process.exit(0);
}
const items: Array<{ name: string; state: Record<string, unknown> }> = [
  ...(m.proofs.people as Array<Record<string, any>>).map((s, i) => ({ name: name('p', i), state: full(s) })),
  ...creatures.map((s, i) => ({ name: name('c', i), state: full(s) })),
  ...backpacks,
];
mkdirSync(out, { recursive: true });
for (const it of items) await sharp(join(src, 'page', `${it.name}.png`)).webp({ lossless: true, effort: 6 }).toFile(join(out, `${it.name}.webp`));
writeFileSync(join(out, 'specs.json'), JSON.stringify(items, null, 1) + '\n');
console.log(`${items.length} fixtures`);
