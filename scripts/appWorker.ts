/**
 * Builds the service worker of the teacher and classroom app (S26b, D-190): `dist/client/app-sw.js`.
 *
 * - The worker's code is `src/client/sw/appWorker.ts` (no imports): its types are stripped with Vite's
 *   own transform and the `export` keywords dropped, so the built worker is a classic script.
 * - In front of it go `CC_BUILD_ID` (a hash of every built file name, which carry content hashes, and
 *   of the worker code: a new build is a new worker, the same build the same worker) and `CC_PRECACHE`
 *   (every script and style the main entry can load, statically or lazily; never the student page's,
 *   the scorer's or the board's own files, never source maps), the avatar layers and the theme pictures
 *   the classroom needs offline (`themePrecache`). Other pictures are cached when first asked for.
 *   `CC_THEME_PICTURES` names every theme picture of the build: what a new worker keeps of an old cache.
 * - `index.html` (only the main entry) gets `<meta name="cc-build" content="…">`, so the worker keeps
 *   only a page of its own build as the offline shell and the page knows its build.
 *
 * Only `vite build` runs it; in development no worker is registered.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformWithOxc, type Plugin } from 'vite';
import { PICTURE_BUDGETS, type PictureSlot } from '../src/shared/themePackage/slots.ts';
import { themePictureOf } from './themePictureFiles.ts';

export const WORKER_SOURCE = fileURLToPath(new URL('../src/client/sw/appWorker.ts', import.meta.url));
export const WORKER_FILE = 'app-sw.js';
const PLACEHOLDER = '__CC_BUILD_ID__';

interface ChunkLike {
  type: 'chunk';
  fileName: string;
  code?: string;
  name: string;
  isEntry: boolean;
  imports: string[];
  dynamicImports: string[];
  viteMetadata?: { importedCss?: Set<string> } | undefined;
}
interface AssetLike {
  type: 'asset';
  fileName: string;
  /** Source paths (relative to the project); several when files with the same bytes share one built file. */
  originalFileNames?: readonly string[];
  source?: string | Uint8Array;
}
type BundleLike = Record<string, ChunkLike | AssetLike>;

/** The most the built-in themes' critical pictures may weigh together in the worker's install (D-329). */
export const THEME_PRECACHE_LIMIT = 1.5 * 1024 * 1024;

/**
 * The v1 mascots (S52, D-305): all of them, since Animal friends, Colourful classroom and packages draw them until S58a.
 * Compy's five poses are among them: they are Explorer's own pictures since S57a, and packages still borrow him.
 */
const isV1Mascot = (source: string) => /(?:^|\/)src\/client\/themes\/(?:mascots\/[^/]+|explorer\/pictures\/mascot\.[a-z]+)\.webp$/u.test(source.replace(/\\/gu, '/'));

/**
 * The theme pictures installed with the worker (S56e, D-329): the v1 mascots, and of every built-in picture
 * theme the critical set (scene, pattern, corner accent, idle mascot), because a class may change theme while
 * offline. The other pictures of the theme in use are fetched by the page whenever a worker takes control
 * (`useKeepPictures`), and the ones already cached live on in the next build's cache (`themePictureList`).
 * Chosen by source path: every theme uses the same slot file names. Fails the build when the critical sets
 * outgrow the limit, so the policy is decided again instead of every classroom computer downloading more.
 */
export function themePrecache(bundle: BundleLike): string[] {
  const files: string[] = [];
  let bytes = 0;
  for (const f of Object.values(bundle)) {
    if (f.type !== 'asset') continue;
    const sources = f.originalFileNames ?? [];
    const critical = sources.some((s) => (PICTURE_BUDGETS.criticalSlots as readonly PictureSlot[]).includes(themePictureOf(s)?.slot as PictureSlot));
    if (critical) bytes += f.source?.length ?? 0;
    if (critical || sources.some(isV1Mascot)) files.push(f.fileName);
  }
  if (bytes > THEME_PRECACHE_LIMIT) throw new Error(`appWorker: the themes' critical pictures are ${Math.ceil(bytes / 1024)} KB together, over the precache limit of ${THEME_PRECACHE_LIMIT / 1024} KB (D-329)`);
  return files;
}

/**
 * Every built-in theme's slot pictures, critical or not (D-329). An activating worker copies those it finds in
 * the older caches, so an update does not take the pictures of the classes that are not on screen.
 */
export function themePictureList(bundle: BundleLike): string[] {
  return Object.values(bundle)
    .filter((f) => f.type === 'asset' && (f.originalFileNames ?? []).some((s) => themePictureOf(s) !== null))
    .map((f) => `/${f.fileName}`)
    .sort();
}

/** Built scripts and stylesheets that carry a WebP as a data URI (theme pictures and avatar layers are always files). */
export function inlinedPictures(bundle: BundleLike): string[] {
  const text = (f: ChunkLike | AssetLike) => (f.type === 'chunk' ? (f.code ?? '') : /\.(?:css|html)$/u.test(f.fileName) ? (typeof f.source === 'string' ? f.source : Buffer.from(f.source ?? []).toString('utf8')) : '');
  return Object.values(bundle).filter((f) => /data:image\/webp/iu.test(text(f))).map((f) => f.fileName);
}

