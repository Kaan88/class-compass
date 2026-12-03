/**
 * Converts the avatar layer art (S53, D-309) into what the client ships.
 *
 *   node scripts/avatar-layers.ts <folder with manifest.json and the 1024 x 1024 layer PNGs>
 *   node scripts/avatar-layers.ts <folder> --check      (reads and converts every layer in memory to prove the folder converts; compares nothing with the files in the repository and writes nothing)
 *
 * Input: the owner's "elementary" avatar set (a flat folder of transparent 1024 x 1024 PNG layers that
 * all line up on one template, and `manifest.json`, the specification: draw order, tint rules, anchors).
 * Output:
 *   src/client/avatars/layers/<name>.webp   every layer scaled to 512 x 512 (the largest place an avatar
 *                                           is drawn is the creator preview at 160 CSS px; 512 stays sharp at
 *                                           3x) and cropped to its visible box, lossless, so the flat tint colours
 *                                           and the 7 px outlines stay exact and the grey shading multiplies cleanly
 *   src/client/avatars/layers.json          the compact manifest the renderer follows (`compose.ts`): the same
 *                                           rules and numbers as the owner's manifest, without descriptions,
 *                                           proofs and the files of other apps; tiles are placed by `x`, `y` (1024 units)
 * The PNG sources are not kept in the repository (docs/ASSETS.md says where they came from).
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const src = process.argv[2];
const check = process.argv.includes('--check');
if (!src) throw new Error('usage: node scripts/avatar-layers.ts <folder> [--check]');
const root = join(import.meta.dirname, '..', 'src', 'client', 'avatars');
const outDir = join(root, 'layers');

interface SourceLayer {
  file: string;
  part: string;
  key: string;
  zIndex: number;
  orderWithinZ: number;
  tint: string;
  opacity: number;
  when: Record<string, unknown[]>;
  placement: string;
  box: [number, number, number, number];
}
const manifest = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8')) as Record<string, any>;
const layers = (manifest.layers as SourceLayer[]).slice().sort((a, b) => a.zIndex - b.zIndex || a.orderWithinZ - b.orderWithinZ);
if (manifest.canvas.size[0] !== 1024 || manifest.canvas.size[1] !== 1024) throw new Error('the layers must be 1024 x 1024');

// Several draw records can share one bitmap (the backpack's person, front and rear placements).
const bitmaps = new Map<string, SourceLayer>();
const sourceFiles = new Set(readdirSync(src));
for (const layer of layers) {
  if (!sourceFiles.has(layer.file)) throw new Error(`missing layer file: ${layer.file}`);
  const bitmap = bitmaps.get(layer.file);
  if (bitmap && layer.box.some((n, i) => n !== bitmap.box[i])) throw new Error(`inconsistent crop for ${layer.file}`);
  bitmaps.set(layer.file, layer);
}

const compact = {
  version: 1,
  canvas: 1024,
  crop: manifest.canvas.crop as { center: [number, number]; radius: number },
  template: (() => {
    const t = manifest.personTemplate;
    return {
      eyeCenters: t.eye_centers,
      mouthCenter: t.mouth_center,
      thirdEyeCenter: t.third_eye_center,
      hatAnchor: t.hat_anchor,
      accessoryAnchors: t.accessory_anchors,
      bodyScaleX: t.body_scale_x,
      petOffset: t.pet_offset,
    };
  })(),
  palette: (() => {
    const p = manifest.palette;
    return {
      app: p.app,
      skin: p.skin,
      hair: p.hair,
      hairRenderOverrides: p.hairRenderOverrides,
      iris: p.iris,
      irisLift: p.irisLift,
      feature: p.feature,
      lip: p.lip,
      featureLipStops: p.featureLipStops,
      creatureFeatures: p.creatureFeatures,
      mane: p.mane,
      beak: p.beak,
      hatFallback: p.hatFallback,
      veil: p.veil,
    };
  })(),
  species: Object.fromEntries(
    Object.entries(manifest.species as Record<string, any>).map(([k, s]) => [
      k,
      {
        eyeCenter: s.eyeCenter,
        eyeSpacing: s.eyeSpacing,
        eyeScale: s.eyeScale,
        thirdEye: s.thirdEye,
        mouthFamily: s.mouthFamily,
        mouthCenter: s.mouthCenter,
        mouthScale: s.mouthScale,
        hat: s.hat,
        anchors: s.anchors,
      },
    ]),
  ),
  mouthMap: manifest.mouthMap,
  rotationByAccessory: manifest.rules.rotationByAccessory,
  eyeColors: manifest.options.eyeColor,
  layers: layers.map((l) => ({
    f: l.file.replace(/\.png$/u, ''), part: l.part, key: l.key, z: l.zIndex, o: l.orderWithinZ,
    tint: l.tint, opacity: l.opacity, when: l.when, place: l.placement,
    x: Math.floor(l.box[0] / 2) * 2, y: Math.floor(l.box[1] / 2) * 2,
  })),
};

let total = 0;
if (!check) {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
}
for (const l of bitmaps.values()) {
  const [left, top, right, bottom] = l.box;
  // Crop in 512-space on whole pixels that cover the 1024-space box.
  const x0 = Math.floor(left / 2);
  const y0 = Math.floor(top / 2);
  const x1 = Math.ceil(right / 2);
  const y1 = Math.ceil(bottom / 2);
  const buf = await sharp(join(src, l.file))
    .ensureAlpha()
    .resize(512, 512, { kernel: 'lanczos3' })
    .extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 })
    .webp({ lossless: true, effort: 6 })
    .toBuffer();
  total += buf.length;
  if (!check) writeFileSync(join(outDir, l.file.replace(/\.png$/u, '.webp')), buf);
}
if (!check) writeFileSync(join(root, 'layers.json'), JSON.stringify(compact) + '\n');
console.log(`${bitmaps.size} layer files, ${layers.length} draw records, ${(total / 1024).toFixed(0)} KB as WebP${check ? ' (check only: converted in memory, nothing compared, nothing written)' : ''}`);
