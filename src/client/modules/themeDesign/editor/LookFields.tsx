import { z } from 'zod';
import { useId, type ReactNode } from 'react';
import type { MessageKey } from '../../../../shared/i18n/index.ts';
import { LookSettings, OPTIONAL_LOOK_FIELDS } from '../../../../shared/themePackage/customLook.ts';
import { FONT_PRESETS } from '../../../../shared/themePackage/presets.ts';
import { ThemePackage, ToneNoteSchema } from '../../../../shared/themePackage/schema.ts';
import { useI18n } from '../../../lib/i18n.tsx';
import { useTheme } from '../../../themes/index.tsx';
import { ColorField } from './ColorField.tsx';
import { focusLookField } from './lookFocus.ts';
import { Button } from '../../../ui/Button.tsx';
import { atPath } from './draft.ts';
import { fieldName, optionName } from './feedback.tsx';

type FormSchema = {
  type?: string; enum?: string[]; anyOf?: FormSchema[]; properties?: Record<string, FormSchema>; required?: string[];
  items?: FormSchema; minItems?: number; maxItems?: number; minimum?: number; maximum?: number; maxLength?: number;
};
const schema = z.toJSONSchema(LookSettings, { unrepresentable: 'any' }) as FormSchema;
const cueSchema = z.toJSONSchema(z.array(ToneNoteSchema), { unrepresentable: 'any' }) as FormSchema;
const mascotSchema = z.toJSONSchema(ThemePackage.shape.illustrationMascots.unwrap().def.valueType, { unrepresentable: 'any' }) as FormSchema;
const optional = new Set<string>(OPTIONAL_LOOK_FIELDS);
const isNullable = (s: FormSchema) => s.anyOf?.some((entry) => entry.type === 'null');
const concrete = (s: FormSchema) => s.anyOf?.find((entry) => entry.type !== 'null') ?? s;
function schemaAt(path: string): FormSchema | undefined {
  if (path.startsWith('sounds.overrides.')) return cueSchema;
  if (path.startsWith('illustrationMascots.')) return mascotSchema;
  return path.split('.').reduce<FormSchema | undefined>((node, key) => node && concrete(node).properties?.[key], schema);
}
function first(s: FormSchema): unknown {
  const field = concrete(s);
  if (field.enum) return field.enum[0];
  if (field.type === 'number' || field.type === 'integer') return field.minimum ?? 0;
  if (field.items) return Array.from({ length: field.minItems ?? 0 }, () => first(field.items!));
  if (field.properties) return Object.fromEntries((field.required ?? []).map((name) =>
    [name, isNullable(field.properties![name]!) ? null : first(field.properties![name]!)]));
  return '';
}

export type FieldProps = {
  look: LookSettings; defaults: LookSettings; pins: string[];
  set: (path: string, value: unknown, typing?: string) => void;
  release: (path: string) => void;
  issue: (path: string) => ReactNode;
};

export function Pin({ path, pins, release }: Pick<FieldProps, 'pins' | 'release'> & { path: string }) {
  const { t } = useI18n();
  return pins.includes(path) ? <div className="cc-row">
    <span>{t('lookEditor.pinned')}</span>
    <Button onPress={({ target }) => {
      const scope = target.closest('[data-look-path]');
      const fallback = target.closest('.cc-look-controls-fieldset')?.querySelector('legend');
      release(path);
      focusLookField(scope, fallback);
    }} aria-label={t('lookEditor.releaseLabel', { label: fieldName(t, path) })}>{t('lookEditor.release')}</Button>
  </div> : null;
}

