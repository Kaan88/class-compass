import { BUILD_TEXT_FIELDS } from '../../../../shared/contracts/themeBuilds.ts';
import { PSEUDONYM_TEXT } from '../../../../shared/assistantChat.ts';
import type { Db } from '../../../db/client.ts';
import { classes, students, users } from '../../../db/schema.ts';
import { invalid } from '../../../lib/errors.ts';
import { foldSameLength, NameScrubber, SUFFIX } from '../../mcp/privacy.ts';
import { getSchoolSettings } from '../../school/policy.ts';

const PSEUDONYM = new RegExp(PSEUDONYM_TEXT.source, 'u');
const CAPITAL_WORD = /(?<![\p{L}\p{M}\p{N}])[\p{Lu}\p{Lt}][\p{L}\p{M}\p{N}]*/gu;
const CASE_END = new RegExp(`^(?:${SUFFIX}|l[ea]r(?:${SUFFIX})?)$`, 'u');
const CLASS_CODE = /(?<![\p{L}\p{M}\p{N}])(\p{N}+)[\s/\p{Pd}]*(\p{L})(?![\p{L}\p{M}\p{N}])/gu;
const classCode = (digits: string, letter: string) => digits + foldSameLength(letter);
const normal = (s: string) => s.normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu, '').replace(/[‘’ʼ]/gu, "'");
// In a design, a lone class label only counts in an explicit class reference.
const CLASS_END = '(?:l[ea]r)?(?:[iu]|s[iu]|[iu]m(?:[iu]z)?|[iu]n(?:[iu]z)?)?(?:[ny]?(?:[iu]n?|[ea]|[dt][ea]n?|l[ea]))?';
const ENGLISH_CLASS = /^class(?:es)?$/u;
const CLASS_WORD = new RegExp('^(?:class(?:es)?|(?:sinif|sube)' + CLASS_END + ')$', 'u');
const CLASS_SUFFIX = new RegExp('^(?:' + CLASS_END + ')$', 'u');
const CLASS_GAP = /^[\s\p{Pd}'"\p{Pi}\p{Pf}\p{Ps}\p{Pe}:]*$/u;
function hasShortClass(value: string, labels: ReadonlySet<string>) {
  if (!labels.size) return false;
  const folded = foldSameLength(value);
  const words = [...folded.matchAll(/[\p{L}\p{M}\p{N}]+/gu)];
  return words.some(([word], i) => {
    const isLabel = labels.has(word);
    if (!isLabel && !CLASS_WORD.test(word)) return false;
    const end = words[i]!.index + word.length;
    const following = words[i + 1];
    if (!following) return false;
    const matches = (next: string) => isLabel ? CLASS_WORD.test(next) : labels.has(next);
    const gap = folded.slice(end, following.index);
    const original = value.slice(words[i]!.index, end);
    const before = value.slice(0, words[i]!.index);
    const sentenceStart = /(?:^|[.!?\r\n\u2028\u2029])\s*$|(?:^|[\s\p{Ps}:])['"]\s*$|\p{Pi}\s*$/u.test(before);
    // English articles are not class labels. Keep explicit labels such as "our A class" and "Class A".
    const articleBefore = isLabel && (original === 'a' || original === 'A' && sentenceStart) &&
      /^\s+$/u.test(gap) && ENGLISH_CLASS.test(following[0]);
    const nextEnd = following.index + following[0].length;
    const articleAfter = !isLabel && ENGLISH_CLASS.test(word) && value[following.index] === 'a' && following[0] === 'a' &&
      /^\s+\p{L}/u.test(value.slice(nextEnd));
    const article = articleBefore || articleAfter;
    if (!article && CLASS_GAP.test(gap) && matches(following[0])) return true;
    const afterSuffix = words[i + 2];
    return gap === "'" && (isLabel ? CASE_END : CLASS_SUFFIX).test(following[0]) &&
      Boolean(afterSuffix && matches(afterSuffix[0]) &&
        CLASS_GAP.test(folded.slice(following.index + following[0].length, afterSuffix.index)));
  });
}
const row = (fullName: string, id: string) => ({ id, fullName, givenNames: null, familyName: null });

/** Use the MCP scrubber's Turkish-aware matcher, without its permission or pseudonym modes.
 * Full names match in any case; for individuals' name parts, inspect only capitalised whole words.
 */
export function promptGuard(db: Db, { singleLetterLabels = true } = {}) {
  const people = [
    ...db.select({ id: students.id, fullName: students.fullName, givenNames: students.givenNames, familyName: students.familyName }).from(students).all(),
    ...db.select({ id: users.id, name: users.displayName }).from(users).all().map((r) => row(r.name, r.id)),
  ];
  const classLabels = db.select({ id: classes.id, name: classes.name }).from(classes).all().map((r) => row(r.name, r.id));
  const labels = [...classLabels, row(getSchoolSettings(db).schoolName, 'school')];
  const codes = new Set(classLabels.flatMap(({ fullName }) => [...normal(fullName).trim().matchAll(CLASS_CODE)]
    .filter(([code]) => code === normal(fullName).trim()).map(([, digits, letter]) => classCode(digits!, letter!))));
  // Give each distinct full label one synthetic id: the scrubber calls the callback only for an
  // unambiguous full match; duplicated school/roster names must still count here.
  const names = [...labels.map((r) => r.fullName), ...people.map((r) => r.fullName).filter((name) => /\S\s+\S/u.test(name))];
  const full = new NameScrubber(names.map((name) => row(normal(name), 'full')));
  const parts = new Set(people.flatMap((p) => [p.fullName, p.givenNames ?? '', p.familyName ?? '']
    .flatMap((name) => normal(name).split(/[\s\p{Pd}'’]+/u))).filter((part) => [...part].length > 1).map(foldSameLength));
  // The shared scrubber skips one-character names. Treat a one-character class/school label
  // as printed (so a class called "A" does not match the English article "a").
  const shortLabels = new Set(labels.map((label) => normal(label.fullName).trim()).filter((name) => [...name].length === 1));

  const shortClasses = new Set(classLabels.map((label) => normal(label.fullName).trim())
    .filter((name) => [...name].length === 1).map(foldSameLength));

  return (texts: readonly string[], noteOnly = false, fields: readonly string[] = BUILD_TEXT_FIELDS, builtinTitle?: string) => {
    // A copy may keep the exact shipped title even if one of its words is a person's name part.
    // Keep the whole text for full names and other checks: a match can cross the title's edge.
    const escaped = builtinTitle && normal(builtinTitle).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    const title = escaped && new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])`, 'gu');
    for (const [index, raw] of texts.entries()) {
      const value = normal(raw);
      let fullMatch = false;
      full.scrub(value, () => { fullMatch = true; return null; });
      const shortLabel = singleLetterLabels && shortLabels.size > 0 && value.match(/[\p{L}\p{M}\p{N}]+/gu)?.some((word) => shortLabels.has(word));
      const capitalText = title ? value.replace(title, ' ') : value;
      const capitalName = [...capitalText.matchAll(CAPITAL_WORD)].some(([word]) => {
        const folded = foldSameLength(word);
        return parts.has(folded) || [...folded].some((_, i) => parts.has(folded.slice(0, i)) && CASE_END.test(folded.slice(i)));
      });
      const classMatch = [...value.matchAll(CLASS_CODE)].some(([, digits, letter]) => codes.has(classCode(digits!, letter!)));
      if (fullMatch || shortLabel || capitalName || classMatch || (!singleLetterLabels && hasShortClass(value, shortClasses)) || PSEUDONYM.test(value)) {
        throw invalid('Remove school, class and personal names from the picture text', { reason: 'NAME_IN_PROMPT', field: noteOnly ? 'note' : fields[index] });
      }
    }
  };
}
