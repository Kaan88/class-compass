import { useId, useRef, useState } from 'react';
import { createThemeBuild, BUILD_TEXT_LIMITS, BuildTextField, type BuildTexts, type ThemeBuild } from '../../../shared/contracts/themeBuilds.ts';
import { THEME_SLUG } from '../../../shared/themes.ts';
import { PACKAGE_LIMITS } from '../../../shared/themePackage/limits.ts';
import type { ThemePackage } from '../../../shared/themePackage/schema.ts';
import { validateThemePackage } from '../../../shared/themePackage/validate.ts';
import { ApiError, call } from '../../lib/api.ts';
import { errorText, reasonOf } from '../../lib/errors.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { Button } from '../../ui/Button.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { TextArea, TextField } from '../../ui/Fields.tsx';
import { FilePick } from '../../ui/FilePick.tsx';
import type { ThemeReportDto } from '../../../shared/contracts/themes.ts';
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


/** Deliberate JSON import for an administrator who has a complete package already. */
export function ThemeBuildFileOptions({ onCreated }: { onCreated: (build: ThemeBuild) => void }) {
  const { t } = useI18n();
  const [key, setKey] = useState('');
  const [pkg, setPkg] = useState<ThemePackage | null>(null);
  const [name, setName] = useState('');
  const [texts, setTexts] = useState<BuildTexts>({ mascot: '', scene: '', style: '' });
  const [report, setReport] = useState<ThemeReportDto | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const read = async (file: File) => {
    setBusy(true);
    setError('');
    setName(file.name);
    setPkg(null);
    try {
      if (file.size > PACKAGE_LIMITS.maxBytes) {
        setError(t('themes.import.fileTooBig', { limit: PACKAGE_LIMITS.maxBytes / 1024 }));
        return;
      }
      const checked = validateThemePackage(await file.text());
      setReport(checked.report);
      setPkg(checked.pkg);
      setKey(checked.pkg?.key ?? '');
    } catch { setError(t('themes.issue.NOT_JSON')); }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (!pkg || busy || !THEME_SLUG.test(key) || !completeBuildTexts(texts)) return;
    setBusy(true);
    setError('');
    try { onCreated(await call(createThemeBuild, { source: JSON.stringify({ ...pkg, key }), texts: trimBuildTexts(texts) })); }
    catch (err) { setError(buildError(t, err)); }
    finally { setBusy(false); }
  };
  return <form className="cc-stack" onSubmit={(event) => { event.preventDefault(); void save(); }}>
    <FilePick id={id} inputRef={input} label={t('themes.build.file')} icon={<IconUpload />} accept=".json,application/json"
      status={busy ? t('common.loading') : name ? t('file.chosen', { name }) : undefined} onFiles={([file]) => { if (file && !busy) void read(file); }} />
    {pkg ? <>
      <TextField label={t('themes.build.key')} description={t('themes.build.keyHint')} value={key} onChange={setKey} maxLength={32} isRequired />
      <BuildTextFields texts={texts} onChange={setTexts} disabled={busy} />
      <div><Button type="submit" isPending={busy} isDisabled={!THEME_SLUG.test(key) || !completeBuildTexts(texts)}>{t('themes.build.start')}</Button></div>
    </> : null}
    {error ? <Alert>{error}</Alert> : null}
    {report && (!report.ok || report.warnings.length) ? <ReportView report={report} /> : null}
  </form>;
}
