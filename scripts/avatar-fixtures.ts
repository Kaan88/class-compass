/**
 * Copies the owner's 54 approved avatar renders and their options into the repository as the fixtures of the
 * picture check (S53, D-313):
 *
 *   node scripts/avatar-fixtures.ts <folder with manifest.json and page/p00..p23.png, page/c00..c29.png>
 *
 * Output: `e2e/fixtures/avatars/<file>.webp` (the 320 px renders of the reference compositor, lossless WebP)
 * and `e2e/fixtures/avatars/specs.json` (per file, the complete manifest options that made it: the type's
 * defaults merged with the proof recipe, and a species' default third eye). `e2e/avatar-fixtures.spec.ts`
 * draws each state with the real renderer in a browser and compares.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const src = process.argv[2];
if (!src) throw new Error('usage: node scripts/avatar-fixtures.ts <folder>');
const out = join(import.meta.dirname, '..', 'e2e', 'fixtures', 'avatars');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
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
const items: Array<{ name: string; state: Record<string, unknown> }> = [
  ...(m.proofs.people as Array<Record<string, any>>).map((s, i) => ({ name: name('p', i), state: full(s) })),
  ...(m.proofs.creaturePage as Array<Record<string, any>>).map((s, i) => ({ name: name('c', i), state: full(s) })),
];
for (const it of items) await sharp(join(src, 'page', `${it.name}.png`)).webp({ lossless: true, effort: 6 }).toFile(join(out, `${it.name}.webp`));
writeFileSync(join(out, 'specs.json'), JSON.stringify(items, null, 1) + '\n');
console.log(`${items.length} fixtures`);
