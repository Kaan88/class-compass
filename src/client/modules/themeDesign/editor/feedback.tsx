import type { z } from 'zod';
import type { MessageKey } from '../../../../shared/i18n/index.ts';
import type { PaletteIssue } from '../../../../shared/themePackage/customPalette.ts';
import { COLOR_TOKENS } from '../../../../shared/themePackage/tokens.ts';
import { reasonOf, errorText } from '../../../lib/errors.ts';
import { useI18n } from '../../../lib/i18n.tsx';
import { Button } from '../../../ui/Button.tsx';
import { focusLookField } from './lookFocus.ts';

export type Translate = ReturnType<typeof useI18n>['t'];
const colorNames = new Set<string>([...COLOR_TOKENS, 'band', 'celebration-scrim', 'accent-strong-text']);
export function colorName(t: Translate, token: string) {
  return colorNames.has(token) ? t(`lookEditor.color.${token}` as MessageKey) : t('lookEditor.color.other');
}

export function fieldName(t: Translate, path: string): string {
  const [root, child, ...tail] = path.split('.');
  if (root === 'colors' && child) return colorName(t, child);
  if ((root === 'name' || root === 'description') && (child === 'en' || child === 'tr')) return t(`lookEditor.field.${root}.${child}`);
  if (root === 'ambient' && child === 'moves' && tail[0]) return t('lookEditor.floatNumber', { number: Number(tail[0]) + 1 });
  if (root === 'sounds' && child === 'overrides' && tail[0]) return t(`sound.${tail[0]}` as MessageKey);
  const exact = `lookEditor.field.${path}` as MessageKey;
  const translated = t(exact);
  if (translated !== exact) return translated;
  const leaf = path.split('.').at(-1);
  const key = `lookEditor.field.${leaf}` as MessageKey;
  const short = t(key);
  if (short !== key) return short;
  if (child) return fieldName(t, path.split('.').slice(0, -1).join('.'));
  return t('lookEditor.setting');
}

export function qualifiedFieldName(t: Translate, path: string) {
  const names = path.split('.').map((_, i, parts) => fieldName(t, parts.slice(0, i + 1).join('.')));
  return [...new Set(names)].join(' › ');
}

export function optionName(t: Translate, value: string, path = '') {
  if (colorNames.has(value) && !['bg', 'surface', 'text'].includes(value)) return colorName(t, value);
  if (path === 'base') return t(`theme.${value}` as MessageKey);
  if (path.startsWith('outline.') && (path.endsWith('boxes') || path.endsWith('trimOn'))) return t(`themes.engine.box.${value}` as MessageKey);
  const key = `lookEditor.option.${value}` as MessageKey;
  const label = t(key);
  return label === key ? t('lookEditor.setting') : label;
}

/** Explain validation without exposing a schema message, a key, or anyone's typed text. */
export function fieldProblem(t: Translate, path: string, issue: z.core.$ZodIssue, bounds?: { min?: number | undefined; max?: number | undefined }) {
  const field = fieldName(t, path);
  const numberIssue = () => bounds?.min !== undefined && bounds.max !== undefined ?
    t('lookEditor.numberRange', { field, min: bounds.min, max: bounds.max }) : t('lookEditor.numberField', { field });
  switch (issue.code) {
    case 'too_small':
      if (issue.origin === 'string') return issue.minimum === 1 ? t('lookEditor.requiredField', { field }) :
        t('lookEditor.tooShort', { field, min: Number(issue.minimum) });
      if (issue.origin === 'array') return t('lookEditor.tooFew', { field, min: Number(issue.minimum) });
      return bounds?.max !== undefined ? numberIssue() : t('lookEditor.numberMin', { field, min: Number(issue.minimum) });
    case 'too_big':
      if (issue.origin === 'string') return t('lookEditor.tooLong', { field, max: Number(issue.maximum) });
      if (issue.origin === 'array') return t('lookEditor.tooMany', { field, max: Number(issue.maximum) });
      return bounds?.min !== undefined ? numberIssue() : t('lookEditor.numberMax', { field, max: Number(issue.maximum) });
    case 'invalid_type':
      return issue.expected === 'int' ? t('lookEditor.wholeNumber', { field }) : issue.expected === 'number' ?
        numberIssue() : t('lookEditor.requiredField', { field });
    case 'invalid_format': return t('lookEditor.invalidFormat', { field });
    case 'invalid_value': return t('lookEditor.invalidChoice', { field });
    default: return t('lookEditor.invalidField', { field });
  }
}

export function issueText(t: Translate, issue: PaletteIssue) {
  if (issue.kind === 'contrast' && issue.tokens.length < 2) return t('lookEditor.contrastChange', {
    field: colorName(t, issue.tokens[0] ?? ''),
  });
  return t(issue.kind === 'hue' ? 'lookEditor.hueIssue' : 'lookEditor.contrastIssue',
    { first: colorName(t, issue.tokens[0] ?? ''), second: colorName(t, issue.tokens[1] ?? '') });
}

type LookDetails = {
  field?: string;
  pins?: string[];
  issues?: PaletteIssue[];
  alternatives?: Array<{ replacement: Record<string, string> }>;
  replacement?: Record<string, string>;
  suggestions?: Array<{ token: string; nearest: string | null; issues: PaletteIssue[] }>;
  errors?: Array<{ code: string; path: string; params?: Record<string, string | number> }>;
};
export function lookDetails(err: unknown): LookDetails {
  return err && typeof err === 'object' && 'details' in err && err.details && typeof err.details === 'object' ? err.details as LookDetails : {};
}

export function lookError(t: Translate, err: unknown) {
  const reason = reasonOf(err);
  if (reason === 'NAME_IN_PROMPT') return t('themes.build.error.NAME_IN_FIELD', { field: fieldName(t, lookDetails(err).field ?? 'name') });
  return reason?.startsWith('THEME_LOOK_') ? t(`lookEditor.error.${reason}` as MessageKey) : errorText(t, err);
}

export function PaletteOffers({ issues, replacements, apply, id }: { issues: PaletteIssue[]; replacements: Record<string, string>[];
  apply: (colors: Record<string, string>) => void; id?: string }) {
  const { t } = useI18n();
  return <div className="cc-stack cc-look-offers" id={id}>
    {issues.slice(0, 3).map((issue, i) => <p key={i}>{issueText(t, issue)}</p>)}
    {replacements.slice(0, 3).map((colors, i) => <div key={i}><Button onPress={({ target }) => {
      const scope = target.closest('[data-look-path], .cc-look-field');
      const fallback = target.closest('fieldset')?.querySelector('legend[tabindex]') ?? target.closest('details')?.querySelector('summary');
      apply(colors);
      focusLookField(scope, fallback);
    }}>
      {Object.entries(colors).map(([token, value]) => /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu.test(value)
        ? <span key={token} className="cc-look-swatch" style={{ backgroundColor: value }} aria-hidden="true" /> : null)}
      {t('lookEditor.tryColors', { values: Object.entries(colors).map(([token, value]) => `${colorName(t, token)} ${value}`).join(', ') })}
    </Button></div>)}
  </div>;
}
