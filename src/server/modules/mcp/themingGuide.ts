/**
 * The slice contract of docs/THEMING.md (S58b, D-340): the Assistant chat has no MCP resources, so it reads the
 * guide one part at a time (`read_theming_guide`). A part runs from its first heading up to the heading after it.
 * This is the only place that names these headings; `tests/docs/theming.test.ts` checks that each one stands in the
 * guide exactly once, in this order, and that every part fits one tool result.
 */
export const THEMING_HEADINGS = {
  levels: '## Decoration levels',
  frames: '## Frames',
  palette: '## Palette and contrast',
  packages: '## Recolour packages',
  sound: '## Sound',
  pictures: '## Making a theme with pictures',
  celebrations: '## Celebrations',
} as const;

const H = THEMING_HEADINGS;
export const THEMING_PARTS = {
  slots: [H.levels, H.frames],
  engine: [H.frames, H.palette],
  palette: [H.palette, H.packages],
  packages: [H.packages, H.sound],
  sound: [H.sound, H.pictures],
  pictures: [H.pictures, H.celebrations],
} as const;
export type ThemingPart = keyof typeof THEMING_PARTS;
export const THEMING_PART_NAMES = Object.keys(THEMING_PARTS) as [ThemingPart, ...ThemingPart[]];

/** Where a heading line starts in the guide (LF or CRLF), or -1. */
const lineOf = (text: string, heading: string, from = 0): number => {
  const at = new RegExp(`^${heading}\\r?$`, 'mu').exec(text.slice(from));
  return at ? from + at.index : -1;
};

/** One part of the guide's text, or null when one of its headings is missing (never the rest of the document). */
export function themingPart(text: string, part: ThemingPart): string | null {
  const [from, to] = THEMING_PARTS[part];
  const start = lineOf(text, from);
  const end = start < 0 ? -1 : lineOf(text, to, start + from.length);
  return end < 0 ? null : text.slice(start, end);
}
