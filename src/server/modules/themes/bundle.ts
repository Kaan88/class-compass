import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { THEME_KEYS } from '../../../shared/themes.ts';
import { BUNDLE_LIMITS, bundlePictures } from '../../../shared/themePackage/bundle.ts';
import { ON_TILE, TEXTURE_SURFACE_SHARE } from '../../../shared/themePackage/recolour.ts';
import { luminance, parseHex } from '../../../shared/themePackage/wcag.ts';
import { packageColors } from '../../../shared/themePackage/art.ts';
import { validateThemeManifest, type ThemeIssue, type ThemeReport } from '../../../shared/themePackage/validate.ts';
import { PICTURE_BUDGETS, PICTURE_SLOTS } from '../../../shared/themePackage/slots.ts';
import { ThemePackage } from '../../../shared/themePackage/schema.ts';
import { encodeThemePicture, hashThemeAsset, ThemePictureFault } from '../files/themePicture.ts';
import { readBundleZip } from './bundleZip.ts';
import { BundleFault, bundleFailure } from './bundleReport.ts';

let builtinHashes: Promise<ReadonlySet<string>> | undefined;
/** Use the shipped art itself, also the source of the example bundles. Cache only the hashes. */
async function loadBuiltinHashes(): Promise<ReadonlySet<string>> {
  const hashes = new Set<string>();
  for (const key of THEME_KEYS) {
    const dir = join(import.meta.dirname, '../../../client/themes', key, 'pictures');
    for (const file of await readdir(dir, { withFileTypes: true })) {
      if (file.isFile() && file.name.endsWith('.webp')) hashes.add(hashThemeAsset(await readFile(join(dir, file.name))));
    }
  }
  return hashes;
}

type IsStoredHash = (sha256: string) => boolean;

async function inspectThemeAssets(pkg: ThemePackage, contents: ReadonlyMap<string, Buffer>, isStoredHash?: IsStoredHash) {
  const pictures = bundlePictures(pkg.pictures);
  const permitted = new Set(['theme.json', 'provenance.json', ...pictures.map((p) => p.file)]);
  if ([...contents.keys()].some((entry) => !permitted.has(entry))) throw new BundleFault('unlisted');
  let total = 0, pixels = 0, critical = 0, student = 0;
  const result = [];
  const colors = packageColors(pkg);
  const shipped = pictures.length ? await (builtinHashes ??= loadBuiltinHashes()) : undefined;
  for (const picture of pictures) {
    const source = contents.get(picture.file);
    const path = `pictures.${picture.id}`;
    if (!source) throw new BundleFault('missingPicture', path);
    const tile = picture.slot === 'texture' || picture.slot === 'pattern' ? ON_TILE[picture.slot] : null;
    const ground = tile
      ? { base: colors[tile.under], opacity: picture.slot === 'texture' ? 1 - TEXTURE_SURFACE_SHARE : pkg.patternOpacity } : undefined;
    const rim = pkg.scheme === 'dark' && pkg.stickerRim === 'auto' && !picture.ref.rimApplied;
    const sha256 = hashThemeAsset(source);
    const known = shipped?.has(sha256) || isStoredHash?.(sha256) || false;
    const encoded = await encodeThemePicture(picture.slot, source, known, ground, rim).catch((error: unknown) => {
      throw new BundleFault(error instanceof ThemePictureFault ? error.reason : 'pictureDecode', path);
    });
    if (encoded.appliedRim) picture.ref.rimApplied = true;
    if (tile && encoded.grounds.length) {
      const [min, max] = encoded.grounds.map((hex) => luminance(parseHex(hex)));
      for (const [token, required] of tile.tokens) {
        const ink = luminance(parseHex(colors[token]));
        const ratio = ink < min! ? (min! + 0.05) / (ink + 0.05) : ink > max! ? (ink + 0.05) / (max! + 0.05) : 1;
        if (ratio < required) throw new BundleFault('pictureContrast', path);
      }
      encoded.lock.checks.push('contrast');
    }
    total += encoded.bytes.length;
    pixels += encoded.lock.width * encoded.lock.height;
    if (PICTURE_BUDGETS.criticalSlots.some((s) => s === picture.slot)) critical += encoded.bytes.length;
    if (PICTURE_BUDGETS.studentHomeSlots.some((s) => s === picture.slot)) student += encoded.bytes.length;
    result.push({ ...picture, ...encoded });
  }
  if (total > PICTURE_BUDGETS.theme || pixels > BUNDLE_LIMITS.pixels || critical > PICTURE_BUDGETS.critical || student > PICTURE_BUDGETS.studentHome) throw new BundleFault('pictureBudget', 'pictures');
  return result;
}

const decode = (file: Buffer) => new TextDecoder('utf-8', { fatal: true }).decode(file);

/** The recolour checker can quote fields; a bundle report must not echo untrusted input. */
function safeManifestIssue(issue: ThemeIssue): ThemeIssue {
  if (issue.code === 'NOT_JSON') return { code: issue.code, path: 'theme.json', message: 'theme.json is not valid JSON.' };
  if (issue.code === 'BASE_REMOVED') return { ...issue, message: 'Choose a built-in base theme.', params: { keys: issue.params?.keys ?? '' } };
  if (issue.code !== 'SCHEMA') return issue;
  const first = issue.path.split('.')[0] ?? '';
  const slotPath = PICTURE_SLOTS.map((slot) => `pictures.${slot}`).find((prefix) => issue.path === prefix || issue.path.startsWith(`${prefix}.`));
  const path = slotPath ?? (Object.hasOwn(ThemePackage.shape, first) ? first : 'theme.json');
  return { code: 'SCHEMA', path, message: `Invalid value or field in ${path}.` };
}

export async function validateThemeBundle(files: ReadonlyMap<string, Buffer>, isStoredHash?: IsStoredHash) {
  let report: ThemeReport | undefined;
  try {
    const manifest = files.get('theme.json');
    if (!manifest) throw new BundleFault('missingManifest', 'theme.json');
    let source: string;
    try { source = decode(manifest); } catch { throw new BundleFault('manifestEncoding', 'theme.json'); }
    const checked = validateThemeManifest(source);
    report = checked.report;
    const { pkg } = checked;
    if (!pkg) return { pkg, report: { ...report, key: null, errors: report.errors.map(safeManifestIssue) }, assets: [] };
    const provenance = files.get('provenance.json');
    if (provenance) {
      let value: unknown;
      try { value = JSON.parse(decode(provenance)); } catch { /* Invalid below. */ }
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BundleFault('provenance', 'provenance.json');
    }
    return { pkg, report, assets: await inspectThemeAssets(pkg, files, isStoredHash) };
  } catch (error) {
    return { pkg: null, report: bundleFailure(error, report), assets: [] };
  }
}

export async function inspectBundleZip(zip: Buffer, isStoredHash?: IsStoredHash) {
  try {
    return await validateThemeBundle(await readBundleZip(zip), isStoredHash);
  } catch (error) {
    return { pkg: null, report: bundleFailure(error), assets: [] };
  }
}
export type InspectedAsset = Awaited<ReturnType<typeof inspectThemeAssets>>[number] & { origin?: 'builtin' | 'generated' | 'uploaded' };
