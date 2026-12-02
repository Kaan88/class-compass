/**
 * S46 (D-244, CPT-20): a character picture's name from its file name, the same on the upload page (to prefill the
 * name field) and on the server (a picture inside a .zip sent as it is, or a picture sent without a name). Not in
 * `classPoints.ts`, which the student page loads.
 *
 * The rule: the base name without its extension; nothing when it starts like a camera, phone or screenshot name
 * ("IMG_2041", "Screenshot 2026-11-30", "WhatsApp Image …"); "(1)" counters, pure numbers and the words v2, final,
 * copy, kopya, son, new, edit and edited are left out; usable only when at least two letters remain. Names whose
 * words all start with a capital keep their casing ("Pebble Bot"); others are lower case with a capital first letter
 * ("Night owl"), with Turkish casing for Turkish (İ/ı). At most `CHARACTER_NAME_MAX` characters, cut between words.
 * Returns '' when the file name gives no usable name, also when it holds a control or replacement character (a name the
 * browser or a zip could not read, S46 review).
 */
import { CHARACTER_NAME_MAX } from './contracts/classPointCharacters.ts';
import { lowerTr, upperTr } from './text/turkish.ts';

/** First words of a camera, phone or screenshot file name (case-insensitive). */
const CAMERA_WORDS = new Set(['img', 'dsc', 'pxl', 'dcim', 'mvimg', 'vid', 'screenshot', 'whatsapp', 'photo', 'image', 'untitled', 'download', 'scan']);
/**
 * Those first words followed directly by a number or a separator ("IMG2041", "DSC_0042", "image001", "Scan0001",
 * "Screenshot2026"); "Imagine" and "Photographer owl" stay names (S46 review).
 */
const CAMERA_PREFIX = /^(?:img|dsc|pxl|vid|mvimg|dcim|screenshot|whatsapp|photo|image|untitled|download|scan)[\d_-]/iu;
/** Words a copy or a version adds to a file name. */
const NOISE = /^(?:v\d+|final|copy|kopya|son|new|edit|edited)$/iu;

export function nameFromFileName(fileName: string, locale: 'en' | 'tr' = 'en'): string {
  const base = fileName.split(/[/\\]/u).pop() ?? '';
  const stem = base.replace(/\.[\p{L}\d]{1,5}$/u, '');
  if (/[\p{Cc}\uFFFD]/u.test(stem)) return '';
  const words0 = stem.split(/[\s_.-]+/u).filter(Boolean);
  const first = (words0[0] ?? '').toLowerCase();
  if (CAMERA_WORDS.has(first) || CAMERA_PREFIX.test(stem) || (first === 'screen' && (words0[1] ?? '').toLowerCase() === 'shot')) return '';
  const words = stem
    .replace(/\(\d+\)/gu, ' ')
    .split(/[\s_.-]+/u)
    .filter((w) => w && !/^\d+$/u.test(w) && !NOISE.test(w));
  if ((words.join('').match(/\p{L}/gu) ?? []).length < 2) return '';
  const upper = locale === 'tr' ? upperTr : (s: string) => s.toUpperCase();
  const lower = locale === 'tr' ? lowerTr : (s: string) => s.toLowerCase();
  const capitalised = words.every((w) => !/^\p{L}/u.test(w) || (w[0] === upper(w[0]!) && w[0] !== lower(w[0]!)));
  let name = capitalised ? words.join(' ') : lower(words.join(' '));
  if (!capitalised) name = upper(name.charAt(0)) + name.slice(1);
  if (name.length <= CHARACTER_NAME_MAX) return name;
  const cut = name.slice(0, CHARACTER_NAME_MAX + 1);
  const space = cut.lastIndexOf(' ');
  return (space > 0 ? cut.slice(0, space) : name.slice(0, CHARACTER_NAME_MAX)).trim();
}