function Input({ schema: description, value, onValue, path, label, canClear, issue }: {
  schema: FormSchema; value: unknown; onValue: (value: unknown, typing?: string) => void; path: string; label: string; canClear?: boolean; issue?: ReactNode;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const issueId = useId();
  const s = concrete(description);
  const empty = isNullable(description) ? null : undefined;
  if (s.properties) return <fieldset className="cc-look-field" data-look-path={path}>
    <legend tabIndex={-1}>{label}</legend>
    {value == null && (canClear || isNullable(description)) ? <div><Button onPress={({ target }) => {
      const scope = target.closest('fieldset');
      onValue(first(s));
      focusLookField(scope, scope?.querySelector('legend'));
    }}>{t('lookEditor.customize')}</Button></div> :
      Object.entries(s.properties).filter(([key]) => path !== 'shape' || key !== 'borrowCorners').map(([key, child]) => <Input key={key} schema={child} path={path + '.' + key}
        label={fieldName(t, path + '.' + key)} value={atPath(value, key)} canClear={!s.required?.includes(key)}
        onValue={(next, typing) => {
          const updated = { ...value as Record<string, unknown>, [key]: next };
          if (next === undefined) delete updated[key];
          onValue(updated, typing);
        }} />)}
    {value != null && (canClear || isNullable(description)) ? <div><Button onPress={() => onValue(empty)}>{t('lookEditor.useDefault')}</Button></div> : null}
    {issue}
  </fieldset>;
  if (s.items) {
    const values = Array.isArray(value) ? value as unknown[] : [];
    const copy = (i: number, next: unknown, typing?: string) => onValue(values.map((old, j) => i === j ? next : old), typing && `${typing}.${i}`);
    const item = s.items;
    return <fieldset className="cc-look-field" data-look-path={path}>
      <legend tabIndex={-1}>{label}</legend>
      {path === 'artPalette' ? <p>{t('lookEditor.artPaletteHint')}</p> : null}
      {values.map((current, i) => <div className="cc-look-array" key={i}>
        {path === 'artPalette' ? <ColorField label={t('lookEditor.entry', { label, number: i + 1 })}
          value={String(current)} fallback={/^#[0-9a-f]{6}$/iu.test(String(current)) ? String(current) : theme.colors['deco-1']}
          onPick={(next) => copy(i, next)} onText={(next) => copy(i, next, path)} /> :
          <Input schema={item} value={current} path={path} label={t('lookEditor.entry', { label, number: i + 1 })} onValue={(next, typing) => copy(i, next, typing)} />}
        <div className="cc-row">
          {i > 0 ? <Button aria-label={t('lookEditor.moveUpNumber', { number: i + 1 })} onPress={() => {
            const ordered = [...values]; [ordered[i - 1], ordered[i]] = [ordered[i], ordered[i - 1]]; onValue(ordered);
          }}>{t('lookEditor.moveUp')}</Button> : null}
          <Button isDisabled={values.length <= (s.minItems ?? 0)} aria-label={t('lookEditor.removeNumber', { number: i + 1 })}
            onPress={({ target }) => {
              const scope = target.closest('fieldset');
              onValue(values.filter((_, index) => index !== i));
              focusLookField(scope, scope?.querySelector('legend'));
            }}>{t('lookEditor.remove')}</Button>
        </div>
      </div>)}
      <div className="cc-row">
        <Button isDisabled={values.length >= (s.maxItems ?? 32)} onPress={() => onValue([
          ...values, path === 'artPalette' ? theme.colors['deco-1'] : path.startsWith('sounds.overrides.') ?
            { freq: 440, at: 0, dur: 120, type: 'sine', gain: 0.06 } : first(item),
        ])}>{t('lookEditor.add')}</Button>
        {canClear && value !== undefined ? <Button onPress={() => onValue(undefined)}>{t('lookEditor.useDefault')}</Button> : null}
      </div>
      {issue}
    </fieldset>;
  }
  if (s.enum) return <div className="cc-stack cc-look-field" data-look-path={path}>
    <label>{label}
      <select value={String(value ?? '')} onChange={(event) => onValue(event.currentTarget.value || empty)}>
        {canClear || isNullable(description) || value === undefined ? <option value="">{t('lookEditor.useDefault')}</option> : null}
        {s.enum.map((option) => <option key={option} value={option}>{optionName(t, option, path)}</option>)}
      </select>
    </label>
    {path === 'typography.body' || path === 'typography.display' ? <p style={{ fontFamily: FONT_PRESETS[value as keyof typeof FONT_PRESETS] }}>{t('themeDesign.sampleClass')}</p> : null}
    {issue}
  </div>;
  const number = s.type === 'number' || s.type === 'integer';
  return <div className="cc-stack cc-look-field" data-look-path={path}>
    <label>{label}
      {path.startsWith('description.') ? <textarea rows={3} value={String(value ?? '')} maxLength={s.maxLength}
        aria-invalid={Boolean(issue)} aria-describedby={issue ? issueId : undefined}
        onChange={(event) => onValue(event.currentTarget.value, path)} /> :
        <input type={number ? 'number' : 'text'} step={s.type === 'integer' ? 1 : number ? 'any' : undefined}
          min={s.minimum} max={s.maximum} maxLength={s.maxLength} value={String(value ?? '')}
          aria-invalid={Boolean(issue)} aria-describedby={issue ? issueId : undefined} onChange={(event) => {
            const input = event.currentTarget;
            onValue(number ? input.value === '' ? canClear ? undefined : '' : input.valueAsNumber : input.value, path);
          }} />}
    </label>
    {canClear && value !== undefined ? <div><Button onPress={() => onValue(empty)}>{t('lookEditor.useDefault')}</Button></div> : null}
    {issue ? <div id={issueId}>{issue}</div> : null}
  </div>;
}

export function numberBounds(path: string) {
  const s = schemaAt(path);
  return s && { min: concrete(s).minimum, max: concrete(s).maximum };
}

type RangeProps = FieldProps & { path: string; step: number; range?: readonly [number, number]; words: readonly [MessageKey, MessageKey, MessageKey] };
/** The simple view gives a feel for the value; exact values remain in All settings. */
export function LookRange({ path, step, words, range, ...props }: RangeProps) {
  const { t } = useI18n();
  const bounds = numberBounds(path);
  if (bounds?.min === undefined || bounds.max === undefined) return null;
  const [min, max] = range ?? [bounds.min, bounds.max];
  const current = atPath(props.look, path);
  const fallback = atPath(props.defaults, path);
  const exact = typeof current === 'number' && Number.isFinite(current) ? current : typeof fallback === 'number' ? fallback : min;
  const value = Math.max(min, Math.min(max, exact));
  const level = t(words[value <= min + (max - min) / 3 ? 0 : value >= max - (max - min) / 3 ? 2 : 1]);
  const label = t((`lookEditor.simple.${path}`) as MessageKey);
  return <div className="cc-stack cc-look-field" data-look-path={path}>
    <label>{label}
      <input type="range" min={min} max={max} step={step} value={value} aria-valuetext={level}
        onChange={(event) => props.set(path, event.currentTarget.valueAsNumber, path)} />
    </label>
    <span aria-hidden="true">{level}</span>
    <Pin path={path} {...props} />
  </div>;
}

export function LookField({ path, ...props }: FieldProps & { path: string }) {
  const { t } = useI18n();
  const s = schemaAt(path);
  if (!s) return null;
  const value = atPath(props.look, path);
  const fallback = atPath(props.defaults, path);
  return <div className="cc-stack" data-look-path={path}>
    {value === undefined && fallback !== undefined && concrete(s).properties
      ? <div><Button onPress={({ target }) => {
        const scope = target.closest('[data-look-path]');
        props.set(path, fallback);
        focusLookField(scope, target.closest('.cc-look-controls-fieldset')?.querySelector('legend'));
      }}>{t('lookEditor.customizeLabel', { label: fieldName(t, path) })}</Button></div>
      : <Input schema={s} path={path} label={fieldName(t, path)} value={value} onValue={(next, typing) => {
        if (path === 'artPalette' && Array.isArray(next) && atPath(props.look, path) === undefined) {
          props.set(path, Array.from({ length: s.minItems ?? 5 }, () => next[0]));
        } else props.set(path, next, typing);
      }} issue={props.issue(path)}
        canClear={optional.has(path) || path.startsWith('sounds.overrides.') || path.startsWith('illustrationMascots.') ||
          ['ambient.behaviour', 'ambient.density', 'ambient.moves', 'celebration.style', 'outline.border.strongToken', 'outline.border.strongWeight',
            'outline.trim.token2', 'sounds.style'].includes(path)} />}
    <Pin path={path} {...props} />
  </div>;
}
