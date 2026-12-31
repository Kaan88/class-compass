import { packageColors } from '../../../../shared/themePackage/art.ts';
import { overlaps, type LookSettings } from '../../../../shared/themePackage/customLook.ts';
import { checkPalettePins, fitPalettePins, type ColorOverrides, type PaletteIssue } from '../../../../shared/themePackage/customPalette.ts';
import { PACKAGE_COLOR_TOKENS, type PackageColorToken } from '../../../../shared/themePackage/tokens.ts';

type Palette = Pick<LookSettings, 'colors' | 'avatar' | 'scheme'>;
type PaletteWitness = NonNullable<ReturnType<typeof fitPalettePins>>;
type Alternative = { replacement: Record<string, string>; witness: PaletteWitness };
type ColorEdit = { witness: PaletteWitness | null; issues: PaletteIssue[]; alternatives: Alternative[] };

export function keptColors(source: Palette, pins: readonly string[]): ColorOverrides {
  const known = packageColors(source);
  return Object.fromEntries(PACKAGE_COLOR_TOKENS.filter((token) => pins.some((pin) => overlaps(pin, 'colors.' + token)))
    .map((token) => [token, known[token]]));
}

function colorEditInput(source: Palette, paths: readonly string[], token: PackageColorToken, value: string) {
  const pins = { ...keptColors(source, paths), [token]: value };
  // When the panels shared a colour, keep that visual connection unless the person chose
  // one independently. An omitted scrim already follows the surface in packageColors.
  let seed = source;
  if (token === 'surface' && value.toLowerCase() !== source.colors.surface.toLowerCase()) {
    const followers = (['surface-2', 'scene-scrim'] as const).filter((other) =>
      pins[other] === undefined && source.colors[other]?.toLowerCase() === source.colors.surface.toLowerCase());
    const colors = { ...source.colors, ...Object.fromEntries(followers.map((other) => [other, value])) };
    seed = { ...source, colors };
  }
  return { seed, pins, unchanged: packageColors(source)[token].toLowerCase() === value.toLowerCase() };
}

/** Preview and commit use the same fit, independently for each sample of a drag. Only a
 * commit searches for replacement choices; do not make the picker wait for those searches. */
export function editColor(source: Palette, paths: readonly string[], token: PackageColorToken, value: string, preview = false): ColorEdit {
  const { seed, pins, unchanged } = colorEditInput(source, paths, token, value);
  const witness = unchanged ? { colors: source.colors, avatar: source.avatar } : fitPalettePins(seed, pins);
  if (witness || preview) return { witness, issues: [], alternatives: [] };

  const checked = checkPalettePins(seed, pins, true);
  if (checked.witness) return { witness: fitPalettePins(seed, pins, checked.witness) ?? checked.witness, issues: [], alternatives: [] };
  const alternatives = checked.alternatives.flatMap(({ replacement, avatarAdjustment }) => {
    // Reapply the same panel-colour relationship if the alternative changes the card colour.
    const { seed: alternate } = colorEditInput({ ...source, avatar: avatarAdjustment?.nearest ?? seed.avatar }, paths, token, replacement[token] ?? value);
    const trial = { ...pins, ...replacement };
    const candidate = fitPalettePins(alternate, trial) ?? checkPalettePins(alternate, trial, true).witness;
    if (!candidate) return [];
    return [{ replacement: Object.fromEntries(Object.entries(replacement).flatMap(([key, color]) =>
      typeof color === 'string' && (key === token || color !== pins[key as PackageColorToken]) ? [[key, color] as const] : [])),
    witness: candidate }];
  });
  return { witness: null, issues: checked.issues, alternatives };
}
