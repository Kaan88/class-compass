import type { BuildTexts } from '../../../../shared/contracts/themeBuilds.ts';
import type { BuiltinThemeKey } from '../../../../shared/themes.ts';
import { ThemePackage } from '../../../../shared/themePackage/schema.ts';
import { readExample } from '../../mcp/resources.ts';

export const defaultPictureTexts: BuildTexts = { mascot: 'a friendly character', scene: 'a simple setting', style: 'clear shapes and soft colours' };

/** App-authored picture directions, not teacher text or assets sent to the provider. */
const pictureDirections: Partial<Record<BuiltinThemeKey, BuildTexts>> = {
  explorer: { mascot: 'Compy, a round brass compass explorer with a friendly face', scene: 'an explorer map with forest trails and rolling hills', style: 'warm parchment, moss green and brass, with soft storybook shading' },
  deepsea: { mascot: 'Deniz, a friendly sea turtle with a green shell', scene: 'a sunny underwater reef with bubbles, shells and coral', style: 'softly painted underwater storybook art in aqua and teal with warm coral accents' },
  football: { mascot: 'Bramble, a cheerful brown hedgehog goalkeeper', scene: 'a daisy-dotted football pitch with goalposts and soft grassy hills', style: 'playful storybook cutouts, fresh grass greens and warm sunshine' },
  arena: { mascot: 'Tavi, an energetic court runner with long leaf-shaped ears', scene: 'a bright play court with soft curved rails', style: 'friendly rounded shapes, smooth surfaces and bright arcade colours' },
  popstage: { mascot: 'Luma, a rabbit singer with a stage microphone', scene: 'a concert stage with velvet curtains and warm spotlights', style: 'rounded concert stickers, rich purple and pink and soft golden stage light' },
  'strawberry-milk': { mascot: 'Pamuk, a little cream bunny wearing a pink bow', scene: 'mint-green hills and strawberry-milk pink skies dotted with strawberries', style: 'soft pastel storybook art with rounded shapes, strawberry pink and mint' },
};

export const builtinPictureTexts = (key: BuiltinThemeKey) => pictureDirections[key] ?? defaultPictureTexts;

const copyStem = (source: BuiltinThemeKey) => `${source}-copy`;
export function builtinCopyPackage(source: BuiltinThemeKey, key: string) {
  const example = ThemePackage.parse(readExample(source));
  const suffix = key === copyStem(source) ? '' : ` ${key.slice(copyStem(source).length + 1)}`;
  return { ...example, key, name: { en: example.name.en + suffix, tr: example.name.tr + suffix },
    shape: { ...example.shape, borrowCorners: true as const } };
}

/** Before the source and starting look were stored on revisions, these free copies had no picture manifest. */
export function isLegacyBuiltinCopy(pkg: ThemePackage) {
  return !pkg.pictures && pkg.shape.borrowCorners && new RegExp(`^${copyStem(pkg.base)}(?:-[2-9]|-[1-9][0-9]{1,3})?$`, 'u').test(pkg.key);
}
