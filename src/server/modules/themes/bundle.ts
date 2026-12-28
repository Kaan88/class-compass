import { BUNDLE_LIMITS, bundlePictures } from '../../../shared/themePackage/bundle.ts';
import { ON_TILE, TEXTURE_SURFACE_SHARE } from '../../../shared/themePackage/recolour.ts';
import { luminance, parseHex } from '../../../shared/themePackage/wcag.ts';
import { packageColors } from '../../../shared/themePackage/art.ts';
import { validateThemeManifest } from '../../../shared/themePackage/validate.ts';
import { PICTURE_BUDGETS } from '../../../shared/themePackage/slots.ts';
import type { ThemePackage } from '../../../shared/themePackage/schema.ts';
import { encodeThemePicture } from '../files/themePicture.ts';
import { readBundleZip } from './bundleZip.ts';

export async function inspectThemeAssets(pkg: ThemePackage, contents: ReadonlyMap<string, Buffer>, keepBuiltin = false) {
  const pictures = bundlePictures(pkg.pictures);
  const permitted = new Set(['theme.json', 'provenance.json', ...pictures.map((p) => p.file)]);
  if ([...contents.keys()].some((entry) => !permitted.has(entry))) throw new Error('Unlisted archive entry');
  let total = 0, pixels = 0, critical = 0, student = 0;
  const result = [];
  const colors = packageColors(pkg);
  for (const picture of pictures) {
    const source = contents.get(picture.file);
    if (!source) throw new Error('Missing picture file');
    const tile = picture.slot === 'texture' || picture.slot === 'pattern' ? ON_TILE[picture.slot] : null;
    const encoded = await encodeThemePicture(picture.slot, source, keepBuiltin, !keepBuiltin && tile
      ? { base: colors[tile.under], opacity: picture.slot === 'texture' ? 1 - TEXTURE_SURFACE_SHARE : pkg.patternOpacity } : undefined, pkg.scheme === 'dark' && pkg.stickerRim === 'auto');
    if (tile && encoded.grounds.length) {
      const [min, max] = encoded.grounds.map((hex) => luminance(parseHex(hex)));
      for (const [token, required] of tile.tokens) {
        const ink = luminance(parseHex(colors[token]));
        const ratio = ink < min! ? (min! + 0.05) / (ink + 0.05) : ink > max! ? (ink + 0.05) / (max! + 0.05) : 1;
        if (ratio < required) throw new Error('Picture tile contrast');
      }
      encoded.lock.checks.push('contrast');
    }
    total += encoded.bytes.length;
    pixels += encoded.lock.width * encoded.lock.height;
    if (PICTURE_BUDGETS.criticalSlots.some((s) => s === picture.slot)) critical += encoded.bytes.length;
    if (PICTURE_BUDGETS.studentHomeSlots.some((s) => s === picture.slot)) student += encoded.bytes.length;
    result.push({ ...picture, ...encoded });
  }
  if (total > PICTURE_BUDGETS.theme || pixels > BUNDLE_LIMITS.pixels || critical > PICTURE_BUDGETS.critical || student > PICTURE_BUDGETS.studentHome) throw new Error('Theme picture budget');
  return result;
}

export async function validateThemeBundle(files: ReadonlyMap<string, Buffer>, keepBuiltin = false) {
  const manifest = files.get('theme.json');
  if (!manifest) throw new Error('Missing theme.json');
  const { pkg, report } = validateThemeManifest(new TextDecoder('utf-8', { fatal: true }).decode(manifest));
  if (!pkg) return { pkg, report, assets: [] };
  if (files.has('provenance.json')) {
    const provenance: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(files.get('provenance.json')));
    if (!provenance || typeof provenance !== 'object' || Array.isArray(provenance)) throw new Error('Invalid provenance');
  }
  return { pkg, report, assets: await inspectThemeAssets(pkg, files, keepBuiltin) };
}

export const inspectBundleZip = async (zip: Buffer) => validateThemeBundle(await readBundleZip(zip));
export type InspectedAsset = Awaited<ReturnType<typeof inspectThemeAssets>>[number];
