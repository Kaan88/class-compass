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

  return (texts: readonly string[], noteOnly = false, fields: readonly string[] = BUILD_TEXT_FIELDS) => {
    for (const [index, raw] of texts.entries()) {
      const value = normal(raw);
      let fullMatch = false;
      full.scrub(value, () => { fullMatch = true; return null; });
      const shortLabel = singleLetterLabels && shortLabels.size > 0 && value.match(/[\p{L}\p{M}\p{N}]+/gu)?.some((word) => shortLabels.has(word));
      const capitalName = [...value.matchAll(CAPITAL_WORD)].some(([word]) => {
        const folded = foldSameLength(word);
        return parts.has(folded) || [...folded].some((_, i) => parts.has(folded.slice(0, i)) && CASE_END.test(folded.slice(i)));
      });
      const classMatch = [...value.matchAll(CLASS_CODE)].some(([, digits, letter]) => codes.has(classCode(digits!, letter!)));
      if (fullMatch || shortLabel || capitalName || classMatch || PSEUDONYM.test(value)) {
        throw invalid('Remove school, class and personal names from the picture text', { reason: 'NAME_IN_PROMPT', field: noteOnly ? 'note' : fields[index] });
      }
    }
  };
}