const escapeRegExp = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
/**
 * Hashed built avatar layer pictures (S53, D-309): built from `src/client/avatars/layers/`, like the mascots.
 * All 253 (including the S55 backpack straps) are precached: the classroom board draws every child's avatar, a part
 * a child picks later may be any of them, and a layer missing offline would leave a hole in an avatar.
 */
const AVATAR_DIR = fileURLToPath(new URL('../src/client/avatars/layers/', import.meta.url));
const AVATAR_BASES = readdirSync(AVATAR_DIR).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -'.webp'.length));
export const AVATAR_LAYER = new RegExp('^assets/(?:' + AVATAR_BASES.map(escapeRegExp).join('|') + ')-[^/]+\\.webp$', 'u');

/** Every script and style reachable from the entry chunk named `entry` (static and lazy imports). */
export function precacheList(bundle: BundleLike, entry = 'main'): string[] {
  const chunks = new Map<string, ChunkLike>();
  for (const f of Object.values(bundle)) if (f.type === 'chunk') chunks.set(f.fileName, f);
  const start = [...chunks.values()].find((c) => c.isEntry && c.name === entry);
  if (!start) throw new Error(`appWorker: no entry chunk named ${entry}`);
  const seen = new Set<string>();
  const files = new Set<string>();
  const visit = (c: ChunkLike) => {
    if (seen.has(c.fileName)) return;
    seen.add(c.fileName);
    files.add(c.fileName);
    for (const css of c.viteMetadata?.importedCss ?? []) files.add(css);
    for (const next of [...c.imports, ...c.dynamicImports]) {
      const n = chunks.get(next);
      if (n) visit(n);
    }
  };
  visit(start);
  // S56e (D-329): the theme pictures the classroom needs offline.
  for (const f of themePrecache(bundle)) files.add(f);
  // S53 (D-309): and the avatar layer pictures.
  for (const f of Object.values(bundle)) if (f.type === 'asset' && AVATAR_LAYER.test(f.fileName)) files.add(f.fileName);
  return [...files].filter((f) => !f.endsWith('.map')).sort().map((f) => `/${f}`);
}

/** The build id: every built file name (content-hashed) and the worker code. */
export function buildIdOf(bundle: BundleLike, workerCode: string): string {
  const names = Object.keys(bundle).filter((f) => !f.endsWith('.map')).sort().join('\n');
  return createHash('sha256').update(names).update('\0').update(workerCode).digest('hex').slice(0, 16);
}

/** The worker as a classic script: types stripped, `export` dropped, build id and file lists first. */
export async function workerScript(source: string, build: string, precache: readonly string[], themePictures: readonly string[]): Promise<string> {
  const { code } = await transformWithOxc(source, 'appWorker.ts', { lang: 'ts' });
  const classic = code.replace(/^export (?=(?:async )?(?:const|function|let|class)\b)/gmu, '').replace(/^export \{[^}]*\};?\s*$/gmu, '');
  return `/* Class Compass app worker, build ${build} (S26b, D-190). Generated by scripts/appWorker.ts. */\nconst CC_BUILD_ID = ${JSON.stringify(build)};\nconst CC_PRECACHE = ${JSON.stringify(precache)};\nconst CC_THEME_PICTURES = ${JSON.stringify(themePictures)};\n${classic}`;
}

export function appWorkerPlugin(): Plugin {
  let outDir = 'dist/client';
  return {
    name: 'cc-app-worker',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
      if (!outDir.startsWith('/') && !/^[A-Za-z]:/u.test(outDir)) outDir = join(config.root, outDir);
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.filename.replace(/\\/gu, '/').endsWith('/index.html')) return html;
        return html.replace('</head>', `    <meta name="cc-build" content="${PLACEHOLDER}" />\n  </head>`);
      },
    },
    async writeBundle(_options, bundle) {
      const source = readFileSync(WORKER_SOURCE, 'utf8');
      const files = bundle as unknown as BundleLike;
      const inlined = inlinedPictures(files);
      if (inlined.length) throw new Error(`appWorker: a WebP picture is inlined as a data URI in ${inlined.join(', ')} (vite.config.ts, assetsInlineLimit; D-329)`);
      const build = buildIdOf(files, source);
      const precache = precacheList(files);
      writeFileSync(join(outDir, WORKER_FILE), await workerScript(source, build, precache, themePictureList(files)));
      const indexPath = join(outDir, 'index.html');
      const html = readFileSync(indexPath, 'utf8');
      if (!html.includes(PLACEHOLDER)) throw new Error('appWorker: index.html has no build id placeholder');
      writeFileSync(indexPath, html.replace(PLACEHOLDER, build));
    },
  };
}
