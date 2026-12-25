/**
 * Size budget of the personal student page (S14d, D-151). Students open their page on cheap phones
 * over school or home Wi-Fi, so the entry must stay small: no new libraries in the student bundle.
 *
 * Reads the built `dist/client/student.html` and adds up the gzip size of everything the page loads
 * before it can render: the entry script, every `modulepreload` chunk and the stylesheets (lazy chunks
 * such as Help are not counted; they load only when used). Fails (exit code 1) when the total or the
 * page's own entry chunk is over budget, when a loaded file carries the AI tool metadata of the
 * shared contracts (server-only, S14i), or when a picture would load with the page (S56d). Run by `npm run build` after `vite build`.
 *
 *   node scripts/student-budget.ts            check against the budget
 *   node scripts/student-budget.ts --report   print every file and its size too
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

/**
 * Budgets in gzip bytes (D-151). Measured on 2026-11-09: 396 kB in total before S14d, 404 kB after it
 * and 417 kB with S14g's theme packages (React 64 kB, the UI primitives 52 kB, Zod 56 kB, TanStack
 * 36 kB, the whole EN+TR dictionary 98 kB, which every stage's strings make larger, the shared app
 * chunk 41 kB, the stylesheet 17 kB), and 16 kB → 19 kB for the student entry itself. The budgets
 * leave about 10 % and 35 % room. Raise a budget only with a DECISIONS entry that says why.
 * S23a (D-182, 2026-11-11): the page had reached 460.0 kB (459 997 B); the dictionary it loads now holds
 * only the strings it can show (EN+TR 119.5 kB → 22.2 kB gzip; the rest is the staff dictionary), so
 * the page is at 362.7 kB, about 97 kB under the unchanged budget.
 * S26c (D-191): shared code it never used split off and the writing screens lazy: 368.6 → 345.1 kB, entry
 * 21.3 → 10.2 kB (346.7 / 10.7 kB after the rebase on S26b and S27a–d; `tests/scripts/student-imports.test.ts` keeps it so). This counts what loads before
 * the first render; the page preloads the writing screens right after it, so a visit still transfers about
 * the same in total (366.6 kB, 374.3 kB with an imported theme's lazy chunk).
 * S47 (D-276, 2026-12-02): the student page redesign (Simple and Full layouts, Listen, the special pages)
 * measured 358.2 / 11.4 kB at its base and 368.6 / 16.3 kB after S47d, 369.2 / 16.6 kB after the two
 * review rounds (D-277, D-278), 371.3 / 16.8 kB after the rebase on S46 and 371.6 / 16.9 kB after the
 * fifth review (D-281); the budget is unchanged. The Simple
 * screens, the well-done card and Listen's reading engine are lazy, each with its own stylesheet.
 */
export const STUDENT_BUDGET = { total: 460_000, entry: 26_000 } as const;

export interface BudgetFile {
  path: string;
  gzip: number;
  entry: boolean;
}

/** The files `student.html` loads before the page can render (entry, module preloads, stylesheets). */
export function studentFiles(dir: string): BudgetFile[] {
  const html = readFileSync(join(dir, 'student.html'), 'utf8');
  const out: BudgetFile[] = [];
  const seen = new Set<string>();
  const add = (href: string, entry: boolean) => {
    if (!href.startsWith('/assets/') || seen.has(href)) return;
    seen.add(href);
    out.push({ path: href, gzip: gzipSync(readFileSync(join(dir, href)), { level: 9 }).length, entry });
  };
  for (const m of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/gu)) add(m[1]!, true);
  for (const m of html.matchAll(/<link[^>]*\srel="(?:modulepreload|stylesheet)"[^>]*\shref="([^"]+)"/gu)) add(m[1]!, false);
  return out;
}

/**
 * Server-only data that must never reach the student page (S14i): the AI tool metadata on the shared
 * contracts (`mcp: {scope, tool, description, …}`, D-160), which `scripts/stripMcp.ts` removes from
 * client builds. Returns the loaded files that still carry it.
 */
export function serverOnlyLeftovers(dir: string, files: readonly BudgetFile[]): string[] {
  return files
    .filter((f) => f.path.endsWith('.js'))
    .filter((f) => /\bmcp:\{(?:scope|tool|readOnly|description|cost):/u.test(readFileSync(join(dir, f.path), 'utf8')))
    .map((f) => `${f.path} carries AI tool metadata (mcp: {…}) from a shared contract; is scripts/stripMcp.ts in vite.config.ts?`);
}

/**
 * Theme pictures stay out of what the page loads before it renders (S56d, D-328): the registry holds only
 * their URLs, and a slot asks for its picture once it draws (`e2e/student-pictures.spec.ts` measures that).
 * Returns every picture the page would load at once: a picture preload or an `<img>` in `student.html`, a
 * picture file named in a stylesheet, or picture bytes inside a loaded script or stylesheet.
 */
export function earlyPictures(dir: string, files: readonly BudgetFile[]): string[] {
  const out: string[] = [];
  const html = readFileSync(join(dir, 'student.html'), 'utf8');
  for (const m of html.matchAll(/<img\b[^>]*>|<link\b[^>]*\bas="image"[^>]*>/gu)) out.push(`student.html loads a picture at once: ${m[0].slice(0, 120)}`);
  for (const f of files) {
    const text = readFileSync(join(dir, f.path), 'utf8');
    if (f.path.endsWith('.css')) for (const m of text.matchAll(/url\(\s*["']?([^"')]+\.(?:webp|png|jpe?g|avif))/giu)) out.push(`${f.path} names the picture ${m[1]!}`);
    if (/data:image\/(?:webp|png|jpeg|avif)[;,]/u.test(text)) out.push(`${f.path} carries picture bytes (a data: URI)`);
  }
  return out;
}

export function checkBudget(files: readonly BudgetFile[], budget: { total: number; entry: number } = STUDENT_BUDGET): string[] {
  const problems: string[] = [];
  const total = files.reduce((n, f) => n + f.gzip, 0);
  const entry = files.filter((f) => f.entry).reduce((n, f) => n + f.gzip, 0);
  if (!files.some((f) => f.entry)) problems.push('student.html loads no entry script');
  if (total > budget.total) problems.push(`student page total ${total} B gzip is over the budget of ${budget.total} B`);
  if (entry > budget.entry) problems.push(`student entry ${entry} B gzip is over the budget of ${budget.entry} B`);
  return problems;
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/gu, '/').split('/').pop()!);
if (isMain) {
  const dir = join(process.cwd(), 'dist', 'client');
  if (!existsSync(join(dir, 'student.html'))) {
    console.error('student-budget: dist/client/student.html not found; run `vite build` first');
    process.exit(1);
  }
  const files = studentFiles(dir);
  const total = files.reduce((n, f) => n + f.gzip, 0);
  const entry = files.filter((f) => f.entry).reduce((n, f) => n + f.gzip, 0);
  if (process.argv.includes('--report')) for (const f of [...files].sort((a, b) => b.gzip - a.gzip)) console.log(`${String(f.gzip).padStart(8)}  ${f.path}${f.entry ? '  (entry)' : ''}`);
  console.log(`student page: ${(total / 1000).toFixed(1)} kB gzip (budget ${STUDENT_BUDGET.total / 1000} kB), entry ${(entry / 1000).toFixed(1)} kB (budget ${STUDENT_BUDGET.entry / 1000} kB)`);
  const problems = [...checkBudget(files), ...serverOnlyLeftovers(dir, files), ...earlyPictures(dir, files)];
  for (const p of problems) console.error(`student-budget: ${p}`);
  if (problems.length) process.exit(1);
}
