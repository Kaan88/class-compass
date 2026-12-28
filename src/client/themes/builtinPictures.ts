import { PICTURE_SLOTS, type ThemePictures } from '../../shared/themePackage/slots.ts';

/** Resolve committed manifest file references through Vite; never use author-provided URLs. */
export function builtinPictures(manifest: { pictures: object }, urls: Record<string, string>): ThemePictures {
  const pictures: ThemePictures = {};
  const refs = manifest.pictures as Record<string, { file: string } | Array<{ file: string }>>;
  const get = (ref: { file: string }) => {
    const url = urls[`./pictures/${ref.file.slice('assets/'.length)}`];
    if (!url) throw new Error(`Missing built-in picture: ${ref.file}`);
    return url;
  };
  for (const slot of PICTURE_SLOTS) {
    const ref = refs[slot];
    if (!ref) continue;
    if (slot === 'ambient.sprites' || slot === 'celebration.sprites') {
      if (Array.isArray(ref)) pictures[slot] = ref.map(get);
    } else if (!Array.isArray(ref)) pictures[slot] = get(ref);
  }
  return pictures;
}
