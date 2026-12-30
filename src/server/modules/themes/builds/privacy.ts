import { PSEUDONYM_TEXT } from '../../../../shared/assistantChat.ts';
import type { ThemePackage } from '../../../../shared/themePackage/schema.ts';
import type { Db } from '../../../db/client.ts';
import { classes, students, users } from '../../../db/schema.ts';
import { invalid } from '../../../lib/errors.ts';
import { foldSameLength, NameScrubber } from '../../mcp/privacy.ts';
import { getSchoolSettings } from '../../school/policy.ts';

const PSEUDONYM = new RegExp(PSEUDONYM_TEXT.source, 'u');
const CAPITAL_WORD = /(?<![\p{L}\p{M}\p{N}])[\p{Lu}\p{Lt}][\p{L}\p{M}\p{N}]*(?:[-’'][\p{L}\p{M}\p{N}]+)*/gu;
const normal = (s: string) => s.normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu, '');
const row = (fullName: string, id: string) => ({ id, fullName, givenNames: null, familyName: null });

/** Use the MCP scrubber's Turkish-aware matcher, without its permission or pseudonym modes.
 * Full names match in any case; for individuals' name parts, inspect only capitalised whole words.
 */
export function promptGuard(db: Db) {
  const people = [
    ...db.select({ id: students.id, fullName: students.fullName, givenNames: students.givenNames, familyName: students.familyName }).from(students).all(),
    ...db.select({ id: users.id, name: users.displayName }).from(users).all().map((r) => row(r.name, r.id)),
  ];
  const labels = [
    ...db.select({ id: classes.id, name: classes.name }).from(classes).all().map((r) => row(r.name, r.id)),
    row(getSchoolSettings(db).schoolName, 'school'),
  ];
  // Give each distinct full label one synthetic id: the scrubber calls the callback only for an
  // unambiguous full match; duplicated school/roster names must still count here.
  const names = [...labels.map((r) => r.fullName), ...people.map((r) => r.fullName).filter((name) => /\S\s+\S/u.test(name))];
  const full = new NameScrubber(names.map((name) => row(normal(name), 'full')));
  const parts = new Set(people.flatMap((p) => [p.fullName, p.givenNames ?? '', p.familyName ?? '']
    .flatMap((name) => normal(name).split(/\s+/u))).filter(Boolean).map(foldSameLength));
  // The shared scrubber skips one-character names. Treat a one-character class/school label
  // as printed (so a class called "A" does not match the English article "a").
  const shortLabels = new Set(labels.map((label) => normal(label.fullName).trim()).filter((name) => [...name].length === 1));

  return (...texts: string[]) => {
    for (const raw of texts) {
      const value = normal(raw);
      let fullMatch = false;
      full.scrub(value, () => { fullMatch = true; return null; });
      const shortLabel = shortLabels.size > 0 && value.match(/[\p{L}\p{M}\p{N}]+/gu)?.some((word) => shortLabels.has(word));
      const capitalName = [...value.matchAll(CAPITAL_WORD)].some(([word]) =>
        parts.has(foldSameLength(word)) || word.split(/[-’']/u).some((part) => /^[\p{Lu}\p{Lt}]/u.test(part) && parts.has(foldSameLength(part))));
      if (fullMatch || shortLabel || capitalName || PSEUDONYM.test(value)) {
        throw invalid('Remove school, class and personal names from the picture text', { reason: 'NAME_IN_PROMPT' });
      }
    }
  };
}

/** The only free text in a valid recolour package (plus the key). Also checks these fields before
 * validation, so even an invalid package cannot quote a refused name in its validation report.
 */
export function packageTexts(pkg: unknown): string[] {
  if (!pkg || typeof pkg !== 'object') return [];
  const { key, name, description } = pkg as Partial<ThemePackage>;
  const labels = (value: unknown) => value && typeof value === 'object' ? Object.values(value) : [value];
  return [key, ...labels(name), ...labels(description)].filter((v): v is string => typeof v === 'string');
}
