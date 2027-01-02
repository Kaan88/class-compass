import { z } from 'zod';
import { THEME_KEYS } from '../themes.ts';
import { MASCOT_SLOTS, PICTURE_SLOTS, SLOTS, type SlotSpec } from './slots.ts';

export const BUNDLE_LIMITS = {
  zip: 8 * 1024 * 1024,
  inflated: 12 * 1024 * 1024,
  entries: 64,
  pixels: 32_000_000,
  school: 80 * 1024 * 1024,
  retention: 30 * 86_400_000,
} as const;

export const SHA256 = /^[a-f0-9]{64}$/u;
export const pictureFile = (slot: string) => `assets/${slot}.webp`;
// Compact sprite lists can keep a drawing's original position when an earlier card is left out.
const positionedReference = (count: number) => {
  const spriteIndex = z.number().int().min(0).max(count - 1).optional();
  return z.union([FileReference.extend({ spriteIndex }), BuiltinReference.extend({ spriteIndex })]);
};
const FileReference = z.strictObject({ file: z.string().regex(/^assets\/[A-Za-z0-9.]+\.webp$/u), rimApplied: z.literal(true).optional(), autoMove: z.literal('flap').optional() });
const BuiltinReference = z.strictObject({ from: z.enum(THEME_KEYS) });
const Reference = z.union([FileReference, BuiltinReference]);
export const PictureManifest = z.strictObject(Object.fromEntries(PICTURE_SLOTS.map((slot) => {
  const { count } = SLOTS[slot] as SlotSpec;
  const ref = count ? positionedReference(count) : Reference;
  return [slot, (count ? z.array(ref).max(count) : ref).optional()];
}))).superRefine((value, ctx) => {
  for (const [slot, entry] of Object.entries(value)) {
    const spriteIndices = new Set<number>();
    const refs = (Array.isArray(entry) ? entry : [entry]) as (PictureRef | undefined)[];
    for (const [i, ref] of refs.entries()) {
      const index = ref?.spriteIndex ?? i;
      if (Array.isArray(entry) && spriteIndices.has(index)) {
        ctx.addIssue({ code: 'custom', path: [slot], message: 'Use distinct source positions for sprites' });
      }
      spriteIndices.add(index);
      if (ref && 'file' in ref && ref.autoMove && slot !== 'ambient.sprites') {
        ctx.addIssue({ code: 'custom', path: [slot], message: 'Automatic wing motion is for ambient sprites only' });
      }
      if (ref && 'file' in ref && ref.file !== pictureFile(Array.isArray(entry) ? `${slot}.${i}` : slot)) {
        ctx.addIssue({ code: 'custom', path: [slot], message: 'Use the exact file name for this slot' });
      }
    }
  }
  const poses = MASCOT_SLOTS.flatMap((slot) => value[slot] ?? []) as PictureRef[];
  // A build with no own mascot may mix omitted poses and built-in references.
  if (poses.some((pose) => 'file' in pose) && poses.length !== MASCOT_SLOTS.length) {
    ctx.addIssue({ code: 'custom', message: 'Supply all five mascot poses when providing a mascot file' });
  }
});
export type PictureManifest = z.infer<typeof PictureManifest>;
export type PictureRef = z.infer<ReturnType<typeof positionedReference>>;

export function bundlePictures(pictures: PictureManifest | undefined) {
  return PICTURE_SLOTS.flatMap((slot) => {
    const entry = pictures?.[slot];
    const refs = (Array.isArray(entry) ? entry : entry ? [entry] : []) as PictureRef[];
    return refs.flatMap((ref, index) => 'file' in ref ? [{
      slot,
      id: Array.isArray(entry) ? `${slot}.${index}` : slot,
      file: ref.file,
      ref,
    }] : []);
  });
}
