import { validateLook, type LookSettings } from '../../../../shared/themePackage/customLook.ts';
import { deriveThemePalette, MAIN_COLORS } from '../../../../shared/themePackage/customPalette.ts';
import { PACKAGE_COLOR_TOKENS, type PackageColorToken } from '../../../../shared/themePackage/tokens.ts';
import { luminance, parseHex } from '../../../../shared/themePackage/wcag.ts';
import { keptColors } from './editColor.ts';

type Scheme = 'light' | 'dark';
type Colors = LookSettings['colors'];

export function schemePageFits(colors: Pick<Colors, 'bg'>, scheme: Scheme) {
  const light = luminance(parseHex(colors.bg));
  return scheme === 'dark' ? light <= 0.5 : light >= 0.18;
}

function* combinations(tokens: readonly PackageColorToken[], size: number, start = 0): Generator<PackageColorToken[]> {
  if (!size) { yield []; return; }
  for (let i = start; i <= tokens.length - size; i++) {
    for (const rest of combinations(tokens, size - 1, i + 1)) yield [tokens[i]!, ...rest];
  }
}

const MAX_TRIALS = 64; // Exhausts every subset of the six main colours; bounds advanced-palette work.

export function findSchemeRelease(look: LookSettings, pins: readonly string[], scheme: Scheme,
  accept?: (colors: Colors, nextPins: string[], release: PackageColorToken[]) => boolean) {
  const kept = keptColors(look, pins);
  const tokens = [...new Set([...MAIN_COLORS, ...PACKAGE_COLOR_TOKENS])].filter((token) => kept[token] !== undefined);
  const mustReleasePage = kept.bg !== undefined && !schemePageFits({ bg: kept.bg }, scheme);
  const candidates = tokens.filter((token) => !mustReleasePage || token !== 'bg');
  const attempt = (release: PackageColorToken[]) => {
    const overrides = { ...kept };
    for (const token of release) delete overrides[token];
    const result = deriveThemePalette(look, {}, overrides, scheme);
    if (result.issues.length || result.adjustments.length || !schemePageFits(result.colors, scheme)) return null;
    if (!validateLook({ ...look, scheme, colors: result.colors }).pkg) return null;
    const nextPins = [...new Set(pins.flatMap((pin) => pin === 'colors'
      ? tokens.filter((token) => !release.includes(token)).map((token) => 'colors.' + token)
      : release.some((token) => pin === 'colors.' + token) ? [] : [pin]))];
    return !accept || accept(result.colors, nextPins, release) ? { release, nextPins, colors: result.colors } : null;
  };
  let trials = 0;
  for (let size = mustReleasePage ? 0 : 1; size <= candidates.length; size++) {
    for (const subset of combinations(candidates, size)) {
      if (++trials > MAX_TRIALS) return keepMost();
      const found = attempt(mustReleasePage ? ['bg', ...subset] : subset);
      if (found) return found;
    }
  }
  return null;

  /** Many kept colours: start from releasing them all and keep each one that can stay, main colours first. */
  function keepMost() {
    let best = attempt(tokens);
    for (const token of best ? candidates.slice(0, MAX_TRIALS) : [])
      best = attempt(best!.release.filter((released) => released !== token)) ?? best;
    return best;
  }
}
