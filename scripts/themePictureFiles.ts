/**
 * File names of the built-in themes' slot pictures (S56e, D-329): `src/client/themes/<key>/pictures/<slot>.webp`,
 * and `<slot>.<n>.webp` (counted from 0) for the sprite slots. Every theme uses the same names, so a built
 * file (`assets/<slot>-<hash>.webp`) does not say whose it is: the build looks at the source path.
 *
 * No image library here: the art pipeline (`scripts/theme-pictures.ts`), the Vite config and the service
 * worker's build (`scripts/appWorker.ts`) all read it.
 */
import { isPictureSlot, SLOTS, SPRITE_SLOTS, type PictureSlot, type SlotSpec } from '../src/shared/themePackage/slots.ts';

export interface SlotFile {
  slot: PictureSlot;
  /** Position in a sprite list; undefined for a slot that holds one picture. */
  index?: number;
}

const isSprite = (slot: PictureSlot) => (SPRITE_SLOTS as readonly string[]).includes(slot);

export const slotFileName = ({ slot, index }: SlotFile): string => (index === undefined ? `${slot}.webp` : `${slot}.${index}.webp`);

/** The slot a file name stands for, or null when it is not a name the pipeline writes. */
export function slotOfFile(name: string): SlotFile | null {
  const m = /^(.+?)(?:\.(0|[1-9]\d*))?\.webp$/u.exec(name);
  if (!m || !isPictureSlot(m[1]!)) return null;
  const slot = m[1];
  if (isSprite(slot) !== (m[2] !== undefined)) return null;
  if (m[2] === undefined) return { slot };
  const index = Number(m[2]);
  return index < ((SLOTS[slot] as SlotSpec).count ?? 0) ? { slot, index } : null;
}

/** The theme and slot of a source path (`…/src/client/themes/<key>/pictures/<slot>.webp`), or null. */
export function themePictureOf(source: string): (SlotFile & { theme: string }) | null {
  const m = /(?:^|\/)src\/client\/themes\/([^/]+)\/pictures\/([^/]+)$/u.exec(source.replace(/\\/gu, '/').replace(/[?#].*$/u, ''));
  const file = m && slotOfFile(m[2]!);
  return file ? { theme: m[1]!, ...file } : null;
}

/** Any WebP of the theme folders (slot pictures, the S52 mascots, flags): always a file, never base64 in a script or stylesheet. */
export const isThemeWebp = (source: string): boolean => /(?:^|\/)src\/client\/themes\/.+\.webp(?:[?#]|$)/u.test(source.replace(/\\/gu, '/'));
