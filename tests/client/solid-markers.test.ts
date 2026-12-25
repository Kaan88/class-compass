/**
 * Solid markers in the source (S56a review, D-320; THM-7): a card (`cc-card`) on the student page, in
 * Start or End lesson or in the evidence form carries `data-cc-solid` in its own opening tag, so a card
 * added later cannot be free space to the placement engine (S56c). `NavLink` and `Button` mark
 * themselves. Every react-aria `Dialog` (the surface of every `Modal` and of the top bar's popover)
 * carries it too, so a dialog's body is solid, not only its title. The rendered screens are checked by
 * `e2e/solid-markers.spec.ts` (every visible text and control inside a solid box); this test also covers
 * the states and dialogs that spec does not reach (read-only, refused pictures, offline, a waiting start,
 * the step celebration). Source scan only; no data.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SOLID_ATTRIBUTE, SOLID_SELECTOR } from '../../src/client/themes/solid.ts';

const ROOT = join(import.meta.dirname, '..', '..');
/** Components that put the marker on their own root. */
const SELF_MARKING = new Set(['NavLink', 'Button', 'BigButton']);

/** The opening tag that starts at `lt` (a `<`), across lines, braces and strings; null when it is no tag (a generic, a comparison). */
function openingTag(src: string, lt: number): string | null {
  let depth = 0;
  let quote: string | null = null;
  for (let i = lt + 1; i < Math.min(src.length, lt + 3000); i++) {
    const c = src[i]!;
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return src.slice(lt, i + 1);
  }
  return null;
}

/** Every opening tag whose class list holds `cc-card`, with its component name. */
function cardTags(src: string): Array<{ name: string; tag: string }> {
  const out: Array<{ name: string; tag: string }> = [];
  for (const m of src.matchAll(/<([A-Za-z][\w.]*)\b/gu)) {
    const tag = openingTag(src, m.index);
    if (tag && /className=(?:"[^"]*\bcc-card\b|\{[^}]*\bcc-card\b)/u.test(tag)) out.push({ name: m[1]!, tag });
  }
  return out;
}

/** The cards without a marker (a self-marking component counts as marked). */
function unmarkedCards(src: string): string[] {
  return cardTags(src)
    .filter((c) => !SELF_MARKING.has(c.name) && !c.tag.includes(SOLID_ATTRIBUTE))
    .map((c) => c.tag.replace(/\s+/gu, ' ').slice(0, 120));
}

const files = (dir: string) =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => join(dir, f));

describe('solid markers on cards (S56a review, D-320)', () => {
  it('the selector is the attribute', () => {
    expect(SOLID_SELECTOR).toBe(`[${SOLID_ATTRIBUTE}]`);
  });

  it('the scanner finds an unmarked card across lines and ignores marked ones', () => {
    expect(unmarkedCards('<section\n  className="cc-card cc-stack"\n  onClick={() => a > b}\n>x</section>')).toHaveLength(1);
    expect(unmarkedCards('<p className="cc-card" data-cc-solid="">x</p>')).toEqual([]);
    expect(unmarkedCards('<NavLink className={`cc-card x`}>x</NavLink>')).toEqual([]);
    expect(unmarkedCards('<div className={steps ? \'cc-card a\' : \'cc-card\'}>x</div>')).toHaveLength(1);
  });

  it('every card of the student page, Start and End lesson and the evidence form is marked', () => {
    const scanned = [...files('src/client/student'), 'src/client/modules/lessons/StartLesson.tsx', 'src/client/modules/lessons/EndLesson.tsx', 'src/client/modules/goals/EvidenceAdder.tsx', 'src/client/avatars/AvatarCreator.tsx', 'src/client/ui/Feedback.tsx'];
    expect(scanned.filter((f) => /[\\/]simple[\\/]/u.test(f)).length).toBeGreaterThanOrEqual(4);
    // The scan sees the cards (a parsing slip would find none and pass).
    expect(scanned.reduce((n, f) => n + cardTags(readFileSync(join(ROOT, f), 'utf8')).length, 0)).toBeGreaterThanOrEqual(50);
    const problems = scanned.flatMap((f) => unmarkedCards(readFileSync(join(ROOT, f), 'utf8')).map((t) => `${f}: ${t}`));
    expect(problems).toEqual([]);
  });

  it('every dialog and popover surface is marked, so the body of every classroom dialog is solid', () => {
    // The react-aria Dialog is the surface of every Modal (student card, timer keypad, step celebration,
    // topics, dock panels) and of the top bar's Display popover; its title alone would leave the body free.
    const surfaces = files('src/client').flatMap((f) => {
      const src = readFileSync(join(ROOT, f), 'utf8');
      if (!/import \{[^}]*\bDialog\b[^}]*\} from 'react-aria-components'/u.test(src)) return [];
      return [...src.matchAll(/<Dialog(?=[\s>])/gu)].map((m) => ({ f, tag: openingTag(src, m.index)! }));
    });
    expect(surfaces.map((x) => x.f).some((f) => f.endsWith('Dialog.tsx'))).toBe(true);
    expect(surfaces.map((x) => x.f).some((f) => f.endsWith('ClassroomTopBar.tsx'))).toBe(true);
    expect(surfaces.filter((x) => !x.tag.includes(SOLID_ATTRIBUTE)).map((x) => `${x.f}: ${x.tag.replace(/\s+/gu, ' ')}`)).toEqual([]);
  });

  it('the board layout editor marks its toolbar, every frame bar and the dock list', () => {
    // The editor's pieces sit outside the box bodies (Board.tsx renders the frame and the dock beside
    // the body, and the dock row's body is unmarked), so each piece with text or controls marks itself.
    const src = readFileSync(join(ROOT, 'src/client/modules/lessons/board/LayoutEditor.tsx'), 'utf8');
    const roots = ['cc-layout-toolbar', 'cc-layout-frame__bar', 'cc-layout-dock'].map((cls) => {
      const m = new RegExp(`<div className="${cls}"`, 'u').exec(src);
      return { cls, tag: m ? openingTag(src, m.index) : null };
    });
    expect(roots.filter((r) => !r.tag?.includes(SOLID_ATTRIBUTE)).map((r) => r.cls)).toEqual([]);
  });
});
