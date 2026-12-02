/**
 * S46 (D-244, CPT-20): a character picture's name from its file name, the same on the upload page (to prefill the
 * name field) and on the server (a picture inside a .zip sent as it is, or a picture sent without a name). Not in
 * `classPoints.ts`, which the student page loads.
 *
 * The rule: the base name without its extension (and without picture extensions before it, "tiger.png.png",
 * "tiger.png (1).png"); nothing when it starts like a camera, phone, app or screenshot name ("IMG_2041", "_DSC0042",
 * "DSCF1234", "Screenshot 2026-11-30", "WhatsApp Image …", "WIN_20261130_10_10_10_Pro", "FB_IMG_…", "ChatGPT Image …", two
 * to five capitals and a number);
 * "Copy of " before the name, "(1)", "(copy)" and "(kopya)" counters, pure numbers and the words v2, final, copy, kopya,
 * son, new, edit and edited are left out; usable only when at least two letters remain. Names whose words all start with a
 * capital keep their casing ("Pebble Bot"); others are lower case with a capital first letter ("Night owl"), with Turkish
 * casing for Turkish and for any name with İ or ı. At most `CHARACTER_NAME_MAX` characters, cut between words.
 * Returns '' when the file name gives no usable name, also when it holds a control or replacement character (a name the
 * browser or a zip could not read, S46 review).
 */
import { CHARACTER_NAME_MAX } from './contracts/classPointCharacters.ts';
import { lowerTr, upperTr } from './text/turkish.ts';

/** First words of a camera, phone or screenshot file name (case-insensitive). */
const CAMERA_WORDS = new Set(['img', 'dsc', 'pxl', 'dcim', 'mvimg', 'vid', 'screenshot', 'whatsapp', 'photo', 'image', 'untitled', 'download', 'scan']);
/**
 * Those first words followed directly by a number or a separator ("IMG2041", "DSC_0042", "image001", "Scan0001",
 * "Screenshot2026"), and camera prefixes that are not words ("DSCF1234", "DSCN0042", "CIMG0001", "GOPR0001"); "Imagine" and
 * "Photographer owl" stay names (S46 review).
 */
const CAMERA_PREFIX = /^(?:img|dsc[fn]?|pxl|vid|mvimg|dcim|cimg|gopr|screenshot|whatsapp|photo|image|untitled|download|scan)[\d_-]/iu;
/** Camera prefixes that are also words or names, only with a number of three digits or more after them ("SAM_0001", "DJI_0001"; "Sam the cat" is a name). */
const CAMERA_NUMBERED = /^(?:sam|dji|mvi|pano|win)[_-]?\d{3}/iu;
/**
 * Any other camera-made name: two to five capitals and a number of three digits or more, then at most one word of letters
 * ("ABCD0001", "PANO_20261130_101010", the Windows Camera app's "WIN_20261130_10_10_10_Pro", sixth review).
 */
const CAPITALS_AND_NUMBER = /^[A-Z]{2,5}[_-]?\d{3,}(?:[_-]\d+)*(?:[_-][A-Za-z]+)?$/u;
/**
 * Names apps give saved or made pictures (sixth review): Facebook's "FB_IMG_…", Snapchat's, Signal's and a phone's
 * "received_…" with a number, and the image makers' "ChatGPT Image …" and "Gemini_Generated_Image_…".
 */
const APP_MADE = /^(?:fb[_-]img|(?:snapchat|received|signal)[_-]?\d|chatgpt[\s_-]+image|gemini[\s_-]+generated[\s_-]+image)/iu;
/**
 * Picture extensions left before the real one ("tiger.png.png", "owl.jpg.webp": Windows hides extensions, sixth review),
 * also with a copy or a counter after them ("tiger.png (1).png", "tiger.png - Copy.png", "tiger.png copy.png", seventh
 * review): a picture extension right after a dot, ending at a separator, a bracket or the end ("my.gifts" keeps its word).
 */
const INNER_EXTENSIONS = /\.(?:png|jpe?g|gif|webp|avif|svg|heic|heif|bmp|tiff?)(?=[\s_.()-]|$)/giu;
/** Words a copy or a version adds to a file name. */
const NOISE = /^(?:v\d+|final|copy|kopya|son|new|edit|edited)$/iu;
/** What a copy adds around a name: "Copy of " before it (Google Drive), "(copy)", "(kopya)" or "(1)" after it (S46 review). */
const COPY_OF = /^copy[\s_-]+of[\s_-]+/iu;
const COUNTER = /\((?:\d+|copy|kopya)\)/giu;

export function nameFromFileName(fileName: string, locale: 'en' | 'tr' = 'en'): string {
  const base = fileName.split(/[/\\]/u).pop() ?? '';
  const stem = base.replace(/\.[\p{L}\d]{1,5}$/u, '').replace(INNER_EXTENSIONS, '');
  if (/[\p{Cc}\uFFFD]/u.test(stem)) return '';
  const words0 = stem.split(/[\s_.-]+/u).filter(Boolean);
  const first = (words0[0] ?? '').toLowerCase();
  // Tested without the separators a name may start with ("_DSC0042", Adobe RGB on Nikon and Sony cameras).
  const lead = stem.replace(/^[\s_.-]+/u, '');
  if (CAMERA_WORDS.has(first) || CAMERA_PREFIX.test(lead) || CAMERA_NUMBERED.test(lead) || CAPITALS_AND_NUMBER.test(lead) || APP_MADE.test(lead) || (first === 'screen' && (words0[1] ?? '').toLowerCase() === 'shot')) return '';
  const words = stem
    .replace(COPY_OF, ' ')
    .replace(COUNTER, ' ')
    .split(/[\s_.-]+/u)
    .filter((w) => w && !/^\d+$/u.test(w) && !NOISE.test(w));
  if ((words.join('').match(/\p{L}/gu) ?? []).length < 2) return '';
  // A name with a dotted capital İ or a dotless ı is Turkish whatever the page's language: English casing would turn İ into
  // i and a combining dot (U+0307) that stays in the name (S46 review).
  const turkish = locale === 'tr' || /[İı]/u.test(stem);
  const upper = turkish ? upperTr : (s: string) => s.toUpperCase();
  const lower = turkish ? lowerTr : (s: string) => s.toLowerCase();
  const capitalised = words.every((w) => !/^\p{L}/u.test(w) || (w[0] === upper(w[0]!) && w[0] !== lower(w[0]!)));
  let name = capitalised ? words.join(' ') : lower(words.join(' '));
  if (!capitalised) name = upper(name.charAt(0)) + name.slice(1);
  if (name.length <= CHARACTER_NAME_MAX) return name;
  const cut = name.slice(0, CHARACTER_NAME_MAX + 1);
  const space = cut.lastIndexOf(' ');
  return (space > 0 ? cut.slice(0, space) : name.slice(0, CHARACTER_NAME_MAX)).trim();
}
