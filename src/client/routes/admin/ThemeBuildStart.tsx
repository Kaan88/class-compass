import { useId, useRef, useState } from 'react';
import { createThemeBuild, BUILD_TEXT_LIMITS, BuildTextField, type BuildTexts, type ThemeBuild } from '../../../shared/contracts/themeBuilds.ts';
import type { ThemeReportDto } from '../../../shared/contracts/themes.ts';
import { DEFAULT_THEME, isThemeKey, THEME_KEYS, THEME_SLUG, type BuiltinThemeKey } from '../../../shared/themes.ts';
import { PACKAGE_LIMITS } from '../../../shared/themePackage/limits.ts';
import type { ThemePackage } from '../../../shared/themePackage/schema.ts';
import { validateThemePackage } from '../../../shared/themePackage/validate.ts';
import { ApiError, call } from '../../lib/api.ts';
import { errorText, reasonOf } from '../../lib/errors.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { packageFromDefinition } from '../../themes/custom.tsx';
import { THEMES } from '../../themes/index.tsx';
import { Button } from '../../ui/Button.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { Select, TextArea, TextField } from '../../ui/Fields.tsx';
import { FilePick } from '../../ui/FilePick.tsx';
import { IconUpload } from '../../ui/icons.tsx';
import { ReportView } from './Themes.tsx';

export function buildError(t: ReturnType<typeof useI18n>['t'], error: unknown): string {
  const reason = reasonOf(error) ?? (error instanceof ApiError ? error.code : null);
  switch (reason) {
    case 'NAME_IN_PROMPT': {
      const parsed = BuildTextField.safeParse(error instanceof ApiError
        ? (error.details as { field?: unknown } | null)?.field : undefined);
      return parsed.success ? t('themes.build.error.NAME_IN_FIELD', { field: t(`themes.build.${parsed.data}`) })
        : t('themes.build.error.NAME_IN_PROMPT');
    }
    case 'THEME_KEY_TAKEN':
    case 'BUILD_PICTURE_DERIVED':
    case 'BUILD_PICTURE_UNUSABLE':
    case 'BUILD_PICTURE_CUT_OFF':
    case 'BUILD_PICTURE_UPLOAD':
    case 'BUILD_PICTURE_SIZE':
    case 'BUILD_PICTURE_FORMAT':
    case 'BUILD_PICTURE_BACKGROUND':
    case 'BUILD_PICTURE_BUSY':
    case 'BUILD_CHANGED':
    case 'BUILD_LIMIT_CHANGED':
    case 'BUILD_MAKER_CHANGED':
    case 'BUILD_NOTE_CHANGED':
    case 'BUILD_TEXTS_CHANGED':
    case 'THEME_REVISION_CHANGED':
      return t(`themes.build.error.${reason}`);
    default:
      return errorText(t, error);
  }
}

const TEXT_FIELDS = ['mascot', 'scene', 'style'] as const;
export const trimBuildTexts = ({ mascot, scene, style }: BuildTexts): BuildTexts => ({
  mascot: mascot.trim(), scene: scene.trim(), style: style.trim(),
});
export const completeBuildTexts = (texts: BuildTexts): boolean => Object.values(trimBuildTexts(texts)).every(Boolean);

export function BuildTextFields({ texts, onChange, disabled, heading = 'h3' }: {
  texts: BuildTexts;
  onChange: (texts: BuildTexts) => void;
  disabled: boolean;
  heading?: 'h2' | 'h3';
}) {
  const { t } = useI18n();
  const Heading = heading;
  return (
    <>
      <Heading className="cc-h3">{t('themes.build.texts')}</Heading>
      <p>{t('themes.build.privacy')}</p>
      {TEXT_FIELDS.map((field) => (
        <TextArea key={field} label={t(`themes.build.${field}`)} description={t(`themes.build.${field}Hint`)}
          rows={2} maxLength={BUILD_TEXT_LIMITS[field]} isRequired isReadOnly={disabled}
          value={texts[field]} onChange={(value) => onChange({ ...texts, [field]: value })} />
      ))}
    </>
  );
}

function keyFromName(name: string): string {
  const slug = name.toLowerCase().replace(/ı/gu, 'i').normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '');
  return (/^[0-9]/u.test(slug) ? `theme-${slug}` : slug).slice(0, 32).replace(/-$/u, '');
}

