import { MAIN_COLORS } from '../../../shared/themePackage/customPalette.ts';
import { DesignChoices } from '../../../shared/themePackage/customLook.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { useTheme } from '../../themes/index.tsx';
import { ColorField } from './editor/ColorField.tsx';
import { colorName, fieldName, lookDetails, optionName, PaletteOffers } from './editor/feedback.tsx';
import './editor/lookEditor.css';

const CHOICES = ['letters', 'edge', 'corners', 'instrument', 'liveliness'] as const;

export function StartChoices({ choices, problem, onChange }: {
  choices?: DesignChoices | undefined;
  problem: unknown;
  onChange: (value: DesignChoices) => void;
}) {
  const { t } = useI18n();
  const base = useTheme();
  const details = lookDetails(problem);
  const replacement = details.alternatives?.map((entry) => entry.replacement) ?? (details.replacement ? [details.replacement] : []);
  const choose = (name: typeof CHOICES[number], value: string) => {
    const next = { ...choices, [name]: value || undefined };
    const parsed = DesignChoices.safeParse(next);
    if (parsed.success) onChange(parsed.data);
  };
  return <details className="cc-disclosure" open={problem ? true : undefined}>
    <summary>{t('lookEditor.startChoices')}</summary>
    <div className="cc-stack cc-look-editor">
      <p>{t('lookEditor.startHint')}</p>
      <div className="cc-look-fields">
        {CHOICES.map((key) => <label key={key}>{fieldName(t, key)}
          <select value={choices?.[key] ?? ''} onChange={(event) => choose(key, event.currentTarget.value)}>
            <option value="">{t('lookEditor.surprise')}</option>
            {DesignChoices.shape[key].unwrap().options.map((option) =>
              <option key={option} value={option}>{optionName(t, option)}</option>)}
          </select>
        </label>)}
      </div>
      <div className="cc-look-fields">
        {MAIN_COLORS.map((token) => {
          const value = choices?.mainColors?.[token] ?? '';
          const apply = (next: string) => onChange({ ...choices, mainColors: { ...choices?.mainColors, [token]: next || undefined } });
          const issues = details.issues?.filter((issue) => issue.tokens.includes(token)) ?? [];
          return <ColorField key={token} label={colorName(t, token)} value={value} fallback={/^#[0-9a-f]{6}$/iu.test(value) ? value : base.colors[token]}
            onPick={apply} onText={apply} issue={issues.length ? <PaletteOffers issues={issues} replacements={[]} apply={() => undefined} /> : null} />;
        })}
      </div>
      {problem ? <PaletteOffers issues={details.issues ?? []} replacements={replacement} apply={(colors) => onChange({
        ...choices, mainColors: { ...choices?.mainColors, ...colors },
      })} /> : null}
    </div>
  </details>;
}
