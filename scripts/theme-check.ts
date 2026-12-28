/** Validate a theme folder (theme.json and assets/) or a .cctheme download. */
import { readdir, readFile, lstat } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { BUNDLE_LIMITS } from '../src/shared/themePackage/bundle.ts';
import { validateThemeBundle } from '../src/server/modules/themes/bundle.ts';
import { readBundleZip } from '../src/server/modules/themes/bundleZip.ts';

const source = process.argv[2];
if (!source) throw new Error('Usage: npm run theme:check -- <folder or .cctheme>');
const root = resolve(source);
const isZip = source.endsWith('.cctheme');
const stat = await lstat(root);
if (isZip ? !stat.isFile() || stat.size > BUNDLE_LIMITS.zip : !stat.isDirectory()) throw new Error('Invalid bundle path or size');
const contents = isZip ? await readBundleZip(await readFile(root)) : new Map<string, Buffer>();
if (!isZip) {
  let total = 0;
  for (const entry of await readdir(root, { withFileTypes: true, recursive: true })) {
    const full = join(entry.parentPath, entry.name);
    const name = relative(root, full).split(sep).join('/');
    if (entry.isDirectory() && name === 'assets') continue;
    if (!entry.isFile() || contents.size >= BUNDLE_LIMITS.entries) throw new Error('Invalid bundle entry');
    total += (await lstat(full)).size;
    if (total > BUNDLE_LIMITS.inflated) throw new Error('Bundle too large');
    contents.set(name, await readFile(full));
  }
}
const result = await validateThemeBundle(contents);
process.stdout.write(JSON.stringify(result.report, null, 2) + '\n');
process.exitCode = result.pkg ? 0 : 1;
