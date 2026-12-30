/** Validate a theme folder (theme.json and assets/) or a .cctheme download. */
import { readdir, readFile, lstat } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { BUNDLE_LIMITS } from '../src/shared/themePackage/bundle.ts';
import { inspectBundleZip, validateThemeBundle } from '../src/server/modules/themes/bundle.ts';
import { BundleFault, bundleFailure } from '../src/server/modules/themes/bundleReport.ts';

const source = process.argv[2];
if (!source) throw new Error('Usage: npm run theme:check -- <folder or .cctheme>');
const root = resolve(source);
const isZip = source.endsWith('.cctheme');
const report = await (async () => {
  try {
    const stat = await lstat(root);
    if (isZip) {
      if (!stat.isFile()) throw new BundleFault('entryType');
      if (stat.size > BUNDLE_LIMITS.zip) throw new BundleFault('compressedSize');
      return (await inspectBundleZip(await readFile(root))).report;
    }
    if (!stat.isDirectory()) throw new BundleFault('entryType');
    const contents = new Map<string, Buffer>();
    let total = 0;
    for (const entry of await readdir(root, { withFileTypes: true, recursive: true })) {
      const full = join(entry.parentPath, entry.name);
      const name = relative(root, full).split(sep).join('/');
      if (entry.isDirectory() && name === 'assets') continue;
      if (!entry.isFile()) throw new BundleFault('entryType');
      if (contents.size >= BUNDLE_LIMITS.entries) throw new BundleFault('entryCount');
      total += (await lstat(full)).size;
      if (total > BUNDLE_LIMITS.inflated) throw new BundleFault('inflatedSize');
      contents.set(name, await readFile(full));
    }
    return (await validateThemeBundle(contents)).report;
  } catch (error) {
    return bundleFailure(error);
  }
})();
process.stdout.write(JSON.stringify(report, null, 2) + '\n');
process.exitCode = report.ok ? 0 : 1;