export function BuildStart({ onCreated, onCancel }: { onCreated: (build: ThemeBuild) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState({ en: '', tr: '' });
  const [description, setDescription] = useState({ en: '', tr: '' });
  const [editedKey, setEditedKey] = useState<string | null>(null);
  const key = editedKey ?? keyFromName(name.en);
  const [base, setBase] = useState<BuiltinThemeKey>(DEFAULT_THEME);
  const [texts, setTexts] = useState<BuildTexts>({ mascot: '', scene: '', style: '' });
  const [imported, setImported] = useState<{ name: string; pkg: ThemePackage | null } | null>(null);
  const [report, setReport] = useState<ThemeReportDto | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const locked = useRef(false);
  const fileId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const readFile = async (file: File) => {
    if (locked.current) return;
    locked.current = true;
    setReading(true);
    setReport(null);
    setError('');
    setImported({ name: file.name, pkg: null });
    try {
      if (file.size > PACKAGE_LIMITS.maxBytes) {
        setError(t('themes.import.fileTooBig', { limit: PACKAGE_LIMITS.maxBytes / 1024 }));
        return;
      }
      const { pkg, report } = validateThemePackage(await file.text());
      setImported({ name: file.name, pkg });
      if (!pkg || report.warnings.length > 0) setReport(report);
      if (pkg) {
        setName((current) => ({ en: current.en || pkg.name.en, tr: current.tr || pkg.name.tr }));
        setDescription((current) => ({ en: current.en || pkg.description.en, tr: current.tr || pkg.description.tr }));
      }
    } catch {
      setError(t('themes.issue.NOT_JSON'));
    } finally {
      setReading(false);
      locked.current = false;
    }
  };
  const submit = async () => {
    if (locked.current || (imported && !imported.pkg)) return;
    setError('');
    setReport(null);
    if (!THEME_SLUG.test(key)) {
      setError(t('themes.build.keyHint'));
      return;
    }
    const short = { en: description.en.trim(), tr: description.tr.trim() };
    if (!name.en.trim() || !name.tr.trim() || !short.en || !short.tr || !completeBuildTexts(texts)) {
      setError(t('themes.build.required'));
      return;
    }
    const origin = imported?.pkg ?? packageFromDefinition(THEMES[base], { key, copyOf: (_locale, label) => label });
    const source = JSON.stringify({ ...origin, key, name: { en: name.en.trim(), tr: name.tr.trim() }, description: short });
    // Use the same validator as Import; the server checks it again before storing it.
    const { report } = validateThemePackage(source);
    if (!report.ok) {
      setReport(report);
      return;
    }
    locked.current = true;
    setBusy(true);
    try {
      onCreated(await call(createThemeBuild, { source, texts: trimBuildTexts(texts) }));
    } catch (err) {
      setError(buildError(t, err));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  return (
    <form className="cc-stack" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <TextField label={t('themes.build.name.en')} isRequired autoFocus maxLength={PACKAGE_LIMITS.nameMax}
        isReadOnly={busy} value={name.en} onChange={(en) => setName((prev) => ({ ...prev, en }))} />
      <TextField label={t('themes.build.name.tr')} isRequired maxLength={PACKAGE_LIMITS.nameMax}
        isReadOnly={busy} value={name.tr} onChange={(tr) => setName((prev) => ({ ...prev, tr }))} />
      {(['en', 'tr'] as const).map((lang) => <TextField key={lang} label={t(`themes.build.description.${lang}`)}
        isRequired maxLength={PACKAGE_LIMITS.descriptionMax} isReadOnly={busy}
        value={description[lang]} onChange={(value) => setDescription((prev) => ({ ...prev, [lang]: value }))} />)}
      <TextField label={t('themes.build.key')} description={t('themes.build.keyHint')} isRequired maxLength={32}
        isReadOnly={busy} value={key} onChange={setEditedKey} />
      <Select label={t('themes.build.base')} description={t('themes.build.baseHint')}
        disabled={busy || Boolean(imported?.pkg)} value={imported?.pkg?.base ?? base}
        items={THEME_KEYS.map((id) => ({ id, label: t(THEMES[id].labelKey) }))}
        onChange={(next) => { if (isThemeKey(next)) setBase(next); }} />
      <FilePick id={fileId} inputRef={fileInput} label={t('themes.build.file')} icon={<IconUpload />} accept=".json,application/json"
        status={reading ? t('common.loading') : imported ? t('file.chosen', { name: imported.name }) : undefined}
        onFiles={([file]) => { if (file) void readFile(file); }} />
      {imported ? <div><Button isDisabled={reading || busy} onPress={() => {
        fileInput.current?.focus();
        setImported(null);
        setReport(null);
        setError('');
      }}>{t('themes.build.removeFile')}</Button></div> : null}
      <BuildTextFields texts={texts} onChange={setTexts} disabled={busy} />
      {error ? <Alert>{error}</Alert> : null}
      {report ? <ReportView report={report} /> : null}
      <div className="cc-row">
        <Button type="submit" variant="primary" isPending={busy} isDisabled={reading || Boolean(imported && !imported.pkg)}>{t('themes.build.start')}</Button>
        <Button isDisabled={busy} onPress={onCancel}>{t('common.cancel')}</Button>
      </div>
    </form>
  );
}
